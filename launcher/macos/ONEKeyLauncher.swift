import AppKit
import CryptoKit
import Foundation
import CFNetwork
import Network
import Darwin

// Sandboxed document helper: no Key discovery, resident startup, networking or
// user-default mutation. The parent provides only this round's authorized root.
func runDocumentCommand() {
    do {
        guard let root = ProcessInfo.processInfo.environment["ONE_DOCUMENT_ROOT"] else { throw LocalFileFailure.message("未提供工作文件夹") }
        var data = Data()
        while data.count <= 2_000_000 {
            let chunk = FileHandle.standardInput.readData(ofLength: min(8192, 2_000_001 - data.count))
            if chunk.isEmpty { break }; data.append(chunk)
        }
        guard data.count <= 2_000_000, let content = String(data: data, encoding: .utf8) else { throw LocalFileFailure.message("文档过大或不是 UTF-8") }
        let result = try MacLocalFiles(root: root).createDocument(CommandLine.arguments[2], content: content, renameOnConflict: CommandLine.arguments[1] != "--one-create-document-exact")
        print(result); exit(0)
    } catch {
        FileHandle.standardError.write(Data("\(error.localizedDescription)\n".utf8)); exit(1)
    }
}

let launcherVersion = "__ONE_RUNTIME_VERSION__"
let updatePublicKeyRaw = "__ONE_UPDATE_PUBLIC_KEY__"
let executorPublicKeyRaw = "__ONE_EXECUTOR_PUBLIC_KEY__"
let managedCodexActivity = ManagedCodexActivity()
let residentArgument = "--one-resident"
let deviceArgument = "--device-id"
let credentialArgument = "--credential-path"

func oneDefaults() -> UserDefaults { UserDefaults(suiteName: "one.theone.key") ?? .standard }

// Stored only on this computer, never in the portable credential or app bundle.
func installationId() -> String {
    let defaults = oneDefaults()
    if let saved = defaults.string(forKey: "one.installation.id"), saved.count == 32 { return saved }
    let generated = UUID().uuidString.replacingOccurrences(of: "-", with: "").lowercased()
    defaults.set(generated, forKey: "one.installation.id")
    defaults.synchronize()
    return generated
}

struct DeviceCredential: Decodable {
    let version: Int
    let deviceId: String
    let privateKeyRaw: String
    var volumeUUID: String?
    let serverBaseUrl: String
}

func credentialIdentity(_ credential: DeviceCredential) throws -> KeyCredentialIdentity {
    guard let bytes = base64UrlDecode(credential.privateKeyRaw) else { throw LauncherError.message("ONE Key 凭证无效") }
    let key = try Curve25519.Signing.PrivateKey(rawRepresentation: bytes)
    return KeyCredentialIdentity(deviceId: credential.deviceId, publicKey: key.publicKey.rawRepresentation.base64EncodedString(),
        serverBaseUrl: credential.serverBaseUrl.trimmingCharacters(in: CharacterSet(charactersIn: "/")))
}

struct ChallengeRequest: Encodable { let deviceId: String; let installationId: String; let volumeUUID: String? }
struct ChallengeResponse: Decodable { let challengeId: String; let nonce: String }
struct VerifyRequest: Encodable { let signature: String }
struct VerifyResponse: Decodable { let loginCode: String }
struct ApiFailure: Decodable { let error: String? }
struct ExecutionOwner: Codable, Equatable { let workspaceId: String; let userId: String }
struct AuthenticatedLauncherConnection { let task: URLSessionWebSocketTask; let owner: ExecutionOwner }
struct SocketMessage: Decodable {
    let type: String
    let challengeId: String?
    let nonce: String?
    let deviceId: String?
    let taskId: String?
    let instruction: String?
    let round: Int?
    let requestId: String?
    let change: Bool?
    let tool: String?
    let arguments: LocalFileArguments?
    let envelope: SignedRuntimeUpdate?
    let gateway: CodexGatewayConfiguration?
    let taskBinding: ExecutionTaskBinding?
    let projectKey: String?
    let expectedRoot: String?
    let previewPath: String?
    let proposalDigest: String?
    let owner: ExecutionOwner?
    let workspaceId: String?
    let userId: String?
    let installationId: String?
    let attemptId: String?
    let receiptId: String?
    let receiptHash: String?
    let accepted: Bool?
    let disposition: String?
}
struct SocketResponse: Encodable { let type: String; let challengeId: String; let signature: String }
struct SocketAuthResponse: Encodable {
    let volumeUUID: String?
    let type: String
    let challengeId: String
    let signature: String
    let capabilities = ["runtime_update_v1", "project_folder_v1", "local_configuration_v1", "local_tools_v1", "codex_exec_v1", "execution_round_v1", "codex_gateway_v1", "managed_codex_v1", "static_preview_v1", "static_preview_status_v1", "proposal_review_v1", "execution_terminal_receipt_v1", "task_directory_binding_v1"]
    let platform = "macos"
    let architecture: String
    let launcherVersion: String
    let updateProtocol = 1
}
struct ExecutionEventResponse: Encodable {
    let type = "execution_event"
    let taskId: String
    let kind: String
    let text: String?
    let providerThreadId: String?
    let targetName: String?
    let status: String?
    let round: Int
    let attemptId: String?
}
struct LocalConfigurationResponse: Encodable {
    let type: String
    let taskId: String
    let requestId: String
    let targetName: String?
    let output: String
    let error: String?
}
struct SignedRuntimeUpdate: Codable { let payload: String; let signature: String }
struct RuntimeUpdatePayload: Decodable {
    let schemaVersion: Int
    let channel: String
    let artifacts: [RuntimeUpdateArtifact]
}
struct RuntimeUpdateArtifact: Decodable {
    let platform: String
    let architecture: String
    let version: String
    let url: String
    let sha256: String
    let size: Int64
}
struct UpdateEventResponse: Encodable {
    let type = "update_event"
    let requestId: String
    let status: String
    let error: String?
}

enum LauncherError: LocalizedError {
    case message(String)
    var errorDescription: String? { if case let .message(value) = self { return value }; return "ONE Key 启动失败" }
}

func base64UrlDecode(_ value: String) -> Data? {
    var base64 = value.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
    base64 += String(repeating: "=", count: (4 - base64.count % 4) % 4)
    return Data(base64Encoded: base64)
}

func base64UrlEncode(_ value: Data) -> String {
    value.base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
}

private var credentialAccessBlocked = false
private let credentialAccessMessage = "macOS 未允许 ONE 读取 Key，自动重试已停止。请先退出其他旧版 ONE，再检查系统设置中的可移除宗卷权限，然后重新打开 ONE。无需反复点击允许或重新安装。"

func loadCredential(_ credentialUrl: URL, expectedDeviceId: String? = nil) throws -> DeviceCredential {
    guard !credentialAccessBlocked else { throw LauncherError.message(credentialAccessMessage) }
    let data: Data
    let binding: KeyMedia?
    do {
        binding = try KeyMedia.binding(credentialUrl)
        // fileExists hides permission errors as 'missing'. Read once so that
        // denied access suspends this process instead of entering mount polling.
        data = try Data(contentsOf: credentialUrl)
    } catch {
        if isCredentialPermissionDenied(error) {
            credentialAccessBlocked = true
            throw LauncherError.message(credentialAccessMessage)
        }
        throw error
    }
    var credential = try JSONDecoder().decode(DeviceCredential.self, from: data)
    if let pinned = credential.volumeUUID, binding?.volumeUUID != pinned { throw KeyMediaError.changed }
    if let binding {
        guard credential.serverBaseUrl == KeyActivation.origin else { throw KeyMediaError.changed }
        credential.volumeUUID = binding.volumeUUID
    }
    guard credential.version == 1, expectedDeviceId == nil || credential.deviceId == expectedDeviceId else {
        throw LauncherError.message("ONE Key 凭证不匹配")
    }
    return credential
}

func verifiedActivation(_ credential: URL) throws -> KeyActivation {
    guard !credentialAccessBlocked else { throw LauncherError.message(credentialAccessMessage) }
    let media: KeyMedia?
    do { media = try KeyMedia.binding(credential) }
    catch where isCredentialPermissionDenied(error) {
        credentialAccessBlocked = true
        throw LauncherError.message(credentialAccessMessage)
    }
    return KeyActivation(credential: credential, volumeUUID: media?.volumeUUID) {
        guard try KeyMedia.binding(credential) == media else { throw KeyMediaError.changed }
    }
}

private var nextVolumeScan = Date.distantPast
func findCredentialUrl(expectedDeviceId: String? = nil, preferred: URL? = nil) -> URL? {
    guard !credentialAccessBlocked else { return nil }
    let portable = Bundle.main.bundleURL.deletingLastPathComponent().appendingPathComponent(".one/credential.json")
    var candidates = [URL]()
    if let preferred { candidates.append(preferred) }
    candidates.append(portable)
    // Fast path never enumerates other volumes. Validate identity too: another
    // Key may now occupy the old mount path.
    if let found = candidates.first(where: { (try? loadCredential($0, expectedDeviceId: expectedDeviceId)) != nil }) { return found }
    guard !credentialAccessBlocked else { return nil }
    guard mayScanOtherKeyVolumes(expectedDeviceId: expectedDeviceId, preferred: preferred) else { return nil }
    // Event handlers give prompt recovery; this bounded fallback covers missed
    // mount notifications without scanning all disks every 500 ms.
    if Date() >= nextVolumeScan {
        nextVolumeScan = Date().addingTimeInterval(10)
        let volumes = FileManager.default.mountedVolumeURLs(includingResourceValuesForKeys: nil, options: [.skipHiddenVolumes]) ?? []
        candidates.append(contentsOf: volumes.map { $0.appendingPathComponent(".one/credential.json") })
    }
    var seen = Set<String>()
    return candidates
        .filter { seen.insert($0.standardizedFileURL.path).inserted }
        .first { url in
            guard !credentialAccessBlocked, let credential = try? loadCredential(url) else { return false }
            return expectedDeviceId == nil || credential.deviceId == expectedDeviceId
        }
}

final class ResidentLock {
    private let descriptor: Int32

    init(descriptor: Int32) { self.descriptor = descriptor }

    deinit {
        flock(descriptor, LOCK_UN)
        close(descriptor)
    }
}

func acquireResidentLock(deviceId: String) throws -> ResidentLock? {
    let applicationSupport = try FileManager.default.url(
        for: .applicationSupportDirectory,
        in: .userDomainMask,
        appropriateFor: nil,
        create: true
    )
    let directory = applicationSupport.appendingPathComponent("ONE", isDirectory: true)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    let digest = SHA256.hash(data: Data(deviceId.utf8)).map { String(format: "%02x", $0) }.joined()
    // v1 residents can remain offline while holding their legacy lock forever.
    // Use a stable v2 namespace, not a per-version lock: all repaired releases
    // still share one local owner per Key. Authenticated server arbitration
    // remains authoritative against older residents; never delete their locks.
    let target = directory.appendingPathComponent(residentLockFilename(digest: digest))
    let descriptor = open(target.path, O_CREAT | O_RDWR, S_IRUSR | S_IWUSR)
    guard descriptor >= 0 else { throw LauncherError.message("无法创建 ONE 驻留锁") }
    if flock(descriptor, LOCK_EX | LOCK_NB) != 0 {
        let lockError = errno
        close(descriptor)
        if lockError == EWOULDBLOCK { return nil }
        throw LauncherError.message("无法锁定 ONE 驻留进程")
    }
    return ResidentLock(descriptor: descriptor)
}

func macRecoveryJournal(deviceId: String) throws -> URL {
    let support = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
    let digest = SHA256.hash(data: Data(deviceId.utf8)).map { String(format: "%02x", $0) }.joined()
    return support.appendingPathComponent("ONE/runtime-recovery-\(digest).json")
}
@discardableResult
func recoverMacRuntimeOnMount(credential: URL, deviceId: String, preferPrevious: Bool = false) throws -> (record: MacRuntimeRecovery, status: String)? {
    _ = try loadCredential(credential, expectedDeviceId: deviceId)
    return try recoverMacRuntime(credential: credential, journal: macRecoveryJournal(deviceId: deviceId), preferPrevious: preferPrevious) { app in
        try runProcess("/usr/bin/codesign", ["--verify", "--deep", "--strict", app.path])
    }
}

func commandLineValue(_ name: String) -> String? {
    guard let index = CommandLine.arguments.firstIndex(of: name), CommandLine.arguments.indices.contains(index + 1) else { return nil }
    return CommandLine.arguments[index + 1]
}

func launchResidentCopy() throws {
    _ = installationId()
    guard let source = Bundle.main.executableURL else { throw LauncherError.message("ONE 启动器不完整") }
    let portableCredential = commandLineValue(credentialArgument).map { URL(fileURLWithPath: $0) } ?? Bundle.main.bundleURL.deletingLastPathComponent().appendingPathComponent(".one/credential.json")
    let volume = try KeyMedia.checkUSB(portableCredential)
    guard Bundle.main.bundleURL.deletingLastPathComponent().standardizedFileURL.path == volume.path else {
        throw KeyMediaError.notUSB
    }
    try launchResidentExecutable(source: source, version: launcherVersion, credential: portableCredential, resume: CommandLine.arguments.contains("--one-update-resume"))
}

func launchResidentExecutable(source: URL, version: String, credential: URL, resume: Bool) throws {
    guard version.range(of: #"^\d+(?:\.\d+){1,3}$"#, options: .regularExpression) != nil else { throw LauncherError.message("ONE 启动器版本无效") }
    let applicationSupport = try FileManager.default.url(
        for: .applicationSupportDirectory,
        in: .userDomainMask,
        appropriateFor: nil,
        create: true
    )
    let installDirectory = applicationSupport.appendingPathComponent("ONE", isDirectory: true)
    try FileManager.default.createDirectory(at: installDirectory, withIntermediateDirectories: true)
    guard let transition = try acquireMachineLease(directory: installDirectory, name: "machine-launch-v1.lock") else {
        throw LauncherError.message("ONE 正在切换或更新，请稍后再打开。无需反复点击。")
    }
    defer { withExtendedLifetime(transition) {} }
    // Reopening the same Key must preserve the resident, its running children
    // and its outbox. The installed owner does the fresh credential check.
    if try wakeInstalledMachineResident(support: installDirectory, version: version, credential: credential) { return }
    let sourceApp = source.deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
    guard sourceApp.pathExtension == "app" else { throw LauncherError.message("ONE 启动器应用不完整") }
    let residentApp = installDirectory.appendingPathComponent("ONEPresence-\(version).app")
    let target = try prepareRuntimeResidentBundle(source: sourceApp, target: residentApp) { app in
        try runProcess("/usr/bin/codesign", ["--verify", "--deep", "--strict", app.path])
    }

    // Explicit opening switches this OS user to one Key. Retire old permission
    // identities before the replacement reads any credential. Never kill by name.
    try stopInstalledMachineResidents(support: installDirectory)
    let process = Process()
    process.executableURL = target
    // The portable app must not read the credential itself. The installed
    // resident is the single process that receives removable-volume access,
    // discovers the Key and keeps proving its presence.
    process.arguments = [residentArgument, credentialArgument, credential.path]
    if resume { process.arguments?.append("--one-update-resume") }
    if !resume, commandLineValue(credentialArgument) == nil, commandLineValue(deviceArgument) == nil,
       sourceApp.lastPathComponent == "ONE for Mac.app",
       sourceApp.deletingLastPathComponent().appendingPathComponent(".one/credential.json").standardizedFileURL == credential.standardizedFileURL {
        var environment = ProcessInfo.processInfo.environment
        environment[MacUpdateOpenIntent.parentHint] = String(getpid())
        process.environment = environment
    }
    process.standardInput = FileHandle.nullDevice
    process.standardOutput = FileHandle.nullDevice
    process.standardError = FileHandle.nullDevice
    try process.run()
    // Serialize rapid double-clicks until the child owns the machine lease,
    // which it acquires before credential access or any permission prompt.
    for _ in 0..<30 {
        if residentLockOwners(installDirectory.appendingPathComponent("machine-presence-v1.lock")).contains(process.processIdentifier) { return }
        if !process.isRunning { throw LauncherError.message("ONE 未能启动，请重新打开同一枚 Key。无需重复安装。") }
        usleep(100_000)
    }
    throw LauncherError.message("ONE 启动尚未确认，请稍后重新打开同一枚 Key。")
}

func signNonce(_ nonce: String, credentialUrl: URL, deviceId: String) throws -> String {
    let credential = try loadCredential(credentialUrl, expectedDeviceId: deviceId)
    guard let privateData = base64UrlDecode(credential.privateKeyRaw), let nonceData = base64UrlDecode(nonce) else {
        throw LauncherError.message("ONE Key 挑战格式无效")
    }
    let privateKey = try Curve25519.Signing.PrivateKey(rawRepresentation: privateData)
    return base64UrlEncode(try privateKey.signature(for: nonceData))
}

func receiveText(_ task: URLSessionWebSocketTask) async throws -> String {
    switch try await task.receive() {
    case let .string(text): return text
    case let .data(data): return String(decoding: data, as: UTF8.self)
    @unknown default: throw LauncherError.message("ONE Key 在线连接返回未知消息")
    }
}

private enum ConnectionDiagnostic: String { case handshakeFailed = "handshake_failed", livenessFailed = "liveness_failed", loginFailed = "login_failed", receiverEnded = "receiver_ended" }
private func connectionDiagnostic(_ category: ConnectionDiagnostic) { NSLog("ONE connection transport: %@", category.rawValue) }

// One object belongs to exactly one authenticated socket and generation. It
// cannot grant Key authority; ping/pong only detects stale network transport.
final class LauncherLiveSocket: @unchecked Sendable {
    let task: URLSessionWebSocketTask
    let generation: UUID
    private let token = UUID()
    private let liveness: LauncherConnectionLiveness
    private let pingLock = NSLock()
    private var pendingPings: [UUID: Task<Void, Error>] = [:]
    private var readerAnnounced = false
    init(task: URLSessionWebSocketTask, generation: UUID) {
        self.task = task; self.generation = generation
        liveness = LauncherConnectionLiveness(sessionID: token, now: ProcessInfo.processInfo.systemUptime)
    }
    var active: Bool { liveness.isActive(sessionID: token) }
    var fresh: Bool { liveness.isFresh(sessionID: token, now: ProcessInfo.processInfo.systemUptime) }
    private func withPingLock<T>(_ body: () -> T) -> T { pingLock.lock(); defer { pingLock.unlock() }; return body() }
    func invalidate() {
        guard liveness.invalidate(sessionID: token) else { return }
        withPingLock { pendingPings.values.forEach { $0.cancel() }; pendingPings = [:] }
        task.cancel(with: .goingAway, reason: nil)
    }
    func receive(onStart: @escaping @Sendable () -> Void = {}) async throws -> String {
        try Task.checkCancellation(); guard active else { throw LauncherConnectionError.staleSession }
        do {
            let text: String = try await launcherSessionOperation(operation: { [self] in
                try Task.checkCancellation(); guard active else { throw LauncherConnectionError.staleSession }
                return try await withCheckedThrowingContinuation { continuation in
                    task.receive { result in
                        switch result {
                        case .failure(let error): continuation.resume(throwing: error)
                        case .success(.string(let text)): continuation.resume(returning: text)
                        case .success(.data(let data)): continuation.resume(returning: String(decoding: data, as: UTF8.self))
                        @unknown default: continuation.resume(throwing: LauncherConnectionError.staleSession)
                        }
                    }
                    let first = withPingLock { () -> Bool in if readerAnnounced { return false }; readerAnnounced = true; return true }
                    if first { onStart() }
                }
            }, monitor: { [liveness, token] in try await liveness.waitForInvalidation(sessionID: token) })
            try Task.checkCancellation(); guard active else { throw LauncherConnectionError.staleSession }
            _ = liveness.recordEvidence(sessionID: token, now: ProcessInfo.processInfo.systemUptime)
            return text
        } catch { invalidate(); throw error }
    }
    func send(_ message: URLSessionWebSocketTask.Message) async throws {
        try Task.checkCancellation(); guard active else { throw LauncherConnectionError.staleSession }
        let deadline = ProcessInfo.processInfo.systemUptime + 3
        do {
            let _: Void = try await boundedLauncherOperation(timeout: .seconds(3)) { [task] in try await task.send(message) }
            try Task.checkCancellation(); guard active else { throw LauncherConnectionError.staleSession }
            guard ProcessInfo.processInfo.systemUptime <= deadline else { throw LauncherConnectionError.timeout }
        } catch { invalidate(); throw error }
    }
    func ping() async throws {
        try Task.checkCancellation(); guard active else { throw LauncherConnectionError.staleSession }
        // Every caller gets a new probe, including reopen. Never reuse an old
        // resolved shared Task and mistake its cached result for a new pong.
        let pingID = UUID(), socket = task
        let deadline = ProcessInfo.processInfo.systemUptime + 5
        let work = Task<Void, Error> {
                try await boundedLauncherOperation(timeout: .seconds(5)) {
                    try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, Error>) in
                        socket.sendPing { error in
                            if let error { continuation.resume(throwing: error) } else { continuation.resume() }
                        }
                    }
                }
                guard ProcessInfo.processInfo.systemUptime <= deadline else { throw LauncherConnectionError.timeout }
        }
        withPingLock { pendingPings[pingID] = work }
        defer { _ = withPingLock { pendingPings.removeValue(forKey: pingID) } }
        do {
            try await work.value
            try Task.checkCancellation(); guard active else { throw LauncherConnectionError.staleSession }
            guard ProcessInfo.processInfo.systemUptime <= deadline else { throw LauncherConnectionError.timeout }
            _ = liveness.recordEvidence(sessionID: token, now: ProcessInfo.processInfo.systemUptime)
        } catch { invalidate(); throw error }
    }
    func monitor() async throws {
        while active {
            try await ping()
            // Idle sockets need no text messages. Foundation handles pong
            // outside receive(); a healthy idle connection is not a timeout.
            try await Task.sleep(for: .seconds(10))
        }
        throw LauncherConnectionError.staleSession
    }
}

func socketUrl(base: String, deviceId: String) throws -> URL {
    guard var components = URLComponents(string: base) else { throw LauncherError.message("ONE 服务地址无效") }
    components.scheme = components.scheme == "https" ? "wss" : "ws"
    components.path = "/api/one-key/launcher"
    components.queryItems = [URLQueryItem(name: "deviceId", value: deviceId), URLQueryItem(name: "installationId", value: installationId())]
    guard let url = components.url else { throw LauncherError.message("ONE 在线验证地址无效") }
    return url
}

func terminalReceiptBaseDirectory() throws -> URL {
    let support = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
    let root = support.appendingPathComponent("ONE/execution-receipts-v1", isDirectory: true)
    try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
    var info = stat()
    guard lstat(root.path, &info) == 0, (info.st_mode & S_IFMT) == S_IFDIR, info.st_uid == getuid(), chmod(root.path, 0o700) == 0 else { throw LauncherError.message("本机结果存储尚未就绪，本轮不会执行。") }
    return root
}

func connectLauncher(base: String, credentialUrl: URL, deviceId: String) async throws -> AuthenticatedLauncherConnection {
    let volumeUUID = try loadCredential(credentialUrl, expectedDeviceId: deviceId).volumeUUID
    // Check private storage before advertising durable receipt capability.
    _ = try terminalReceiptBaseDirectory()
    let task = URLSession.shared.webSocketTask(with: try socketUrl(base: base, deviceId: deviceId))
    var connected = false
    defer { if !connected { task.cancel(with: .goingAway, reason: nil) } }
    task.resume()
    let deadline = ProcessInfo.processInfo.systemUptime + 8
    do {
    let result = try await boundedLauncherOperation(timeout: .seconds(8)) {
    try Task.checkCancellation()
    let auth = try JSONDecoder().decode(SocketMessage.self, from: Data(try await receiveText(task).utf8))
    try Task.checkCancellation()
    guard auth.type == "auth_challenge", let challengeId = auth.challengeId, let nonce = auth.nonce else {
        throw LauncherError.message("ONE 在线验证握手失败")
    }
    let signature = try signNonce(nonce, credentialUrl: credentialUrl, deviceId: deviceId)
    try Task.checkCancellation()
    #if arch(arm64)
    let architecture = "arm64"
    #else
    let architecture = "x86_64"
    #endif
    let response = SocketAuthResponse(volumeUUID: volumeUUID, type: "auth_response", challengeId: challengeId, signature: signature, architecture: architecture, launcherVersion: launcherVersion)
    try await task.send(.string(String(decoding: try JSONEncoder().encode(response), as: UTF8.self)))
    try Task.checkCancellation()
    let ready = try JSONDecoder().decode(SocketMessage.self, from: Data(try await receiveText(task).utf8))
    guard ready.type == "ready", ready.deviceId == deviceId, let owner = ready.owner else { throw LauncherError.message("ONE Key 在线验证失败，请先更新网站服务。") }
    try Task.checkCancellation()
    return AuthenticatedLauncherConnection(task: task, owner: owner)
    }
    try Task.checkCancellation()
    guard ProcessInfo.processInfo.systemUptime <= deadline else { throw LauncherConnectionError.timeout }
    connected = true; return result
    } catch {
        connectionDiagnostic(.handshakeFailed)
        // Capture this attempt before defer cancels its uninstalled socket.
        throw LauncherCloseReason.handshakeFailure(error, closeCode: task.closeCode.rawValue)
    }
}

func compareVersions(_ left: String, _ right: String) throws -> Int {
    func parse(_ value: String) throws -> [Int] {
        let parts = value.split(separator: ".", omittingEmptySubsequences: false)
        guard (2...4).contains(parts.count) else { throw LauncherError.message("更新版本格式无效") }
        return try parts.map { part in
            guard !part.isEmpty, !(part.count > 1 && part.first == "0"), part.allSatisfy(\.isNumber), let number = Int(part) else {
                throw LauncherError.message("更新版本格式无效")
            }
            return number
        }
    }
    let a = try parse(left), b = try parse(right)
    for index in 0..<max(a.count, b.count) {
        let difference = (index < a.count ? a[index] : 0) - (index < b.count ? b[index] : 0)
        if difference != 0 { return difference < 0 ? -1 : 1 }
    }
    return 0
}

func verifyRuntimeUpdate(_ envelope: SignedRuntimeUpdate) throws -> RuntimeUpdateArtifact {
    guard let publicKeyBytes = base64UrlDecode(updatePublicKeyRaw), publicKeyBytes.count == 32,
          let payloadBytes = base64UrlDecode(envelope.payload), !payloadBytes.isEmpty, payloadBytes.count <= 128 * 1024,
          let signature = base64UrlDecode(envelope.signature), signature.count == 64 else {
        throw LauncherError.message("ONE 更新清单无效")
    }
    let publicKey = try Curve25519.Signing.PublicKey(rawRepresentation: publicKeyBytes)
    guard publicKey.isValidSignature(signature, for: payloadBytes) else { throw LauncherError.message("ONE 更新签名无效") }
    let payload = try JSONDecoder().decode(RuntimeUpdatePayload.self, from: payloadBytes)
    guard payload.schemaVersion == 1, payload.channel == "stable", (1...12).contains(payload.artifacts.count) else {
        throw LauncherError.message("ONE 更新清单无效")
    }
    #if arch(arm64)
    let architecture = "arm64"
    #else
    let architecture = "x86_64"
    #endif
    let candidates = try payload.artifacts.filter { item in
        guard item.platform == "macos", item.architecture == architecture || item.architecture == "universal" else { return false }
        guard let downloadUrl = URL(string: item.url), downloadUrl.scheme == "https", downloadUrl.user == nil, downloadUrl.password == nil,
              downloadUrl.fragment == nil, item.size > 0, item.size <= Int64(512 * 1024 * 1024),
              item.sha256.range(of: "^[a-f0-9]{64}$", options: .regularExpression) != nil else {
            throw LauncherError.message("ONE 更新制品无效")
        }
        return try compareVersions(item.version, launcherVersion) > 0
    }
    guard let selected = try candidates.sorted(by: { try compareVersions($0.version, $1.version) > 0 }).first else {
        throw LauncherError.message("没有适用于这台电脑的新版 ONE")
    }
    return selected
}

func sha256File(_ url: URL) throws -> String {
    let handle = try FileHandle(forReadingFrom: url)
    defer { try? handle.close() }
    var digest = SHA256()
    while let data = try handle.read(upToCount: 1024 * 1024), !data.isEmpty { digest.update(data: data) }
    return digest.finalize().map { String(format: "%02x", $0) }.joined()
}

func runProcess(_ executable: String, _ arguments: [String]) throws {
    let process = Process()
    process.executableURL = URL(fileURLWithPath: executable)
    process.arguments = arguments
    process.standardOutput = FileHandle.nullDevice
    process.standardError = FileHandle.nullDevice
    try process.run()
    process.waitUntilExit()
    guard process.terminationStatus == 0 else { throw LauncherError.message("ONE 更新安装校验失败") }
}

func normalizeMacBundleOnFAT(_ bundle: URL) throws {
    try runProcess("/usr/sbin/dot_clean", ["-m", bundle.path])
    try runProcess("/usr/bin/xattr", ["-cr", bundle.path])
    try runProcess("/usr/bin/codesign", ["--force", "--deep", "--sign", "-", bundle.path])
    try runProcess("/usr/sbin/dot_clean", ["-m", bundle.path])
    try runProcess("/usr/bin/codesign", ["--verify", "--deep", "--strict", bundle.path])
}

func verifyFATVolumeAfterUpdate(_ volumeRoot: URL) throws {
    var lastError: Error?
    for attempt in 1...3 {
        do {
            try runProcess("/bin/sync", [])
            // Resolve by mounted volume path, never by a cached disk number:
            // macOS can renumber removable devices while test images or other
            // Keys are attached.
            try runProcess("/usr/sbin/diskutil", ["verifyVolume", volumeRoot.path])
            return
        } catch {
            lastError = error
            if attempt < 3 { Thread.sleep(forTimeInterval: 2) }
        }
    }
    throw lastError ?? LauncherError.message("ONE Key 文件系统校验失败")
}

func installRuntimeUpdate(_ artifact: RuntimeUpdateArtifact, credentialUrl: URL, requestId: String = "", progress: (String) async -> Void) async throws -> URL {
    let original = try loadCredential(credentialUrl)
    let credentialBefore = try Data(contentsOf: credentialUrl)
    func verifyTarget() throws {
        guard try loadCredential(credentialUrl, expectedDeviceId: original.deviceId).volumeUUID == original.volumeUUID,
              try Data(contentsOf: credentialUrl) == credentialBefore else { throw KeyMediaError.changed }
    }
    guard let downloadUrl = URL(string: artifact.url) else { throw LauncherError.message("ONE 更新地址无效") }
    let downloadConfiguration = URLSessionConfiguration.ephemeral
    downloadConfiguration.timeoutIntervalForRequest = 30
    downloadConfiguration.timeoutIntervalForResource = 240
    let downloadSession = URLSession(configuration: downloadConfiguration)
    defer { downloadSession.invalidateAndCancel() }
    let (downloaded, response) = try await downloadSession.download(from: downloadUrl)
    guard let http = response as? HTTPURLResponse, http.statusCode == 200 else { throw LauncherError.message("下载 ONE 更新失败") }
    await progress("verifying")
    let attributes = try FileManager.default.attributesOfItem(atPath: downloaded.path)
    guard (attributes[.size] as? NSNumber)?.int64Value == artifact.size,
          try sha256File(downloaded) == artifact.sha256 else { throw LauncherError.message("ONE 更新文件校验失败") }

    // FAT32 cannot store macOS extended attributes. Expanding and clearing
    // quarantine directly on the Key creates AppleDouble sidecars and makes
    // `xattr -cr` fail. Validate and de-quarantine on the local APFS volume,
    // then copy the already verified bundle to a same-volume USB staging area.
    let localStaging = FileManager.default.temporaryDirectory.appendingPathComponent("ONE-update-\(UUID().uuidString)", isDirectory: true)
    try FileManager.default.createDirectory(at: localStaging, withIntermediateDirectories: true)
    defer { try? FileManager.default.removeItem(at: localStaging) }
    try runProcess("/usr/bin/ditto", ["-x", "-k", "--norsrc", "--noextattr", downloaded.path, localStaging.path])
    let candidates = [localStaging.appendingPathComponent("ONE.app"), localStaging.appendingPathComponent("ONE for Mac.app")]
    guard let stagedApp = candidates.first(where: { FileManager.default.fileExists(atPath: $0.path) }) else {
        throw LauncherError.message("Mac 更新包不完整")
    }
    try runProcess("/usr/bin/codesign", ["--verify", "--deep", "--strict", stagedApp.path])
    // The package is authenticated by ONE's Ed25519 release signature before
    // extraction. Remove download quarantine only from that verified staged app,
    // then verify its code signature again before it can replace the USB copy.
    try runProcess("/usr/bin/xattr", ["-cr", stagedApp.path])
    try runProcess("/usr/bin/codesign", ["--verify", "--deep", "--strict", stagedApp.path])

    try verifyTarget()
    let oneDirectory = credentialUrl.deletingLastPathComponent()
    let volumeRoot = oneDirectory.deletingLastPathComponent()
    let target = volumeRoot.appendingPathComponent("ONE for Mac.app", isDirectory: true)
    guard FileManager.default.fileExists(atPath: target.path) else { throw LauncherError.message("U 盘中没有找到 Mac 启动器") }
    // Keep the install rename inside the volume root. Moving a directory from a
    // nested staging directory into the root can leave an invalid `..` cluster
    // on FAT32. The hidden sibling is fully copied and verified before the
    // current launcher is touched.
    let usbStagedApp = volumeRoot.appendingPathComponent(".one-macos-update-\(UUID().uuidString).app", isDirectory: true)
    defer { try? FileManager.default.removeItem(at: usbStagedApp) }
    try FATSafeFileOperations.copyTree(from: stagedApp, to: usbStagedApp)
    // Match the factory writer: FAT32 stores macOS metadata in AppleDouble
    // files, so normalize and ad-hoc sign the already release-authenticated
    // bundle on the target volume before it is allowed to replace the launcher.
    try normalizeMacBundleOnFAT(usbStagedApp)
    try verifyTarget()

    await progress("installing")
    let backupDirectory = oneDirectory.appendingPathComponent("update-backups", isDirectory: true)
    try FileManager.default.createDirectory(at: backupDirectory, withIntermediateDirectories: true)
    let backup = backupDirectory.appendingPathComponent("ONE-for-Mac-\(launcherVersion).app", isDirectory: true)
    if FileManager.default.fileExists(atPath: backup.path) { try FileManager.default.removeItem(at: backup) }
    // Backups may live below `.one`, but they must be copied rather than
    // renamed across FAT32 parents. Only the final staged -> target rename is
    // used, and both paths share the volume-root parent.
    try FATSafeFileOperations.copyTree(from: target, to: backup)
    try normalizeMacBundleOnFAT(backup)
    try verifyTarget()
    let deviceId = original.deviceId
    let journal = try macRecoveryJournal(deviceId: deviceId)
    let recovery = try prepareMacRuntimeRecovery(credential: credentialUrl, staged: usbStagedApp, journal: journal, requestId: requestId, version: artifact.version)
    let previous = volumeRoot.appendingPathComponent(recovery.previousName)
    do {
        try FileManager.default.moveItem(at: target, to: previous)
        try FileManager.default.moveItem(at: usbStagedApp, to: target)
        try runProcess("/usr/bin/codesign", ["--verify", "--deep", "--strict", target.path])
        try verifyFATVolumeAfterUpdate(volumeRoot)
        try recoverMacRuntimeOnMount(credential: credentialUrl, deviceId: deviceId)
    } catch {
        do {
            try recoverMacRuntimeOnMount(credential: credentialUrl, deviceId: deviceId)
        } catch {
            throw LauncherError.message("更新已暂停，请插回同一枚 ONE Key；连接恢复后会自动校验或恢复启动器")
        }
        throw LauncherError.message("新版 Mac 启动器无法安装，已恢复旧版")
    }
    return target
}

@MainActor
final class ExecutionProjectPicker {
    static let shared = ExecutionProjectPicker()
    var ownership = WorkFolderPickerOwnership()
    var panel: NSOpenPanel?
    func cancel(_ attemptId: String) {
        guard ownership.owns(attemptId) else { return }
        panel?.cancel(nil)
    }
}

@MainActor
func executionProject(deviceId: String, projectKey: String? = nil, change: Bool = false, attemptId: String? = nil, valid: () -> Bool = { true }) throws -> String? {
  try MacWorkFolderConfiguration.resolve(defaults: oneDefaults(), deviceId: deviceId, projectKey: projectKey, change: change) {
    let picker = ExecutionProjectPicker.shared, request = attemptId ?? "settings-\(UUID().uuidString)"
    guard picker.ownership.begin(request) else { throw LocalFileFailure.message("电脑上还有一个文件夹选择窗口。请先完成或取消该窗口，本轮尚未操作文件。") }
    defer { picker.panel = nil; picker.ownership.finish(request) }
    NSApplication.shared.activate(ignoringOtherApps: true)
    let panel = NSOpenPanel()
    picker.panel = panel
    panel.title = "选择 ONE 工作文件夹"
    panel.message = "ONE 默认在这里做文件，以后可以在设置中更换。选择后，ONE 的文件工具可以在这里读取和按要求创建、修改文件，不代表全盘授权；其他执行工具仍受各自权限限制。"
    if projectKey != nil {
        panel.title = "选择项目文件夹"
        panel.message = "可新建文件夹，或选择已有文件夹。ONE 将在这里按要求读取、创建和修改本项目的文件。可以在项目里更换。"
    }
    panel.canCreateDirectories = true
    panel.prompt = "在这里工作"
    panel.canChooseDirectories = true
    panel.canChooseFiles = false
    panel.allowsMultipleSelection = false
    guard panel.runModal() == .OK, valid(), let path = panel.url?.path else { return nil }
    return path
  }
}

@MainActor
func codexApplications() -> [URL] {
    var apps = [URL]()
    for identifier in ["com.openai.codex", "com.openai.chat", "com.openai.chatgpt"] {
        if let app = NSWorkspace.shared.urlForApplication(withBundleIdentifier: identifier) { apps.append(app) }
    }
    for root in [URL(fileURLWithPath: "/Applications"), FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Applications")] {
        for name in ["ChatGPT.app", "Codex.app"] { apps.append(root.appendingPathComponent(name)) }
    }
    return apps
}

@MainActor
func selectCodexRuntime() -> String? {
    NSApplication.shared.activate(ignoringOtherApps: true)
    let panel = NSOpenPanel()
    panel.title = "选择 Codex 应用或命令行程序"
    panel.message = "ONE 未自动找到 Codex。请选择已安装的 ChatGPT/Codex 应用，或 codex 程序；取消不会安装或修改任何软件。"
    panel.prompt = "使用此 Codex"
    panel.canChooseFiles = true; panel.canChooseDirectories = false
    panel.treatsFilePackagesAsDirectories = false; panel.allowsMultipleSelection = false
    guard panel.runModal() == .OK else { return nil }
    return panel.url?.path
}

func codexExecutable(credentialUrl: URL, allowSelection: Bool = true) async -> String? {
    if !allowSelection { return await oneGatewayCodex(credentialUrl: credentialUrl)?.path }
    if let installed = try? managedCodexInstalled(credentialUrl: credentialUrl), isCodexRuntime(installed.path) { return installed.path }
    let volumeRoot = credentialUrl.deletingLastPathComponent().deletingLastPathComponent()
    let key = "one.execution.codex.path"
    let apps = await codexApplications()
    let candidates = codexRuntimeCandidates(saved: oneDefaults().string(forKey: key), resources: Bundle.main.resourceURL, volume: volumeRoot, applications: apps, home: FileManager.default.homeDirectoryForCurrentUser, path: ProcessInfo.processInfo.environment["PATH"] ?? "")
    if let found = await Task.detached(operation: { candidates.first(where: isCodexRuntime) }).value {
        oneDefaults().set(found, forKey: key)
        return found
    }
    oneDefaults().removeObject(forKey: key)
    if !allowSelection { return nil }
    guard let selected = await selectCodexRuntime() else { return nil }
    let choices = selected.hasSuffix(".app")
        ? codexRuntimeCandidates(saved: nil, resources: nil, volume: volumeRoot, applications: [URL(fileURLWithPath: selected)], home: FileManager.default.homeDirectoryForCurrentUser, path: "").filter { $0.hasPrefix(selected + "/") }
        : [selected]
    guard let found = await Task.detached(operation: { choices.first(where: isCodexRuntime) }).value else { return nil }
    oneDefaults().set(found, forKey: key)
    return found
}

func oneGatewayCodex(credentialUrl: URL) async -> (path: String, version: String, source: String)? {
    let volume = credentialUrl.deletingLastPathComponent().deletingLastPathComponent()
    let apps = await codexApplications()
    let managedRoot = (try? managedCodexRoot().path) ?? ""
    let candidates = codexRuntimeCandidates(saved: oneDefaults().string(forKey: "one.execution.codex.path"), resources: Bundle.main.resourceURL, volume: volume, applications: apps, home: FileManager.default.homeDirectoryForCurrentUser, path: ProcessInfo.processInfo.environment["PATH"] ?? "")
        .filter { managedRoot.isEmpty || !$0.hasPrefix(managedRoot + "/") }
    if let existing = await Task.detached(operation: { discoverCompatibleCodex(candidates) }).value {
        return (existing.path, existing.version, "existing")
    }
    if let managed = try? managedCodexInstalled(credentialUrl: credentialUrl),
       await Task.detached(operation: { discoverCompatibleCodex([managed.path]) != nil }).value {
        return (managed.path, managed.version, "managed")
    }
    return nil
}

func managedCodexRoot() throws -> URL {
    try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
        .appendingPathComponent("ONE/executors", isDirectory: true)
}
func runtimeArchitecture() -> String {
    #if arch(arm64)
    return "arm64"
    #else
    return "x86_64"
    #endif
}
func managedCodexInstalled(credentialUrl: URL) throws -> (path: String, version: String)? {
    let credential = try JSONDecoder().decode(DeviceCredential.self, from: Data(contentsOf: credentialUrl))
    guard let origin = URL(string: credential.serverBaseUrl) else { throw ManagedCodexError.invalid }
    return try installedManagedCodex(root: managedCodexRoot(), publicKey: executorPublicKeyRaw, origin: origin, architecture: runtimeArchitecture())
}
@MainActor
func confirmManagedCodex(_ release: ManagedCodexRelease) -> Bool {
    NSApplication.shared.activate(ignoringOtherApps: true)
    let alert = NSAlert()
    alert.messageText = "准备 ONE 本机执行工具"
    alert.informativeText = "将下载官方 Codex \(release.version)（约 \(max(1, release.size / 1024 / 1024)) MB），来源经 ONE 校验。安装到本机 ONE 专用目录，不需要第三方登录，不改现有 Codex 配置。工作文件夹授权仍单独选择。"
    alert.addButton(withTitle: "下载并准备"); alert.addButton(withTitle: "暂不准备")
    return alert.runModal() == .alertFirstButtonReturn
}

// Finder-launched processes do not inherit shell proxy variables. Honor the
// user's configured system HTTP proxies without hard-coding a proxy service.
func executionEnvironment() -> [String: String] {
    var environment = ProcessInfo.processInfo.environment
    guard let settings = CFNetworkCopySystemProxySettings()?.takeRetainedValue() as? [String: Any] else { return environment }
    for (prefix, variable) in [("HTTP", "HTTP_PROXY"), ("HTTPS", "HTTPS_PROXY")] {
        guard environment[variable] == nil, environment[variable.lowercased()] == nil,
              environment["ALL_PROXY"] == nil, environment["all_proxy"] == nil,
              (settings[prefix + "Enable"] as? NSNumber)?.boolValue == true,
              let host = settings[prefix + "Proxy"] as? String,
              let port = settings[prefix + "Port"] as? Int, (1...65535).contains(port) else { continue }
        var url = URLComponents()
        url.scheme = "http"; url.host = host; url.port = port
        if let value = url.url?.absoluteString { environment[variable] = value }
    }
    if environment["NO_PROXY"] == nil, environment["no_proxy"] == nil {
        let exceptions = (settings["ExceptionsList"] as? [String] ?? []).map { $0.hasPrefix("*.") ? String($0.dropFirst()) : $0 }
        environment["NO_PROXY"] = (["localhost", "127.0.0.1", "::1"] + exceptions).joined(separator: ",")
    }
    return environment
}

final class CodexExecutionRunner: @unchecked Sendable {
    private var socket: URLSessionWebSocketTask?
    private let deviceId: String
    private var credentialUrl: URL
    let owner: ExecutionOwner
    private let outbox: TerminalReceiptOutbox
    private let lock = NSLock()
    private var processes: [String: Process] = [:]
    private var processTrees: [String: CodexProcessTree] = [:]
    private var appServers: [String: CodexAppServerController] = [:]
    private var appServerInputs: [String: CodexAppServerInput] = [:]
    private var threadIds: [String: String] = [:]
    private var projectPaths: [String: String] = [:]
    private var lastResponses: [String: String] = [:]
    private var toolFailures = Set<String>()
    private var commandLifecycles: [String: CodexCommandLifecycle] = [:]
    private var cancelled = Set<String>()
    private var finishing = Set<String>()
    private var preparing = Set<String>()
    private var rounds: [String: Int] = [:]
    private var outputBuffers: [String: String] = [:]
    private var errorBuffers: [String: String] = [:]
    private var identities: [String: ExecutionReceiptIdentity] = [:]
    private var unsavedTerminals: [String: ExecutionTerminalReceipt] = [:]
    private var replayInFlight = false

    init(socket: URLSessionWebSocketTask, deviceId: String, credentialUrl: URL, owner: ExecutionOwner) throws {
        self.socket = socket
        self.deviceId = deviceId
        self.credentialUrl = credentialUrl
        self.owner = owner
        let digest = ExecutionTerminalReceipt.hash(fields: [owner.workspaceId, owner.userId, deviceId, installationId()])
        outbox = try TerminalReceiptOutbox(root: terminalReceiptBaseDirectory().appendingPathComponent(digest, isDirectory: true), workspaceId: owner.workspaceId, userId: owner.userId, deviceId: deviceId, installationId: installationId())
        try outbox.recoverInterrupted()
    }

    func matches(deviceId: String, owner: ExecutionOwner) -> Bool { self.deviceId == deviceId && self.owner == owner }

    // Called only after a fresh authenticated ready for this exact owner/Key.
    func attach(_ socket: URLSessionWebSocketTask, credentialUrl: URL, valid: () -> Bool) -> Bool {
        synchronized {
            guard valid() else { return false }
            self.socket = socket; self.credentialUrl = credentialUrl; return true
        }
    }

    func detach(_ socket: URLSessionWebSocketTask) {
        synchronized { if self.socket === socket { self.socket = nil } }
    }

    func replay() async {
        guard synchronized({ if replayInFlight { return false }; replayInFlight = true; return true }) else { return }
        defer { synchronized { replayInFlight = false } }
        let awaitingStorage = synchronized { Array(unsavedTerminals.values) }
        for receipt in awaitingStorage {
            do {
                _ = try outbox.persist(receipt)
                synchronized { unsavedTerminals.removeValue(forKey: receipt.attemptId) }
            } catch { receiptDiagnostic(.outboxBlocked); return }
        }
        do {
            for receipt in try outbox.pending() {
                receiptDiagnostic(.pendingReplay)
                await transmitReceipt(receipt)
            }
        } catch { receiptDiagnostic(.outboxBlocked) }
    }

    func acknowledge(_ message: SocketMessage) {
        guard let receiptId = message.receiptId, let receiptHash = message.receiptHash, let attemptId = message.attemptId, let taskId = message.taskId, let round = message.round, message.deviceId == deviceId, message.installationId == installationId(), message.workspaceId == owner.workspaceId, message.userId == owner.userId else { receiptDiagnostic(.acknowledgementRejected); return }
        let identity = ExecutionReceiptIdentity(workspaceId: owner.workspaceId, userId: owner.userId, deviceId: deviceId, installationId: installationId(), attemptId: attemptId, taskId: taskId, round: round)
        do {
            let accepted = try outbox.acknowledge(ExecutionTerminalAcknowledgement(accepted: message.accepted == true, receiptId: receiptId, receiptHash: receiptHash, identity: identity, disposition: message.disposition ?? ""))
            receiptDiagnostic(accepted ? .resultAcknowledged : .acknowledgementRejected)
        } catch { receiptDiagnostic(.acknowledgementRejected) }
    }

    func start(taskId: String, instruction: String, resume: Bool, round: Int, attemptId: String, owner: ExecutionOwner, gateway: CodexGatewayConfiguration? = nil, taskBinding: ExecutionTaskBinding? = nil, projectKey: String? = nil) {
        guard self.owner == owner else { receiptDiagnostic(.acknowledgementRejected); return }
        let identity = ExecutionReceiptIdentity(workspaceId: owner.workspaceId, userId: owner.userId, deviceId: deviceId, installationId: installationId(), attemptId: attemptId, taskId: taskId, round: round)
        do {
            guard synchronized({ unsavedTerminals.isEmpty }) else { throw TerminalOutboxFailure.persistence }
            guard try outbox.reserve(identity) else { Task { await replay() }; return }
        } catch {
            receiptDiagnostic(.outboxBlocked)
            Task { await deliveryError(identity: identity, phase: "not_started") }
            return
        }
        let accepted = synchronized { () -> Bool in
            if processes[taskId] != nil || preparing.contains(taskId) { return false }
            if let previous = identities[taskId], finishing.contains(previous.attemptId) { return false }
            preparing.insert(taskId); rounds[taskId] = round; identities[taskId] = identity
            commandLifecycles[identity.attemptId] = CodexCommandLifecycle(attemptId: identity.attemptId)
            return true
        }
        guard accepted else {
            Task { await send(taskId: taskId, kind: "error", text: "上一轮的本机进程或授权窗口尚未退出，请关闭窗口后再执行；本次未启动，也不会自动重跑。", status: "failed", identity: identity) }
            return
        }
        Task { await self.run(taskId: taskId, instruction: instruction, resume: resume, gateway: gateway, identity: identity, taskBinding: taskBinding, projectKey: projectKey) }
    }

    func cancel(taskId: String, attemptId: String, round: Int) {
        let requested = ExecutionReceiptIdentity(workspaceId: owner.workspaceId, userId: owner.userId,
            deviceId: deviceId, installationId: installationId(), attemptId: attemptId, taskId: taskId, round: round)
        do {
            if let receipt = try outbox.receiptForReplay(requested) {
                Task {
                    await transmitReceipt(receipt)
                    await recoveryStatus(identity: requested, state: "receipt_replayed")
                }
                return
            }
            if try outbox.isAcknowledged(requested) {
                Task { await recoveryStatus(identity: requested, state: "receipt_acknowledged") }
                return
            }
        } catch {
            Task { await recoveryStatus(identity: requested, state: "checking") }
            return
        }
        let value = synchronized { () -> (Process?, CodexProcessTree?, ExecutionReceiptIdentity)? in
            guard let identity = identities[taskId], identity.attemptId == attemptId, identity.round == round, !finishing.contains(attemptId), processes[taskId] != nil || preparing.contains(taskId), (try? outbox.hasTerminal(identity)) != true, unsavedTerminals[attemptId] == nil else { return nil }
            cancelled.insert(identity.attemptId)
            return (processes[taskId], processTrees[identity.attemptId], identity)
        }
        guard let (process, processTree, identity) = value else {
            let state = synchronized { () -> String in
                guard identities[taskId] == requested else { return "not_found" }
                return finishing.contains(attemptId) || unsavedTerminals[attemptId] != nil ? "checking" : "not_found"
            }
            // Missing memory after a resident restart is not proof that an old
            // tool exited. This diagnostic cannot settle or clear any hold.
            Task { await recoveryStatus(identity: requested, state: state) }
            return
        }
        Task { await recoveryStatus(identity: requested, state: "active") }
        if process != nil {
            let managed = synchronized { (appServers[identity.attemptId], appServerInputs[identity.attemptId]) }
            if let controller = managed.0 {
                Task {
                    // Join the one exact turn/interrupt worker, not a process
                    // signal. Keep stdin open until both RPC ACK and terminal
                    // have arrived (or the bounded confirmation has failed).
                    let confirmed = await controller.requestInterrupt()
                    managed.1?.close()
                    if !confirmed, let processTree { _ = await processTree.requestCancellation() }
                }
                return
            }
            // Native SIGINT lets Codex interrupt its turn and clean up tools;
            // bounded fallback is restricted to this attempt's owned tree.
            if let processTree { Task { _ = await processTree.requestCancellation() } }
            // The server makes the stop button effective immediately, but a
            // terminal receipt is proof of process/pipe completion, not merely
            // a signal sent. run() publishes it after the EOF barrier below.
            return
        }
        // Preparing is still owned by run(). Close only this attempt's picker,
        // then let that worker unwind and publish its unstarted terminal. An
        // early receipt here would claim "stopped" while the modal is live.
        scheduleWorkFolderCancellation {
            MainActor.assumeIsolated { ExecutionProjectPicker.shared.cancel(identity.attemptId) }
        }
    }

    private func finishPreparation(identity: ExecutionReceiptIdentity, text: String, status: String = "failed") async {
        let stopped = synchronized { () -> Bool? in
            guard identities[identity.taskId] == identity, processes[identity.taskId] == nil else { return nil }
            preparing.remove(identity.taskId); finishing.insert(identity.attemptId)
            return cancelled.contains(identity.attemptId)
        }
        guard let stopped else { return }
        await send(taskId: identity.taskId, kind: stopped ? "status" : "error",
            text: stopped ? "已停止，本机任务尚未开始。" : text,
            status: stopped ? "cancelled" : status, identity: identity)
    }

    private func run(taskId: String, instruction: String, resume: Bool, gateway: CodexGatewayConfiguration?, identity: ExecutionReceiptIdentity, taskBinding: ExecutionTaskBinding?, projectKey: String?) async {
        func report(taskId: String, kind: String, text: String? = nil, providerThreadId: String? = nil, targetName: String? = nil, status: String? = nil, error: String? = nil) async {
            await send(taskId: taskId, kind: kind, text: text, providerThreadId: providerThreadId, targetName: targetName, status: status, identity: identity, error: error)
        }
        defer { synchronized { preparing.remove(taskId); commandLifecycles.removeValue(forKey: identity.attemptId); finishing.remove(identity.attemptId) } }
        if synchronized({ cancelled.contains(identity.attemptId) }) {
            await finishPreparation(identity: identity, text: "已停止，本机任务尚未开始。", status: "cancelled")
            return
        }
        let alreadyRunning = synchronized { processes[taskId] != nil }
        if managedCodexActivity.isActive() { await finishPreparation(identity: identity, text: "正在准备本机执行工具，本轮尚未操作文件，请准备完成后再执行"); return }
        if alreadyRunning { await report(taskId: taskId, kind: "error", text: "Codex 正在执行当前任务", status: "failed"); return }
        guard let executable = await codexExecutable(credentialUrl: credentialUrl, allowSelection: gateway == nil) else {
            await finishPreparation(identity: identity, text: gateway != nil ? "尚未找到执行工具。请在设置 → 本机执行中准备工具，然后重新执行；本轮未操作文件，不需要个人 Codex 登录。" : "尚未连接可用的 Codex，或已取消选择。请安装 Codex 并登录，或执行时选择已有应用。更新 ONE 不会自动安装 Codex。")
            return
        }
        let authenticated = gateway != nil ? true : await Task.detached { probeCodex(executable, arguments: ["login", "status"])?.status == 0 }.value
        guard authenticated else {
            await finishPreparation(identity: identity, text: "已找到 Codex，但无法确认登录状态。请先在 Codex 完成登录，再重新执行；ONE 不会读取或上传你的登录凭证。")
            return
        }
        if synchronized({ cancelled.contains(identity.attemptId) }) {
            await finishPreparation(identity: identity, text: "已停止，本机任务尚未开始。", status: "cancelled")
            return
        }

        // A new resident has empty in-memory maps. Restore only this exact
        // server-owned task; never substitute today's folder or a new thread.
        if resume && taskBinding == nil {
            await finishPreparation(identity: identity, text: "原任务的目录与会话绑定尚未确认，本轮不会改用当前目录或新会话重跑。")
            return
        }
        if let taskBinding {
            guard taskBinding.projectKey == projectKey else {
                await finishPreparation(identity: identity, text: "执行任务与项目授权不一致，本轮未操作文件。")
                return
            }
            do {
                let restored = try taskBinding.authorizedRoot(defaults: oneDefaults(), workspaceId: owner.workspaceId,
                    userId: owner.userId, deviceId: deviceId, installationId: installationId(), taskId: taskId, requireThread: resume)
                synchronized {
                    projectPaths[taskId] = restored
                    if let thread = taskBinding.providerThreadId { threadIds[taskId] = thread }
                }
            } catch { await finishPreparation(identity: identity, text: error.localizedDescription); return }
        }
        var projectPath = synchronized { projectPaths[taskId] }
        let configuredPath: String?
        do { configuredPath = try MacWorkFolderConfiguration.configured(defaults: oneDefaults(), deviceId: deviceId, projectKey: projectKey) }
        catch {
            await finishPreparation(identity: identity, text: error.localizedDescription)
            return
        }
        if let projectPath, projectPath != configuredPath {
            await finishPreparation(identity: identity, text: "ONE 工作文件夹已更换。请回到这件事继续，本轮不会在原文件夹里执行。")
            return
        }
        if projectPath == nil {
            await report(taskId: taskId, kind: "status", text: configuredPath == nil ? "请在电脑上选择工作文件夹" : "正在确认已选择的工作目录：\(configuredPath!)", status: "selecting_target")
            do { projectPath = try await executionProject(deviceId: deviceId, projectKey: projectKey, attemptId: identity.attemptId) }
            catch {
                await finishPreparation(identity: identity, text: error.localizedDescription)
                return
            }
        }
        guard let projectPath else {
            await finishPreparation(identity: identity, text: "没有选择执行文件夹", status: "cancelled")
            return
        }
        if synchronized({ cancelled.contains(identity.attemptId) }) {
            await finishPreparation(identity: identity, text: "已停止，本机任务尚未开始。", status: "cancelled")
            return
        }
        let threadId = synchronized { projectPaths[taskId] = projectPath; return threadIds[taskId] }

        if let gateway {
            await runManagedAppServer(taskId: taskId, instruction: instruction,
                executable: executable, projectPath: projectPath,
                resumeThreadId: resume ? threadId : nil, gateway: gateway, identity: identity)
            return
        }

        let process = Process()
        var processTree: CodexProcessTree?
        defer { processTree?.finish() }
        let stdout = Pipe(), stderr = Pipe(), stdin = Pipe()
        process.executableURL = URL(fileURLWithPath: executable)
        process.environment = executionEnvironment()
        var arguments = ["exec", "--json", "--sandbox", "workspace-write", "--skip-git-repo-check", "-C", projectPath]
        if resume, let threadId { arguments += ["resume", threadId, "-"] } else { arguments.append("-") }
        process.arguments = arguments
        process.standardOutput = stdout
        process.standardError = stderr
        process.standardInput = stdin
        let processExit = CodexProcessExit(process: process)

        do {
            synchronized { lastResponses.removeValue(forKey: taskId); toolFailures.remove(taskId) }
            let launched = try synchronized { () throws -> Bool in
                guard !cancelled.contains(identity.attemptId) else { return false }
                try process.run()
                // Capture the real root before sending any task on stdin.
                // A session number in tool output is never an OS process ID.
                let tree = try CodexProcessTree.begin(rootPID: process.processIdentifier, attemptId: identity.attemptId)
                processTree = tree; processTrees[identity.attemptId] = tree; processes[taskId] = process
                return true
            }
            guard launched else {
                await finishPreparation(identity: identity, text: "已停止，本机任务尚未开始。", status: "cancelled")
                return
            }
            // Read both pipes through EOF. Process exit alone is not an output
            // barrier; each event is awaited before publishing the terminal.
            try? stdout.fileHandleForWriting.close()
            try? stderr.fileHandleForWriting.close()
            let outputReader = Task.detached { [self] in
                var pending = Data()
                while true {
                    let chunk = stdout.fileHandleForReading.availableData
                    if chunk.isEmpty { break }
                    pending.append(chunk)
                    while let newline = pending.firstIndex(of: 10) {
                        let line = String(decoding: pending[..<newline], as: UTF8.self)
                        pending.removeSubrange(...newline)
                        await consume(taskId: taskId, line: line, targetName: projectPath, identity: identity)
                    }
                }
                if !pending.isEmpty { await consume(taskId: taskId, line: String(decoding: pending, as: UTF8.self), targetName: projectPath, identity: identity) }
            }
            let errorReader = Task.detached { [self] in
                while true {
                    let data = stderr.fileHandleForReading.availableData
                    if data.isEmpty { break }
                    synchronized {
                        let combined = (errorBuffers[taskId] ?? "") + String(decoding: data, as: UTF8.self)
                        errorBuffers[taskId] = String(combined.suffix(4000))
                    }
                }
            }
            await report(taskId: taskId, kind: "status", text: "\(resume ? "继续执行" : "开始执行") · 工作位置：\(projectPath)", targetName: projectPath, status: "running")
            try synchronized {
                if !cancelled.contains(identity.attemptId) {
                    try stdin.fileHandleForWriting.write(contentsOf: Data(instruction.utf8))
                }
                try? stdin.fileHandleForWriting.close()
            }
            let exitCode = await processExit.value()
            await outputReader.value
            await errorReader.value
            let result = synchronized { () -> (Bool, String?, String, Bool, Bool) in
                // Close registration and capture cancellation in one lock, so
                // a stop cannot sneak between the snapshot and terminal join.
                finishing.insert(identity.attemptId)
                processes.removeValue(forKey: taskId)
                processTrees.removeValue(forKey: identity.attemptId)
                let wasCancelled = cancelled.contains(identity.attemptId)
                let finalResponse = lastResponses[taskId]
                let errorText = errorBuffers.removeValue(forKey: taskId) ?? ""
                outputBuffers.removeValue(forKey: taskId)
                let lifecycle = commandLifecycles[identity.attemptId]
                return (wasCancelled, finalResponse, errorText.trimmingCharacters(in: .whitespacesAndNewlines),
                        lifecycle?.hasUnconfirmedCommands == true, lifecycle?.hasFailedCommands == true)
            }
            let (wasCancelled, finalResponse, errorText, commandUnconfirmed, confirmedCommandFailure) = result
            // A fast CLI exit must not publish "stopped" while cancellation's
            // owned-child checks are pending. Repeated joins share one worker.
            let stopResult = wasCancelled ? await processTree?.requestCancellation() : nil
            if commandUnconfirmed || stopResult?.requiresCheck == true {
                let terminal = CodexCommandLifecycle.unconfirmedTerminal(finalResponse: finalResponse, cancelled: wasCancelled)
                await report(taskId: taskId, kind: "error", text: terminal.response, status: terminal.outcome, error: terminal.error)
                return
            }
            if wasCancelled {
                await report(taskId: taskId, kind: "status", text: "已停止；已产生的修改不会自动撤销。", status: "cancelled")
                return
            }
            if exitCode == 0 {
                if let finalResponse, !finalResponse.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                    let failed = synchronized { toolFailures.remove(taskId) != nil } || confirmedCommandFailure
                    await report(taskId: taskId, kind: failed ? "error" : "status", text: failed ? "\(finalResponse)\n\n本轮有工具执行失败，完成情况需检查，不会自动重跑。" : finalResponse, status: failed ? "failed" : "completed")
                } else {
                    await report(taskId: taskId, kind: "error", text: "执行器已退出，但没有返回本轮结果，任务是否完成尚未确认。请检查文件，不会自动重跑。", status: "failed")
                }
            } else {
                let failure = errorText.isEmpty ? "Codex 执行失败" : String(errorText.prefix(4000))
                await report(taskId: taskId, kind: "error", text: finalResponse.map { "\($0)\n\n本轮执行未正常完成：\(failure)" } ?? failure, status: "failed")
            }
        } catch {
            try? stdin.fileHandleForWriting.close()
            if let processTree {
                // A write may have sent part of the prompt before failing.
                // Do not call that a clean failure to launch or permit retry.
                _ = await processTree.requestCancellation()
                let snapshot = synchronized { () -> (Bool, String?) in
                    finishing.insert(identity.attemptId)
                    return (cancelled.contains(identity.attemptId), lastResponses[taskId])
                }
                let terminal = CodexCommandLifecycle.unconfirmedTerminal(finalResponse: snapshot.1, cancelled: snapshot.0)
                await report(taskId: taskId, kind: "error", text: "发送本机要求时发生中断，执行情况需要核对；不会自动重跑。\n\(terminal.response)", status: terminal.outcome, error: terminal.error)
            } else {
                // Registration failed before any prompt was written. Only the
                // just-spawned, input-less root can be terminated here.
                if process.isRunning { process.terminate() }
                await report(taskId: taskId, kind: "error", text: "无法启动 Codex：\(error.localizedDescription)", status: "failed")
            }
            stdout.fileHandleForReading.readabilityHandler = nil
            stderr.fileHandleForReading.readabilityHandler = nil
            synchronized { processes.removeValue(forKey: taskId); processTrees.removeValue(forKey: identity.attemptId); outputBuffers.removeValue(forKey: taskId); errorBuffers.removeValue(forKey: taskId) }
        }
    }

    // ONE-managed gateway only. Personal Codex login remains on the legacy
    // path; a failed managed attempt is never replayed through another path.
    private func runManagedAppServer(taskId: String, instruction: String, executable: String,
                                     projectPath: String, resumeThreadId: String?,
                                     gateway: CodexGatewayConfiguration, identity: ExecutionReceiptIdentity) async {
        let process = Process(), stdout = Pipe(), stderr = Pipe(), stdin = Pipe()
        var ownedTree: CodexProcessTree?
        var input: CodexAppServerInput?
        defer {
            input?.close(); ownedTree?.finish()
            try? stdout.fileHandleForWriting.close(); try? stderr.fileHandleForWriting.close()
            synchronized {
                processes.removeValue(forKey: taskId); processTrees.removeValue(forKey: identity.attemptId)
                appServers.removeValue(forKey: identity.attemptId); appServerInputs.removeValue(forKey: identity.attemptId)
                errorBuffers.removeValue(forKey: taskId); outputBuffers.removeValue(forKey: taskId)
            }
        }
        func report(_ kind: String, _ text: String, status: String? = nil, error: String? = nil) async {
            await send(taskId: taskId, kind: kind, text: text, targetName: projectPath,
                       status: status, identity: identity, error: error)
        }
        do {
            let support = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
            let digest = SHA256.hash(data: Data("\(deviceId):\(taskId)".utf8)).map { String(format: "%02x", $0) }.joined()
            let home = support.appendingPathComponent("ONE/codex/\(digest)")
            try FileManager.default.createDirectory(at: home, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
            let scratch = try createCodexScratch(home: home)
            var environment = executionEnvironment()
            environment["TMPDIR"] = scratch.path
            // zsh uses TMPPREFIX for long here-documents, not just TMPDIR.
            environment["TMPPREFIX"] = scratch.appendingPathComponent("zsh").path
            environment["ONE_DOCUMENT_TOOL"] = Bundle.main.executableURL?.path
            environment["ONE_DOCUMENT_ROOT"] = projectPath
            let overrides = try gateway.launchOverrides(home: home, environment: environment)
            process.executableURL = URL(fileURLWithPath: executable)
            process.environment = overrides.environment
            process.arguments = overrides.arguments + CodexAppServerController.launchArguments
            process.standardOutput = stdout; process.standardError = stderr; process.standardInput = stdin
            let writer = try CodexAppServerInput(fileHandle: stdin.fileHandleForWriting)
            input = writer
            let controller = try CodexAppServerController(attemptId: identity.attemptId,
                authorizedCWD: projectPath, scratchDirectory: scratch.path, resumeThreadId: resumeThreadId, clientVersion: launcherVersion,
                onInterruptAccepted: { [self] in
                    guard let tree = synchronized({ identities[taskId] == identity ? processTrees[identity.attemptId] : nil }),
                          tree.attemptId == identity.attemptId else { return false }
                    let stopped = await tree.requestOwnedDescendantStop()
                    return stopped.descendantsExited && stopped.rootAvailable && !stopped.requiresCheck
                },
                sendLine: { line in try await writer.sendLine(line) },
                onExecEvent: { [self] line in
                    guard synchronized({ appServers[identity.attemptId] != nil && !finishing.contains(identity.attemptId) }) else { return }
                    await consume(taskId: taskId, line: line, targetName: projectPath, identity: identity)
                })
            let processExit = CodexProcessExit(process: process)
            let launched = try synchronized { () throws -> Bool in
                guard !cancelled.contains(identity.attemptId) else { return false }
                lastResponses.removeValue(forKey: taskId); toolFailures.remove(taskId)
                try process.run()
                // Register root, immutable pipes and controller together before
                // a task may be sent, so Stop cannot race through a fallback.
                let tree = try CodexProcessTree.begin(rootPID: process.processIdentifier, attemptId: identity.attemptId)
                ownedTree = tree; processTrees[identity.attemptId] = tree
                processes[taskId] = process; appServers[identity.attemptId] = controller
                appServerInputs[identity.attemptId] = writer
                return true
            }
            guard launched, let tree = ownedTree else {
                await finishPreparation(identity: identity, text: "已停止，本机任务尚未开始。", status: "cancelled")
                return
            }
            // One exit waiter is shared through a Task; CodexProcessExit itself
            // intentionally has only one continuation.
            let exitTask = Task { await processExit.value() }
            try? stdout.fileHandleForWriting.close(); try? stderr.fileHandleForWriting.close()
            let outputReader = Task.detached {
                defer { try? stdout.fileHandleForReading.close() }
                var pending = Data(), discarding = false, clean = true
                let limit = 2 * 1024 * 1024
                while true {
                    let chunk = stdout.fileHandleForReading.availableData
                    if chunk.isEmpty { break }
                    // Bound the unfinished frame before decoding, not after a
                    // malicious/no-newline stream has filled memory.
                    for byte in chunk {
                        if byte == 10 {
                            if !discarding { await controller.receive(line: String(decoding: pending, as: UTF8.self)) }
                            pending.removeAll(keepingCapacity: true); discarding = false
                        } else if !discarding {
                            if pending.count >= limit {
                                clean = false; discarding = true; pending.removeAll(keepingCapacity: true)
                                await controller.receive(line: "") // poison, no raw output logged
                            } else { pending.append(byte) }
                        }
                    }
                }
                if !pending.isEmpty && !discarding { await controller.receive(line: String(decoding: pending, as: UTF8.self)) }
                await controller.transportClosed()
                return clean
            }
            let errorReader = Task.detached { [self] in
                defer { try? stderr.fileHandleForReading.close() }
                while true {
                    let bytes = stderr.fileHandleForReading.availableData
                    if bytes.isEmpty { break }
                    synchronized {
                        guard identities[taskId] == identity else { return }
                        errorBuffers[taskId] = String(((errorBuffers[taskId] ?? "") + String(decoding: bytes, as: UTF8.self)).suffix(4000))
                    }
                }
            }
            await report("status", "\(resumeThreadId == nil ? "开始执行" : "继续执行") · 工作位置：\(projectPath)", status: "running")
            var runFailure: Error?
            do {
                // Recheck after registration: pre-bootstrap Stop never sends
                // the user's instruction, even if the process has just begun.
                if synchronized({ cancelled.contains(identity.attemptId) }) { _ = await controller.requestInterrupt() }
                _ = try await controller.start(instruction: CodexLocalResultReport.instruction(instruction))
                _ = try await controller.waitForTurnEnd()
            } catch { runFailure = error }
            let wasCancelled = synchronized { () -> Bool in
                finishing.insert(identity.attemptId)
                return cancelled.contains(identity.attemptId)
            }
            let beforeClose = await controller.snapshot()
            if wasCancelled || runFailure != nil || beforeClose.interruptRequested {
                // turn/completed can precede its RPC response. Do not close
                // stdin based on the notification alone: join the same worker.
                _ = await controller.requestInterrupt()
            }
            writer.close()
            var cleanup = await tree.verifyTrackedExit(timeout: 3.5)
            if cleanup.requiresCheck { cleanup = await tree.requestCancellation() }
            let exitCode: Int32? = try? await boundedRuntimeOperation(timeout: .seconds(3)) { await exitTask.value }
            let readClean: Bool? = try? await boundedRuntimeOperation(timeout: .seconds(3)) { await outputReader.value }
            let errorEOF: Bool? = try? await boundedRuntimeOperation(timeout: .seconds(3)) { await errorReader.value; return true }
            let snapshot = await controller.snapshot()
            let barriersPassed = !cleanup.requiresCheck && exitCode != nil && readClean == true && errorEOF == true
            // Never remove temporary input while an owned descendant may still
            // be using it. Uncertain attempts retain their private scratch.
            if barriersPassed { try? FileManager.default.removeItem(at: scratch) }
            let assessment = snapshot.assessment(treeCleanupVerified: barriersPassed)
            let response = snapshot.finalResponse.map { CodexLocalResultReport($0).response } ?? synchronized { lastResponses[taskId] }
            if !snapshot.turnStartSent && barriersPassed {
                await report(wasCancelled ? "status" : "error",
                    wasCancelled ? "已停止，本机任务尚未开始。" : "执行器没有接受本轮任务；尚未操作文件，原话保留，不会自动重跑。",
                    status: wasCancelled ? "cancelled" : "failed")
            } else if assessment.requiresCheck || !barriersPassed {
                let terminal = CodexCommandLifecycle.unconfirmedTerminal(finalResponse: response, cancelled: wasCancelled)
                await report("error", terminal.response, status: terminal.outcome, error: terminal.error)
            } else if wasCancelled {
                await report("status", "已停止；已产生的修改不会自动撤销。", status: "cancelled")
            } else if snapshot.canCompleteNormally(treeCleanupVerified: barriersPassed, processExitCode: exitCode,
                                                  requestSucceeded: runFailure == nil), let response {
                await report("status", response, status: "completed")
            } else {
                let explanation = snapshot.resultReport.verified == false ? "这轮还有要求没完成或没核对，已有结果保留，不会自动重跑。" : snapshot.hasFailedTools ? "本轮有工具未能完成，请查看工具反馈；不会自动重跑。"
                    : (snapshot.turnStartSent ? "本轮没有确认完成，请检查已有文件和工具反馈；不会自动重跑。" : "执行器尚未开始本机任务；原话已保留，不会自动重跑。")
                await report("error", response.map { "\($0)\n\n\(explanation)" } ?? explanation, status: "failed",
                             error: snapshot.resultReport.verified == false ? "goal_unfinished" : nil)
            }
        } catch {
            input?.close()
            // No task has been written when registration/bootstrap setup fails.
            // If a root was spawned, stop only that just-created input-less root.
            if let tree = ownedTree { _ = await tree.requestCancellation() }
            else if process.isRunning { process.terminate() }
            await report("error", "无法准备本机执行连接；本轮尚未发送任务，原话保留，不会自动重跑。", status: "failed")
        }
    }

    private func consume(taskId: String, line: String, targetName: String, identity: ExecutionReceiptIdentity) async {
        func report(taskId: String, kind: String, text: String? = nil, providerThreadId: String? = nil, targetName: String? = nil, status: String? = nil) async {
            await send(taskId: taskId, kind: kind, text: text, providerThreadId: providerThreadId, targetName: targetName, status: status, identity: identity)
        }
        guard synchronized({ identities[taskId] == identity }), let data = line.data(using: .utf8), let payload = try? JSONSerialization.jsonObject(with: data) as? [String: Any], let type = payload["type"] as? String else { return }
        if type == "thread.started", let id = payload["thread_id"] as? String {
            synchronized { threadIds[taskId] = id }
            await report(taskId: taskId, kind: "status", text: "Codex 会话已建立", providerThreadId: id, targetName: targetName, status: "running")
            return
        }
        if type == "turn.failed" || type == "error" {
            synchronized { toolFailures.insert(taskId) }
            let detail = (payload["error"] as? [String: Any])?["message"] as? String ?? payload["message"] as? String ?? "执行器返回错误"
            await report(taskId: taskId, kind: "error", text: String(detail.prefix(4000)))
            return
        }
        guard let item = payload["item"] as? [String: Any], let itemType = item["type"] as? String else { return }
        synchronized {
            var lifecycle = commandLifecycles[identity.attemptId] ?? CodexCommandLifecycle(attemptId: identity.attemptId)
            lifecycle.observe(attemptId: identity.attemptId, eventType: type, item: item)
            commandLifecycles[identity.attemptId] = lifecycle
        }
        if type == "item.completed", itemType == "agent_message", let text = item["text"] as? String, !text.isEmpty {
            synchronized { lastResponses[taskId] = String(text.prefix(120000)) }
            await report(taskId: taskId, kind: "message", text: String(text.prefix(120000)))
        } else if type == "item.started", itemType == "command_execution", let command = item["command"] as? String {
            await report(taskId: taskId, kind: "command", text: "正在运行：\(String(command.prefix(600)))")
        } else if type == "item.completed", itemType == "command_execution" {
            let failed = (item["exit_code"] as? Int).map { $0 != 0 } ?? (item["status"] as? String == "failed")
            if failed { synchronized { toolFailures.insert(taskId) } }
            let output = item["aggregated_output"] as? String ?? "未返回文字输出"
            await report(taskId: taskId, kind: failed ? "error" : "command", text: "工具返回\(failed ? " · 失败" : "")：\n\(String(output.prefix(6000)))")
        } else if type == "item.completed", itemType == "file_change" {
            let paths = (item["changes"] as? [[String: Any]])?.compactMap { $0["path"] as? String }.joined(separator: "\n") ?? ""
            if item["status"] as? String == "failed" { synchronized { toolFailures.insert(taskId) } }
            await report(taskId: taskId, kind: "file_change", text: "执行器报告文件变更：\n\(String(paths.prefix(4000)))")
        }
    }

    private func send(taskId: String, kind: String, text: String? = nil, providerThreadId: String? = nil, targetName: String? = nil, status: String? = nil, identity: ExecutionReceiptIdentity, error: String? = nil) async {
        if let status, ["completed", "failed", "cancelled"].contains(status) {
            let result = synchronized { () -> (ExecutionTerminalReceipt?, Bool) in
                // A second end/cancel callback after the exact ACK is not a
                // storage failure and must not poison future work with a new
                // unsaved receipt for an already-settled attempt.
                if (try? outbox.isAcknowledged(identity)) == true { return (nil, false) }
                let wasCancelled = cancelled.contains(identity.attemptId)
                let candidate = unsavedTerminals[identity.attemptId] ?? ExecutionTerminalReceipt(identity: identity, outcome: wasCancelled ? "cancelled" : status, finalResponse: CodexCommandLifecycle.terminalResponse(cancelled: wasCancelled, status: status, text: text, error: error), error: error ?? (status == "failed" ? "execution_unconfirmed" : nil), targetName: targetName ?? projectPaths[taskId], providerThreadId: providerThreadId ?? threadIds[taskId])
                do {
                    let first = try outbox.persist(candidate)
                    unsavedTerminals.removeValue(forKey: identity.attemptId)
                    receiptDiagnostic(.resultPersisted)
                    return (first, false)
                } catch {
                    // Never announce a delivered result or start another task
                    // if persistence fails. Keep this exact immutable response
                    // in memory and retry disk persistence on reconnection.
                    unsavedTerminals[identity.attemptId] = candidate
                    receiptDiagnostic(.outboxBlocked)
                    return (nil, true)
                }
            }
            guard let persisted = result.0 else {
                if result.1 { await deliveryError(identity: identity, phase: "result_not_persisted") }
                return
            }
            await transmitReceipt(persisted)
            return
        }
        if synchronized({ cancelled.contains(identity.attemptId) }) { return }
        await progress(taskId: taskId, kind: kind, text: text, providerThreadId: providerThreadId, targetName: targetName, status: status, identity: identity)
    }

    private func progress(taskId: String, kind: String, text: String? = nil, providerThreadId: String? = nil, targetName: String? = nil, status: String? = nil, identity: ExecutionReceiptIdentity) async {
        let event = ExecutionEventResponse(taskId: taskId, kind: kind, text: text, providerThreadId: providerThreadId, targetName: targetName, status: status, round: identity.round, attemptId: identity.attemptId)
        guard let data = try? JSONEncoder().encode(event) else { return }
        await transmit(data)
    }

    private func transmitReceipt(_ receipt: ExecutionTerminalReceipt) async {
        guard let data = try? JSONEncoder().encode(receipt) else { receiptDiagnostic(.outboxBlocked); return }
        await transmit(data)
    }

    private func deliveryError(identity: ExecutionReceiptIdentity, phase: String) async {
        let message: [String: Any] = ["type": "execution_delivery_error", "workspaceId": identity.workspaceId, "userId": identity.userId, "deviceId": identity.deviceId, "installationId": identity.installationId, "taskId": identity.taskId, "round": identity.round, "attemptId": identity.attemptId, "code": "outbox_unavailable", "phase": phase]
        guard let bytes = try? JSONSerialization.data(withJSONObject: message) else { return }
        await transmit(bytes)
    }

    private func recoveryStatus(identity: ExecutionReceiptIdentity, state: String) async {
        let message: [String: Any] = ["type": "execution_recovery_status", "workspaceId": identity.workspaceId,
            "userId": identity.userId, "deviceId": identity.deviceId, "installationId": identity.installationId,
            "taskId": identity.taskId, "round": identity.round, "attemptId": identity.attemptId, "state": state]
        guard let bytes = try? JSONSerialization.data(withJSONObject: message) else { return }
        await transmit(bytes)
    }

    private func transmit(_ bytes: Data) async {
        guard let transport = synchronized({ socket }) else { receiptDiagnostic(.sendUnavailable); return }
        do {
            let _: Void = try await boundedRuntimeOperation(timeout: .seconds(3)) {
                try await transport.send(.string(String(decoding: bytes, as: UTF8.self)))
            }
        } catch {
            receiptDiagnostic(.sendUnavailable)
            // A swallowed send error used to leave a dead connection marked
            // ready forever. Wake the reader so its normal authenticated
            // reconnect loop can attach this same runner and drain receipts.
            transport.cancel(with: .goingAway, reason: nil)
        }
    }

    @discardableResult
    private func synchronized<T>(_ body: () throws -> T) rethrows -> T {
        lock.lock(); defer { lock.unlock() }; return try body()
    }

    private func appendOutput(taskId: String, data: Data) -> [String] {
        synchronized {
            let combined = (outputBuffers[taskId] ?? "") + String(decoding: data, as: UTF8.self)
            let parts = combined.split(separator: "\n", omittingEmptySubsequences: false)
            outputBuffers[taskId] = String(parts.last ?? "")
            return parts.dropLast().filter { !$0.isEmpty }.map(String.init)
        }
    }
}

@MainActor
final class MacLocalExecutor {
    private var roots = [String: (path: String, projectKey: String?)]()
    private var cancelled = Set<String>()
    private let deviceId: String
    private let credentialUrl: URL
    init(deviceId: String, credentialUrl: URL) { self.deviceId = deviceId; self.credentialUrl = credentialUrl }
    func cancel(_ taskId: String) { cancelled.insert(taskId) }
    func prepare(_ taskId: String, projectKey: String?, expectedRoot: String?, valid: () -> Bool) throws -> String {
        cancelled.remove(taskId)
        guard let path = try executionProject(deviceId: deviceId, projectKey: projectKey, valid: valid) else { throw LauncherError.message("已取消目录授权，尚未操作文件") }
        guard valid(), expectedRoot == nil || expectedRoot == path else { throw LauncherError.message("项目文件夹已变化，本轮未操作文件。") }
        roots[taskId] = (path, projectKey)
        return path
    }
    func execute(_ taskId: String, tool: String, args: LocalFileArguments, projectKey: String?, expectedRoot: String?) throws -> String {
        try args.validate(tool: tool)
        guard try loadCredential(credentialUrl).deviceId == deviceId else { throw LauncherError.message("ONE Key 已断开，未操作") }
        guard !cancelled.contains(taskId), let entry = roots[taskId], entry.projectKey == projectKey,
              let root = try MacWorkFolderConfiguration.configured(defaults: oneDefaults(), deviceId: deviceId, projectKey: projectKey),
              entry.path == root, projectKey == nil || expectedRoot == root else { throw LauncherError.message("执行已停止或授权目录已变化，未操作") }
        let files = try MacLocalFiles(root: root), path = args.path ?? "."
        if tool == "write_file" || tool == "replace_in_file" {
            NSApplication.shared.activate(ignoringOtherApps: true)
            let alert = NSAlert(); alert.messageText = tool == "write_file" ? "ONE 请求创建文件" : "ONE 请求修改文件"
            alert.informativeText = "工作目录：\(root)\n相对路径：\(path)\n\n\(String((args.content ?? args.newText ?? "").prefix(1200)))"
            alert.addButton(withTitle: "允许"); alert.addButton(withTitle: "不允许")
            if alert.runModal() != .alertFirstButtonReturn { throw LauncherError.message("用户拒绝文件操作，未修改") }
            if cancelled.contains(taskId) { throw LauncherError.message("执行已停止，未修改") }
            guard try loadCredential(credentialUrl).deviceId == deviceId else { throw LauncherError.message("ONE Key 已断开，未修改") }
            guard root == (try MacWorkFolderConfiguration.configured(defaults: oneDefaults(), deviceId: deviceId, projectKey: projectKey)) else { throw LauncherError.message("授权目录已变化，未修改") }
        }
        switch tool {
        case "list_files": return try files.list(path, depth: min(4, max(1, args.maxDepth ?? 2))).joined(separator: "\n")
        case "read_file":
            let lines = try files.read(path).components(separatedBy: "\n"), start = max(1, args.startLine ?? 1), end = min(lines.count, args.endLine ?? 500)
            if start > end { return "没有对应行" }
            return lines[(start-1)..<end].enumerated().map { "\($0.offset+start): \($0.element)" }.joined(separator: "\n")
        case "search_text":
            guard let query = args.query, !query.isEmpty else { throw LauncherError.message("搜索内容不能为空") }
            var found = [String](), candidates = (try? files.list(path, depth: 4)) ?? []
            if candidates.isEmpty && (try? files.read(path)) != nil { candidates = [path] }
            for candidate in candidates where !candidate.hasSuffix("/") {
                guard let text = try? files.read(candidate) else { continue }
                for (index,line) in text.components(separatedBy: "\n").enumerated() {
                    if line.range(of: query, options: args.caseSensitive == true ? [] : .caseInsensitive) != nil { found.append("\(candidate):\(index+1): \(String(line.prefix(600)))") }
                    if found.count >= min(200, max(1, args.maxResults ?? 80)) { return found.joined(separator: "\n") }
                }
            }
            return found.isEmpty ? "没有匹配" : found.joined(separator: "\n")
        case "write_file": guard let content = args.content else { throw LauncherError.message("缺少文件内容") }; return try files.create(path, content: content)
        case "replace_in_file": guard let old = args.oldText, let new = args.newText else { throw LauncherError.message("缺少替换内容") }; return try files.replace(path, old: old, new: new)
        default: throw LauncherError.message("Mac 原生文件工具不支持此操作；未运行命令或扩大权限")
        }
    }
}

func serveProofs(_ transport: LauncherLiveSocket, credentialUrl: URL, deviceId: String, execution: CodexExecutionRunner,
    onReaderStarted: @escaping @Sendable () -> Void) async throws -> URL? {
    try Task.checkCancellation()
    guard transport.active else { throw LauncherConnectionError.staleSession }
    let task = transport.task
    let previews = LocalPreviewManager()
    defer { Task { await previews.stopAll() } }
    guard execution.attach(task, credentialUrl: credentialUrl, valid: { transport.active }) else { throw LauncherConnectionError.staleSession }
    let watchdog = Task {
        do { try await transport.monitor() }
        catch { if !Task.isCancelled { connectionDiagnostic(.livenessFailed) }; transport.invalidate() }
    }
    defer { watchdog.cancel(); transport.invalidate() }
    let receiptReplay = Task {
        while !Task.isCancelled {
            await execution.replay()
            do { try await Task.sleep(for: .seconds(15)) } catch { return }
        }
    }
    defer { receiptReplay.cancel(); execution.detach(task) }
    let localExecutor = await MacLocalExecutor(deviceId: deviceId, credentialUrl: credentialUrl)
    var installJob: Task<URL, Error>?
    do {
    while true {
        let text: String
        if let installJob {
            switch try await runtimeMessageOrInstallation(installation: installJob, receive: { try await transport.receive(onStart: onReaderStarted) }) {
            case .installed(let target):
                runtimeInstallActivity.end()
                task.cancel(with: .goingAway, reason: nil)
                return target
            case .message(let received): text = received
            }
        } else { text = try await transport.receive(onStart: onReaderStarted) }
        // A cancelled receive may still deliver a Foundation callback later.
        // Never dispatch its frame into a new generation or start local work.
        try Task.checkCancellation()
        guard transport.active else { throw LauncherConnectionError.staleSession }
        let message = try JSONDecoder().decode(SocketMessage.self, from: Data(text.utf8))
        if message.type == "request_challenge", let challengeId = message.challengeId, let nonce = message.nonce {
            let signature = try signNonce(nonce, credentialUrl: credentialUrl, deviceId: deviceId)
            let response = SocketResponse(type: "proof_response", challengeId: challengeId, signature: signature)
            try Task.checkCancellation()
            guard transport.active else { throw LauncherConnectionError.staleSession }
            try await transport.send(.string(String(decoding: try JSONEncoder().encode(response), as: UTF8.self)))
        } else if message.type == "runtime_recovery_ack", let requestId = message.requestId {
            try? acknowledgeMacRecovery(credential: credentialUrl, journal: macRecoveryJournal(deviceId: deviceId), requestId: requestId)
        } else if message.type == "execution_terminal_ack" {
            execution.acknowledge(message)
        } else if ["preview_start", "preview_stop", "preview_status", "proposal_review", "proposal_open"].contains(message.type), let requestId = message.requestId, let taskId = message.taskId {
          Task {
            guard transport.active, !Task.isCancelled else { return }
            do {
                var output = ""
                if ["preview_start", "proposal_review", "proposal_open"].contains(message.type) {
                    guard let binding = message.taskBinding, let path = message.previewPath else { throw LocalFileFailure.message("原任务目录绑定尚未确认，未打开其他文件夹；请重新连接后再试。") }
                    let root = try binding.authorizedRoot(defaults: oneDefaults(), workspaceId: execution.owner.workspaceId,
                        userId: execution.owner.userId, deviceId: deviceId, installationId: installationId(), taskId: taskId)
                    if message.type == "proposal_review" {
                        output = try await ProposalReview.run(root:root,path:path)
                    } else {
                        if message.type == "proposal_open" && message.proposalDigest == nil {throw LocalFileFailure.message("proposal_changed")}
                        output = try await previews.start(taskId, root: root, entry: path, digest:message.proposalDigest, present: {
                            transport.active && (try? signNonce(Data("one-static-preview".utf8).base64EncodedString(), credentialUrl: credentialUrl, deviceId: deviceId)) != nil
                        })
                    }
                } else if message.type == "preview_status" { output = await previews.status(taskId) }
                else { await previews.stop(taskId) }
                let response = LocalConfigurationResponse(type: "local_ready", taskId: taskId, requestId: requestId, targetName: nil, output: output, error: nil)
                try await transport.send(.string(String(decoding: try JSONEncoder().encode(response), as: UTF8.self)))
            } catch {
                let response = LocalConfigurationResponse(type: "local_error", taskId: taskId, requestId: requestId, targetName: nil, output: "", error: error.localizedDescription)
                try? await transport.send(.string(String(decoding: try JSONEncoder().encode(response), as: UTF8.self)))
            }
          }
        } else if message.type == "local_configuration", let requestId = message.requestId {
            if message.change == true { await previews.stopAll() }
            Task { @MainActor in
                guard transport.active, !Task.isCancelled else { return }
                do {
                    let selected = message.change == true ? try executionProject(deviceId: deviceId, projectKey: message.projectKey, change: true, valid: { transport.active && !Task.isCancelled }) : try MacWorkFolderConfiguration.configured(defaults: oneDefaults(), deviceId: deviceId, projectKey: message.projectKey)
                    guard transport.active, !Task.isCancelled else { return }
                    let response = LocalConfigurationResponse(type: message.change == true && selected == nil ? "local_error" : "local_ready", taskId: "device_settings", requestId: requestId, targetName: selected, output: selected ?? "", error: message.change == true && selected == nil ? "已取消选择，原授权目录保持不变" : nil)
                    if let data = try? JSONEncoder().encode(response) { try? await transport.send(.string(String(decoding: data, as: UTF8.self))) }
                } catch {
                    let response = LocalConfigurationResponse(type: "local_error", taskId: "device_settings", requestId: requestId, targetName: nil, output: "", error: error.localizedDescription)
                    if let data = try? JSONEncoder().encode(response) { try? await transport.send(.string(String(decoding: data, as: UTF8.self))) }
                }
            }
        } else if ["executor_status", "executor_prepare"].contains(message.type), let requestId = message.requestId {
            Task {
                guard transport.active, !Task.isCancelled else { return }
                do {
                    func reportPhase(_ phase: String) async {
                        let response = LocalConfigurationResponse(type: "executor_progress", taskId: "device_settings", requestId: requestId, targetName: nil, output: phase, error: nil)
                        if let data = try? JSONEncoder().encode(response) { try? await transport.send(.string(String(decoding:data,as:UTF8.self))) }
                    }
                    if message.type == "executor_prepare" {
                        guard !runtimeInstallActivity.active, managedCodexActivity.begin() else { throw ManagedCodexError.busy }
                        defer { managedCodexActivity.end() }
                        guard let signed = message.envelope else { throw ManagedCodexError.invalid }
                        let envelope = ManagedCodexEnvelope(payload: signed.payload, signature: signed.signature)
                        let credential = try JSONDecoder().decode(DeviceCredential.self, from: Data(contentsOf: credentialUrl))
                        guard let origin = URL(string: credential.serverBaseUrl) else { throw ManagedCodexError.invalid }
                        let release = try managedCodexRelease(envelope, publicKey: executorPublicKeyRaw, origin: origin, architecture: runtimeArchitecture())
                        let selected = await oneGatewayCodex(credentialUrl: credentialUrl)
                        if selected == nil || (selected!.source == "managed" && selected!.version.compare(release.version, options: .numeric) == .orderedAscending) {
                            await reportPhase("confirming")
                            guard await confirmManagedCodex(release) else { throw LauncherError.message("已取消准备，没有安装或启动任务") }
                            guard transport.active, !Task.isCancelled else { throw LauncherConnectionError.staleSession }
                            await reportPhase("downloading")
                            let bytes = try await ManagedCodexDownload(expected: release.size).fetch(URL(string: release.url)!)
                            guard transport.active, !Task.isCancelled else { throw LauncherConnectionError.staleSession }
                            await reportPhase("verifying")
                            // Require the same credential still present before committing. Unplug
                            // aborts preparation, but never corrupts the previous pointer.
                            _ = try signNonce(Data("one-executor-commit".utf8).base64EncodedString(), credentialUrl: credentialUrl, deviceId: deviceId)
                            let root = try managedCodexRoot()
                            _ = try await Task.detached {
                                try commitManagedCodex(bytes: bytes, envelope: envelope, release: release, root: root) { path, version in
                                    guard let probe = probeCodex(path, arguments: ["--version"]), probe.status == 0 else { return false }
                                    return probe.output.trimmingCharacters(in: .whitespacesAndNewlines) == "codex-cli \(version)"
                                }
                            }.value
                        }
                    }
                    let selected = await oneGatewayCodex(credentialUrl: credentialUrl)
                    let response = LocalConfigurationResponse(type: "local_ready", taskId: "device_settings", requestId: requestId, targetName: selected?.source, output: selected?.version ?? "", error: nil)
                    try await transport.send(.string(String(decoding: JSONEncoder().encode(response), as: UTF8.self)))
                } catch {
                    let response = LocalConfigurationResponse(type: "local_error", taskId: "device_settings", requestId: requestId, targetName: nil, output: "", error: "工具准备未完成：\(error.localizedDescription)。未自动执行任务，可重新检查。")
                    if let data = try? JSONEncoder().encode(response) { try? await transport.send(.string(String(decoding: data, as: UTF8.self))) }
                }
            }
        } else if message.type == "execution_start", let taskId = message.taskId, let instruction = message.instruction, let round = message.round, let attemptId = message.attemptId, let owner = message.owner {
            execution.start(taskId: taskId, instruction: instruction, resume: false, round: round, attemptId: attemptId, owner: owner, gateway: message.gateway, taskBinding: message.taskBinding, projectKey: message.projectKey)
        } else if message.type == "execution_continue", let taskId = message.taskId, let instruction = message.instruction, let round = message.round, let attemptId = message.attemptId, let owner = message.owner {
            execution.start(taskId: taskId, instruction: instruction, resume: true, round: round, attemptId: attemptId, owner: owner, gateway: message.gateway, taskBinding: message.taskBinding, projectKey: message.projectKey)
        } else if message.type == "execution_cancel", let taskId = message.taskId, let attemptId = message.attemptId, let round = message.round {
            execution.cancel(taskId: taskId, attemptId: attemptId, round: round)
        } else if message.type == "execution_cancel", let taskId = message.taskId, message.attemptId == nil {
            // Existing files-only Local Agent requests do not have a Codex
            // delivery attempt. Do not route this legacy cancellation to the
            // Codex runner or let an old Codex cancel stop a new file request.
            await localExecutor.cancel(taskId)
        } else if message.type == "local_prepare", let taskId = message.taskId, let requestId = message.requestId {
            Task { @MainActor in
                guard transport.active, !Task.isCancelled else { return }
                do {
                    let root = try localExecutor.prepare(taskId, projectKey: message.projectKey, expectedRoot: message.expectedRoot, valid: { transport.active && !Task.isCancelled })
                    guard transport.active, !Task.isCancelled else { return }
                    let response = LocalConfigurationResponse(type: "local_ready", taskId: taskId, requestId: requestId, targetName: root, output: "files_only", error: nil)
                    try await transport.send(.string(String(decoding: JSONEncoder().encode(response), as: UTF8.self)))
                } catch {
                    let response = LocalConfigurationResponse(type: "local_error", taskId: taskId, requestId: requestId, targetName: nil, output: "", error: error.localizedDescription)
                    if let data = try? JSONEncoder().encode(response) { try? await transport.send(.string(String(decoding: data, as: UTF8.self))) }
                }
            }
        } else if message.type == "tool_request", let taskId = message.taskId, let requestId = message.requestId, let tool = message.tool, let arguments = message.arguments {
            Task { @MainActor in
                guard transport.active, !Task.isCancelled else { return }
                do {
                    let output = try localExecutor.execute(taskId, tool: tool, args: arguments, projectKey: message.projectKey, expectedRoot: message.expectedRoot)
                    let response = LocalConfigurationResponse(type: "tool_result", taskId: taskId, requestId: requestId, targetName: nil, output: String(output.prefix(120000)), error: nil)
                    try await transport.send(.string(String(decoding: JSONEncoder().encode(response), as: UTF8.self)))
                } catch {
                    let response = LocalConfigurationResponse(type: "local_error", taskId: taskId, requestId: requestId, targetName: nil, output: "", error: error.localizedDescription)
                    if let data = try? JSONEncoder().encode(response) { try? await transport.send(.string(String(decoding: data, as: UTF8.self))) }
                }
            }
        } else if message.type == "update_install", let requestId = message.requestId, let envelope = message.envelope {
            if managedCodexActivity.isActive() {
                let response = UpdateEventResponse(requestId: requestId, status: "failed", error: "正在准备执行工具，请完成后再更新 ONE")
                try? await transport.send(.string(String(decoding:try JSONEncoder().encode(response),as:UTF8.self)))
                continue
            }
            guard installJob == nil, runtimeInstallActivity.begin() else { continue }
            installJob = Task.detached {
              // Always wake the socket reader; it joins the result even after
              // disconnection, so file commit cannot be abandoned by a restart.
              defer { task.cancel(with: .goingAway, reason: nil) }
              do {
                let artifact = try verifyRuntimeUpdate(envelope)
                await reportRuntimeProgress(task, requestId: requestId, status: "downloading")
                return try await committedRuntimeInstallation(install: {
                    try await installRuntimeUpdate(artifact, credentialUrl: credentialUrl, requestId: requestId) { status in
                        await reportRuntimeProgress(task, requestId: requestId, status: status)
                    }
                }, reportCompletion: {
                    await reportRuntimeProgress(task, requestId: requestId, status: "completed")
                })
            } catch {
                await reportRuntimeProgress(task, requestId: requestId, status: "failed", error: error.localizedDescription)
                throw error
              }
            }
        }
    }
    } catch {
        if let installJob {
            defer { runtimeInstallActivity.end() }
            return try await installJob.value
        }
        throw error
    }
}

func reportRuntimeProgress(_ socket: URLSessionWebSocketTask, requestId: String, status: String, error: String? = nil) async {
    if let data = try? JSONEncoder().encode(UpdateEventResponse(requestId: requestId, status: status, error: error)) {
        // Cancellation alone is not a deadline: some URLSession callbacks never
        // arrive after the connection disappears during removable-media work.
        let _: Void? = try? await boundedRuntimeOperation(timeout: .seconds(2)) {
            try await socket.send(.string(String(decoding: data, as: UTF8.self)))
        }
    }
}

func post<Request: Encodable, Response: Decodable>(_ url: URL, body: Request) async throws -> Response {
    var request = URLRequest(url: url)
    request.timeoutInterval = 10
    request.httpMethod = "POST"
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.httpBody = try JSONEncoder().encode(body)
    let (data, response) = try await URLSession.shared.data(for: request)
    guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
        let failure = try? JSONDecoder().decode(ApiFailure.self, from: data)
        throw LauncherError.message(failure?.error ?? "ONE 服务暂时不可用")
    }
    return try JSONDecoder().decode(Response.self, from: data)
}

func openLoginPage(base: String, credentialUrl: URL, deviceId: String,
    isCurrent: @escaping @MainActor @Sendable () -> Bool = { true }) async throws {
    func requireCurrent() async throws {
        try Task.checkCancellation()
        guard await isCurrent() else { throw LauncherConnectionError.staleSession }
    }
    try await requireCurrent()
    guard let challengeUrl = URL(string: "\(base)/api/one-key/challenge") else { throw LauncherError.message("ONE 服务地址无效") }
    let volumeUUID = try loadCredential(credentialUrl, expectedDeviceId: deviceId).volumeUUID
    let challenge: ChallengeResponse = try await post(challengeUrl, body: ChallengeRequest(deviceId: deviceId, installationId: installationId(), volumeUUID: volumeUUID))
    try await requireCurrent()
    guard let verifyUrl = URL(string: "\(base)/api/one-key/challenge/\(challenge.challengeId)/verify") else { throw LauncherError.message("ONE 验证地址无效") }
    let signature = try signNonce(challenge.nonce, credentialUrl: credentialUrl, deviceId: deviceId)
    try await requireCurrent()
    let verified: VerifyResponse = try await post(verifyUrl, body: VerifyRequest(signature: signature))
    try await requireCurrent()
    guard let loginUrl = URL(string: "\(base)/#one-key=\(verified.loginCode)") else { throw LauncherError.message("ONE 登录地址无效") }
    try await MainActor.run {
        guard !Task.isCancelled, isCurrent() else { throw LauncherConnectionError.staleSession }
        guard NSWorkspace.shared.open(loginUrl) else { throw MacLoginPageError.browserDeclined }
    }
}

@MainActor
final class ONEKeyAppDelegate: NSObject, NSApplicationDelegate {
    private let residentMode: Bool
    private var expectedDeviceId: String?
    private let initialCredentialUrl: URL?
    private var credentialUrl: URL?
    private var credential: DeviceCredential?
    private var keyMountIdentity: KeyMountIdentity?
    private var keyCredentialIdentity: KeyCredentialIdentity?
    private var base = ""
    private var socket: URLSessionWebSocketTask?
    private var liveTransport: LauncherLiveSocket?
    // Lives beyond any one WebSocket connection. Reconnect must never create a
    // second runner and lose ownership of the process already doing the work.
    private var executionRunner: CodexExecutionRunner?
    private var sessionTask: Task<Void, Never>?
    private var removalTask: Task<Void, Never>?
    private var loginTask: Task<Void, Never>?
    private var loginTaskID: UUID?
    private var automaticLoginAttempted = false
    private var updateOpenIntent: MacUpdateOpenIntent
    private var sessionGeneration = UUID()
    private var stopping = false
    private var handingOff = false
    private var ready = false
    private var openedLogin = CommandLine.arguments.contains("--one-update-resume")
    private var loginRequested = false
    private var residentLock: ResidentLock?
    private var machineLease: MachineResidentLease?
    private var activatingTicket: Data?
    private var activationPage: URL?
    private var startupMount: StartupKeyMount?
    private var confirmingComputer = false
    private let networkMonitor = NWPathMonitor()
    private var receivedInitialPath = false
    private var reopenAcknowledged = false
    private var reopenRecovering = false
    private var reopenDeviceId: String?
    private var reopenRequestID: String?

    private func reopenNotification(_ deviceId: String) -> Notification.Name {
        let digest = SHA256.hash(data: Data(deviceId.utf8)).map { String(format: "%02x", $0) }.joined()
        return Notification.Name("one.key.reopen.\(digest)")
    }

    @objc private func machineReopenRequested(_ notification: Notification) {
        guard !stopping, !handingOff,
              let request = notification.object as? String, UUID(uuidString: request) != nil,
              notification.userInfo?["version"] as? String == launcherVersion,
              let path = notification.userInfo?["credentialPath"] as? String,
              let initialCredentialUrl, URL(fileURLWithPath: path).standardizedFileURL == initialCredentialUrl.standardizedFileURL else { return }
        // A second, unactivated Key can acquire the previous Key's mount path.
        // Let the portable opener replace this resident only for a real ticket.
        guard let activation = try? verifiedActivation(initialCredentialUrl) else {
            DistributedNotificationCenter.default().postNotificationName(Notification.Name("one.machine.reopen.reply.\(request)"),
                object: launcherVersion, userInfo: ["pid": Int(getpid()), "status": "different_key"], deliverImmediately: true)
            return
        }
        if let fingerprint = activation.ticketFingerprint {
            let sameTicket = activatingTicket == fingerprint
            DistributedNotificationCenter.default().postNotificationName(Notification.Name("one.machine.reopen.reply.\(request)"),
                object: launcherVersion, userInfo: ["pid": Int(getpid()), "status": sameTicket ? "accepted" : "different_key"], deliverImmediately: true)
            if sameTicket, let activationPage { NSWorkspace.shared.open(activationPage) }
            return
        }
        guard let expectedDeviceId, let mounted = try? loadCredential(initialCredentialUrl) else { return }
        let sameKey = mounted.deviceId == expectedDeviceId
        DistributedNotificationCenter.default().postNotificationName(Notification.Name("one.machine.reopen.reply.\(request)"),
            object: launcherVersion, userInfo: ["pid": Int(getpid()), "status": sameKey ? "accepted" : "different_key"], deliverImmediately: true)
        guard sameKey else { return }
        if confirmingComputer {
            if let activationPage { NSWorkspace.shared.open(activationPage) }
            return
        }
        // Acknowledging this wake does not claim connectivity. Login and every
        // subsequent tool/model call still require fresh server Key proof.
        credentialUrl = initialCredentialUrl; credential = mounted
        nextVolumeScan = .distantPast
        requestLogin()
        if !ready { restartSession() }
    }

    @objc private func reopenRequested(_ notification: Notification) {
        guard let requestId = notification.object as? String, UUID(uuidString: requestId) != nil else { return }
        guard notification.userInfo?["version"] as? String == launcherVersion else { return }
        // This means only that the exact lock owner is recovering. It is not
        // a ready acknowledgement or a substitute for a fresh Key proof.
        DistributedNotificationCenter.default().postNotificationName(Notification.Name("one.key.reopen.ack.\(requestId)"), object: launcherVersion, userInfo: ["recovering": true, "pid": Int(getpid())], deliverImmediately: true)
        requestLogin()
        // A new double-click must wake the resident that actually owns this
        // Key, not merely create a login URL while that resident is offline.
        if !ready { nextVolumeScan = .distantPast; restartSession() }
        Task { @MainActor in
            // Allow wake/reconnect, but never acknowledge merely being alive.
            let deadline = ProcessInfo.processInfo.systemUptime + 15
            while ProcessInfo.processInfo.systemUptime <= deadline {
                if stopping { return }
                if ready, let transport = liveTransport, transport.active {
                    do {
                        // Reopen needs evidence from a new ping, not a cached
                        // ready bit from before the network disappeared.
                        try await transport.ping()
                        guard ProcessInfo.processInfo.systemUptime <= deadline, isCurrent(transport), transport.fresh else { continue }
                        DistributedNotificationCenter.default().postNotificationName(Notification.Name("one.key.reopen.ack.\(requestId)"), object: launcherVersion, userInfo: ["ready": true, "pid": Int(getpid())], deliverImmediately: true)
                        return
                    } catch {
                        if liveTransport === transport { nextVolumeScan = .distantPast; restartSession() }
                    }
                }
                do { try await Task.sleep(for: .milliseconds(100)) } catch { return }
            }
        }
    }

    @objc private func reopenReply(_ notification: Notification) {
        guard let requestID = reopenRequestID, notification.name == Notification.Name("one.key.reopen.ack.\(requestID)"), let deviceId = reopenDeviceId,
              let support = try? FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: false).appendingPathComponent("ONE", isDirectory: true) else { return }
        let digest = SHA256.hash(data: Data(deviceId.utf8)).map { String(format: "%02x", $0) }.joined()
        let lockOwners = residentLockOwners(support.appendingPathComponent(residentLockFilename(digest: digest)))
        let validOwner = isHealthyResidentReply(version: notification.object as? String, expectedVersion: launcherVersion, ready: true, pid: (notification.userInfo?["pid"] as? NSNumber)?.int32Value, lockOwners: lockOwners)
        guard validOwner else { return }
        if notification.userInfo?["recovering"] as? Bool == true { reopenRecovering = true }
        if notification.userInfo?["ready"] as? Bool == true { reopenAcknowledged = true }
    }

    init(residentMode: Bool, expectedDeviceId: String?, initialCredentialUrl: URL?) {
        self.residentMode = residentMode
        self.expectedDeviceId = expectedDeviceId
        self.initialCredentialUrl = initialCredentialUrl
        updateOpenIntent = MacUpdateOpenIntent(hint: ProcessInfo.processInfo.environment[MacUpdateOpenIntent.parentHint],
            parent: getppid(), resuming: CommandLine.arguments.contains("--one-update-resume"))
        unsetenv(MacUpdateOpenIntent.parentHint)
        super.init()
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        if !residentMode {
            do {
                try launchResidentCopy()
                NSApplication.shared.terminate(nil)
                return
            } catch {
                // No portable fallback competing for removable-volume access.
                showFailure(error)
                return
            }
        }
        if residentMode {
            do {
                let support = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true).appendingPathComponent("ONE", isDirectory: true)
                guard let lease = try acquireMachineLease(directory: support, name: "machine-presence-v1.lock") else {
                    throw LauncherError.message("这台电脑已有 ONE 在运行。请从要使用的 Key 双击 ONE，完成切换。")
                }
                machineLease = lease
                NSWorkspace.shared.notificationCenter.addObserver(self, selector: #selector(volumeDidUnmount(_:)), name: NSWorkspace.didUnmountNotification, object: nil)
                DistributedNotificationCenter.default().addObserver(self, selector: #selector(machineReopenRequested(_:)), name: Notification.Name("one.machine.reopen.\(getpid())"), object: nil)
                if expectedDeviceId == nil, !CommandLine.arguments.contains("--one-update-resume"),
                   let path = initialCredentialUrl?.standardizedFileURL,
                   path.pathComponents.count == 5, path.path.hasPrefix("/Volumes/"),
                   path.lastPathComponent == "credential.json", path.deletingLastPathComponent().lastPathComponent == ".one" {
                    let activation = try verifiedActivation(path)
                    startupMount = try StartupKeyMount(verifiedCredential: path)
                    if activation.required {
                        activatingTicket = activation.ticketFingerprint
                        sessionTask = Task {
                            do {
                                try Task.checkCancellation()
                                let device = try await activation.run(installation: installationId(), open: { url in
                                    self.activationPage = url
                                    return NSWorkspace.shared.open(url)
                                })
                                activationPage = nil
                                activatingTicket = nil
                                guard !stopping else { return }
                                credential = try loadCredential(path, expectedDeviceId: device)
                                credentialUrl = path
                                expectedDeviceId = device
                                try startRegisteredResident()
                            } catch { handleStartupFailure(error) }
                        }
                        return
                    }
                }
                try startRegisteredResident()
            } catch { handleStartupFailure(error) }
        }
    }

    private func startRegisteredResident() throws {
        let resolvedDeviceId: String
        if let expectedDeviceId {
            resolvedDeviceId = expectedDeviceId
        } else {
            guard let foundUrl = findCredentialUrl(preferred: initialCredentialUrl) else { throw LauncherError.message(credentialAccessBlocked ? credentialAccessMessage : "没有找到 ONE Key，请插入后重试") }
            let foundCredential = try loadCredential(foundUrl)
            credentialUrl = foundUrl
            credential = foundCredential
            resolvedDeviceId = foundCredential.deviceId
            self.expectedDeviceId = resolvedDeviceId
        }
        // Complete the one interactive step before starting transport
        // monitoring. A reconnect, wake or mount event must never spawn QR tabs.
        guard let path = credentialUrl ?? initialCredentialUrl else { throw KeyMediaError.notUSB }
        let mounted = try loadCredential(path, expectedDeviceId: resolvedDeviceId)
        startupMount = try StartupKeyMount(verifiedCredential: path)
        guard let uuid = mounted.volumeUUID else {
            try startConfirmedResident(deviceId: resolvedDeviceId)
            return
        }
        let identity = try credentialIdentity(mounted)
        let activation = try verifiedActivation(path)
        confirmingComputer = true
        sessionTask = Task {
            defer { confirmingComputer = false; activationPage = nil }
            do {
                try Task.checkCancellation()
                try await activation.confirmComputer(installation: installationId(), device: resolvedDeviceId, open: { url in
                    self.activationPage = url
                    return NSWorkspace.shared.open(url)
                }, key: {
                    let current = try loadCredential(path, expectedDeviceId: resolvedDeviceId)
                    guard current.volumeUUID == uuid, try credentialIdentity(current) == identity,
                          let seed = base64UrlDecode(current.privateKeyRaw) else { throw KeyMediaError.changed }
                    return try Curve25519.Signing.PrivateKey(rawRepresentation: seed)
                })
                guard !stopping, !Task.isCancelled else { return }
                try startConfirmedResident(deviceId: resolvedDeviceId)
            } catch { handleStartupFailure(error) }
        }
    }

    private func handleStartupFailure(_ error: Error) {
        guard !stopping else { return }
        if startupMount?.removedDuringCheck(error) == true {
            cancelStartupForRemoval()
            return
        }
        showFailure(error)
    }

    private func cancelStartupForRemoval() {
        // No live workspace yet. Preserve pending activation on the Key and
        // leave a fresh scan to the next explicit open of this same drive.
        stopping = true
        sessionTask?.cancel()
        NSApplication.shared.terminate(nil)
    }

    private func startConfirmedResident(deviceId resolvedDeviceId: String) throws {
        guard let lock = try acquireResidentLock(deviceId: resolvedDeviceId) else {
            sessionTask = Task { await openLoginThroughExistingResident(deviceId: resolvedDeviceId, preferred: initialCredentialUrl) }
            return
        }
        residentLock = lock
        DistributedNotificationCenter.default().addObserver(self, selector: #selector(reopenRequested(_:)), name: reopenNotification(resolvedDeviceId), object: nil)
        startResidentMonitoring()
    }

    private func startResidentMonitoring() {
        // The connected resident must survive removals to restore the session.
        startupMount = nil
        NSWorkspace.shared.notificationCenter.addObserver(self, selector: #selector(resumeConnection), name: NSWorkspace.didWakeNotification, object: nil)
        NSWorkspace.shared.notificationCenter.addObserver(self, selector: #selector(volumeDidMount(_:)), name: NSWorkspace.didMountNotification, object: nil)
        networkMonitor.pathUpdateHandler = { [weak self] _ in
            Task { @MainActor in
                guard let self else { return }
                if self.receivedInitialPath, !self.ready { self.restartSession() }
                self.receivedInitialPath = true
            }
        }
        networkMonitor.start(queue: DispatchQueue(label: "one.network-state"))
        restartSession()
    }

    @objc private func resumeConnection() {
        nextVolumeScan = .distantPast
        restartSession()
    }

    @objc private func volumeDidMount(_ notification: Notification) {
        nextVolumeScan = .distantPast
        guard let volume = notification.userInfo?[NSWorkspace.volumeURLUserInfoKey] as? URL else { return }
        let boundVolume = (credentialUrl ?? initialCredentialUrl)?.deletingLastPathComponent().deletingLastPathComponent()
        let candidate: URL
        if let pin = keyMountIdentity {
            guard mountedKeyVolume(volume).uuid?.caseInsensitiveCompare(pin.volumeUUID) == .orderedSame else { return }
            let mounted = FileManager.default.mountedVolumeURLs(includingResourceValuesForKeys: [.volumeUUIDStringKey], options: [.skipHiddenVolumes]) ?? []
            guard let matched = matchingPinnedKeyCredential(pin, volumes: mounted.map(mountedKeyVolume), readIdentity: { try credentialIdentity(loadCredential($0, expectedDeviceId: pin.credential.deviceId)) }), matched.deletingLastPathComponent().deletingLastPathComponent().standardizedFileURL == volume.standardizedFileURL else { return }
            candidate = matched
        } else {
            guard boundVolume?.standardizedFileURL == volume.standardizedFileURL else { return }
            candidate = volume.appendingPathComponent(".one/credential.json")
        }
        let wantedDeviceId = credential?.deviceId ?? expectedDeviceId
        guard let mountedCredential = try? loadCredential(candidate), wantedDeviceId == nil || mountedCredential.deviceId == wantedDeviceId else { return }
        credentialUrl = candidate
        credential = mountedCredential
        restartSession()
    }

    @objc private func volumeDidUnmount(_ notification: Notification) {
        guard !stopping, let volume = notification.userInfo?[NSWorkspace.volumeURLUserInfoKey] as? URL else { return }
        if let startupMount {
            if startupMount.matches(volume) { cancelStartupForRemoval() }
            return
        }
        guard let credentialUrl,
              credentialUrl.path.hasPrefix(volume.path + "/") else { return }
        // Drop the stale mount path immediately. The resident loop will wait
        // for the same pinned identity to reappear; never read other Keys.
        socket?.cancel(with: .goingAway, reason: nil)
        self.credentialUrl = nil
        self.credential = nil
        self.ready = false
        restartSession()
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        requestLogin()
        return true
    }

    func applicationWillTerminate(_ notification: Notification) {
        stopping = true
        liveTransport?.invalidate()
        NSWorkspace.shared.notificationCenter.removeObserver(self)
        DistributedNotificationCenter.default().removeObserver(self)
        networkMonitor.cancel()
        loginTask?.cancel()
        removalTask?.cancel()
        sessionTask?.cancel()
        socket?.cancel(with: .goingAway, reason: nil)
    }

    private func restartSession() {
        guard residentMode, !stopping, !handingOff, !runtimeInstallActivity.active else { return }
        let generation = UUID()
        sessionGeneration = generation
        liveTransport?.invalidate()
        liveTransport = nil
        loginTaskID = nil
        loginTask?.cancel(); loginTask = nil
        socket?.cancel(with: .goingAway, reason: nil)
        removalTask?.cancel()
        sessionTask?.cancel()
        ready = false
        sessionTask = Task { await runSession(generation: generation) }
    }

    private func runSession(generation: UUID) async {
        var failures = 0
        while !stopping, generation == sessionGeneration {
        let directOpen = updateOpenIntent.takeFirstAttempt()
        var connectedThisAttempt: URLSessionWebSocketTask?
        do {
            let wantedDeviceId = credential?.deviceId ?? expectedDeviceId
            if keyCredentialIdentity == nil, let wantedDeviceId,
               let saved = savedKeyMountIdentity(defaults: oneDefaults(), deviceId: wantedDeviceId, installationId: installationId()) {
                keyMountIdentity = saved; keyCredentialIdentity = saved.credential
            }
            let portable = Bundle.main.bundleURL.deletingLastPathComponent().appendingPathComponent(".one/credential.json")
            let candidates = keyCredentialCandidates(current: credentialUrl, original: initialCredentialUrl, portable: portable)
            let direct = candidates.first {
                guard let found = try? loadCredential($0, expectedDeviceId: wantedDeviceId), let identity = try? credentialIdentity(found) else { return false }
                return keyCredentialIdentity == nil || identity == keyCredentialIdentity
            }
            var remounted: URL?
            if direct == nil, let pin = keyMountIdentity, !credentialAccessBlocked, Date() >= nextVolumeScan {
                nextVolumeScan = Date().addingTimeInterval(10)
                let volumes = FileManager.default.mountedVolumeURLs(includingResourceValuesForKeys: [.volumeUUIDStringKey], options: [.skipHiddenVolumes]) ?? []
                remounted = matchingPinnedKeyCredential(pin, volumes: volumes.map(mountedKeyVolume), readIdentity: { try credentialIdentity(loadCredential($0, expectedDeviceId: pin.credential.deviceId)) })
            }
            let initialDiscovery = keyCredentialIdentity == nil ? findCredentialUrl(expectedDeviceId: wantedDeviceId, preferred: credentialUrl ?? initialCredentialUrl) : nil
            guard let foundUrl = direct ?? remounted ?? initialDiscovery else {
                if credentialAccessBlocked { throw LauncherError.message(credentialAccessMessage) }
                if residentMode {
                    ready = false
                    socket = nil
                    do { try await Task.sleep(for: .seconds(1)) } catch { return }
                    continue
                }
                throw LauncherError.message("没有找到 ONE Key，请插入后重试")
            }
            let foundCredential = try loadCredential(foundUrl)
            let identity = try credentialIdentity(foundCredential)
            guard keyCredentialIdentity == nil || keyCredentialIdentity == identity else { throw LauncherError.message("当前挂载的 ONE Key 身份不匹配，未连接其他 Key。") }
            keyCredentialIdentity = identity
            if keyMountIdentity == nil,
               let uuid = mountedKeyVolume(foundUrl.deletingLastPathComponent().deletingLastPathComponent()).uuid {
                keyMountIdentity = KeyMountIdentity(volumeUUID: uuid, credential: identity)
            }
            let recovery = try recoverMacRuntimeOnMount(credential: foundUrl, deviceId: foundCredential.deviceId)
            let firstOpenAfterUpdate = directOpen && MacUpdateOpenIntent.matchesInstallation(recovery,
                version: launcherVersion, executable: Bundle.main.executableURL, initialKey: initialCredentialUrl, currentKey: foundUrl)
            let foundBase = foundCredential.serverBaseUrl.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
            credentialUrl = foundUrl
            credential = foundCredential
            base = foundBase
            let connection = try await connectLauncher(base: foundBase, credentialUrl: foundUrl, deviceId: foundCredential.deviceId)
            let connectedSocket = connection.task
            connectedThisAttempt = connectedSocket
            guard generation == sessionGeneration, !stopping else {
                connectedSocket.cancel(with: .goingAway, reason: nil)
                return
            }
            // Persist only public continuity metadata after the Key has proved
            // its identity to the server. It cannot authorize local operations.
            if let pin = keyMountIdentity { saveKeyMountIdentity(pin, defaults: oneDefaults(), installationId: installationId()) }

            socket = connectedSocket
            let transport = LauncherLiveSocket(task: connectedSocket, generation: generation)
            liveTransport = transport
            defer { transport.invalidate() }
            if executionRunner?.matches(deviceId: foundCredential.deviceId, owner: connection.owner) != true {
                executionRunner = try CodexExecutionRunner(socket: connectedSocket, deviceId: foundCredential.deviceId, credentialUrl: foundUrl, owner: connection.owner)
            }
            guard let executionRunner else { throw LauncherError.message("本机执行连接尚未就绪") }
            ready = false
            removalTask = Task { await monitorRemoval(of: foundUrl, transport: transport) }
            failures = 0
            // The receive callback is installed before login/recovery work can
            // begin. Slow HTTP login must never delay the signed proof reader.
            if try await serveProofs(transport, credentialUrl: foundUrl, deviceId: foundCredential.deviceId, execution: executionRunner, onReaderStarted: { [weak self] in
                Task { @MainActor in
                    guard let self, self.ownsTransport(transport) else { return }
                    self.ready = true
                    self.startLoginIfNeeded(transport, afterUpdate: firstOpenAfterUpdate)
                    if let recovery, !recovery.record.requestId.isEmpty {
                        Task {
                            guard self.isCurrent(transport) else { return }
                            let report = ["type":"runtime_recovery_event", "requestId":recovery.record.requestId, "version":recovery.record.version, "status":recovery.status]
                            if let bytes = try? JSONSerialization.data(withJSONObject: report) {
                                try? await transport.send(.string(String(decoding: bytes, as: UTF8.self)))
                            }
                        }
                    }
                    // Compatibility cleanup runs after the reader, and only
                    // after this socket's authenticated owner was established.
                    guard self.isCurrent(transport), let support = try? FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true).appendingPathComponent("ONE", isDirectory: true) else { return }
                    let digest = SHA256.hash(data: Data(foundCredential.deviceId.utf8)).map { String(format: "%02x", $0) }.joined()
                    _ = terminateOlderResident(lock: support.appendingPathComponent("presence-\(digest).lock"), support: support, newVersion: launcherVersion) { candidate in
                        (try? loadCredential(candidate, expectedDeviceId: foundCredential.deviceId)) != nil
                    }
                }
            }) != nil {
                handingOff = true
                // Release the per-Key lock before starting the new portable
                // app so its updated resident can take over immediately.
                socket?.cancel(with: .goingAway, reason: nil)
                ready = false
                removalTask?.cancel()
                loginTask?.cancel()
                residentLock = nil
                machineLease = nil
                // Deliberately end here. A fresh explicit launch of the updated
                // USB app owns the new permission identity, never a child of the
                // old updating identity. Recovery journal remains until proof.
                stopping = true
                NSApplication.shared.terminate(nil)
                return
            }
            if !stopping { throw LauncherError.message("ONE Key 连接已断开") }
        } catch is CancellationError {
            // A mount, wake or network change starts a fresh generation. The
            // cancelled generation must exit instead of silently killing the
            // only resident connection loop.
            if stopping || generation != sessionGeneration { return }
            clearTransport(generation: generation)
            socket = nil
            removalTask?.cancel()
            ready = false
            DispatchQueue.main.asyncAfter(deadline: .now() + 1) { [weak self] in
                guard let self, !self.stopping, generation == self.sessionGeneration else { return }
                self.restartSession()
            }
            return
        } catch {
            if stopping || generation != sessionGeneration { return }
            let closeReason = LauncherCloseReason.resolve(error: error, connectedCode: connectedThisAttempt?.closeCode.rawValue)
            clearTransport(generation: generation)
            if credentialAccessBlocked {
                socket?.cancel(with: .goingAway, reason: nil)
                removalTask?.cancel()
                ready = false
                stopping = true
                residentLock = nil
                showFailure(LauncherError.message(credentialAccessMessage))
                return
            }
            failures += 1
            socket?.cancel(with: .goingAway, reason: nil)
            removalTask?.cancel()
            ready = false
            if closeReason == .superseded {
                // A newer resident already owns this computer. Exit fully so
                // the stale process cannot keep the local singleton lock.
                stopping = true
                residentLock = nil
                NSApplication.shared.terminate(nil)
                return
            }
            if let guidance = closeReason?.guidance {
                if !stopping { showFailure(LauncherError.message(guidance)) }
                return
            }
            if residentMode, !stopping {
                let keyStillPresent = findCredentialUrl(expectedDeviceId: credential?.deviceId ?? expectedDeviceId, preferred: credentialUrl) != nil
                if !keyStillPresent {
                    failures = 0
                    do { try await Task.sleep(for: .seconds(1)) } catch { return }
                    continue
                }
                do { try await Task.sleep(for: .seconds(min(failures * 3, 15))) } catch { return }
                failures = min(failures, 5)
                continue
            }
            if !stopping, openedLogin, let credentialUrl, FileManager.default.fileExists(atPath: credentialUrl.path) {
                socket?.cancel(with: .goingAway, reason: nil)
                do { try await Task.sleep(for: .seconds(min(failures * 3, 15))) } catch { return }
                failures = min(failures, 5)
            } else {
                if !stopping { showFailure(error) }
                return
            }
        }
        }
    }

    private func ownsTransport(_ transport: LauncherLiveSocket) -> Bool {
        !stopping && !handingOff && liveTransport === transport &&
            socket === transport.task && sessionGeneration == transport.generation && transport.active
    }

    private func isCurrent(_ transport: LauncherLiveSocket) -> Bool { ready && ownsTransport(transport) }

    private func clearTransport(generation: UUID) {
        guard generation == sessionGeneration else { return }
        liveTransport?.invalidate(); liveTransport = nil
        loginTaskID = nil; loginTask?.cancel(); loginTask = nil
        removalTask?.cancel(); removalTask = nil
        socket?.cancel(with: .goingAway, reason: nil); socket = nil; ready = false
    }

    private func requestLogin() {
        loginRequested = true
        if let transport = liveTransport { startLoginIfNeeded(transport) }
    }

    private func startLoginIfNeeded(_ transport: LauncherLiveSocket, afterUpdate: Bool = false) {
        guard isCurrent(transport), loginTask == nil, let credentialUrl, let credential,
              loginRequested || (!openedLogin && !automaticLoginAttempted) else { return }
        let explicit = loginRequested
        loginRequested = false; automaticLoginAttempted = true
        let taskID = UUID(), base = self.base
        let deadline = ProcessInfo.processInfo.systemUptime + 12
        loginTaskID = taskID
        loginTask = Task { [weak self] in
            guard let self else { return }
            defer {
                // An old HTTP callback cannot clear a newer login task.
                if self.loginTaskID == taskID { self.loginTask = nil; self.loginTaskID = nil }
            }
            do {
                try await boundedLauncherOperation(timeout: .seconds(12)) { [weak self] in
                    try await openLoginPage(base: base, credentialUrl: credentialUrl, deviceId: credential.deviceId, isCurrent: { [weak self] in
                        guard let self else { return false }
                        return self.loginTaskID == taskID && self.isCurrent(transport) && ProcessInfo.processInfo.systemUptime <= deadline
                    })
                }
                try Task.checkCancellation()
                guard self.loginTaskID == taskID, self.isCurrent(transport), ProcessInfo.processInfo.systemUptime <= deadline else { return }
                self.openedLogin = true
            } catch {
                guard !Task.isCancelled, self.loginTaskID == taskID, self.isCurrent(transport) else { return }
                connectionDiagnostic(.loginFailed)
                // Reconnect does not automatically retry an unsuccessful login
                // and open many browser tabs. A new double-click may retry.
                if afterUpdate {
                    self.showFailure(LauncherError.message(MacLoginPageError.recoveryGuidance(for: error)), terminateAfterDismissal: false)
                } else if explicit {
                    self.showFailure(LauncherError.message("登录暂时没有连上。ONE 仍在保持本机连接，可以稍后再双击打开；不用重新安装。"), terminateAfterDismissal: false)
                }
            }
        }
    }

    private func openLoginThroughExistingResident(deviceId: String, preferred: URL? = nil) async {
        do {
            let requestId = UUID().uuidString
            let reply = Notification.Name("one.key.reopen.ack.\(requestId)")
            reopenAcknowledged = false
            reopenRecovering = false
            reopenDeviceId = deviceId
            reopenRequestID = requestId
            DistributedNotificationCenter.default().addObserver(self, selector: #selector(reopenReply(_:)), name: reply, object: nil)
            defer { DistributedNotificationCenter.default().removeObserver(self, name: reply, object: nil); reopenDeviceId = nil; reopenRequestID = nil }
            DistributedNotificationCenter.default().postNotificationName(reopenNotification(deviceId), object: requestId, userInfo: ["version": launcherVersion], deliverImmediately: true)
            for _ in 0..<200 {
                try await Task.sleep(for: .milliseconds(100))
                if reopenAcknowledged {
                    stopping = true
                    NSApplication.shared.terminate(nil)
                    return
                }
            }
            if reopenRecovering {
                // A verified live owner may still own a running child/outbox.
                // Do not kill it solely because its network is recovering.
                throw LauncherError.message("ONE 正在恢复这台电脑的连接，已有任务不会重复执行。请保持 Key 插着，稍后再打开一次；不用重新安装。")
            }
            // A newer installed binary can be blocked by an older resident's
            // local lock. Authenticate first: the server rejects equal-version
            // duplicates but asks an older owner to exit with close code 4009.
            if let credentialUrl = findCredentialUrl(expectedDeviceId: deviceId, preferred: preferred),
               let credential = try? loadCredential(credentialUrl, expectedDeviceId: deviceId),
               let replacement = try? await connectLauncher(base: credential.serverBaseUrl, credentialUrl: credentialUrl, deviceId: deviceId) {
                defer { replacement.task.cancel(with: .goingAway, reason: nil) }
                for _ in 0..<30 {
                    if let lock = try acquireResidentLock(deviceId: deviceId) {
                        residentLock = lock
                        self.credentialUrl = credentialUrl
                        self.credential = credential
                        self.expectedDeviceId = deviceId
                        DistributedNotificationCenter.default().addObserver(self, selector: #selector(reopenRequested(_:)), name: reopenNotification(deviceId), object: nil)
                        startResidentMonitoring()
                        return
                    }
                    try await Task.sleep(for: .milliseconds(100))
                }
                let support = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true).appendingPathComponent("ONE", isDirectory: true)
                let digest = SHA256.hash(data: Data(deviceId.utf8)).map { String(format: "%02x", $0) }.joined()
                // Server authentication succeeded: an equal-version active
                // connection would have rejected this duplicate. Recover an
                // offline same-version owner as well as older owners.
                _ = terminateOlderResident(lock: support.appendingPathComponent(residentLockFilename(digest: digest)), support: support, newVersion: launcherVersion, allowEqualAfterAuthentication: true) { candidate in
                    (try? loadCredential(candidate, expectedDeviceId: deviceId)) != nil
                }
                for _ in 0..<50 {
                    if let lock = try acquireResidentLock(deviceId: deviceId) {
                        residentLock = lock
                        self.credentialUrl = credentialUrl
                        self.credential = credential
                        self.expectedDeviceId = deviceId
                        DistributedNotificationCenter.default().addObserver(self, selector: #selector(reopenRequested(_:)), name: reopenNotification(deviceId), object: nil)
                        startResidentMonitoring()
                        return
                    }
                    try await Task.sleep(for: .milliseconds(100))
                }
                throw LauncherError.message("新版已安装，但连接尚未恢复。请保持 Key 插入，再打开盘中的 ONE；不需要重复安装。")
            }
            // Compatibility with already-running older launchers. New
            // residents handle login themselves after authenticating.
            guard let credentialUrl = findCredentialUrl(expectedDeviceId: deviceId, preferred: preferred) else {
                throw LauncherError.message("没有找到 ONE Key，请插入后重试")
            }
            let credential = try loadCredential(credentialUrl, expectedDeviceId: deviceId)
            try await openLoginPage(base: credential.serverBaseUrl.trimmingCharacters(in: CharacterSet(charactersIn: "/")), credentialUrl: credentialUrl, deviceId: deviceId)
        } catch {
            if !stopping, startupMount?.removedDuringCheck(error) != true {
                showFailure(error, terminateAfterDismissal: false)
            }
        }
        stopping = true
        NSApplication.shared.terminate(nil)
    }

    private func monitorRemoval(of credentialUrl: URL, transport: LauncherLiveSocket) async {
        while !Task.isCancelled {
            do { try await Task.sleep(for: .milliseconds(500)) } catch { return }
            guard ownsTransport(transport), !Task.isCancelled else { return }
            if (try? loadCredential(credentialUrl, expectedDeviceId: expectedDeviceId)) == nil {
                transport.invalidate()
                if !residentMode {
                    stopping = true
                    NSApplication.shared.terminate(nil)
                }
                return
            }
        }
    }

    private func showFailure(_ error: Error, terminateAfterDismissal: Bool = true) {
        NSApplication.shared.activate(ignoringOtherApps: true)
        let alert = NSAlert()
        alert.messageText = "无法打开 ONE"
        alert.informativeText = error.localizedDescription
        alert.alertStyle = .warning
        alert.addButton(withTitle: "知道了")
        alert.runModal()
        if terminateAfterDismissal {
            stopping = true
            NSApplication.shared.terminate(nil)
        }
    }
}

@main
struct ONEKeyLauncher {
    @MainActor
    static func main() {
        if CommandLine.arguments.count == 3 && ["--one-create-document", "--one-create-document-exact"].contains(CommandLine.arguments[1]) { runDocumentCommand(); return }
        let residentMode = CommandLine.arguments.contains(residentArgument)
        let application = NSApplication.shared
        let credentialPath = commandLineValue(credentialArgument).map { URL(fileURLWithPath: $0) }
        let delegate = ONEKeyAppDelegate(residentMode: residentMode, expectedDeviceId: commandLineValue(deviceArgument), initialCredentialUrl: credentialPath)
        application.delegate = delegate
        application.setActivationPolicy(.accessory)
        application.run()
    }
}
