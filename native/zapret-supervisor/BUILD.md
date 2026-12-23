# Skales Clash for Windows x64

The Windows app uses a Job Object to own the upstream foreground process.
Flowseal 2.0.0 files are staged from the pinned tag. The staging script leaves
the upstream profile arguments untouched and replaces the detached launch with
a foreground call. It omits the update check and global TCP-setting helper.

```powershell
git clone --depth 1 --branch 2.0.0 https://github.com/Flowseal/zapret-discord-youtube.git ../flowseal-zapret-2.0.0
python scripts/stage-flowseal-zapret.py ../flowseal-zapret-2.0.0
go -C native/zapret-supervisor build -trimpath -o ../../extra/zapret/skales-zapret-supervisor.exe .
bun install --frozen-lockfile
bun run build:app
./native/portable-updater/build.ps1
bun x --no-install electron-builder --dir --win --x64 --publish never --config electron-builder.zapret.yml
```

In the generated `win-unpacked` directory, create an empty `PORTABLE` file and
copy the repository's `LICENSE` and `build/zapret-portable/README.ru.txt`.
