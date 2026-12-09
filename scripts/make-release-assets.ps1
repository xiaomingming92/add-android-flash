<#
.SYNOPSIS
  把"不能进 git 历史"的本地资产打包成 Release 附件（zip + SHA256SUMS + 免责声明）。

.DESCRIPTION
  只打包指定目录里的镜像文件，生成：
    dist/add-flash-assets-<版本>.zip
    dist/SHA256SUMS.txt
    dist/README.txt        ← 含版权声明与用途限制

  用途：GitHub Releases 上传（不进 commit 历史）。

.EXAMPLE
  .\scripts\make-release-assets.ps1 -Src .\assets -Out .\dist -Version 0.4.0
#>
param(
  [string]$Src = ".\assets",
  [string]$Out = ".\dist",
  [string]$Version = "0.4.0",
  [string[]]$Include = @("lk_a.img", "init_boot_a.img")
)

$ErrorActionPreference = "Stop"

if (-not (Test-Path $Src)) { throw "源目录不存在: $Src" }
New-Item -ItemType Directory -Force -Path $Out | Out-Null

$files = @()
foreach ($name in $Include) {
  $p = Join-Path $Src $name
  if (Test-Path $p) { $files += Get-Item $p }
  else { Write-Warning "跳过（不存在）: $name" }
}
if ($files.Count -eq 0) { throw "没有任何可打包的文件（检查 -Include / -Src）" }

$zip = Join-Path $Out "add-flash-assets-$Version.zip"
if (Test-Path $zip) { Remove-Item $zip -Force }
Compress-Archive -Path ($files | ForEach-Object { $_.FullName }) -DestinationPath $zip
Write-Host "[OK] $zip"

# SHA256SUMS
$sums = Join-Path $Out "SHA256SUMS.txt"
$lines = foreach ($f in $files) {
  $h = (Get-FileHash $f.FullName -Algorithm SHA256).Hash.ToLower()
  "$h  $($f.Name)"
}
$lines | Set-Content -Path $sums -Encoding ascii
Write-Host "[OK] $sums"

# README（免责 + 用途）
$notice = @"
add-flash local assets (v$Version)
==================================

Contents:
$($files | ForEach-Object { "  - $($_.Name)  ($([math]::Round($_.Length/1MB,1)) MB)" } | Out-String)

Source: dumped from a personally owned device by the repository author.

NOTICE
  - These files contain vendor (vivo / MediaTek) binaries.
    Copyright belongs to the respective owners. Redistribution is provided
    for research and interoperability purposes only, WITHOUT WARRANTY.
  - No user data is included. Device identifiers have been removed.
  - Do NOT use these images on a different device model or firmware build;
    boot-chain images are version-coupled and may brick the device.
  - Prefer generating your own images: see docs/ASSETS-本地资产清单与生成方法.md

Verify:
  sha256sum -c SHA256SUMS.txt
"@
$noticePath = Join-Path $Out "README.txt"
Set-Content -Path $noticePath -Value $notice -Encoding utf8
Write-Host "[OK] $noticePath"
Write-Host ""
Write-Host "上传到 GitHub Releases 时请一并上传 README.txt 与 SHA256SUMS.txt。"
