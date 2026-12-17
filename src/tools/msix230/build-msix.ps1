# build-msix.ps1 — PSKILL1-230: сборка MSIX из win-unpacked БЕЗ подписи.
# Пакет для Microsoft Store подписывает сам Store при публикации
# (бесплатно); локально неподписанный .msix не установится при включённом
# Smart App Control — это честно, а не баг скрипта. Платная подпись не
# подключается. Публикация в Store здесь НЕ делается (шаг владельца).
#
# Использование (Windows + Windows SDK, makeappx.exe в PATH):
#   powershell -File build-msix.ps1 -UnpackedDir ..\..\dist\win-unpacked `
#     -IdentityName <из Partner Center> -Publisher <CN=... из Partner Center> `
#     -PublisherDisplayName <имя издателя>
# Без Identity/Publisher скрипт отказывается: плейсхолдеры шаблона
# нельзя отправлять в Store и нельзя маскировать под готовый пакет.
param(
  [Parameter(Mandatory = $true)][string]$UnpackedDir,
  [string]$IdentityName = '',
  [string]$Publisher = '',
  [string]$PublisherDisplayName = '',
  [string]$OutFile = ''
)
$ErrorActionPreference = 'Stop'

if (-not $IdentityName -or -not $Publisher -or -not $PublisherDisplayName) {
  Write-Error ('Нет Identity/Publisher из Partner Center: MSIX для Store собрать нельзя. ' +
    'Зарегистрируйте приложение в Microsoft Store (шаг владельца) и передайте значения параметрами.')
  exit 2
}
if ($Publisher -notmatch '^CN=') {
  Write-Error "Publisher должен быть в форме CN=... как в Partner Center, получено: $Publisher"
  exit 2
}
$makeappx = Get-Command makeappx.exe -ErrorAction SilentlyContinue
if (-not $makeappx) {
  Write-Error 'makeappx.exe не найден: поставьте Windows SDK (бесплатно) и добавьте его bin в PATH.'
  exit 2
}
$exe = Join-Path $UnpackedDir 'Blitz Stats.exe'
if (-not (Test-Path $exe)) {
  Write-Error "В $UnpackedDir нет 'Blitz Stats.exe': нужен win-unpacked того же артефакта, что идёт в канал."
  exit 2
}

$pkg = Get-Content (Join-Path $PSScriptRoot '..\..\package.json') -Raw | ConvertFrom-Json
# ПME9-230: MSIX-версия — числовое ядро X.Y.Z.0; prerelease/build
# срезаются (2.3.1-beta.1 -> 2.3.1.0), компоненты <= 65535.
$versionCore = ($pkg.version -replace '[-+].*$', '')
if ($versionCore -notmatch '^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$') {
  Write-Error "Версия package.json '$($pkg.version)' не даёт числового ядра X.Y.Z для MSIX."
  exit 2
}
foreach ($part in $versionCore.Split('.')) {
  if ([int]$part -gt 65535) { Write-Error "Компонент версии $part > 65535 (предел MSIX)."; exit 2 }
}
$version4 = "$versionCore.0"
if (-not $OutFile) { $OutFile = Join-Path $PSScriptRoot "BlitzStats-$($pkg.version).msix" }

$stage = Join-Path ([IO.Path]::GetTempPath()) ("blitz-msix-" + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $stage | Out-Null
try {
  Copy-Item (Join-Path $UnpackedDir '*') $stage -Recurse
  $assets = Join-Path $stage 'Assets'
  New-Item -ItemType Directory -Path $assets -Force | Out-Null
  # Логотипы Store: пока из существующей иконки приложения; финальные
  # размеры 44/150/StoreLogo готовит владелец перед подачей в Store.
  $logo = Join-Path $PSScriptRoot '..\..\assets\logo.png'
  if (Test-Path $logo) {
    Copy-Item $logo (Join-Path $assets 'StoreLogo.png')
    Copy-Item $logo (Join-Path $assets 'Square150x150Logo.png')
    Copy-Item $logo (Join-Path $assets 'Square44x44Logo.png')
  } else {
    Write-Error "Нет assets\logo.png для логотипов MSIX."
    exit 2
  }
  $manifest = Get-Content (Join-Path $PSScriptRoot 'AppxManifest.xml') -Raw
  # ПME9-230: значения Partner Center XML-экранируются (& < > " '),
  # иначе Publisher с & ломает манифест или инжектит разметку.
  $esc = { param($v) [System.Security.SecurityElement]::Escape($v) }
  $manifest = $manifest.Replace('__STORE_IDENTITY_NAME__', (& $esc $IdentityName))
  $manifest = $manifest.Replace('__STORE_PUBLISHER__', (& $esc $Publisher))
  $manifest = $manifest.Replace('__STORE_PUBLISHER_DISPLAY_NAME__', (& $esc $PublisherDisplayName))
  $manifest = $manifest.Replace('__VERSION_4PART__', $version4)
  if ($manifest -match '__STORE_|__VERSION_') {
    Write-Error 'В манифесте остались плейсхолдеры: пакет не готов.'
    exit 2
  }
  Set-Content (Join-Path $stage 'AppxManifest.xml') $manifest -Encoding UTF8
  # /o перезаписать, подпись НЕ ставим: Store переподпишет сам.
  & $makeappx.Source pack /d $stage /p $OutFile /o
  if ($LASTEXITCODE -ne 0) { Write-Error "makeappx pack упал с кодом $LASTEXITCODE"; exit 1 }
  Write-Host "MSIX собран (без подписи, для загрузки в Store): $OutFile версия $version4"
  Write-Host 'Локально при включённом Smart App Control он не установится до подписи Store — это ожидаемо.'
} finally {
  Remove-Item $stage -Recurse -Force -ErrorAction SilentlyContinue
}
