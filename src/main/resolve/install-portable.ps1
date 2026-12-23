# Passed verbatim to Windows PowerShell -Command. All inputs are environment values.
$ErrorActionPreference = 'Stop'
$stage = $env:SKALES_STAGE
$root = [IO.Path]::GetDirectoryName($stage)
$next = Join-Path $stage next
$backup = Join-Path $stage backup
$zip = Join-Path $stage release.zip
$exe = 'Skales Clash.exe'

function Move-ItemWithRetry($from, $to) {
    for ($i = 0; ; $i++) {
        try {
            if ([IO.Directory]::Exists($from)) { [IO.Directory]::Move($from, $to) }
            else { [IO.File]::Move($from, $to) }
            return
        } catch {
            if ($i -ge 40) { throw }
            Start-Sleep -Milliseconds 250
        }
    }
}

function Start-Client {
    Start-Process -FilePath (Join-Path $root $exe) -WorkingDirectory $root -ArgumentList '--koala-wake'
}

try {
    $parent = [Diagnostics.Process]::GetProcessById([int]$env:SKALES_PARENT)
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    # Hold a read lock from verification through extraction.
    $lock = [IO.File]::OpenRead($zip)
    try {
        $sha = [Security.Cryptography.SHA256]::Create()
        try { $hash = [BitConverter]::ToString($sha.ComputeHash($lock)).Replace('-', '') }
        finally { $sha.Dispose() }
        if ($hash -ne $env:SKALES_SHA256) { throw 'SHA-256 mismatch' }
        [IO.Compression.ZipFile]::ExtractToDirectory($zip, $next)
    } finally { $lock.Dispose() }

    $files = @($exe, 'PORTABLE', 'resources', 'locales', 'LICENSE', 'LICENSE.electron.txt',
        'LICENSES.chromium.html', 'README.ru.txt', 'chrome_100_percent.pak', 'chrome_200_percent.pak',
        'd3dcompiler_47.dll', 'dxcompiler.dll', 'ffmpeg.dll', 'icudtl.dat', 'resources.pak',
        'snapshot_blob.bin', 'v8_context_snapshot.bin', 'vk_swiftshader.dll',
        'vk_swiftshader_icd.json', 'vulkan-1.dll', 'dxil.dll', 'Skales Clash_wer.dll')
    $names = @(Get-ChildItem -LiteralPath $next -Force | ForEach-Object { $_.Name })
    foreach ($name in $names) {
        if ($name -notin $files) { throw ('Unexpected archive entry: ' + $name) }
    }
    foreach ($file in $exe, 'PORTABLE', 'resources/app.asar', 'resources/sidecar/mihomo.exe',
        'resources/zapret/skales-zapret-supervisor.exe', 'locales/en-US.pak', 'resources.pak') {
        if (![IO.File]::Exists((Join-Path $next $file))) { throw ('Missing file: ' + $file) }
    }
    $version = [Diagnostics.FileVersionInfo]::GetVersionInfo((Join-Path $next $exe)).ProductVersion
    if ($version -notin @($env:SKALES_VERSION, ($env:SKALES_VERSION + '.0'))) { throw 'Wrong EXE version' }
    [IO.Directory]::CreateDirectory($backup) | Out-Null
    [IO.File]::WriteAllText((Join-Path $stage ready), 'ready')
    if (!$parent.WaitForExit(120000)) { throw 'Shutdown timed out' }
    if (![IO.File]::Exists((Join-Path $stage commit))) { throw 'Update interrupted' }
} catch {
    [IO.File]::WriteAllText((Join-Path $stage error), ($_.Exception.Message + ' at line ' + $_.InvocationInfo.ScriptLineNumber))
    exit 1
}

# Journal each rename separately so even a partial swap can be reversed.
$undo = New-Object System.Collections.Stack
try {
    foreach ($name in $names) {
        $live = Join-Path $root $name
        $old = Join-Path $backup $name
        $new = Join-Path $next $name
        if (Test-Path -LiteralPath $live) {
            Move-ItemWithRetry $live $old
            $undo.Push(@($old, $live))
        }
        Move-ItemWithRetry $new $live
        $undo.Push(@($live, $new))
    }
    Start-Client
} catch {
    $message = $_.Exception.Message
    $restored = $true
    while ($undo.Count) {
        $pair = $undo.Pop()
        try { Move-ItemWithRetry $pair[0] $pair[1] }
        catch { $restored = $false; $message += [Environment]::NewLine + $_.Exception.Message }
    }
    if (!$restored) { $message += [Environment]::NewLine + $backup }
    [IO.File]::WriteAllText((Join-Path $root 'skales-update-error.txt'), $message)
    if (!$restored) { exit 2 }
    Start-Client
}
Remove-Item -LiteralPath $stage -Recurse -Force
