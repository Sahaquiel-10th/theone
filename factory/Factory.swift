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
    @Published var access = Reply()
    @Published var voucher = ""
    @Published var confirmErase = false
    private var blockedMount = ""
    private var selectedMount = ""
    var supplier: Bool { access["limit"] != nil }
    var initialize: Bool { drive["initialize"] == "yes" }
    var protectedIndex: Bool { drive["protectedIndex"] == "yes" }
    var gift: Bool { expected["profile"] == "the-one-v1" }
    var exhausted: Bool { supplier && access["remaining"] == "0" }
    var quota: String {
        guard let left = access["remaining"], let total = access["limit"] else { return "" }
        return "还可制 " + left + " / " + total + " 只"
    }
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
    var version: String { Bundle.main.infoDictionary?["CFBundleVersion"] as? String ?? "" }
    var working: Bool { writesInProgress }
    var id: String { pairing["id"] ?? "" }

    init() { signal(SIGPIPE, SIG_IGN); request("") }

    func switchAccess() {
        guard !busy && !working else { return }
        poll?.cancel()
        sessionStarted = nil
        voucher = ""
        pairing = [:]
        access = [:]
        phase = "initial"
    }

    func openPage() {
        if let url = URL(string: "https://theone.aiarrival.cn/factory#" + id), !id.isEmpty {
            NSWorkspace.shared.open(url)
        }
    }

    func chooseRoot() {
        guard phase == "rootAccess", !busy, !blockedMount.isEmpty else { return }
        let target = URL(fileURLWithPath: blockedMount, isDirectory: true)
        let panel = NSOpenPanel()
        panel.canChooseDirectories = true
        panel.canChooseFiles = false
        panel.canCreateDirectories = false
        panel.allowsMultipleSelection = false
        panel.resolvesAliases = false
        panel.directoryURL = target
        panel.message = "选择「" + target.lastPathComponent + "」根目录，然后重新检测。此操作不会写入或格式化。"
        panel.prompt = "选择这只盘"
        guard panel.runModal() == .OK, let url = panel.url else { return }
        guard url.isFileURL, url.path == blockedMount else {
            notice = "所选位置不符。请在侧栏点「" + target.lastPathComponent + "」，不要选择子文件夹。"
            return
        }
        // Never direct the worker to a path supplied by a picker. Scan the
        // physical media again and request a fresh confirmation before writes.
        selectedMount = blockedMount
        retry()
    }

    private func later(_ action: String, _ delay: Double = 2.5) {
        let item = DispatchWorkItem { [weak self] in self?.request(action) }
        poll = item
        DispatchQueue.main.asyncAfter(deadline: .now() + delay, execute: item)
    }

    func request(_ action: String) {
        guard !busy else { return }
        poll?.cancel()
        if ["blank", "verify", "resume", "scan", "finished", "eject"].contains(action) && sessionExpired {
            notice = "本次授权已超时。请使用原制盘码或管理员重新授权，再插入原盘继续。"
            phase = "expired"
            return
        }
        var body = Reply()
        lastAction = action
        if !action.isEmpty { body["action"] = action }
        if action == "probe" {
            voucher = ""
            phase = "probing"
        }
        if action == "redeem" {
            let code = voucher.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !code.isEmpty else { return }
            body["code"] = code
            voucher = ""
        }
        if action == "blank" && initialize { body["initialize"] = "yes" }
        if action == "scan" {
            body["expected"] = expected["volume"]
        }
        if ["resume", "blank", "verify", "eject", "finished"].contains(action) {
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
        if reply["limit"] != nil {
            for field in ["limit", "remaining", "batchLabel"] { access[field] = reply[field] }
        }
        switch reply["state"] {
        case "hello": phase = "initial"
        case "pair":
            pairing = reply
            phase = "pair"
            openPage()
            later("status")
        case "pending": phase = "pair"; later("status")
        case "approved":
            if reply["limit"] == nil { access = [:] }
            sessionStarted = Date()
            pairing = [:]
            phase = "approved"
            NSApp.activate(ignoringOtherApps: true)
        case "auth", "expired":
            sessionStarted = nil
            notice = reply["message"] ?? "请重新输入制盘码或授权。如有未完成的盘，使用原来的授权继续。"
            phase = "expired"
        case "rootAccess":
            failedAt = lastAction
            guard let mount = reply["mount"], mount.hasPrefix("/Volumes/"),
                  !mount.dropFirst(9).isEmpty, !mount.dropFirst(9).contains("/"),
                  ![".", ".."].contains(String(mount.dropFirst(9))) else {
                phase = "error"
                notice = "无法核对挂载位置。请确认只连接一只目标盘。"
                return
            }
            blockedMount = mount
            notice = selectedMount == mount
                ? "仍无法读写根目录。请检查这只盘能否写入，以及「隐私与安全性 → 文件与文件夹」中 ONE 制作器的可移除宗卷权限。无需格式化。"
                : reply["message"] ?? "请选择目标盘根目录后重新检测。"
            phase = "rootAccess"
        case "wait":
            selectedMount = ""
            phase = expected.isEmpty ? "waiting" : "replug"
            later("scan", 2)
        case "probe", "blank", "resume", "eject", "finished":
            selectedMount = ""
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
            if lastAction == "redeem" {
                notice = reply["message"] ?? "授权未成功，请核对制盘码和网络。"
                phase = "expired"
                return
            }
            failedAt = lastAction
            notice = reply["message"] ?? "请检查连接后重试。"
            phase = reply["state"] == "startup" ? "startup" : (lastAction == "probe" ? "probeError" : "error")
        }
    }

    func next() {
        expected = [:]
        drive = [:]
        scan()
    }

    func scan() {
        phase = expected.isEmpty ? "waiting" : "replug"
        request("scan")
    }

    func retry() {
        if ["pair", "status", "probe"].contains(failedAt) {
            request(failedAt)
        } else { scan() }
    }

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
        case "initial": return "开始制作 ONE Key"
        case "pair": return "在授权页输入这六位数字"
        case "approved": return f.exhausted ? "这批额度已用完" : "制作已授权"
        case "expired": return "需要重新授权"
        case "waiting": return "等你插入一只空白盘"
        case "probing": return "正在只读检测"
        case "probeError": return "只读检测未通过"
        case "probe": return f.protectedIndex ? "可保留原格式制作" : "空盘检查通过"
        case "rootAccess": return "需要访问这只盘"
        case "blank": return f.exhausted ? "请换用新的制盘码" : (f.protectedIndex ? "保留原格式制作" : "核对这只空白盘")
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
        case "initial": return "供应商输入制盘码即可，无需登录。\n如有管理员 Key，也可以直接在浏览器授权。"
        case "pair": return "用管理员 Key 登录 ONE，输入下方数字并授权。\n仅在本机浏览器操作，请勿转发。"
        case "approved":
            if f.exhausted { return "已领号的原盘仍可在本机继续复检。制作新盘需要新的制盘码。" }
            if f.supplier { return "只连接一只目标盘。每只新盘领号时使用一个名额，原盘重试和复检不重复计数。" }
            return "请先安全弹出并拔下管理员 Key，再插入唯一一只目标盘。4 小时内最多新制 100 只。"
        case "probing": return "仅核对目标盘和根目录访问权限，不会联网、写入或格式化。"
        case "probe":
            let result = f.protectedIndex ? "macOS 保护了索引目录，可保留索引和卷标识制作。"
                                       : (f.initialize ? "正式制作时需再次确认是否清空并初始化。" : "正式制作时将保留原格式。")
            return result + "\n本次未联网、未写入，也未使用额度。授权后还需核对设备是否重复。"
        case "expired": return f.notice
        case "waiting": return "仅支持单分区 FAT16 或 FAT32 的可移除 USB 盘。也可以插回在本机制作的原盘继续。"
        case "blank":
            if f.exhausted { return "已领号的盘可继续复检。新盘请联系发码人，换用有余额的制盘码。" }
            if f.protectedIndex {
                return "macOS 保护了索引目录。将保留索引和卷标识，在线核对无重复后写入 The One、图标和双端启动器。\n首次激活赠 1 个月普通会员（99 元档）。"
            }
            return (f.initialize ? "将清空此盘并格式化为 FAT32。" : "只写入空白盘，不格式化。") + "卷名 The One，使用 ONE 图标，写入 Mac 与 Windows 启动器。\n首次激活赠 1 个月普通会员（99 元档）。"
        case "resume": return "使用本机回执继续。已有文件会逐一核对，遇到不一致就停止。"
        case "eject": return "弹出后请拔下原盘，等 5 秒再插回，制作器会自动复检。"
        case "finished": return "不再重复发号。可以再次核对文件后安全弹出。"
        case "writing": return "正在写入启动器和图标、在线领取编号并回读。完成后会自动弹出。"
        case "checking": return "正在校验原盘、启动器签名和专属凭证。通过后会自动放行并弹出。"
        case "ejecting": return "请稍候，看到弹出成功提示后再拔盘。"
        case "replug": return "请拔下这只 ONE，等 5 秒再插回。\n制作器会自动复检、放行并再次弹出。"
        case "done": return f.gift ? "复检通过，已安全弹出。用户首次微信激活时将获赠 1 个月普通会员（99 元档）。" : "复检通过，已安全弹出。用户首次打开时即可微信激活。"
        default: return f.notice
        }
    }
    private func primary(_ title: String, _ action: @escaping () -> Void) -> some View {
        Button(title, action: action).buttonStyle(CTA()).disabled(f.busy).opacity(f.busy ? 0.6 : 1)
    }
    @ViewBuilder private var details: some View {
        if ["initial", "expired"].contains(f.phase) {
            VStack(alignment: .leading, spacing: 10) {
                SecureField("粘贴供应商制盘码", text: $f.voucher)
                    .textFieldStyle(.plain).font(.system(size: 16, design: .monospaced))
                    .padding(.horizontal, 16).frame(height: 46)
                    .background(Color.white.opacity(0.075), in: RoundedRectangle(cornerRadius: 12))
                    .disabled(f.busy).onSubmit { f.request("redeem") }
                Text("额度由同一码共享。退出后可重新输入，已用数量会保留。")
                    .foregroundStyle(muted).font(.system(size: 12))
            }
        } else if f.phase == "approved" && f.supplier {
            Text(f.access["batchLabel"] ?? "").font(.headline).lineLimit(2).foregroundStyle(yellow)
        } else if f.phase == "pair" {
            Text(f.pairing["code"] ?? "").font(.system(size: 40, weight: .medium, design: .monospaced))
                .tracking(8).foregroundStyle(yellow)
        } else if ["probe", "blank", "resume", "eject", "finished"].contains(f.phase) {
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
        } else if ["probing", "waiting", "writing", "checking", "ejecting"].contains(f.phase) {
            ProgressView().controlSize(.small)
        }
    }
    @ViewBuilder private var actions: some View {
        switch f.phase {
        case "initial", "expired":
            let empty = f.voucher.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            primary(f.busy ? "正在核对…" : "使用制盘码") { f.request("redeem") }
                .disabled(empty).opacity(empty ? 0.55 : 1)
            Button("管理员授权") { f.voucher = ""; f.request("pair") }.disabled(f.busy)
            if f.phase == "initial" && f.expected.isEmpty {
                Button("只检测空盘") { f.request("probe") }.disabled(f.busy)
            }
        case "probe", "probeError":
            primary("返回授权") { f.switchAccess() }
            Button("重新检测") { f.request("probe") }.disabled(f.busy)
        case "pair":
            Button("重新打开授权页") { f.openPage() }
            Button("返回") { f.switchAccess() }.disabled(f.busy)
        case "approved":
            primary(f.exhausted ? "复检原盘" : "检测目标盘") { f.scan() }
            Button("更换授权") { f.switchAccess() }
        case "waiting": Button("返回授权") { f.switchAccess() }.disabled(f.busy)
        case "blank":
            if f.exhausted {
                primary("更换授权") { f.switchAccess() }
            } else if f.initialize {
                primary("初始化并制作") { f.confirmErase = true }
            } else {
                primary(f.protectedIndex ? "不格式化，继续制作" : "确认制作") { f.request("blank") }
            }
            Button("重新检测") { f.scan() }
        case "resume", "eject", "finished":
            primary(f.phase == "resume" ? "继续制作" : "核验并弹出") { f.request(f.phase) }
            Button("重新检测") { f.scan() }
        case "done":
            if f.exhausted { primary("更换制盘码") { f.expected = [:]; f.drive = [:]; f.switchAccess() } }
            else { primary("制作下一只") { f.next() } }
            Button("完成") { NSApp.terminate(nil) }
        case "rootAccess":
            primary("选择目标盘") { f.chooseRoot() }
            Button("重新检测") { f.retry() }.disabled(f.busy)
            Button("返回授权") { f.switchAccess() }.disabled(f.busy)
        case "error":
            primary("重新检查") { f.retry() }
            Button("重新授权") { f.switchAccess() }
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
                if f.supplier && !["initial","expired"].contains(f.phase) {
                    Text(f.quota).foregroundStyle(yellow).font(.system(size: 13, weight: .medium))
                }
                Text("  /  " + f.version).foregroundStyle(muted).font(.system(size: 12))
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
        .frame(width: 560, height: 416)
        .alert("清空并制作这只 U 盘？", isPresented: $f.confirmErase) {
            Button("取消", role: .cancel) {}
            Button("确认清空并制作", role: .destructive) {
                if f.phase == "blank" && f.initialize && !f.exhausted { f.request("blank") }
            }
        } message: {
            Text([f.drive["label"], f.drive["capacity"], f.drive["disk"]].compactMap { $0 }.joined(separator: " · ")
                 + "\n将清空此卷的全部内容，无法撤销。请确认这是本次需要制作的空盘。")
        }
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
