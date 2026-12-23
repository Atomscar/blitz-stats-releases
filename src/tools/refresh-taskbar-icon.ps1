# Blitz Stats — пересоздание закреплённых ярлыков панели задач и меню «Пуск».
# Windows запоминает значок закреплённого ярлыка при закреплении и не
# обновляет его при переустановке; перестройка кэша (ie4uinit) его не трогает.
# Скрипт находит в папках User Pinned ярлыки, указывающие на exe приложения,
# удаляет их и создаёт заново с тем же именем и IconLocation=<exe>,0.
# Best-effort: любая ошибка — молчаливый выход 0, установка не прерывается.
param([string]$ExePath)
# DH1629-KM01: System.AppUserModel.ID = com.blitzstats.app на ярлыках
# (закреплённый, рабочего стола, меню «Пуск» из BLITZ_SHORTCUT_PATHS),
# иначе закреплённый значок и окно — разные приложения для Windows,
# а тосты теряют идентичность. Best-effort через IPropertyStore.
function Set-ShortcutAumid([string]$Path) {
  try {
    if (-not $Path -or -not (Test-Path $Path)) { return }
    if (-not ('BlitzAumid' -as [type])) {
      Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
[ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IPropertyStore {
  int GetCount(out uint cProps);
  int GetAt(uint iProp, out PROPERTYKEY pkey);
  int GetValue(ref PROPERTYKEY key, out PROPVARIANT pv);
  int SetValue(ref PROPERTYKEY key, ref PROPVARIANT pv);
  int Commit();
}
[StructLayout(LayoutKind.Sequential)]
struct PROPERTYKEY { public Guid fmtid; public uint pid; }
[StructLayout(LayoutKind.Explicit)]
struct PROPVARIANT {
  [FieldOffset(0)] public ushort vt;
  [FieldOffset(8)] public IntPtr pwszVal;
}
public static class BlitzAumid {
  [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
  static extern int SHGetPropertyStoreFromParsingName(string path, IntPtr bindCtx, uint flags, ref Guid riid, out IPropertyStore store);
  [DllImport("ole32.dll")]
  static extern int PropVariantClear(ref PROPVARIANT pv);
  public static void Set(string path, string aumid) {
    Guid iid = new Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99");
    IPropertyStore store;
    int hr = SHGetPropertyStoreFromParsingName(path, IntPtr.Zero, 2, ref iid, out store);
    if (hr != 0 || store == null) return;
    try {
      PROPERTYKEY key = new PROPERTYKEY { fmtid = new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3"), pid = 5 };
      PROPVARIANT pv = new PROPVARIANT { vt = 31, pwszVal = Marshal.StringToCoTaskMemUni(aumid) };
      try { store.SetValue(ref key, ref pv); store.Commit(); }
      finally { PropVariantClear(ref pv); }
    } finally { Marshal.ReleaseComObject(store); }
  }
}
'@
    }
    [BlitzAumid]::Set($Path, 'com.blitzstats.app')
  } catch { }
}
try {
  if (-not $ExePath -or -not (Test-Path $ExePath)) { exit 0 }
  $shell = New-Object -ComObject WScript.Shell
  # Свой ярлык — только точный путь exe (нормализованный), чужая копия
  # с тем же leaf-именем не перецеливается.
  $exeFull = [System.IO.Path]::GetFullPath($ExePath)
  # П23BP234 (QC 13:44): переезд папки — закреплённый ярлык, чья цель
  # прежний exe установки (BLITZ_PREVIOUS_EXE_PATH от установщика),
  # перецеливается на новый exe; чужой ярлык с тем же именем файла
  # не трогается, цель сверяется полным путём.
  $prevExeFull = $null
  if ($env:BLITZ_PREVIOUS_EXE_PATH) {
    try { $prevExeFull = [System.IO.Path]::GetFullPath($env:BLITZ_PREVIOUS_EXE_PATH) } catch { $prevExeFull = $null }
    if ($prevExeFull -ieq $exeFull) { $prevExeFull = $null }
  }
  $icoPath = Join-Path (Split-Path $ExePath -Parent) 'icon.ico'
  # DH0744D16-WY04: закреплённые ярлыки панели задач и меню «Пуск»
  # текущего и остальных профилей (установщик с повышением), как
  # деинсталлятор чистит оба вида по всем профилям.
  $roamingRoots = @()
  if ($env:APPDATA) { $roamingRoots += $env:APPDATA }
  try {
    $profilesDir = (Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\ProfileList' -ErrorAction Stop).ProfilesDirectory
    $profilesDir = [System.Environment]::ExpandEnvironmentVariables([string]$profilesDir)
    if ($profilesDir -and (Test-Path $profilesDir)) {
      Get-ChildItem $profilesDir -Directory -ErrorAction SilentlyContinue | ForEach-Object {
        if ($_.Name -notin @('Default', 'Default User', 'Public', 'All Users') -and -not ($_.Attributes -band [System.IO.FileAttributes]::ReparsePoint)) {
          $roamingRoots += (Join-Path $_.FullName 'AppData\Roaming')
        }
      }
    }
  } catch { }
  $pinnedDirs = @()
  foreach ($roaming in $roamingRoots) {
    foreach ($pinnedRel in @('Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar', 'Microsoft\Internet Explorer\Quick Launch\User Pinned\StartMenu')) {
      $dir = Join-Path $roaming $pinnedRel
      if ($pinnedDirs -notcontains $dir) { $pinnedDirs += $dir }
    }
  }
  foreach ($pinnedDir in $pinnedDirs) {
    if (-not (Test-Path $pinnedDir)) { continue }
    try {
      Get-ChildItem $pinnedDir -Filter *.lnk -ErrorAction Stop | ForEach-Object {
        try {
          $sc = $shell.CreateShortcut($_.FullName)
          $target = ($sc.TargetPath -replace '"', '').Trim()
          $isOurs = $false
          if ($target) {
            try { $targetFull = [System.IO.Path]::GetFullPath($target); $isOurs = ($targetFull -ieq $exeFull) -or ($prevExeFull -and ($targetFull -ieq $prevExeFull)) } catch { $isOurs = $false }
          }
          if ($isOurs) {
            $name = $_.Name
            # Все свойства ярлыка переносятся; новый ярлык создаётся и
            # сохраняется ДО удаления старого — сбой Save не теряет
            # закреплённый ярлык.
            $tmpPath = Join-Path $pinnedDir ($name + '.new.lnk')
            $new = $shell.CreateShortcut($tmpPath)
            $new.TargetPath = $ExePath
            $new.Arguments = $sc.Arguments
            $new.WorkingDirectory = $sc.WorkingDirectory
            if ($prevExeFull -and $sc.WorkingDirectory) {
              try {
                if ([System.IO.Path]::GetFullPath($sc.WorkingDirectory) -ieq [System.IO.Path]::GetDirectoryName($prevExeFull)) {
                  $new.WorkingDirectory = Split-Path $ExePath -Parent
                }
              } catch { }
            }
            $new.Hotkey = $sc.Hotkey
            $new.Description = $sc.Description
            $new.WindowStyle = $sc.WindowStyle
            # Иконка из icon.ico рядом с exe (как у ярлыков рабочего
            # стола), а не из ресурса exe — один источник, кэш не
            # держит старую.
            if (Test-Path $icoPath) { $new.IconLocation = "$icoPath,0" } else { $new.IconLocation = "$ExePath,0" }
            $new.Save()
            Set-ShortcutAumid $tmpPath
            Remove-Item $_.FullName -Force -ErrorAction Stop
            Move-Item $tmpPath (Join-Path $pinnedDir $name) -Force -ErrorAction Stop
            Write-Output 'RECREATED'
          }
        } catch { }
      }
    } catch { }
  }
} catch { }
try {
  # П28KA28-KL05: каждый ярлык — своя переменная окружения; ';' легален
  # в именах папок Windows и разделителем путей не является.
  # BLITZ_SHORTCUT_PATHS читается целиком как один путь (совместимость).
  foreach ($shortcutPath in @($env:BLITZ_SHORTCUT_DESKTOP, $env:BLITZ_SHORTCUT_START, $env:BLITZ_SHORTCUT_PATHS)) {
    if ($shortcutPath) { Set-ShortcutAumid $shortcutPath }
  }
} catch { }
exit 0
