package main

import (
	"crypto/md5" // Apple FAT UUID v3 interoperability only; not a security proof.
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"path/filepath"
	"regexp"
	"strings"
)

var (
	errNotUSB            = errors.New("请从原来的 ONE Key 根目录打开 ONE。电脑里的副本不能使用。")
	errMediaChanged      = errors.New("这份 ONE 与当前 U 盘不匹配。请插入原来的 ONE Key，从盘里打开 ONE。")
	errActivationEjected = errors.New("ONE Key 已弹出")
	volumePattern        = regexp.MustCompile("^[A-F0-9]{8}-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{12}$")
)

// Only a recheck of an already verified USB drive may report an ejection.
// A failed GetLogicalDrives (zero), a reused drive letter, and missing Key
// files on a still mounted volume must remain visible errors.
func activationDriveMissing(drive string, mask uint32) bool {
	drive = strings.ToUpper(drive)
	return mask != 0 && len(drive) == 2 && drive[1] == ':' && drive[0] >= 'A' && drive[0] <= 'Z' &&
		mask&(1<<(drive[0]-'A')) == 0
}

type keyMedia struct {
	Version    int
	Serial     string
	VolumeUUID string
}

// Apple's msdosfs (msdos_util.tproj/dosutil.c) names FAT volumes with
// an RFC 4122 v3 UUID over the on-disk LE volume serial and BPB sector count.
// Use only OS measurements, never the claimed ID or size from a file.
func fatVolumeUUID(serial uint32, length uint64, sectorSize uint32) (string, error) {
	if serial == 0 || length == 0 || sectorSize < 512 || sectorSize > 4096 || sectorSize&(sectorSize-1) != 0 ||
		length%uint64(sectorSize) != 0 || length/uint64(sectorSize) > 0xffffffff {
		return "", errMediaChanged
	}
	input := [24]byte{0xB3, 0xE2, 0x0F, 0x39, 0xF2, 0x92, 0x11, 0xD6, 0x97, 0xA4, 0x00, 0x30, 0x65, 0x43, 0xEC, 0xAC}
	binary.LittleEndian.PutUint32(input[16:], serial)
	binary.LittleEndian.PutUint32(input[20:], uint32(length/uint64(sectorSize)))
	id := md5.Sum(input[:])
	id[6] = (id[6] & 15) | 0x30
	id[8] = (id[8] & 63) | 0x80
	return fmt.Sprintf("%X-%X-%X-%X-%X", id[:4], id[4:6], id[6:8], id[8:10], id[10:]), nil
}

// FAT12/16/32 BPB layouts use either the short or the long sector count.
// The data-cluster count excludes metadata and is not a BPB sector count.
func fatBPBVolumeUUID(serial uint32, bpb []byte) (string, error) {
	if len(bpb) < 36 {
		return "", errMediaChanged
	}
	sectorSize := uint32(binary.LittleEndian.Uint16(bpb[11:13]))
	sectors := uint32(binary.LittleEndian.Uint16(bpb[19:21]))
	if sectors == 0 {
		sectors = binary.LittleEndian.Uint32(bpb[32:36])
	}
	return fatVolumeUUID(serial, uint64(sectors)*uint64(sectorSize), sectorSize)
}

// Legacy media may omit the binding. This is called only after checking
// the USB transport, volume root and directory. Malformed metadata is fatal.
func readMediaBinding(directory string, actual func() (string, error)) (keyMedia, error) {
	path := filepath.Join(directory, "media.json")
	if activationAbsent(path) {
		return keyMedia{}, nil
	}
	body, err := activationRead(path)
	var binding keyMedia
	if err != nil || json.Unmarshal(body, &binding) != nil || binding.Version != 1 ||
		!activationDevicePattern.MatchString(binding.Serial) || !volumePattern.MatchString(binding.VolumeUUID) {
		return keyMedia{}, errMediaChanged
	}
	uuid, err := actual()
	if err != nil || uuid != binding.VolumeUUID {
		return keyMedia{}, errMediaChanged
	}
	return binding, nil
}
