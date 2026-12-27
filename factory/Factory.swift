import AppKit
import SwiftUI

private let yellow = Color(red: 0.97, green: 0.83, blue: 0.32)
private let slate = Color(red: 0.105, green: 0.133, blue: 0.151)
private let muted = Color(red: 0.70, green: 0.76, blue: 0.79)
private typealias Reply = [String: String]

private enum IPCError: Error { case worker }

/// A single private child owns the pairing secret and the exclusive receipt lock.
private final class Worker {
    let process = Process()
    let input = Pipe()
    let output = Pipe()
    let queue = DispatchQueue(label: "cn.aiarrival.one.factory.worker")
    func call(_ request: Reply) throws -> Reply {
        if request.isEmpty {
            process.executableURL = URL(fileURLWithPath: "/usr/bin/python3")
            guard let url = Bundle.main.url(forResource: "worker", withExtension: "py") else { throw IPCError.worker }
            process.arguments = ["-I", "-B", url.path]
            process.environment = ["PATH": "/usr/bin:/bin:/usr/sbin:/sbin",
                                   "HOME": NSHomeDirectory(), "LC_ALL": "en_US.UTF-8"]
            process.standardInput = input
            process.standardOutput = output
            process.standardError = FileHandle.nullDevice
            try process.run()
        } else {
            guard process.isRunning else { throw IPCError.worker }
            var data = try JSONSerialization.data(withJSONObject: request)
            data.append(10)
            try input.fileHandleForWriting.write(contentsOf: data)
        }
        var bytes = Data()
        while !bytes.contains(10) && bytes.count < 8192 {
            let part = output.fileHandleForReading.availableData
            guard !part.isEmpty else { throw IPCError.worker }
            bytes.append(part)
        }
        guard let response = try JSONSerialization.jsonObject(with: bytes) as? Reply else { throw IPCError.worker }
        return response
    }
}

private final class Factory: ObservableObject {
    @Published var phase = "startup"
    @Published var notice = "正在核对制作器和内置启动器…"
    @Published var busy = false
    @Published var pairing = Reply()
    @Published var drive = Reply()
    @Published var expected = Reply()
    @Published var count = 0
    private var worker = Worker()
    private var poll: DispatchWorkItem?
    private var failedAt = ""
    private var writesInProgress = false {
        didSet {
            NSApp.windows.first?.standardWindowButton(.closeButton)?.isEnabled = !writesInProgress
        }
    }
    private var lastAction = ""
    private var sessionStarted: Date?
    var sessionExpired: Bool { sessionStarted.map { Date().timeIntervalSince($0) >= 4 * 3600 } ?? true }
    var serial: String { expected["serial"] ?? drive["serial"] ?? "" }
    var version: String { Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "" }
    var working: Bool { writesInProgress }
    var id: String { pairing["id"] ?? "" }

    init() { signal(SIGPIPE, SIG_IGN); request("") }

    func openPage() {
        if let url = URL(string: "https://theone.aiarrival.cn/factory#" + id), !id.isEmpty {
            NSWorkspace.shared.open(url)
        }
    }

    private func later(_ action: String, _ delay: Double = 2.5) {
        let item = DispatchWorkItem { [weak self] in self?.request(action) }
        poll = item
        DispatchQueue.main.asyncAfter(deadline: .now() + delay, execute: item)
    }

    func request(_ action: String) {
        guard !busy else { return }
        poll?.cancel()
        var body = Reply()
        lastAction = action
        if !action.isEmpty { body["action"] = action }
        if action == "scan" {
            body["expected"] = expected["volume"]
        }
        if ["resume", "blank", "verify", "eject", "finished"].contains(action) {
            guard !sessionExpired else { phase = "expired"; return }
            body["stamp"] = drive["stamp"]
            writesInProgress = true
            phase = (action == "verify") ? "checking" : (["eject", "finished"].contains(action) ? "ejecting" : "writing")
        }
        busy = true
        let command = body
        worker.queue.async { [weak self, worker] in
            let response = (try? worker.call(command)) ?? [
                "state": "startup", "message": "制作器已断开。请保留原盘并重新打开制作器，检查 Mac 已安装命令行工具。"
            ]
            DispatchQueue.main.async { [weak self] in
                self?.busy = false
                self?.writesInProgress = false
                self?.receive(response)
            }
        }
    }

    private func receive(_ reply: Reply) {
        switch reply["state"] {
        case "hello": phase = "initial"
        case "pair":
            pairing = reply
            phase = "pair"
            openPage()
            later("status")
        case "pending": phase = "pair"; later("status")
        case "approved":
            sessionStarted = Date()
            pairing = [:]
            phase = "approved"
            NSApp.activate(ignoringOtherApps: true)
        case "auth", "expired":
            sessionStarted = nil
            phase = "expired"
        case "wait":
            phase = expected.isEmpty ? "waiting" : "replug"
            later("scan", 2)
        case "blank", "resume", "eject", "finished":
            drive = reply
            phase = reply["state"]!
        case "verify":
            drive = reply
            request("verify")
        case "replug":
            expected = reply
            phase = "replug"
            later("scan", 5)
        case "done":
            count += (lastAction == "verify" ? 1 : 0)
            expected = reply
            phase = "done"
        default:
            failedAt = lastAction
            notice = reply["message"] ?? "请检查连接后重试。"
            phase = reply["state"] == "startup" ? "startup" : "error"
        }
    }

    func next() {
        expected = [:]
        drive = [:]
        scan()
    }

    func scan() {
        if sessionExpired { phase = "expired"; return }
        phase = expected.isEmpty ? "waiting" : "replug"
        request("scan")
    }

    func retry() {
        if failedAt == "pair" || failedAt == "status" {
            request(failedAt)
        } else { scan() }
    }

    var canReauthorize: Bool { !["pair", "status"].contains(failedAt) }
}

private struct CTA: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.font(.system(size: 14, weight: .semibold))
            .padding(.vertical, 11).padding(.horizontal, 18)
            .foregroundStyle(slate)
            .background(yellow.opacity(configuration.isPressed ? 0.74 : 1), in: Capsule())
    }
}

private struct FactoryView: View {
    @ObservedObject var f: Factory
    var title: String {
        switch f.phase {
        case "initial": return "先授权这台 Mac"
        case "pair": return "在授权页输入这六位数字"
        case "approved": return "工位已授权"
        case "expired": return "需要重新授权"
        case "waiting": return "等你插入一只空白盘"
        case "blank": return "确认要制作这只盘吗？"
        case "resume": return "发现上次未完成的制作"
        case "eject": return "已写入，需要断电复检"
        case "finished": return "这只 ONE 已放行"
        case "writing": return "正在制作，请勿拔盘"
        case "checking": return "正在复检，请勿拔盘"
        case "ejecting": return "正在核验并安全弹出"
        case "replug": return "已弹出，请重新插入原盘"
        case "done": return "可以拔下这只 ONE 了"
        case "startup": return f.busy ? "ONE 制作器" : "启动检查未通过"
        default: return "制作已暂停"
        }
    }
    var tip: String {
        switch f.phase {
        case "initial": return "请用超级管理员 Key 在浏览器中登录并授权。\n授权有效期 4 小时，最多制作 100 只。"
        case "pair": return "用管理员 Key 登录 ONE，输入下方数字并授权。\n仅在本机浏览器操作，请勿转发。"
        case "approved": return "请先安全弹出并拔下管理员 Key，断开其他外置硬盘，再插入一只目标盘。"
        case "expired": return "请先安全弹出目标盘。授权完成后插回原盘，可继续未完成的制作。"
        case "waiting": return "仅支持单分区 FAT16 或 FAT32 的可移除 USB 盘。也可以插回在本机制作的原盘继续。"
        case "blank": return "卷名将改为 ONE，并写入 Mac 和 Windows 启动器、卷图标与专属凭证。不会格式化。"
        case "resume": return "使用本机回执继续。已有文件会逐一核对，遇到不一致就停止。"
        case "eject": return "弹出后请拔下原盘，等 5 秒再插回，制作器会自动复检。"
        case "finished": return "不再重复发号。可以再次核对文件后安全弹出。"
        case "writing": return "正在写入启动器和图标、在线领取编号并回读。完成后会自动弹出。"
        case "checking": return "正在校验原盘、启动器签名和专属凭证。通过后会自动放行并弹出。"
        case "ejecting": return "请稍候，看到弹出成功提示后再拔盘。"
        case "replug": return "请拔下这只 ONE，等 5 秒再插回。\n制作器会自动复检、放行并再次弹出。"
        case "done": return "已通过复检并放行。用户首次打开时即可微信激活。"
        default: return f.notice
        }
    }
    private func primary(_ title: String, _ action: @escaping () -> Void) -> some View {
        Button(title, action: action).buttonStyle(CTA()).disabled(f.busy).opacity(f.busy ? 0.6 : 1)
    }
    @ViewBuilder private var details: some View {
        if f.phase == "pair" {
            Text(f.pairing["code"] ?? "").font(.system(size: 40, weight: .medium, design: .monospaced))
                .tracking(8).foregroundStyle(yellow)
        } else if ["blank", "resume", "eject", "finished"].contains(f.phase) {
            HStack(spacing: 14) {
                Image(systemName: "externaldrive.fill").font(.system(size: 25)).foregroundStyle(yellow)
                VStack(alignment: .leading, spacing: 7) {
                    Text([f.drive["label"], f.drive["capacity"], f.drive["disk"]].compactMap { $0 }.joined(separator: "  ·  "))
                        .font(.system(size: 16, weight: .medium))
                    Text(f.drive["volume"] ?? "").font(.system(size: 12, design: .monospaced)).foregroundStyle(muted)
                }
            }
        } else if ["replug", "done"].contains(f.phase) {
            Text(f.serial).font(.system(size: 23, weight: .medium, design: .monospaced))
                .foregroundStyle(yellow).textSelection(.enabled)
        } else if ["waiting", "writing", "checking", "ejecting"].contains(f.phase) {
            ProgressView().controlSize(.small)
        }
    }
    @ViewBuilder private var actions: some View {
        switch f.phase {
        case "initial", "expired": primary("在浏览器中授权") { f.request("pair") }
        case "pair": Button("重新打开授权页") { f.openPage() }
        case "approved": primary("检测目标盘") { f.scan() }
        case "blank", "resume", "eject", "finished":
            primary(["blank":"确认制作", "resume":"继续制作"][f.phase] ?? "核验并弹出") { f.request(f.phase) }
            Button("重新检测") { f.scan() }
        case "done": primary("制作下一只") { f.next() }
        case "error":
            primary("重新检查") { f.retry() }
            if f.canReauthorize { Button("重新授权") { f.request("pair") } }
        default: EmptyView()
        }
    }
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 10) {
                Circle().fill(yellow).frame(width: 27, height: 27).overlay(
                    Capsule().fill(slate).frame(width: 3, height: 18).rotationEffect(.degrees(5)))
                Text("ONE   制作器").font(.system(size: 15, weight: .semibold))
                Spacer()
                Text("内部使用   /   " + f.version).foregroundStyle(muted).font(.system(size: 12))
            }
            Spacer()
            Text(title).font(.system(size: 27, weight: .semibold))
            Text(tip).font(.system(size: 15)).foregroundStyle(muted).lineSpacing(5)
                .fixedSize(horizontal: false, vertical: true).padding(.top, 12)
            details.padding(.top, 24)
            Spacer()
            HStack(spacing: 18) {
                actions
                Spacer()
                if f.count != 0 { Text("本次已放行 \(f.count) 只").foregroundStyle(muted) }
            }
            .buttonStyle(.plain)
            .frame(height: 44)
        }
        .padding(.horizontal, 36).padding(.top, 40).padding(.bottom, 28)
        .frame(width: 530, height: 380)
        .foregroundStyle(.white).background(slate)
        .preferredColorScheme(.dark)
        .interactiveDismissDisabled(f.working)
    }
}

private final class Delegate: NSObject, NSApplicationDelegate {
    weak var factory: Factory?
    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        guard factory?.working == true else { return .terminateNow }
        NSSound.beep()
        return .terminateCancel
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.windows.first?.standardWindowButton(.zoomButton)?.isEnabled = false
        NSApp.activate(ignoringOtherApps: true)
    }
}

@main
struct FactoryApp: App {
    @NSApplicationDelegateAdaptor(Delegate.self) private var delegate
    @StateObject private var factory = Factory()
    var body: some Scene {
        Window("ONE 制作器", id: "factory") {
            FactoryView(f: factory).onAppear { delegate.factory = factory }
        }
            .windowStyle(.hiddenTitleBar).windowResizability(.contentSize)
            .commands { CommandGroup(replacing: .newItem) {} }
    }
}
