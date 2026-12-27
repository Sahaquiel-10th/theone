// Offline confirmation checks. These never instantiate a worker or open a disk.
import Foundation

@main
struct FactoryTests {
    static func main() {
        let serial = "ONE-USB-F261227-0001"
        let newDisk = ["state":"blank", "initialize":"yes", "protectedIndex":"no", "stamp":"disk-a"]
        let first = MakerConfirmation(scan: newDisk, grant: nil)!
        precondition(first.fields(confirmed: nil, digits: "") == nil)
        precondition(first.fields(confirmed: first, digits: "") == ["stamp":"disk-a", "initialize":"yes"])

        var scan = newDisk
        scan["protectedIndex"] = "yes"
        let protected = MakerConfirmation(scan: scan, grant: nil)!
        precondition(protected.fields(confirmed: first, digits: "") == nil)
        precondition(protected.fields(confirmed: protected, digits: "")?["protectedIndex"] == "yes")
        precondition(MakerConfirmation(scan: scan, grant: serial) == nil)

        scan["reissueSerial"] = serial
        precondition(MakerConfirmation(scan: scan, grant: nil) == nil)
        precondition(MakerConfirmation(scan: scan, grant: "ONE-USB-F261226-0001") == nil)
        let reissue = MakerConfirmation(scan: scan, grant: serial)!
        for wrong in ["", "1", "0002", "0001 ", "０００１", serial] {
            precondition(reissue.fields(confirmed: reissue, digits: wrong) == nil)
        }
        precondition(reissue.fields(confirmed: nil, digits: "0001") == nil)
        precondition(reissue.fields(confirmed: protected, digits: "0001") == nil)
        precondition(reissue.fields(confirmed: reissue, digits: "0001") ==
                     ["stamp":"disk-a", "reissueSerial":serial, "initialize":"yes", "protectedIndex":"yes"])
        scan["stamp"] = "disk-b"
        let swapped = MakerConfirmation(scan: scan, grant: serial)!
        precondition(swapped.fields(confirmed: reissue, digits: "0001") == nil)

        scan["initialize"] = "no"
        scan["protectedIndex"] = "no"
        let resume = MakerConfirmation(scan: scan, grant: serial)!
        precondition(resume.fields(confirmed: swapped, digits: "0001") == nil)
        precondition(resume.fields(confirmed: nil, digits: "") == ["stamp":"disk-b", "reissueSerial":serial])
        for key in ["stamp", "state", "initialize", "protectedIndex", "reissueSerial"] {
            var missing = scan
            missing.removeValue(forKey: key)
            precondition(MakerConfirmation(scan: missing, grant: serial) == nil)
        }
        let expected = ["serial":serial, "volume":"A"]
        let paused = ["state":"recovery", "stamp":"disk-a", "serial":serial, "volume":"A", "recoveryId":"token"]
        let recovery = MakerRecovery(scan: paused, expected: expected)!
        precondition(MakerRecovery(scan: paused, expected: [:]) == recovery)
        precondition(MakerRecovery(scan: paused, expected: ["volume":"B", "serial":serial]) == nil)
        precondition(MakerRecovery(scan: paused, expected: ["volume":"A", "serial":"ONE-USB-F261227-0002"]) == nil)
        precondition(recovery.fields(confirmed: nil) == nil)
        precondition(recovery.fields(confirmed: recovery) == ["stamp":"disk-a", "recoveryId":"token"])
        for key in paused.keys {
            var missing = paused
            missing.removeValue(forKey: key)
            precondition(MakerRecovery(scan: missing, expected: [:]) == nil)
        }
        for (key, value) in ["stamp":"disk-b", "volume":"B", "recoveryId":"changed", "serial":"ONE-USB-F261227-0002"] {
            var changed = paused
            changed[key] = value
            let different = MakerRecovery(scan: changed, expected: [:])!
            precondition(different.fields(confirmed: recovery) == nil)
        }

        let mount = "/Volumes/The One"
        let volume = "AAAAAAAA-BBBB-CCCC-DDDD-111122223333"
        let trash = ["state":"trashAccess", "mount":mount, "trashCanClean":"yes", "trashDevice":"12",
                     "volume":volume, "serial":serial]
        let directory = MakerDirectory(reply: trash, action: "scan")!
        precondition(directory.cleanup == .init(device: "12", volume: volume))
        let same = ["volume":volume, "serial":serial]
        precondition(MakerDirectory(reply: trash, action: "verify", expected: same) == directory)
        precondition(MakerDirectory(reply: trash, action: "verify", expected: expected) == nil)
        precondition(MakerDirectory(reply: trash, action: "recover", expected: ["volume":volume]) == nil)
        precondition(directory.matches(URL(fileURLWithPath: mount + "/.Trashes", isDirectory: true)))
        for wrong in [mount, mount + "/.Trashes/501", "/Volumes/Other/.Trashes", "/.Trashes"] {
            precondition(!directory.matches(URL(fileURLWithPath: wrong, isDirectory: true)))
        }
        for action in ["probe", "blank", "finished", "eject", "status", ""] {
            precondition(MakerDirectory(reply: trash, action: action)!.cleanup == nil)
        }
        var access = trash
        access["state"] = "rootAccess"
        let root = MakerDirectory(reply: access, action: "scan")!
        precondition(root.cleanup == nil && root.matches(directory.root))
        access = trash
        access["trashCanClean"] = nil
        precondition(MakerDirectory(reply: access, action: "scan")!.cleanup == nil)
        for invalid in ["/", "/Volumes/", "/Volumes/.", "/Volumes/..", "/Volumes/A/B", "/Volumes/A\0B"] {
            access["mount"] = invalid
            precondition(MakerDirectory(reply: access, action: "scan") == nil)
        }
        for invalid in ["", "-1", "0", "01", "1234.0", "NaN"] {
            access = trash
            access["trashDevice"] = invalid
            precondition(MakerDirectory(reply: access, action: "scan") == nil)
        }
        for invalid in ["", "A", volume.lowercased(), "00000000-0000-0000-0000-000000000000"] {
            access = trash
            access["volume"] = invalid
            precondition(MakerDirectory(reply: access, action: "verify") == nil)
        }
        print("Factory erase, recovery confirmation and directory selection checks passed")
    }
}
