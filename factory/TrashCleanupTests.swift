// Offline only. No real volume, Finder Trash or user directory is opened.
import Darwin
import Foundation

@main
struct TrashCleanupTests {
    private static func refused(_ attempt: () throws -> Void) {
        do {
            try attempt()
            fatalError("unexpected cleanup")
        } catch TrashCleanup.Failure.refused {
            return
        } catch {
            fatalError("unexpected error")
        }
    }

    // Synthetic default Finder metadata with a made-up provenance identifier.
    private static func marker() -> [UInt8] {
        let prefix = Data(base64Encoded:
            "AAUWBwACAABNYWMgT1MgWCAgICAgICAgAAIAAAAJAAAAMgAADrAAAAACAAAO4gAAAR4AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQVRUUgAAAAAAAA7iAAAAmAAAAAsAAAAAAAAAAAAAAAAAAAABAAAAmAAAAAsAABVjb20uYXBwbGUucHJvdmVuYW5jZQABAgA=")!
        var bytes = [UInt8](repeating: 0, count: 4096)
        bytes[0..<155] = ArraySlice(prefix)
        bytes[155..<163] = [1, 2, 3, 4, 5, 6, 7, 8]
        let header: ArraySlice<UInt8> = [0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 30]
        bytes[3810..<3826] = header
        bytes[3826..<3872] = ArraySlice("This resource fork intentionally left blank   ".utf8)
        bytes[4066..<4082] = header
        bytes[4090..<4096] = [0, 28, 0, 30, 255, 255]
        return bytes
    }

    static func main() throws {
        let valid = marker()
        precondition(TrashCleanup.isDirectoryMarker(valid))
        precondition(!TrashCleanup.isDirectoryMarker(Array(valid.dropLast())))
        for offset in [0, 7, 49, 50, 84, 147, 154, 163, 2000, 3810, 3900, 4095] {
            var changed = valid
            changed[offset] ^= 1
            precondition(!TrashCleanup.isDirectoryMarker(changed))
        }
        let volume = UUID().uuidString
        for mount in ["", "/", "/Volumes/", "/Volumes/.", "/Volumes/..", "/Volumes/a/b", "/Volumes/test\0"] {
            refused { try TrashCleanup.removeEmpty(mount: mount, device: "123", volume: volume) }
        }
        for device in ["", "0", "-1", " 123", "01", "9999999999999999999999999"] {
            refused { try TrashCleanup.removeEmpty(mount: "/Volumes/Invalid", device: device, volume: volume) }
        }
        for badVolume in ["", "123", "00000000-0000-0000-0000-000000000000"] {
            refused { try TrashCleanup.removeEmpty(mount: "/Volumes/Invalid", device: "123", volume: badVolume) }
        }

        let path = "/private/tmp/one-fake-bin-" + UUID().uuidString
        precondition(mkdir(path, 0o700) == 0)
        defer { precondition(rmdir(path) == 0) }
        let root = open(path, O_DIRECTORY | O_RDONLY | O_NOFOLLOW)
        var info = stat()
        precondition(root >= 0 && fstat(root, &info) == 0)
        defer { close(root) }
        func clean(_ check: () throws -> Void = {}) throws {
            try TrashCleanup.cleanSelected(root: root, device: info.st_dev, revalidate: check)
        }
        func write(_ name: String, _ bytes: [UInt8] = [42]) throws {
            try Data(bytes).write(to: URL(fileURLWithPath: name), options: .withoutOverwriting)
        }
        let bin = path + "/.Trashes"
        let user = bin + "/" + String(getuid())
        let marker = bin + "/._" + String(getuid())
        let peer = path + "/other"
        precondition(mkdir(peer, 0o700) == 0 && symlink(peer, bin) == 0)
        refused { try clean() }
        precondition(unlink(bin) == 0)
        precondition(mkdir(bin, 0o700) == 0)
        refused { try TrashCleanup.cleanSelected(root: root, device: info.st_dev + 1, revalidate: {}) }
        try clean()
        precondition(mkdir(bin, 0o700) == 0)
        precondition(symlink(peer, user) == 0)
        refused { try clean() }
        precondition(unlink(user) == 0)
        let foreign = bin + "/" + String(getuid() + 1)
        precondition(mkdir(foreign, 0o700) == 0)
        refused { try clean() }
        precondition(rmdir(foreign) == 0)
        try write(marker, valid)
        refused { try clean() }
        precondition(unlink(marker) == 0)
        precondition(mkdir(user, 0o700) == 0)
        precondition(mkdir(user + "/nested", 0o700) == 0)
        refused { try clean() }
        precondition(rmdir(user + "/nested") == 0)
        for file in [bin + "/unknown", bin + "/._other", user + "/.hidden", path + "/._.Trashes", marker] {
            try write(file)
            refused { try clean() }
            let kept = try Data(contentsOf: URL(fileURLWithPath: file))
            precondition(kept == Data([42]) && unlink(file) == 0)
        }
        var withResource = valid
        withResource[4000] = 42
        try write(marker, withResource)
        refused { try clean() }
        precondition(unlink(marker) == 0)
        precondition(symlink(peer, marker) == 0)
        refused { try clean() }
        precondition(unlink(marker) == 0)
        refused { try clean { try write(user + "/late") } }
        precondition(unlink(user + "/late") == 0)
        refused { try clean {
            precondition(rename(user, path + "/original") == 0 && mkdir(user, 0o700) == 0)
        } }
        precondition(rmdir(user) == 0 && rename(path + "/original", user) == 0)
        refused { try clean { throw TrashCleanup.Failure.refused } }
        precondition(access(user, F_OK) == 0)
        try clean()
        precondition(access(bin, F_OK) < 0 && errno == ENOENT && rmdir(peer) == 0)
        print("Maker empty-directory and AppleDouble checks passed")
    }
}
