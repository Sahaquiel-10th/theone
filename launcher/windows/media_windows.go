package main

import (
	"encoding/binary"
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"unsafe"
)

var (
	driveType     = kernel.NewProc("GetDriveTypeW")
	logicalDrives = kernel.NewProc("GetLogicalDrives")
	volumeInfo    = kernel.NewProc("GetVolumeInformationW")
	diskSpace     = kernel.NewProc("GetDiskFreeSpaceW")
)

// Query device metadata with zero desired access. Never open the physical
// drive for raw reads, require elevation or accept a mapped/network folder.
func checkUSB(path string) (keyMedia, error) {
	drive := filepath.VolumeName(path)
	if len(drive) != 2 || drive[1] != ':' || !strings.EqualFold(path, drive+`\.one\credential.json`) {
		return keyMedia{}, errNotUSB
	}
	root, err := syscall.UTF16PtrFromString(drive + `\`)
	if err != nil {
		return keyMedia{}, errNotUSB
	}
	kind, _, _ := driveType.Call(uintptr(unsafe.Pointer(root)))
	// Removable or fixed USB. Transport is verified separately below.
	if kind != 2 && kind != 3 {
		return keyMedia{}, errNotUSB
	}
	name, err := syscall.UTF16PtrFromString(`\\.\` + drive)
	if err != nil {
		return keyMedia{}, errNotUSB
	}
	volume, err := syscall.CreateFile(name, 0, syscall.FILE_SHARE_READ|syscall.FILE_SHARE_WRITE, nil, syscall.OPEN_EXISTING, 0, 0)
	if err != nil {
		return keyMedia{}, errNotUSB
	}
	defer syscall.CloseHandle(volume)
	const storageQueryProperty = 0x002d1400
	var query [12]byte // StorageDeviceProperty, PropertyStandardQuery
	var descriptor [4096]byte
	var count uint32
	err = syscall.DeviceIoControl(volume, storageQueryProperty, &query[0], uint32(len(query)), &descriptor[0], uint32(len(descriptor)), &count, nil)
	// STORAGE_DEVICE_DESCRIPTOR.BusType must be BusTypeUsb.
	if err != nil || count < 32 || binary.LittleEndian.Uint32(descriptor[28:32]) != 7 {
		return keyMedia{}, errNotUSB
	}
	dir := filepath.Dir(path)
	info, err := os.Lstat(dir)
	if err != nil || !info.IsDir() || info.Mode()&os.ModeSymlink != 0 {
		return keyMedia{}, errNotUSB
	}
	return readMediaBinding(dir, func() (string, error) { return windowsFATUUID(volume, root, dir) })
}

func windowsFATUUID(volume syscall.Handle, root *uint16, dir string) (string, error) {
	var serial, bytesPerSector, sectorsPerCluster, free, total uint32
	var fs [32]uint16
	ok, _, _ := volumeInfo.Call(uintptr(unsafe.Pointer(root)), 0, 0, uintptr(unsafe.Pointer(&serial)), 0, 0, uintptr(unsafe.Pointer(&fs[0])), uintptr(len(fs)))
	name := syscall.UTF16ToString(fs[:])
	if ok == 0 || (name != "FAT32" && name != "FAT") {
		return "", errMediaChanged
	}
	// FSCTL_QUERY_FAT_BPB (FILE_ANY_ACCESS) returns the first 36 bytes
	// of the mounted filesystem. This also works when the factory FAT
	// filesystem does not span the full partition.
	const queryFatBPB = 0x00090058
	var bpb [36]byte
	var count uint32
	query := func(handle syscall.Handle) bool {
		return syscall.DeviceIoControl(handle, queryFatBPB, nil, 0, &bpb[0], uint32(len(bpb)), &count, nil) == nil && count == 36
	}
	if query(volume) {
		return fatBPBVolumeUUID(serial, bpb[:])
	}
	// A filter driver may support the FSCTL only on an ordinary file.
	if file, err := os.Open(filepath.Join(dir, "media.json")); err == nil {
		read := query(syscall.Handle(file.Fd()))
		file.Close()
		if read {
			return fatBPBVolumeUUID(serial, bpb[:])
		}
	}
	ok, _, _ = diskSpace.Call(uintptr(unsafe.Pointer(root)), uintptr(unsafe.Pointer(&sectorsPerCluster)), uintptr(unsafe.Pointer(&bytesPerSector)), uintptr(unsafe.Pointer(&free)), uintptr(unsafe.Pointer(&total)))
	if ok == 0 {
		return "", errMediaChanged
	}
	// GetDiskFreeSpace returns data clusters only, so use the partition size
	// including the BPB and FAT tables to derive the total sector count.
	const diskGetPartitionInfoEx = 0x00070048
	const volumeGetDiskExtents = 0x00560000
	var buf [256]byte
	if err := syscall.DeviceIoControl(volume, diskGetPartitionInfoEx, nil, 0, &buf[0], uint32(len(buf)), &count, nil); err == nil && count >= 24 {
		return fatVolumeUUID(serial, binary.LittleEndian.Uint64(buf[16:24]), bytesPerSector)
	}
	if err := syscall.DeviceIoControl(volume, volumeGetDiskExtents, nil, 0, &buf[0], uint32(len(buf)), &count, nil); err == nil && count >= 32 && binary.LittleEndian.Uint32(buf[:4]) == 1 {
		return fatVolumeUUID(serial, binary.LittleEndian.Uint64(buf[24:32]), bytesPerSector)
	}
	return "", errMediaChanged
}
