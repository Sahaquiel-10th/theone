import AppKit
import SwiftUI

private let yellow = Color(red: 0.97, green: 0.83, blue: 0.32)
private let slate = Color(red: 0.105, green: 0.133, blue: 0.151)
private let muted = Color(red: 0.70, green: 0.76, blue: 0.79)
private typealias Reply = [String: String]

private enum IPCError: Error { case worker }

/// The destructive prompt approves exactly one scan, never a later insertion.
struct MakerConfirmation: Equatable {
    let stamp: String
    let erase: Bool
    let protectedIndex: Bool
    let original: String?

    init?(scan: [String: String], grant: String?) {
        guard scan["state"] == "blank", let stamp = scan["stamp"], !stamp.isEmpty,
              let mode = scan["initialize"], mode == "yes" || mode == "no",
              let index = scan["protectedIndex"], index == "yes" || index == "no",
              grant == scan["reissueSerial"] else { return nil }
        if let grant, grant.wholeMatch(of: #/ONE-USB-F[0-9]{6}-[0-9]{4}/#) == nil { return nil }
        self.stamp = stamp
        self.erase = mode == "yes"
        self.protectedIndex = index == "yes"
        self.original = grant
    }

    func matches(_ digits: String) -> Bool {
        guard erase, let original else { return true }
        return digits == original.suffix(4)
    }

    func fields(confirmed: MakerConfirmation?, digits: String) -> [String: String]? {
        guard matches(digits), erase ? confirmed == self : confirmed == nil else { return nil }
        var body = ["stamp": stamp]
        body["reissueSerial"] = original
        if erase {
            body["initialize"] = "yes"
            if protectedIndex { body["protectedIndex"] = "yes" }
        }
        return body
    }
}

/// A recovery confirmation is valid only for this drive and this set of temporary files.
struct MakerRecovery: Equatable {
    let stamp: String
    let serial: String
    let volume: String
    let recoveryId: String

    init?(scan: [String: String], expected: [String: String]) {
        guard scan["state"] == "recovery", let stamp = scan["stamp"], !stamp.isEmpty,
              let serial = scan["serial"], serial.wholeMatch(of: #/ONE-USB-F[0-9]{6}-[0-9]{4}/#) != nil,
              let volume = scan["volume"], !volume.isEmpty,
              let token = scan["recoveryId"], !token.isEmpty,
              expected.isEmpty || (expected["volume"] == volume && expected["serial"] == serial)
        else { return nil }
        self.stamp = stamp
        self.serial = serial
        self.volume = volume
        self.recoveryId = token
    }

    func fields(confirmed: MakerRecovery?) -> [String: String]? {
        guard confirmed == self else { return nil }
        return ["stamp": stamp, "recoveryId": recoveryId]
    }
}

/// Only the exact directory named by the worker may be granted access.
struct MakerDirectory: Equatable {
    struct Cleanup: Equatable {
        let device: String
        let volume: String
    }
    let mount: String
    let trash: Bool
    let cleanup: Cleanup?
    var path: String { trash ? mount + "/.Trashes" : mount }
    var root: URL { URL(fileURLWithPath: mount, isDirectory: true) }

    init?(reply: [String: String], action: String, expected: [String: String] = [:]) {
        guard let mount = reply["mount"], mount.hasPrefix("/Volumes/"),
              !["", ".", ".."].contains(String(mount.dropFirst(9))),
              !mount.dropFirst(9).contains("/"), !mount.utf8.contains(where: { $0 < 32 || $0 == 127 }),
              let state = reply["state"], ["rootAccess", "trashAccess"].contains(state)
        else { return nil }
        self.mount = mount
        trash = state == "trashAccess"
        if trash, reply["trashCanClean"] == "yes", ["scan", "verify", "recover"].contains(action) {
            guard let device = reply["trashDevice"], let number = dev_t(device),
                  number > 0, String(number) == device,
                  let volume = reply["volume"], UUID(uuidString: volume)?.uuidString == volume,
                  volume != "00000000-0000-0000-0000-000000000000",
                  let serial = reply["serial"], serial.wholeMatch(of: #/ONE-USB-F[0-9]{6}-[0-9]{4}/#) != nil,
                  expected.isEmpty || (expected["volume"] == volume && expected["serial"] == serial)
            else { return nil }
            cleanup = Cleanup(device: device, volume: volume)
        } else {
            cleanup = nil
        }
    }

    func matches(_ url: URL) -> Bool {
        url.isFileURL && url.path == path
    }
}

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
    @Published var eraseDigits = ""
    @Published var pending: MakerConfirmation?
    @Published var pendingRecovery: MakerRecovery?
    @Published private(set) var setAsideNotice = ""
    var original: String? { access["reissueSerial"] }
    var plan: MakerConfirmation? { MakerConfirmation(scan: drive, grant: original) }
    var recovery: MakerRecovery? { MakerRecovery(scan: drive, expected: expected) }
    private var blocked: MakerDirectory?
    private var selected = ""
    var canCleanTrash: Bool { blocked?.cleanup != nil }
    var canSetAside: Bool {
        !working && !sessionExpired && original == nil && !exhausted &&
        (["recovery", "replug"].contains(phase) ||
         (["error", "rootAccess", "trashAccess"].contains(phase) &&
          ["scan", "verify", "recover", "eject", "resume", "blank", "finished"].contains(failedAt)))
    }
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
    private var reportedSerial: String?
    var serial: String { expected["serial"] ?? reportedSerial ?? drive["serial"] ?? "" }
    var version: String { Bundle.main.infoDictionary?["CFBundleVersion"] as? String ?? "" }
    var working: Bool { writesInProgress }
    var id: String { pairing["id"] ?? "" }

    init() { signal(SIGPIPE, SIG_IGN); request("") }

    private func resetDrive() {
        poll?.cancel()
        pending = nil
        pendingRecovery = nil
        setAsideNotice = ""
        eraseDigits = ""
        failedAt = ""
        reportedSerial = nil
        blocked = nil
        selected = ""
        drive = [:]
        expected = [:]
    }

    func setAside() {
        guard !busy && canSetAside else { return }
        let identity = serial.isEmpty ? "这只盘" : " " + serial
        resetDrive()
        setAsideNotice = "请先在访达（Finder）安全弹出\(identity)。\n请单独存放，暂勿出货。之后可在本机用原授权继续复检。\n换盘后点「检测目标盘」。"
        phase = "approved"
    }

    func switchAccess() {
        guard !busy && !working else { return }
        resetDrive()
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

    private var trashHelp: String { "请回到原电脑核对这只盘的废纸篓和权限，保留文件，暂勿出货。" }

    func chooseDirectory() {
        guard ["rootAccess", "trashAccess"].contains(phase), !busy, let target = blocked else { return }
        let panel = NSOpenPanel()
        panel.canChooseDirectories = true
        panel.canChooseFiles = false
        panel.canCreateDirectories = false
        panel.allowsMultipleSelection = false
        panel.resolvesAliases = false
        panel.showsHiddenFiles = target.trash
        panel.directoryURL = target.root
        if target.trash {
            panel.message = "只选「\(target.root.lastPathComponent)」中的 .Trashes。\n" + (canCleanTrash
                ? "确认后只移除本盘空废纸篓目录和系统标记，不清除任何废弃文件。"
                : "仅授权访问，不清空废纸篓。")
            panel.prompt = canCleanTrash ? "确认清理空目录" : "选择 .Trashes"
        } else {
            panel.message = "选择「\(target.root.lastPathComponent)」根目录，然后重新检测。此操作不会写入或格式化。"
            panel.prompt = "选择这只盘"
        }
        guard panel.runModal() == .OK, let url = panel.url else {
            if target.trash { notice = "未选择 .Trashes。\(trashHelp)" }
            return
        }
        guard blocked == target, target.matches(url) else {
            notice = target.trash ? "请选择原盘根目录下的 .Trashes。\(trashHelp)"
                : "所选位置不符。请在侧栏点「\(target.root.lastPathComponent)」，不要选择子文件夹。"
            return
        }
        if let cleanup = target.cleanup {
            guard phase == "trashAccess", failedAt != "probe", !sessionExpired else {
                phase = "expired"
                notice = "授权已过期。请按原方式重新授权，保留原盘。"
                return
            }
            writesInProgress = true
            defer { writesInProgress = false }
            let scoped = url.startAccessingSecurityScopedResource()
            defer { if scoped { url.stopAccessingSecurityScopedResource() } }
            do {
                try TrashCleanup.removeEmpty(mount: target.mount, device: cleanup.device, volume: cleanup.volume)
            } catch {
                notice = "未能确认废纸篓为空，已暂停。\(trashHelp)"
                return
            }
        }
        // Never direct the worker to a path supplied by a picker. Scan the
        // physical media again and request a fresh confirmation before writes.
        selected = target.path
        retry()
    }

    private func later(_ action: String, _ delay: Double = 2.5) {
        let item = DispatchWorkItem { [weak self] in self?.request(action) }
        poll = item
        DispatchQueue.main.asyncAfter(deadline: .now() + delay, execute: item)
    }

    func request(_ action: String, confirmed: MakerConfirmation? = nil, recovering: MakerRecovery? = nil) {
        guard !busy else { return }
        poll?.cancel()
        if ["blank", "verify", "recover", "resume", "scan", "finished", "eject"].contains(action) && sessionExpired {
            notice = "本次授权已超时。请按原方式重新授权，再插入原盘继续。"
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
        if action == "recover" {
            guard phase == "recovery", let fields = recovery?.fields(confirmed: recovering) else {
                notice = "确认信息与当前盘不符。请重新检测，核对原盘后再继续。"
                failedAt = "scan"
                phase = "error"
                return
            }
            body.merge(fields) { _, new in new }
        }
        if action == "blank" {
            guard phase == "blank", !exhausted,
                  let fields = plan?.fields(confirmed: confirmed, digits: eraseDigits) else {
                notice = "本次确认与当前盘不符。请重新检测，核对设备后再继续。"
                failedAt = "scan"
                phase = "error"
                return
            }
            body.merge(fields) { _, new in new }
        }
        eraseDigits = ""
        pending = nil
        pendingRecovery = nil
        if action == "scan" {
            body["expected"] = expected["volume"]
        }
        if ["resume", "blank", "verify", "recover", "eject", "finished"].contains(action) {
            if !["blank", "recover"].contains(action) { body["stamp"] = drive["stamp"] }
            writesInProgress = true
            phase = ["verify", "recover"].contains(action) ? "checking" : (["eject", "finished"].contains(action) ? "ejecting" : "writing")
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
        blocked = nil
        reportedSerial = reply["serial"]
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
            resetDrive()
            if reply["limit"] == nil { access = [:] }
            access["reissueSerial"] = reply["reissueSerial"]
            sessionStarted = Date()
            pairing = [:]
            phase = "approved"
            NSApp.activate(ignoringOtherApps: true)
        case "auth", "expired":
            sessionStarted = nil
            notice = reply["message"] ?? "请按原方式重新授权。如有未完成的盘，使用原来的授权继续。"
            phase = "expired"
        case "rootAccess", "trashAccess":
            failedAt = lastAction
            let identity = expected.isEmpty && ["verify", "recover"].contains(lastAction) ? drive : expected
            guard let target = MakerDirectory(reply: reply, action: lastAction, expected: identity) else {
                phase = "error"
                notice = "无法核对挂载位置。请确认只连接一只目标盘。"
                return
            }
            blocked = target
            if target.trash {
                notice = selected == target.path ? "仍无法检查 .Trashes。\(trashHelp)"
                    : "请选择「\(target.root.lastPathComponent)」里的 .Trashes 文件夹。"
                phase = "trashAccess"
                return
            }
            notice = selected == target.path
                ? "仍无法读写根目录。请检查这只盘能否写入，以及「隐私与安全性 → 文件与文件夹」中 ONE 制作器的可移除宗卷权限。请勿自行格式化。"
                : reply["message"] ?? "请选择目标盘根目录后重新检测。"
            phase = "rootAccess"
        case "wait":
            selected = ""
            phase = expected.isEmpty ? "waiting" : "replug"
            later("scan", 2)
        case "probe", "blank", "resume", "eject", "finished", "recovery":
            selected = ""
            drive = reply
            if (reply["state"] == "blank" && plan == nil) ||
                (reply["state"] == "recovery" && (lastAction != "scan" || recovery == nil)) {
                failedAt = "scan"
                notice = "授权与目标盘无法匹配。请核对原盘和授权码，再重新检测。"
                phase = "error"
                return
            }
            phase = reply["state"]!
        case "verify":
            drive = reply
            request("verify")
        case "replug":
            expected = reply
            phase = "replug"
            later("scan", 5)
        case "done":
            count += (["verify", "recover"].contains(lastAction) ? 1 : 0)
            expected = reply
            phase = "done"
        default:
            if lastAction == "redeem" {
                notice = reply["message"] ?? "授权未成功，请核对授权码和网络。"
                phase = "expired"
                return
            }
            failedAt = lastAction
            notice = reply["message"] ?? "请检查连接后重试。"
            phase = reply["state"] == "startup" ? "startup" : (lastAction == "probe" ? "probeError" : "error")
        }
    }

    func next() {
        resetDrive()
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
    private var protectedWarning: String {
        f.protectedIndex ? "受保护的 macOS 系统索引无法查看，格式化时也会清空。\n" : ""
    }
    private var diskSummary: String {
        [f.drive["label"], f.drive["capacity"], f.drive["disk"]].compactMap { $0 }.joined(separator: "  ·  ")
    }
    var title: String {
        switch f.phase {
        case "initial": return "开始制作 ONE Key"
        case "pair": return "在授权页输入这六位数字"
        case "approved":
            if !f.setAsideNotice.isEmpty { return "这只盘已暂存" }
            if f.original != nil { return f.exhausted ? "返工盘已领号" : "已授权单盘返工" }
            return f.exhausted ? "这批额度已用完" : "制作已授权"
        case "expired": return "需要重新授权"
        case "waiting": return f.original != nil || f.exhausted ? "请插入原盘" : "等你插入一只空白盘"
        case "probing": return "正在只读检测"
        case "probeError": return "只读检测未通过"
        case "probe": return f.protectedIndex ? "有受保护的系统索引" : "只读检测通过"
        case "rootAccess": return "需要访问这只盘"
        case "trashAccess": return "需要检查盘内废纸篓"
        case "recovery": return "复检前打开过 ONE"
        case "blank":
            if f.exhausted { return "请核对已领号的原盘" }
            if !f.initialize { return "已格式化，可继续制作" }
            return f.original == nil ? "核对这只空白盘" : "核对待返工的原盘"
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
        case "initial": return "新盘输入制盘码或用管理员 Key 授权。\n已激活的测试盘，请在原制盘电脑输入管理员生成的返工码。"
        case "pair": return "用管理员 Key 登录 ONE，输入下方数字并授权。\n仅在本机浏览器操作，请勿转发。"
        case "approved":
            if !f.setAsideNotice.isEmpty { return f.setAsideNotice }
            if f.original != nil {
                return f.exhausted ? "只连接刚才领号的原盘，完成复检。无需再次格式化。"
                    : "请在原制盘电脑上只连接指定测试盘。先退出盘上的 ONE，确认盘内没有需要保留的文件。"
            }
            if f.exhausted { return "已领号的原盘仍可在本机继续复检。制作新盘需要新的制盘码。" }
            if f.supplier { return "只连接一只目标盘。每只新盘领号时使用一个名额，原盘重试和复检不重复计数。" }
            return "请先安全弹出并拔下管理员 Key，再插入唯一一只目标盘。4 小时内最多新制 100 只。"
        case "probing": return "仅核对目标盘和根目录访问权限，不会联网、写入或格式化。"
        case "probe":
            return protectedWarning + "本次未联网、未写入，未使用额度。正式制作新盘时需先确认格式化。"
        case "expired": return f.notice
        case "trashAccess":
            return f.notice + "\n" + (f.canCleanTrash
                ? "确认后只移除本盘空废纸篓目录和系统标记，不清除任何废弃文件。"
                : "只授权访问，不清空废纸篓。")
        case "recovery": return "请先退出这只盘上的 ONE。\n服务器确认尚未放行后，只清理本次激活临时文件。\n保留原号，不重复占用额度，不会格式化。"
        case "waiting":
            if let serial = f.original { return "只连接 \(serial) 对应的原盘。检测不会清空内容。" }
            return "新盘需为可识别硬件序列号的 MBR 单分区 FAT32 U 盘。也可插回在本机制作的原盘继续。"
        case "blank":
            if f.exhausted { return "额度已用完。请插回已领号的原盘复检，或更换授权。" }
            if !f.initialize { return "本机已记录这只盘完成了格式化。将核对卷标识并继续写入，不会再次清空。" }
            if f.original != nil {
                return protectedWarning + "请确认无其他业务文件。原盘将格式化为 FAT32，领取新编号。"
            }
            return protectedWarning + "将清空此盘并格式化为 FAT32，设置 The One 卷名和图标，写入双端启动器。首次激活赠 1 个月普通会员（99 元档）。"
        case "resume": return "使用本机回执继续。已有文件会逐一核对，遇到不一致就停止。"
        case "eject": return "弹出后请拔下原盘，等 5 秒再插回，制作器会自动复检。\n放行前请勿打开盘上的 ONE。"
        case "finished": return "不再重复发号。可以再次核对文件后安全弹出。"
        case "writing": return (f.initialize ? "正在核对授权、格式化并验证新的卷标识。" : "") + "将写入启动器和图标、在线领取编号并回读。完成后会自动弹出。"
        case "checking": return "正在校验原盘、启动器签名和专属凭证。通过后会自动放行并弹出。"
        case "ejecting": return "请稍候，看到弹出成功提示后再拔盘。"
        case "replug": return "请拔下这只 ONE，等 5 秒再插回。放行前请勿打开盘上的 ONE。\n制作器会自动复检，通过后再次弹出。"
        case "done":
            if f.original != nil { return "返工复检通过，已安全弹出。新买家首次激活赠 1 个月普通会员。原账号已领的会员保留，不重复赠送。" }
            return f.gift ? "复检通过，已安全弹出。用户首次微信激活时将获赠 1 个月普通会员（99 元档）。" : "复检通过，已安全弹出。用户首次打开时即可微信激活。"
        default: return f.notice
        }
    }
    private func primary(_ title: String, _ action: @escaping () -> Void) -> some View {
        Button(title, action: action).buttonStyle(CTA()).disabled(f.busy).opacity(f.busy ? 0.6 : 1)
    }
    @ViewBuilder private var details: some View {
        if ["initial", "expired"].contains(f.phase) {
            VStack(alignment: .leading, spacing: 10) {
                SecureField("粘贴制盘码或返工码", text: $f.voucher)
                    .textFieldStyle(.plain).font(.system(size: 16, design: .monospaced))
                    .padding(.horizontal, 16).frame(height: 46)
                    .background(Color.white.opacity(0.075), in: RoundedRectangle(cornerRadius: 12))
                    .disabled(f.busy).onSubmit { f.request("redeem") }
                Text("制盘码共享额度。返工码仅适用于指定原盘。")
                    .foregroundStyle(muted).font(.system(size: 12))
            }
        } else if f.phase == "approved" && f.supplier {
            Text(f.original ?? f.access["batchLabel"] ?? "").font(.headline).lineLimit(2).foregroundStyle(yellow)
        } else if f.phase == "pair" {
            Text(f.pairing["code"] ?? "").font(.system(size: 40, weight: .medium, design: .monospaced))
                .tracking(8).foregroundStyle(yellow)
        } else if ["probe", "blank", "resume", "eject", "finished"].contains(f.phase) {
            HStack(spacing: 14) {
                Image(systemName: "externaldrive.fill").font(.system(size: 25)).foregroundStyle(yellow)
                VStack(alignment: .leading, spacing: 7) {
                    Text(diskSummary).font(.system(size: 16, weight: .medium))
                    Text(f.drive["volume"] ?? "").font(.system(size: 12, design: .monospaced)).foregroundStyle(muted)
                }
            }
            if f.phase == "blank", f.initialize, !f.exhausted, let serial = f.original {
                let wrong = f.eraseDigits.count >= 4 && f.plan?.matches(f.eraseDigits) != true
                HStack(spacing: 12) {
                    Text("原设备号")
                    Text(serial).font(.system(size: 15, weight: .semibold, design: .monospaced)).foregroundStyle(yellow)
                    Spacer()
                    Text(wrong ? "末 4 位不符" : "输入末 4 位").foregroundStyle(wrong ? yellow : muted)
                    TextField("4 位数字", text: $f.eraseDigits)
                        .textFieldStyle(.plain).font(.system(size: 15, design: .monospaced))
                        .padding(.horizontal, 10).frame(width: 90, height: 36)
                        .background(Color.white.opacity(0.09), in: RoundedRectangle(cornerRadius: 9))
                        .accessibilityLabel("输入原设备号的最后四位数字以确认返工")
                }.padding(.top, 16)
            }
        } else if ["replug", "done", "recovery", "error", "trashAccess", "rootAccess", "startup"].contains(f.phase),
                  !f.serial.isEmpty {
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
            primary(f.busy ? "正在核对…" : "使用授权码") { f.request("redeem") }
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
            primary(f.exhausted ? "复检原盘" : (f.original == nil ? "检测目标盘" : "检测返工盘")) { f.scan() }
            Button("更换授权") { f.switchAccess() }
        case "waiting": Button("返回授权") { f.switchAccess() }.disabled(f.busy)
        case "blank":
            if f.exhausted {
                primary("更换授权") { f.switchAccess() }
            } else if f.initialize {
                let valid = f.plan?.matches(f.eraseDigits) == true
                primary(f.original == nil ? "格式化并制作" : "清空并返工") { f.pending = f.plan }
                    .disabled(!valid).opacity(valid ? 1 : 0.45)
            } else {
                primary("继续制作") { f.request("blank") }
            }
            Button("重新检测") { f.scan() }
            if !f.exhausted { Button("更换授权") { f.switchAccess() } }
        case "resume", "eject", "finished":
            primary(f.phase == "resume" ? "继续制作" : "核验并弹出") { f.request(f.phase) }
            Button("重新检测") { f.scan() }
        case "recovery":
            primary("清理并继续复检") { f.pendingRecovery = f.recovery }
            Button("重新检测") { f.scan() }
        case "done":
            if f.exhausted || f.original != nil { primary("更换授权") { f.switchAccess() } }
            else { primary("制作下一只") { f.next() } }
            Button("完成") { NSApp.terminate(nil) }
        case "rootAccess", "trashAccess":
            primary(f.phase == "trashAccess" ? "选择 .Trashes" : "选择目标盘") { f.chooseDirectory() }
            Button("重新检测") { f.retry() }.disabled(f.busy)
            Button("返回授权") { f.switchAccess() }.disabled(f.busy)
        case "error":
            primary("重新检查") { f.retry() }
            Button("重新授权") { f.switchAccess() }
        default: EmptyView()
        }
        if f.canSetAside {
            Button("暂存这只，继续下一只") { f.setAside() }.disabled(f.busy)
        }
    }
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 10) {
                Circle().fill(yellow).frame(width: 27, height: 27).overlay(
                    Capsule().fill(slate).frame(width: 3, height: 18).rotationEffect(.degrees(5)))
                Text("ONE   制作器").font(.system(size: 15, weight: .semibold))
                Spacer()
                if f.original != nil && !["initial","expired"].contains(f.phase) {
                    Text("单盘返工").foregroundStyle(yellow).font(.system(size: 13, weight: .medium))
                } else if f.supplier && !["initial","expired"].contains(f.phase) {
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
            HStack(spacing: 14) {
                actions
                Spacer()
                if f.count != 0 && !f.canSetAside { Text("本次已放行 \(f.count) 只").foregroundStyle(muted) }
            }
            .buttonStyle(.plain)
            .frame(height: 44)
        }
        .padding(.horizontal, 36).padding(.top, 40).padding(.bottom, 28)
        .frame(width: 560, height: 454)
        .alert(f.original == nil ? "格式化并制作这只 U 盘？" : "清空这只已激活的测试盘？",
               isPresented: Binding(get: { f.pending != nil }, set: { if !$0 { f.pending = nil } }),
               presenting: f.pending) { decision in
            Button("取消", role: .cancel) {}
            Button(decision.original == nil ? "确认清空并制作" : "确认清空并返工", role: .destructive) {
                f.request("blank", confirmed: decision)
            }
        } message: { decision in
            let identity = decision.original.map { "原设备号 " + $0 + "\n" } ?? ""
            Text(verbatim: "\(identity)\(diskSummary)\n\(protectedWarning)盘上所有内容将被清空，无法撤销。请确认已选对目标盘，没有其他业务文件或需要保留的资料。")
        }
        .alert("已退出这只盘上的 ONE？",
               isPresented: Binding(get: { f.pendingRecovery != nil }, set: { if !$0 { f.pendingRecovery = nil } }),
               presenting: f.pendingRecovery) { decision in
            Button("取消", role: .cancel) {}
            Button("清理并继续复检", role: .destructive) { f.request("recover", recovering: decision) }
        } message: { decision in
            Text(verbatim: "\(decision.serial)\n服务器确认未放行后，只清理本次激活临时文件并重新校验。不会格式化、换号或重复占用额度。")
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

#if !FACTORY_TESTS
@main
#endif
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
