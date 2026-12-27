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
import zlib
from types import SimpleNamespace

import worker as w

PAYLOAD = None
if len(sys.argv) > 1 and sys.argv[1] == "--payload":
    PAYLOAD = Path(sys.argv[2])
    w.PROOF_TOOL = PAYLOAD.parent / "MacOS" / "PendingProof"
    del sys.argv[1:3]


# Synthetic Ed25519 vector. The packaged tests must run the signed helper.
SEED = bytes(range(32))
PUBLIC = bytes.fromhex("03a107bff3ce10be1d70dd18e74bc09967e4d6309ba50d5f1ddc8664125531b8")


def pending_record(digest):
    def encode(raw):
        return w.base64.urlsafe_b64encode(raw).decode().rstrip("=")

    return dict(version=1, privateKeyRaw=encode(SEED), publicKeyRaw=encode(PUBLIC),
                ticketHash=encode(bytes.fromhex(digest)))


# Empty directory AppleDouble collected on a disposable FAT32 image, provenance zeroed.
MARKER = zlib.decompress(w.base64.b64decode(
    "eNrt1zEKwjAUBuCXgogI3XSS8k7QwRt4ABG0g2sMKZbGpKRV8CYewzN5kZpqUXARV/k/+EnykzdkDA2mQ4qIllLxasNb7nUd"
    "jULmRPE1rOEc34hEQl8tsmz93HUTdAkZf1wR736i3CGVVWV0Wnl30lZapUlEBAAAAAAAAPAT0echyfZFzV7X7uiV5tz5kgvba"
    "NsUzkpjzmx03vDOSFt2/+C/e/+rnlHStne2yCRL"))


def master():
    if PAYLOAD is not None:
        return w.load_master(PAYLOAD)
    return "0.4.35", {w.APP: {"Contents": {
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

    def initialize(self, d, temporary, validate):
        assert self.drive == d
        with w.mounted(d) as directory:
            validate(directory)
        self.formats += 1
        new = Path(d.mount).with_name(temporary)
        # A simulated format presents an empty root. Preserve the entire old
        # directory in this test's isolated temporary tree for assertions.
        os.rename(d.mount, Path(d.mount).with_name("former-" + str(self.formats)))
        new.mkdir()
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
        self.drive = replace(self.drive, connection=w.sha(self.drive.connection.encode()), whole="disk9")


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
        self.reissue = None
        self.format_required = True

    def __call__(self, action, body, auth=None):
        self.calls.append((action, body))
        if action == "redeem":
            self.secrets.append(body["sessionSecret"])
            self.status = "approved"
            self.batch = {"batchId": str(uuid.UUID(hex=body["code"].replace("-", "")[-32:])),
                          "label": "测试供应商", "remaining": 0 if self.request else 1, "limit": 1}
            if self.reissue:
                self.batch.update(reissueSerial=self.reissue)
            return {"pairId": "f" * 24, "status": self.status, **self.batch}
        if action == "pair":
            self.batch = {}
            self.secrets.append(body["sessionSecret"])
            return {"pairId": "f" * 24, "displayCode": "012345"}
        if action == "status":
            assert body["pairId"] == "f" * 24 and body["sessionSecret"] == self.secrets[-1]
            assert set(body) <= {"pairId", "sessionSecret", "preflight", "hardwareHash", "volumeUUID",
                                 "sourceVolumeUUID", "reissueDeviceId", "reissueDigest"}
            if "preflight" in body:
                assert body["preflight"] == w.PROFILE
                assert body["hardwareHash"] and w.valid_uuid(body["sourceVolumeUUID"])
            return {"status": self.status, "profile": self.profile,
                    "formatRequired": self.format_required, **self.batch}
        assert auth == self.secrets[-1]
        if action == "inspection":
            assert body == dict(self.request, serial=self.serial)
            if self.timeout == action:
                self.timeout = None
                raise w.Stop("network")
            return {"serial": self.serial, "status": "reserved"}
        if action == "reserve":
            assert set(body) <= {"requestId", "volumeUUID", "sourceVolumeUUID", "digest", "version", "hardwareHash", "profile"}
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
        if PAYLOAD is None:
            proof = patch.object(w, "pending_key_matches", lambda a, b: (a, b) == (SEED, PUBLIC))
            proof.start()
            self.addCleanup(proof.stop)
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
        self.writable_blank()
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
        args = {k: scan[k] for k in ("initialize", "protectedIndex", "reissueSerial") if k in scan}
        return self.do(expected, stamp=scan["stamp"], **args)

    def activated(self):
        """Simulate a released, activated .36 disk on its original station."""
        self.do("redeem", code="d" * 32)
        old = self.step("blank")
        self.media.replug()
        self.assertEqual(self.step("verify")["state"], "done")
        receipt = self.records / (old["volume"] + ".json")
        r = json.loads(receipt.read_bytes())
        del r["sourceVolumeUUID"]  # The old supplier release had no format requirement.
        receipt.write_bytes(w.encode(r))
        self.credential = self.final / ".one" / w.CREDENTIAL
        self.credential.write_bytes(w.encode(dict(version=1, serverBaseUrl="https://" + w.HOST,
            deviceId="dev_one_123", volumeUUID=old["volume"], privateKeyRaw=w.random_token(),
            publicKeyRaw=w.random_token())))
        self.code = "ONE-R-" + "-".join(["AB34"] * 8)
        self.gateway = Fake()
        self.gateway.reissue = old["serial"]
        self.gateway.serial = "ONE-USB-F261227-0002"
        return receipt, r

    def reissue(self):
        self.session = w.Session(self.ledger, self.media, master(), self.gateway)
        return self.do("redeem", code=self.code.lower())

    def test_reissue_marker_must_match_credential_and_confirmation(self):
        _, original = self.activated()
        self.reissue()
        marker = self.credential.with_name("._" + w.CREDENTIAL)
        marker.write_bytes(MARKER[:-1] + b"x")
        with self.assertRaises(w.Stop):
            self.do("scan")
        marker.write_bytes(MARKER)
        scan = self.do("scan")
        self.assertEqual(scan["state"], "blank")
        marker.write_bytes(MARKER[:155] + b"changed!" + MARKER[163:])
        with self.assertRaises(w.Stop):
            self.do("blank", stamp=scan["stamp"], initialize="yes", reissueSerial=original["serial"])
        self.assertEqual(self.media.formats, 1)
        self.assertTrue(self.credential.exists() and marker.exists())

    def test_activated_reissue_only_with_exact_confirmation_and_dual_preflight(self):
        receipt, old = self.activated()
        original = receipt.read_bytes()
        credential = json.loads(self.credential.read_bytes())
        with self.assertRaisesRegex(w.Stop, "已经激活"):
            self.do("scan")  # Still authorized with the original supplier code.
        approval = self.reissue()
        self.assertEqual(self.gateway.calls[-1][1]["code"], self.code)
        scan = self.do("scan")
        self.assertEqual((scan["state"], scan["initialize"]), ("blank", "yes"))
        for args in ({}, {"initialize": "yes"}, {"initialize": "yes", "reissueSerial": self.gateway.serial},
                     {"reissueSerial": old["serial"]}):
            with self.assertRaises(w.Stop):
                self.do("blank", stamp=scan["stamp"], **args)
        self.assertEqual(self.media.formats, 1)
        self.assertEqual(len(self.gateway.calls), 1)
        result = self.step("blank")
        self.assertEqual(result["state"], "replug")
        self.assertEqual(self.media.formats, 2)
        self.assertNotEqual(result["volume"], old["volumeUUID"])
        self.assertEqual(result["serial"], self.gateway.serial)
        self.assertFalse(self.credential.exists())
        self.media.replug()
        done = self.step("verify")
        self.assertEqual(done["state"], "done")
        self.assertEqual(receipt.read_bytes(), original)
        new = json.loads((self.records / (result["volume"] + ".json")).read_bytes())
        before, after = [body for name, body in self.gateway.calls if name == "status" and "preflight" in body]
        self.assertEqual(before["reissueDeviceId"], credential["deviceId"])
        self.assertEqual(before["reissueDigest"], old["digest"])
        self.assertNotIn("volumeUUID", before)
        for body in (before, after, self.gateway.request, new):
            self.assertEqual(body["sourceVolumeUUID"], old["volumeUUID"])
            self.assertEqual(body["hardwareHash"], old["hardwareHash"])
            if body is not before:
                self.assertEqual(body["volumeUUID"], result["volume"])
                self.assertNotIn("reissueDeviceId", body)
                self.assertNotIn("reissueDigest", body)
        for reply in (approval, scan, result, done):
            self.assertEqual(reply["reissueSerial"], old["serial"])
            for secret in (credential["deviceId"], old["digest"], old["hardwareHash"], new["digest"], self.code):
                self.assertNotIn(secret, str(reply))
        for key in ("privateKeyRaw", "publicKeyRaw"):
            self.assertNotIn(credential[key], str([self.gateway.calls, approval, scan, result, done, new]))
        self.assertEqual(self.do("scan")["state"], "finished")
        with self.assertRaises(w.Stop):
            self.do("blank", stamp=w.stamp(self.media.drive), initialize="yes", reissueSerial=old["serial"])
        self.authorize()
        with self.assertRaises(w.Stop):
            self.do("scan")
        self.assertEqual(self.media.formats, 2)

    def test_reissue_refuses_wrong_grant_disk_receipt_hardware_or_mismatched_credentials(self):
        receipt, old = self.activated()
        with self.assertRaises(w.Stop):
            self.session = w.Session(self.ledger, self.media, master(), self.gateway)
            self.do("redeem", code="d" * 32)  # A supplier code cannot silently become a reissue.
        self.gateway.reissue = None
        with self.assertRaises(w.Stop):
            self.reissue()
        self.gateway.reissue = self.gateway.serial
        self.reissue()
        with self.assertRaises(w.Stop):
            self.do("scan")
        self.gateway.reissue = old["serial"]
        self.reissue()
        d = self.media.drive
        for wrong in (replace(d, hardware_hash="a" * 64), replace(d, volume=str(uuid.uuid4()).upper())):
            self.media.drive = wrong
            with self.assertRaises(w.Stop):
                self.do("scan")
        self.media.drive = d
        receipt.rename(receipt.with_suffix(".save"))
        with self.assertRaises(w.Stop):
            self.do("scan")
        receipt.with_suffix(".save").rename(receipt)
        dot = self.credential.parent
        for file in (dot / w.TICKET, dot / w.MEDIA, self.final / w.EXE, self.credential):
            data = file.read_bytes()
            file.write_bytes(b'{}')
            with self.assertRaises(w.Stop):
                self.do("scan")
            file.write_bytes(data)
        for directory in (dot, self.final, self.final / w.APP):
            extra = directory / "private.txt"
            extra.write_bytes(b"personal")
            with self.assertRaises(w.Stop):
                self.do("scan")
            extra.unlink()
        scan = self.do("scan")
        self.credential.write_bytes(w.encode({**json.loads(self.credential.read_bytes()), "deviceId": "other"}))
        with self.assertRaises(w.Stop):
            self.do("blank", stamp=scan["stamp"], initialize="yes", reissueSerial=old["serial"])
        self.assertEqual(self.media.formats, 1)
        self.assertFalse(any(a == "status" for a, _ in self.gateway.calls))

    def test_reissue_preflight_refusal_and_recovery_across_both_boundaries(self):
        receipt, old = self.activated()
        self.reissue()
        self.gateway.format_required = False
        with self.assertRaises(w.Stop):
            self.step("blank")
        self.assertTrue(self.credential.exists())
        self.assertEqual(self.media.formats, 1)
        self.gateway.format_required = True
        def offline_second_preflight(action, body, auth=None):
            if action == "status" and "volumeUUID" in body:
                raise w.Stop("network")
            return self.gateway(action, body, auth)
        self.session.send = offline_second_preflight
        with self.assertRaisesRegex(w.Stop, "network"):
            self.step("blank")
        self.assertEqual(self.media.formats, 2)
        self.assertIsNone(self.gateway.request)
        self.authorize()
        with self.assertRaises(w.Stop):
            self.do("scan")
        self.reissue()
        prepared = self.media.drive
        for wrong in (replace(prepared, hardware_hash="a" * 64),
                      replace(prepared, volume=str(uuid.uuid4()).upper())):
            self.media.drive = wrong
            with self.assertRaises(w.Stop):
                self.do("scan")
        self.media.drive = prepared
        self.assertEqual(self.do("scan")["initialize"], "no")
        self.gateway.timeout = "reserve"
        with self.assertRaisesRegex(w.Stop, "network"):
            self.step("blank")
        self.assertEqual(self.reissue()["remaining"], "0")
        self.assertEqual(self.step("resume")["state"], "replug")
        self.media.replug()
        self.assertEqual(self.step("verify")["state"], "done")
        self.assertEqual(self.media.formats, 2)
        self.assertEqual(json.loads(receipt.read_bytes()), old)

    def test_reissue_final_check_after_server_verification_blocks_new_user_data(self):
        receipt, old = self.activated()
        self.reissue()
        extra = self.final / "personal.pdf"
        def changed(d, temporary, validate):
            extra.write_bytes(b"personal")
            return w.MacUSB.initialize(self.media, d, temporary, validate)
        with patch.object(self.media, "initialize", changed), patch.object(w, "run") as system:
            with self.assertRaises(w.BeforeErase):
                self.step("blank")
            self.assertTrue(all(call.args[0] == "/usr/bin/codesign" for call in system.call_args_list))
        self.assertEqual(extra.read_bytes(), b"personal")
        self.assertEqual(list(self.records.iterdir()), [receipt])
        self.assertIsNone(self.gateway.request)
        self.assertTrue(self.credential.exists())
        self.assertEqual(self.media.formats, 1)
        self.assertEqual(json.loads(receipt.read_bytes()), old)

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

    def test_macos_metadata_cleared_only_after_confirmation_and_nonempty_trash_protected(self):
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
        self.assertEqual(self.do("scan")["initialize"], "yes")
        self.assertEqual((self.original / ".DS_Store").read_bytes(), ds)
        self.step("blank")
        self.assertFalse((self.final / ".DS_Store").exists())
        self.assertFalse((self.final / ".Trashes/501").exists())

    def test_paired_empty_trash_only_never_unlinks_on_scan_or_verify(self):
        self.step("blank")
        self.media.replug()
        trash = self.final / ".Trashes"
        trash.mkdir()
        sidecar = trash / "._501"
        sidecar.write_bytes(MARKER)
        with self.assertRaises(w.Stop):
            self.step("verify")
        user = trash / "501"
        user.mkdir()
        for path in (sidecar, self.final / "._.Trashes"):
            path.write_bytes(MARKER[:-1] + b"X")
            with self.assertRaises(w.Stop):
                self.step("verify")
            path.write_bytes(MARKER[:155] + b"anything" + MARKER[163:])
        hidden = user / ".keep"
        hidden.write_bytes(b"important")
        with self.assertRaises(w.Stop):
            self.step("verify")
        self.assertEqual(hidden.read_bytes(), b"important")
        self.assertNotIn("release", [a for a, _ in self.gateway.calls])
        hidden.unlink()
        self.assertEqual(self.step("verify")["state"], "done")
        self.assertTrue(user.is_dir() and sidecar.is_file())

    def test_trash_picker_only_offers_empty_cleanup_on_written_replugged_media(self):
        self.step("blank")
        (self.final / ".Trashes").mkdir()
        with self.denied_open({".Trashes"}):
            def request(action):
                return w.respond(self.session, w.encode(dict(action=action, stamp=w.stamp(self.media.drive))))

            self.assertNotIn("trashCanClean", request("eject"))
            self.media.replug()
            result = request("verify")
            self.assertEqual((result["state"], result["trashCanClean"], result["volume"], result["trashDevice"]),
                             ("trashAccess", "yes", self.media.drive.volume, str(self.final.stat().st_dev)))
            self.assertNotIn("release", [a for a, _ in self.gateway.calls])
            (self.final / ".one" / w.CREDENTIAL).write_bytes(b"real")
            self.assertEqual(request("verify")["state"], "error")
        self.assertTrue((self.final / ".Trashes").is_dir())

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

    def early_open(self, replug=True):
        self.step("blank")
        if replug:
            self.media.replug()
        path = self.final / ".one" / w.PENDING
        path.write_bytes(w.encode(pending_record(self.gateway.request["digest"])))
        return path

    def recovery_fields(self):
        reply = self.do("scan")
        self.assertEqual(reply["state"], "recovery")
        self.assertEqual(reply["serial"], self.gateway.serial)
        self.assertNotIn("privateKeyRaw", str(reply))
        return {k: reply[k] for k in ("stamp", "recoveryId")}

    def test_early_open_needs_confirmation_same_batch_no_new_reservation_at_zero(self):
        code = "a" * 32
        self.do("redeem", code=code)
        pending = self.early_open(replug=False)
        with self.assertRaises(w.Stop):
            self.do("scan")
        self.media.replug()
        self.do("redeem", code="b" * 32)
        with self.assertRaises(w.Stop):
            self.do("scan")
        self.do("redeem", code=code)
        first = self.recovery_fields()
        with self.assertRaises(w.Stop):
            self.do("verify", stamp=first["stamp"])
        with self.assertRaises(w.Stop):
            self.do("recover", **first)
        self.assertTrue(pending.exists())
        self.assertNotIn("inspection", [a for a, _ in self.gateway.calls])
        last = self.recovery_fields()
        self.assertNotEqual(first, last)
        result = self.do("recover", **last)
        self.assertEqual((result["state"], result["remaining"], result["serial"]),
                         ("done", "0", self.gateway.serial))
        self.assertFalse(pending.exists())
        self.assertEqual(self.media.formats, 1)
        self.assertEqual([a for a, _ in self.gateway.calls if a in ("reserve", "inspection", "release")],
                         ["reserve", "inspection", "release"])
        self.assertNotIn(pending_record("")["privateKeyRaw"], str(self.gateway.calls))
        self.assertNotIn(pending_record("")["privateKeyRaw"], next(self.records.iterdir()).read_text())

    def test_no_clean_if_pending_is_invalid_unpaired_or_activated(self):
        pending = self.early_open()
        raw = pending.read_bytes()
        record = w.parse(raw)
        for change in ({"version": True}, {"extra": "data"}, {"privateKeyRaw": record["publicKeyRaw"]},
                       {"ticketHash": record["publicKeyRaw"]}, {"publicKeyRaw": "/" * 43}):
            invalid = w.encode({**record, **change})
            pending.write_bytes(invalid)
            with self.assertRaises(w.Stop):
                self.do("scan")
            self.assertEqual(pending.read_bytes(), invalid)
        pending.write_bytes(raw)
        for name in ("unknown", w.CREDENTIAL):
            extra = pending.with_name(name)
            extra.write_bytes(b"leave-intact")
            with self.assertRaises(w.Stop):
                self.do("scan")
            self.assertEqual(extra.read_bytes(), b"leave-intact")
            extra.unlink()
        self.assertEqual(pending.read_bytes(), raw)
        self.assertNotIn("inspection", [a for a, _ in self.gateway.calls])
        pending.unlink()
        self.step("verify")
        pending.write_bytes(raw)
        with self.assertRaises(w.Stop):
            self.do("scan")
        self.assertTrue(pending.exists())

    def test_same_size_corruption_blocks_recovery_and_release(self):
        pending = self.early_open()
        for key, component in ((w.EXE, "Windows"), (w.PATHS[1], "Mac")):
            binary = self.final / key
            raw = binary.read_bytes()
            binary.write_bytes(bytes(b ^ 1 for b in raw[:12]) + raw[12:])
            with self.assertRaisesRegex(w.Stop, component + ".*隔离"):
                self.do("scan")
            reply = w.respond(self.session, w.encode({"action": "scan"}))
            self.assertEqual((reply["state"], reply["serial"]), ("error", self.gateway.serial))
            binary.write_bytes(raw)
        self.assertTrue(pending.exists())
        self.assertFalse(any(a in ("inspection", "release") for a, _ in self.gateway.calls))

    def test_recovery_refuses_wrong_token_expiry_swaps_and_confirmation_replays(self):
        pending = self.early_open()
        fields = self.recovery_fields()
        with self.assertRaises(w.Stop):
            self.do("recover", stamp=fields["stamp"], recoveryId="wrong")
        with self.assertRaises(w.Stop):
            self.do("recover", **fields)
        fields = self.recovery_fields()
        self.media.replug()
        with self.assertRaises(w.Stop):
            self.do("recover", **fields)
        fields = self.recovery_fields()
        self.gateway.status = "expired"
        with self.assertRaises(w.AuthRequired):
            self.do("recover", **fields)
        self.assertTrue(pending.exists())
        self.assertNotIn("inspection", [a for a, _ in self.gateway.calls])

    def test_recovery_revalidates_media_record_and_service_before_deleting(self):
        pending = self.early_open()
        original = self.media.drive
        raw = pending.read_bytes()
        credential = pending.with_name(w.CREDENTIAL)

        def intercept(action, body, auth=None):
            result = self.gateway(action, body, auth)
            if action == "inspection":
                change(result)
            return result

        self.session.send = intercept
        for change in (lambda r: r.update(status="ready"),
                       lambda r: r.update(serial="ONE-USB-F261227-0002"),
                       lambda r: pending.write_bytes(raw + b" "),
                       lambda r: credential.write_bytes(b"real"),
                       lambda r: self.media.replug()):
            fields = self.recovery_fields()
            with self.assertRaises(w.Stop):
                self.do("recover", **fields)
            self.assertTrue(pending.exists())
            if credential.exists():
                self.assertEqual(credential.read_bytes(), b"real")
                credential.unlink()
            self.media.drive = original
            pending.write_bytes(raw)
        self.assertNotIn("release", [a for a, _ in self.gateway.calls])

    def test_mac_pending_marker_is_checked_at_scan_and_commit_and_never_unlinked_separately(self):
        pending = self.early_open()
        marker = pending.with_name("._" + w.PENDING)
        marker.write_bytes(MARKER[:-1] + b"x")
        with self.assertRaises(w.Stop):
            self.do("scan")
        marker.write_bytes(MARKER)
        fields = self.recovery_fields()
        marker.write_bytes(MARKER[:155] + b"changed!" + MARKER[163:])
        with self.assertRaises(w.Stop):
            self.do("recover", **fields)
        self.assertTrue(pending.exists() and marker.exists())
        original = os.unlink
        removed = []

        def mac_fat_unlink(name, **kwargs):
            removed.append(name)
            original(name, **kwargs)
            if name == w.PENDING:
                original(marker)  # Native FAT driver also takes its own AppleDouble.

        with patch.object(w.os, "unlink", mac_fat_unlink):
            self.assertEqual(self.do("recover", **self.recovery_fields())["state"], "done")
        self.assertEqual(removed, [w.PENDING])
        marker.write_bytes(MARKER)
        with self.assertRaises(w.Stop):
            self.do("scan")
        self.assertTrue(marker.exists())

    def test_recovery_network_loss_before_and_after_removal(self):
        pending = self.early_open()
        for step in ("inspection", "release"):
            self.gateway.timeout = step
            with self.assertRaisesRegex(w.Stop, "network"):
                self.do("recover", **self.recovery_fields())
            self.assertEqual(pending.exists(), step == "inspection")
        self.authorize()
        self.assertEqual(self.step("verify")["state"], "done")
        self.assertEqual(self.media.formats, 1)
        self.assertEqual(sum(a == "reserve" for a, _ in self.gateway.calls), 1)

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
        if self.media.drive.hardware_hash:
            return self.media.drive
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
            self.assertEqual(result, {"state": "probe", "initialize": "yes", "protectedIndex": "yes",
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

    def test_protected_index_explicit_erase_dual_preflight_and_replug(self):
        disk = self.writable_blank()
        self.do("redeem", code="d" * 32)
        index = self.original / ".Spotlight-V100"
        index.mkdir()
        (index / "VolumeConfiguration.plist").write_bytes(b"untouched")
        (self.original / ".fseventsd").mkdir()
        with self.denied_open({".Spotlight-V100", ".fseventsd"}):
            info = self.do("scan")
            self.assertEqual((info["state"], info["initialize"], info["protectedIndex"]), ("blank", "yes", "yes"))
            with self.assertRaisesRegex(w.Stop, "制作方式"):
                self.do("blank", stamp=info["stamp"], initialize="yes")
            self.assertIsNone(self.gateway.request)
            self.assertFalse(os.listdir(self.records))
            self.gateway.profile = None
            with self.assertRaisesRegex(w.Stop, "新版"):
                self.step("blank")
            self.assertEqual(self.media.renames, 0)
            self.gateway.profile = w.PROFILE
            status = self.step("blank")
            self.assertEqual(status["state"], "replug")
            first, second = [q for a, q in self.gateway.calls if a == "status" and "preflight" in q][-2:]
            self.assertNotIn("volumeUUID", first)
            for record in (first, second, self.gateway.request):
                self.assertEqual((record["hardwareHash"], record["sourceVolumeUUID"]), (disk.hardware_hash, disk.volume))
            self.assertNotEqual(disk.volume, second["volumeUUID"])
            self.assertEqual(second["volumeUUID"], self.gateway.request["volumeUUID"])
            self.media.replug()
            self.assertEqual(self.step("verify")["state"], "done")
            self.assertEqual(self.media.formats, 1)
        self.assertFalse((self.final / index.name).exists())
        self.assertEqual(os.listdir(self.records), [status["volume"] + ".json"])

    def test_deep_index_access_changes_never_switch_confirmed_mode(self):
        self.writable_blank()
        (self.original / ".Spotlight-V100" / "Store-V2").mkdir(parents=True)
        info = self.do("scan")
        self.assertEqual(info["initialize"], "yes")
        with self.denied_open({"Store-V2"}):
            with self.assertRaisesRegex(w.Stop, "制作方式"):
                self.do("blank", stamp=info["stamp"], initialize="yes")
            info = self.do("scan")
            self.assertEqual((info["initialize"], info["protectedIndex"]), ("yes", "yes"))
        with self.assertRaisesRegex(w.Stop, "制作方式"):
            self.do("blank", stamp=info["stamp"], initialize="yes", protectedIndex="yes")
        self.assertEqual((self.media.renames, self.media.formats), (0, 0))
        self.assertFalse(os.listdir(self.records))

    def test_index_denial_at_last_gate_does_not_leave_a_false_erase_intent(self):
        disk = self.writable_blank()
        info = self.do("scan")
        intent = self.records / ("init-" + disk.hardware_hash + ".json")

        def last_gate(d, temporary, validate):
            self.assertTrue(intent.exists())
            (self.original / ".Spotlight-V100").mkdir()
            with self.denied_open({".Spotlight-V100"}):
                return w.MacUSB.initialize(self.media, d, temporary, validate)

        with patch.object(self.media, "initialize", last_gate), patch.object(w, "run") as system:
            with self.assertRaises(w.BeforeErase):
                self.do("blank", stamp=info["stamp"], initialize="yes")
            system.assert_not_called()
        self.assertFalse(intent.exists())
        with self.denied_open({".Spotlight-V100"}):
            self.assertEqual(self.do("scan")["protectedIndex"], "yes")
        self.assertEqual((self.media.renames, self.media.formats), (0, 0))

        # Even an apparently unchanged UUID must retain an uncertain intent.
        info = self.do("scan")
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
                self.assertEqual(result["state"], "trashAccess" if name == ".Trashes" else "error")
                self.assertNotIn("trashCanClean", result)
                if name == ".Trashes":
                    probe = w.respond(w.Session(self.ledger, self.media, master(), self.gateway),
                                      w.encode({"action": "probe"}))
                    self.assertEqual(probe["state"], "trashAccess")
                    self.assertNotIn("trashCanClean", probe)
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

    def test_interruption_before_pin_resumes_only_our_randomly_named_new_volume(self):
        initialize = self.media.initialize
        def interrupt(*args):
            initialize(*args)
            raise w.Stop("interrupted")
        with patch.object(self.media, "initialize", interrupt), self.assertRaisesRegex(w.Stop, "interrupted"):
            self.step("blank")
        self.authorize()
        target = self.media.drive
        self.final.mkdir()
        self.media.drive = replace(target, mount=str(self.final))
        with self.assertRaisesRegex(w.Stop, "未能确认"):
            self.do("scan")
        self.final.rmdir()
        self.media.drive = target
        self.assertEqual(self.do("scan")["initialize"], "no")
        self.gateway.format_required = False
        with self.assertRaisesRegex(w.Stop, "新版"):
            self.step("blank")
        self.assertIsNone(self.gateway.request)
        self.assertEqual(os.listdir(target.mount), [])
        self.assertEqual(json.loads(next(self.records.iterdir()).read_bytes())["preparedVolume"], target.volume)
        self.gateway.format_required = True
        self.assertEqual(self.step("blank")["state"], "replug")
        self.assertEqual(self.media.formats, 1)

    def test_unchanged_uuid_never_repeats_format_or_allows_reservation(self):
        initialize = self.media.initialize
        def unchanged(d, temporary, validate):
            self.media.drive = replace(initialize(d, temporary, validate), volume=d.volume)
            return self.media.drive
        with patch.object(self.media, "initialize", unchanged), self.assertRaisesRegex(w.Stop, "新卷标识"):
            self.step("blank")
        self.authorize()
        with self.assertRaisesRegex(w.Stop, "未能确认"):
            self.do("scan")
        self.assertEqual(self.media.formats, 1)
        self.assertIsNone(self.gateway.request)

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
        def swap(d, tmp, validate):
            self.media.drive = replace(init(d, tmp, validate), hardware_hash="b" * 64)
            return self.media.drive
        scan = self.do("scan")
        with patch.object(self.media, "initialize", swap):
            with self.assertRaisesRegex(w.Stop, "原设备"):
                self.do("blank", stamp=scan["stamp"], initialize="yes")
        self.assertEqual(self.media.renames, 0)
        self.assertIsNone(self.gateway.request)

    def test_no_serial_or_unsupported_disk_never_downgrades_to_unformatted_writes(self):
        good = self.media.drive
        for change in (dict(hardware_hash=""), dict(fat32=False), dict(mbr=False), dict(partition_bytes=1024)):
            self.media.drive = replace(good, **change)
            with self.assertRaises(w.Stop):
                self.do("scan")
            with self.assertRaises(w.Stop):
                self.do("blank", stamp=w.stamp(self.media.drive), initialize="yes")
        self.assertEqual(self.media.formats, 0)
        self.assertIsNone(self.gateway.request)

    def test_old_receipt_resumed_without_profile_or_renaming(self):
        self.gateway.timeout = "reserve"
        with self.assertRaises(w.Stop):
            self.step("blank")
        receipt = next(self.records.iterdir())
        r = json.loads(receipt.read_text())
        for key in ("profile", "hardwareHash", "sourceVolumeUUID"):
            r.pop(key)
            self.gateway.request.pop(key)
        receipt.write_bytes(w.encode(r))
        for name in (w.ICO, w.INF):
            (self.final / name).unlink()
        old = self.final.with_name("ONE")
        os.rename(self.final, old)
        self.media.drive = replace(self.media.drive, mount=str(old), hardware_hash="")
        self.authorize()
        resumed = self.step("resume")
        self.assertEqual(resumed["profile"], "")
        self.assertNotIn("profile", self.gateway.request)
        self.media.replug()
        self.assertEqual(self.step("verify")["state"], "done")
        self.assertEqual(self.media.formats, 1)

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
