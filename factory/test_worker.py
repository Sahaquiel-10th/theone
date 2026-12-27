"""Offline only. All media methods are synthetic and all requests terminate in memory."""
import json
import os
from dataclasses import replace
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch
import uuid

import worker as w

PAYLOAD = None
if len(sys.argv) > 1 and sys.argv[1] == "--payload":
    PAYLOAD = Path(sys.argv[2])
    del sys.argv[1:3]


def master():
    if PAYLOAD is not None:
        return w.load_master(PAYLOAD)
    return "0.4.34", {w.APP: {"Contents": {
        "Info.plist": b"plist", "Resources": {"ONE.icns": b"icon"},
        "MacOS": {"ONE": b"bin"}, "_CodeSignature": {"CodeResources": b"sig"}}},
        w.ICNS: b"icon", w.EXE: b"windows"}


class Media:
    def __init__(self, path):
        self.drive = None
        self.insert(path)
        self.ejects = 0
        self.fail_eject = False
        self.icon = False
        self.renames = 0

    def insert(self, path):
        self.drive = w.Drive("disk2", str(path), str(uuid.uuid4()).upper(), 128000000,
                             127000000, "a" * 64, path.stat().st_dev)

    def scan(self):
        if not self.drive:
            raise w.NoDrive()
        return self.drive

    def rename(self, d):
        assert d == self.drive
        new = Path(d.mount).with_name("ONE")
        os.rename(d.mount, new)
        self.drive = replace(d, mount=str(new))
        self.renames += 1
        return self.drive

    def hide(self, dot):
        pass

    def set_icon(self, d):
        self.icon = True

    def check_icon(self, d):
        w.require(self.icon, "icon")

    def signature(self, d):
        if PAYLOAD:
            w.run("/usr/bin/codesign", "--verify", "--deep", "--strict", d.mount + "/" + w.APP)

    def eject(self, d):
        if self.fail_eject:
            raise w.Stop("eject failed")
        assert d == self.drive
        self.ejects += 1

    def replug(self):
        self.drive = replace(self.drive, connection="b" * 64, whole="disk9")


class Fake:
    def __init__(self):
        self.calls = []
        self.timeout = None
        self.secrets = []
        self.request = None
        self.serial = "ONE-USB-F261227-0001"
        self.status = "pending"

    def __call__(self, action, body, auth=None):
        self.calls.append((action, body))
        if action == "pair":
            self.secrets.append(body["sessionSecret"])
            return {"pairId": "f" * 24, "displayCode": "012345"}
        if action == "status":
            assert body == {"pairId": "f" * 24, "sessionSecret": self.secrets[-1]}
            return {"status": self.status}
        assert auth == self.secrets[-1]
        if action == "reserve":
            assert set(body) == {"requestId", "volumeUUID", "digest", "version"}
            assert self.request in (None, body)
            self.request = body
        else:
            assert action == "release"
            assert body == dict({k: v for k, v in self.request.items() if k != "version"}, serial=self.serial)
        if self.timeout == action:
            self.timeout = None
            raise w.Stop("network")
        return {"serial": self.serial, "status": "reserved" if action == "reserve" else "ready"}


class TestTransport(unittest.TestCase):
    @patch.object(w.http.client, "HTTPSConnection")
    def test_fixed_host_bearer_no_redirect_no_echo(self, connect):
        client = connect.return_value
        response = client.getresponse.return_value
        response.status = 200
        data = {"status": "ready", "serial": "ONE-USB-F261227-0001"}
        response.read.return_value = w.encode(data)
        secret = w.random_token()
        payload = {"serial": data["serial"], "requestId": str(uuid.uuid4())}
        self.assertEqual(w.post("release", payload, secret), data)
        self.assertEqual(connect.call_args.args, ("theone.aiarrival.cn",))
        method, path, body, headers = client.request.call_args.args
        self.assertEqual((method, path), ("POST", "/api/factory/release"))
        self.assertEqual(json.loads(body), payload)
        self.assertEqual(headers["Authorization"], "Bearer " + secret)
        response.read.return_value = w.encode({"error": secret})
        for status, kind in ((301, w.Stop), (401, w.AuthRequired), (403, w.AuthRequired),
                             (409, w.Stop), (429, w.Stop), (500, w.Stop)):
            response.status = status
            with self.assertRaises(kind) as caught:
                w.post("reserve", payload, secret)
            self.assertNotIn(secret, str(caught.exception))
        self.assertEqual(client.request.call_count, 7)
        self.assertEqual(client.close.call_count, 7)
        response.status = 429
        response.read.return_value = w.encode({"code": "LIMIT", "error": secret})
        with self.assertRaises(w.AuthRequired):
            w.post("reserve", payload, secret)

    def test_conflicting_serial_never_replaced(self):
        with tempfile.TemporaryDirectory() as path, w.opened(path) as folder:
            f = Path(path) / w.MEDIA
            f.write_bytes(b'{"serial":"different"}')
            with self.assertRaises(w.Stop):
                w.complete_binding(folder, b'{"serial":"expected value"}')
            self.assertEqual(f.read_bytes(), b'{"serial":"different"}')


class TestStation(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        root = Path(temp.name)
        self.records = root / "ledger"
        self.records.mkdir(mode=0o700)
        self.ledger = os.open(self.records, w.DIR)
        self.addCleanup(os.close, self.ledger)
        self.original = root / "BLANK"
        self.original.mkdir()
        self.final = root / "ONE"
        self.media = Media(self.original)
        self.gateway = Fake()
        self.authorize()

    def authorize(self):
        self.session = w.Session(self.ledger, self.media, master(), self.gateway)
        pair = self.do("pair")
        self.assertEqual(pair, {"state": "pair", "id": "f" * 24, "code": "012345"})
        self.assertNotIn(self.gateway.secrets[-1], str(pair))
        self.gateway.status = "pending"
        self.assertEqual(self.do("status")["state"], "pending")
        with self.assertRaises(w.AuthRequired):
            self.do("scan")
        self.gateway.status = "approved"
        self.assertEqual(self.do("status")["state"], "approved")

    def do(self, action, **kw):
        return self.session.command(dict(action=action, **kw))

    def step(self, expected):
        scan = self.do("scan")
        self.assertEqual(scan["state"], expected)
        return self.do(expected, stamp=scan["stamp"])

    def test_two_pass(self):
        first = self.step("blank")
        self.assertEqual(first["state"], "replug")
        self.assertEqual(self.media.ejects, 1)
        self.assertEqual(self.do("scan")["state"], "eject")
        self.assertEqual(self.media.renames, 1)
        with self.assertRaises(w.Stop):
            self.do("verify", stamp=w.stamp(self.media.drive))
        self.media.replug()
        self.assertEqual(self.do("scan", expected=first["volume"])["state"], "verify")
        self.assertEqual(self.step("verify")["state"], "done")
        self.assertEqual(self.media.ejects, 2)
        self.assertEqual(self.do("scan")["state"], "finished")
        self.assertEqual(sum(a == "reserve" for a, _ in self.gateway.calls), 1)
        self.assertEqual(sum(a == "release" for a, _ in self.gateway.calls), 1)
        dot = self.final / ".one"
        self.assertEqual(set(p.name for p in dot.iterdir()), {w.MEDIA, w.TICKET})
        self.assertEqual(json.loads((dot / w.MEDIA).read_bytes()),
                         {"serial": self.gateway.serial, "version": 1, "volumeUUID": first["volume"]})
        ticket = json.loads((dot / w.TICKET).read_bytes())["ticket"]
        self.assertEqual(self.gateway.request["digest"], w.sha(ticket.encode()))
        self.assertNotIn(ticket, str(self.gateway.calls))
        self.assertEqual(len(list(self.records.iterdir())), 1)
        receipt = next(self.records.iterdir())
        self.assertNotIn(ticket, receipt.read_text())
        self.assertNotIn(self.gateway.secrets[0], receipt.read_text())
        self.assertEqual(receipt.stat().st_mode & 0o777, 0o600)
        self.assertEqual(json.loads(receipt.read_bytes())["stage"], "ready")

    def test_macos_metadata_preserved_and_nonempty_trash_protected(self):
        for name in (".Spotlight-V100", ".fseventsd", "System Volume Information", "$RECYCLE.BIN"):
            (self.original / name).mkdir()
        trash = self.original / ".Trashes/501"
        trash.mkdir(parents=True)
        (trash / "keep.txt").write_bytes(b"present")
        with self.assertRaises(w.Stop):
            self.do("scan")
        self.assertEqual((trash / "keep.txt").read_bytes(), b"present")
        (trash / "keep.txt").unlink()
        ds = b"\x00\x00\x00\x01Bud1"
        (self.original / ".DS_Store").write_bytes(ds)
        (self.original / "._.").write_bytes(b"\x00\x05\x16\x07\x00\x02\x00\x00" + bytes(40))
        self.step("blank")
        self.assertEqual((self.final / ".DS_Store").read_bytes(), ds)
        self.assertTrue((self.final / ".Trashes/501").is_dir())

    def test_unknown_file_and_existing_credential(self):
        for name in ("family.png", ".one", w.EXE, ".hidden", "._.one", w.ICNS):
            p = self.original / name
            p.write_bytes(b"existing")
            with self.assertRaises(w.Stop):
                self.do("scan")
            with self.assertRaises(w.Stop):
                self.do("blank", stamp=w.stamp(self.media.drive))
            self.assertEqual(p.read_bytes(), b"existing")
            p.unlink()
        self.assertIsNone(self.gateway.request)
        self.assertEqual(self.media.renames, 0)

    def test_expired_authorization_leaves_blank_untouched(self):
        self.gateway.status = "expired"
        with self.assertRaises(w.AuthRequired):
            self.step("blank")
        self.assertEqual(self.media.renames, 0)
        self.assertFalse(list(self.original.iterdir()))

    def test_switch_after_confirmation(self):
        stamp = self.do("scan")["stamp"]
        self.media.replug()
        with self.assertRaises(w.Stop):
            self.do("blank", stamp=stamp)
        self.assertEqual(self.media.renames, 0)

    def test_switch_during_reservation(self):
        send = self.gateway
        def swap(*args):
            result = send(*args)
            self.media.replug()
            return result
        self.session.send = swap
        with self.assertRaises(w.Stop):
            self.step("blank")
        self.assertFalse((self.final / ".one" / w.MEDIA).exists())

    def test_recover_response_lost_and_reauthorize(self):
        self.gateway.timeout = "reserve"
        with self.assertRaisesRegex(w.Stop, "network"):
            self.step("blank")
        self.assertFalse((self.final / ".one" / w.MEDIA).exists())
        token = (self.final / ".one" / w.TICKET).read_bytes()
        self.authorize()
        self.step("resume")
        self.assertEqual(token, (self.final / ".one" / w.TICKET).read_bytes())
        self.media.replug()
        self.gateway.timeout = "release"
        with self.assertRaisesRegex(w.Stop, "network"):
            self.step("verify")
        self.authorize()
        self.assertEqual(self.step("verify")["state"], "done")

    def test_interrupt_ticket_write_then_reserve_then_binding(self):
        original = w.create
        target = w.TICKET
        def fail(folder, name, raw, *a, **kw):
            if name == target:
                raise OSError()
            return original(folder, name, raw, *a, **kw)
        with patch.object(w, "create", fail), self.assertRaises(OSError):
            self.step("blank")
        self.assertIsNone(self.gateway.request)
        self.authorize()
        target = w.MEDIA
        with patch.object(w, "create", fail), self.assertRaises(OSError):
            self.step("resume")
        self.assertIsNotNone(self.gateway.request)
        # A short partial media file is repaired in place, preserving the serial.
        (self.final / ".one" / w.MEDIA).write_bytes(b'{"serial":')
        self.authorize()
        self.assertEqual(self.step("resume")["state"], "replug")

    def test_tamper_or_swapped_volume_rejected(self):
        first = self.step("blank")
        self.media.replug()
        d = self.media.drive
        self.media.drive = replace(d, volume=str(uuid.uuid4()).upper())
        with self.assertRaises(w.Stop):
            self.do("scan", expected=first["volume"])
        self.media.drive = replace(d, physical_bytes=d.physical_bytes + 1)
        with self.assertRaises(w.Stop):
            self.do("scan")
        self.media.drive = d
        self.media.icon = False
        with self.assertRaisesRegex(w.Stop, "icon"):
            self.step("verify")
        self.media.icon = True
        for path in [self.final / w.EXE, self.final / w.ICNS, self.final / ".one" / w.MEDIA,
                     self.final / ".one" / w.TICKET, self.final / w.PATHS[1]]:
            old = path.read_bytes()
            path.write_bytes(b"x")
            with self.assertRaises(w.Stop):
                self.do("verify", stamp=w.stamp(d))
            path.write_bytes(old)
        self.assertFalse(any(a == "release" for a, _ in self.gateway.calls))

    def test_eject_retry(self):
        self.media.fail_eject = True
        with self.assertRaises(w.Stop):
            self.step("blank")
        self.media.fail_eject = False
        self.assertEqual(self.step("eject")["state"], "replug")
        self.media.replug()
        self.media.fail_eject = True
        with self.assertRaises(w.Stop):
            self.step("verify")
        self.media.fail_eject = False
        self.assertEqual(self.step("finished")["state"], "done")
        self.assertEqual(sum(a == "release" for a, _ in self.gateway.calls), 1)

    def test_cannot_create_credential_from_untrusted_receipt(self):
        dest = self.records / (self.media.drive.volume + ".json")
        dest.symlink_to(self.records / "absent")
        with self.assertRaises(OSError):
            self.do("scan")
        self.assertEqual(self.media.renames, 0)

    def test_drive_policy(self):
        disk = dict(DeviceIdentifier="disk2", WholeDisk=True, BusProtocol="USB",
                    Internal=False, Removable=True, Writable=True, IOKitSize=123)
        part = dict(DeviceIdentifier="disk2s1", ParentWholeDisk="disk2", Content="DOS_FAT_32",
                    FilesystemType="msdos", WritableVolume=True, VolumeName="NO NAME",
                    MountPoint="/Volumes/NO NAME", VolumeUUID=self.media.drive.volume, IOKitSize=120)
        w.validate_info("disk2", disk, part)
        w.validate_info("disk2", disk, {**part, "VolumeName": ""})
        for args in [dict(Removable=False), dict(BusProtocol="SATA"), dict(Internal=True), dict(Writable=False)]:
            with self.assertRaises(w.Stop):
                w.validate_info("disk2", {**disk, **args}, part)
        for args in [dict(Content="APFS"), dict(MountPoint="/Volumes/ONE"), dict(VolumeUUID=""),
                     dict(VolumeName="ESD-USB", MountPoint="/Volumes/ESD-USB")]:
            with self.assertRaises(w.Stop):
                w.validate_info("disk2", disk, {**part, **args})


if __name__ == "__main__":
    unittest.main()
