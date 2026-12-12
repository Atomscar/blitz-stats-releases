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
Icon "src/assets/icon.ico"
; 2.1.11: non-solid LZMA — the /SOLID stream crashes makensis (SIGBUS/SIGSEGV)
; on this low-memory Linux VM when it buffers the 201 MB app exe.
; Same LZMA algorithm, per-file streams; installed app identical.
SetCompressor lzma
RequestExecutionLevel user
SilentInstall silent
InstallDir "$TEMP\BlitzStats-${VERSION}"

!include "FileFunc.nsh"

Var CmdParams

Section "Run"
  SetOutPath "$INSTDIR"
  File /r "dist/win-unpacked/*"
  ; 2.2.7 package 6d (autostart): the inner exe runs from %TEMP%, so
  ; its process.execPath is a dead path after exit. Tell it where
  ; this portable file really lives (--portable-exe=$EXEPATH) so
  ; autostart registers THIS file, not the temp copy; and forward
  ; our own command line (autostart launches us with --hidden —
  ; dropping it would start the app visible at every login).
  ${GetParameters} $CmdParams
  Exec '"$INSTDIR\Blitz Stats.exe" --portable-exe="$EXEPATH" $CmdParams'
SectionEnd
