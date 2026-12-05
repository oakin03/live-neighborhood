<#
  Halay/Mahalle watchdog'unu Windows oturum açılışında otomatik başlatan zamanlanmış görevi kurar.
  Yönetici yetkisi GEREKMEZ (görev sadece sizin kullanıcı oturumunuzda çalışır).

  Kullanım (PowerShell, proje klasöründe):
    powershell -ExecutionPolicy Bypass -File tools\windows\install-task.ps1
    powershell -ExecutionPolicy Bypass -File tools\windows\install-task.ps1 -Mock      # mock modu (deneme)
    powershell -ExecutionPolicy Bypass -File tools\windows\install-task.ps1 -Remove    # görevi kaldır

  Not: Bu görev yalnızca OYUN SUNUCUSUNU (overlay + panel) başlatır. TikTok'ta canlıya çıkmaz;
  canlıya çıkmak her zaman yayıncının işidir (bkz. docs/tiktok-uyum.md).
#>
param(
  [switch]$Mock,
  [switch]$Remove,
  [string]$TaskName = 'HalayMahalleWatchdog'
)

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path

if ($Remove) {
  if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) {
    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
    Write-Host "Görev kaldırıldı: $TaskName"
  } else {
    Write-Host "Görev bulunamadı: $TaskName"
  }
  return
}

$node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $node) { throw 'node bulunamadı. Node.js kurulu ve PATH içinde olmalı.' }

$launcher = Join-Path $PSScriptRoot 'start-watchdog.cmd'
$arg = if ($Mock) { '--mock' } else { '' }

$action = New-ScheduledTaskAction -Execute $launcher -Argument $arg -WorkingDirectory $root
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
# 30 sn gecikme: ağ ve ses aygıtları hazır olsun
$trigger.Delay = 'PT30S'
$settings = New-ScheduledTaskSettingsSet `
  -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
  -ExecutionTimeLimit ([TimeSpan]::Zero) `
  -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) `
  -MultipleInstances IgnoreNew
$principal = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive -RunLevel Limited

Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings -Principal $principal `
  -Description 'Halay/Mahalle oyun sunucusu watchdog (overlay + panel). Yayını kendisi açmaz.' -Force | Out-Null

Write-Host "Kuruldu: $TaskName (oturum açılınca 30 sn sonra başlar)"
Write-Host "Hemen başlatmak için:  Start-ScheduledTask -TaskName $TaskName"
Write-Host "Kayıtlar: $root\data\logs\"
