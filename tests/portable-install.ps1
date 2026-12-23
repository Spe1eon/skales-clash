# Launch the production helper from Electron, with the same detached spawn
# options as the installed app. Keep the network client out of this test.
$ErrorActionPreference = 'Stop'
$version = ((Get-Content package.json -Raw | ConvertFrom-Json).version).Split("-")[0]
$hash = (Get-FileHash $env:RELEASE_ASSET -Algorithm SHA256).Hash
$electron = (Resolve-Path node_modules/electron/dist/electron.exe).Path
$launcher = (Resolve-Path test-parent.cjs).Path
$env:ELECTRON_RUN_AS_NODE = '1'
foreach ($scenario in 'corrupt', 'locked', 'install') {
    Write-Host "Testing $scenario"
    $root = Join-Path $env:RUNNER_TEMP "Skales тест [portable] $scenario"
    $stage = Join-Path $root '.skales-update-Abc123'
    foreach ($dir in $stage, "$root/data", "$root/runtime", "$root/resources") {
        [IO.Directory]::CreateDirectory($dir) | Out-Null
    }
    [IO.File]::Copy((Resolve-Path $env:RELEASE_ASSET).Path, "$stage/release.zip")
    [IO.File]::Copy((Resolve-Path ../skales-clash-portable/win-unpacked/resources/SkalesUpdater.exe).Path, "$root/resources/SkalesUpdater.exe")
    [IO.File]::Copy((Get-Command node.exe).Source, "$root/Skales Clash.exe")
    [IO.File]::WriteAllText("$root/PORTABLE", '')
    [IO.File]::WriteAllText("$root/resources/old.txt", 'original')
    [IO.File]::WriteAllText("$root/vulkan-1.dll", 'original')
    $sentinels = 'data/config.yaml', 'data/profiles.yaml', 'runtime/test.sys', 'custom.txt'
    foreach ($file in $sentinels) { [IO.File]::WriteAllText("$root/$file", $file) }
    $lock = $null
    try {
        if ($scenario -eq 'locked') { $lock = [IO.File]::OpenRead("$root/vulkan-1.dll") }
        $digest = if ($scenario -eq 'corrupt') { '0' * 64 } else { $hash }
        & $electron $launcher $stage $version $digest | Out-Host
        if ($scenario -eq 'corrupt') {
            if ($LASTEXITCODE -eq 0 -or [IO.File]::Exists("$stage/ready")) { throw 'Bad digest accepted' }
            $reason = [IO.File]::ReadAllText("$stage/parent-error")
            if ($reason -notmatch 'SHA-256 mismatch') { throw "Preparation error: $reason" }
        } else {
            if ($LASTEXITCODE -ne 0) { throw [IO.File]::ReadAllText("$stage/parent-error") }
            $deadline = (Get-Date).AddSeconds(90)
            while ([IO.Directory]::Exists($stage)) {
                if ((Get-Date) -gt $deadline) {
                    if ([IO.File]::Exists("$stage/error")) { throw [IO.File]::ReadAllText("$stage/error") }
                    throw "Installer did not finish: $scenario"
                }
                Start-Sleep -Milliseconds 200
            }
        }
        foreach ($file in $sentinels) {
            if ([IO.File]::ReadAllText("$root/$file") -ne $file) { throw "Changed $file" }
        }
        if ($scenario -eq 'install') {
            if (![IO.File]::Exists("$root/resources/app.asar") -or [IO.File]::Exists("$root/resources/old.txt")) {
                throw 'Missing new app'
            }
        } else {
            if ([IO.File]::ReadAllText("$root/resources/old.txt") -ne 'original') { throw 'Lost old app' }
            if ($scenario -eq 'locked' -and ![IO.File]::Exists("$root/skales-update-error.txt")) {
                throw 'Missing rollback report'
            }
        }
    } finally {
        if ($lock) { $lock.Dispose() }
    }
}
