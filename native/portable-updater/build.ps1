$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force extra | Out-Null
$result = & "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:winexe /platform:x64 /optimize+ /out:extra\SkalesUpdater.exe /reference:System.IO.Compression.dll /reference:System.IO.Compression.FileSystem.dll native\portable-updater\Updater.cs
if ($LASTEXITCODE -ne 0) { Write-Host "::error::$result"; throw 'Could not compile SkalesUpdater.exe' }
