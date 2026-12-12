; Blitz Stats — NSIS setup installer (built by GitHub Actions on windows-latest,
; ВАЖНО (2.2.7, баг 9): файл ДОЛЖЕН сохраняться в UTF-8 С BOM — без BOM
; makensis читает скрипт как ANSI, и русский текст («Запустить Blitz Stats»
; на финишной странице, «Удалить ...» в меню «Пуск») компилируется в кракозябры.
; НЕ УБИРАТЬ BOM при правках, иначе вернётся mojibake.
; version via makensis /DVERSION=x.y.z; locally use the dev default with care)
; Installs to Program Files, creates Desktop + Start Menu shortcuts, registers uninstall.
; 2.1.7: reinstall auto-detects the previous install folder — if Blitz Stats
; is already installed, the setup installs into the same folder WITHOUT
; showing the directory page and WITHOUT asking. First install still shows
; the folder page (default C:\Program Files\Blitz Stats).
!define APPNAME "Blitz Stats"
; VERSION прилетает из CI: makensis /DVERSION=x.y.z (см. build-release.yml).
; Локально без параметра — dev-значение, такой установщик нельзя публиковать.
!ifndef VERSION
  !define VERSION "0.0.0-dev"
!endif
!define COMPANY "Atomscar"
!define UNINST_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APPNAME}"

Name "${APPNAME} ${VERSION}"
OutFile "BlitzStats-Setup-${VERSION}.exe"
InstallDir "$PROGRAMFILES\${APPNAME}"
Icon "${__FILEDIR__}\src\assets\icon.ico"
UninstallIcon "${__FILEDIR__}\src\assets\icon.ico"
RequestExecutionLevel admin
; ПИ 2.2.8: установщик DPI-aware — иначе при масштабе Windows 125/150%
; DWM растягивает окно установщика битмапом и текст/эмблема мыльные.
ManifestDPIAware true
; 2.1.11: non-solid LZMA — the /SOLID stream crashes makensis (SIGBUS/SIGSEGV)
; on this low-memory Linux VM when it buffers the 201 MB app exe
; (solid works up to ~100 MB, fails at 201 MB). Same LZMA algorithm,
; per-file streams instead of one solid stream; installed app identical.
SetCompressor lzma

!include "MUI2.nsh"
!include "LogicLib.nsh"
!include "FileFunc.nsh"
!include "x64.nsh"

; 2.1.9 FIX — the branded icon: a plain `Icon` directive above is NOT
; enough. MUI2 defines its own default MUI_ICON (the stock NSIS
; modern-install.ico) and applies it AFTER the `Icon` line, so the finished
; Setup used to carry the generic NSIS icon — which is exactly why 2.1.8
; "fixed" it with fix-icon.js on the finished .exe and broke the NSIS
; integrity check. Defining MUI_ICON / MUI_UNINSTALLICON here (before the
; first MUI page macro) makes makensis embed the branded icon at compile
; time — no post-processing of the finished installer, ever.
!define MUI_ICON "${__FILEDIR__}\src\assets\icon.ico"
!define MUI_UNINSTALLICON "${__FILEDIR__}\src\assets\icon.ico"
; ПИ 2.2.8: весь установщик в фирменном дизайне EMBERCHARGE (приказ
; пользователя 12 Dec 07:50 «смени на наш логотип и фон»): sidebar
; 164x314 с эмблемой на emblem background — приветствие/завершение и
; деинсталлятор; header 150x57 с медальоном — все внутренние страницы
; (путь, установка, подтверждение удаления). Старый оранжевый танк
; «BLITZ» и фон поля боя убраны. Ассеты: tools/make-installer-assets.py.
; 2.2.5 build #6: файлы ЕСТЬ в checkout (ls доказал), но Windows makensis
; 3.13 (Chocolatey) всё равно говорит "no files found" для относительных
; путей в макросе MUI. Поэтому все пути к файлам здесь — АБСОЛЮТНЫЕ через
; ${__FILEDIR__} (каталог самого installer.nsi): они не зависят от того,
; относительно чего makensis резолвит пути. Проверено на Linux makensis 3.11
; и на Windows-сборке 2.2.5 #7. 2.2.6: этот фикс был утерян при синке из
; autobuild (там лежала старая версия) — run #10 упал точно так же, как #5/#6.
!define MUI_WELCOMEFINISHPAGE_BITMAP "${__FILEDIR__}\src\assets\install-welcome.bmp"
!define MUI_HEADERIMAGE
!define MUI_HEADERIMAGE_BITMAP "${__FILEDIR__}\src\assets\install-header.bmp"
; ПИ 2.2.8: NOSTRETCH у header-битмапа убран — дока MUI прямо
; запрещает его для битмапа точного размера: при кастомном DPI поле
; заголовка другого размера и картинка не встанет по полю.
!define MUI_UNWELCOMEFINISHPAGE_BITMAP "${__FILEDIR__}\src\assets\install-welcome.bmp"
!define MUI_HEADERIMAGE_UNBITMAP "${__FILEDIR__}\src\assets\install-header.bmp"

Var PrevFound
Var UninstHive
Var UninstHiveIdx

; Try one registry value as a previous install folder. $0 = candidate path.
; Accepts it only if it is non-empty and the folder exists (Blitz Stats.exe
; inside, or at least the folder itself). On success sets $INSTDIR and
; $PrevFound=1. Leaves $PrevFound untouched on failure.
Function TryPrevDir
  ${If} $0 == ""
    Return
  ${EndIf}
  ${If} $PrevFound == 1
    Return
  ${EndIf}
  IfFileExists "$0\*.*" 0 +3
    StrCpy $INSTDIR "$0"
    StrCpy $PrevFound 1
FunctionEnd

Function .onInit
  StrCpy $PrevFound 0
  ; 1) InstallLocation, HKLM then HKCU (default registry view — the same
  ;    view this installer writes to, so a previous install by this
  ;    installer is found here first).
  ReadRegStr $0 HKLM "${UNINST_KEY}" "InstallLocation"
  Call TryPrevDir
  ReadRegStr $0 HKCU "${UNINST_KEY}" "InstallLocation"
  Call TryPrevDir
  ; 2) Fallback: derive the folder from UninstallString
  ;    ("<dir>\Uninstall.exe" -> "<dir>"), HKLM then HKCU.
  ReadRegStr $0 HKLM "${UNINST_KEY}" "UninstallString"
  ${If} $0 != ""
    ${GetParent} "$0" $0
    Call TryPrevDir
  ${EndIf}
  ReadRegStr $0 HKCU "${UNINST_KEY}" "UninstallString"
  ${If} $0 != ""
    ${GetParent} "$0" $0
    Call TryPrevDir
  ${EndIf}
  ; 3) Same keys in the 64-bit registry view (covers an install written
  ;    by a 64-bit-view writer, e.g. a future installer or a manual entry).
  ${If} ${RunningX64}
    SetRegView 64
    ReadRegStr $0 HKLM "${UNINST_KEY}" "InstallLocation"
    Call TryPrevDir
    ReadRegStr $0 HKLM "${UNINST_KEY}" "UninstallString"
    ${If} $0 != ""
      ${GetParent} "$0" $0
      Call TryPrevDir
    ${EndIf}
    SetRegView 32
  ${EndIf}
  ; If nothing was found, $INSTDIR stays at the default
  ; ($PROGRAMFILES\Blitz Stats) and $PrevFound stays 0.
FunctionEnd

; Skip the directory page entirely on reinstall (Abort in the PRE function
; makes MUI move on to the next page). First install shows it as before.
Function SkipDirPage
  ${If} $PrevFound == 1
    Abort
  ${EndIf}
FunctionEnd

!define MUI_FINISHPAGE_RUN "$INSTDIR\Blitz Stats.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Запустить Blitz Stats"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_LICENSE "src\LICENSE"
!define MUI_PAGE_CUSTOMFUNCTION_PRE SkipDirPage
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
; ПИ 2.2.8: деинсталлятор — те же эмблема/фон, что у установщика
; (раньше страниц MUI у него не было вовсе — голый диалог NSIS).
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_UNPAGE_FINISH
!insertmacro MUI_LANGUAGE "Russian"

Section "Install"
  SetOutPath "$INSTDIR"
  ; ПР 2.2.8 п.9: остатки прошлых версий не должны переживать установку
  ; поверх (целостность честно желтела на «лишних» файлах). Удаляем
  ; известные legacy-файлы ДО копирования: если текущий состав их
  ; содержит (GPU-библиотеки Electron), File /r ниже вернёт свежие.
  Delete "$INSTDIR\resources\integrity.json"
  Delete "$INSTDIR\resources\elevate.exe"
  Delete "$INSTDIR\libEGL.dll"
  Delete "$INSTDIR\libGLESv2.dll"
  RMDir /r "$INSTDIR\resources\app.asar.unpacked\node_modules\@oxc-parser"
  File /r "${__FILEDIR__}\dist\win-unpacked\*"
  ; Ship the single branded icon file and point every shortcut at it, so the
  ; Desktop / Start Menu shortcuts always show the branded icon, never a
  ; generic one — even if Windows caches the target exe's icon differently.
  File "${__FILEDIR__}\src\assets\icon.ico"
  File "${__FILEDIR__}\src\tools\refresh-taskbar-icon.ps1"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  ; ПИ 2.2.8: ярлыки пересоздаются с нуля (Delete + Create), а не
  ; перезаписываются поверх: Windows кэширует иконку ярлыка по пути
  ; icon.ico, и старая иконка может держаться кэшем после обновления.
  ; Пересоздание + SHChangeNotify ниже + ie4uinit — всё, что установщик
  ; может сделать сам; закреплённый ярлык панели задач пересоздаёт
  ; refresh-taskbar-icon.ps1. Полный сброс кэша иконок Windows
  ; установщику недоступен (нужен перезапуск Explorer/перелогин).
  Delete "$DESKTOP\${APPNAME}.lnk"
  CreateShortcut "$DESKTOP\${APPNAME}.lnk" "$INSTDIR\${APPNAME}.exe" "" "$INSTDIR\icon.ico" 0
  CreateDirectory "$SMPROGRAMS\${APPNAME}"
  Delete "$SMPROGRAMS\${APPNAME}\${APPNAME}.lnk"
  CreateShortcut "$SMPROGRAMS\${APPNAME}\${APPNAME}.lnk" "$INSTDIR\${APPNAME}.exe" "" "$INSTDIR\icon.ico" 0
  Delete "$SMPROGRAMS\${APPNAME}\Удалить ${APPNAME}.lnk"
  CreateShortcut "$SMPROGRAMS\${APPNAME}\Удалить ${APPNAME}.lnk" "$INSTDIR\Uninstall.exe" "" "$INSTDIR\icon.ico" 0
  System::Call "shell32::SHChangeNotify(i 0x8000000, i 0, i 0, i 0)"
  WriteRegStr HKLM "${UNINST_KEY}" "DisplayName" "${APPNAME} ${VERSION}"
  WriteRegStr HKLM "${UNINST_KEY}" "UninstallString" "$INSTDIR\Uninstall.exe"
  ; InstallLocation is what the NEXT installer (2.1.9+) reads in .onInit to
  ; find this folder again — without it, reinstall auto-detection cannot work.
  WriteRegStr HKLM "${UNINST_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKLM "${UNINST_KEY}" "DisplayIcon" "$INSTDIR\icon.ico"
  WriteRegStr HKLM "${UNINST_KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKLM "${UNINST_KEY}" "Publisher" "${COMPANY}"
  ; 2.2.1: taskbar icon — ie4uinit -show alone did not work: Windows keeps
  ; the pinned shortcut's icon separately and cache rebuilds do not touch it.
  ; So the installer (best-effort, never aborts the install) recreates the
  ; pinned TaskBar shortcut with the new icon, then clears and rebuilds the
  ; icon cache. The app itself does the same on first launch of 2.2.1 and via
  ; the Settings button «Обновить значок на панели задач».
  ExecWait 'powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$INSTDIR\refresh-taskbar-icon.ps1" "$INSTDIR\${APPNAME}.exe"'
  IfFileExists "$WINDIR\System32\ie4uinit.exe" 0 +3
    Exec '"$WINDIR\System32\ie4uinit.exe" -ClearIconCache'
    Exec '"$WINDIR\System32\ie4uinit.exe" -show'
SectionEnd

Section "Uninstall"
  ; 2.2.7 пакет 6д: автозапуск не переживает удаление приложения.
  ; Electron пишет значение electron.app.<app name> в HKCU Run;
  ; Windows при отключении в Параметрах добавляет деактивацию в
  ; Explorer\StartupApproved\Run. Чистим оба ключа и все варианты имени
  ; (productName «Blitz Stats» и dev-имя «blitz-stats» из
  ; package.json), иначе после удаления Windows каждый вход
  ; пытается запустить удалённый exe (битая запись в автозагрузке).
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "electron.app.${APPNAME}"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "electron.app.blitz-stats"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${APPNAME}"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "blitz-stats"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "electron.app.${APPNAME}"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "electron.app.blitz-stats"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "${APPNAME}"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "blitz-stats"
  ; HKLM — на случай машинной записи; оба вида реестра (32/64).
  DeleteRegValue HKLM "Software\Microsoft\Windows\CurrentVersion\Run" "electron.app.${APPNAME}"
  DeleteRegValue HKLM "Software\Microsoft\Windows\CurrentVersion\Run" "electron.app.blitz-stats"
  DeleteRegValue HKLM "Software\Microsoft\Windows\CurrentVersion\Run" "${APPNAME}"
  DeleteRegValue HKLM "Software\Microsoft\Windows\CurrentVersion\Run" "blitz-stats"
  DeleteRegValue HKLM "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "electron.app.${APPNAME}"
  DeleteRegValue HKLM "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "electron.app.blitz-stats"
  DeleteRegValue HKLM "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "${APPNAME}"
  DeleteRegValue HKLM "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "blitz-stats"
  ${If} ${RunningX64}
    SetRegView 64
    DeleteRegValue HKLM "Software\Microsoft\Windows\CurrentVersion\Run" "electron.app.${APPNAME}"
    DeleteRegValue HKLM "Software\Microsoft\Windows\CurrentVersion\Run" "electron.app.blitz-stats"
    DeleteRegValue HKLM "Software\Microsoft\Windows\CurrentVersion\Run" "${APPNAME}"
    DeleteRegValue HKLM "Software\Microsoft\Windows\CurrentVersion\Run" "blitz-stats"
    DeleteRegValue HKLM "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "electron.app.${APPNAME}"
    DeleteRegValue HKLM "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "electron.app.blitz-stats"
    DeleteRegValue HKLM "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "${APPNAME}"
    DeleteRegValue HKLM "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "blitz-stats"
    SetRegView 32
  ${EndIf}
  ; Деинсталлятор с повышением: HKCU выше — куст админа, а
  ; автозапуск мог включить другой пользователь. Проходим все
  ; загруженные кусты HKU (незагруженные кусты не видны — их
  ; запись инертна до входа того пользователя, полностью это
  ; не закрыть из деинсталлятора).
  StrCpy $UninstHiveIdx 0
  ${Do}
    EnumRegKey $UninstHive HKU "" $UninstHiveIdx
    ${If} $UninstHive == ""
      ${ExitDo}
    ${EndIf}
    DeleteRegValue HKU "$UninstHive\Software\Microsoft\Windows\CurrentVersion\Run" "electron.app.${APPNAME}"
    DeleteRegValue HKU "$UninstHive\Software\Microsoft\Windows\CurrentVersion\Run" "electron.app.blitz-stats"
    DeleteRegValue HKU "$UninstHive\Software\Microsoft\Windows\CurrentVersion\Run" "${APPNAME}"
    DeleteRegValue HKU "$UninstHive\Software\Microsoft\Windows\CurrentVersion\Run" "blitz-stats"
    DeleteRegValue HKU "$UninstHive\Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "electron.app.${APPNAME}"
    DeleteRegValue HKU "$UninstHive\Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "electron.app.blitz-stats"
    DeleteRegValue HKU "$UninstHive\Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "${APPNAME}"
    DeleteRegValue HKU "$UninstHive\Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "blitz-stats"
    IntOp $UninstHiveIdx $UninstHiveIdx + 1
  ${Loop}
  Delete "$INSTDIR\Uninstall.exe"
  RMDir /r "$INSTDIR"
  Delete "$DESKTOP\${APPNAME}.lnk"
  Delete "$SMPROGRAMS\${APPNAME}\${APPNAME}.lnk"
  Delete "$SMPROGRAMS\${APPNAME}\Удалить ${APPNAME}.lnk"
  RMDir "$SMPROGRAMS\${APPNAME}"
  DeleteRegKey HKLM "${UNINST_KEY}"
SectionEnd
