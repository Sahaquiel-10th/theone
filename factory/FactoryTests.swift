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
        print("Factory erase confirmation checks passed")
    }
}
