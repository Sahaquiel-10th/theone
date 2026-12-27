import Foundation
import CryptoKit

@main
struct KeyActivationTests {
    static func encode(_ data: Data) -> String {
        data.base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    }
    static func decode(_ text: String) -> Data {
        Data(base64Encoded: text.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
             + String(repeating: "=", count: (4 - text.count % 4) % 4))!
    }
    @MainActor
    static func main() async throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: false)
        defer { try? FileManager.default.removeItem(at: root) }
        let ticket = encode(Data(repeating: 77, count: 32)), nonce = encode(Data(repeating: 34, count: 32))
        let installation = String(repeating: "a", count: 32)
        let id = String(repeating: "i", count: 24), scene = String(repeating: "s", count: 24)
        let uuid = "81DE3249-6B29-35D4-8C46-829CE4AC7FC7"
        for mode in ["normal", "factory", "retry", "removed", "swapped", "replacement", "expired", "revoked", "badScene", "badState", "old", "eject", "ejectInFlight"] {
            let dir = root.appendingPathComponent(mode).appendingPathComponent(".one")
            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            let credential = dir.appendingPathComponent("credential.json")
            let pending = dir.appendingPathComponent("activation-pending.json")
            let ticketFile = dir.appendingPathComponent("activation-ticket.json")
            let eject = mode == "eject" || mode == "ejectInFlight"
            let factory = mode == "factory" || eject
            var detached = false
            let activation = KeyActivation(credential: credential, volumeUUID: factory ? uuid : nil, checkMedia: {
                if detached { throw NSError(domain: NSPOSIXErrorDomain, code: Int(ENODEV)) }
            })
            precondition(!activation.required)
            try JSONSerialization.data(withJSONObject: ["version": 1, "ticket": ticket]).write(to: ticketFile)
            precondition(activation.required)
            let fingerprint = activation.ticketFingerprint
            precondition(fingerprint != nil)
            if mode == "old" {
                try Data("damaged".utf8).write(to: credential)
                precondition(!activation.required)
                continue
            }
            if mode == "badState" { try Data("damaged".utf8).write(to: pending) }
            var publicKey = "", starts = 0, finishes = 0, opens = 0, pauses = 0
            let post: KeyActivation.Post = { url, data in
                let fields = try JSONDecoder().decode([String: String].self, from: data)
                if url.absoluteString == "https://theone.aiarrival.cn/api/one-key/activation/start" {
                    starts += 1
                    precondition(fields["volumeUUID"] == (factory ? uuid : nil))
                    precondition(fields.count == (factory ? 4 : 3) && fields["ticket"] == ticket && fields["installationId"] == installation)
                    if publicKey.isEmpty { publicKey = fields["publicKeyRaw"]! }
                    precondition(publicKey == fields["publicKeyRaw"])
                    return try JSONSerialization.data(withJSONObject: [
                        "activationId": id, "scene": mode == "badScene" ? "../wrong" : scene,
                        "nonce": nonce, "displayCode": "0162", "expiresAt": Date().addingTimeInterval(300).ISO8601Format(),
                        "alreadyActive": starts == 2
                    ])
                }
                precondition(url.absoluteString == "https://theone.aiarrival.cn/api/one-key/activation/finish")
                precondition(fields.count == 3 && fields["activationId"] == id && fields["installationId"] == installation)
                let key = try Curve25519.Signing.PublicKey(rawRepresentation: decode(publicKey))
                let message = Data("ONE-ACTIVATE-V1\n\(id)\n\(installation)\n\(nonce)".utf8)
                precondition(key.isValidSignature(decode(fields["signature"]!), for: message))
                finishes += 1
                if mode == "ejectInFlight" && starts == 1 {
                    detached = true
                    return try JSONEncoder().encode(["status": "active", "deviceId": "dev_test"])
                }
                if mode == "retry" && starts == 1 { throw URLError(.networkConnectionLost) }
                if mode == "expired" || mode == "revoked" { return try JSONEncoder().encode(["status": mode]) }
                if finishes == 1 { return try JSONEncoder().encode(["status": "pending"]) }
                if mode == "replacement" { try Data("different".utf8).write(to: credential) }
                return try JSONEncoder().encode(["status": "active", "deviceId": "dev_test"])
            }
            for attempt in 1...((mode == "retry" || eject) ? 2 : 1) {
                detached = false
                do {
                    let device = try await activation.run(installation: installation, open: { url in
                        precondition(url.absoluteString == "https://theone.aiarrival.cn/activate#\(scene).0162")
                        opens += 1
                        return true
                    }, post: post, pause: {
                        pauses += 1
                        if mode == "eject" { detached = true }
                        if mode == "removed" { try FileManager.default.removeItem(at: ticketFile) }
                        if mode == "swapped" {
                            try JSONSerialization.data(withJSONObject: ["version": 1, "ticket": nonce]).write(to: ticketFile)
                            precondition(activation.ticketFingerprint != fingerprint)
                        }
                    })
                    precondition(device == "dev_test" && (mode == "normal" || factory || mode == "retry" && attempt == 2))
                    precondition(!activation.required && !FileManager.default.fileExists(atPath: pending.path))
                    let object = try JSONSerialization.jsonObject(with: Data(contentsOf: credential)) as! [String: Any]
                    precondition(object["volumeUUID"] as? String == (factory ? uuid : nil))
                    precondition(object.count == (factory ? 6 : 5) && object["version"] as? Int == 1 && object["deviceId"] as? String == device)
                    precondition(object["serverBaseUrl"] as? String == KeyActivation.origin && object["publicKeyRaw"] as? String == publicKey)
                    let key = try Curve25519.Signing.PrivateKey(rawRepresentation: decode(object["privateKeyRaw"] as! String))
                    precondition(encode(key.publicKey.rawRepresentation) == publicKey)
                    precondition(opens == 1 && finishes == 2 && pauses == (mode == "retry" || mode == "ejectInFlight" ? 0 : 1))
                } catch {
                    if eject {
                        precondition(attempt == 1 && detached && opens == 1 && finishes == 1)
                        precondition((error as NSError).code == Int(ENODEV))
                        precondition(activation.required && FileManager.default.fileExists(atPath: pending.path))
                        precondition(!FileManager.default.fileExists(atPath: credential.path))
                        continue
                    }
                    precondition(!factory && mode != "normal" && !(mode == "retry" && attempt == 2), "\(mode): \(error)")
                    let saved = try? Data(contentsOf: credential)
                    precondition(mode == "replacement" ? saved == Data("different".utf8) : saved == nil)
                    if mode == "badState" { precondition(starts == 0) }
                    if mode == "badScene" { precondition(opens == 0 && finishes == 0) }
                    if mode == "removed" || mode == "swapped" { precondition(finishes == 1) }
                }
            }
        }
        for mode in ["legacy", "trusted", "pending", "expired", "revoked", "unplug", "wrongDevice", "badScene"] {
            var removed = false, opens = 0, starts = 0, finishes = 0
            let key = Curve25519.Signing.PrivateKey()
            let activation = KeyActivation(credential: root.appendingPathComponent("fixture"),
                volumeUUID: mode == "legacy" ? nil : uuid, checkMedia: {
                    if removed { throw ActivationError.changed }
                })
            let post: KeyActivation.Post = { url, data in
                let fields = try JSONDecoder().decode([String: String].self, from: data)
                let signature = decode(fields["signature"]!)
                precondition(fields["installationId"] == installation)
                if url.absoluteString == KeyActivation.origin + "/api/one-key/activation/computer/start" {
                    starts += 1
                    precondition(fields.count == 5 && fields["volumeUUID"] == uuid && fields["deviceId"] == "dev_test")
                    let requestNonce = fields["nonce"]!
                    precondition(requestNonce.count == 24 && decode(requestNonce).count == 18)
                    let message = Data("ONE-COMPUTER-V1\ndev_test\n\(installation)\n\(uuid)\n\(requestNonce)".utf8)
                    precondition(key.publicKey.isValidSignature(signature, for: message))
                    if mode == "trusted" { return try JSONEncoder().encode(["status": "trusted"]) }
                    return try JSONEncoder().encode(["status": "pending", "activationId": id, "displayCode": "0162",
                        "scene": mode == "badScene" ? "../wrong" : scene, "nonce": nonce,
                        "expiresAt": Date().addingTimeInterval(300).ISO8601Format()])
                }
                precondition(url.absoluteString == KeyActivation.origin + "/api/one-key/activation/computer/finish")
                precondition(fields.count == 3 && fields["activationId"] == id)
                let proof = Data("ONE-ACTIVATE-V1\n\(id)\n\(installation)\n\(nonce)".utf8)
                precondition(key.publicKey.isValidSignature(signature, for: proof))
                finishes += 1
                if finishes == 1 { return try JSONEncoder().encode(["status": "pending"]) }
                if mode == "expired" || mode == "revoked" { return try JSONEncoder().encode(["status": mode]) }
                if mode == "wrongDevice" { return try JSONEncoder().encode(["status": "active", "deviceId": "other"]) }
                return try JSONEncoder().encode(["status": "active"])
            }
            do {
                try await activation.confirmComputer(installation: installation, device: "dev_test", open: { url in
                    precondition(url.absoluteString == KeyActivation.origin + "/activate#\(scene).0162")
                    opens += 1
                    return true
                }, key: { key }, post: post, pause: { removed = mode == "unplug" })
                precondition(["legacy", "trusted", "pending"].contains(mode))
            } catch {
                precondition(!["legacy", "trusted", "pending"].contains(mode), "\(mode): \(error)")
            }
            precondition(starts == (mode == "legacy" ? 0 : 1))
            precondition(opens == (["legacy", "trusted", "badScene"].contains(mode) ? 0 : 1))
            precondition(finishes == (opens == 0 ? 0 : (mode == "unplug" ? 1 : 2)))
        }
        print("KeyActivationTests passed")
    }
}
