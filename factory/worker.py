#!/usr/bin/python3
"""ONE Factory — trusted Mac only. Framed private IPC, no console prompts or secrets in argv."""
import base64
import contextlib
import ctypes
import errno
import fcntl
import hashlib
import http.client
import json
import os
import plistlib
import re
import resource
import secrets
import ssl
import stat
import subprocess
import sys
import time
import uuid
from dataclasses import dataclass, asdict
from pathlib import Path

HOST = "theone.aiarrival.cn"
TICKET = "activation-ticket.json"
MEDIA = "media.json"
SERIAL = r"ONE-USB-F[0-9]{6}-[0-9]{4}"
APP = "ONE for Mac.app"
EXE = "ONE for Windows.exe"
ICNS = ".VolumeIcon.icns"
ICO = "ONE.ico"
INF = "autorun.inf"
AUTORUN = b"[autorun]\r\nicon=ONE.ico,0\r\nlabel=The One\r\n"
PROFILE = "the-one-v1"
LABEL = "The One"
# macOS may canonicalize FAT labels to uppercase on the next physical mount.
LABELS = (LABEL, LABEL.upper())
PATHS = (APP + "/Contents/Info.plist", APP + "/Contents/MacOS/ONE",
         APP + "/Contents/Resources/ONE.icns", APP + "/Contents/_CodeSignature/CodeResources", EXE, ICO, INF)
LIMIT = 64 * 1024 * 1024
DIR = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
FILE = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK


class Stop(Exception):
    pass


def require(ok, message):
    if not ok:
        raise Stop(message)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def parse(raw):
    def pairs(items):
        obj = dict(items)
        require(len(items) == len(obj), "JSON 有重名字段。")
        return obj

    try:
        return json.loads(raw.decode("utf-8"), object_pairs_hook=pairs)
    except (ValueError, UnicodeError, RecursionError):
        raise Stop("JSON 内容异常。") from None


def ticket_bytes(ticket):
    # 与发行脚本 JSON.stringify({version:1,ticket}) 逐字节相同。
    return json.dumps({"version": 1, "ticket": ticket}, separators=(",", ":")).encode("ascii")


def encode(obj):
    return (json.dumps(obj, separators=(",", ":"), sort_keys=True) + "\n").encode()


@contextlib.contextmanager
def opened(name, parent=None, flags=DIR):
    fd = os.open(name, flags, 0o600, dir_fd=parent)
    try:
        if parent is not None:
            require(os.fstat(parent).st_dev == os.fstat(fd).st_dev, "发现嵌套挂载点。")
        yield fd
    finally:
        os.close(fd)


def lock(fd):
    try:
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        raise Stop("已有制作器正在工作，请关闭另一个窗口。") from None


def owner(fd, private=False):
    meta = os.fstat(fd)
    require(meta.st_uid == os.getuid() and not meta.st_mode & (0o077 if private else 0o022),
            "本机回执需要存放在仅当前用户可访问的目录中。")


def read(folder, name, limit=4096, private=False):
    with opened(name, folder, FILE) as fd:
        st = os.fstat(fd)
        require(stat.S_ISREG(st.st_mode) and st.st_nlink == 1 and 0 < st.st_size <= limit,
                "文件类型、链接数或大小异常。")
        if private:
            owner(fd, True)
        with os.fdopen(fd, "rb", closefd=False) as stream:
            raw = stream.read(limit + 1)
        require(len(raw) == st.st_size and os.fstat(fd).st_mtime_ns == st.st_mtime_ns,
                "读取中检测到文件变化。")
        return raw


def flush_folder(fd):
    try:
        os.fsync(fd)
    except OSError as exc:
        if exc.errno not in (errno.EINVAL, errno.ENOTSUP, errno.EBADF):
            raise
        os.sync()


def create(folder, name, raw, executable=False):
    with opened(name, folder, os.O_CREAT | os.O_EXCL | os.O_WRONLY | os.O_NOFOLLOW) as fd:
        data = memoryview(raw)
        while data:
            n = os.write(fd, data)
            require(n > 0, "文件未写完，先保留这只盘排查。")
            data = data[n:]
        if executable and not os.fstat(fd).st_mode & 0o111:
            os.fchmod(fd, 0o755)
        os.fsync(fd)
        if hasattr(fcntl, "F_FULLFSYNC"):
            try:
                fcntl.fcntl(fd, fcntl.F_FULLFSYNC)
            except OSError as exc:
                if exc.errno not in (errno.EINVAL, errno.ENOTSUP, errno.ENOTTY):
                    raise
    flush_folder(folder)
    require(read(folder, name, len(raw)) == raw, "写入后回读不一致，隔离此盘。")


def valid_uuid(value):
    return isinstance(value, str) and re.fullmatch(
        r"[A-F0-9]{8}-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{12}", value
    ) and uuid.UUID(value).int != 0


@dataclass(frozen=True)
class Drive:
    whole: str
    mount: str
    volume: str
    physical_bytes: int
    partition_bytes: int
    connection: str
    fsid: int
    hardware_hash: str = ""
    fat32: bool = False
    mbr: bool = False


def run(*args):
    result = subprocess.run(args, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                            stderr=subprocess.DEVNULL, check=False, timeout=25,
                            env={"PATH": "/usr/bin:/bin:/usr/sbin:/sbin", "LC_ALL": "C"})
    require(result.returncode == 0, "系统检查或弹出失败。检查实际挂载状态，勿强拔。")
    return result.stdout


def disk(*args):
    return plistlib.loads(run("/usr/sbin/diskutil", *args))


def validate_info(whole, physical, part):
    require(physical.get("DeviceIdentifier") == whole and physical.get("WholeDisk") is True
            and physical.get("BusProtocol") == "USB" and physical.get("Internal") is False
            and physical.get("Removable") is True and physical.get("Writable") is True,
            "仅支持可写、可移除的外接 USB 盘。")
    require(part.get("DeviceIdentifier") == whole + "s1" and part.get("ParentWholeDisk") == whole
            and part.get("Content") in {"DOS_FAT_16", "DOS_FAT_32", "Windows_FAT_16", "Windows_FAT_32"}
            and part.get("FilesystemType", "msdos").lower() == "msdos"
            and part.get("WritableVolume") is True, "仅支持可写 FAT16 / FAT32 单分区。")
    label = part.get("VolumeName")
    mount = part.get("MountPoint")
    if not label and mount in {"/Volumes/NO NAME", "/Volumes/UNTITLED", "/Volumes/Untitled"}:
        label = os.path.basename(mount)
    require(isinstance(label, str) and label and "/" not in label and label not in (".", "..")
            and part.get("MountPoint") == "/Volumes/" + label
            and not re.search(r"[\x00-\x1f\x7f]", label), "卷名或挂载点异常，请检查是否存在同名盘。")
    require(label.strip().upper() != "ESD-USB", "检测到系统安装盘，请换一只空白盘。")
    require(valid_uuid(part.get("VolumeUUID", "").upper()) and
            0 < part.get("IOKitSize", 0) <= physical.get("IOKitSize", 0), "卷 UUID 或容量异常。")


class NoDrive(Stop):
    pass


def usb_hash(entries, whole, media_id):
    # A USB hub can also have a serial number. Match the immediate USB device
    # above THIS IOMedia and never infer identity from port, vendor or hub.
    found = set()

    def walk(node, serial=""):
        # Storage interface/driver nubs may re-export vendor/product IDs
        # without serials. Only a device boundary can replace the parent ID.
        if node.get("IOObjectClass") == "IOUSBHostDevice":
            serial = node.get("USB Serial Number") or node.get("kUSBSerialNumberString") or ""
        if node.get("BSD Name") == whole and node.get("IORegistryEntryID") == media_id:
            found.add(serial.strip() if isinstance(serial, str) else "")
        for child in node.get("IORegistryEntryChildren", []):
            walk(child, serial)

    for root in entries:
        walk(root)
    if len(found) != 1:
        return ""
    value = found.pop()
    if not (4 <= len(value) <= 256 and value.isprintable() and len(set(value)) > 1):
        return ""
    if value.lower() in {"none", "unknown", "serial", "12345678", "123456789", "0123456789"}:
        return ""
    return sha(value.encode())


def can_initialize(d):
    # Never repartition, never format unknown devices or tiny FAT16 volumes.
    return bool(d.hardware_hash and d.fat32 and d.mbr and d.partition_bytes >= 128 * 1024 * 1024)


class MacUSB:
    def preflight(self):
        try:
            run("/usr/bin/xcrun", "-f", "SetFile")
            run("/usr/bin/xcrun", "-f", "GetFileInfo")
        except Stop:
            raise Stop("请安装 Mac 命令行工具后再打开制作器。") from None

    def rename(self, drive):
        if os.path.basename(drive.mount) not in LABELS:
            self.available_label(drive)
            still_same(self, drive)
            run("/usr/sbin/diskutil", "renameVolume", drive.mount, LABEL)
        return self.scan()

    def available_label(self, drive):
        for label in LABELS:
            path = "/Volumes/" + label
            require(not os.path.lexists(path) or os.path.samefile(path, drive.mount),
                    "已有名为 The One 的卷或目录，请先移除冲突。")

    def check_initialize(self, drive, temporary):
        require(can_initialize(drive) and re.fullmatch(r"ONE[0-9A-F]{8}", temporary),
                "当前盘不支持自动初始化。")
        self.available_label(drive)
        require(not os.path.lexists("/Volumes/" + temporary), "临时卷名冲突，请先检查挂载点。")

    def initialize(self, drive, temporary):
        self.check_initialize(drive, temporary)
        # Address only the confirmed mounted partition. Never erase a whole
        # disk, resolve a potentially duplicated UUID, force unmount or elevate.
        still_same(self, drive)
        with mounted(drive) as folder:
            check_format_root(folder)
        run("/usr/sbin/diskutil", "eraseVolume", "FAT32", temporary, drive.mount)
        return self.scan()

    def scan(self):
        require(sys.platform == "darwin", "本工具仅支持 macOS。")
        listing = disk("list", "-plist", "external", "physical")
        names = listing.get("WholeDisks", [])
        if not names:
            raise NoDrive("请插入一只空白 U 盘。")
        require(len(names) == 1 and re.fullmatch(r"disk[1-9][0-9]*", names[0]),
                "请只连接一只外置实体盘。")
        whole = names[0]
        require(listing.get("AllDisks") == [whole, whole + "s1"], "请使用单分区 USB 盘。")
        physical = disk("info", "-plist", whole)
        part = disk("info", "-plist", whole + "s1")
        if not part.get("MountPoint"):
            raise NoDrive("请等待 U 盘挂载。")
        validate_info(whole, physical, part)
        mount = part["MountPoint"]
        require(os.path.ismount(mount) and not os.path.islink(mount), "挂载点异常。")
        fsid = os.stat(mount).st_dev
        dev = os.stat("/dev/" + whole + "s1")
        require(stat.S_ISBLK(dev.st_mode) and fsid == dev.st_rdev, "挂载的设备与分区不符。")
        # IOMedia 的注册号按设备接入周期生成，重新 mount 同一次连接不能代替拔插。
        entries = plistlib.loads(run("/usr/sbin/ioreg", "-a", "-r", "-c", "IOMedia", "-d", "1"))
        ids = {item.get("IORegistryEntryID") for item in entries if item.get("BSD Name") == whole}
        require(len(ids) == 1 and all(type(i) is int and i > 0 for i in ids), "无法识别物理连接。")
        boot = run("/usr/sbin/sysctl", "-n", "kern.bootsessionuuid").strip()
        require(valid_uuid(boot.decode().upper()), "无法识别系统启动会话。")
        media_id = ids.pop()
        connection = sha(boot + b"/" + str(media_id).encode())
        usb = plistlib.loads(run("/usr/sbin/ioreg", "-a", "-r", "-c", "IOUSBHostDevice", "-l", "-w", "0"))
        hardware = usb_hash(usb, whole, media_id)
        return Drive(whole, mount, part["VolumeUUID"].upper(), physical["IOKitSize"],
                     part["IOKitSize"], connection, fsid, hardware, part["Content"].endswith("_32"),
                     physical.get("Content") == "FDisk_partition_scheme")

    def hide(self, dot):
        # 在 Darwin 上直接对已打开目录设置 UF_HIDDEN。FAT 上另核对本次创建时生成的元数据。
        # 文件系统不支持隐藏标志时，仍以文件检查和资格完整性为准。
        try:
            set_flags = ctypes.CDLL(None, use_errno=True).fchflags
            set_flags.argtypes = (ctypes.c_int, ctypes.c_uint)
            set_flags.restype = ctypes.c_int
            flags = os.fstat(dot).st_flags | stat.UF_HIDDEN
            return set_flags(dot, flags) == 0 and bool(os.fstat(dot).st_flags & stat.UF_HIDDEN)
        except (OSError, AttributeError):
            return False

    def set_icon(self, drive):
        for name in (ICNS, ICO, INF):
            path = os.path.join(drive.mount, name)
            if os.path.exists(path):
                run("/usr/bin/chflags", "hidden", path)
        run("/usr/bin/xcrun", "SetFile", "-a", "C", drive.mount)
        run("/bin/sync")

    def check_icon(self, drive):
        attrs = run("/usr/bin/xcrun", "GetFileInfo", "-a", drive.mount).strip()
        require(b"C" in attrs, "Mac 卷图标标记缺失，暂停放行。")

    def signature(self, drive):
        run("/usr/bin/codesign", "--verify", "--deep", "--strict", drive.mount + "/" + APP)

    def eject(self, drive):
        run("/usr/sbin/diskutil", "eject", drive.whole)


def check_root(folder, allowed):
    others = set(os.listdir(folder)) - allowed
    # 仅跳过系统保留的根目录元数据，不在此处寻找或写入任何业务文件。
    for name in others & {".fseventsd", ".Spotlight-V100", "System Volume Information"}:
        with opened(name, folder):
            pass
        others.remove(name)
    for name in others & {".Trashes", "$RECYCLE.BIN"}:
        with opened(name, folder) as sub:
            for uid in os.listdir(sub):
                # Finder can create an empty per-user trash folder on insertion.
                require(name == ".Trashes" and re.fullmatch(r"[0-9]{1,10}", uid), "废纸篓不为空，隔离此盘。")
                with opened(uid, sub) as trash:
                    require(not os.listdir(trash), "废纸篓不为空，隔离此盘。")
        others.remove(name)
    if ".DS_Store" in others:
        require(read(folder, ".DS_Store", 4 * 1024 * 1024).startswith(b"\x00\x00\x00\x01Bud1"),
                "Finder 元数据异常。")
        others.remove(".DS_Store")
    for name in others & ({"._."} | {"._" + part for part in (ICNS, ICO, INF) if part in allowed}):
        data = read(folder, name, 64 * 1024)
        require(len(data) >= 38 and data.startswith(b"\x00\x05\x16\x07\x00\x02\x00\x00"),
                "卷图标的 AppleDouble 信息异常。")
        others.remove(name)
    require(not others, "发现已有文件，未覆盖。请保留原盘，换一只空白盘。")


def check_format_root(folder):
    # Stricter than the non-destructive, write-only path. An empty root with
    # unrecognized files inside a system directory must not be auto-formatted.
    check_root(folder, set())
    patterns = {
        "System Volume Information": r"(?:IndexerVolumeGuid|WPSettings\.dat)",
        ".fseventsd": r"(?:fseventsd-uuid|[0-9a-fA-F]{8,32}|no_log)",
        ".Spotlight-V100": r"(?:VolumeConfiguration\.plist|Store-V[12]|\.store\.db|\.Spotlight-V100)",
    }
    for name in set(os.listdir(folder)) & patterns.keys():
        with opened(name, folder) as meta:
            for item in os.listdir(meta):
                require(re.fullmatch(patterns[name], item), "系统目录内有未知内容，未格式化。请检查原盘。")
                if item in ("Store-V1", "Store-V2"):
                    with opened(item, meta) as store:
                        for identifier in os.listdir(store):
                            require(valid_uuid(identifier.upper()), "索引目录异常，未格式化。")
                            with opened(identifier, store) as index:
                                check_index(index)
                else:
                    require(stat.S_ISREG(os.stat(item, dir_fd=meta, follow_symlinks=False).st_mode),
                            "系统目录中有未知子目录，未格式化。")
    space = os.fstatvfs(folder)
    require(0 <= (space.f_blocks - space.f_bfree) * space.f_frsize <= 16 * 1024 * 1024,
            "当前盘使用量超出空白盘范围，未格式化。请检查原盘。")


def check_index(index):
    for item in os.listdir(index):
        if re.fullmatch(r"journals\.[a-z_]+", item):
            with opened(item, index) as journals:
                require(not os.listdir(journals), "索引仍在写入，未格式化。请稍后重新检查。")
            continue
        require(re.fullmatch(
            r"(?:\.?store\.db(?:[-.]\w+)*|journal(?:Exclusion|Attr\.\d+)|"
            r"dbStr-\d+\.map(?:\.\w+)*|(?:live\.)?\d+\.(?:shadowIndex|index|directoryStoreFile|"
            r"ivf-vector-indexes)[A-Za-z0-9_.-]*|reverseDirectoryStore(?:\.shadow|\.updates)?|"
            r"store\.updates|psid\.db|tmp\.[\w.]+|[A-Za-z0-9]+\.(?:created|modified)|"
            r"indexState|store_generation|shutdown_time)", item)
            and stat.S_ISREG(os.stat(item, dir_fd=index, follow_symlinks=False).st_mode),
            "索引中有未识别的项目，未格式化。请检查原盘。")


def still_same(media, drive):
    require(media.scan() == drive, "盘或连接状态发生变化，已停止。")


def clean_new_metadata(folder, name):
    # Only for the files just created by this run in an inspected, blank slot.
    # macOS may add an AppleDouble sidecar even on mkdir and open(O_EXCL).
    require(name in {".one", TICKET, MEDIA, ICNS} | {part for path in PATHS for part in path.split("/")},
            "未授权的元数据路径。")
    sidecar = "._" + name
    if sidecar not in os.listdir(folder):
        return
    raw = read(folder, sidecar, 65536)
    require(len(raw) >= 38 and raw.startswith(b"\x00\x05\x16\x07\x00\x02\x00\x00"),
            "新建文件的 AppleDouble 元数据异常。")
    os.unlink(sidecar, dir_fd=folder)
    flush_folder(folder)


def random_token():
    return base64.urlsafe_b64encode(secrets.token_bytes(32)).decode().rstrip("=")


class AuthRequired(Stop):
    pass


def post(action, body, secret=None):
    headers = {"Content-Type": "application/json"}
    if secret is not None:
        require(re.fullmatch(r"[A-Za-z0-9_-]{43}", secret), "授权无效，请重新授权。")
        headers["Authorization"] = "Bearer " + secret
    conn = http.client.HTTPSConnection(HOST, timeout=12, context=ssl.create_default_context())
    try:
        conn.request("POST", "/api/factory/" + action, encode(body), headers)
        res = conn.getresponse()
        if res.status in (401, 403):
            if action == "redeem":
                raise AuthRequired("兑换码无效或已停用，请联系发码人核对。")
            raise AuthRequired("授权已失效。重新授权后插入原盘，可接着完成。")
        require(200 <= res.status < 300 or 400 <= res.status < 500, "服务暂时不可用，请稍后重试。")
        raw = res.read(4097)
        require(0 < len(raw) <= 4096, "服务器回执长度异常。")
        result = parse(raw)
        require(isinstance(result, dict), "服务器回执异常。")
        if res.status >= 400:
            # Only pre-defined copy goes to the UI. Never echo any request data.
            if result.get("code") == "LIMIT":
                raise AuthRequired("本次授权已用满，请重新授权。")
            if result.get("code") == "HARDWARE":
                raise Stop("这只 USB 盘已有制盘记录。请勿重复制作，联系管理员核对原编号。")
            if result.get("code") == "QUOTA":
                raise Stop("兑换码额度已用完。仍可复检已领号的盘。制作新盘请更换兑换码。")
            if action == "redeem" and res.status not in (429,):
                raise AuthRequired("兑换码无效或已停用，请核对后重新输入。")
            if res.status == 409:
                raise Stop("服务端记录与本次制作冲突，请保留原盘并核对设备编号。")
            if res.status == 429:
                raise Stop("操作过于频繁或工位额度已用完，请稍后重试或重新授权。")
            raise Stop("服务端未接受这次申请，请核对制作器版本和工位授权。")
        return result
    except (OSError, http.client.HTTPException):
        raise Stop("暂时连不上 ONE 服务，请检查网络再重试。") from None
    finally:
        conn.close()


def load_master(resources):
    with opened(resources) as folder:
        manifest = parse(read(folder, "Payload.json"))
        version = manifest["version"]
        require(re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", version)
                and set(manifest["files"]) == set(PATHS), "内置母版信息异常。")
        tree = {}
        for i, path in enumerate(PATHS):
            raw = read(folder, f"part{i}.dat", LIMIT)
            require(sha(raw) == manifest["files"][path] and (path != INF or raw == AUTORUN),
                "母版校验失败，请更换制作器。")
            node = tree
            *parts, leaf = path.split("/")
            for part in parts:
                node = node.setdefault(part, {})
            node[leaf] = raw
            if leaf == "ONE.icns":
                tree[ICNS] = raw
        return version, tree


def check_or_add(folder, name, raw, write):
    if name not in os.listdir(folder):
        require(write, "复检缺少文件，先保留这只盘排查。")
        require("._" + name not in os.listdir(folder), "存在未知元数据，已停止。")
        create(folder, name, raw, executable=name == "ONE")
        clean_new_metadata(folder, name)
    else:
        require(read(folder, name, len(raw)) == raw, "发现不匹配的文件，已停止。原内容不会被覆盖。")
    if name == "ONE":
        require(os.stat(name, dir_fd=folder, follow_symlinks=False).st_mode & 0o111,
                "Mac 启动器没有可执行权限。")


def ensure_dir(folder, name):
    require("._" + name not in os.listdir(folder), "存在未知目录元数据，已停止。")
    os.mkdir(name, 0o700, dir_fd=folder)
    flush_folder(folder)
    clean_new_metadata(folder, name)


def files(folder, tree, write=False, root=True):
    if root:
        check_root(folder, set(tree) | {".one"})
    else:
        require(set(os.listdir(folder)) <= set(tree), "Mac 启动器内有未知文件。")
    for name, expected in tree.items():
        if isinstance(expected, dict):
            if name not in os.listdir(folder):
                require(write, "Mac 启动器不完整。")
                ensure_dir(folder, name)
            with opened(name, folder) as sub:
                files(sub, expected, write, False)
        else:
            check_or_add(folder, name, expected, write)


def validate_ticket(dot, receipt):
    require(set(os.listdir(dot)) <= {TICKET, MEDIA}, "设备目录有额外文件，请保留原盘排查。")
    raw = read(dot, TICKET)
    token = parse(raw).get("ticket", "")
    require(re.fullmatch(r"[A-Za-z0-9_-]{43}", token) and ticket_bytes(token) == raw
            and sha(token.encode()) == receipt["digest"], "盘上凭证与本机回执不一致。")


def binding(r):
    return encode({"version": 1, "serial": r["serial"], "volumeUUID": r["volumeUUID"]})


def complete_binding(dot, raw):
    # This runs only after an idempotent reserve, with the exact ticket, receipt
    # and serial validated. A power failure may leave a short media.json. Never
    # replace it. Only append missing bytes after checking every existing byte.
    if MEDIA in os.listdir(dot):
        flags = os.O_RDWR | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_APPEND
        with opened(MEDIA, dot, flags) as fd:
            meta = os.fstat(fd)
            require(stat.S_ISREG(meta.st_mode) and meta.st_nlink == 1 and meta.st_size <= len(raw)
                    and os.read(fd, len(raw) + 1) == raw[:meta.st_size],
                    "盘上的编号内容与预留编号不一致，已停止。")
            if meta.st_size < len(raw):
                suffix = raw[meta.st_size:]
                require(os.write(fd, suffix) == len(suffix), "编号尚未写完，请保留原盘后重试。")
                os.fsync(fd)
        flush_folder(dot)
    check_or_add(dot, MEDIA, raw, True)


def stamp(drive):
    return sha(encode(asdict(drive)))


@contextlib.contextmanager
def mounted(drive):
    with opened(drive.mount) as folder:
        require(os.fstat(folder).st_dev == drive.fsid, "目标盘在操作中发生变化。")
        yield folder


class Station:
    """The workstation stores only receipts. The random credential never leaves the target."""

    def __init__(self, ledger, media, gateway, version, tree, prewrite=None):
        self.prewrite = prewrite
        self.batch_id = None
        self.ledger = ledger
        self.media = media
        self.gateway = gateway
        self.version = version
        self.tree = tree

    def store(self, r, stage):
        r.update(stage=stage, updated=int(time.time()))
        tmp = str(uuid.uuid4()) + ".tmp"
        create(self.ledger, tmp, encode(r))
        os.replace(tmp, r["volumeUUID"] + ".json", src_dir_fd=self.ledger, dst_dir_fd=self.ledger)
        flush_folder(self.ledger)

    def receipt(self, d):
        name = d.volume + ".json"
        if name not in os.listdir(self.ledger):
            return None
        r = parse(read(self.ledger, name, private=True))
        require(r.get("batchId") == self.batch_id,
                "本机记录属于其他授权。请用原制盘码或原管理员重新授权后再继续。")
        require(r.get("profile") in (None, PROFILE) and
                os.path.basename(d.mount) in (LABELS if r.get("profile") else ("ONE",))
                and r["volumeUUID"] == d.volume
                and r["physical"] == d.physical_bytes and r["partition"] == d.partition_bytes
                and r["stage"] in {"starting", "copying", "reserved", "written", "ready"}
                and re.fullmatch(r"[a-f0-9]{64}", r["digest"])
                and str(uuid.UUID(r["requestId"])) == r["requestId"]
                and re.fullmatch(r"[a-f0-9]{64}", r["connection"])
                and (r["stage"] in {"starting", "copying"} or re.fullmatch(SERIAL, r["serial"])),
                "本机记录和当前盘不匹配，请插入原盘。")
        require(not r.get("hardwareHash") or r["hardwareHash"] == d.hardware_hash,
                "USB 硬件标识与制盘回执不一致，请重新插入原盘。")
        require(r["version"] == self.version, "请使用原版本制作器复检或恢复。")
        return r

    def pending(self, d):
        # Store an intent before calling diskutil. A crash after formatting must
        # never trigger a second erase when the operator resumes on this Mac.
        if not d.hardware_hash:
            return None
        path = "init-" + d.hardware_hash + ".json"
        if path not in os.listdir(self.ledger):
            return None
        plan = parse(read(self.ledger, path, private=True))
        require(plan.get("batchId") == self.batch_id,
                "这只盘在其他授权下开始初始化。请使用原制盘码或原管理员。")
        require(plan["hardwareHash"] == d.hardware_hash and plan["partition"] == d.partition_bytes
                and plan["physical"] == d.physical_bytes and valid_uuid(plan["volumeUUID"])
                and re.fullmatch(r"ONE[0-9A-F]{8}", plan["temporary"]),
                "空盘初始化记录不一致，请保留原盘核查。")
        return plan

    def should_initialize(self, d):
        plan = self.pending(d)
        if plan:
            require(can_initialize(d) and d.volume != plan["volumeUUID"] and
                    os.path.basename(d.mount) in (*LABELS, plan["temporary"]),
                    "上次初始化未能确认。未再次格式化，请保留原盘并核对本机记录。")
            return False
        return can_initialize(d)

    def inspect(self, expected=None):
        try:
            d = self.media.scan()
        except NoDrive:
            return {"state": "wait"}
        if expected:
            require(d.volume == expected, "请拔下其他盘，重新插入刚制作的那只 ONE。")
        r = self.receipt(d)
        with mounted(d) as folder:
            if r is None:
                require(not expected, "缺少本机回执，请回到原制作电脑。")
                check_root(folder, set())
                space = os.fstatvfs(folder)
                require(space.f_bavail * space.f_frsize >= len(self.tree[EXE]) +
                        len(self.tree[APP]["Contents"]["MacOS"]["ONE"]) + 4 * 1024 * 1024,
                        "盘上空间不足，请换容量更大的空白盘。")
                state = "blank"
                if self.should_initialize(d):
                    check_format_root(folder)
            elif r["stage"] == "starting" and ".one" not in os.listdir(folder):
                check_root(folder, set())
                state = "resume"
            else:
                with opened(".one", folder) as dot:
                    if r["stage"] != "starting" or os.listdir(dot):
                        validate_ticket(dot, r)
                state = {"written": "verify" if r["connection"] != d.connection else "eject",
                         "ready": "finished"}.get(r["stage"], "resume")
        still_same(self.media, d)
        return {"state": state, "label": os.path.basename(d.mount), "volume": d.volume,
                "initialize": "yes" if state == "blank" and self.should_initialize(d) else "no",
                "disk": d.whole, "capacity": f"{d.physical_bytes / 1e6:.0f} MB",
                "stamp": stamp(d), "serial": (r or {}).get("serial", "")}

    def start(self, d, initialize):
        require(initialize == self.should_initialize(d), "请重新检测并确认空盘初始化方式。")
        with mounted(d) as folder:
            check_root(folder, set())
            if initialize:
                check_format_root(folder)
        still_same(self.media, d)
        if initialize:
            temporary = "ONE" + secrets.token_hex(4).upper()
            self.media.check_initialize(d, temporary)
            create(self.ledger, "init-" + d.hardware_hash + ".json",
                   encode({"batchId": self.batch_id, "temporary": temporary,
                           "volumeUUID": d.volume, "hardwareHash": d.hardware_hash,
                           "physical": d.physical_bytes, "partition": d.partition_bytes}))
            fresh = self.media.initialize(d, temporary)
            require(fresh.volume != d.volume and can_initialize(fresh)
                    and os.path.basename(fresh.mount) == temporary
                    and (fresh.connection, fresh.whole, fresh.hardware_hash, fresh.physical_bytes, fresh.partition_bytes)
                    == (d.connection, d.whole, d.hardware_hash, d.physical_bytes, d.partition_bytes),
                    "初始化后无法确认原设备或新卷标识，请保留原盘核对。")
            require(not self.receipt(fresh), "新卷标识与本机已有记录重复。")
            d = fresh
            with mounted(d) as folder:
                check_root(folder, set())
            still_same(self.media, d)
        new = self.media.rename(d)
        require(os.path.basename(new.mount) in LABELS and
                (new.connection, new.volume, new.whole, new.physical_bytes, new.partition_bytes, new.hardware_hash) ==
                (d.connection, d.volume, d.whole, d.physical_bytes, d.partition_bytes, d.hardware_hash),
                "改名后卷信息改变，未写入。请检查目标盘后重试。")
        return new

    def prepare_ticket(self, folder, d, r):
        if r is None:
            check_root(folder, set())
            r = {"volumeUUID": d.volume, "requestId": str(uuid.uuid4()), "physical": d.physical_bytes,
                 "partition": d.partition_bytes, "version": self.version, "connection": d.connection,
                 "profile": PROFILE}
            if self.batch_id:
                r.update(batchId=self.batch_id)
            if d.hardware_hash:
                r.update(hardwareHash=d.hardware_hash)
        check_root(folder, {".one"})
        token = random_token()
        # No reservation until the ticket has survived readback. An empty interrupted
        # start may regenerate it. From "copying" onwards the digest must never change.
        if ".one" not in os.listdir(folder):
            r.update(digest=sha(token.encode()))
            self.store(r, "starting")
            if self.pending(d):
                os.unlink("init-" + d.hardware_hash + ".json", dir_fd=self.ledger)
                flush_folder(self.ledger)
            ensure_dir(folder, ".one")
        with opened(".one", folder) as dot:
            if not os.listdir(dot):
                r.update(digest=sha(token.encode()))
                self.store(r, "starting")
                self.media.hide(dot)
                clean_new_metadata(folder, ".one")
                check_or_add(dot, TICKET, ticket_bytes(token), True)
            validate_ticket(dot, r)
            require(MEDIA not in os.listdir(dot), "新盘已包含设备信息，已停止。")
        self.store(r, "copying")
        return r

    def payload(self, r):
        if r.get("profile") == PROFILE:
            return self.tree
        # Older .34 receipts precede the Windows volume icon and the gift.
        return {k: v for k, v in self.tree.items() if k not in (ICO, INF)}

    def verify(self, folder, d, r):
        files(folder, self.payload(r))
        with opened(".one", folder) as dot:
            validate_ticket(dot, r)
            check_or_add(dot, MEDIA, binding(r), False)
        self.media.check_icon(d)
        self.media.signature(d)
        still_same(self.media, d)

    def reserve(self, r):
        reply = self.gateway("reserve", {key: r[key] for key in
                             ("requestId", "volumeUUID", "digest", "version", "profile", "hardwareHash") if key in r})
        require(reply.get("status") == "reserved" and re.fullmatch(SERIAL, reply.get("serial", "")) and
                reply["serial"] == r.get("serial", reply["serial"]), "未收到一致的预留编号，请检查原盘。")
        r.update(serial=reply["serial"])
        self.store(r, "reserved")

    def produce(self, d, r, initialize):
        if not r:
            d = self.start(d, initialize)
            if initialize and self.prewrite:
                # A random FAT ID could still collide with another issued
                # drive. Check the actual new UUID before writing any files.
                self.prewrite(d, False)
        with mounted(d) as folder:
            still_same(self.media, d)
            if not r or r["stage"] == "starting":
                r = self.prepare_ticket(folder, d, r)
            with opened(".one", folder) as dot:
                validate_ticket(dot, r)
                require(r["stage"] == "reserved" or MEDIA not in os.listdir(dot), "编号状态冲突，已停止。")
            files(folder, self.payload(r), write=True)
            still_same(self.media, d)
            self.media.set_icon(d)
            self.media.check_icon(d)
            self.media.signature(d)
            files(folder, self.payload(r))
            still_same(self.media, d)
            with opened(".one", folder) as dot:
                validate_ticket(dot, r)
                self.reserve(r)
                still_same(self.media, d)
                complete_binding(dot, binding(r))
            self.verify(folder, d, r)
            r.update(connection=d.connection)
            self.store(r, "written")
        return self.eject(d, r)

    def eject(self, d, r):
        still_same(self.media, d)
        self.media.eject(d)
        return {"state": "done" if r["stage"] == "ready" else "replug",
                "serial": r["serial"], "volume": d.volume, "profile": r.get("profile", "")}

    def process(self, action, confirmed, initialize=False):
        d = self.media.scan()
        require(stamp(d) == confirmed, "当前盘与确认的盘不同，请重新检查。")
        r = self.receipt(d)
        if action in ("blank", "resume"):
            require((not r and action == "blank") or (r and action == "resume" and
                    r["stage"] in ("starting", "copying", "reserved")), "请重新确认当前盘的状态。")
            require(not initialize or action == "blank", "恢复操作不能格式化。")
            return self.produce(d, r, initialize)
        require(r and r["stage"] in ("written", "ready"), "此盘没有已写入回执。")
        with mounted(d) as folder:
            self.verify(folder, d, r)
            if action == "verify":
                require(r["stage"] == "written" and d.connection != r["connection"],
                        "请安全弹出后拔下原盘，等 5 秒再插入。")
                reply = self.gateway("release", {key: r[key] for key in ("requestId", "volumeUUID", "digest", "serial")})
                require(reply.get("status") == "ready" and reply.get("serial") == r["serial"],
                        "未确认放行，请保留原盘并重试。")
                self.store(r, "ready")
                self.verify(folder, d, r)
            else:
                require((r["stage"], action) in (("written", "eject"), ("ready", "finished")), "请先复检。")
        return self.eject(d, r)


class Session:
    def __init__(self, ledger, media, master, send):
        self.send = send
        self.secret = None
        self.pair_id = None
        self.active = False
        self.batch = {}
        self.station = Station(ledger, media, self.gateway, *master, prewrite=self.preflight)

    def update_batch(self, response):
        label, limit, left = (response.get(k) for k in ("label", "limit", "remaining"))
        batch_id = response.get("batchId")
        require(isinstance(batch_id, str) and valid_uuid(batch_id.upper())
                and (self.station.batch_id is None or self.station.batch_id == batch_id)
                and isinstance(label, str) and label and not re.search(r"[\x00-\x1f\x7f]", label) and len(label) <= 120
                and type(limit) is int and type(left) is int and 0 <= left <= limit and limit > 0,
                "未能确认兑换码的额度，请重新授权。")
        self.station.batch_id = batch_id
        self.batch = {"batchLabel": label, "limit": str(limit), "remaining": str(left)}

    def gateway(self, action, body):
        response = self.send(action, body, self.secret)
        if self.batch:
            self.update_batch(response)
        return response

    def refresh(self, **extra):
        query = {"pairId": self.pair_id, "sessionSecret": self.secret, **extra}
        try:
            result = self.send("status", query)
        except AuthRequired:
            self.active = False
            raise
        state = result.get("status")
        require(state in ("pending", "approved", "expired"), "授权状态异常。")
        self.active = state == "approved"
        if self.active and self.batch:
            self.update_batch(result)
        return result

    def preflight(self, d, initialize):
        query = {"preflight": PROFILE}
        if d.hardware_hash:
            query["hardwareHash"] = d.hardware_hash
        if not initialize:
            query["volumeUUID"] = d.volume
        result = self.refresh(**query)
        if not self.active:
            raise AuthRequired("授权已过期，请重新授权后继续。")
        require(result.get("profile") == PROFILE, "服务尚未支持新版制作器，未写入启动器。")
        require(int(self.batch.get("remaining", "1")) > 0,
                "兑换码额度已用完。仍可复检已领号的盘。制作新盘请更换兑换码。")

    def command(self, req):
        action = req["action"]
        if action in ("pair", "redeem"):
            self.active = False
            self.batch = {}
            self.station.batch_id = None
            self.secret = random_token()
            self.pair_id = None
            if action == "redeem":
                code = re.sub(r"[-\s]", "", req.get("code", "")).upper()
                require(re.fullmatch(r"(?:ONE)?[A-F0-9]{32}", code), "请核对完整的制作兑换码。")
                response = self.send("redeem", {"sessionSecret": self.secret, "code": code[-32:]})
                require(response.get("status") == "approved"
                        and re.fullmatch("[A-Za-z0-9_-]{24}", response.get("pairId", "")),
                        "未能核实兑换授权，请重新输入。")
                self.update_batch(response)
                self.pair_id = response["pairId"]
                self.active = True
                return {"state": "approved", **self.batch}
            response = self.send("pair", {"sessionSecret": self.secret})
            require(re.fullmatch("[A-Za-z0-9_-]{24}", response["pairId"])
                    and re.fullmatch("[0-9]{6}", response["displayCode"]), "工位授权信息异常。")
            self.pair_id = response["pairId"]
            return {"state": "pair", "id": self.pair_id, "code": response["displayCode"]}
        require(self.pair_id and self.secret, "请先授权本机。")
        initialize = req.get("initialize") == "yes"
        if action == "blank":
            d = self.station.media.scan()
            require(stamp(d) == req["stamp"], "当前盘与确认的盘不同，请重新检查。")
            self.preflight(d, initialize)
        elif action in ("status", "resume", "verify"):
            result = self.refresh()
            if action == "status":
                return {"state": result["status"], **self.batch}
        if not self.active:
            raise AuthRequired("请先授权本机。")
        if action == "scan":
            return {**self.station.inspect(req.get("expected")), **self.batch}
        require(action in ("blank", "resume", "eject", "verify", "finished"), "操作不支持。")
        return {**self.station.process(action, req["stamp"], initialize), **self.batch}


def serve():
    os.umask(0o077)
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    for name in ("SSLKEYLOGFILE", "SSL_CERT_FILE", "SSL_CERT_DIR"):
        os.environ.pop(name, None)
    require(os.getuid() != 0, "请以普通用户身份使用。")
    root = Path.home() / "Library/Application Support/cn.aiarrival.one.factory"
    require(str(root) == os.path.realpath(root) and not str(root).startswith("/Volumes/"),
            "请使用本机用户的 Application Support 目录。")
    root.mkdir(mode=0o700, exist_ok=True)
    with opened(root) as ledger:
        owner(ledger, True)
        lock(ledger)
        media = MacUSB()
        media.preflight()
        session = Session(ledger, media, load_master(Path(__file__).resolve().parent), post)
        print('{"state":"hello"}', flush=True)
        for line in sys.stdin.buffer:
            try:
                response = session.command(parse(line))
            except AuthRequired as error:
                response = {"state": "auth", "message": str(error)}
            except Stop as error:
                response = {"state": "error", "message": str(error)}
            except PermissionError:
                response = {"state": "error", "message": "请在系统设置「隐私与安全性 → 文件与文件夹」允许访问可移除宗卷。"}
            except (OSError, subprocess.SubprocessError):
                response = {"state": "error", "message": "读写或系统检查未完成。请保留原盘，核对连接后重试。"}
            except Exception:
                response = {"state": "error", "message": "回执或设备信息不完整，请保留原盘和本机记录。"}
            print(encode(response).decode().rstrip(), flush=True)


if __name__ == "__main__":
    try:
        serve()
    except Exception as error:
        message = str(error) if isinstance(error, Stop) else "启动失败，请检查系统命令行工具与本机回执目录。"
        print(encode({"state": "startup", "message": message}).decode().rstrip(), flush=True)
