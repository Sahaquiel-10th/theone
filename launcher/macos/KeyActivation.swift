import Foundation
import CryptoKit
import Security
import Darwin

// No redirect, cookie jar, URL cache, or configurable origin for factory tickets.
private final class ActivationTransport: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask,
                    willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
                    completionHandler: @escaping (URLRequest?) -> Void) { completionHandler(nil) }

    static func post(_ url: URL, _ body: Data) async throws -> Data {
        var request = URLRequest(url: url, timeoutInterval: 12)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = body
        let session = URLSession(configuration: .ephemeral, delegate: ActivationTransport(), delegateQueue: nil)
        defer { session.invalidateAndCancel() }
        let (data, response) = try await session.data(for: request)
        guard data.count <= 16_384, let http = response as? HTTPURLResponse else { throw ActivationError.unavailable }
        guard http.statusCode == 200 else {
            struct Rejection: Decodable { let error: String }
            if let message = try? JSONDecoder().decode(Rejection.self, from: data).error,
               !message.isEmpty, message.count <= 160 { throw ActivationError(message) }
            throw ActivationError.unavailable
        }
        return data
    }
}

struct ActivationError: LocalizedError {
    let message: String
    init(_ message: String) { self.message = message }
    var errorDescription: String? { message }
    static let unavailable = ActivationError("暂时无法连接 ONE 激活服务。请检查网络，再双击同一枚 Key 上的 ONE。")
    static let changed = ActivationError("激活文件不匹配或 Key 已拔出。请重新插入原来的 Key，再打开 ONE。")
    static let expired = ActivationError("激活请求已过期，请重新双击同一枚 Key 上的 ONE。")
}

// The resident alone accesses .one. No account, ticket, or seed enters the
// installed application or UserDefaults. Pending state is shared with Windows.
struct KeyActivation {
    static let origin = "https://theone.aiarrival.cn"
    private let credential: URL
    private let ticketURL: URL
    private let pending: URL
    private var directory: URL { credential.deletingLastPathComponent() }

    private let volumeUUID: String?
    private let checkMedia: () throws -> Void

    init(credential: URL, volumeUUID: String?, checkMedia: @escaping () throws -> Void) {
        self.volumeUUID = volumeUUID
        self.checkMedia = checkMedia
        self.credential = credential
        let directory = credential.deletingLastPathComponent()
        ticketURL = directory.appendingPathComponent("activation-ticket.json")
        pending = directory.appendingPathComponent("activation-pending.json")
    }

    private struct Ticket: Decodable { let version: Int; let ticket: String }
    private struct Pending: Codable {
        let version: Int
        let privateKeyRaw: String
        let publicKeyRaw: String
        let ticketHash: String
    }
    private struct Challenge: Decodable {
        let activationId: String
        let nonce: String
        let expiresAt: String
        let scene: String
        let displayCode: String
        let alreadyActive: Bool?
    }
    private struct Result: Decodable { let status: String; let deviceId: String? }

    // lstat distinguishes missing files from damaged credentials, dangling
    // symlinks, and permission errors. Never replace any existing credential.
    private func absent(_ url: URL) -> Bool {
        var info = stat()
        return lstat(url.path, &info) != 0 && errno == ENOENT
    }

    var required: Bool {
        guard absent(credential) else { return false }
        var dir = stat(), file = stat()
        return lstat(directory.path, &dir) == 0 && (dir.st_mode & S_IFMT) == S_IFDIR
            && lstat(ticketURL.path, &file) == 0 && (file.st_mode & S_IFMT) == S_IFREG
    }

    private func read(_ url: URL) throws -> Data {
        var info = stat()
        guard lstat(url.path, &info) == 0, (info.st_mode & S_IFMT) == S_IFREG,
              info.st_size > 0, info.st_size <= 4096 else { throw ActivationError.changed }
        return try Data(contentsOf: url)
    }

    private func create(_ data: Data, at url: URL) throws {
        // Stage beside the destination (also on FAT), flush and read back
        // before publishing. moveItem fails if another writer won the race.
        let temp = directory.appendingPathComponent("activation-\(UUID().uuidString).tmp")
        try data.write(to: temp, options: .withoutOverwriting)
        defer { try? FileManager.default.removeItem(at: temp) }
        let handle = try FileHandle(forWritingTo: temp)
        try handle.synchronize()
        try handle.close()
        guard try read(temp) == data, absent(url) else { throw ActivationError.changed }
        try FileManager.default.moveItem(at: temp, to: url)
        guard try read(url) == data else { throw ActivationError.changed }
    }

    private func matches(_ text: String, _ format: String) -> Bool {
        text.range(of: "\\A" + format + "\\z", options: .regularExpression) != nil
    }

    private func encode(_ data: Data) -> String {
        data.base64EncodedString().replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    }

    private func bytes32(_ value: String) throws -> Data {
        let encoded = value.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        guard value.utf8.count == 43, let data = Data(base64Encoded: encoded + "="),
              data.count == 32, encode(data) == value else { throw ActivationError.changed }
        return data
    }

    private func loadTicket() throws -> String {
        try checkMedia()
        guard required, let parsed = try? JSONDecoder().decode(Ticket.self, from: read(ticketURL)),
              parsed.version == 1, (try? bytes32(parsed.ticket)) != nil else { throw ActivationError.changed }
        return parsed.ticket
    }

    var ticketFingerprint: Data? {
        guard let ticket = try? loadTicket() else { return nil }
        return Data(SHA256.hash(data: Data(ticket.utf8)))
    }

    private func prepare(ticket: String) throws -> String {
        let hash = encode(Data(SHA256.hash(data: Data(ticket.utf8))))
        if absent(pending) {
            let key = Curve25519.Signing.PrivateKey()
            let state = Pending(version: 1, privateKeyRaw: encode(key.rawRepresentation),
                                publicKeyRaw: encode(key.publicKey.rawRepresentation), ticketHash: hash)
            try create(JSONEncoder().encode(state), at: pending)
        }
        guard let state = try? JSONDecoder().decode(Pending.self, from: read(pending)),
              state.version == 1, state.ticketHash == hash else { throw ActivationError.changed }
        return state.publicKeyRaw
    }

    private func keyOnDisk(ticket: String, publicKey: String) throws -> Curve25519.Signing.PrivateKey {
        guard try loadTicket() == ticket,
              let state = try? JSONDecoder().decode(Pending.self, from: read(pending)),
              state.version == 1, state.publicKeyRaw == publicKey,
              state.ticketHash == encode(Data(SHA256.hash(data: Data(ticket.utf8)))) else { throw ActivationError.changed }
        let key = try Curve25519.Signing.PrivateKey(rawRepresentation: bytes32(state.privateKeyRaw))
        guard encode(key.publicKey.rawRepresentation) == publicKey else { throw ActivationError.changed }
        return key
    }

    private func publish(ticket: String, publicKey: String, device: String) throws {
        let key = try keyOnDisk(ticket: ticket, publicKey: publicKey)
        var fields: [String: Any] = [
            "version": 1, "deviceId": device, "serverBaseUrl": Self.origin,
            "publicKeyRaw": publicKey, "privateKeyRaw": encode(key.rawRepresentation)
        ]
        fields["volumeUUID"] = volumeUUID
        try create(JSONSerialization.data(withJSONObject: fields), at: credential)
        try? FileManager.default.removeItem(at: pending)
    }

    typealias Post = (URL, Data) async throws -> Data
    @MainActor
    private func api(_ endpoint: String, _ fields: [String: String], post: Post) async throws -> Data {
        let url = URL(string: "\(Self.origin)/api/one-key/activation/\(endpoint)")!
        do {
            let response = try await post(url, JSONEncoder().encode(fields))
            try Task.checkCancellation()
            return response
        } catch let failure as ActivationError { throw failure }
        catch is CancellationError { throw CancellationError() }
        catch { throw ActivationError.unavailable }
    }

    private func decode<T: Decodable>(_ type: T.Type, from data: Data) throws -> T {
        guard let value = try? JSONDecoder().decode(type, from: data) else { throw ActivationError.unavailable }
        return value
    }

    @MainActor
    func run(installation: String, open: (URL) -> Bool, post: Post = ActivationTransport.post,
             pause: () async throws -> Void = { try await Task.sleep(for: .seconds(2.5)) }) async throws -> String {
        guard matches(installation, "[0-9a-f]{32}") else { throw ActivationError.changed }
        let ticket = try loadTicket()
        let publicKey = try prepare(ticket: ticket)
        _ = try keyOnDisk(ticket: ticket, publicKey: publicKey)
        var fields = ["ticket": ticket, "publicKeyRaw": publicKey, "installationId": installation]
        fields["volumeUUID"] = volumeUUID
        let challenge = try decode(Challenge.self, from: await api("start", fields, post: post))
        let device = try await finish(challenge, installation: installation, endpoint: "finish", open: open,
            key: { try keyOnDisk(ticket: ticket, publicKey: publicKey) }, post: post, pause: pause)
        try publish(ticket: ticket, publicKey: publicKey, device: device)
        return device
    }

    // Never copy login material to this computer. On each poll re-read the
    // same device from its original USB. The browser receives only the scene.
    @MainActor
    func confirmComputer(installation: String, device: String, open: (URL) -> Bool,
                         key: () throws -> Curve25519.Signing.PrivateKey,
                         post: Post = ActivationTransport.post,
                         pause: () async throws -> Void = { try await Task.sleep(for: .seconds(2.5)) }) async throws {
        guard let volumeUUID else { return }
        guard matches(installation, "[0-9a-f]{32}"), matches(device, "[A-Za-z0-9_-]{1,128}") else {
            throw ActivationError.changed
        }
        try checkMedia()
        var random = Data(count: 18)
        guard random.withUnsafeMutableBytes({ SecRandomCopyBytes(kSecRandomDefault, 18, $0.baseAddress!) }) == errSecSuccess
        else { throw ActivationError.unavailable }
        let nonce = encode(random)
        let proof = Data("ONE-COMPUTER-V1\n\(device)\n\(installation)\n\(volumeUUID)\n\(nonce)".utf8)
        let fields = ["deviceId": device, "installationId": installation, "volumeUUID": volumeUUID,
                      "nonce": nonce, "signature": encode(try key().signature(for: proof))]
        let response = try await api("computer/start", fields, post: post)
        try checkMedia()
        let status = try decode(Result.self, from: response).status
        if status == "trusted" { return }
        guard status == "pending" else { throw ActivationError.unavailable }
        let challenge = try decode(Challenge.self, from: response)
        guard challenge.alreadyActive != true else { throw ActivationError.unavailable }
        _ = try await finish(challenge, installation: installation, endpoint: "computer/finish", expected: device,
                             open: open, key: key, post: post, pause: pause)
    }

    @MainActor
    private func finish(_ challenge: Challenge, installation: String, endpoint: String, expected: String? = nil,
                        open: (URL) -> Bool, key: () throws -> Curve25519.Signing.PrivateKey,
                        post: Post, pause: () async throws -> Void) async throws -> String {
        try Task.checkCancellation()
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        guard matches(challenge.activationId, "[A-Za-z0-9_-]{24}"),
              (try? bytes32(challenge.nonce)) != nil,
              let expiry = formatter.date(from: challenge.expiresAt) ?? ISO8601DateFormatter().date(from: challenge.expiresAt)
        else { throw ActivationError.unavailable }
        guard expiry > Date() else { throw ActivationError.expired }
        if challenge.alreadyActive != true {
            guard matches(challenge.scene, "[A-Za-z0-9_-]{24}"), matches(challenge.displayCode, "[0-9]{4}"),
                  let url = URL(string: "\(Self.origin)/activate#\(challenge.scene).\(challenge.displayCode)")
            else { throw ActivationError.unavailable }
            try checkMedia()
            _ = try key()
            guard open(url) else { throw ActivationError("无法打开激活页。请检查默认浏览器设置，再双击 ONE。") }
        }
        let proof = Data("ONE-ACTIVATE-V1\n\(challenge.activationId)\n\(installation)\n\(challenge.nonce)".utf8)
        for _ in 0..<240 {
            try Task.checkCancellation()
            guard expiry > Date() else { throw ActivationError.expired }
            try checkMedia()
            let signature = try key().signature(for: proof)
            let fields = [
                "activationId": challenge.activationId, "installationId": installation, "signature": encode(signature)
            ]
            let response = try await api(endpoint, fields, post: post)
            let answer = try decode(Result.self, from: response)
            switch answer.status {
            case "pending": try await pause()
            case "active":
                try checkMedia()
                _ = try key()
                guard let device = answer.deviceId ?? expected, matches(device, "[A-Za-z0-9_-]{1,128}"),
                      expected == nil || expected == device else { throw ActivationError.unavailable }
                return device
            case "expired": throw ActivationError.expired
            case "revoked": throw ActivationError("这枚 ONE Key 已停用，请联系管理员。")
            default: throw ActivationError.unavailable
            }
        }
        throw ActivationError.expired
    }
}
