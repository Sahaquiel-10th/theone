package main

import (
	"bytes"
	"crypto/ed25519"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

const fixtureUUID = "81DE3249-6B29-35D4-8C46-829CE4AC7FC7"

func TestActivationDriveMissing(t *testing.T) {
	const system = 1 << ('C' - 'A')
	for _, drive := range []string{"D:", "d:", "Z:"} {
		letter := strings.ToUpper(drive)[0]
		if !activationDriveMissing(drive, system) || activationDriveMissing(drive, system|1<<(letter-'A')) {
			t.Fatal("mounted or reused drive must not count as ejected", drive)
		}
	}
	for _, drive := range []string{"", "?", "1:", "D", "D:/work", "C:", "server"} {
		if activationDriveMissing(drive, system) {
			t.Fatal("invalid or mounted drive reported missing", drive)
		}
	}
	if activationDriveMissing("D:", 0) {
		t.Fatal("drive enumeration failure is not proof of removal")
	}
}

func TestAppleFATUUID(t *testing.T) {
	// Independent Apple v3 fixture: namespace b3e20f39-f292-11d6-97a4-00306543ecac,
	// serial 1234-ABCD and 12345678 sectors.
	bpb := make([]byte, 36)
	binary.LittleEndian.PutUint16(bpb[11:], 512)
	binary.LittleEndian.PutUint32(bpb[32:], 12345678)
	if id, err := fatBPBVolumeUUID(0x1234abcd, bpb); err != nil || id != fixtureUUID {
		t.Fatal(id, err)
	}
	if id, err := fatVolumeUUID(0x1234abcd, 12345678*512, 512); err != nil || id != fixtureUUID {
		t.Fatal(id, err)
	}
	if id, _ := fatBPBVolumeUUID(0x1234abce, bpb); id == fixtureUUID {
		t.Fatal("serial ignored")
	}
	binary.LittleEndian.PutUint16(bpb[19:], 54321)
	id, err := fatBPBVolumeUUID(0x1234abcd, bpb)
	expected, _ := fatVolumeUUID(0x1234abcd, 54321*512, 512)
	if err != nil || id == fixtureUUID || id != expected {
		t.Fatal("short BPB sector count ignored")
	}
	if _, err = fatBPBVolumeUUID(0, bpb); err == nil {
		t.Fatal("missing serial")
	}
	if _, err = fatBPBVolumeUUID(1, bpb[:35]); err == nil {
		t.Fatal("short response")
	}
	if _, err = fatVolumeUUID(1, 512, 0); err == nil {
		t.Fatal("invalid geometry")
	}
}

func TestReadMediaBinding(t *testing.T) {
	dir := t.TempDir()
	file := filepath.Join(dir, "media.json")
	actual := func() (string, error) { return fixtureUUID, nil }
	if m, err := readMediaBinding(dir, func() (string, error) { t.Fatal("legacy USB should not require FAT"); return "", nil }); err != nil || m.Version != 0 {
		t.Fatal("legacy USB")
	}
	for _, body := range []string{"", "{}", "null", `{"version":1,"serial":"invalid!"}`, strings.Repeat("x", 4097)} {
		if err := os.WriteFile(file, []byte(body), 0600); err != nil {
			t.Fatal(err)
		}
		if _, err := readMediaBinding(dir, actual); err == nil {
			t.Fatal("invalid binding treated as legacy")
		}
	}
	if err := os.WriteFile(file, []byte(`{"version":1,"serial":"ONE-USB-F261227-0001","volumeUUID":"`+fixtureUUID+`"}`), 0600); err != nil {
		t.Fatal(err)
	}
	if m, err := readMediaBinding(dir, actual); err != nil || m.VolumeUUID != fixtureUUID {
		t.Fatal(m, err)
	}
	if _, err := readMediaBinding(dir, func() (string, error) { return "other", nil }); err == nil {
		t.Fatal("copied to different FAT drive")
	}
	if _, err := readMediaBinding(dir, func() (string, error) { return "", errNotUSB }); err == nil {
		t.Fatal("missing volume ID")
	}
}

func TestComputerConfirmation(t *testing.T) {
	for _, mode := range []string{"legacy", "trusted", "pending", "expired", "revoked", "unplug", "ejected", "wrong-device", "bad-scene"} {
		t.Run(mode, func(t *testing.T) {
			private := ed25519.NewKeyFromSeed(bytes.Repeat([]byte{1}, 32))
			public := private.Public().(ed25519.PublicKey)
			installation := strings.Repeat("a", 64)
			scene, id := strings.Repeat("s", 24), strings.Repeat("i", 24)
			nonce := base64.RawURLEncoding.EncodeToString(bytes.Repeat([]byte{2}, 32))
			opens, starts, finishes := 0, 0, 0
			removed := false
			a := keyActivation{
				media: keyMedia{1, "test", fixtureUUID},
				checkMedia: func() error {
					if removed {
						if mode == "ejected" {
							return errActivationEjected
						}
						return errMediaChanged
					}
					return nil
				},
				pause: func(time.Duration) { removed = mode == "unplug" || mode == "ejected" },
				open: func(page string) error {
					if page != activationOrigin+"/activate#"+scene+".1234" {
						t.Fatal("bad confirmation target")
					}
					opens++
					return nil
				},
				post: func(endpoint string, fields map[string]string, out any) error {
					signature, err := base64.RawURLEncoding.DecodeString(fields["signature"])
					if err != nil || fields["installationId"] != installation {
						t.Fatal("bad signature or installation")
					}
					respond := func(m map[string]any) error { body, _ := json.Marshal(m); return json.Unmarshal(body, out) }
					switch endpoint {
					case "computer/start":
						starts++
						proof := []byte("ONE-COMPUTER-V1\ndev_test\n" + installation + "\n" + fixtureUUID + "\n" + fields["nonce"])
						if len(fields) != 5 || fields["volumeUUID"] != fixtureUUID || fields["deviceId"] != "dev_test" || !activationIDPattern.MatchString(fields["nonce"]) || !ed25519.Verify(public, proof, signature) {
							t.Fatal("invalid computer proof")
						}
						if mode == "trusted" {
							return respond(map[string]any{"status": "trusted"})
						}
						if mode == "bad-scene" {
							scene = "../unsafe"
						}
						return respond(map[string]any{"status": "pending", "scene": scene, "displayCode": "1234", "activationId": id, "nonce": nonce, "expiresAt": time.Now().Add(time.Minute).Format(time.RFC3339Nano)})
					case "computer/finish":
						finishes++
						if len(fields) != 3 || fields["activationId"] != id || !ed25519.Verify(public, []byte("ONE-ACTIVATE-V1\n"+id+"\n"+installation+"\n"+nonce), signature) {
							t.Fatal("invalid approval proof")
						}
						if finishes == 1 {
							return respond(map[string]any{"status": "pending"})
						}
						if mode == "expired" || mode == "revoked" {
							return respond(map[string]any{"status": mode})
						}
						if mode == "wrong-device" {
							return respond(map[string]any{"status": "active", "deviceId": "other"})
						}
						return respond(map[string]any{"status": "active"})
					default:
						t.Fatal("unexpected endpoint")
					}
					return nil
				},
			}
			if mode == "legacy" {
				a.media = keyMedia{}
			}
			err := a.confirmComputer(installation, "dev_test", func() (ed25519.PrivateKey, error) { return private, nil })
			if (err == errActivationEjected) != (mode == "ejected") {
				t.Fatal("only verified ejection may exit silently", mode, err)
			}
			if (err == nil) != (mode == "legacy" || mode == "trusted" || mode == "pending") {
				t.Fatal(mode, err)
			}
			if (mode == "legacy") != (starts == 0) || starts > 1 {
				t.Fatal("duplicate start")
			}
			if (mode == "legacy" || mode == "trusted" || mode == "bad-scene") != (opens == 0) || opens > 1 {
				t.Fatal("duplicate QR")
			}
			if removed && finishes != 1 || mode == "pending" && finishes != 2 {
				t.Fatal("incorrect poll count")
			}
		})
	}
}
