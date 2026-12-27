package main

import (
	"bytes"
	"crypto/ed25519"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"time"
)

const activationOrigin = "https://theone.aiarrival.cn"

var (
	errActivationChanged     = errors.New("激活文件不匹配或 Key 已拔出。请重新插入原来的 Key，再打开 ONE。")
	errActivationExpired     = errors.New("激活请求已过期，请重新双击同一枚 Key 上的 ONE。")
	errActivationUnavailable = errors.New("暂时无法连接 ONE 激活服务。请检查网络，再双击同一枚 Key 上的 ONE。")
	activationIDPattern      = regexp.MustCompile("^[A-Za-z0-9_-]{24}$")
	activationCodePattern    = regexp.MustCompile("^[0-9]{4}$")
	activationDevicePattern  = regexp.MustCompile("^[A-Za-z0-9_-]{1,128}$")
	activationInstallPattern = regexp.MustCompile("^[a-fA-F0-9]{64}$")
)

type activationPending struct {
	Version       int    `json:"version"`
	PrivateKeyRaw string `json:"privateKeyRaw"`
	PublicKeyRaw  string `json:"publicKeyRaw"`
	TicketHash    string `json:"ticketHash"`
}

type activationChallenge struct {
	ActivationID, Nonce, ExpiresAt, Scene, DisplayCode, Status string
	AlreadyActive                                              bool
}

type keyActivation struct {
	media         keyMedia
	checkMedia    func() error
	credential    string
	moveExclusive func(string, string) error
	post          func(string, map[string]string, any) error
	open          func(string) error
	pause         func(time.Duration)
}

// The factory ticket is sent only in a POST body to ONE. Never follow a
// redirect, even if a 307 response would preserve the body.
func activationPost(endpoint string, fields map[string]string, output any) error {
	data, err := json.Marshal(fields)
	if err != nil {
		return errActivationUnavailable
	}
	client := &http.Client{Timeout: 12 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error {
		return http.ErrUseLastResponse
	}}
	response, err := client.Post(activationOrigin+"/api/one-key/activation/"+endpoint, "application/json", bytes.NewReader(data))
	if err != nil {
		return errActivationUnavailable
	}
	defer response.Body.Close()
	body, err := io.ReadAll(io.LimitReader(response.Body, 16385))
	if err != nil || len(body) > 16384 {
		return errActivationUnavailable
	}
	if response.StatusCode != http.StatusOK {
		var failure struct{ Error string }
		if json.Unmarshal(body, &failure) == nil && len(failure.Error) > 0 && len(failure.Error) <= 480 {
			return errors.New(failure.Error)
		}
		return errActivationUnavailable
	}
	if json.Unmarshal(body, output) != nil {
		return errActivationUnavailable
	}
	return nil
}

func (a keyActivation) sibling(name string) string {
	return filepath.Join(filepath.Dir(a.credential), name)
}

func activationAbsent(path string) bool {
	_, err := os.Lstat(path)
	return os.IsNotExist(err)
}

func (a keyActivation) required() bool {
	if !activationAbsent(a.credential) {
		return false
	}
	dir, err := os.Lstat(filepath.Dir(a.credential))
	if err != nil || !dir.IsDir() || dir.Mode()&os.ModeSymlink != 0 {
		return false
	}
	info, err := os.Lstat(a.sibling("activation-ticket.json"))
	return err == nil && info.Mode().IsRegular()
}

func activationRead(path string) ([]byte, error) {
	info, err := os.Lstat(path)
	if err != nil || !info.Mode().IsRegular() || info.Size() < 1 || info.Size() > 4096 {
		return nil, errActivationChanged
	}
	return os.ReadFile(path)
}

// Flush and read back the staged file in the same FAT directory before an
// exclusive move. A pre-existing credential or pending seed must never change.
func (a keyActivation) create(path string, value any) error {
	data, err := json.Marshal(value)
	if err != nil {
		return errActivationChanged
	}
	file, err := os.CreateTemp(filepath.Dir(path), "activation-*.tmp")
	if err != nil {
		return errors.New("无法写入 ONE Key，请确认 U 盘可写且有剩余空间。")
	}
	temp := file.Name()
	defer os.Remove(temp)
	_, err = file.Write(data)
	if err == nil {
		err = file.Sync()
	}
	closed := file.Close()
	if err != nil || closed != nil {
		return errActivationChanged
	}
	staged, err := activationRead(temp)
	if err != nil || !bytes.Equal(staged, data) || !activationAbsent(path) || a.moveExclusive(temp, path) != nil {
		return errActivationChanged
	}
	written, err := activationRead(path)
	if err != nil || !bytes.Equal(written, data) {
		return errActivationChanged
	}
	return nil
}

func activationBytes32(value string) []byte {
	data, err := base64.RawURLEncoding.Strict().DecodeString(value)
	if len(value) != 43 || err != nil || len(data) != 32 {
		return nil
	}
	return data
}

func (a keyActivation) ticket() (string, error) {
	if err := a.checkMedia(); err != nil {
		return "", err
	}
	if !a.required() {
		return "", errActivationChanged
	}
	data, err := activationRead(a.sibling("activation-ticket.json"))
	var ticket struct {
		Version int
		Ticket  string
	}
	if err != nil || json.Unmarshal(data, &ticket) != nil || ticket.Version != 1 || activationBytes32(ticket.Ticket) == nil {
		return "", errActivationChanged
	}
	return ticket.Ticket, nil
}

func activationTicketHash(ticket string) string {
	sum := sha256.Sum256([]byte(ticket))
	return base64.RawURLEncoding.EncodeToString(sum[:])
}

func (a keyActivation) prepare(ticket string) (string, error) {
	path := a.sibling("activation-pending.json")
	if activationAbsent(path) {
		pub, private, err := ed25519.GenerateKey(rand.Reader)
		if err != nil {
			return "", errActivationChanged
		}
		state := activationPending{1, base64.RawURLEncoding.EncodeToString(private.Seed()), base64.RawURLEncoding.EncodeToString(pub), activationTicketHash(ticket)}
		if err = a.create(path, state); err != nil {
			return "", err
		}
	}
	key, err := a.keyOnDisk(ticket, "")
	if err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(key.Public().(ed25519.PublicKey)), nil
}

func (a keyActivation) keyOnDisk(ticket, publicKey string) (ed25519.PrivateKey, error) {
	found, err := a.ticket()
	if err != nil {
		return nil, err
	}
	if found != ticket {
		return nil, errActivationChanged
	}
	data, err := activationRead(a.sibling("activation-pending.json"))
	var state activationPending
	if err != nil || json.Unmarshal(data, &state) != nil || state.Version != 1 || state.TicketHash != activationTicketHash(ticket) {
		return nil, errActivationChanged
	}
	seed := activationBytes32(state.PrivateKeyRaw)
	if seed == nil {
		return nil, errActivationChanged
	}
	key := ed25519.NewKeyFromSeed(seed)
	if (publicKey != "" && state.PublicKeyRaw != publicKey) || state.PublicKeyRaw != base64.RawURLEncoding.EncodeToString(key.Public().(ed25519.PublicKey)) {
		return nil, errActivationChanged
	}
	return key, nil
}

func (a keyActivation) publish(ticket, publicKey, device string) error {
	key, err := a.keyOnDisk(ticket, publicKey)
	if err != nil {
		return err
	}
	fields := map[string]any{
		"version": 1, "deviceId": device, "publicKeyRaw": publicKey, "privateKeyRaw": base64.RawURLEncoding.EncodeToString(key.Seed()), "serverBaseUrl": activationOrigin,
	}
	if a.media.VolumeUUID != "" {
		fields["volumeUUID"] = a.media.VolumeUUID
	}
	if err = a.create(a.credential, fields); err != nil {
		return err
	}
	_ = os.Remove(a.sibling("activation-pending.json"))
	return nil
}

func (a keyActivation) run(installation string) (string, error) {
	if !activationInstallPattern.MatchString(installation) {
		return "", errActivationChanged
	}
	ticket, err := a.ticket()
	if err != nil {
		return "", err
	}
	publicKey, err := a.prepare(ticket)
	if err != nil {
		return "", err
	}
	var challenge activationChallenge
	fields := map[string]string{"ticket": ticket, "installationId": installation, "publicKeyRaw": publicKey}
	if a.media.VolumeUUID != "" {
		fields["volumeUUID"] = a.media.VolumeUUID
	}
	if err = a.post("start", fields, &challenge); err != nil {
		return "", err
	}
	device, err := a.finish(installation, challenge, "finish", "", func() (ed25519.PrivateKey, error) { return a.keyOnDisk(ticket, publicKey) })
	if err != nil {
		return "", err
	}
	if err = a.publish(ticket, publicKey, device); err != nil {
		return "", err
	}
	return device, nil
}

func (a keyActivation) confirmComputer(installation, device string, keyOnDisk func() (ed25519.PrivateKey, error)) error {
	if a.media.VolumeUUID == "" {
		return nil
	}
	if !activationInstallPattern.MatchString(installation) || !activationDevicePattern.MatchString(device) {
		return errActivationChanged
	}
	if err := a.checkMedia(); err != nil {
		return err
	}
	var random [18]byte
	if _, err := rand.Read(random[:]); err != nil {
		return errActivationUnavailable
	}
	nonce := base64.RawURLEncoding.EncodeToString(random[:])
	message := []byte("ONE-COMPUTER-V1\n" + device + "\n" + installation + "\n" + a.media.VolumeUUID + "\n" + nonce)
	key, err := keyOnDisk()
	if err != nil {
		return err
	}
	signature := base64.RawURLEncoding.EncodeToString(ed25519.Sign(key, message))
	fields := map[string]string{"deviceId": device, "installationId": installation, "volumeUUID": a.media.VolumeUUID, "nonce": nonce, "signature": signature}
	var challenge activationChallenge
	if err = a.post("computer/start", fields, &challenge); err != nil {
		return err
	}
	if err = a.checkMedia(); err != nil {
		return err
	}
	if challenge.Status == "trusted" {
		return nil
	}
	if challenge.Status != "pending" || challenge.AlreadyActive {
		return errActivationUnavailable
	}
	_, err = a.finish(installation, challenge, "computer/finish", device, keyOnDisk)
	return err
}

func (a keyActivation) finish(installation string, challenge activationChallenge, endpoint, expected string, keyOnDisk func() (ed25519.PrivateKey, error)) (string, error) {
	expiry, err := time.Parse(time.RFC3339Nano, challenge.ExpiresAt)
	if err != nil || activationBytes32(challenge.Nonce) == nil || !activationIDPattern.MatchString(challenge.ActivationID) {
		return "", errActivationUnavailable
	}
	if !expiry.After(time.Now()) {
		return "", errActivationExpired
	}
	if !challenge.AlreadyActive {
		if !activationIDPattern.MatchString(challenge.Scene) || !activationCodePattern.MatchString(challenge.DisplayCode) {
			return "", errActivationUnavailable
		}
		if err = a.checkMedia(); err != nil {
			return "", err
		}
		if _, err = keyOnDisk(); err != nil {
			return "", err
		}
		if err = a.open(activationOrigin + "/activate#" + challenge.Scene + "." + challenge.DisplayCode); err != nil {
			return "", errors.New("无法打开激活页。请检查默认浏览器设置，再双击 ONE。")
		}
	}
	proof := []byte("ONE-ACTIVATE-V1\n" + challenge.ActivationID + "\n" + installation + "\n" + challenge.Nonce)
	for attempt := 0; attempt < 240; attempt++ {
		if !expiry.After(time.Now()) {
			return "", errActivationExpired
		}
		if err = a.checkMedia(); err != nil {
			return "", err
		}
		key, err := keyOnDisk()
		if err != nil {
			return "", err
		}
		signature := base64.RawURLEncoding.EncodeToString(ed25519.Sign(key, proof))
		var result struct{ Status, DeviceID string }
		err = a.post(endpoint, map[string]string{"activationId": challenge.ActivationID, "installationId": installation, "signature": signature}, &result)
		if err != nil {
			return "", err
		}
		switch result.Status {
		case "pending":
			a.pause(2500 * time.Millisecond)
		case "active":
			if result.DeviceID == "" {
				result.DeviceID = expected
			}
			if !activationDevicePattern.MatchString(result.DeviceID) || (expected != "" && expected != result.DeviceID) {
				return "", errActivationUnavailable
			}
			if err = a.checkMedia(); err != nil {
				return "", err
			}
			if _, err = keyOnDisk(); err != nil {
				return "", err
			}
			return result.DeviceID, nil
		case "expired":
			return "", errActivationExpired
		case "revoked":
			return "", errors.New("这枚 ONE Key 已停用，请联系管理员。")
		default:
			return "", errActivationUnavailable
		}
	}
	return "", errActivationExpired
}
