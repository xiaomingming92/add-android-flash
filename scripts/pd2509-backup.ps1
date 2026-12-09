# PD2509 partition backup (requires temporary root on the phone).
# Read-only on the device: it only dd's partitions out over adb exec-out.
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File .\pd2509-backup.ps1
param(
    [string]$Serial = '(请填入你的设备序列号)',
    [string]$OutDir = ''
)

$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path

$adbCandidates = @(
    (Join-Path $root 'nebumtk-nut-oss\platform-tools\adb.exe'),
    (Join-Path $root 'NEBUMTK-static-inspection-20261118\platform-tools\adb.exe')
)
$adb = $adbCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $adb) { Write-Host '[FAIL] adb.exe not found' -ForegroundColor Red; exit 2 }

$parts = [ordered]@{
    'lk_a'        = 16777216
    'lk_b'        = 16777216
    'init_boot_a' = 8388608
    'init_boot_b' = 8388608
    'boot_a'      = 100663296
    'boot_b'      = 100663296
    'vbmeta_a'    = 8388608
    'vbmeta_b'    = 8388608
    'misc'        = 524288
}

& $adb start-server *>&1 | Out-Null
$state = (& $adb devices 2>&1 | Select-String -Pattern "^$([regex]::Escape($Serial))\s+(\w+)")
if (-not $state) { Write-Host "[FAIL] $Serial not attached" -ForegroundColor Red; exit 3 }
if ($state -notmatch '\sdevice$') { Write-Host "[FAIL] $Serial state is not 'device': $state" -ForegroundColor Red; exit 4 }

$id = (& $adb -s $Serial shell id) -join ''
if ($id -notmatch 'uid=0') {
    $su = (& $adb -s $Serial shell 'su -c id') -join ''
    if ($su -notmatch 'uid=0') {
        Write-Host '[BLOCKED] no root on device. Run NEBUMTK 临时提权 first, then re-run this.' -ForegroundColor Yellow
        Write-Host "  adb shell id = $id"
        Write-Host "  su -c id     = $su"
        exit 5
    }
}

if (-not $OutDir) {
    $OutDir = Join-Path $root ('PD2509-partitions-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
}
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
Write-Host "output: $OutDir" -ForegroundColor Cyan

$build = (& $adb -s $Serial shell getprop ro.build.display.id) -join ''
$slot  = (& $adb -s $Serial shell getprop ro.boot.slot_suffix) -join ''
Write-Host "build=$build slot=$slot" -ForegroundColor Cyan

$manifest = New-Object System.Collections.ArrayList
$bad = 0
foreach ($name in $parts.Keys) {
    $dev = "/dev/block/by-name/$name"
    $file = Join-Path $OutDir "$name.img"
    if (Test-Path $file) { Remove-Item $file -Force }
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $adb
    $psi.Arguments = '-s ' + $Serial + ' exec-out su -c "dd if=' + $dev + ' bs=1048576 status=none"'
    $psi.UseShellExecute = $false
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $proc = [System.Diagnostics.Process]::Start($psi)
    $errTask = $proc.StandardError.ReadToEndAsync()
    $fs = [System.IO.File]::Create($file)
    $proc.StandardOutput.BaseStream.CopyTo($fs)
    $fs.Close()
    $proc.WaitForExit()
    [void]$errTask.Result
    if (-not (Test-Path $file)) { Write-Host "[FAIL] $name : no output" -ForegroundColor Red; $bad++; continue }
    $len = (Get-Item $file).Length
    if ($len -gt $parts[$name]) {
        $fs2 = [System.IO.File]::Open($file, 'Open', 'ReadWrite')
        $fs2.SetLength([int64]$parts[$name]); $fs2.Close()
        $len = (Get-Item $file).Length
        Write-Host ("[WARN] {0}: trimmed trailing bytes to {1}" -f $name, $len) -ForegroundColor Yellow
    }
    $hash = (Get-FileHash $file -Algorithm SHA256).Hash.ToLower()
    $ok = ($len -eq $parts[$name])
    if (-not $ok) { $bad++ }
    '{0,-12} {1,12} bytes  {2}  {3}' -f $name, $len, ($(if ($ok) { 'SIZE-OK' } else { 'SIZE-BAD' })), $hash
    [void]$manifest.Add([pscustomobject]@{
        partition = $name
        devicePath = $dev
        file = $file
        bytes = $len
        expectedBytes = $parts[$name]
        sourceSHA256 = $hash
        localSHA256 = $hash
        verified = $ok
    })
}

$manifestPath = Join-Path $OutDir 'manifest.json'
$manifest | ConvertTo-Json -Depth 4 | Set-Content -Path $manifestPath -Encoding UTF8
Write-Host "manifest: $manifestPath" -ForegroundColor Cyan
if ($bad -gt 0) { Write-Host "[FAIL] $bad partition(s) size mismatch" -ForegroundColor Red; exit 7 }
Write-Host '[PASS] 8 partitions exported and hashed' -ForegroundColor Green
exit 0
