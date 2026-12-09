# PD2509 read-only reconnaissance. Nothing is written to the phone.
# Usage:  .\pd2509-recon.ps1            (single attached device)
#         .\pd2509-recon.ps1 -Serial (请填入你的设备序列号)
param([string]$Serial = '')

$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path

$adbCandidates = @(
    (Join-Path $root 'nebumtk-nut-oss\platform-tools\adb.exe'),
    (Join-Path $root 'NEBUMTK-static-inspection-20261118\platform-tools\adb.exe'),
    (Join-Path $root 'vivo iQOO解锁\极光の蓝厂Xflip一键解锁工具\adb.exe')
)
$adb = $adbCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $adb) { Write-Host '[FAIL] adb.exe not found' -ForegroundColor Red; exit 2 }

Write-Host "adb: $adb" -ForegroundColor DarkGray
& $adb start-server *>&1 | Out-Null

$lines = & $adb devices -l 2>&1
$state = @()
foreach ($l in $lines) {
    if ($l -match '^(\S+)\s+(device|unauthorized|offline|recovery|sideload)\b') {
        $state += [pscustomobject]@{ Serial = $matches[1]; State = $matches[2] }
    }
}

if (-not $state) {
    Write-Host '[FAIL] no adb device attached. Check cable and USB debugging.' -ForegroundColor Red
    exit 3
}
foreach ($d in $state) { Write-Host ("device {0} -> {1}" -f $d.Serial, $d.State) }

$target = if ($Serial) { $state | Where-Object Serial -eq $Serial | Select-Object -First 1 } else { $state | Select-Object -First 1 }
if (-not $target) { Write-Host "[FAIL] serial $Serial not present" -ForegroundColor Red; exit 4 }
if ($target.State -eq 'unauthorized') {
    Write-Host '[BLOCKED] device is unauthorized. On the phone:' -ForegroundColor Yellow
    Write-Host '  1. 开发者选项 -> 撤销 USB 调试授权' -ForegroundColor Yellow
    Write-Host '  2. 重新插线，锁屏解锁状态下点弹窗“允许”（勾一律允许）' -ForegroundColor Yellow
    Write-Host '  3. vivo 机型可能还需打开“USB 调试（安全设置）”' -ForegroundColor Yellow
    exit 5
}
if ($target.State -ne 'device') { Write-Host "[BLOCKED] device state = $($target.State)" -ForegroundColor Yellow; exit 6 }

$S = $target.Serial
function Shell([string]$cmd) { (& $adb -s $S shell $cmd) 2>$null }

$props = [ordered]@{
    'ro.product.brand'               = (Shell 'getprop ro.product.brand')
    'ro.product.model'               = (Shell 'getprop ro.product.model')
    'ro.product.device'              = (Shell 'getprop ro.product.device')
    'ro.build.display.id'            = (Shell 'getprop ro.build.display.id')
    'ro.build.version.security_patch'= (Shell 'getprop ro.build.version.security_patch')
    'ro.build.version.incremental'   = (Shell 'getprop ro.build.version.incremental')
    'ro.boot.slot_suffix'            = (Shell 'getprop ro.boot.slot_suffix')
    'ro.boot.verifiedbootstate'      = (Shell 'getprop ro.boot.verifiedbootstate')
    'ro.boot.flash.locked'           = (Shell 'getprop ro.boot.flash.locked')
    'ro.boot.vbmeta.device_state'    = (Shell 'getprop ro.boot.vbmeta.device_state')
}
Write-Host ''
Write-Host '=== identity ===' -ForegroundColor Cyan
foreach ($k in $props.Keys) { '{0,-34} {1}' -f $k, ($props[$k] -join '') }

$idOut = (Shell 'id') -join ''
$suOut = (Shell 'su -c id') -join ''
Write-Host ''
Write-Host '=== privilege ===' -ForegroundColor Cyan
"adb shell id      : $idOut"
"adb shell su -c id: $(if ($suOut) { $suOut } else { '<no su / denied>' })"
$haveRoot = $idOut -match 'uid=0' -or $suOut -match 'uid=0'

$manifestPath = Join-Path $root 'PD2509-original-partitions-20261118-021627\manifest.json'
if (-not (Test-Path $manifestPath)) { Write-Host "[WARN] manifest not found: $manifestPath" -ForegroundColor Yellow; exit 0 }
$manifest = Get-Content -Raw $manifestPath | ConvertFrom-Json

Write-Host ''
Write-Host '=== partition hashes vs backup snapshot ===' -ForegroundColor Cyan
if (-not $haveRoot) {
    Write-Host '[SKIP] no root: block devices are not readable without it.' -ForegroundColor Yellow
    Write-Host '       (the 2026-11-18 backup was taken while temporary root was active)' -ForegroundColor DarkGray
    exit 0
}
$bad = 0
foreach ($m in $manifest) {
    $dev = "/dev/block/by-name/$($m.partition)"
    $out = (Shell "su -c 'sha256sum $dev'") -join ' '
    if ($out -match '([0-9a-fA-F]{64})') {
        $live = $matches[1].ToLower()
        $want = $m.sourceSHA256.ToLower()
        $ok = $live -eq $want
        if (-not $ok) { $bad++ }
        '{0,-14} {1}  live={2}' -f $m.partition, ($(if ($ok) { 'SAME' } else { 'DIFF' })), $live.Substring(0,16)
    } else {
        '{0,-14} FAILED  {1}' -f $m.partition, ($out.Trim() -replace '\s+', ' ')
        $bad++
    }
}
Write-Host ''
if ($bad -eq 0) {
    Write-Host '[PASS] all 8 partitions match the 2026-11-18 snapshot.' -ForegroundColor Green
    exit 0
}
Write-Host "[FAIL] $bad partition(s) differ or unreadable. Re-backup before any write." -ForegroundColor Red
exit 7
