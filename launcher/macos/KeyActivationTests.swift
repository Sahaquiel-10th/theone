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
        for mode in ["normal", "retry", "removed", "swapped", "replacement", "expired", "revoked", "badScene", "badState", "old"] {
            let dir = root.appendingPathComponent(mode).appendingPathComponent(".one")
            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            let credential = dir.appendingPathComponent("credential.json")
            let pending = dir.appendingPathComponent("activation-pending.json")
            let ticketFile = dir.appendingPathComponent("activation-ticket.json")
            let activation = KeyActivation(credential: credential)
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
                    precondition(fields.count == 3 && fields["ticket"] == ticket && fields["installationId"] == installation)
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
                if mode == "retry" && starts == 1 { throw URLError(.networkConnectionLost) }
                if mode == "expired" || mode == "revoked" { return try JSONEncoder().encode(["status": mode]) }
                if finishes == 1 { return try JSONEncoder().encode(["status": "pending"]) }
                if mode == "replacement" { try Data("different".utf8).write(to: credential) }
                return try JSONEncoder().encode(["status": "active", "deviceId": "dev_test"])
            }
            for attempt in 1...(mode == "retry" ? 2 : 1) {
                do {
                    let device = try await activation.run(installation: installation, open: { url in
                        precondition(url.absoluteString == "https://theone.aiarrival.cn/activate#\(scene).0162")
                        opens += 1
                        return true
                    }, post: post, pause: {
                        pauses += 1
                        if mode == "removed" { try FileManager.default.removeItem(at: ticketFile) }
                        if mode == "swapped" {
                            try JSONSerialization.data(withJSONObject: ["version": 1, "ticket": nonce]).write(to: ticketFile)
                            precondition(activation.ticketFingerprint != fingerprint)
                        }
                    })
                    precondition(device == "dev_test" && (mode == "normal" || mode == "retry" && attempt == 2))
                    precondition(!activation.required && !FileManager.default.fileExists(atPath: pending.path))
                    let object = try JSONSerialization.jsonObject(with: Data(contentsOf: credential)) as! [String: Any]
                    precondition(object.count == 5 && object["version"] as? Int == 1 && object["deviceId"] as? String == device)
                    precondition(object["serverBaseUrl"] as? String == KeyActivation.origin && object["publicKeyRaw"] as? String == publicKey)
                    let key = try Curve25519.Signing.PrivateKey(rawRepresentation: decode(object["privateKeyRaw"] as! String))
                    precondition(encode(key.publicKey.rawRepresentation) == publicKey)
                    precondition(opens == 1 && finishes == 2 && pauses == (mode == "retry" ? 0 : 1))
                } catch {
                    precondition(mode != "normal" && !(mode == "retry" && attempt == 2), "\(mode): \(error)")
                    let saved = try? Data(contentsOf: credential)
                    precondition(mode == "replacement" ? saved == Data("different".utf8) : saved == nil)
                    if mode == "badState" { precondition(starts == 0) }
                    if mode == "badScene" { precondition(opens == 0 && finishes == 0) }
                    if mode == "removed" || mode == "swapped" { precondition(finishes == 1) }
                }
            }
        }
        print("KeyActivationTests passed")
    }
}
