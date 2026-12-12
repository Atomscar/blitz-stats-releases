# Blitz Stats 2.2.1 — пересоздание закреплённого ярлыка панели задач.
# Windows запоминает значок закреплённого ярлыка при закреплении и не
# обновляет его при переустановке; перестройка кэша (ie4uinit) его не трогает.
# Скрипт находит в папке TaskBar ярлыки, указывающие на exe приложения,
# удаляет их и создаёт заново с тем же именем и IconLocation=<exe>,0.
# Best-effort: любая ошибка — молчаливый выход 0, установка не прерывается.
param([string]$ExePath)
try {
  if (-not $ExePath -or -not (Test-Path $ExePath)) { exit 0 }
  $taskbarDir = Join-Path $env:APPDATA 'Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar'
  if (-not (Test-Path $taskbarDir)) { exit 0 }
  $shell = New-Object -ComObject WScript.Shell
  $exeLeaf = [System.IO.Path]::GetFileName($ExePath)
  Get-ChildItem $taskbarDir -Filter *.lnk -ErrorAction Stop | ForEach-Object {
    try {
      $sc = $shell.CreateShortcut($_.FullName)
      $target = ($sc.TargetPath -replace '"', '').Trim()
      $isOurs = $false
      if ($target) {
        if ($target -ieq $ExePath) { $isOurs = $true }
        elseif ([System.IO.Path]::GetFileName($target) -ieq $exeLeaf) { $isOurs = $true }
      }
      if ($isOurs) {
        $name = $_.Name
        Remove-Item $_.FullName -Force -ErrorAction Stop
        $new = $shell.CreateShortcut((Join-Path $taskbarDir $name))
        $new.TargetPath = $ExePath
        # ПИ 2.2.8: иконка из icon.ico рядом с exe (как у ярлыков рабочего
        # стола), а не из ресурса exe — один источник, кэш не держит старую.
        $icoPath = Join-Path (Split-Path $ExePath -Parent) 'icon.ico'
        if (Test-Path $icoPath) { $new.IconLocation = "$icoPath,0" } else { $new.IconLocation = "$ExePath,0" }
        $new.Save()
      }
    } catch { }
  }
} catch { }
exit 0
