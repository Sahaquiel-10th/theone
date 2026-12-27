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
from types import SimpleNamespace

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
        w.ICNS: b"icon", w.EXE: b"windows", w.ICO: b"ico", w.INF: w.AUTORUN}


class Media:
    def __init__(self, path):
        self.drive = None
        self.insert(path)
        self.ejects = 0
        self.fail_eject = False
        self.icon = False
        self.renames = 0
        self.formats = 0

    def insert(self, path):
        self.drive = w.Drive("disk2", str(path), str(uuid.uuid4()).upper(), 128000000,
                             127000000, "a" * 64, path.stat().st_dev)

    def scan(self):
        if not self.drive:
            raise w.NoDrive()
        return self.drive

    def check_initialize(self, d, temporary):
        assert self.drive == d and w.can_initialize(d)

    def initialize(self, d, temporary):
        assert self.drive == d
        self.formats += 1
        new = Path(d.mount).with_name(temporary)
        os.rename(d.mount, new)
        self.drive = replace(d, mount=str(new), volume=str(uuid.uuid4()).upper())
        return self.drive

    def rename(self, d):
        assert d == self.drive
        new = Path(d.mount).with_name(w.LABEL)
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
        self.batch = {}
        self.profile = w.PROFILE

    def __call__(self, action, body, auth=None):
        self.calls.append((action, body))
        if action == "redeem":
            self.secrets.append(body["sessionSecret"])
            self.status = "approved"
            self.batch = {"batchId": str(uuid.UUID(hex=body["code"])),
                          "label": "测试供应商", "remaining": 0 if self.request else 1, "limit": 1}
            return {"pairId": "f" * 24, "status": self.status, **self.batch}
        if action == "pair":
            self.batch = {}
            self.secrets.append(body["sessionSecret"])
            return {"pairId": "f" * 24, "displayCode": "012345"}
        if action == "status":
            assert body["pairId"] == "f" * 24 and body["sessionSecret"] == self.secrets[-1]
            assert set(body) <= {"pairId", "sessionSecret", "preflight", "hardwareHash", "volumeUUID"}
            if "preflight" in body:
                assert body["preflight"] == w.PROFILE
            return {"status": self.status, "profile": self.profile, **self.batch}
        assert auth == self.secrets[-1]
        if action == "reserve":
            assert set(body) <= {"requestId", "volumeUUID", "digest", "version", "hardwareHash", "profile"}
            if self.batch:
                self.batch["remaining"] = 0
            assert self.request in (None, body)
            self.request = body
        else:
            assert action == "release"
            assert body == dict({k: self.request[k] for k in ("requestId", "volumeUUID", "digest")}, serial=self.serial)
        if self.timeout == action:
            self.timeout = None
            raise w.Stop("network")
        return {"serial": self.serial, "status": "reserved" if action == "reserve" else "ready", **self.batch}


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
        response.status = 409
        response.read.return_value = w.encode({"code": "CONFLICT", "error": secret})
        with self.assertRaisesRegex(w.Stop, "卷标识") as conflict:
            w.post("status", {"volumeUUID": str(uuid.uuid4())})
        self.assertNotIn(secret, str(conflict.exception))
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
        self.final = root / w.LABEL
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
        for path in [self.final / w.EXE, self.final / w.ICNS, self.final / w.ICO,
                     self.final / w.INF, self.final / ".one" / w.MEDIA,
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

    def writable_blank(self):
        # Only fake media, filesystem utilization and hardware IDs here.
        self.media.drive = replace(self.media.drive, hardware_hash="c" * 64, fat32=True, mbr=True,
                                   physical_bytes=256000000, partition_bytes=255000000)
        capacity = patch.object(w.os, "fstatvfs", return_value=SimpleNamespace(
            f_blocks=62500, f_bfree=62480, f_bavail=62480, f_frsize=4096))
        capacity.start()
        self.addCleanup(capacity.stop)
        return self.media.drive

    def denied_open(self, denied):
        real_open = os.open

        def checked_open(name, *args, **kw):
            if name in denied:
                raise PermissionError("private-contents")
            return real_open(name, *args, **kw)

        return patch.object(w.os, "open", checked_open)

    def test_offline_probe_has_no_authorization_write_or_automatic_followup(self):
        disk = self.writable_blank()
        (self.original / ".Spotlight-V100").mkdir()
        self.gateway.calls.clear()
        with patch.object(w, "create", side_effect=AssertionError), self.denied_open({".Spotlight-V100"}):
            result = self.do("probe")
            self.assertEqual(result, {"state": "probe", "initialize": "no", "protectedIndex": "yes",
                                      "capacity": "256 MB", "volume": disk.volume, "label": self.original.name,
                                      "disk": "disk2"})
            with self.assertRaisesRegex(w.Stop, "授权"):
                self.do("blank", stamp=w.stamp(disk))
            with self.assertRaisesRegex(w.Stop, "授权"):
                self.do("scan")
            (self.original / "personal").mkdir()
            with self.assertRaisesRegex(w.Stop, "已有文件"):
                self.do("probe")
            (self.records / (disk.volume + ".json")).write_bytes(b"do-not-read")
            with patch.object(w, "read", side_effect=AssertionError), self.assertRaisesRegex(w.Stop, "原授权"):
                self.do("probe")
        self.assertEqual(self.gateway.calls, [])
        self.assertEqual((self.media.formats, self.media.renames, self.media.ejects), (0, 0, 0))
        self.assertEqual(set(os.listdir(self.original)), {".Spotlight-V100", "personal"})

    def test_protected_index_no_erase_dual_preflight_and_replug(self):
        disk = self.writable_blank()
        self.do("redeem", code="d" * 32)
        index = self.original / ".Spotlight-V100"
        index.mkdir()
        (index / "VolumeConfiguration.plist").write_bytes(b"untouched")
        (self.original / ".fseventsd").mkdir()
        with self.denied_open({".Spotlight-V100", ".fseventsd"}):
            info = self.do("scan")
            self.assertEqual((info["state"], info["initialize"], info["protectedIndex"]), ("blank", "no", "yes"))
            with self.assertRaisesRegex(w.Stop, "制作方式"):
                self.do("blank", stamp=info["stamp"], initialize="yes")
            self.assertIsNone(self.gateway.request)
            self.assertFalse(os.listdir(self.records))
            self.gateway.profile = None
            with self.assertRaisesRegex(w.Stop, "新版"):
                self.do("blank", stamp=info["stamp"])
            self.assertEqual(self.media.renames, 0)
            self.gateway.profile = w.PROFILE
            status = self.do("blank", stamp=info["stamp"])
            self.assertEqual(status["state"], "replug")
            query = [q for a, q in self.gateway.calls if a == "status" and "preflight" in q][-1]
            for record in (query, self.gateway.request):
                self.assertEqual((record["hardwareHash"], record["volumeUUID"]), (disk.hardware_hash, disk.volume))
            self.media.replug()
            self.assertEqual(self.step("verify")["state"], "done")
            self.assertEqual(self.media.formats, 0)
        self.assertEqual((self.final / index.name / "VolumeConfiguration.plist").read_bytes(), b"untouched")
        self.assertEqual(os.listdir(self.records), [disk.volume + ".json"])

    def test_deep_index_access_changes_never_switch_confirmed_mode(self):
        self.writable_blank()
        (self.original / ".Spotlight-V100" / "Store-V2").mkdir(parents=True)
        info = self.do("scan")
        self.assertEqual(info["initialize"], "yes")
        with self.denied_open({"Store-V2"}):
            with self.assertRaisesRegex(w.Stop, "制作方式"):
                self.do("blank", stamp=info["stamp"], initialize="yes")
            info = self.do("scan")
            self.assertEqual((info["initialize"], info["protectedIndex"]), ("no", "yes"))
            with w.opened(self.original) as folder, self.assertRaisesRegex(w.Stop, "未格式化"):
                w.check_format_root(folder)
        with self.assertRaisesRegex(w.Stop, "制作方式"):
            self.do("blank", stamp=info["stamp"])
        self.assertEqual((self.media.renames, self.media.formats), (0, 0))
        self.assertFalse(os.listdir(self.records))

    def test_index_denial_at_last_gate_does_not_leave_a_false_erase_intent(self):
        disk = self.writable_blank()
        info = self.do("scan")
        intent = self.records / ("init-" + disk.hardware_hash + ".json")

        def last_gate(d, temporary):
            self.assertTrue(intent.exists())
            (self.original / ".Spotlight-V100").mkdir()
            with self.denied_open({".Spotlight-V100"}):
                return w.MacUSB.initialize(self.media, d, temporary)

        with patch.object(self.media, "initialize", last_gate), patch.object(w, "run") as system:
            with self.assertRaises(w.IndexProtectedBeforeErase):
                self.do("blank", stamp=info["stamp"], initialize="yes")
            system.assert_not_called()
        self.assertFalse(intent.exists())
        with self.denied_open({".Spotlight-V100"}):
            self.assertEqual(self.do("scan")["protectedIndex"], "yes")
        self.assertEqual((self.media.renames, self.media.formats), (0, 0))

        # Even an apparently unchanged UUID must retain an uncertain intent.
        with patch.object(self.media, "initialize", side_effect=w.Stop("unknown")):
            with self.assertRaisesRegex(w.Stop, "unknown"):
                self.do("blank", stamp=info["stamp"], initialize="yes")
        self.assertTrue(intent.exists())
        with self.assertRaisesRegex(w.Stop, "未能确认"):
            self.do("scan")

    def test_private_index_does_not_amnesty_unknown_files_trash_or_excess_usage(self):
        self.writable_blank()
        (self.original / ".Spotlight-V100").mkdir()
        with self.denied_open({".Spotlight-V100"}):
            scan = self.do("scan")
            for name in ("unknown", ".one", ".Trashes/501/family.jpg", "System Volume Information/unknown"):
                target = self.original / name
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(b"preserve")
                with self.assertRaises(w.Stop):
                    self.do("scan")
                with self.assertRaises(w.Stop):
                    self.do("blank", stamp=scan["stamp"])
                self.assertEqual(target.read_bytes(), b"preserve")
                target.unlink()
            full = SimpleNamespace(f_blocks=62500, f_bfree=48000, f_bavail=48000, f_frsize=4096)
            with patch.object(w.os, "fstatvfs", return_value=full), self.assertRaisesRegex(w.Stop, "使用量"):
                self.do("scan")
        self.assertEqual((self.media.renames, self.media.formats), (0, 0))
        self.assertFalse(os.listdir(self.records))

    def test_private_names_must_be_real_directories(self):
        self.writable_blank()
        for name in (".Spotlight-V100", ".fseventsd"):
            target = self.original / name
            target.write_bytes(b"file")
            with self.assertRaisesRegex(w.Stop, "普通目录"):
                self.do("scan")
            target.unlink()
            target.symlink_to(self.records, target_is_directory=True)
            with self.assertRaisesRegex(w.Stop, "普通目录"):
                self.do("scan")
            target.unlink()
        self.assertFalse(os.listdir(self.records))

    def test_root_access_is_distinct_and_permission_errors_never_echo_details(self):
        disk = self.writable_blank()
        request = w.encode({"action": "scan"})
        with self.denied_open({disk.mount}):
            result = w.respond(self.session, request)
            self.assertEqual((result["state"], result["mount"]), ("rootAccess", disk.mount))
            self.assertNotIn("private-contents", str(result))
        with patch.object(w.os, "access", return_value=False):
            self.assertEqual(w.respond(self.session, request)["state"], "rootAccess")
        for name in (".Trashes", "System Volume Information"):
            (self.original / name).mkdir()
            with self.denied_open({name}):
                result = w.respond(self.session, request)
                self.assertEqual(result["state"], "error")
                self.assertNotIn("private-contents", str(result))
                self.assertNotIn("根目录", result["message"])
        with patch.object(self.session, "command", side_effect=PermissionError("do-not-echo")):
            for action, stage in (("scan", "读取"), ("blank", "制作中"), ("verify", "复检")):
                result = w.respond(self.session, w.encode({"action": action}))
                self.assertEqual(result["state"], "error")
                self.assertIn(stage, result["message"])
                self.assertNotIn("do-not-echo", str(result))
        self.assertEqual((self.media.renames, self.media.formats), (0, 0))
        self.assertFalse(os.listdir(self.records))

    def test_hardware_uses_device_not_hub_or_storage_nub(self):
        disk = {"BSD Name": "disk8", "IORegistryEntryID": 23}
        def wrap(kind, child, **props):
            return {"IOObjectClass": kind, "idVendor": 8, "idProduct": 9, **props,
                    "IORegistryEntryChildren": [child]}
        nub = wrap("IOUSBMassStorageDriverNub", disk)
        driver = wrap("IOUSBMassStorageInterfaceNub", nub, kUSBSerialNumberString="OTHER")
        device = wrap("IOUSBHostDevice", wrap("IOUSBHostInterface", driver))
        root = wrap("IOUSBHostDevice", device, kUSBSerialNumberString="HUBSERIAL")
        self.assertEqual(w.usb_hash([root], "disk8", 23), "")
        device["USB Serial Number"] = "A91XYZ123"
        self.assertEqual(w.usb_hash([root, device], "disk8", 23), w.sha(b"A91XYZ123"))
        self.assertEqual(w.usb_hash([root], "disk7", 23), "")
        self.assertEqual(w.usb_hash([root], "disk8", 24), "")
        device["USB Serial Number"] = "00000000"
        self.assertEqual(w.usb_hash([root], "disk8", 23), "")

    def test_supplier_initialize_once_and_release_at_zero_quota(self):
        before = self.writable_blank()
        code = "ONE-" + "-".join(["123F"] * 8)
        session = self.do("redeem", code=code)
        self.assertEqual(session, {"state": "approved", "batchLabel": "测试供应商", "remaining": "1", "limit": "1"})
        scan = self.do("scan")
        self.assertEqual(scan["initialize"], "yes")
        self.assertEqual(scan["label"], self.original.name)
        self.assertNotIn(code, str(scan))
        with self.assertRaises(w.Stop):
            self.do("blank", stamp=scan["stamp"])
        self.assertEqual(self.media.formats, 0)
        status = self.do("blank", stamp=scan["stamp"], initialize="yes")
        self.assertEqual(status["profile"], w.PROFILE)
        self.assertEqual(status["remaining"], "0")
        self.assertEqual(self.media.formats, 1)
        self.assertNotEqual(status["volume"], before.volume)
        self.assertEqual(self.gateway.request["hardwareHash"], before.hardware_hash)
        self.assertEqual(self.gateway.request["profile"], w.PROFILE)
        self.assertEqual(self.gateway.request["volumeUUID"], status["volume"])
        self.assertEqual((self.final / w.INF).read_bytes(),
                         b"[autorun]\r\nicon=ONE.ico,0\r\nlabel=The One\r\n")
        self.assertTrue((self.final / w.ICO).is_file())
        self.assertEqual(len(list(self.records.iterdir())), 1)
        self.assertNotIn("123F" * 8, next(self.records.iterdir()).read_text())
        self.media.replug()
        same = self.media.drive
        self.media.drive = replace(same, hardware_hash="")
        with self.assertRaisesRegex(w.Stop, "硬件标识"):
            self.do("scan")
        self.media.drive = replace(same, hardware_hash="e" * 64)
        with self.assertRaisesRegex(w.Stop, "硬件标识"):
            self.do("scan")
        self.media.drive = same
        result = self.step("verify")
        self.assertEqual((result["state"], result["remaining"], result["profile"]), ("done", "0", w.PROFILE))
        self.assertEqual(self.media.formats, 1)

    def test_expiry_and_no_remaining_and_no_server_support_block_format(self):
        self.writable_blank()
        self.do("redeem", code="a" * 32)
        scan = self.do("scan")
        self.gateway.batch["remaining"] = 0
        with self.assertRaisesRegex(w.Stop, "额度"):
            self.do("blank", stamp=scan["stamp"], initialize="yes")
        self.assertEqual(self.do("scan")["remaining"], "0")
        self.gateway.batch["remaining"] = 1
        self.gateway.profile = None
        with self.assertRaisesRegex(w.Stop, "新版"):
            self.do("blank", stamp=scan["stamp"], initialize="yes")
        self.gateway.status = "expired"
        with self.assertRaises(w.AuthRequired):
            self.do("blank", stamp=scan["stamp"], initialize="yes")
        self.assertEqual(self.media.formats, 0)
        self.assertEqual(self.media.renames, 0)
        self.assertEqual(os.listdir(self.records), [])

    def test_invalid_code_never_reuses_active_admin(self):
        with self.assertRaisesRegex(w.Stop, "兑换码"):
            self.do("redeem", code="not valid")
        with self.assertRaises(w.Stop):
            self.do("scan")
        self.assertFalse(any(action == "redeem" for action, body in self.gateway.calls))

    def test_unknown_content_inside_system_directory_preserved(self):
        self.writable_blank()
        scan = self.do("scan")
        path = self.original / ".Spotlight-V100" / "Store-V2" / str(uuid.uuid4()).upper()
        path.mkdir(parents=True)
        (path / "journals.live").mkdir()
        (path / "dbStr-2.map.offsets.shadow").write_bytes(b"index")
        self.assertEqual(self.do("scan")["initialize"], "yes")
        keep = path / "family.jpg"
        keep.write_bytes(b"important file")
        with self.assertRaises(w.Stop):
            self.do("blank", stamp=scan["stamp"], initialize="yes")
        self.assertEqual(self.media.formats, 0)
        self.assertEqual(keep.read_bytes(), b"important file")

    def test_interruption_after_initialize_does_not_repeat_format(self):
        self.writable_blank()
        scan = self.do("scan")
        with patch.object(self.media, "rename", side_effect=w.Stop("interruption")):
            with self.assertRaisesRegex(w.Stop, "interruption"):
                self.do("blank", stamp=scan["stamp"], initialize="yes")
        self.assertEqual(self.media.formats, 1)
        self.authorize()
        resumed = self.do("scan")
        self.assertEqual(resumed["initialize"], "no")
        with self.assertRaises(w.Stop):
            self.do("blank", stamp=resumed["stamp"], initialize="yes")
        self.assertEqual(self.step("blank")["state"], "replug")
        self.assertEqual(self.media.formats, 1)

    def test_label_conflict_does_not_leave_failed_initialization_record(self):
        self.writable_blank()
        scan = self.do("scan")
        with patch.object(self.media, "check_initialize", side_effect=w.Stop("collision")):
            with self.assertRaisesRegex(w.Stop, "collision"):
                self.do("blank", stamp=scan["stamp"], initialize="yes")
        self.assertFalse(os.listdir(self.records))
        self.assertEqual(self.media.formats, 0)
        self.assertEqual(self.do("scan")["initialize"], "yes")

    def test_same_hardware_required_during_format(self):
        self.writable_blank()
        init = self.media.initialize
        def swap(d, tmp):
            self.media.drive = replace(init(d, tmp), hardware_hash="b" * 64)
            return self.media.drive
        scan = self.do("scan")
        with patch.object(self.media, "initialize", swap):
            with self.assertRaisesRegex(w.Stop, "原设备"):
                self.do("blank", stamp=scan["stamp"], initialize="yes")
        self.assertEqual(self.media.renames, 0)
        self.assertIsNone(self.gateway.request)

    def test_no_serial_no_auto_format_no_forged_confirmation(self):
        scan = self.do("scan")
        self.assertEqual(scan["initialize"], "no")
        with self.assertRaises(w.Stop):
            self.do("blank", stamp=scan["stamp"], initialize="yes")
        self.step("blank")
        self.assertEqual(self.media.formats, 0)
        self.assertNotIn("hardwareHash", self.gateway.request)
        self.assertEqual(self.gateway.request["profile"], w.PROFILE)

    def test_old_receipt_resumed_without_profile_or_renaming(self):
        self.gateway.timeout = "reserve"
        with self.assertRaises(w.Stop):
            self.step("blank")
        receipt = next(self.records.iterdir())
        r = json.loads(receipt.read_text())
        r.pop("profile")
        receipt.write_bytes(w.encode(r))
        self.gateway.request.pop("profile")
        for name in (w.ICO, w.INF):
            (self.final / name).unlink()
        old = self.final.with_name("ONE")
        os.rename(self.final, old)
        self.media.drive = replace(self.media.drive, mount=str(old))
        self.authorize()
        resumed = self.step("resume")
        self.assertEqual(resumed["profile"], "")
        self.assertNotIn("profile", self.gateway.request)
        self.media.replug()
        self.assertEqual(self.step("verify")["state"], "done")
        self.assertEqual(self.media.formats, 0)

    def test_zero_quota_supplier_can_resume_lost_reservation_only_under_same_code(self):
        self.do("redeem", code="a" * 32)
        self.gateway.timeout = "reserve"
        with self.assertRaisesRegex(w.Stop, "network"):
            self.step("blank")
        old = dict(self.gateway.request)
        self.do("redeem", code="b" * 32)
        with self.assertRaisesRegex(w.Stop, "原制盘码"):
            self.do("scan")
        self.authorize()
        with self.assertRaisesRegex(w.Stop, "原制盘码"):
            self.do("scan")
        result = self.do("redeem", code="a" * 32)
        self.assertEqual(result["remaining"], "0")
        self.assertEqual(self.step("resume")["state"], "replug")
        self.assertEqual(self.gateway.request, old)
        self.media.replug()
        self.assertEqual(self.step("verify")["state"], "done")

    def test_supplier_cannot_take_over_unfinished_admin_or_other_supplier(self):
        with patch.object(self.media, "set_icon", side_effect=w.Stop("pause")):
            with self.assertRaisesRegex(w.Stop, "pause"):
                self.step("blank")
        self.assertIsNone(self.gateway.request)
        self.do("redeem", code="f" * 32)
        with self.assertRaisesRegex(w.Stop, "原制盘码"):
            self.do("resume", stamp=w.stamp(self.media.drive))
        self.assertIsNone(self.gateway.request)
        self.authorize()
        self.assertEqual(self.step("resume")["state"], "replug")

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
