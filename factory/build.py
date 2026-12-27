#!/usr/bin/python3
"""Verify released launchers and package the private, standalone Mac workstation."""
import argparse
import base64
import io
import json
from pathlib import Path
import plistlib
import re
import shutil
import subprocess
import struct
import tempfile
import zipfile

import worker

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
NAME = "ONE 制作器"
BUILD = "0.4.39"


def run(*args):
    subprocess.run(args, cwd=ROOT, check=True)


def package_payload(source, version, temp, resources):
    envelope = source / "stable.json"
    run("node", "scripts/verify-runtime-update.mjs", "--manifest", envelope)
    manifest = json.loads(base64.urlsafe_b64decode(json.loads(envelope.read_bytes())["payload"] + "==="))
    names = {"macos": f"one-macos-{version}.zip", "windows": f"one-windows-{version}.exe"}
    blobs = {}
    for record in manifest["artifacts"]:
        platform = record["platform"]
        name = names[platform]
        raw = (source / name).read_bytes()
        if (record["version"] != version or worker.sha(raw) != record["sha256"]
                or record["url"] != "https://theone.aiarrival.cn/runtime-updates/" + name):
            raise ValueError("母版和已签名版本不一致")
        blobs[platform] = raw
    ico = (ROOT / "launcher/windows/ONE.ico").read_bytes()
    count = struct.unpack_from("<H", ico, 4)[0]
    if not count:
        raise ValueError("Windows 图标为空")
    for i in range(count):
        size, start = struct.unpack_from("<II", ico, 14 + 16 * i)
        if not size or start + size > len(ico) or ico[start:start + size] not in blobs["windows"]:
            raise ValueError("Windows 启动器内嵌图标与资源不符")
    # No arbitrary extraction or extra members. These are data, not nested runnable apps.
    data = {worker.EXE: blobs["windows"], worker.ICO: ico, worker.INF: worker.AUTORUN}
    with zipfile.ZipFile(io.BytesIO(blobs["macos"])) as archive:
        for entry in archive.infolist():
            if entry.is_dir():
                continue
            dest = entry.filename.replace("ONE.app/", worker.APP + "/", 1)
            if dest not in worker.PATHS or dest in data or not 0 < entry.file_size < worker.LIMIT:
                raise ValueError("母版包含多余的文件")
            raw = archive.read(entry)
            path = temp / dest
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(raw)
            if path.name == "ONE":
                path.chmod(0o755)
            data[dest] = raw
    run("/usr/bin/codesign", "--verify", "--deep", "--strict", temp / worker.APP)
    if plistlib.loads(data[worker.PATHS[0]])["CFBundleShortVersionString"] != version:
        raise ValueError("Mac 启动器版本不符")
    for index, name in enumerate(worker.PATHS):
        (resources / f"part{index}.dat").write_bytes(data[name])
    (resources / "ONE.icns").write_bytes(data[worker.PATHS[2]])
    (resources / "Payload.json").write_bytes(worker.encode(
        {"version": version, "files": {k: worker.sha(v) for k, v in data.items()}}))
    worker.load_master(resources)


def build(version, destination, temp):
    app = temp / (NAME + ".app")
    executable = app / "Contents/MacOS"
    executable.mkdir(parents=True)
    resources = app / "Contents/Resources"
    resources.mkdir()
    package_payload(ROOT / "output" / ("one-runtime-" + version), version, temp, resources)
    shutil.copyfile(HERE / "worker.py", resources / "worker.py")
    info = {
        "CFBundleDisplayName": NAME, "CFBundleName": NAME, "CFBundleExecutable": "Factory",
        "CFBundleIdentifier": "cn.aiarrival.one.factory",
        "CFBundleShortVersionString": BUILD, "CFBundleVersion": BUILD, "ONELauncherVersion": version,
        "CFBundlePackageType": "APPL", "CFBundleIconFile": "ONE.icns",
        "LSMinimumSystemVersion": "13.0", "LSMultipleInstancesProhibited": True,
        "NSHighResolutionCapable": True,
        "NSRemovableVolumesUsageDescription": "制作 ONE Key 需要检测目标盘，确认后格式化新盘或指定的返工盘，并写入启动器、图标及专属凭证。"
    }
    (app / "Contents/Info.plist").write_bytes(plistlib.dumps(info))
    swift = [HERE / "Factory.swift", HERE / "TrashCleanup.swift"]
    run("/usr/bin/swiftc", "-D", "FACTORY_TESTS", "-parse-as-library",
        *swift, HERE / "FactoryTests.swift", "-o", temp / "confirmation-tests")
    run(temp / "confirmation-tests")
    run("/usr/bin/swiftc", "-parse-as-library", HERE / "TrashCleanup.swift",
        HERE / "TrashCleanupTests.swift", "-o", temp / "trash-tests")
    run(temp / "trash-tests")
    for name, files in (("Factory", swift), ("PendingProof", [HERE / "PendingProof.swift"])):
        slices = []
        for arch in ("arm64", "x86_64"):
            target = temp / (name + "-" + arch)
            run("/usr/bin/swiftc", "-O", "-parse-as-library", "-target", arch + "-apple-macosx13.0",
                *files, "-o", target)
            slices.append(target)
        run("/usr/bin/lipo", "-create", *slices, "-output", executable / name)
        for arch in ("arm64", "x86_64"):
            run("/usr/bin/lipo", executable / name, "-verify_arch", arch)
    run("/usr/bin/codesign", "--force", "--sign", "-", "--timestamp=none", executable / "PendingProof")
    run("/usr/bin/codesign", "--force", "--sign", "-", "--timestamp=none", app)
    run("/usr/bin/codesign", "--verify", "--strict", "--deep", app)
    run("/usr/bin/codesign", "--verify", "--strict", executable / "PendingProof")
    # Check the actual payload structure with fake media, never touching diskutil or the network.
    run("/usr/bin/python3", "-B", HERE / "test_worker.py", "--payload", resources)
    # Boot only the local IPC worker under a disposable HOME. Immediate EOF
    # prevents pairing and drive discovery even on a connected workstation.
    home = temp / "home"
    (home / "Library/Application Support").mkdir(parents=True)
    hello = subprocess.run(["/usr/bin/python3", "-I", "-B", resources / "worker.py"],
                           input=b"", capture_output=True, timeout=30,
                           env={"PATH": "/usr/bin:/bin:/usr/sbin:/sbin", "HOME": str(home.resolve()),
                                "LC_ALL": "en_US.UTF-8"}, check=True)
    if json.loads(hello.stdout) != {"state": "hello"}:
        raise RuntimeError("制作器启动检查未通过")
    if destination:
        if destination.exists() or destination.is_symlink():
            raise FileExistsError(destination)
        app.rename(destination)
        print(destination)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--version", default="0.4.35")
    parser.add_argument("--check", action="store_true", help="只验证打包流程，不保留制作器")
    parser.add_argument("--destination", type=Path, help="创建新的 .app 路径，不覆盖原件")
    args = parser.parse_args()
    if args.destination and (args.check or args.destination.suffix != ".app"):
        parser.error("--destination 需要新 .app 路径，不能与 --check 同用")
    if not re.fullmatch("[0-9]+[.][0-9]+[.][0-9]+", args.version):
        parser.error("版本格式不正确")
    if not args.check and tuple(map(int, args.version.split("."))) < (0, 4, 34):
        parser.error("旧母版仅限 --check")
    out = ROOT / "output" / ("one-factory-" + BUILD)
    destination = None if args.check else (args.destination or out / (NAME + ".app"))
    if destination:
        destination = destination.absolute()
        out = destination.parent
        if str(out.resolve()).startswith("/Volumes/"):
            parser.error("请将制作器保存在本机，不能直接打包至出货盘。")
        out.mkdir(parents=True, exist_ok=True)
        if destination.exists() or destination.is_symlink():
            parser.error("目标应用已存在。请先保留上一版，禁止原地覆盖。")
    # Desktop sync clients may attach Finder metadata while building. Sign in a
    # private local staging directory and publish only a complete verified app.
    with tempfile.TemporaryDirectory(prefix="one-factory-") as temp:
        build(args.version, destination, Path(temp))
