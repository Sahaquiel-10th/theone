// A grant for the exact .Trashes directory must already be held by this process.
import CryptoKit
import Darwin
import DiskArbitration
import Foundation

enum TrashCleanup {
    enum Failure: Error { case refused }

    private static let directory = O_RDONLY | O_NOFOLLOW | O_CLOEXEC | O_DIRECTORY
    private static let trash = ".Trashes"

    static func removeEmpty(mount: String, device: String, volume: String) throws {
        let label = String(mount.dropFirst("/Volumes/".count))
        guard mount.hasPrefix("/Volumes/"), !["", ".", ".."].contains(label), !label.contains("/"),
              !label.utf8.contains(where: { $0 < 32 || $0 == 127 }),
              let expected = dev_t(device), expected > 0, String(expected) == device,
              UUID(uuidString: volume)?.uuidString == volume,
              volume != "00000000-0000-0000-0000-000000000000"
        else { throw Failure.refused }
        let root = open(mount, directory)
        guard root >= 0 else { throw Failure.refused }
        defer { close(root) }
        let original = try checked(root, expected)
        let url = URL(fileURLWithPath: mount, isDirectory: true)
        guard let session = DASessionCreate(nil),
              let disk = DADiskCreateFromVolumePath(nil, session, url as CFURL),
              let info = DADiskCopyDescription(disk) as? [String: Any],
              (info[kDADiskDescriptionVolumePathKey as String] as? URL)?.path == mount,
              info[kDADiskDescriptionDeviceProtocolKey as String] as? String == "USB",
              info[kDADiskDescriptionDeviceInternalKey as String] as? Bool != true,
              info[kDADiskDescriptionMediaRemovableKey as String] as? Bool == true,
              info[kDADiskDescriptionMediaWritableKey as String] as? Bool == true,
              info[kDADiskDescriptionVolumeKindKey as String] as? String == "msdos",
              let bsd = DADiskGetBSDName(disk), let name = String(validatingUTF8: bsd),
              name.wholeMatch(of: #/disk[0-9]+s1/#) != nil
        else { throw Failure.refused }
        var media = stat()
        guard lstat("/dev/" + name, &media) == 0, media.st_mode & S_IFMT == S_IFBLK,
              media.st_rdev == expected else { throw Failure.refused }
        func revalidate() throws {
            try same(AT_FDCWD, mount, original)
            // Use a fresh URL on each pass. A reinserted drive may reuse the same BSD device.
            let current = URL(fileURLWithPath: mount, isDirectory: true)
            guard let values = try? current.resourceValues(forKeys: [.volumeUUIDStringKey]),
                  values.volumeUUIDString?.uppercased() == volume else { throw Failure.refused }
        }
        try revalidate()
        try cleanSelected(root: root, device: expected, revalidate: revalidate)
    }

    private static func checked(_ fd: Int32, _ device: dev_t) throws -> stat {
        var result = stat()
        guard fstat(fd, &result) == 0, result.st_dev == device,
              result.st_mode & S_IFMT == S_IFDIR else { throw Failure.refused }
        return result
    }

    private static func same(_ parent: Int32, _ name: String, _ original: stat) throws {
        var current = stat()
        guard fstatat(parent, name, &current, AT_SYMLINK_NOFOLLOW) == 0,
              current.st_dev == original.st_dev, current.st_ino == original.st_ino,
              current.st_mode == original.st_mode, current.st_gen == original.st_gen
        else { throw Failure.refused }
    }

    // A fresh open file description on each pass avoids sharing a directory offset.
    private static func names(_ fd: Int32) throws -> Set<String> {
        let copy = openat(fd, ".", directory)
        guard copy >= 0 else { throw Failure.refused }
        guard let stream = fdopendir(copy) else {
            close(copy)
            throw Failure.refused
        }
        defer { closedir(stream) }
        var result = Set<String>()
        while true {
            errno = 0
            guard let entry = readdir(stream) else {
                guard errno == 0 else { throw Failure.refused }
                return result
            }
            let name = withUnsafeBytes(of: entry.pointee.d_name) {
                String(bytes: $0.prefix(Int(entry.pointee.d_namlen)), encoding: .utf8)
            }
            guard let name, !name.isEmpty else { throw Failure.refused }
            if name == "." || name == ".." { continue }
            // Stop after the first unexpected name without enumerating unrelated contents.
            let uid = String(getuid())
            guard name == uid || name == "._" + uid else { throw Failure.refused }
            guard result.count < 2, result.insert(name).inserted else { throw Failure.refused }
        }
    }

    // Exact 4 KiB FAT AppleDouble v2 template, including an empty resource fork.
    // Only the final 8 bytes of the 11-byte com.apple.provenance value may vary.
    static func isDirectoryMarker(_ bytes: [UInt8]) -> Bool {
        guard bytes.count == 4096 else { return false }
        var normalized = bytes
        normalized[155..<163] = ArraySlice(repeating: 0, count: 8)
        return SHA256.hash(data: normalized).map { String(format: "%02x", $0) }.joined()
            == "3979ba0116b46e9cee3f057878563a819a769802cd2e01dc84495293e7b45948"
    }

    // macOS may remove a matching sidecar as part of rmdir on FAT. Never unlink it ourselves.
    private static func checkMarker(_ fd: Int32, _ directory: String, _ device: dev_t) throws {
        let name = "._" + directory
        let file = openat(fd, name, O_RDONLY | O_CLOEXEC | O_NOFOLLOW | O_NONBLOCK)
        if file < 0 {
            guard errno == ENOENT else { throw Failure.refused }
            return
        }
        defer { close(file) }
        var info = stat()
        guard fstat(file, &info) == 0, info.st_mode & S_IFMT == S_IFREG, info.st_nlink == 1,
              info.st_dev == device, info.st_size == 4096 else { throw Failure.refused }
        var bytes = [UInt8](repeating: 0, count: 4096)
        guard read(file, &bytes, 4096) == 4096, isDirectoryMarker(bytes) else { throw Failure.refused }
        try same(fd, name, info)
    }

    // Descriptor-only phase, also exercised against private test fixtures.
    static func cleanSelected(root: Int32, device: dev_t, revalidate: () throws -> Void) throws {
        _ = try checked(root, device)
        let bin = openat(root, trash, directory)
        guard bin >= 0 else { throw Failure.refused }
        defer { close(bin) }
        let original = try checked(bin, device)
        let uid = String(getuid())
        let entries = try names(bin)
        guard entries.isEmpty || entries == [uid] || entries == [uid, "._" + uid]
        else { throw Failure.refused }
        try checkMarker(root, trash, device)
        if !entries.isEmpty {
            let user = openat(bin, uid, directory)
            guard user >= 0 else { throw Failure.refused }
            defer { close(user) }
            let saved = try checked(user, device)
            guard try names(user).isEmpty else { throw Failure.refused }
            try revalidate()
            guard try names(bin) == entries, try names(user).isEmpty else { throw Failure.refused }
            try checkMarker(bin, uid, device)
            try same(root, trash, original)
            try same(bin, uid, saved)
            guard unlinkat(bin, uid, AT_REMOVEDIR) == 0 else { throw Failure.refused }
        }
        try revalidate()
        guard try names(bin).isEmpty else { throw Failure.refused }
        try checkMarker(root, trash, device)
        try same(root, trash, original)
        guard unlinkat(root, trash, AT_REMOVEDIR) == 0 else { throw Failure.refused }
    }
}
