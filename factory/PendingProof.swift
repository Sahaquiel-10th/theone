import Foundation
import CryptoKit

// Private pipe only. Check that the pending record contains the launcher's
// matched Ed25519 seed and public key. Never log or persist either value.
@main
struct PendingProof {
    static func main() {
        let data = FileHandle.standardInput.readDataToEndOfFile()
        guard data.count == 64,
              let key = try? Curve25519.Signing.PrivateKey(rawRepresentation: data.prefix(32)),
              key.publicKey.rawRepresentation == data.suffix(32) else { exit(1) }
    }
}
