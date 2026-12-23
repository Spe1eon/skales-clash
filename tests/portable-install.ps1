# Exercise the exact Windows PowerShell command against the release ZIP before publication.
$ErrorActionPreference = 'Stop'
$scriptText = Get-Content src/main/resolve/install-portable.ps1 -Raw
$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
$hash = (Get-FileHash $env:RELEASE_ASSET -Algorithm SHA256).Hash
foreach ($scenario in 'corrupt', 'locked', 'install') {
    Write-Host "Testing $scenario"
    $root = Join-Path $env:RUNNER_TEMP "Skales тест $scenario"
    $stage = Join-Path $root '.skales-update-test'
    foreach ($dir in $stage, "$root/data", "$root/runtime", "$root/resources") {
        [IO.Directory]::CreateDirectory($dir) | Out-Null
    }
    Copy-Item $env:RELEASE_ASSET "$stage/release.zip"
    Copy-Item (Get-Command node.exe).Source "$root/Skales Clash.exe"
    Set-Content "$root/resources/old.txt" 'original'
    Set-Content "$root/vulkan-1.dll" 'original'
    $sentinels = 'data/config.yaml', 'data/profiles.yaml', 'runtime/test.sys', 'custom.txt'
    foreach ($file in $sentinels) { Set-Content "$root/$file" $file }
    Set-Content "$root/wait.cjs" 'setInterval(() => {}, 1000)'
    $parent = Start-Process node.exe -WorkingDirectory $root -ArgumentList 'wait.cjs' -PassThru
    $lock = $null
    try {
        if ($scenario -eq 'locked') { $lock = [IO.File]::OpenRead("$root/vulkan-1.dll") }
        $info = [Diagnostics.ProcessStartInfo]::new('powershell.exe')
        $info.WorkingDirectory = $root
        $info.UseShellExecute = $false
        foreach ($arg in '-NoProfile', '-NonInteractive', '-Command', $scriptText) {
            $info.ArgumentList.Add($arg)
        }
        $info.Environment['SKALES_STAGE'] = $stage
        $info.Environment['SKALES_VERSION'] = $version
        $info.Environment['SKALES_PARENT'] = [string]$parent.Id
        $info.Environment['SKALES_SHA256'] = if ($scenario -eq 'corrupt') { '0' * 64 } else { $hash }
        # Avoid starting the VPN or requiring a desktop in CI.
        $info.Environment['ELECTRON_RUN_AS_NODE'] = '1'
        $helper = [Diagnostics.Process]::Start($info)
        $deadline = (Get-Date).AddMinutes(3)
        while (!(Test-Path "$stage/ready") -and !$helper.HasExited) {
            if ((Get-Date) -gt $deadline) { throw 'Preparation timed out' }
            Start-Sleep -Milliseconds 200
        }
        if ($scenario -eq 'corrupt') {
            if (Test-Path "$stage/ready") { throw 'Bad digest accepted' }
            $reason = Get-Content "$stage/error" -Raw
            if ($reason -notmatch 'SHA-256 mismatch') { throw "Preparation error: $reason" }
        } else {
            if ($helper.HasExited) { throw (Get-Content "$stage/error" -Raw) }
            if (!(Test-Path "$root/resources/old.txt")) { throw 'Replaced before exit' }
            Set-Content "$stage/commit" 'install'
            $parent.Kill()
            if (!$helper.WaitForExit(90000)) { throw 'Install timed out' }
            if ($helper.ExitCode -ne 0 -or (Test-Path $stage)) { throw "Swap exit $($helper.ExitCode), stage left: $(Test-Path $stage)" }
        }
        foreach ($file in $sentinels) {
            if ((Get-Content "$root/$file") -ne $file) { throw "Changed $file" }
        }
        if ($scenario -eq 'install') {
            if (!(Test-Path "$root/resources/app.asar") -or (Test-Path "$root/resources/old.txt")) {
                throw 'Missing new app'
            }
        } else {
            if ((Get-Content "$root/resources/old.txt") -ne 'original') { throw 'Lost old app' }
            if ($scenario -eq 'locked' -and !(Test-Path "$root/skales-update-error.txt")) {
                throw 'Missing rollback report'
            }
        }
    } finally {
        if (!$parent.HasExited) { $parent.Kill() }
        if ($lock) { $lock.Dispose() }
    }
}
