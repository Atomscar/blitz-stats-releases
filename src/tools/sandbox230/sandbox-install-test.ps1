# sandbox-install-test.ps1 — PSKILL7-230: выполняется ВНУТРИ Windows
# Sandbox (LogonCommand из .wsb). Установка /S, первый запуск,
# uninstall /S, снимок контролируемых мест до/после, evidence JSON+MD
# в C:\BlitzEvidence. Остатки после uninstall = FAIL в evidence.
# Сеть в .wsb выключена: установка проверяется офлайн.
$ErrorActionPreference = 'Continue'
$setupDir = 'C:\BlitzSetup'
$evidenceDir = 'C:\BlitzEvidence'
New-Item -ItemType Directory -Path $evidenceDir -Force | Out-Null

function Get-ControlledSnapshot {
  $items = @()
  $paths = @(
    "$env:ProgramFiles\Blitz Stats",
    "${env:ProgramFiles(x86)}\Blitz Stats",
    "$env:APPDATA\Blitz Stats",
    "$env:LOCALAPPDATA\Blitz Stats",
    "$env:LOCALAPPDATA\Programs\Blitz Stats",
    "$env:PUBLIC\Desktop\Blitz Stats.lnk",
    "$env:USERPROFILE\Desktop\Blitz Stats.lnk",
    "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Blitz Stats\Blitz Stats.lnk",
    "$env:ProgramData\Microsoft\Windows\Start Menu\Programs\Blitz Stats\Blitz Stats.lnk",
    "$env:LOCALAPPDATA\blitz-stats",
    "$env:ProgramFiles\Blitz Stats.blitz-staging",
    "$env:ProgramFiles\Blitz Stats.blitz-backup",
    "${env:ProgramFiles(x86)}\Blitz Stats.blitz-staging",
    "${env:ProgramFiles(x86)}\Blitz Stats.blitz-backup",
    "$env:LOCALAPPDATA\Programs\Blitz Stats.blitz-staging",
    "$env:LOCALAPPDATA\Programs\Blitz Stats.blitz-backup"
  )
  foreach ($p in $paths) { if (Test-Path $p) { $items += $p } }
  foreach ($hive in @('HKLM', 'HKCU')) {
    $key = "${hive}:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"
    if (Test-Path $key) {
      Get-ChildItem $key -ErrorAction SilentlyContinue | ForEach-Object {
        $dn = (Get-ItemProperty $_.PsPath -ErrorAction SilentlyContinue).DisplayName
        if ($dn -like 'Blitz Stats*') { $items += "$key\$($_.PSChildName) ($dn)" }
      }
    }
  }
  # ПME8-230: Run/протокол тоже контролируемые места.
  foreach ($hive in @('HKCU', 'HKLM')) {
    $runKey = "${hive}:\SOFTWARE\Microsoft\Windows\CurrentVersion\Run"
    if (Test-Path $runKey) {
      $run = Get-ItemProperty $runKey -ErrorAction SilentlyContinue
      foreach ($n in @('electron.app.Blitz Stats', 'electron.app.blitz-stats', 'Blitz Stats', 'blitz-stats')) {
        if ($run -and $run.PSObject.Properties[$n]) { $items += "$runKey [$n]" }
      }
    }
    if (Test-Path "${hive}:\SOFTWARE\Classes\blitz-stats") { $items += "${hive}:\SOFTWARE\Classes\blitz-stats" }
  }
  return @($items | Sort-Object)
}

$ev = [ordered]@{
  setupFile = $null; setupSha256 = $null
  installed = $false; firstLaunchOk = $false; uninstalled = $false
  before = @(); afterInstall = @(); afterUninstall = @()
  notes = @()
}
$ev.before = @(Get-ControlledSnapshot)

# ПME8-230: выбор по версии, не лексикографически (2.10.0 > 2.9.0).
$setup = Get-ChildItem $setupDir -Filter 'BlitzStats-Setup-*.exe' -ErrorAction SilentlyContinue |
  Sort-Object { [version](($_.BaseName -replace '^BlitzStats-Setup-', '') -replace '-.*$', '') } |
  Select-Object -Last 1
$installerExitCode = $null; $uninstallerExitCode = $null
if (-not $setup) {
  $ev.notes += 'Setup.exe не найден в C:\BlitzSetup'
} else {
  $ev.setupFile = $setup.Name
  $ev.setupSha256 = (Get-FileHash $setup.FullName -Algorithm SHA256).Hash.ToLower()
  $p = Start-Process $setup.FullName -ArgumentList '/S' -Wait -PassThru
  $installerExitCode = $p.ExitCode
  $ev.notes += "installer exit=$($p.ExitCode)"
  $exe = "$env:ProgramFiles\Blitz Stats\Blitz Stats.exe"
  if (-not (Test-Path $exe)) { $exe = "$env:LOCALAPPDATA\Programs\Blitz Stats\Blitz Stats.exe" }
  $ev.installed = (Test-Path $exe)
  $ev.afterInstall = @(Get-ControlledSnapshot)

  if ($ev.installed) {
    # Первый запуск на чистом профиле песочницы, дефолтные настройки.
    $app = Start-Process $exe -PassThru
    Start-Sleep -Seconds 15
    $alive = -not $app.HasExited
    $ev.firstLaunchOk = $alive
    $ev.notes += "first launch alive after 15s=$alive"
    if ($alive) { Stop-Process -Id $app.Id -Force -ErrorAction SilentlyContinue }
    Get-Process 'Blitz Stats' -ErrorAction SilentlyContinue |
      Stop-Process -Force -ErrorAction SilentlyContinue
    Start-Sleep -Seconds 2
  }

  $uninst = "$env:ProgramFiles\Blitz Stats\Uninstall.exe"
  if (-not (Test-Path $uninst)) { $uninst = "$env:LOCALAPPDATA\Programs\Blitz Stats\Uninstall.exe" }
  if (Test-Path $uninst) {
    $u = Start-Process $uninst -ArgumentList '/S' -Wait -PassThru
    $uninstallerExitCode = $u.ExitCode
    $ev.notes += "uninstaller exit=$($u.ExitCode)"
    Start-Sleep -Seconds 3
    $ev.uninstalled = -not (Test-Path $exe)
  } else {
    $ev.notes += 'Uninstall.exe не найден'
  }
}
$ev.afterUninstall = @(Get-ControlledSnapshot)
# ПME8-230: тихая деинсталляция /S данные сохраняет (/SD IDNO по
# дизайну) — APPDATA\Blitz Stats после неё expected, не остаток.
$expectedKept = @("$env:APPDATA\Blitz Stats")
$leftovers = @($ev.afterUninstall | Where-Object { ($ev.before -notcontains $_) -and ($expectedKept -notcontains $_) })
$ev['leftovers'] = $leftovers
$ev['installerExitCode'] = $installerExitCode
$ev['uninstallerExitCode'] = $uninstallerExitCode
$ev['ok'] = ($ev.installed -and $ev.firstLaunchOk -and $ev.uninstalled -and $leftovers.Count -eq 0 -and $installerExitCode -eq 0 -and $uninstallerExitCode -eq 0)

$ev | ConvertTo-Json -Depth 5 | Set-Content (Join-Path $evidenceDir 'sandbox-evidence.json') -Encoding UTF8
@(
  '# Windows Sandbox install-test — evidence'
  ''
  "- Установщик: $($ev.setupFile) (SHA-256: $($ev.setupSha256))"
  "- Установка: $($ev.installed)"
  "- Первый запуск: $($ev.firstLaunchOk)"
  "- Uninstall: $($ev.uninstalled)"
  "- Остатки после uninstall: $(if ($leftovers.Count) { $leftovers -join ', ' } else { 'нет' })"
  "- Вердикт: $(if ($ev.ok) { 'PASS' } else { 'FAIL' })"
  "- Заметки: $($ev.notes -join '; ')"
) | Set-Content (Join-Path $evidenceDir 'sandbox-evidence.md') -Encoding UTF8
Write-Host "Evidence: $evidenceDir\sandbox-evidence.json ok=$($ev.ok)"
# ПME8-230: exit-код равен вердикту, evidence не врёт зелёным.
if (-not $ev.ok) { exit 1 }
exit 0
