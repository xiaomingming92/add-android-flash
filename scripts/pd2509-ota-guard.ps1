# OTA 守护（升级前后校验补丁 LK）
#
# 用途：用时光荚等工具把 29.10 写进对槽之后、**重启之前**，确认对槽的 lk 仍然是补丁版。
#       如果"保留 lk"没生效（对槽被写成 29.10 原厂 LK），这一步就是刹车：
#       立刻用 -Mode restore-lk 把补丁 LK 写回去，再决定要不要重启。
#
# 用法：
#   powershell -ExecutionPolicy Bypass -File scripts\pd2509-ota-guard.ps1 -Mode status
#   powershell -ExecutionPolicy Bypass -File scripts\pd2509-ota-guard.ps1 -Mode snapshot
#   powershell -ExecutionPolicy Bypass -File scripts\pd2509-ota-guard.ps1 -Mode verify -Slot a
#   powershell -ExecutionPolicy Bypass -File scripts\pd2509-ota-guard.ps1 -Mode restore-lk -Slot a -Yes
#
# 退出码：0 正常 / 2 环境问题（无设备、无 root）/ 3 校验不通过（需要人工处理）

param(
    [ValidateSet('status', 'snapshot', 'verify', 'restore-lk')]
    [string]$Mode = 'status',

    # 目标槽（要检查/写入的那一槽）。升级写的是非活动槽，通常就是"当前活动槽的另一边"。
    [ValidateSet('a', 'b')]
    [string]$Slot = 'a',

    # 期望的补丁 LK 哈希；默认取 kit\02-custom\lk_xingc_748a4e10.img 的实际哈希
    [string]$ExpectLk,

    [switch]$Yes
)

$ErrorActionPreference = 'Stop'
$kitRoot = Split-Path $PSScriptRoot -Parent
$adb = Join-Path $kitRoot 'kit\06-nebumtk\platform-tools\adb.exe'
$patchedLk = Join-Path $kitRoot 'kit\02-custom\lk_xingc_748a4e10.img'
$stockLk = Join-Path $kitRoot 'kit\01-stock\lk_stock_aeaf7699.img'
$guardDir = Join-Path $kitRoot 'ota-guard'

if (-not (Test-Path $adb)) { Write-Host "[FATAL] adb not found: $adb"; exit 2 }
if (-not $ExpectLk) {
    if (-not (Test-Path $patchedLk)) { Write-Host "[FATAL] patched LK not found: $patchedLk"; exit 2 }
    $ExpectLk = (Get-FileHash $patchedLk -Algorithm SHA256).Hash.ToLower()
}
$stockHash = if (Test-Path $stockLk) { (Get-FileHash $stockLk -Algorithm SHA256).Hash.ToLower() } else { '' }

function Invoke-Adb {
    param([Parameter(ValueFromRemainingArguments = $true)][string[]]$CmdArgs)
    $prev = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try { $out = & $adb @CmdArgs 2>&1 | Out-String } finally { $ErrorActionPreference = $prev }
    return $out
}

function Get-Device {
    $out = Invoke-Adb devices
    $line = ($out -split "`n" | Where-Object { $_ -match "^\S+\s+device$" } | Select-Object -First 1)
    if (-not $line) { return $null }
    return ($line -split "\s+")[0]
}

function Get-RootHash {
    param([string]$Partition)
    $cmd = "sha256sum /dev/block/by-name/$Partition 2>/dev/null"
    $out = Invoke-Adb shell su -c $cmd
    $m = [regex]::Match($out, '([0-9a-f]{64})')
    if ($m.Success) { return $m.Groups[1].Value } else { return $null }
}

function Show-State {
    param([string]$Serial)
    $build = (Invoke-Adb shell getprop ro.build.display.id).Trim()
    $locked = (Invoke-Adb shell getprop ro.boot.flash.locked).Trim()
    $slotNow = (Invoke-Adb shell getprop ro.boot.slot_suffix).Trim()
    $rootId = (Invoke-Adb shell su -c id).Trim()

    Write-Host "设备      : $Serial"
    Write-Host "构建      : $build"
    Write-Host "活动槽    : $slotNow    flash.locked=$locked"
    Write-Host "root      : $rootId"
    Write-Host ""

    $hash = @{}
    foreach ($p in @('lk_a', 'lk_b', 'init_boot_a', 'init_boot_b')) {
        $hash[$p] = Get-RootHash $p
        $short = if ($hash[$p]) { $hash[$p].Substring(0, 16) + "..." + $hash[$p].Substring(56) } else { "(null)" }
        Write-Host ("  {0,-12} {1}" -f $p, $short)
    }
    return @{ build = $build; locked = $locked; slot = $slotNow; root = $rootId; hash = $hash }
}

$serial = Get-Device
if (-not $serial) { Write-Host "[FATAL] no adb device in 'device' state"; exit 2 }

$state = Show-State $serial
if ($state.root -notmatch 'uid=0') { Write-Host "[FATAL] root unavailable (su -c id did not return uid=0)"; exit 2 }

switch ($Mode) {
    'status' {
        $verdict = if ($state.hash['lk_a'] -eq $ExpectLk) { 'OK   lk_a is the patched LK' }
                   elseif ($state.hash['lk_a'] -eq $stockHash) { 'WARN lk_a is stock 19.11 LK (dangerous)' }
                   else { 'WARN lk_a is an unknown hash' }
        Write-Host ""
        Write-Host "expect patched : $ExpectLk"
        Write-Host "verdict        : $verdict"
        exit 0
    }

    'snapshot' {
        New-Item -ItemType Directory -Force -Path $guardDir | Out-Null
        $file = Join-Path $guardDir ("snapshot-{0}.json" -f (Get-Date -Format 'yyyyMMdd-HHmmss'))
        $state | ConvertTo-Json -Depth 4 | Set-Content -Path $file -Encoding utf8
        Write-Host ""
        Write-Host "written : $file"
        exit 0
    }

    'verify' {
        $target = "lk_$Slot"
        $got = $state.hash[$target]
        Write-Host ""
        Write-Host "target slot      : _$Slot"
        Write-Host "expect (patched) : $ExpectLk"
        Write-Host "actual           : $got"
        Write-Host "stock (19.11)    : $stockHash"
        Write-Host ""
        if ($got -eq $ExpectLk) {
            Write-Host "[OK] target slot still holds the patched LK -- safe to continue"
            Write-Host "     (before rebooting, also confirm init_boot_a is the KSU build)"
            exit 0
        }
        if ($got -eq $stockHash) {
            Write-Host "[STOP] target slot was overwritten with stock 19.11 LK -- DO NOT REBOOT"
            Write-Host "       fix: -Mode restore-lk -Slot $Slot -Yes"
            exit 3
        }
        Write-Host "[STOP] target slot LK is an unknown hash (likely the target-version stock LK)"
        Write-Host "       fix: -Mode restore-lk -Slot $Slot -Yes   (writes the patched LK back)"
        exit 3
    }

    'restore-lk' {
        if (-not $Yes) {
            Write-Host "About to write: $patchedLk"
            Write-Host "into /dev/block/by-name/lk_$Slot (overwrites the target-slot LK). Re-run with -Yes to confirm."
            exit 2
        }
        Write-Host "push ..."
        Write-Host (Invoke-Adb push $patchedLk '/data/local/tmp/lk_guard.img')
        Write-Host "write lk_$Slot ..."
        $remote = '/data/local/tmp/lk_guard.img'
        $cmd = "blockdev --setrw /dev/block/by-name/lk_$Slot; dd if=$remote of=/dev/block/by-name/lk_$Slot bs=1M conv=fsync; sync"
        Write-Host (Invoke-Adb shell su -c $cmd)
        $after = Get-RootHash "lk_$Slot"
        Write-Host ""
        Write-Host "hash after write : $after"
        if ($after -eq $ExpectLk) { Write-Host "[OK] patched LK restored"; exit 0 }
        Write-Host "[FAIL] hash mismatch after write -- do not reboot, check fastboot/root state"; exit 3
    }
}
