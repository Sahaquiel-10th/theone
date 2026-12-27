# ONE Key for Windows

`ONE.exe` is a native Windows x64 GUI launcher. On first launch it copies a credential-free presence helper into the current user's local cache. The helper reads the same `.one/credential.json` used by the macOS launcher, authenticates the device with Ed25519, opens the one-time browser login, disconnects when the USB drive is removed, and automatically reconnects when the same Key returns.

The checked-in `rsrc_windows_amd64.syso` embeds `ONE.ico` and `ONE.exe.manifest`. Regenerate it after changing either resource:

```bash
go run github.com/akavel/rsrc@v0.10.2 \
  -manifest ONE.exe.manifest \
  -ico ONE.ico \
  -o rsrc_windows_amd64.syso
```

## Factory media

Launch from the root of a physical USB volume. A legacy USB without a media record keeps the existing V1 activation flow. For new Keys, the launcher checks the measured FAT UUID against the factory binding in `.one/media.json` before activation, signing and update. It asks the server whether the current installation needs WeChat confirmation once on startup. Socket recovery never opens a new QR page.

The Windows build uses [FSCTL_QUERY_FAT_BPB](https://learn.microsoft.com/en-us/openspecs/windows_protocols/ms-fscc/2dbdd557-ec02-4cfc-87f0-721d3cfb7628) and the volume serial to reproduce [Apple's FAT UUID](https://github.com/apple-oss-distributions/msdosfs/blob/main/msdos_util.tproj/dosutil.c#L670-L704). If the filesystem driver rejects that query, the partition length can be used for volumes spanning the whole partition. A mismatch stops login. This identifier helps detect ordinary copies. It cannot prove hardware identity or prevent full-volume cloning.
