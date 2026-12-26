import Foundation
import Darwin
import CryptoKit

struct LocalFileArguments: Decodable {
    var path: String?
    var content: String?
    var oldText: String?
    var newText: String?
    var query: String?
    var maxDepth: Int?
    var maxResults: Int?
    var caseSensitive: Bool?
    var startLine: Int?
    var endLine: Int?
    func validate(tool: String) throws {
        if path == nil || path!.isEmpty { throw LocalFileFailure.message("工具没有提供有效相对路径，未操作") }
        switch tool {
        case "write_file": if content == nil { throw LocalFileFailure.message("没有提供文件内容，未创建") }
        case "replace_in_file": if oldText == nil || newText == nil { throw LocalFileFailure.message("没有提供完整替换原文与新文，未修改") }
        case "search_text": if query == nil || query!.isEmpty { throw LocalFileFailure.message("搜索内容不能为空") }
        case "list_files", "read_file": break
        default: throw LocalFileFailure.message("ONE 原生文件工具不支持此操作")
        }
    }
}

enum LocalFileFailure: LocalizedError {
    case message(String)
    var errorDescription: String? { if case .message(let text) = self { return text }; return nil }
}

/// Picker cancellation is scoped to the exact request, never a global modal
/// abort that could close a different task's or the settings permission UI.
struct WorkFolderPickerOwnership {
    private(set) var activeRequest: String?
    mutating func begin(_ request: String) -> Bool {
        guard activeRequest == nil else { return false }
        activeRequest = request
        return true
    }
    func owns(_ request: String) -> Bool { activeRequest == request }
    mutating func finish(_ request: String) {
        if owns(request) { activeRequest = nil }
    }
}

func scheduleWorkFolderCancellation(_ cancel: @escaping @Sendable () -> Void) {
    // A normal main-actor Task may wait behind AppKit's nested modal loop.
    // Deliver to that mode as well so Stop can close the active chooser now.
    RunLoop.main.perform(inModes: [.default, RunLoop.Mode("NSModalPanelRunLoopMode")], block: cancel)
}

/// A remembered folder belongs to one Key on this computer. A missing or
/// redirected folder is not a new request to choose a different authorization.
/// Only first setup or an explicit settings change may open the picker.
enum MacWorkFolderConfiguration {
    static func key(_ deviceId: String) -> String { "one.execution.project.\(deviceId)" }

    // The server derives projectKey from the exact member, installation,
    // Key and project. A malformed key must never select the default folder.
    static func storageKey(_ deviceId: String, _ projectKey: String?) throws -> String {
        guard let projectKey else { return key(deviceId) }
        guard projectKey.utf8.count == 64, projectKey.utf8.allSatisfy({ (48...57).contains($0) || (97...102).contains($0) })
        else { throw LocalFileFailure.message("项目授权无效，请重新打开项目。") }
        return "one.execution.folder.\(deviceId).\(projectKey)"
    }

    static func configured(defaults: UserDefaults, deviceId: String, projectKey: String? = nil) throws -> String? {
        guard let saved = defaults.string(forKey: try storageKey(deviceId, projectKey)) else { return nil }
        let canonical = URL(fileURLWithPath: saved).resolvingSymlinksInPath().path
        guard canonical == URL(fileURLWithPath: saved).standardizedFileURL.path else {
            throw LocalFileFailure.message("已选的 ONE 工作文件夹位置发生变化。请在设置 → 本机执行中重新选择；本轮尚未操作文件。")
        }
        return try available(canonical)
    }

    static func resolve(defaults: UserDefaults, deviceId: String, projectKey: String? = nil, change: Bool = false, choose: () throws -> String?) throws -> String? {
        let storageKey = try storageKey(deviceId, projectKey)
        if !change, let saved = try configured(defaults: defaults, deviceId: deviceId, projectKey: projectKey) { return saved }
        guard let selected = try choose() else { return nil }
        let canonical = try available(URL(fileURLWithPath: selected).resolvingSymlinksInPath().path)
        let previous = defaults.string(forKey: storageKey)
        defaults.set(canonical, forKey: storageKey)
        guard defaults.synchronize() else {
            if let previous { defaults.set(previous, forKey: storageKey) } else { defaults.removeObject(forKey: storageKey) }
            throw LocalFileFailure.message("没能记住 ONE 工作文件夹，本轮尚未操作文件。请在设置 → 本机执行中重新选择。")
        }
        return canonical
    }

    private static func available(_ path: String) throws -> String {
        var isDirectory: ObjCBool = false
        guard FileManager.default.fileExists(atPath: path, isDirectory: &isDirectory), isDirectory.boolValue else {
            throw LocalFileFailure.message("已选的 ONE 工作文件夹暂时不可用。请恢复该文件夹，或在设置 → 本机执行中更换；本轮尚未操作文件。")
        }
        // Keep the same exact-root and protected-location checks as file tools.
        // Opening the directory also distinguishes a remembered path from an
        // actual currently usable authorization; no files are read here.
        _ = try MacLocalFiles(root: path)
        return path
    }
}

/// Restored only from the authenticated server's exact persisted task. This is
/// continuity metadata, not permission to open a folder different from the
/// folder this Key currently has authorized on this installation.
struct ExecutionTaskBinding: Codable, Equatable {
    let workspaceId: String
    let userId: String
    let deviceId: String
    let installationId: String
    let taskId: String
    let targetName: String
    let providerThreadId: String?
    var projectKey: String? = nil

    func authorizedRoot(defaults: UserDefaults, workspaceId: String, userId: String,
                        deviceId: String, installationId: String, taskId: String,
                        requireThread: Bool = false) throws -> String {
        guard self.workspaceId == workspaceId, self.userId == userId,
              self.deviceId == deviceId, self.installationId == installationId,
              self.taskId == taskId else {
            throw LocalFileFailure.message("原任务不属于当前 Key、工作区或这台电脑，本轮未操作文件。")
        }
        guard targetName.hasPrefix("/"), targetName.utf8.count <= 16_384,
              !targetName.unicodeScalars.contains(where: { CharacterSet.controlCharacters.contains($0) }),
              let root = try MacWorkFolderConfiguration.configured(defaults: defaults, deviceId: deviceId, projectKey: projectKey),
              targetName == root else {
            throw LocalFileFailure.message("原任务的工作文件夹与当前授权不一致或暂时不可用。请在设置中明确恢复原文件夹后再继续或预览；不会改用当前文件夹。")
        }
        if requireThread {
            guard let thread = providerThreadId, !thread.isEmpty, thread.utf8.count <= 4096,
                  !thread.unicodeScalars.contains(where: { CharacterSet.whitespacesAndNewlines.contains($0) || CharacterSet.controlCharacters.contains($0) }) else {
                throw LocalFileFailure.message("原任务的执行会话尚未确认，本轮不会建立新会话重跑。请核对原任务后明确重新开始。")
            }
        }
        return root
    }
}

/// No shell: every path component is opened relative to the authorized root.
/// Symlinks are rejected, not followed. Existing files require exact replacement.
final class MacLocalFiles {
    let root: String
    private let rootFD: Int32
    init(root: String) throws {
        self.root = URL(fileURLWithPath: root).resolvingSymlinksInPath().path
        let sensitiveRoots = Set([".ssh", ".aws", ".codex", ".one", ".gnupg", ".kube", "keychains"])
        if self.root == "/" || self.root == FileManager.default.homeDirectoryForCurrentUser.path || self.root.split(separator: "/").contains(where: { sensitiveRoots.contains($0.lowercased()) }) { throw LocalFileFailure.message("不能把系统根目录、整个用户目录或凭证目录授权给文件工具，请选择具体工作文件夹") }
        rootFD = open(self.root, O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC)
        if rootFD < 0 { throw LocalFileFailure.message("工作目录无法打开，请重新选择") }
    }
    deinit { close(rootFD) }
    /// Stage a complete UTF-8 document before publishing it with linkat's
    /// exclusive-create semantics. A failure never leaves an empty final name.
    func createDocument(_ path: String, content: String, renameOnConflict: Bool = true) throws -> String {
        guard !Set(["doc", "docx", "xls", "xlsx", "pdf", "ppt", "pptx", "png", "jpg", "zip", "app", "exe"]).contains(URL(fileURLWithPath: path).pathExtension.lowercased()) else {
            throw LocalFileFailure.message("此助手只创建 UTF-8 文本文档，不伪装二进制格式")
        }
        let data = Data(content.utf8)
        guard !content.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty, data.count <= 2_000_000 else {
            throw LocalFileFailure.message("文档内容为空或超过 2 MB，未创建")
        }
        let (dir, name) = try parent(path); defer { close(dir) }
        let stage = ".one-stage-\(UUID().uuidString)"
        let fd = openat(dir, stage, O_RDWR | O_CREAT | O_EXCL | O_NOFOLLOW | O_CLOEXEC, 0o600)
        guard fd >= 0 else { throw LocalFileFailure.message("无法准备文档，未创建成品") }
        defer { close(fd); unlinkat(dir, stage, 0) }
        try writeAll(fd, data)
        guard fsync(fd) == 0, lseek(fd, 0, SEEK_SET) == 0 else { throw LocalFileFailure.message("文档暂存失败，未发布成品") }
        let bytes = try FileHandle(fileDescriptor: fd, closeOnDealloc: false).readToEnd() ?? Data()
        guard bytes == data else { throw LocalFileFailure.message("文档回读不一致，未发布成品") }
        let url = URL(fileURLWithPath: name), ext = url.pathExtension
        let stem = ext.isEmpty ? name : String(name.dropLast(ext.count + 1))
        for index in 1...1000 {
            let candidate = index == 1 ? name : "\(stem)-\(index)\(ext.isEmpty ? "" : "." + ext)"
            if linkat(dir, stage, dir, candidate, 0) == 0 {
                let parentPath = (path as NSString).deletingLastPathComponent
                let relative = parentPath.isEmpty ? candidate : "\(parentPath)/\(candidate)"
                let hash = SHA256.hash(data: bytes).map { String(format: "%02x", $0) }.joined()
                let receipt: [String: Any] = ["verified": true, "path": "\(root)/\(relative)", "bytes": bytes.count, "sha256": hash, "renamed": index != 1, "content": content]
                return String(decoding: try JSONSerialization.data(withJSONObject: receipt, options: [.sortedKeys]), as: UTF8.self)
            }
            guard errno == EEXIST, renameOnConflict else { throw LocalFileFailure.message("文档未提交；已有文件或链接保持不变") }
        }
        throw LocalFileFailure.message("同名文档过多，请选择另一个名字；已有文件未修改")
    }
    private func components(_ path: String) throws -> [String] {
        if path.hasPrefix("/") || path.contains("\0") || path.contains("\\") { throw LocalFileFailure.message("只能使用授权目录内的相对路径") }
        let parts = path.split(separator: "/").map(String.init)
        let sensitive = Set([".ssh", ".aws", ".codex", ".one", ".gnupg", ".kube", ".git", "keychains", "auth.json", "credential.json", "credentials.json", "id_rsa", "id_ed25519"])
        if parts.contains(where: { $0 == ".." || sensitive.contains($0.lowercased()) || $0.lowercased().hasPrefix(".env") || $0.lowercased().hasSuffix(".pem") || $0.lowercased().hasSuffix(".key") }) { throw LocalFileFailure.message("此路径越界或属于受保护内容，未操作") }
        return parts.filter { $0 != "." }
    }
    private func parent(_ path: String) throws -> (Int32, String) {
        let parts = try components(path)
        guard let name = parts.last else { throw LocalFileFailure.message("请指定文件名") }
        var fd = dup(rootFD)
        for part in parts.dropLast() {
            let next = openat(fd, part, O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC)
            close(fd)
            if next < 0 { throw LocalFileFailure.message("目录不存在或包含链接，未操作") }
            fd = next
        }
        return (fd, name)
    }
    func read(_ path: String) throws -> String {
        let (dir, name) = try parent(path); defer { close(dir) }
        let fd = openat(dir, name, O_RDONLY | O_NOFOLLOW | O_CLOEXEC | O_NONBLOCK)
        if fd < 0 { throw LocalFileFailure.message("文件不存在、不可读或为链接") }
        defer { close(fd) }
        var info = stat()
        if fstat(fd, &info) != 0 || info.st_mode & S_IFMT != S_IFREG || info.st_nlink != 1 || info.st_size > 2_000_000 { throw LocalFileFailure.message("只支持 2 MB 以内的无链接普通 UTF-8 文件") }
        var data = Data(), buffer = [UInt8](repeating: 0, count: 8192)
        while true {
            let count = Darwin.read(fd, &buffer, buffer.count)
            if count < 0 { throw LocalFileFailure.message("文件读取失败") }
            if count == 0 { break }
            data.append(contentsOf: buffer.prefix(count))
            if data.count > 2_000_000 { throw LocalFileFailure.message("文件过大") }
        }
        guard let text = String(data: data, encoding: .utf8) else { throw LocalFileFailure.message("文件不是 UTF-8 文本") }
        return text
    }
    func create(_ path: String, content: String) throws -> String {
        let binaryExtensions = Set(["doc", "docx", "xls", "xlsx", "pdf", "ppt", "pptx", "png", "jpg", "jpeg", "gif", "zip", "app", "exe"])
        if binaryExtensions.contains(URL(fileURLWithPath: path).pathExtension.lowercased()) { throw LocalFileFailure.message("原生文件工具只能创建文本，不能用文本伪装此格式；未创建") }
        let data = Data(content.utf8)
        if data.count > 2_000_000 { throw LocalFileFailure.message("内容超过 2 MB") }
        let (dir, name) = try parent(path); defer { close(dir) }
        let fd = openat(dir, name, O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW | O_CLOEXEC, 0o600)
        if fd < 0 { throw LocalFileFailure.message("文件已存在或不可创建；未覆盖") }
        defer { close(fd) }
        try writeAll(fd, data)
        if fsync(fd) != 0 { throw LocalFileFailure.message("文件写入后同步失败，结果需检查，不会重跑") }
        let returned = try read(path)
        if returned != content { throw LocalFileFailure.message("文件回读与要求不一致，结果需检查") }
        return "已创建并回读验证：\(root)/\(path)\n内容（\(data.count) 字节）：\n\(returned)"
    }
    func replace(_ path: String, old: String, new: String) throws -> String {
        if old.isEmpty { throw LocalFileFailure.message("替换原文不能为空") }
        let original = try read(path)
        let occurrences = original.components(separatedBy: old)
        if occurrences.count != 2 { throw LocalFileFailure.message("原文必须恰好匹配一处，未修改") }
        let changed = occurrences.joined(separator: new), data = Data(changed.utf8)
        if data.count > 2_000_000 { throw LocalFileFailure.message("内容超过 2 MB") }
        let (dir, name) = try parent(path); defer { close(dir) }
        let fd = openat(dir, name, O_RDWR | O_NOFOLLOW | O_CLOEXEC | O_NONBLOCK)
        if fd < 0 { throw LocalFileFailure.message("文件无法安全打开，未修改") }
        defer { close(fd) }
        var info = stat()
        if fstat(fd, &info) != 0 || info.st_mode & S_IFMT != S_IFREG || info.st_nlink != 1 { throw LocalFileFailure.message("不修改链接或特殊文件") }
        // Check the opened inode, not a second pathname that can be substituted.
        let handle = FileHandle(fileDescriptor: fd, closeOnDealloc: false)
        guard let bytes = try handle.readToEnd(), String(data: bytes, encoding: .utf8) == original else { throw LocalFileFailure.message("文件已变化，未修改") }
        if lseek(fd, 0, SEEK_SET) < 0 { throw LocalFileFailure.message("无法定位文件") }
        try writeAll(fd, data)
        if ftruncate(fd, off_t(data.count)) != 0 || fsync(fd) != 0 { throw LocalFileFailure.message("修改同步失败，请检查文件") }
        if try read(path) != changed { throw LocalFileFailure.message("修改回读不一致，请检查文件") }
        return "已替换一处并回读验证：\(root)/\(path)\n\(changed)"
    }
    private func writeAll(_ fd: Int32, _ data: Data) throws {
        try data.withUnsafeBytes { bytes in
            var offset = 0
            while offset < bytes.count {
                let written = Darwin.write(fd, bytes.baseAddress!.advanced(by: offset), bytes.count - offset)
                if written <= 0 { throw LocalFileFailure.message("写入中断，文件可能部分写入，请检查，不会自动重跑") }
                offset += written
            }
        }
    }
    func list(_ path: String, depth: Int) throws -> [String] {
        let parts = try components(path), base = parts.joined(separator: "/")
        // Open each directory with NOFOLLOW before enumerating by descriptor.
        func walk(_ fd: Int32, _ prefix: String, _ level: Int, _ output: inout [String]) {
            guard output.count < 300, let directory = fdopendir(dup(fd)) else { return }
            defer { closedir(directory) }
            rewinddir(directory)
            while let entry = readdir(directory), output.count < 300 {
                let name = withUnsafePointer(to: entry.pointee.d_name) { pointer in pointer.withMemoryRebound(to: CChar.self, capacity: MemoryLayout.size(ofValue: entry.pointee.d_name)) { String(cString: $0) } }
                if name == "." || name == ".." || (try? components(name)) == nil { continue }
                let child = prefix.isEmpty ? name : "\(prefix)/\(name)"
                var info = stat()
                if fstatat(fd, name, &info, AT_SYMLINK_NOFOLLOW) != 0 || info.st_mode & S_IFMT == S_IFLNK { continue }
                let isDir = info.st_mode & S_IFMT == S_IFDIR
                output.append(child + (isDir ? "/" : ""))
                if isDir && level < depth {
                    let next = openat(fd, name, O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC)
                    if next >= 0 { walk(next, child, level + 1, &output); close(next) }
                }
            }
        }
        var fd = dup(rootFD)
        for part in parts {
            let next = openat(fd, part, O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC); close(fd)
            if next < 0 { throw LocalFileFailure.message("目录不存在或包含链接") }; fd = next
        }
        defer { close(fd) }
        var output = [String](); walk(fd, base, 1, &output)
        return output.sorted()
    }
}
