; Blitz Stats — portable self-extracting launcher (NSIS)
; Extracts the app to a temp folder and runs it. No installation, no admin rights.
; VERSION comes from the build: makensis /DVERSION=x.y.z (like installer.nsi).
; Locally without the parameter it is a dev value — do not publish that build.
!define APPNAME "Blitz Stats"
!ifndef VERSION
  !define VERSION "0.0.0-dev"
!endif
Name "${APPNAME} ${VERSION} Portable"
OutFile "Blitz Stats.exe"
; ПИ 2.2.8: пути абсолютные через ${__FILEDIR__}, как в installer.nsi
; (относительные ломали Windows makensis — класс сборки #6, 2.2.5).
Icon "${__FILEDIR__}\src\assets\icon.ico"
ManifestDPIAware true
; 2.1.11: non-solid LZMA — the /SOLID stream crashes makensis (SIGBUS/SIGSEGV)
; on this low-memory Linux VM when it buffers the 201 MB app exe.
; Same LZMA algorithm, per-file streams; installed app identical.
SetCompressor lzma
RequestExecutionLevel user
SilentInstall silent
; ПИНСТ230: папка распаковки непредсказуема и свежая на каждый запуск
; (задаётся в .onInit) — подложенный exe/DLL не подхватывается.

!include "FileFunc.nsh"
!include "LogicLib.nsh"

Var CmdParams
Var ExtractTry

Function .onInit
  ; Защита запущенного экземпляра: второе окно не плодим и не распаковываем
  ; поверх — показываем уже открытое приложение и выходим.
  FindWindow $0 "" "Blitz Stats"
  IntCmp $0 0 portable_not_running
    ShowWindow $0 9 ; SW_RESTORE
    BringToFront
    Abort
  portable_not_running:
  StrCpy $ExtractTry 0
  pick_extract_dir:
    System::Call "kernel32::GetTickCount()i.r0"
    System::Call "kernel32::GetCurrentProcessId()i.r1"
    StrCpy $INSTDIR "$TEMP\BlitzStats-${VERSION}-$0-$1-$ExtractTry"
    IfFileExists "$INSTDIR\*.*" 0 extract_dir_free
    IntOp $ExtractTry $ExtractTry + 1
    ${If} $ExtractTry > 20
      MessageBox MB_OK|MB_ICONSTOP "Не удалось создать временную папку для Blitz Stats."
      Abort
    ${EndIf}
    Goto pick_extract_dir
  extract_dir_free:
    CreateDirectory "$INSTDIR"
FunctionEnd

Section "Run"
  SetOutPath "$INSTDIR"
  ; Всегда свежая распаковка в только что созданную папку: повторный
  ; запуск не исполняет чужой/старый exe из предсказуемого TEMP.
  ; Single-instance самого приложения покажет уже открытое окно.
  File /r "${__FILEDIR__}\dist\win-unpacked\*"
  IfFileExists "$INSTDIR\Blitz Stats.exe" 0 extract_failed
  Goto extract_ok
  extract_failed:
    MessageBox MB_OK|MB_ICONSTOP "Распаковка Blitz Stats не удалась."
    Abort
  extract_ok:
  ${GetParameters} $CmdParams
  Exec '"$INSTDIR\Blitz Stats.exe" --portable-exe="$EXEPATH" $CmdParams'
SectionEnd
