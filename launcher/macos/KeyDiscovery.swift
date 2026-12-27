import Foundation
import DiskArbitration

// Permission denial must not look like an unplugged Key: polling a denied
// credential can repeatedly re-open macOS privacy prompts.
func isCredentialPermissionDenied(_ error: Error) -> Bool {
    var current = error as NSError
    for _ in 0..<8 {
        if current.domain == NSCocoaErrorDomain && current.code == NSFileReadNoPermissionError { return true }
        if current.domain == NSPOSIXErrorDomain && (current.code == 13 || current.code == 1) { return true }
        guard let underlying = current.userInfo[NSUnderlyingErrorKey] as? NSError else { return false }
        current = underlying
    }
    return false
}

func residentLockFilename(digest: String) -> String { "presence-\(digest)-v2.lock" }

// A resident knows the original launch location even after an unmount clears
// its current location. Try both before asking macOS for the volume inventory.
func keyCredentialCandidates(current: URL?, original: URL?, portable: URL) -> [URL] {
    var seen = Set<String>()
    return [current, original, portable].compactMap { $0 }.filter {
        seen.insert($0.standardizedFileURL.path).inserted
    }
}

func mayScanOtherKeyVolumes(expectedDeviceId: String?, preferred: URL?) -> Bool {
    // An explicitly opened Key stays bound to that mount. Never probe a second
    // volume merely because permission/mount recovery on the first failed.
    preferred == nil && expectedDeviceId == nil
}

/// A mount path is not Key identity. Only metadata for the pinned volume UUID
/// may lead to a credential read; a matching device ID alone is insufficient.
struct KeyCredentialIdentity: Codable, Equatable {
    let deviceId: String
    let publicKey: String
    let serverBaseUrl: String
}
struct KeyMountIdentity: Codable {
    let volumeUUID: String
    let credential: KeyCredentialIdentity
}
struct KeyMountedVolume {
    let url: URL
    let uuid: String?
}
func matchingPinnedKeyCredential(_ pin: KeyMountIdentity, volumes: [KeyMountedVolume],
                                readIdentity: (URL) throws -> KeyCredentialIdentity) -> URL? {
    let candidates = volumes.filter { $0.uuid?.caseInsensitiveCompare(pin.volumeUUID) == .orderedSame }
    // Duplicate UUIDs may be cloned media. Never pick one arbitrarily.
    guard !pin.volumeUUID.isEmpty, candidates.count == 1 else { return nil }
    let candidate = candidates[0].url.appendingPathComponent(".one/credential.json")
    guard let found = try? readIdentity(candidate), found == pin.credential else { return nil }
    return candidate
}
func mountedKeyVolume(_ url: URL) -> KeyMountedVolume {
    KeyMountedVolume(url: url, uuid: (try? url.resourceValues(forKeys: [.volumeUUIDStringKey]))?.volumeUUIDString)
}
private func keyMountIdentityStorageKey(deviceId: String, installationId: String) -> String {
    "one.key.mount-identity.\(installationId).\(deviceId)"
}
func savedKeyMountIdentity(defaults: UserDefaults, deviceId: String, installationId: String) -> KeyMountIdentity? {
    guard let data = defaults.data(forKey: keyMountIdentityStorageKey(deviceId: deviceId, installationId: installationId)),
          data.count <= 16_384, let pin = try? JSONDecoder().decode(KeyMountIdentity.self, from: data),
          pin.credential.deviceId == deviceId, !pin.volumeUUID.isEmpty,
          !pin.credential.publicKey.isEmpty, !pin.credential.serverBaseUrl.isEmpty else { return nil }
    return pin
}
func saveKeyMountIdentity(_ pin: KeyMountIdentity, defaults: UserDefaults, installationId: String) {
    guard let data = try? JSONEncoder().encode(pin), data.count <= 16_384 else { return }
    defaults.set(data, forKey: keyMountIdentityStorageKey(deviceId: pin.credential.deviceId, installationId: installationId))
    defaults.synchronize()
}

enum KeyMediaError: LocalizedError {
    case notUSB, changed
    var errorDescription: String? {
        switch self {
        case .notUSB: return "请从原来的 ONE Key 根目录打开 ONE。电脑里的副本不能使用。"
        case .changed: return "这份 ONE 与当前 U 盘不匹配。请插入原来的 ONE Key，从盘里打开 ONE。"
        }
    }
}

// Only armed after the resident has validated the USB. A failed portable
// launch must still explain why a local copy cannot be used.
struct StartupKeyMount {
    let volume: URL

    init(verifiedCredential: URL) throws {
        volume = try KeyMedia.root(verifiedCredential)
    }

    func matches(_ unmounted: URL) -> Bool {
        unmounted.isFileURL && unmounted.standardizedFileURL.path == volume.path
    }

    // A media poll can fail just before AppKit delivers didUnmount. Check
    // mount metadata only. Never mistake a missing ticket or a changed Key
    // on a still-mounted volume for a successful ejection.
    func removedDuringCheck(_ error: Error, mounts: () -> [URL]? = {
        FileManager.default.mountedVolumeURLs(includingResourceValuesForKeys: nil, options: [])
    }) -> Bool {
        guard !isCredentialPermissionDenied(error) else { return false }
        let failure = error as NSError
        let missingFile = failure.domain == NSCocoaErrorDomain &&
            [NSFileNoSuchFileError, NSFileReadNoSuchFileError].contains(failure.code)
        let missingDevice = failure.domain == NSPOSIXErrorDomain &&
            [ENOENT, ENODEV, ENXIO, ESTALE].map(Int.init).contains(failure.code)
        guard error is KeyMediaError || missingDevice || missingFile,
              let volumes = mounts(), !volumes.isEmpty else { return false }
        return !volumes.contains(where: matches)
    }
}

// A FAT UUID identifies a format, not a hardware secret. The server also
// requires the registered UUID, a device proof and a trusted installation.
struct KeyMedia: Decodable, Equatable {
    let version: Int
    let serial: String
    let volumeUUID: String

    static func root(_ credential: URL) throws -> URL {
        let path = credential.standardizedFileURL
        guard credential.isFileURL, path.path == credential.path, path.pathComponents.count == 5,
              path.path.hasPrefix("/Volumes/"), path.lastPathComponent == "credential.json",
              path.deletingLastPathComponent().lastPathComponent == ".one" else { throw KeyMediaError.notUSB }
        return path.deletingLastPathComponent().deletingLastPathComponent()
    }

    // Only inspect mount metadata here. The portable opener must not itself
    // read .one or create a second removable-files permission prompt.
    static func checkUSB(_ credential: URL) throws -> URL {
        let volume = try root(credential)
        guard let session = DASessionCreate(nil),
              let disk = DADiskCreateFromVolumePath(nil, session, volume as CFURL),
              let description = DADiskCopyDescription(disk) as? [String: Any],
              let mounted = description[kDADiskDescriptionVolumePathKey as String] as? URL,
              mounted.path == volume.path else { throw KeyMediaError.notUSB }
        // Some volume drivers expose device properties only on the parent.
        let device = description[kDADiskDescriptionDeviceProtocolKey as String] != nil
            ? description : DADiskCopyWholeDisk(disk).flatMap { DADiskCopyDescription($0) as? [String: Any] }
        guard device?[kDADiskDescriptionDeviceProtocolKey as String] as? String == "USB",
              device?[kDADiskDescriptionDeviceInternalKey as String] as? Bool != true else {
            throw KeyMediaError.notUSB
        }
        return volume
    }

    static func binding(_ credential: URL) throws -> KeyMedia? {
        let volume = try checkUSB(credential)
        return try readBinding(in: credential.deletingLastPathComponent(), actual: { mountedKeyVolume(volume).uuid })
    }

    static func readBinding(in directory: URL, actual: () -> String?) throws -> KeyMedia? {
        var info = stat()
        func mode(_ path: URL) throws -> mode_t? {
            if lstat(path.path, &info) == 0 { return info.st_mode & S_IFMT }
            if errno == ENOENT { return nil }
            throw NSError(domain: NSPOSIXErrorDomain, code: Int(errno))
        }
        guard try mode(directory) == S_IFDIR else { throw KeyMediaError.changed }
        if let kind = try mode(directory.appendingPathComponent("credential.json")), kind != S_IFREG {
            throw KeyMediaError.changed
        }
        let file = directory.appendingPathComponent("media.json")
        guard let kind = try mode(file) else { return nil } // Legacy USB, no factory binding.
        guard kind == S_IFREG, info.st_size > 0, info.st_size <= 4096,
              let binding = try? JSONDecoder().decode(KeyMedia.self, from: Data(contentsOf: file)),
              binding.version == 1, (1...128).contains(binding.serial.utf8.count),
              binding.serial.range(of: #"\A[A-Za-z0-9_-]+\z"#, options: .regularExpression) != nil,
              let uuid = UUID(uuidString: binding.volumeUUID), uuid.uuidString == binding.volumeUUID,
              uuid.uuidString == actual()?.uppercased() else { throw KeyMediaError.changed }
        return binding
    }
}
