package main

import (
	"bytes"
	"context"
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"hash"
	"io"
	"io/fs"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"
	"unicode/utf8"
	"unsafe"

	"github.com/gorilla/websocket"
)

const residentArgument = "--one-resident"

var version = "0.0.0"
var updatePublicKeyRaw = ""
var errPresenceResume = errors.New("presence monitor resumed")

type deviceCredential struct {
	VolumeUUID    string `json:"volumeUUID,omitempty"`
	Version       int    `json:"version"`
	DeviceID      string `json:"deviceId"`
	PrivateKeyRaw string `json:"privateKeyRaw"`
	ServerBaseURL string `json:"serverBaseUrl"`
}

type socketMessage struct {
	ProjectKey   string              `json:"projectKey,omitempty"`
	ExpectedRoot string              `json:"expectedRoot,omitempty"`
	Type         string              `json:"type"`
	ChallengeID  string              `json:"challengeId,omitempty"`
	Nonce        string              `json:"nonce,omitempty"`
	DeviceID     string              `json:"deviceId,omitempty"`
	TaskID       string              `json:"taskId,omitempty"`
	RequestID    string              `json:"requestId,omitempty"`
	Tool         string              `json:"tool,omitempty"`
	Arguments    map[string]any      `json:"arguments,omitempty"`
	Change       bool                `json:"change,omitempty"`
	Envelope     signedRuntimeUpdate `json:"envelope,omitempty"`
}

type signedRuntimeUpdate struct {
	Payload   string `json:"payload"`
	Signature string `json:"signature"`
}

type runtimeUpdatePayload struct {
	SchemaVersion int                     `json:"schemaVersion"`
	Channel       string                  `json:"channel"`
	Artifacts     []runtimeUpdateArtifact `json:"artifacts"`
}

type runtimeUpdateArtifact struct {
	RequestID    string `json:"-"`
	Platform     string `json:"platform"`
	Architecture string `json:"architecture"`
	Version      string `json:"version"`
	URL          string `json:"url"`
	SHA256       string `json:"sha256"`
	Size         int64  `json:"size"`
}

type runtimeUpdateInstalled struct {
	target string
	backup string
}

func (installed *runtimeUpdateInstalled) Error() string { return "ONE runtime update installed" }

type socketResponse struct {
	VolumeUUID     string   `json:"volumeUUID,omitempty"`
	Type           string   `json:"type"`
	ChallengeID    string   `json:"challengeId"`
	Signature      string   `json:"signature"`
	Capabilities   []string `json:"capabilities,omitempty"`
	Platform       string   `json:"platform,omitempty"`
	Architecture   string   `json:"architecture,omitempty"`
	Version        string   `json:"launcherVersion,omitempty"`
	UpdateProtocol int      `json:"updateProtocol,omitempty"`
}

type socketWriter struct {
	connection *websocket.Conn
	mutex      sync.Mutex
}

type residentLock struct {
	handle syscall.Handle
}

func (lock *residentLock) close() {
	if lock != nil && lock.handle != 0 {
		_ = syscall.CloseHandle(lock.handle)
		lock.handle = 0
	}
}

func (writer *socketWriter) json(value any) error {
	writer.mutex.Lock()
	defer writer.mutex.Unlock()
	// A dead progress socket must not hold an installed update indefinitely.
	_ = writer.connection.SetWriteDeadline(time.Now().Add(3 * time.Second))
	return writer.connection.WriteJSON(value)
}

type localExecutor struct {
	mutex    sync.Mutex
	root     string
	commands map[string]*exec.Cmd
}

type apiFailure struct {
	Error string `json:"error"`
}

var httpClient = &http.Client{Timeout: 12 * time.Second}

func main() {
	if !hasArgument(residentArgument) {
		credentialPath := argumentValue("--credential-path")
		var err error
		if credentialPath == "" {
			credentialPath, err = findCredential()
			if err == errActivationEjected {
				return
			}
		} else if source, sourceErr := os.Executable(); sourceErr != nil || !strings.EqualFold(credentialPath, filepath.Join(filepath.Dir(source), ".one", "credential.json")) {
			err = errNotUSB
		}
		if err == nil {
			var credential deviceCredential
			credential, err = loadCredential(credentialPath, argumentValue("--device-id"))
			if err == nil {
				err = launchResidentCopy(credential.DeviceID, credentialPath)
			}
		}
		if err != nil {
			showError("无法打开 ONE", err.Error())
			os.Exit(1)
		}
		return
	}
	if err := run(argumentValue("--device-id")); err != nil {
		showError("无法打开 ONE", err.Error())
		os.Exit(1)
	}
}

func run(expectedDeviceID string) error {
	machineName, err := machineMutexName("presence")
	if err != nil {
		return err
	}
	machine, acquired, err := acquireNamedResidentLock(machineName)
	if err != nil {
		return err
	}
	if !acquired {
		return errors.New("另一枚 ONE Key 正在运行，请先关闭它再打开本枚 Key")
	}
	defer machine.close()
	control, err := newMachineControl()
	if err != nil {
		return err
	}
	defer control.close()
	// Ask once per explicit start, before either takeover or the live socket.
	// Reconnect attempts never open a new browser tab.
	path := argumentValue("--credential-path")
	if path == "" || expectedDeviceID == "" {
		return errNotUSB
	}
	if err = confirmWindowsComputer(path, expectedDeviceID, control); err != nil {
		if err == errActivationEjected || !control.bind(nil) {
			return nil
		}
		return err
	}
	lock, acquired, err := acquireResidentLock(expectedDeviceID)
	if err != nil {
		return err
	}
	if !acquired {
		// A newer installed exe must negotiate server-side takeover before
		// falling back to an old resident that still owns this Key's mutex.
		path := findCredentialForDevice(expectedDeviceID)
		if credential, loadErr := loadCredential(path, expectedDeviceID); loadErr == nil {
			if candidate, connectErr := connectLauncher(strings.TrimRight(credential.ServerBaseURL, "/"), path, credential.DeviceID); connectErr == nil {
				lock, acquired, err = awaitResidentTakeover(func() (*residentLock, bool, error) { return acquireResidentLock(expectedDeviceID) }, func() { time.Sleep(100 * time.Millisecond) })
				candidate.Close()
				if err != nil {
					return err
				}
				if !acquired {
					return errors.New("新版已经安装，旧启动器还未退出。请重新启动电脑后打开 U 盘中的 ONE，无需重新安装")
				}
			}
		}
	}
	if !acquired {
		credentialPath := findCredentialForDevice(expectedDeviceID)
		if credentialPath == "" {
			return errors.New("没有找到 ONE Key，请插入后重试")
		}
		credential, loadErr := loadCredential(credentialPath, expectedDeviceID)
		if loadErr != nil {
			return loadErr
		}
		return openLoginPage(strings.TrimRight(credential.ServerBaseURL, "/"), credentialPath, credential.DeviceID)
	}
	defer lock.close()

	openedLogin := hasArgument("--one-update-resume")
	base := ""
	credentialPath := argumentValue("--credential-path")
	if credentialPath != "" {
		initial, loadErr := loadCredential(credentialPath, expectedDeviceID)
		if loadErr != nil {
			credentialPath = ""
		} else {
			base = strings.TrimRight(initial.ServerBaseURL, "/")
		}
	}

	for failures := 0; ; {
		if !control.bind(nil) {
			return nil
		}
		if credentialPath == "" {
			credentialPath = findCredentialForDevice(expectedDeviceID)
			if credentialPath == "" {
				control.pause(time.Second)
				continue
			}
			credential, err := loadCredential(credentialPath, expectedDeviceID)
			if err != nil {
				credentialPath = ""
				control.pause(time.Second)
				continue
			}
			if expectedDeviceID == "" {
				expectedDeviceID = credential.DeviceID
			}
			base = strings.TrimRight(credential.ServerBaseURL, "/")
		}

		credential, err := loadCredential(credentialPath, expectedDeviceID)
		if err != nil {
			credentialPath = ""
			failures = 0
			continue
		}
		if recoveryErr := recoverWindowsRuntime(credentialPath, credential.DeviceID); recoveryErr != nil {
			credentialPath = ""
			control.pause(time.Second)
			continue
		}
		connection, err := connectLauncher(base, credentialPath, credential.DeviceID)
		if err == nil {
			if !control.bind(connection) {
				return nil
			}
			journal, _ := windowsRecoveryJournal(credential.DeviceID)
			if record, status, reportErr := runtimeRecoveryReport(credentialPath, journal); reportErr == nil && record != nil && record.RequestID != "" {
				if err = connection.WriteJSON(map[string]string{"type": "runtime_recovery_event", "requestId": record.RequestID, "version": record.Version, "status": status}); err != nil {
					connection.Close()
					continue
				}
			}
			if !openedLogin {
				if err = openLoginPage(base, credentialPath, credential.DeviceID); err != nil {
					connection.Close()
					return err
				}
				openedLogin = true
			}
			failures = 0
			err = serveProofs(connection, credentialPath, credential.DeviceID)
		}

		var installed *runtimeUpdateInstalled
		if errors.As(err, &installed) {
			// Release the singleton before the new portable executable starts;
			// otherwise its updated resident would see the old lock and exit.
			lock.close()
			machine.close()
			command := exec.Command(installed.target, "--device-id", expectedDeviceID, "--credential-path", credentialPath, "--one-update-resume")
			command.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x00000008}
			if startErr := command.Start(); startErr != nil {
				rollback := installed.target + ".rollback.exe"
				if copyFile(installed.backup, rollback) != nil || replaceRuntimeFile(rollback, installed.target) != nil {
					return errors.New("新版启动失败，请插回同一枚 Key；旧版备份已保留")
				}
				recoveredLock, ok, lockErr := acquireResidentLock(expectedDeviceID)
				if lockErr != nil || !ok {
					return errors.New("旧版已恢复，请重新打开 ONE")
				}
				recoveredLock.close()
				return errors.New("旧版已恢复，请重新打开 ONE")
			}
			_ = command.Process.Release()
			return nil
		}

		var closeError *websocket.CloseError
		if errors.As(err, &closeError) && closeError.Code == 4009 {
			// A newer ONE.exe instance has taken over this Key. Exit the old
			// background process quietly instead of showing a misleading error.
			return nil
		}
		if errors.As(err, &closeError) && closeError.Code == 4003 {
			return fmt.Errorf("ONE Key 已挂失或凭证无效")
		}
		if errors.As(err, &closeError) && closeError.Code == 4006 {
			return errors.New("请更新 U 盘中的 ONE 启动器")
		}
		resolvedPath := findCredentialForDevice(expectedDeviceID)
		if resolvedPath == "" {
			credentialPath = ""
			failures = 0
			continue
		}
		if resolvedPath != credentialPath || errors.Is(err, errPresenceResume) {
			credentialPath = resolvedPath
			failures = 0
			continue
		}
		failures++
		failures = min(failures, 5)
		control.pause(time.Duration(min(failures*3, 15)) * time.Second)
	}
}

func acquireResidentLock(deviceID string) (*residentLock, bool, error) {
	if deviceID == "" {
		return nil, false, errors.New("ONE Key 设备编号无效")
	}
	return acquireNamedResidentLock(residentMutexName(deviceID))
}

func acquireNamedResidentLock(lockName string) (*residentLock, bool, error) {
	name, err := syscall.UTF16PtrFromString(lockName)
	if err != nil {
		return nil, false, errors.New("无法创建 ONE 驻留锁")
	}
	createMutex := syscall.NewLazyDLL("kernel32.dll").NewProc("CreateMutexW")
	handle, _, callErr := createMutex.Call(0, 0, uintptr(unsafe.Pointer(name)))
	if handle == 0 {
		return nil, false, fmt.Errorf("无法创建 ONE 驻留锁：%w", callErr)
	}
	lock := &residentLock{handle: syscall.Handle(handle)}
	if callErr == syscall.Errno(183) {
		lock.close()
		return nil, false, nil
	}
	return lock, true, nil
}

func hasArgument(name string) bool {
	for _, argument := range os.Args[1:] {
		if argument == name {
			return true
		}
	}
	return false
}

func argumentValue(name string) string {
	for index, argument := range os.Args[1:] {
		if argument == name && index+2 < len(os.Args) {
			return os.Args[index+2]
		}
	}
	return ""
}

func launchResidentCopy(deviceID, credentialPath string) error {
	launchName, err := machineMutexName("launch")
	if err != nil {
		return err
	}
	launch, acquired, err := acquireNamedResidentLock(launchName)
	if err != nil {
		return err
	}
	if !acquired {
		return errors.New("ONE 正在切换 Key，请稍后重试")
	}
	defer launch.close()
	if _, err := installationID(); err != nil {
		return err
	}
	source, err := os.Executable()
	if err != nil {
		return errors.New("无法定位 ONE.exe")
	}
	cacheRoot, err := os.UserCacheDir()
	if err != nil {
		return errors.New("无法访问当前用户目录")
	}
	installDirectory := filepath.Join(cacheRoot, "ONE")
	if err := os.MkdirAll(installDirectory, 0700); err != nil {
		return errors.New("无法安装 ONE 在场检测器")
	}
	target := filepath.Join(installDirectory, "ONEPresence-"+version+".exe")
	if !fileExists(target) {
		temporary := target + ".tmp"
		_ = os.Remove(temporary)
		input, openErr := os.Open(source)
		if openErr != nil {
			return errors.New("无法读取 ONE.exe")
		}
		output, createErr := os.OpenFile(temporary, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0700)
		if createErr != nil {
			input.Close()
			return errors.New("无法安装 ONE 在场检测器")
		}
		_, copyErr := io.Copy(output, input)
		closeOutputErr := output.Close()
		closeInputErr := input.Close()
		if copyErr != nil || closeOutputErr != nil || closeInputErr != nil {
			_ = os.Remove(temporary)
			return errors.New("无法复制 ONE 在场检测器")
		}
		if err := os.Rename(temporary, target); err != nil {
			_ = os.Remove(temporary)
			return errors.New("无法完成 ONE 在场检测器安装")
		}
	}
	pending, available, err := acquireNamedResidentLock(residentMutexName("activation:" + strings.ToUpper(credentialPath)))
	if err != nil {
		return err
	}
	if !available {
		return errors.New("请在已经打开的 ONE 页面中完成微信确认。")
	}
	pending.close()
	if err := stopMachineResidents(installDirectory); err != nil {
		return err
	}
	args := []string{residentArgument, "--device-id", deviceID, "--credential-path", credentialPath}
	if hasArgument("--one-update-resume") {
		args = append(args, "--one-update-resume")
	}
	command := exec.Command(target, args...)
	command.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x00000008}
	if err := command.Start(); err != nil {
		return errors.New("无法启动 ONE 在场检测器")
	}
	defer command.Process.Release()
	machineName, err := machineMutexName("presence")
	if err != nil {
		return err
	}
	for attempt := 0; attempt < 50; attempt++ {
		probe, free, err := acquireNamedResidentLock(machineName)
		if err != nil {
			return err
		}
		if !free {
			return nil
		}
		probe.close()
		time.Sleep(100 * time.Millisecond)
	}
	return errors.New("ONE 尚未启动成功，请重新打开 U 盘中的 ONE；不会启动第二个驻留程序")
}

func windowsActivation(path string) (keyActivation, error) {
	media, err := checkUSB(path)
	if err != nil {
		return keyActivation{}, err
	}
	return keyActivation{
		credential: path, media: media, moveExclusive: moveActivationFile, post: activationPost, pause: time.Sleep,
		checkMedia: func() error {
			current, err := checkUSB(path)
			if err == errNotUSB {
				mask, _, _ := logicalDrives.Call()
				if activationDriveMissing(filepath.VolumeName(path), uint32(mask)) {
					return errActivationEjected
				}
			}
			if err != nil || current != media {
				return errMediaChanged
			}
			return nil
		},
		open: func(page string) error {
			return exec.Command("rundll32.exe", "url.dll,FileProtocolHandler", page).Start()
		},
	}, nil
}

func confirmWindowsComputer(path, device string, control *machineControl) error {
	activation, err := windowsActivation(path)
	if err != nil {
		return err
	}
	current, err := loadCredential(path, device)
	if err != nil {
		return err
	}
	if current.VolumeUUID == "" {
		return nil
	}
	if current.VolumeUUID != activation.media.VolumeUUID {
		return errMediaChanged
	}
	lock, acquired, err := acquireNamedResidentLock(residentMutexName("activation:" + strings.ToUpper(path)))
	if err != nil {
		return err
	}
	if !acquired {
		return errors.New("请在已经打开的 ONE 页面中完成微信确认。")
	}
	defer lock.close()
	installation, err := installationID()
	if err != nil {
		return err
	}
	activation.pause = control.pause
	return activation.confirmComputer(installation, device, func() (ed25519.PrivateKey, error) {
		found, err := loadCredential(path, device)
		if !control.bind(nil) || err != nil || found != current {
			return nil, errMediaChanged
		}
		seed := activationBytes32(found.PrivateKeyRaw)
		if seed == nil {
			return nil, errActivationChanged
		}
		return ed25519.NewKeyFromSeed(seed), nil
	})
}

func findCredential() (string, error) {
	// A portable double-click belongs to this drive. Other drives may only be
	// searched later by an installed resident with a known device ID.
	missing := errors.New("没有找到 ONE Key，请确认 U 盘已插入，并且 Windows 版 ONE 位于 U 盘根目录")
	executable, err := os.Executable()
	if err != nil {
		return "", missing
	}
	directory := filepath.Dir(executable)
	path := filepath.Join(directory, ".one", "credential.json")
	activation, err := windowsActivation(path)
	if err != nil {
		return "", err
	}
	if !activationAbsent(path) {
		return path, nil
	}
	if filepath.Dir(directory) != directory || len(filepath.VolumeName(directory)) != 2 ||
		hasArgument("--one-update-resume") || hasArgument("--device-id") || hasArgument("--credential-path") {
		return "", missing
	}
	if !activation.required() {
		return "", missing
	}
	lock, acquired, err := acquireNamedResidentLock(residentMutexName("activation:" + strings.ToUpper(path)))
	if err != nil {
		return "", err
	}
	if !acquired {
		return "", errors.New("ONE 正在激活，请在已打开的浏览器中完成微信确认。")
	}
	defer lock.close()
	installation, err := installationID()
	if err != nil {
		return "", err
	}
	device, err := activation.run(installation)
	if err != nil {
		return "", err
	}
	if _, err = loadCredential(path, device); err != nil {
		return "", err
	}
	return path, nil
}

func moveActivationFile(source, target string) error {
	from, err := syscall.UTF16PtrFromString(source)
	if err != nil {
		return err
	}
	to, err := syscall.UTF16PtrFromString(target)
	if err != nil {
		return err
	}
	// Unlike the runtime updater, this write must never replace a file.
	return syscall.MoveFile(from, to)
}

func findCredentialForDevice(expectedDeviceID string) string {
	candidates := make([]string, 0, 24)
	executable, err := os.Executable()
	if err == nil {
		candidates = append(candidates, filepath.Join(filepath.Dir(executable), ".one", "credential.json"))
	}
	for drive := 'D'; drive <= 'Z'; drive++ {
		candidates = append(candidates, fmt.Sprintf("%c:\\.one\\credential.json", drive))
	}
	for _, candidate := range candidates {
		if _, err := loadCredential(candidate, expectedDeviceID); err == nil {
			return candidate
		}
	}
	return ""
}

func loadCredential(path string, expectedDeviceID string) (deviceCredential, error) {
	media, err := checkUSB(path)
	if err != nil {
		return deviceCredential{}, err
	}
	return readCredential(path, expectedDeviceID, media)
}

func readCredential(path, expectedDeviceID string, media keyMedia) (deviceCredential, error) {
	data, err := activationRead(path)
	if err != nil {
		return deviceCredential{}, errors.New("ONE Key 已拔出或凭证不存在")
	}
	var credential deviceCredential
	if err := json.Unmarshal(data, &credential); err != nil {
		return deviceCredential{}, errors.New("ONE Key 凭证格式无效")
	}
	if credential.Version != 1 || credential.DeviceID == "" || credential.PrivateKeyRaw == "" || credential.ServerBaseURL == "" {
		return deviceCredential{}, errors.New("ONE Key 凭证不完整")
	}
	if expectedDeviceID != "" && credential.DeviceID != expectedDeviceID {
		return deviceCredential{}, errors.New("ONE Key 凭证不匹配")
	}
	if credential.VolumeUUID != "" && credential.VolumeUUID != media.VolumeUUID {
		return deviceCredential{}, errMediaChanged
	}
	if media.VolumeUUID != "" && credential.ServerBaseURL != activationOrigin {
		return deviceCredential{}, errMediaChanged
	}
	credential.VolumeUUID = media.VolumeUUID
	parsed, err := url.Parse(credential.ServerBaseURL)
	if err != nil || (parsed.Scheme != "https" && parsed.Hostname() != "localhost") {
		return deviceCredential{}, errors.New("ONE 服务地址无效")
	}
	return credential, nil
}

func signNonce(nonce, credentialPath, deviceID string) (string, error) {
	credential, err := loadCredential(credentialPath, deviceID)
	if err != nil {
		return "", err
	}
	return credential.sign(nonce)
}

func (credential deviceCredential) sign(nonce string) (string, error) {
	privateSeed, err := base64.RawURLEncoding.DecodeString(credential.PrivateKeyRaw)
	if err != nil || len(privateSeed) != ed25519.SeedSize {
		return "", errors.New("ONE Key 私钥格式无效")
	}
	nonceBytes, err := base64.RawURLEncoding.DecodeString(nonce)
	if err != nil {
		return "", errors.New("ONE Key 挑战格式无效")
	}
	signature := ed25519.Sign(ed25519.NewKeyFromSeed(privateSeed), nonceBytes)
	return base64.RawURLEncoding.EncodeToString(signature), nil
}

func connectLauncher(base, credentialPath, deviceID string) (*websocket.Conn, error) {
	computerID, err := installationID()
	if err != nil {
		return nil, err
	}
	mounted, err := loadCredential(credentialPath, deviceID)
	if err != nil {
		return nil, err
	}
	endpoint, err := url.Parse(base)
	if err != nil {
		return nil, errors.New("ONE 服务地址无效")
	}
	if endpoint.Scheme == "https" {
		endpoint.Scheme = "wss"
	} else {
		endpoint.Scheme = "ws"
	}
	endpoint.Path = "/api/one-key/launcher"
	query := endpoint.Query()
	query.Set("deviceId", deviceID)
	query.Set("installationId", computerID)
	endpoint.RawQuery = query.Encode()

	dialer := websocket.Dialer{HandshakeTimeout: 10 * time.Second}
	connection, _, err := dialer.Dial(endpoint.String(), nil)
	if err != nil {
		return nil, fmt.Errorf("无法连接 ONE 服务：%w", err)
	}
	connection.SetReadDeadline(time.Now().Add(8 * time.Second))
	var challenge socketMessage
	if err := connection.ReadJSON(&challenge); err != nil {
		connection.Close()
		return nil, err
	}
	if challenge.Type != "auth_challenge" || challenge.ChallengeID == "" || challenge.Nonce == "" {
		connection.Close()
		return nil, errors.New("ONE 在线验证握手失败")
	}
	signature, err := signNonce(challenge.Nonce, credentialPath, deviceID)
	if err != nil {
		connection.Close()
		return nil, err
	}
	if err := connection.WriteJSON(socketResponse{Type: "auth_response", VolumeUUID: mounted.VolumeUUID, ChallengeID: challenge.ChallengeID, Signature: signature, Capabilities: launcherCapabilities(), Platform: "windows", Architecture: "amd64", Version: version, UpdateProtocol: 1}); err != nil {
		connection.Close()
		return nil, errors.New("ONE 在线验证发送失败")
	}
	var ready socketMessage
	if err := connection.ReadJSON(&ready); err != nil {
		connection.Close()
		return nil, err
	}
	if ready.Type != "ready" || ready.DeviceID != deviceID {
		connection.Close()
		return nil, errors.New("ONE Key 在线验证失败")
	}
	connection.SetReadDeadline(time.Now().Add(100 * time.Second))
	connection.SetPingHandler(func(data string) error {
		connection.SetReadDeadline(time.Now().Add(100 * time.Second))
		return connection.WriteControl(websocket.PongMessage, []byte(data), time.Now().Add(5*time.Second))
	})
	return connection, nil
}

func serveProofs(connection *websocket.Conn, credentialPath, deviceID string) (result error) {
	return serveProofsWithInstaller(connection, credentialPath, deviceID, loadCredential, installRuntimeUpdate)
}

func serveProofsWithInstaller(connection *websocket.Conn, credentialPath, deviceID string, load func(string, string) (deviceCredential, error), install func(runtimeUpdateArtifact, string, func(string)) error) (result error) {
	return serveProofsWithWorkspaceChooser(connection, credentialPath, deviceID, load, install, chooseWorkspace, chooseProjectWorkspace)
}

func serveProofsWithWorkspaceChooser(connection *websocket.Conn, credentialPath, deviceID string, load func(string, string) (deviceCredential, error), install func(runtimeUpdateArtifact, string, func(string)) error, choose func() (string, error), projectChooser ...func() (string, error)) (result error) {
	chooseProject := choose
	if len(projectChooser) > 0 {
		chooseProject = projectChooser[0]
	}
	defer connection.Close()
	writer := &socketWriter{connection: connection}
	executor := &localExecutor{commands: make(map[string]*exec.Cmd)}
	configuration := make(chan struct{}, 1)
	active := make(chan struct{})
	var activeOnce sync.Once
	invalidate := func() { activeOnce.Do(func() { close(active) }) }
	removed := make(chan struct{})
	resumed := make(chan struct{})
	stopMonitor := make(chan struct{})
	defer close(stopMonitor)
	var update *installJob
	defer func() {
		if update != nil {
			_ = connection.Close()
			result = update.wait()
		}
	}()
	// Invalidate folder authorization before a potentially slow installer join.
	defer invalidate()
	go func() {
		ticker := time.NewTicker(500 * time.Millisecond)
		defer ticker.Stop()
		lastTick := time.Now().UnixMilli()
		for {
			select {
			case <-stopMonitor:
				return
			case <-ticker.C:
				now := time.Now().UnixMilli()
				if now-lastTick > 5000 {
					close(resumed)
					invalidate()
					connection.Close()
					return
				}
				lastTick = now
				if _, err := load(credentialPath, deviceID); err != nil {
					invalidate()
					connection.Close()
					close(removed)
					return
				}
			}
		}
	}()

	for {
		var message socketMessage
		if err := connection.ReadJSON(&message); err != nil {
			invalidate()
			// Join a committed/ongoing file operation even if the transport died.
			// A reconnect must never start another writer over this installer.
			if update != nil {
				return update.wait()
			}
			select {
			case <-resumed:
				return errPresenceResume
			case <-removed:
				return nil
			default:
				return err
			}
		}
		if message.ProjectKey != "" && (message.Type == "local_configuration" || message.Type == "local_prepare" || message.Type == "tool_request") {
			if message.Type == "local_configuration" {
				message.TaskID = "device_settings"
			}
			if message.RequestID == "" || message.TaskID == "" {
				continue
			}
			fail := func() {
				_ = writer.json(map[string]any{"type": "local_error", "requestId": message.RequestID, "taskId": message.TaskID, "error": "本机正在更新或选择工作文件夹，请完成后再试"})
			}
			if update != nil {
				fail()
				continue
			}
			select {
			case configuration <- struct{}{}:
			default:
				fail()
				continue
			}
			// Confine each project operation to its own remembered folder.
			// No shell commands or mutation of the default executor's root.
			go func(request socketMessage) {
				response, err := projectLocalRequest(deviceID, request, chooseProject, func() error {
					select {
					case <-active:
						return errors.New("本机连接已断开")
					default:
					}
					_, err := load(credentialPath, deviceID)
					return err
				})
				if err != nil {
					response = map[string]any{"type": "local_error", "error": err.Error()}
				}
				response["taskId"], response["requestId"] = request.TaskID, request.RequestID
				<-configuration
				_ = writer.json(response)
			}(message)
			continue
		}
		switch message.Type {
		case "request_challenge":
			mounted, err := load(credentialPath, deviceID)
			if err != nil {
				return err
			}
			signature, err := mounted.sign(message.Nonce)
			if err != nil {
				return err
			}
			if err := writer.json(socketResponse{Type: "proof_response", ChallengeID: message.ChallengeID, Signature: signature}); err != nil {
				return err
			}
		case "runtime_recovery_ack":
			journal, _ := windowsRecoveryJournal(deviceID)
			_ = acknowledgeRuntimeRecovery(credentialPath, journal, message.RequestID)
		case "local_configuration":
			if message.RequestID == "" {
				continue
			}
			if update != nil {
				_ = writer.json(map[string]any{"type": "local_error", "taskId": "device_settings", "requestId": message.RequestID, "error": "ONE 正在更新，请完成后再设置工作文件夹"})
				continue
			}
			select {
			case configuration <- struct{}{}:
			default:
				_ = writer.json(map[string]any{"type": "local_error", "taskId": "device_settings", "requestId": message.RequestID, "error": "本机正在选择工作文件夹，请先完成电脑上的选择窗口"})
				continue
			}
			// Native folder selection must not block the socket's Key proofs.
			go func(request socketMessage) {
				selected, err := executor.configure(deviceID, request.Change, choose, func() error {
					select {
					case <-active:
						return errors.New("本机连接已断开，请重新连接后选择工作文件夹")
					default:
					}
					_, err := load(credentialPath, deviceID)
					return err
				})
				response := map[string]any{"type": "local_ready", "taskId": "device_settings", "requestId": request.RequestID, "targetName": selected, "output": selected}
				if err != nil {
					response["type"], response["error"] = "local_error", err.Error()
				}
				<-configuration
				_ = writer.json(response)
			}(message)
		case "local_prepare":
			root, err := executor.prepare(deviceID)
			if err != nil {
				_ = writer.json(map[string]any{"type": "local_error", "taskId": message.TaskID, "requestId": message.RequestID, "error": err.Error()})
				continue
			}
			_ = writer.json(map[string]any{"type": "local_ready", "taskId": message.TaskID, "requestId": message.RequestID, "targetName": filepath.Base(root)})
		case "tool_request":
			go func(request socketMessage) {
				output, err := executor.execute(request.TaskID, request.Tool, request.Arguments)
				response := map[string]any{"type": "tool_result", "taskId": request.TaskID, "requestId": request.RequestID, "ok": err == nil, "output": output}
				if err != nil {
					response["error"] = err.Error()
				}
				_ = writer.json(response)
			}(message)
		case "update_install":
			if message.RequestID == "" || update != nil {
				continue
			}
			// The HTTP request may time out before the native picker closes. Keep
			// local update and directory writes mutually exclusive after timeout.
			if len(configuration) > 0 {
				_ = writer.json(map[string]any{"type": "update_event", "requestId": message.RequestID, "status": "failed", "error": "本机正在选择工作文件夹，请完成电脑上的选择窗口后再更新 ONE"})
				continue
			}
			request := message
			update = startInstallJob(func() error {
				artifact, err := verifyRuntimeUpdate(request.Envelope)
				artifact.RequestID = request.RequestID
				if err == nil {
					_ = writer.json(map[string]any{"type": "update_event", "requestId": request.RequestID, "status": "downloading"})
					err = install(artifact, credentialPath, func(status string) {
						_ = writer.json(map[string]any{"type": "update_event", "requestId": request.RequestID, "status": status})
					})
				}
				var installed *runtimeUpdateInstalled
				if errors.As(err, &installed) {
					_ = writer.json(map[string]any{"type": "update_event", "requestId": request.RequestID, "status": "completed"})
					return installed
				}
				if err != nil {
					_ = writer.json(map[string]any{"type": "update_event", "requestId": request.RequestID, "status": "failed", "error": err.Error()})
					return err
				}
				return nil
			}, func() { _ = connection.Close() })
		case "execution_cancel":
			executor.cancel(message.TaskID)
		case "execution_start", "execution_continue":
			_ = writer.json(map[string]string{
				"type":   "execution_event",
				"taskId": message.TaskID,
				"kind":   "error",
				"text":   "当前 Windows 测试版暂未包含本机执行组件",
				"status": "failed",
			})
		}
	}
}

func compareVersions(left, right string) (int, error) {
	parse := func(value string) ([]int, error) {
		parts := strings.Split(value, ".")
		if len(parts) < 2 || len(parts) > 4 {
			return nil, errors.New("更新版本格式无效")
		}
		result := make([]int, len(parts))
		for index, part := range parts {
			if part == "" || (len(part) > 1 && part[0] == '0') {
				return nil, errors.New("更新版本格式无效")
			}
			parsed, err := strconv.Atoi(part)
			if err != nil || parsed < 0 {
				return nil, errors.New("更新版本格式无效")
			}
			result[index] = parsed
		}
		return result, nil
	}
	a, err := parse(left)
	if err != nil {
		return 0, err
	}
	b, err := parse(right)
	if err != nil {
		return 0, err
	}
	for index := 0; index < max(len(a), len(b)); index++ {
		av, bv := 0, 0
		if index < len(a) {
			av = a[index]
		}
		if index < len(b) {
			bv = b[index]
		}
		if av < bv {
			return -1, nil
		}
		if av > bv {
			return 1, nil
		}
	}
	return 0, nil
}

func verifyRuntimeUpdate(envelope signedRuntimeUpdate) (runtimeUpdateArtifact, error) {
	publicKey, err := base64.RawURLEncoding.DecodeString(updatePublicKeyRaw)
	if err != nil || len(publicKey) != ed25519.PublicKeySize {
		return runtimeUpdateArtifact{}, errors.New("ONE 更新公钥无效")
	}
	payloadBytes, err := base64.RawURLEncoding.DecodeString(envelope.Payload)
	if err != nil || len(payloadBytes) == 0 || len(payloadBytes) > 128*1024 {
		return runtimeUpdateArtifact{}, errors.New("ONE 更新清单无效")
	}
	signature, err := base64.RawURLEncoding.DecodeString(envelope.Signature)
	if err != nil || !ed25519.Verify(ed25519.PublicKey(publicKey), payloadBytes, signature) {
		return runtimeUpdateArtifact{}, errors.New("ONE 更新签名无效")
	}
	var payload runtimeUpdatePayload
	if json.Unmarshal(payloadBytes, &payload) != nil || payload.SchemaVersion != 1 || payload.Channel != "stable" || len(payload.Artifacts) == 0 || len(payload.Artifacts) > 12 {
		return runtimeUpdateArtifact{}, errors.New("ONE 更新清单无效")
	}
	var selected runtimeUpdateArtifact
	for _, item := range payload.Artifacts {
		if item.Platform != "windows" || item.Architecture != "amd64" {
			continue
		}
		parsedURL, urlErr := url.Parse(item.URL)
		if urlErr != nil || parsedURL.Scheme != "https" || parsedURL.User != nil || parsedURL.Fragment != "" || item.Size <= 0 || item.Size > 512*1024*1024 || len(item.SHA256) != 64 {
			return runtimeUpdateArtifact{}, errors.New("ONE 更新制品无效")
		}
		hashBytes, hashErr := hex.DecodeString(item.SHA256)
		if hashErr != nil || len(hashBytes) != sha256.Size {
			return runtimeUpdateArtifact{}, errors.New("ONE 更新制品无效")
		}
		comparison, versionErr := compareVersions(item.Version, version)
		if versionErr != nil {
			return runtimeUpdateArtifact{}, versionErr
		}
		if comparison <= 0 {
			continue
		}
		if selected.Version == "" {
			selected = item
			continue
		}
		newer, _ := compareVersions(item.Version, selected.Version)
		if newer > 0 {
			selected = item
		}
	}
	if selected.Version == "" {
		return runtimeUpdateArtifact{}, errors.New("没有适用于这台电脑的新版 ONE")
	}
	return selected, nil
}

func copyAndHash(destination string, source io.Reader, maximum int64) (int64, string, error) {
	output, err := os.OpenFile(destination, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0700)
	if err != nil {
		return 0, "", err
	}
	var digest hash.Hash = sha256.New()
	written, copyErr := io.Copy(io.MultiWriter(output, digest), io.LimitReader(source, maximum+1))
	if copyErr == nil {
		copyErr = output.Sync()
	}
	closeErr := output.Close()
	if copyErr != nil {
		return written, "", copyErr
	}
	if closeErr != nil {
		return written, "", closeErr
	}
	return written, fmt.Sprintf("%x", digest.Sum(nil)), nil
}

func copyFile(source string, destination string) error {
	input, err := os.Open(source)
	if err != nil {
		return err
	}
	defer input.Close()
	output, err := os.OpenFile(destination, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0700)
	if err != nil {
		return err
	}
	_, copyErr := io.Copy(output, input)
	if copyErr == nil {
		copyErr = output.Sync()
	}
	closeErr := output.Close()
	if copyErr != nil {
		return copyErr
	}
	return closeErr
}

func installRuntimeUpdate(artifact runtimeUpdateArtifact, credentialPath string, progress func(string)) error {
	original, err := loadCredential(credentialPath, "")
	if err != nil {
		return err
	}
	validTarget := func() bool {
		current, err := loadCredential(credentialPath, original.DeviceID)
		return err == nil && current == original
	}
	credentialBefore, err := os.ReadFile(credentialPath)
	if err != nil {
		return errors.New("请确认 ONE Key 仍然插着")
	}
	request, err := http.NewRequest(http.MethodGet, artifact.URL, nil)
	if err != nil {
		return errors.New("ONE 更新地址无效")
	}
	client := &http.Client{Timeout: 4 * time.Minute}
	response, err := client.Do(request)
	if err != nil {
		return fmt.Errorf("下载 ONE 更新失败：%w", err)
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return fmt.Errorf("下载 ONE 更新失败（%d）", response.StatusCode)
	}
	if !validTarget() {
		return errMediaChanged
	}
	volumeRoot := filepath.Dir(filepath.Dir(credentialPath))
	target := filepath.Join(volumeRoot, "ONE for Windows.exe")
	if !fileExists(target) {
		return errors.New("U 盘中没有找到 Windows 启动器")
	}
	// Keep the install rename inside the volume root. Cross-parent directory
	// moves can damage FAT32 parent metadata, so the verified temporary file is
	// a hidden sibling of the public launcher.
	staging := filepath.Join(volumeRoot, ".one-windows-update.exe")
	_ = os.Remove(staging)
	written, checksum, err := copyAndHash(staging, response.Body, artifact.Size)
	if err != nil {
		_ = os.Remove(staging)
		return errors.New("无法写入 ONE 更新")
	}
	progress("verifying")
	if written != artifact.Size || !strings.EqualFold(checksum, artifact.SHA256) {
		_ = os.Remove(staging)
		return errors.New("ONE 更新文件校验失败")
	}
	credentialAfter, err := os.ReadFile(credentialPath)
	if err != nil || !bytes.Equal(credentialBefore, credentialAfter) || !validTarget() {
		_ = os.Remove(staging)
		return errors.New("ONE Key 凭证状态发生变化，更新已停止")
	}
	backupDirectory := filepath.Join(filepath.Dir(credentialPath), "update-backups")
	if err := os.MkdirAll(backupDirectory, 0700); err != nil {
		_ = os.Remove(staging)
		return errors.New("无法准备 ONE 更新备份")
	}
	backup := filepath.Join(backupDirectory, "ONE-for-Windows-"+version+".exe")
	_ = os.Remove(backup)
	progress("installing")
	if err := copyFile(target, backup); err != nil {
		_ = os.Remove(staging)
		return errors.New("无法备份当前 Windows 启动器")
	}
	if !validTarget() {
		return errMediaChanged
	}
	credential := original
	journal, err := windowsRecoveryJournal(credential.DeviceID)
	if err != nil {
		return err
	}
	if err = saveRuntimeRecovery(credentialPath, backup, staging, journal, artifact.RequestID, artifact.Version); err != nil {
		return errors.New("无法保存更新恢复记录，旧版保持不变")
	}
	if err := replaceRuntimeFile(staging, target); err != nil {
		if recoverErr := recoverWindowsRuntime(credentialPath, credential.DeviceID); recoverErr != nil {
			return errors.New("更新已暂停，请插回同一枚 ONE Key；连接恢复后会自动校验或恢复启动器")
		}
		return errors.New("无法安装新版 Windows 启动器，旧版已保留")
	}
	if err := recoverWindowsRuntime(credentialPath, credential.DeviceID); err != nil {
		return errors.New("更新已暂停，请插回同一枚 ONE Key后继续")
	}
	return &runtimeUpdateInstalled{target: target, backup: backup}
}

func windowsRecoveryJournal(deviceID string) (string, error) {
	root, err := os.UserConfigDir()
	if err != nil {
		return "", err
	}
	digest := sha256.Sum256([]byte(deviceID))
	return filepath.Join(root, "ONE", "runtime-recovery-"+hex.EncodeToString(digest[:])+".json"), nil
}
func recoverWindowsRuntime(credential, deviceID string) error {
	if _, err := loadCredential(credential, deviceID); err != nil {
		return err
	}
	journal, err := windowsRecoveryJournal(deviceID)
	if err != nil {
		return err
	}
	return recoverRuntimeFiles(credential, journal, copyFile, replaceRuntimeFile)
}
func replaceRuntimeFile(source, target string) error {
	from, err := syscall.UTF16PtrFromString(source)
	if err != nil {
		return err
	}
	to, err := syscall.UTF16PtrFromString(target)
	if err != nil {
		return err
	}
	// Atomic replacement; never delete the working launcher before the new file
	// is ready. WRITE_THROUGH requests disk flush, but cannot repair failing media.
	result, _, callErr := syscall.NewLazyDLL("kernel32.dll").NewProc("MoveFileExW").Call(uintptr(unsafe.Pointer(from)), uintptr(unsafe.Pointer(to)), 0x1|0x8)
	if result == 0 {
		return callErr
	}
	return nil
}

func (executor *localExecutor) prepare(deviceID string) (string, error) {
	executor.mutex.Lock()
	defer executor.mutex.Unlock()
	saved := loadSavedWorkspace(deviceID)
	if executor.root != "" && executor.root != saved {
		return "", errors.New("ONE 工作文件夹已更换，请重新连接后继续；本轮尚未操作文件")
	}
	selected, err := resolveWorkFolder(saved, directoryExists, chooseWorkspace, func(path string) error { return saveWorkspace(deviceID, path) })
	if err != nil {
		return "", err
	}
	executor.root = selected
	return selected, nil
}

func (executor *localExecutor) configure(deviceID string, change bool, choose func() (string, error), authorize func() error) (string, error) {
	executor.mutex.Lock()
	defer executor.mutex.Unlock()
	if err := authorize(); err != nil {
		return "", err
	}
	selected, err := configureWorkFolder(loadSavedWorkspace(deviceID), change, directoryExists, choose, func(path string) error {
		if err := authorize(); err != nil {
			return err
		}
		return saveWorkspace(deviceID, path)
	})
	if err != nil {
		return "", err
	}
	if change {
		executor.root = selected
	}
	return selected, nil
}

func (executor *localExecutor) execute(taskID, tool string, arguments map[string]any) (string, error) {
	executor.mutex.Lock()
	root := executor.root
	executor.mutex.Unlock()
	if root == "" || !directoryExists(root) {
		return "", errors.New("尚未选择可操作文件夹")
	}
	switch tool {
	case "list_files":
		return listFiles(root, stringArgument(arguments, "path", "."), intArgument(arguments, "maxDepth", 2, 1, 4))
	case "read_file":
		return readFile(root, stringArgument(arguments, "path", ""), intArgument(arguments, "startLine", 1, 1, 1_000_000), intArgument(arguments, "endLine", 500, 1, 1_000_000))
	case "search_text":
		return searchText(root, stringArgument(arguments, "path", "."), stringArgument(arguments, "query", ""), intArgument(arguments, "maxResults", 80, 1, 200), boolArgument(arguments, "caseSensitive"))
	case "write_file":
		return writeFile(root, stringArgument(arguments, "path", ""), stringArgument(arguments, "content", ""))
	case "replace_in_file":
		return replaceInFile(root, stringArgument(arguments, "path", ""), stringArgument(arguments, "oldText", ""), stringArgument(arguments, "newText", ""))
	case "run_command":
		return executor.runCommand(taskID, root, stringArgument(arguments, "command", ""), intArgument(arguments, "timeoutSeconds", 60, 1, 120))
	default:
		return "", fmt.Errorf("不支持本机工具：%s", tool)
	}
}

func (executor *localExecutor) cancel(taskID string) {
	executor.mutex.Lock()
	command := executor.commands[taskID]
	executor.mutex.Unlock()
	if command != nil && command.Process != nil {
		_ = exec.Command("taskkill.exe", "/PID", strconv.Itoa(command.Process.Pid), "/T", "/F").Run()
		_ = command.Process.Kill()
	}
}

func listFiles(root, relative string, maxDepth int) (string, error) {
	target, err := resolveAuthorizedPath(root, relative, true)
	if err != nil {
		return "", err
	}
	info, err := os.Stat(target)
	if err != nil || !info.IsDir() {
		return "", errors.New("目标不是文件夹")
	}
	entries := make([]string, 0, 256)
	err = filepath.WalkDir(target, func(path string, entry fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return nil
		}
		relativeToTarget, _ := filepath.Rel(target, path)
		depth := 0
		if relativeToTarget != "." {
			depth = strings.Count(relativeToTarget, string(os.PathSeparator)) + 1
		}
		if entry.IsDir() && depth > 0 && (entry.Name() == ".git" || entry.Name() == "node_modules") {
			return filepath.SkipDir
		}
		if depth > maxDepth {
			if entry.IsDir() {
				return filepath.SkipDir
			}
			return nil
		}
		workspacePath, _ := filepath.Rel(root, path)
		label := filepath.ToSlash(workspacePath)
		if entry.IsDir() {
			label += "/"
		}
		entries = append(entries, label)
		if len(entries) >= 2000 {
			return errors.New("__ONE_LIST_LIMIT__")
		}
		return nil
	})
	if err != nil && err.Error() != "__ONE_LIST_LIMIT__" {
		return "", err
	}
	sort.Strings(entries)
	if len(entries) == 0 {
		return "（空文件夹）", nil
	}
	return strings.Join(entries, "\n"), nil
}

func readFile(root, relative string, startLine, endLine int) (string, error) {
	if relative == "" {
		return "", errors.New("缺少文件路径")
	}
	target, err := resolveAuthorizedPath(root, relative, true)
	if err != nil {
		return "", err
	}
	info, err := os.Stat(target)
	if err != nil || info.IsDir() {
		return "", errors.New("目标不是文件")
	}
	if info.Size() > 2*1024*1024 {
		return "", errors.New("首版单次只能读取不超过 2MB 的文本文件")
	}
	data, err := os.ReadFile(target)
	if err != nil {
		return "", err
	}
	if bytes.IndexByte(data, 0) >= 0 || !utf8.Valid(data) {
		return "", errors.New("当前只支持 UTF-8 文本文件")
	}
	lines := strings.Split(strings.ReplaceAll(string(data), "\r\n", "\n"), "\n")
	if startLine > len(lines) {
		return fmt.Sprintf("文件共 %d 行，起始行超出范围", len(lines)), nil
	}
	if endLine < startLine {
		endLine = startLine
	}
	if endLine-startLine > 1999 {
		endLine = startLine + 1999
	}
	if endLine > len(lines) {
		endLine = len(lines)
	}
	result := make([]string, 0, endLine-startLine+1)
	for index := startLine - 1; index < endLine; index++ {
		result = append(result, fmt.Sprintf("%d: %s", index+1, lines[index]))
	}
	return strings.Join(result, "\n"), nil
}

func searchText(root, relative, query string, maxResults int, caseSensitive bool) (string, error) {
	if query == "" {
		return "", errors.New("搜索文字不能为空")
	}
	target, err := resolveAuthorizedPath(root, relative, true)
	if err != nil {
		return "", err
	}
	needle := query
	if !caseSensitive {
		needle = strings.ToLower(needle)
	}
	results := make([]string, 0, maxResults)
	err = filepath.WalkDir(target, func(path string, entry fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return nil
		}
		if entry.IsDir() {
			if path != target && (entry.Name() == ".git" || entry.Name() == "node_modules") {
				return filepath.SkipDir
			}
			return nil
		}
		info, err := entry.Info()
		if err != nil || info.Size() > 1024*1024 {
			return nil
		}
		data, err := os.ReadFile(path)
		if err != nil || bytes.IndexByte(data, 0) >= 0 || !utf8.Valid(data) {
			return nil
		}
		for lineIndex, line := range strings.Split(strings.ReplaceAll(string(data), "\r\n", "\n"), "\n") {
			haystack := line
			if !caseSensitive {
				haystack = strings.ToLower(haystack)
			}
			if strings.Contains(haystack, needle) {
				relativePath, _ := filepath.Rel(root, path)
				results = append(results, fmt.Sprintf("%s:%d: %s", filepath.ToSlash(relativePath), lineIndex+1, truncate(line, 500)))
				if len(results) >= maxResults {
					return errors.New("__ONE_SEARCH_LIMIT__")
				}
			}
		}
		return nil
	})
	if err != nil && err.Error() != "__ONE_SEARCH_LIMIT__" {
		return "", err
	}
	if len(results) == 0 {
		return "没有找到匹配内容", nil
	}
	return strings.Join(results, "\n"), nil
}

func writeFile(root, relative, content string) (string, error) {
	if relative == "" {
		return "", errors.New("缺少文件路径")
	}
	if len(content) > 2*1024*1024 {
		return "", errors.New("首版单次写入不能超过 2MB")
	}
	target, err := resolveAuthorizedPath(root, relative, false)
	if err != nil {
		return "", err
	}
	if !approve("ONE 请求写入文件", fmt.Sprintf("文件：%s\n大小：%d 字节\n\n允许 ONE 创建或覆盖这个文件吗？", relative, len(content))) {
		return "", errors.New("用户拒绝写入文件")
	}
	if err := os.MkdirAll(filepath.Dir(target), 0755); err != nil {
		return "", err
	}
	if err := os.WriteFile(target, []byte(content), 0644); err != nil {
		return "", err
	}
	return fmt.Sprintf("已写入 %s（%d 字节）", filepath.ToSlash(relative), len(content)), nil
}

func replaceInFile(root, relative, oldText, newText string) (string, error) {
	if relative == "" || oldText == "" {
		return "", errors.New("文件路径和待替换文字不能为空")
	}
	target, err := resolveAuthorizedPath(root, relative, true)
	if err != nil {
		return "", err
	}
	data, err := os.ReadFile(target)
	if err != nil {
		return "", err
	}
	if len(data) > 2*1024*1024 || bytes.IndexByte(data, 0) >= 0 || !utf8.Valid(data) {
		return "", errors.New("当前只支持不超过 2MB 的 UTF-8 文本文件")
	}
	count := strings.Count(string(data), oldText)
	if count == 0 {
		return "", errors.New("没有找到完全一致的待替换文字，请重新读取文件")
	}
	if count > 1 {
		return "", fmt.Errorf("待替换文字出现了 %d 次，请提供更具体的内容", count)
	}
	if !approve("ONE 请求修改文件", fmt.Sprintf("文件：%s\n替换 %d 个字符为 %d 个字符\n\n允许 ONE 修改这个文件吗？", relative, len([]rune(oldText)), len([]rune(newText)))) {
		return "", errors.New("用户拒绝修改文件")
	}
	updated := strings.Replace(string(data), oldText, newText, 1)
	if err := os.WriteFile(target, []byte(updated), 0644); err != nil {
		return "", err
	}
	return fmt.Sprintf("已修改 %s", filepath.ToSlash(relative)), nil
}

func (executor *localExecutor) runCommand(taskID, root, command string, timeoutSeconds int) (string, error) {
	if strings.TrimSpace(command) == "" {
		return "", errors.New("命令不能为空")
	}
	if len(command) > 4000 {
		return "", errors.New("命令过长")
	}
	if !approve("ONE 请求运行命令", fmt.Sprintf("工作目录：%s\n\n%s\n\n命令可能访问授权文件夹以外的内容。确认运行吗？", root, command)) {
		return "", errors.New("用户拒绝运行命令")
	}
	ctx, cancel := context.WithTimeout(context.Background(), time.Duration(timeoutSeconds)*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, "powershell.exe", "-NoLogo", "-NoProfile", "-NonInteractive", "-Command", command)
	cmd.Dir = root
	buffer := &limitedBuffer{limit: 120_000}
	cmd.Stdout = buffer
	cmd.Stderr = buffer
	executor.mutex.Lock()
	executor.commands[taskID] = cmd
	executor.mutex.Unlock()
	err := cmd.Run()
	executor.mutex.Lock()
	delete(executor.commands, taskID)
	executor.mutex.Unlock()
	output := strings.TrimSpace(buffer.String())
	if ctx.Err() == context.DeadlineExceeded {
		return output, fmt.Errorf("命令超过 %d 秒，已停止", timeoutSeconds)
	}
	if err != nil {
		return output, fmt.Errorf("命令执行失败：%v\n%s", err, output)
	}
	if output == "" {
		output = "命令执行成功（没有输出）"
	}
	return output, nil
}

type limitedBuffer struct {
	buffer bytes.Buffer
	limit  int
}

func (value *limitedBuffer) Write(data []byte) (int, error) {
	original := len(data)
	remaining := value.limit - value.buffer.Len()
	if remaining > 0 {
		if len(data) > remaining {
			data = data[:remaining]
		}
		_, _ = value.buffer.Write(data)
	}
	return original, nil
}
func (value *limitedBuffer) String() string {
	result := value.buffer.String()
	if value.buffer.Len() >= value.limit {
		result += "\n[输出已截断]"
	}
	return result
}

func resolveAuthorizedPath(root, relative string, mustExist bool) (string, error) {
	if strings.ContainsRune(relative, 0) || filepath.IsAbs(relative) || filepath.VolumeName(relative) != "" {
		return "", errors.New("只允许使用授权文件夹内的相对路径")
	}
	rootReal, err := filepath.EvalSymlinks(root)
	if err != nil {
		return "", errors.New("授权文件夹已不可用")
	}
	rootReal, _ = filepath.Abs(rootReal)
	candidate, err := filepath.Abs(filepath.Join(rootReal, filepath.Clean(relative)))
	if err != nil {
		return "", errors.New("文件路径无效")
	}
	if err := ensureInside(rootReal, candidate); err != nil {
		return "", err
	}
	if mustExist {
		resolved, err := filepath.EvalSymlinks(candidate)
		if err != nil {
			return "", errors.New("文件或文件夹不存在")
		}
		if err := ensureInside(rootReal, resolved); err != nil {
			return "", err
		}
		return resolved, nil
	}
	if _, err := os.Lstat(candidate); err == nil {
		resolved, err := filepath.EvalSymlinks(candidate)
		if err != nil {
			return "", errors.New("目标文件路径不可用")
		}
		if err := ensureInside(rootReal, resolved); err != nil {
			return "", err
		}
		return resolved, nil
	} else if !os.IsNotExist(err) {
		return "", errors.New("目标文件路径不可用")
	}
	parent := filepath.Dir(candidate)
	for !directoryExists(parent) {
		next := filepath.Dir(parent)
		if next == parent {
			return "", errors.New("文件路径无效")
		}
		parent = next
	}
	resolvedParent, err := filepath.EvalSymlinks(parent)
	if err != nil {
		return "", errors.New("目标文件夹不可用")
	}
	if err := ensureInside(rootReal, resolvedParent); err != nil {
		return "", err
	}
	return candidate, nil
}

func ensureInside(root, target string) error {
	relative, err := filepath.Rel(root, target)
	if err != nil || relative == ".." || strings.HasPrefix(relative, ".."+string(os.PathSeparator)) {
		return errors.New("拒绝访问授权文件夹以外的路径")
	}
	return nil
}

func stringArgument(arguments map[string]any, name, fallback string) string {
	if value, ok := arguments[name].(string); ok {
		return value
	}
	return fallback
}
func intArgument(arguments map[string]any, name string, fallback, minimum, maximum int) int {
	value, ok := arguments[name].(float64)
	if !ok {
		return fallback
	}
	integer := int(value)
	if integer < minimum {
		return minimum
	}
	if integer > maximum {
		return maximum
	}
	return integer
}
func boolArgument(arguments map[string]any, name string) bool {
	value, _ := arguments[name].(bool)
	return value
}
func truncate(value string, limit int) string {
	runes := []rune(value)
	if len(runes) <= limit {
		return value
	}
	return string(runes[:limit]) + "…"
}
func directoryExists(path string) bool { info, err := os.Stat(path); return err == nil && info.IsDir() }

func workspaceConfigPath(deviceID string) string {
	base, err := os.UserConfigDir()
	if err != nil {
		return ""
	}
	safeID := strings.Map(func(value rune) rune {
		if value >= 'a' && value <= 'z' || value >= 'A' && value <= 'Z' || value >= '0' && value <= '9' || value == '-' || value == '_' {
			return value
		}
		return '_'
	}, deviceID)
	return filepath.Join(base, "ONE", "workspaces", safeID+".txt")
}
func loadSavedWorkspace(deviceID string) string {
	path := workspaceConfigPath(deviceID)
	if path == "" {
		return ""
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return ""
	}
	return strings.TrimSpace(string(data))
}
func saveWorkspace(deviceID, workspace string) error {
	path := workspaceConfigPath(deviceID)
	if path == "" {
		return errors.New("没能记住 ONE 工作文件夹，请重新选择")
	}
	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		return err
	}
	return writeWorkFolderConfig(path, workspace, replaceRuntimeFile)
}

func chooseWorkspace() (string, error)        { return workspacePicker(false) }
func chooseProjectWorkspace() (string, error) { return workspacePicker(true) }
func workspacePicker(project bool) (string, error) {
	script := `Add-Type -AssemblyName System.Windows.Forms; $owner = New-Object System.Windows.Forms.Form; $owner.TopMost = $true; $owner.ShowInTaskbar = $false; $owner.WindowState = 'Minimized'; $owner.Show(); $dialog = New-Object System.Windows.Forms.FolderBrowserDialog; $dialog.Description = '选择 ONE 工作文件夹。ONE 默认在这里读取和按要求创建、修改文件，以后可以在设置里更换。不代表全盘授权。'; $dialog.ShowNewFolderButton = $true; $result = $dialog.ShowDialog($owner); $owner.Close(); if ($result -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Out.Write($dialog.SelectedPath) }`
	if project {
		script = strings.Replace(script, "选择 ONE 工作文件夹。ONE 默认在这里读取和按要求创建、修改文件，以后可以在设置里更换。不代表全盘授权。", "为这个项目选择或新建文件夹。ONE 将按要求在这里读取、创建和修改文件。以后可以在项目里更换。", 1)
	}
	output, err := workspacePickerOutput(script)
	selected := strings.TrimSpace(string(output))
	if err != nil || selected == "" {
		return "", errors.New("没有选择本地文件夹")
	}
	if !directoryExists(selected) {
		return "", errors.New("选择的本地文件夹不可用")
	}
	return selected, nil
}

func workspacePickerOutput(script string) ([]byte, error) {
	// Windows PowerShell otherwise writes paths using the console's legacy code
	// page. Go treats the returned path as UTF-8, so require UTF-8 without a BOM.
	script = `[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); ` + script
	return exec.Command("powershell.exe", "-NoLogo", "-NoProfile", "-STA", "-Command", script).Output()
}

func approve(title, message string) bool {
	user32 := syscall.NewLazyDLL("user32.dll")
	messageBox := user32.NewProc("MessageBoxW")
	titlePointer, _ := syscall.UTF16PtrFromString(title)
	messagePointer, _ := syscall.UTF16PtrFromString(message)
	result, _, _ := messageBox.Call(0, uintptr(unsafe.Pointer(messagePointer)), uintptr(unsafe.Pointer(titlePointer)), 0x00050034)
	return result == 6
}

func openLoginPage(base, credentialPath, deviceID string) error {
	computerID, err := installationID()
	if err != nil {
		return err
	}
	mounted, err := loadCredential(credentialPath, deviceID)
	if err != nil {
		return err
	}
	challengeBody := struct {
		VolumeUUID     string `json:"volumeUUID,omitempty"`
		DeviceID       string `json:"deviceId"`
		InstallationID string `json:"installationId"`
	}{mounted.VolumeUUID, deviceID, computerID}
	var challenge struct {
		ChallengeID string `json:"challengeId"`
		Nonce       string `json:"nonce"`
	}
	if err := postJSON(base+"/api/one-key/challenge", challengeBody, &challenge); err != nil {
		return err
	}
	signature, err := signNonce(challenge.Nonce, credentialPath, deviceID)
	if err != nil {
		return err
	}
	var verified struct {
		LoginCode string `json:"loginCode"`
	}
	if err := postJSON(base+"/api/one-key/challenge/"+url.PathEscape(challenge.ChallengeID)+"/verify", struct {
		Signature string `json:"signature"`
	}{signature}, &verified); err != nil {
		return err
	}
	if verified.LoginCode == "" {
		return errors.New("ONE 没有返回登录凭证")
	}
	loginURL := base + "/#one-key=" + url.QueryEscape(verified.LoginCode)
	if err := exec.Command("rundll32.exe", "url.dll,FileProtocolHandler", loginURL).Start(); err != nil {
		return errors.New("无法打开默认浏览器")
	}
	return nil
}

func postJSON(endpoint string, input, output any) error {
	body, err := json.Marshal(input)
	if err != nil {
		return err
	}
	request, err := http.NewRequest(http.MethodPost, endpoint, bytes.NewReader(body))
	if err != nil {
		return err
	}
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("User-Agent", "ONE-Key-Windows/"+version)
	response, err := httpClient.Do(request)
	if err != nil {
		return fmt.Errorf("ONE 服务暂时不可用：%w", err)
	}
	defer response.Body.Close()
	data, err := io.ReadAll(io.LimitReader(response.Body, 1<<20))
	if err != nil {
		return errors.New("无法读取 ONE 服务响应")
	}
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		var failure apiFailure
		if json.Unmarshal(data, &failure) == nil && failure.Error != "" {
			return errors.New(failure.Error)
		}
		return fmt.Errorf("ONE 服务返回错误（%d）", response.StatusCode)
	}
	if err := json.Unmarshal(data, output); err != nil {
		return errors.New("ONE 服务响应格式无效")
	}
	return nil
}

func fileExists(path string) bool {
	info, err := os.Stat(path)
	return err == nil && !info.IsDir()
}

func showError(title, message string) {
	user32 := syscall.NewLazyDLL("user32.dll")
	messageBox := user32.NewProc("MessageBoxW")
	titlePointer, _ := syscall.UTF16PtrFromString(title)
	messagePointer, _ := syscall.UTF16PtrFromString(message)
	messageBox.Call(0, uintptr(unsafe.Pointer(messagePointer)), uintptr(unsafe.Pointer(titlePointer)), 0x00050030)
}

func projectLocalRequest(deviceID string, request socketMessage, choose func() (string, error), authorize func() error) (map[string]any, error) {
	storageID, err := projectWorkspaceID(deviceID, request.ProjectKey)
	if err != nil {
		return nil, err
	}
	if err = authorize(); err != nil {
		return nil, err
	}
	saved := loadSavedWorkspace(storageID)
	if request.ExpectedRoot != "" && saved != request.ExpectedRoot {
		return nil, errors.New("原项目的工作文件夹已变化，请重新核对")
	}
	if request.Type == "tool_request" {
		if saved == "" || request.ExpectedRoot != saved || !projectRootAvailable(saved) {
			return nil, errors.New("项目工作文件夹不可用，未操作文件")
		}
		if request.Tool == "run_command" {
			return nil, errors.New("项目文件工具不支持运行系统命令")
		}
		executor := localExecutor{root: saved}
		output, err := executor.execute(request.TaskID, request.Tool, request.Arguments)
		return map[string]any{"type": "tool_result", "output": output, "ok": err == nil}, err
	}
	change := request.Type == "local_configuration" && request.Change || request.Type == "local_prepare" && saved == ""
	root, err := configureWorkFolder(saved, change, projectRootAvailable, choose, func(path string) error {
		if err := authorize(); err != nil {
			return err
		}
		return saveWorkspace(storageID, path)
	})
	if err != nil {
		return nil, err
	}
	if request.Type == "local_prepare" && root == "" {
		return nil, errors.New("请先选择项目工作文件夹")
	}
	return map[string]any{"type": "local_ready", "targetName": root, "output": "files_only"}, nil
}
