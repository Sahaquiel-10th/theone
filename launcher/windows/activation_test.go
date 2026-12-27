package main

import (
	"bytes"
	"crypto/ed25519"
	"encoding/base64"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestKeyActivation(t *testing.T) {
	ticket := base64.RawURLEncoding.EncodeToString(bytes.Repeat([]byte{77}, 32))
	nonce := base64.RawURLEncoding.EncodeToString(bytes.Repeat([]byte{34}, 32))
	installation := strings.Repeat("a", 64)
	id, scene := strings.Repeat("i", 24), strings.Repeat("s", 24)
	for _, mode := range []string{"normal", "factory", "retry", "removed", "ejected", "swapped", "replacement", "expired", "revoked", "badScene", "badState", "old", "missing", "publishFailure"} {
		t.Run(mode, func(t *testing.T) {
			dir := filepath.Join(t.TempDir(), ".one")
			if err := os.Mkdir(dir, 0700); err != nil {
				t.Fatal(err)
			}
			credential := filepath.Join(dir, "credential.json")
			ticketFile := filepath.Join(dir, "activation-ticket.json")
			pending := filepath.Join(dir, "activation-pending.json")
			starts, finishes, opens, pauses := 0, 0, 0, 0
			count := 0
			if mode == "factory" {
				count = 1
			}
			publicKey := ""
			write := func(path string, value any) {
				body, err := json.Marshal(value)
				if err != nil || os.WriteFile(path, body, 0600) != nil {
					t.Fatal("fixture write failed")
				}
			}
			activation := keyActivation{checkMedia: func() error {
				if mode == "ejected" && pauses > 0 {
					return errActivationEjected
				}
				return nil
			}, credential: credential, moveExclusive: func(source, target string) error {
				if !activationAbsent(target) || mode == "publishFailure" && target == credential {
					return errors.New("cannot publish")
				}
				return os.Rename(source, target)
			}, open: func(page string) error {
				if page != "https://theone.aiarrival.cn/activate#"+scene+".0162" {
					t.Fatal("wrong browser target")
				}
				opens++
				return nil
			}, pause: func(delay time.Duration) {
				if delay != 2500*time.Millisecond {
					t.Fatal("wrong poll interval")
				}
				pauses++
				switch mode {
				case "removed":
					if err := os.Remove(ticketFile); err != nil {
						t.Fatal(err)
					}
				case "swapped":
					write(ticketFile, map[string]any{"version": 1, "ticket": nonce})
				}
			}, post: func(endpoint string, fields map[string]string, out any) error {
				answer := map[string]any{}
				switch endpoint {
				case "start":
					starts++
					if mode == "factory" && fields["volumeUUID"] != fixtureUUID {
						t.Fatal("missing FAT UUID")
					}
					if len(fields) != 3+count || fields["ticket"] != ticket || fields["installationId"] != installation {
						t.Fatal("unexpected enrollment body")
					}
					if publicKey == "" {
						publicKey = fields["publicKeyRaw"]
					}
					if publicKey != fields["publicKeyRaw"] || activationBytes32(publicKey) == nil {
						t.Fatal("lost seed")
					}
					answer = map[string]any{"activationId": id, "scene": scene, "displayCode": "0162", "nonce": nonce, "expiresAt": time.Now().Add(5 * time.Minute).UTC().Format(time.RFC3339Nano), "alreadyActive": starts == 2}
					if mode == "badScene" {
						answer["scene"] = "../evil"
					}
				case "finish":
					finishes++
					if len(fields) != 3 || fields["activationId"] != id || fields["installationId"] != installation {
						t.Fatal("unexpected proof body")
					}
					signature, err := base64.RawURLEncoding.DecodeString(fields["signature"])
					proof := []byte("ONE-ACTIVATE-V1\n" + id + "\n" + installation + "\n" + nonce)
					if err != nil || !ed25519.Verify(activationBytes32(publicKey), proof, signature) {
						t.Fatal("invalid proof")
					}
					switch {
					case mode == "retry" && starts == 1:
						return errors.New("network disconnected")
					case mode == "expired" || mode == "revoked":
						answer["status"] = mode
					case finishes == 1:
						answer["status"] = "pending"
					default:
						if mode == "replacement" {
							write(credential, "different")
						}
						answer["status"] = "active"
						answer["deviceId"] = "dev_test"
					}
				default:
					t.Fatal("unexpected endpoint")
				}
				data, err := json.Marshal(answer)
				if err != nil {
					t.Fatal(err)
				}
				return json.Unmarshal(data, out)
			}}
			if mode == "factory" {
				activation.media = keyMedia{1, "test", fixtureUUID}
			}
			if activation.required() {
				t.Fatal("must not activate without a ticket")
			}
			if mode != "missing" {
				write(ticketFile, map[string]any{"version": 1, "ticket": ticket})
			}
			if mode == "old" {
				write(credential, "old")
			}
			if mode == "badState" {
				write(pending, "damaged")
			}
			if activation.required() != (mode != "old" && mode != "missing") {
				t.Fatal("incorrect credential priority")
			}
			device, err := activation.run(installation)
			if (err == errActivationEjected) != (mode == "ejected") {
				t.Fatal("only verified ejection may exit silently")
			}
			if mode == "ejected" && (opens != 1 || finishes != 1 || device != "" || activationAbsent(pending)) {
				t.Fatal("ejection must stop the QR poll and preserve the pending key")
			}
			if mode == "retry" {
				if err == nil || !activationAbsent(credential) || activationAbsent(pending) {
					t.Fatal("missing pending state on connection loss")
				}
				device, err = activation.run(installation)
			}
			switch mode {
			case "normal", "factory", "retry":
				if err != nil || device != "dev_test" || !activationAbsent(pending) || activation.required() {
					t.Fatalf("activation failed: %v", err)
				}
				data, err := os.ReadFile(credential)
				var saved map[string]any
				if err != nil || json.Unmarshal(data, &saved) != nil || len(saved) != 5+count || mode == "factory" && saved["volumeUUID"] != fixtureUUID || saved["deviceId"] != device || saved["version"] != float64(1) || saved["serverBaseUrl"] != activationOrigin || saved["publicKeyRaw"] != publicKey {
					t.Fatal("bad V1 output")
				}
				private := ed25519.NewKeyFromSeed(activationBytes32(saved["privateKeyRaw"].(string)))
				if !bytes.Equal(private.Public().(ed25519.PublicKey), activationBytes32(publicKey)) {
					t.Fatal("wrong seed")
				}
				if opens != 1 || finishes != 2 || (mode == "retry" && pauses != 0) || (mode == "normal" && pauses != 1) {
					t.Fatal("unexpected poll or duplicate browser")
				}
			default:
				if err == nil {
					t.Fatal("failure case succeeded")
				}
				if mode == "old" || mode == "replacement" {
					data, err := os.ReadFile(credential)
					if err != nil || string(data) != "\"old\"" && string(data) != "\"different\"" {
						t.Fatal("overwritten credential")
					}
				} else if !activationAbsent(credential) {
					t.Fatal("published failed activation")
				}
				if (mode == "old" || mode == "missing" || mode == "badState") && starts > 0 {
					t.Fatal("unexpected enrollment attempt")
				}
				if mode == "badScene" && (opens > 0 || finishes > 0) {
					t.Fatal("invalid QR")
				}
				if (mode == "removed" || mode == "swapped") && finishes != 1 {
					t.Fatal("poll after removal")
				}
				if mode == "publishFailure" && activationAbsent(pending) {
					t.Fatal("cannot recover failed commit")
				}
			}
		})
	}
}
