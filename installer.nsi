; Blitz Stats — NSIS setup installer (built with makensis on Linux)
; ВАЖНО (2.2.7, баг 9): файл ДОЛЖЕН сохраняться в UTF-8 С BOM — без BOM
; makensis читает скрипт как ANSI, и русский текст («Запустить Blitz Stats»
; на финишной странице, «Удалить ...» в меню «Пуск») компилируется в кракозябры.
; НЕ УБИРАТЬ BOM при правках, иначе вернётся mojibake.
; Installs to Program Files, creates Desktop + Start Menu shortcuts, registers uninstall.
; 2.1.7: reinstall auto-detects the previous install folder — if Blitz Stats
; is already installed, the setup installs into the same folder WITHOUT
; showing the directory page and WITHOUT asking. First install still shows
; the folder page (default C:\Program Files\Blitz Stats).
!define APPNAME "Blitz Stats"
; VERSION прилетает из CI: makensis /DVERSION=x.y.z.
; Локально без параметра — dev-значение, такой установщик нельзя публиковать.
!ifndef VERSION
  !error "VERSION is required: dev build 0.0.0-dev must not be built or published (HY18)"
!endif
!if "${VERSION}" == "0.0.0-dev"
  !error "VERSION=0.0.0-dev is a dev build and must not be built or published (HY18)"
!endif
!define COMPANY "Atomscar"
!define UNINST_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APPNAME}"

Name "${APPNAME} ${VERSION}"
OutFile "BlitzStats-Setup-${VERSION}.exe"
InstallDir "$PROGRAMFILES64\${APPNAME}"
Icon "${__FILEDIR__}\src\assets\icon.ico"
UninstallIcon "${__FILEDIR__}\src\assets\icon.ico"
RequestExecutionLevel admin
; ПLIC-NSIS-230: Unicode явно — страница лицензии читает LICENSE-nsis.txt
; в UTF-16LE с BOM (UTF-8 LICENSE без BOM давала кракозябры на ПК владельца).
Unicode true
; ПИ 2.2.8: установщик DPI-aware — иначе при масштабе Windows 125/150%
; DWM растягивает окно установщика битмапом и текст/эмблема мыльные.
ManifestDPIAware true
; MAXC6-230: длинные пути (>260) в манифесте установщика; read-back —
; tools/installer-ota230.test.cjs, живой глубокий профиль — Windows smoke.
ManifestLongPathAware true
; CW01/CW02/CW03-230: VERSION строго ^\d+\.\d+\.\d+(-(alpha|beta|rc)\.\d+)?$
; без leading zero (02.03.00), компоненты <=65535 (VIProductVersion),
; без символов пути/пробелов/$/кавычек. Prerelease поддерживается
; end-to-end: OutFile/DisplayVersion/маркер — полная версия,
; VIProductVersion и версия exe — числовое ядро VERSION_NUMERIC.
; VERSION regex: ^\d+\.\d+\.\d+$ или с prerelease -beta.N, компоненты <=65535, без leading zero.
; Разбор на этапе сборки по строке, без временного файла:
; на Windows-раннере временный файл разбора VERSION не удалялся
; после файлового чтения (release-build #12, installer.nsi:70).
; Строковый разбор файлов не создаёт: класс handle/антивирус/
; read-only убран целиком, проверки VERSION ниже без ослабления.
!define VERSION_NUMERIC "0.0.0"
!define VERSION_PRE ""
!if "${VERSION}" != "0.0.0-dev"
  !searchreplace VERSION_NOSLASH "${VERSION}" "/" "_"
  !if "${VERSION_NOSLASH}" != "${VERSION}"
    !error "VERSION must not contain path characters: ${VERSION}"
  !endif
  !searchreplace VERSION_NOBACKSLASH "${VERSION}" "\" "_"
  !if "${VERSION_NOBACKSLASH}" != "${VERSION}"
    !error "VERSION must not contain path characters: ${VERSION}"
  !endif
  !searchreplace VERSION_NODOLLAR "${VERSION}" "$" "_"
  !if "${VERSION_NODOLLAR}" != "${VERSION}"
    !error "VERSION must not contain $ or spaces: ${VERSION}"
  !endif
  !searchreplace VERSION_NOSPACE "${VERSION}" " " "_"
  !if "${VERSION_NOSPACE}" != "${VERSION}"
    !error "VERSION must not contain $ or spaces: ${VERSION}"
  !endif
  !searchparse "v=${VERSION};" "v=" VERSION_MAJOR "." VERSION_MINOR "." VERSION_PATCHREST ";"
  !searchreplace VERSION_PATCHREST_NODASH "${VERSION_PATCHREST}" "-" "."
  !if "${VERSION_PATCHREST_NODASH}" == "${VERSION_PATCHREST}"
    !define VERSION_PATCH "${VERSION_PATCHREST}"
  !else
    !searchparse "v=${VERSION_PATCHREST};" "v=" VERSION_PATCH "-" VERSION_PRE_PARSED ";"
    !define /redef VERSION_PRE "${VERSION_PRE_PARSED}"
  !endif
  !if "${VERSION_MAJOR}" == ""
    !error "VERSION must be x.y.z or x.y.z-beta.N: ${VERSION}"
  !endif
  !if "${VERSION_MINOR}" == ""
    !error "VERSION must be x.y.z or x.y.z-beta.N: ${VERSION}"
  !endif
  !if "${VERSION_PATCH}" == ""
    !error "VERSION must be x.y.z or x.y.z-beta.N: ${VERSION}"
  !endif
  !searchreplace VERSION_PATCH_NODOT "${VERSION_PATCH}" "." ""
  !if "${VERSION_PATCH_NODOT}" != "${VERSION_PATCH}"
    !error "VERSION must be x.y.z or x.y.z-beta.N: ${VERSION}"
  !endif
  ; HY02: компоненты ядра — только цифры (2a.3.0 / 2.3.+1 = !error),
  ; как VERSION_PRE_NUM ниже, а не только проверка >65535.
  !searchreplace MAJOR_S0 "${VERSION_MAJOR}" "0" ""
  !searchreplace MAJOR_S1 "${MAJOR_S0}" "1" ""
  !searchreplace MAJOR_S2 "${MAJOR_S1}" "2" ""
  !searchreplace MAJOR_S3 "${MAJOR_S2}" "3" ""
  !searchreplace MAJOR_S4 "${MAJOR_S3}" "4" ""
  !searchreplace MAJOR_S5 "${MAJOR_S4}" "5" ""
  !searchreplace MAJOR_S6 "${MAJOR_S5}" "6" ""
  !searchreplace MAJOR_S7 "${MAJOR_S6}" "7" ""
  !searchreplace MAJOR_S8 "${MAJOR_S7}" "8" ""
  !searchreplace MAJOR_S9 "${MAJOR_S8}" "9" ""
  !if "${MAJOR_S9}" != ""
    !error "VERSION component must be digits only: ${VERSION}"
  !endif
  !searchreplace MINOR_S0 "${VERSION_MINOR}" "0" ""
  !searchreplace MINOR_S1 "${MINOR_S0}" "1" ""
  !searchreplace MINOR_S2 "${MINOR_S1}" "2" ""
  !searchreplace MINOR_S3 "${MINOR_S2}" "3" ""
  !searchreplace MINOR_S4 "${MINOR_S3}" "4" ""
  !searchreplace MINOR_S5 "${MINOR_S4}" "5" ""
  !searchreplace MINOR_S6 "${MINOR_S5}" "6" ""
  !searchreplace MINOR_S7 "${MINOR_S6}" "7" ""
  !searchreplace MINOR_S8 "${MINOR_S7}" "8" ""
  !searchreplace MINOR_S9 "${MINOR_S8}" "9" ""
  !if "${MINOR_S9}" != ""
    !error "VERSION component must be digits only: ${VERSION}"
  !endif
  !searchreplace PATCH_S0 "${VERSION_PATCH}" "0" ""
  !searchreplace PATCH_S1 "${PATCH_S0}" "1" ""
  !searchreplace PATCH_S2 "${PATCH_S1}" "2" ""
  !searchreplace PATCH_S3 "${PATCH_S2}" "3" ""
  !searchreplace PATCH_S4 "${PATCH_S3}" "4" ""
  !searchreplace PATCH_S5 "${PATCH_S4}" "5" ""
  !searchreplace PATCH_S6 "${PATCH_S5}" "6" ""
  !searchreplace PATCH_S7 "${PATCH_S6}" "7" ""
  !searchreplace PATCH_S8 "${PATCH_S7}" "8" ""
  !searchreplace PATCH_S9 "${PATCH_S8}" "9" ""
  !if "${PATCH_S9}" != ""
    !error "VERSION component must be digits only: ${VERSION}"
  !endif
  !searchreplace VERSION_MAJOR_LZ "X${VERSION_MAJOR}" "X0" "Y"
  !if "${VERSION_MAJOR_LZ}" != "X${VERSION_MAJOR}"
    !if "${VERSION_MAJOR}" != "0"
      !error "VERSION component has leading zero: ${VERSION}"
    !endif
  !endif
  !searchreplace VERSION_MINOR_LZ "X${VERSION_MINOR}" "X0" "Y"
  !if "${VERSION_MINOR_LZ}" != "X${VERSION_MINOR}"
    !if "${VERSION_MINOR}" != "0"
      !error "VERSION component has leading zero: ${VERSION}"
    !endif
  !endif
  !searchreplace VERSION_PATCH_LZ "X${VERSION_PATCH}" "X0" "Y"
  !if "${VERSION_PATCH_LZ}" != "X${VERSION_PATCH}"
    !if "${VERSION_PATCH}" != "0"
      !error "VERSION component has leading zero: ${VERSION}"
    !endif
  !endif
  !if ${VERSION_MAJOR} > 65535
    !error "VERSION component >65535: ${VERSION}"
  !endif
  !if ${VERSION_MINOR} > 65535
    !error "VERSION component >65535: ${VERSION}"
  !endif
  !if ${VERSION_PATCH} > 65535
    !error "VERSION component >65535: ${VERSION}"
  !endif
  !if "${VERSION_PRE}" != ""
    !searchparse "v=${VERSION_PRE};" "v=" VERSION_PRE_NAME "." VERSION_PRE_NUM ";"
    !if "${VERSION_PRE_NAME}" != "alpha"
      !if "${VERSION_PRE_NAME}" != "beta"
        !if "${VERSION_PRE_NAME}" != "rc"
          !error "VERSION prerelease must be alpha.N, beta.N or rc.N: ${VERSION}"
        !endif
      !endif
    !endif
    !if "${VERSION_PRE_NUM}" == ""
      !error "VERSION prerelease must be alpha.N, beta.N or rc.N: ${VERSION}"
    !endif
    !searchreplace VERSION_PRE_NUM_NODOT "${VERSION_PRE_NUM}" "." ""
    !if "${VERSION_PRE_NUM_NODOT}" != "${VERSION_PRE_NUM}"
      !error "VERSION prerelease must be alpha.N, beta.N or rc.N: ${VERSION}"
    !endif
    !searchreplace VERSION_PRE_NUM_LZ "X${VERSION_PRE_NUM}" "X0" "Y"
    !if "${VERSION_PRE_NUM_LZ}" != "X${VERSION_PRE_NUM}"
      !if "${VERSION_PRE_NUM}" != "0"
        !error "VERSION prerelease number has leading zero: ${VERSION}"
      !endif
    !endif
    !searchreplace VERSION_PRE_S0 "${VERSION_PRE_NUM}" "0" ""
    !searchreplace VERSION_PRE_S1 "${VERSION_PRE_S0}" "1" ""
    !searchreplace VERSION_PRE_S2 "${VERSION_PRE_S1}" "2" ""
    !searchreplace VERSION_PRE_S3 "${VERSION_PRE_S2}" "3" ""
    !searchreplace VERSION_PRE_S4 "${VERSION_PRE_S3}" "4" ""
    !searchreplace VERSION_PRE_S5 "${VERSION_PRE_S4}" "5" ""
    !searchreplace VERSION_PRE_S6 "${VERSION_PRE_S5}" "6" ""
    !searchreplace VERSION_PRE_S7 "${VERSION_PRE_S6}" "7" ""
    !searchreplace VERSION_PRE_S8 "${VERSION_PRE_S7}" "8" ""
    !searchreplace VERSION_PRE_S9 "${VERSION_PRE_S8}" "9" ""
    !if "${VERSION_PRE_S9}" != ""
      !error "VERSION prerelease number must be digits: ${VERSION}"
    !endif
    !if ${VERSION_PRE_NUM} > 65535
      !error "VERSION prerelease number >65535: ${VERSION}"
    !endif
  !endif
  !define /redef VERSION_NUMERIC "${VERSION_MAJOR}.${VERSION_MINOR}.${VERSION_PATCH}"
!endif
BrandingText "Blitz Stats ${VERSION}"
; ПБК5-230: VersionInfo установщика (AV/SmartScreen смотрят метаданные;
; пустой VersionInfo у Setup.exe — лишний повод для эвристики).
!if "${VERSION}" != "0.0.0-dev"
  VIProductVersion "${VERSION_NUMERIC}.0"
  VIAddVersionKey /LANG=1049 "ProductName" "${APPNAME}"
  VIAddVersionKey /LANG=1049 "CompanyName" "${COMPANY}"
  VIAddVersionKey /LANG=1049 "FileDescription" "${APPNAME} Setup"
  VIAddVersionKey /LANG=1049 "FileVersion" "${VERSION_NUMERIC}.0"
  VIAddVersionKey /LANG=1049 "ProductVersion" "${VERSION}"
  VIAddVersionKey /LANG=1049 "OriginalFilename" "BlitzStats-Setup-${VERSION}.exe"
  VIAddVersionKey /LANG=1049 "LegalCopyright" "${COMPANY}"
  VIAddVersionKey /LANG=1049 "InternalName" "BlitzStats-Setup"
  VIAddVersionKey /LANG=1049 "Comments" "Blitz Stats installer"
  ; П24BJ-NE04: VersionInfo и для английской локали, как в portable.
  VIAddVersionKey /LANG=1033 "ProductName" "${APPNAME}"
  VIAddVersionKey /LANG=1033 "CompanyName" "${COMPANY}"
  VIAddVersionKey /LANG=1033 "FileDescription" "${APPNAME} Setup"
  VIAddVersionKey /LANG=1033 "FileVersion" "${VERSION_NUMERIC}.0"
  VIAddVersionKey /LANG=1033 "ProductVersion" "${VERSION}"
  VIAddVersionKey /LANG=1033 "OriginalFilename" "BlitzStats-Setup-${VERSION}.exe"
  VIAddVersionKey /LANG=1033 "LegalCopyright" "${COMPANY}"
  VIAddVersionKey /LANG=1033 "InternalName" "BlitzStats-Setup"
  VIAddVersionKey /LANG=1033 "Comments" "Blitz Stats installer"
  ; П29RX29-RX02: VersionInfo и для украинской локали (1058), как portable.
  VIAddVersionKey /LANG=1058 "ProductName" "${APPNAME}"
  VIAddVersionKey /LANG=1058 "CompanyName" "${COMPANY}"
  VIAddVersionKey /LANG=1058 "FileDescription" "${APPNAME} Setup"
  VIAddVersionKey /LANG=1058 "FileVersion" "${VERSION_NUMERIC}.0"
  VIAddVersionKey /LANG=1058 "ProductVersion" "${VERSION}"
  VIAddVersionKey /LANG=1058 "OriginalFilename" "BlitzStats-Setup-${VERSION}.exe"
  VIAddVersionKey /LANG=1058 "LegalCopyright" "${COMPANY}"
  VIAddVersionKey /LANG=1058 "InternalName" "BlitzStats-Setup"
  VIAddVersionKey /LANG=1058 "Comments" "Blitz Stats installer"
!endif
; 2.1.11: non-solid LZMA — the /SOLID stream crashes makensis (SIGBUS/SIGSEGV)
; on this low-memory Linux VM when it buffers the 201 MB app exe
; (solid works up to ~100 MB, fails at 201 MB). Same LZMA algorithm,
; per-file streams instead of one solid stream; installed app identical.
SetCompressor lzma

!include "MUI2.nsh"
!include "LogicLib.nsh"
!include "FileFunc.nsh"
!insertmacro DriveSpace ; П23FS234 проверка места до копирования
!include "x64.nsh"
!include "WordFunc.nsh"
!insertmacro VersionCompare
!insertmacro GetFileVersion
!insertmacro GetSize
!insertmacro GetTime
!insertmacro GetParameters
!insertmacro GetOptions
!insertmacro GetParent
!include "nsDialogs.nsh" ; DH1629-KM12 страница выбора ярлыка

; 2.1.9 FIX — the branded icon: a plain `Icon` directive above is NOT
; enough. MUI2 defines its own default MUI_ICON (the stock NSIS
; modern-install.ico) and applies it AFTER the `Icon` line, so the finished
; Setup used to carry the generic NSIS icon — which is exactly why 2.1.8
; "fixed" it with fix-icon.js on the finished .exe and broke the NSIS
; integrity check. Defining MUI_ICON / MUI_UNINSTALLICON here (before the
; first MUI page macro) makes makensis embed the branded icon at compile
; time — no post-processing of the finished installer, ever.
!define MUI_ABORTWARNING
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
; относительно чего makensis резолвит пути. Проверено на Linux makensis 3.11.
!define MUI_WELCOMEFINISHPAGE_BITMAP "${__FILEDIR__}\src\assets\install-welcome.bmp"
!define MUI_HEADERIMAGE
!define MUI_HEADERIMAGE_BITMAP "${__FILEDIR__}\src\assets\install-header.bmp"
; ПИ 2.2.8: NOSTRETCH у header-битмапа убран — дока MUI прямо
; запрещает его для битмапа точного размера: при кастомном DPI поле
; заголовка другого размера и картинка не встанет по полю.
!define MUI_UNWELCOMEFINISHPAGE_BITMAP "${__FILEDIR__}\src\assets\install-welcome.bmp"
!define MUI_HEADERIMAGE_UNBITMAP "${__FILEDIR__}\src\assets\install-header.bmp"


Var SafeDir
Var SafeDirReason ; Ф56X: поименная причина отказа IsSafeInstDir/un.IsSafeInstDir в логе
; 2.3.1 owner escape 20 Dec 2026: установка на несистемном диске
; (E:\Program Files\Blitz Stats владельца, новая E:\Blitz-Stats)
; отклонялась ACL-стражем целиком: страница папки при обновлении,
; серая OK в обзоре, серая «Далее» при ручном пути. Доверие теперь
; ярусами, ACL-страж не снесён: (а) системный Program Files — как
; раньше; (б) прежняя папка из HKLM (записана elevated-установщиком)
; + структурные проверки + маркер/exe — принимается, папка при
; установке приводится к доверенному ACL (HardenDirAcl, проверка
; после ужесточения); (в) ручная папка вне системного Program Files
; — структурные проверки + пустая/наша + то же ужесточение ACL
; staging до копирования файлов, отказ ужесточения = Abort до swap.
; HKCU-прежняя папка вне доверенного ACL по-прежнему не принимается:
; HKCU пишет обычный пользователь, доверять ей нельзя.
Var SafeDirAclMode ; 0 = строгий ACL, 1 = только структура (ACL — ужесточением)
Var PrevDirSource ; HKLM/HKCU: куст, откуда TryPrevDir получил кандидата
Var TrustedPrevSource ; HKLM/HKCU: куст кандидата IsTrustedPrevDir
Var InstDirNeedsHarden ; 1 = INSTDIR вне системного Program Files, нужен HardenDirAcl
Var InSystemPF ; результат CheckSystemPF для $0
Var InstDirNameOk ; результат ValidateInstDirName (правила имён Windows)
Var HardenOk ; результат HardenDirAcl
Var GhostAlive234 ; П23GH234 живая папка ключа ARP по InstallLocation или UninstallString
Var PsProbeHandle ; дескриптор .ps1 длинных PowerShell-проб в $PLUGINSDIR (см. AclCheckDir)

; Ф56V (release-build #14): тихая установка на чистом раннере дала
; installer exit=2 за ~1 с без поименной причины. Диагноз обязан быть
; в логе установщика: DetailPrint (журнал страницы установки) плюс
; файл $TEMP\BlitzStats-Setup-<версия>-<pid>-<tick>.log (имя
; непредсказуемо, reparse по этому пути не пишем). Каждая ветка
; отказа перед Abort называет себя поименно через InstallerLogLine;
; Abort пропуска страницы (SkipDirPage/DesktopShortcutPageCreate) и
; валидации папки (.onVerifyInstDir, там DetailPrint) отказом не
; являются и в файл не пишутся.
Var InstallerLogPath
Var InstallerLogMsg
Var InstallerAdmin ; Ф56W: IsUserAnAdmin в стартовой строке лога
Var StagingPhase ; Ф56W: поименная фаза staging для fv_copy_failed
Var SwapPhase ; Ф56Z: поименная фаза swap для fv_swap_failed/fv_swap_rollback
Var RollbackOutcome ; поименный итог RollbackSwap: backup-restored/backup-kept/no-backup-removed/failed-*
!macro InstallerLogLine LABEL TEXT
  StrCpy $InstallerLogMsg "${TEXT}"
  DetailPrint "$InstallerLogMsg"
  Push $0
  Push $1
  ${If} $InstallerLogPath == ""
    Goto ${LABEL}_log_done
  ${EndIf}
  System::Call 'kernel32::GetFileAttributesW(w "$InstallerLogPath") i.r1'
  ${If} $1 == -1
    StrCpy $1 0
  ${Else}
    IntOp $1 $1 & 1024
  ${EndIf}
  ${If} $1 != 0
    Goto ${LABEL}_log_done
  ${EndIf}
  ClearErrors
  FileOpen $0 "$InstallerLogPath" a
  IfErrors ${LABEL}_log_done
  ; Ф56X (release-build #16, exit=2): FileOpen "a" в NSIS — НЕ
  ; append в конец: содержимое сохраняется, но указатель ставится
  ; в начало файла, поэтому каждая строка лога затирала предыдущие
  ; с нулевого смещения (fv_failed из .onInstFailed затёр поименную
  ; причину отказа, от стартовой строки остался хвост с байта 103,
  ; файл — 258 байт). FileSeek в конец обязателен перед записью.
  ; FileWrite пишет ANSI через системную ACP: кириллица на en-US
  ; раннере превращалась в "?". Лог — UTF-16LE с BOM (BOM только в
  ; пустой файл, позиция после FileSeek в $1): Get-Content в CI и
  ; блокнот покупателя читают его без указания кодировки.
  FileSeek $0 0 END $1
  ${If} $1 == 0
    FileWriteByte $0 255
    FileWriteByte $0 254
  ${EndIf}
  FileWriteUTF16LE $0 "$InstallerLogMsg$\r$\n"
  FileClose $0
  ${LABEL}_log_done:
  ClearErrors
  Pop $1
  Pop $0
!macroend
; Ф56V: корень exit=2. Установщик запускается промежуточным
; процессом из PowerShell 7 (шаг CI под pwsh, покупатель из терминала
; pwsh): дочерний Windows PowerShell 5.1 наследует PSModulePath
; PowerShell 7, автозагрузка встроенных модулей 5.1 ломается
; (CommandNotFound), проверка запущенного приложения падала с
; общим кодом PowerShell 1, а протокол проверки читал 1 как
; «приложение запущено» — тихий Abort. Проверки установщика
; используют только встроенные командлеты 5.1, поэтому
; PSModulePath закрепляется только на системных модулях 5.1, а
; WinPSModulePath (модификация pwsh) убирается. Проверка для
; покупателя не ослаблена: тот же Get-Process/tasklist/ACL, без
; пользовательских модулей в elevated процессе.
!macro InitInstallerDiagnostics
  System::Call 'kernel32::SetEnvironmentVariableW(w "PSModulePath", w "$WINDIR\System32\WindowsPowerShell\v1.0\Modules")'
  System::Call 'kernel32::SetEnvironmentVariableW(w "WinPSModulePath", p 0)'
  System::Call "kernel32::GetCurrentProcessId()i.r0"
  System::Call "kernel32::GetTickCount()i.r1"
  StrCpy $InstallerLogPath "$TEMP\BlitzStats-Setup-${VERSION}-$0-$1.log"
  ; Ф56W (release-build #15, exit=2 повторно): стартовая строка лога
  ; обязана различать «процесс не elevated» (первая запись в Program
  ; Files — CreateDirectory staging) от отказа mutex/проверок: admin
  ; по IsUserAnAdmin (1 = elevated-токен администратора, 0 = нет),
  ; TEMP и PROGRAMFILES64 поименно в fv_start_* ниже.
  System::Call 'shell32::IsUserAnAdmin() i.r2'
  StrCpy $InstallerAdmin $2
!macroend
; QC 22 Dec 2026 20:39 CET (P3): маска обеих проверок ACL включает
; 64 DeleteSubdirectoriesAndFiles; записи InheritOnly не пропускаются
; (права получат файлы внутри), исключение поименно только
; CREATOR OWNER S-1-3-0 InheritOnly — стандартный плейсхолдер
; Windows, а не названный пользователь; скрипт проверки после
; ужесточения — в $PLUGINSDIR, как строгая проверка, не в папку,
; права которой ещё не доказаны.
; ПDH0529D16-VV03: кэша ACL нет — каждая проверка (включая секцию
; Install после страницы каталога) смотрит ACL заново, TOCTOU закрыт.
; ПDH0529D16-VV02: ACL проверяется у ближайшего существующего предка
; и у parent существующего INSTDIR (запись в parent позволяет
; переименовать папку целиком). $3 = папка, отказ = Return.
!macro AclCheckDir LABEL
  System::Call 'kernel32::SetEnvironmentVariableW(w "BLITZ_ACL_DIR", w "$3")'
  ClearErrors
  ; Побег 2.3.3 (22 Dec 2026, diag 51136290385): команда -Command
  ; длиннее NSIS_MAX_STRLEN=1024 обрезается стеком плагина до
  ; PowerShell (здесь было ~1119 декодированных символов) —
  ; синтаксическая ошибка и общий код 1 вместо 0/10/20. Тот же
  ; класс: PendingDeleteProbe (~2165, fail-closed, уронил тихую
  ; установку 2.3.3 exit=2), ReadShortcutArgs (~1218, fail-open:
  ; аргументы ярлыка молча терялись), known-folders деинсталлятора
  ; (~2406, fail-open: per-profile ярлыки/taskbar не чистились).
  ; Корень — скрипт файлом .ps1 в $PLUGINSDIR (как проверка
  ; HardenDirAcl), короткая команда -File, таймаут nsExec
  ; /TIMEOUT вместо Start-Job: код процесса и есть протокол,
  ; вывод Receive-Job результат не загрязняет. Скрипты только
  ; ASCII: FileWrite пишет ANSI-кодовую страницу.
  StrCpy $6 20
  InitPluginsDir
  ClearErrors
  FileOpen $PsProbeHandle "$PLUGINSDIR\blitz-acl-probe.ps1" w
  IfErrors ${LABEL}_acl_done
  FileWrite $PsProbeHandle "$$ErrorActionPreference='Stop'$\r$\n"
  FileWrite $PsProbeHandle "try {$\r$\n"
  FileWrite $PsProbeHandle "  $$mask=278 -bor 64 -bor 65536 -bor 262144 -bor 524288$\r$\n"
  FileWrite $PsProbeHandle "  $$ok=@('S-1-5-18','S-1-5-32-544')$\r$\n"
  FileWrite $PsProbeHandle "  $$isOk={ param($$x) ($$ok -contains $$x) -or ($$x -like 'S-1-5-80-*') -or ($$x -match '-(512|519)$$') }$\r$\n"
  FileWrite $PsProbeHandle "  $$acl=Get-Acl -LiteralPath $$env:BLITZ_ACL_DIR$\r$\n"
  FileWrite $PsProbeHandle "  try { $$owner=([System.Security.Principal.NTAccount]$$acl.Owner).Translate([System.Security.Principal.SecurityIdentifier]).Value } catch { exit 20 }$\r$\n"
  FileWrite $PsProbeHandle "  if (-not (& $$isOk $$owner)) { exit 10 }$\r$\n"
  FileWrite $PsProbeHandle "  foreach ($$r in $$acl.Access) {$\r$\n"
  FileWrite $PsProbeHandle "    if ($$r.AccessControlType -ne 'Allow') { continue }$\r$\n"
  FileWrite $PsProbeHandle "    if (([int]$$r.FileSystemRights -band $$mask) -eq 0) { continue }$\r$\n"
  FileWrite $PsProbeHandle "    try { $$sid=([System.Security.Principal.NTAccount]$$r.IdentityReference.Value).Translate([System.Security.Principal.SecurityIdentifier]).Value } catch { exit 20 }$\r$\n"
  FileWrite $PsProbeHandle "    if (($$sid -eq 'S-1-3-0') -and (([int]$$r.PropagationFlags -band 2) -ne 0)) { continue }$\r$\n"
  FileWrite $PsProbeHandle "    if (-not (& $$isOk $$sid)) { exit 10 }$\r$\n"
  FileWrite $PsProbeHandle "  }$\r$\n"
  FileWrite $PsProbeHandle "  exit 0$\r$\n"
  FileWrite $PsProbeHandle "} catch { exit 20 }$\r$\n"
  FileClose $PsProbeHandle
  IfErrors ${LABEL}_acl_done
  ClearErrors
  nsExec::ExecToStack /TIMEOUT=10000 '"$WINDIR\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\blitz-acl-probe.ps1"'
  Pop $6
  Pop $7
  ${LABEL}_acl_done:
  Delete "$PLUGINSDIR\blitz-acl-probe.ps1"
  ; Ф56V: 0 = ACL доверен, 10 = владелец/доступ не доверен,
  ; 20 и любой прочий код (общий 1 PowerShell включительно) =
  ; проверка недоступна; оба отказа fail-closed, причина в логе.
  ; exit внутри job раньше не возвращался Receive-Job (null),
  ; внешний exit получал 0 — ACL фактически пропускался.
  ${If} $6 != 0
    !insertmacro InstallerLogLine ${LABEL}_acl_deny "ACL папки $3 не доверен или проверка недоступна: PowerShell код $6 (10=не доверен, 20=ошибка проверки, прочее=ошибка PowerShell)"
    Return
  ${EndIf}
!macroend

; 2.3.1: ужесточение ACL папки установки вне системного Program
; Files. Elevated-установщик ставит владельца Administrators,
; защищённый DACL без наследования: SYSTEM и Administrators — полный
; доступ, Users — чтение/исполнение. Обычный пользователь после этого
; не может подменить Uninstall.exe/refresh-taskbar-icon.ps1/exe, ради
; чего ACL-страж и существовал. Применяется к staging ДО копирования
; файлов (дети наследуют правила), после swap та же папка становится
; INSTDIR. Проверка — тем же правилом, что AclCheckDir (владелец и
; Allow Write/Modify/WRITE_DAC/TakeOwnership только доверенные SID),
; но только сама папка: родитель на несистемном диске доверенным по
; построению быть не может, остаточный риск переименования папки
; через записываемого родителя назван в журнале 2.3.1 поименно.
; Путь — только через окружение, не интерполяцией в -Command.
; $3 = папка, результат $HardenOk (1/0), отказ fail-closed.
!macro HardenDirAcl LABEL
  ; 2.3.2 owner escape 21 Dec 2026: прежний PowerShell Set-Acl/SetOwner
  ; на реальном E:\Program Files владельца упал (код в лог не попадал
  ; поименно по этапам), а CI его никогда не исполнял: тихая установка
  ; шла в системный Program Files, где InstDirNeedsHarden=0. Теперь
  ; ужесточение делает системный icacls.exe (он сам включает привилегии
  ; владельца/восстановления в elevated-токене): наследование снято,
  ; широкие группы записи убраны, SYSTEM/Administrators Full, Users RX,
  ; владелец Administrators. Проверка после — тем же правилом SID/маски
  ; чтением ACL (Get-Acl), каждый этап поименно в лог установщика.
  StrCpy $HardenOk 0
  InitPluginsDir
  ; ПAE234 (QC 07:14): каждый icacls ограничен /TIMEOUT — зависший
  ; на сетевом диске или битых правах не вешает установку без срока;
  ; таймаут даёт код != 0 и существующий fail-closed отказ поименно.
  ClearErrors
  nsExec::ExecToStack /TIMEOUT=30000 '"$WINDIR\System32\icacls.exe" "$3" /inheritance:r /remove:g *S-1-5-11 /remove:g *S-1-1-0 /Q'
  Pop $6
  Pop $7
  ${If} $6 != 0
    !insertmacro InstallerLogLine ${LABEL}_harden_icacls_inherit "Ужесточение ACL папки $3: icacls inheritance/remove код $6, вывод: $7"
    Goto ${LABEL}_harden_done
  ${EndIf}
  ClearErrors
  nsExec::ExecToStack /TIMEOUT=30000 '"$WINDIR\System32\icacls.exe" "$3" /grant:r *S-1-5-18:(OI)(CI)F *S-1-5-32-544:(OI)(CI)F *S-1-5-32-545:(OI)(CI)RX /Q'
  Pop $6
  Pop $7
  ${If} $6 != 0
    !insertmacro InstallerLogLine ${LABEL}_harden_icacls_grant "Ужесточение ACL папки $3: icacls grant код $6, вывод: $7"
    Goto ${LABEL}_harden_done
  ${EndIf}
  ClearErrors
  nsExec::ExecToStack /TIMEOUT=30000 '"$WINDIR\System32\icacls.exe" "$3" /setowner *S-1-5-32-544 /Q'
  Pop $6
  Pop $7
  ${If} $6 != 0
    !insertmacro InstallerLogLine ${LABEL}_harden_icacls_owner "Ужесточение ACL папки $3: icacls setowner код $6, вывод: $7"
    Goto ${LABEL}_harden_done
  ${EndIf}
  System::Call 'kernel32::SetEnvironmentVariableW(w "BLITZ_HARDEN_DIR", w "$3")'
  ClearErrors
  FileOpen $8 "$PLUGINSDIR\blitz-harden-verify.ps1" w
  IfErrors ${LABEL}_harden_verify_unavailable
  FileWrite $8 "$$ErrorActionPreference='Stop'$\r$\n"
  FileWrite $8 "try {$\r$\n"
  FileWrite $8 "  $$p=$$env:BLITZ_HARDEN_DIR$\r$\n"
  FileWrite $8 "  $$acl=Get-Acl -LiteralPath $$p$\r$\n"
  FileWrite $8 "  Write-Output $$acl.Owner$\r$\n"
  FileWrite $8 "  $$mask=278 -bor 64 -bor 65536 -bor 262144 -bor 524288$\r$\n"
  FileWrite $8 "  $$ok=@('S-1-5-18','S-1-5-32-544')$\r$\n"
  FileWrite $8 "  $$owner=([System.Security.Principal.NTAccount]$$acl.Owner).Translate([System.Security.Principal.SecurityIdentifier]).Value$\r$\n"
  FileWrite $8 "  if ($$ok -notcontains $$owner) { exit 10 }$\r$\n"
  FileWrite $8 "  foreach ($$r in $$acl.Access) {$\r$\n"
  FileWrite $8 "    if ($$r.AccessControlType -ne 'Allow') { continue }$\r$\n"
  FileWrite $8 "    if (([int]$$r.FileSystemRights -band $$mask) -eq 0) { continue }$\r$\n"
  FileWrite $8 "    $$sid=([System.Security.Principal.NTAccount]$$r.IdentityReference.Value).Translate([System.Security.Principal.SecurityIdentifier]).Value$\r$\n"
  FileWrite $8 "    if (($$sid -eq 'S-1-3-0') -and (([int]$$r.PropagationFlags -band 2) -ne 0)) { continue }$\r$\n"
  FileWrite $8 "    if (($$ok -contains $$sid) -or ($$sid -like 'S-1-5-80-*') -or ($$sid -match '-(512|519)$$')) { continue }$\r$\n"
  FileWrite $8 "    Write-Output $$sid$\r$\n"
  FileWrite $8 "    exit 10$\r$\n"
  FileWrite $8 "  }$\r$\n"
  FileWrite $8 "  exit 0$\r$\n"
  FileWrite $8 "} catch { Write-Output $$PSItem.Exception.Message; exit 20 }$\r$\n"
  FileClose $8
  IfErrors ${LABEL}_harden_verify_unavailable
  ClearErrors
  nsExec::ExecToStack /TIMEOUT=10000 '"$WINDIR\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\blitz-harden-verify.ps1"'
  Pop $6
  Pop $7
  ${If} $6 == 0
    StrCpy $HardenOk 1
  ${Else}
    !insertmacro InstallerLogLine ${LABEL}_harden_deny "Проверка ACL папки $3 после icacls не пройдена: PowerShell код $6 (10=ACL не доверен, 20=ошибка проверки), установка в эту папку запрещена, вывод: $7"
  ${EndIf}
  Goto ${LABEL}_harden_done
  ${LABEL}_harden_verify_unavailable:
  !insertmacro InstallerLogLine ${LABEL}_harden_verify_unavailable_log "Проверка ACL папки $3 после icacls недоступна: скрипт проверки в папке плагинов не записан, установка в эту папку запрещена"
  ${LABEL}_harden_done:
  Delete "$PLUGINSDIR\blitz-harden-verify.ps1"
!macroend

; $0 = кандидат, $InSystemPF=1 только внутри системного Program
; Files/Program Files (x86) — доверенных корней Windows.
Function CheckSystemPF
  Push $1
  Push $3
  Push $4
  StrCpy $InSystemPF 0
  StrLen $3 $PROGRAMFILES64
  IntOp $3 $3 + 1
  StrCpy $1 $0 $3
  ${If} $1 == "$PROGRAMFILES64\"
    StrCpy $InSystemPF 1
  ${EndIf}
  StrLen $4 $PROGRAMFILES
  IntOp $4 $4 + 1
  StrCpy $1 $0 $4
  ${If} $1 == "$PROGRAMFILES\"
    StrCpy $InSystemPF 1
  ${EndIf}
  Pop $4
  Pop $3
  Pop $1
FunctionEnd

; HY03 + Ф56Y (release-build #17, exit=2, причина=expand-long-path на
; C:\Program Files\Blitz Stats при PrevFound=0): канонизация и
; разворачивание 8.3 fail-closed. Корень отказа свежей установки:
; NSIS GetFullPathName требует существования указанного пути (нет
; path portion — результат пустой и error flag), а GetLongPathNameW
; по документации Microsoft возвращает 0 для несуществующего пути.
; Лист свежей установки ещё не существует, поэтому прежняя пара
; GetFullPathName + ExpandLongPath получала пустой/несуществующий
; путь и отказывала до проверок папки. Ремонт классом, защита не
; ослаблена: (1) канонизация "."/".."/двойных слешей — Win32
; GetFullPathNameW, он существования не требует и 8.3 не трогает;
; (2) 8.3 разворачивается по ближайшему существующему предку +
; буквальный суффикс несуществующих компонентов (существовать они
; не могут, алиасом существующего быть не могут); (3) корень диска
; X:\ и X: (GetParent даёт X:) — длинная форма сам корень, вызов
; GetLongPathNameW("X:") запрещён: это drive-relative текущий
; каталог диска, а не корень; (4) возврат >= NSIS_MAX_STRLEN
; (буфер мал) и пустой результат — не успех, а отказ/подъём к
; предку; (5) вход System::Call — регистр r0, как в официальном
; примере NSIS, а не кавычечная строка с пробелами пути.
; Невозможность развернуть даже корень = Return из вызывающей
; функции (SafeDir=0), не fail-open с коротким путём мимо запретов
; профиля; junction/reparse по-прежнему ловит цикл предков ниже.
!macro ExpandLongPath LABEL
  System::Call 'kernel32::GetFullPathNameW(w r0, i ${NSIS_MAX_STRLEN}, w .r1, p 0) i .r2'
  ${If} $2 == 0
  ${OrIf} $2 >= ${NSIS_MAX_STRLEN}
  ${OrIf} $1 == ""
    Return
  ${EndIf}
  StrCpy $0 $1
  StrCpy $7 ""
  ${LABEL}_long_loop:
  StrLen $5 $0
  ${If} $5 <= 3
    StrCpy $1 $0 1 1
    ${If} $1 == ":"
      ${If} $7 == ""
        ${If} $5 == 2
          StrCpy $0 "$0\"
        ${EndIf}
      ${Else}
        StrCpy $1 $0 2
        StrCpy $0 "$1$7"
      ${EndIf}
      Goto ${LABEL}_long_done
    ${EndIf}
  ${EndIf}
  System::Call 'kernel32::GetLongPathNameW(w r0, w .r1, i ${NSIS_MAX_STRLEN}) i .r2'
  ${If} $2 != 0
  ${AndIf} $2 < ${NSIS_MAX_STRLEN}
  ${AndIf} $1 != ""
    StrCpy $0 "$1$7"
    Goto ${LABEL}_long_done
  ${EndIf}
  ${GetParent} "$0" $6
  ${If} $6 == ""
  ${OrIf} $6 == $0
    Return
  ${EndIf}
  StrLen $5 $6
  StrCpy $5 $0 "" $5
  StrCpy $7 "$5$7"
  StrCpy $0 $6
  Goto ${LABEL}_long_loop
  ${LABEL}_long_done:
!macroend

; QC 21 Dec 2026 22:03 CET: проверка папки не знала правил имён
; Windows — папка с запрещёнными символами (< > : " | ? * и
; управляющими с кодами 0-31, QC 22 Dec 2026 14:30 CET), вторым
; двоеточием альтернативного потока данных, зарезервированным именем
; устройства (CON/PRN/AUX/NUL/COM0-COM9/LPT0-LPT9/CONIN$/CONOUT$/
; CLOCK$ и надстрочные COM¹-COM³/LPT¹-LPT³, QC 22 Dec 2026 16:29 CET:
; Windows читает надстрочные цифры как цифры имени устройства) или
; точкой/пробелом в конце компонента проходила страницу с активной
; «Далее», установка падала при создании staging и покупатель
; получал ложное «Копирование файлов не удалось». Валидация имени —
; до канонизации GetFullPathNameW (она молча срезает точку/пробел в
; конце и меняет смысл пути), в обоих стражах (установщик и
; деинсталлятор), значит и на странице папки, и в тихом режиме
; секции Install, и для прежней папки. Прямые косые черты
; канонизируются в обратные: E:/Blitz-Stats — тот же абсолютный
; путь, а не «не абсолютный или сетевой». $0 = кандидат, на выходе
; $0 с обратными чертами, $InstDirNameOk 1/0, причина поименна.
!macro ValidateInstDirNameFn NAME
Function ${NAME}
  Push $1
  Push $2
  Push $3
  Push $4
  Push $5
  Push $6
  Push $7
  Push $8
  Push $9
  StrCpy $InstDirNameOk 0
  StrCpy $1 ""
  StrCpy $2 0
  name_norm_loop:
    StrCpy $3 $0 1 $2
    StrCmp $3 "" name_norm_done
    ${If} $3 == "/"
      StrCpy $3 "\"
    ${EndIf}
    StrCpy $1 "$1$3"
    IntOp $2 $2 + 1
    Goto name_norm_loop
  name_norm_done:
  StrCpy $0 $1
  StrLen $2 $0
  ${If} $2 < 3
    StrCpy $SafeDirReason "not-absolute-or-unc"
    Goto name_done
  ${EndIf}
  StrCpy $3 $0 1 1
  StrCpy $4 $0 1 2
  ${If} $3 != ":"
  ${OrIf} $4 != "\"
    StrCpy $SafeDirReason "not-absolute-or-unc"
    Goto name_done
  ${EndIf}
  StrCpy $3 $0 1
  StrCpy $5 "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"
  StrCpy $6 0
  StrCpy $7 0
  name_drive_loop:
    StrCpy $8 $5 1 $6
    StrCmp $8 "" name_drive_done
    ${If} $8 == $3
      StrCpy $7 1
      Goto name_drive_done
    ${EndIf}
    IntOp $6 $6 + 1
    Goto name_drive_loop
  name_drive_done:
  ${If} $7 == 0
    StrCpy $SafeDirReason "invalid-name-drive-letter"
    Goto name_done
  ${EndIf}
  StrCpy $2 3
  name_comp_loop:
    StrLen $9 $0
    ${If} $2 >= $9
      Goto name_ok
    ${EndIf}
    StrCpy $3 $2
    name_scan_loop:
      StrCpy $4 $0 1 $2
      StrCmp $4 "" name_scan_done
      ${If} $4 == "\"
        Goto name_scan_done
      ${EndIf}
      IntOp $2 $2 + 1
      Goto name_scan_loop
    name_scan_done:
    IntOp $5 $2 - $3
    ${If} $5 == 0
      IntOp $2 $2 + 1
      Goto name_comp_loop
    ${EndIf}
    StrCpy $6 $0 $5 $3
    ${If} $6 == "."
    ${OrIf} $6 == ".."
      IntOp $2 $2 + 1
      Goto name_comp_loop
    ${EndIf}
    IntOp $7 $2 - 1
    StrCpy $8 $0 1 $7
    ${If} $8 == "."
    ${OrIf} $8 == " "
      StrCpy $SafeDirReason "invalid-name-trailing-dot-or-space"
      Goto name_done
    ${EndIf}
    StrCpy $7 0
    name_char_loop:
      ${If} $7 >= $5
        Goto name_char_done
      ${EndIf}
      StrCpy $8 $6 1 $7
      ; QC 22 Dec 2026 14:30 CET: управляющие символы с кодами 0-31
      ; Windows запрещает в именах так же, как < > : " | ? *, а цикл
      ; их не отклонял: папка из /D= или реестра проходила страж и
      ; падала при создании папок с общей причиной.
      ; Побег 2.3.3 (22 Dec 2026): CompareStringOrdinal с литеральным
      ; пробелом в System::Call отклонял каждый обычный символ —
      ; тихая установка exit=2, папка не создана (smoke красный на
      ; обеих Windows, 2.3.2 exit=0). Механизм заменён корнем, без
      ; литерального пробела и без CompareStringOrdinal:
      ; GetStringTypeW(CT_CTYPE1=1) ставит бит C1_CNTRL (32) ровно
      ; управляющим символам 0-31 (и DEL 127, тоже запрещён в
      ; именах Windows); пробел, ':', '!', буквы бита не имеют и
      ; проходят дальше к своим поименным проверкам ниже. Паттерн
      ; w r8 / *i .r9 / i .r4 — тот же, что уже работает в этом
      ; установщике (GetFullPathNameW, GetVolumeInformationW).
      ; Fail-closed: $4/$9 предустановлены в отказ до вызова, если
      ; вызов не записал результат или API вернул 0 — отказ поименной
      ; причиной до копирования, а не пропуск дальше. $4 и $9 в
      ; цикле символов не живы ($4 перезаписывается циклом сканиро-
      ; вания, $9 — StrLen в начале цикла компонентов и циклом базы
      ; ниже), регистры $0-$3, $5-$8 вызов не трогает.
      StrCpy $4 0
      StrCpy $9 32
      System::Call 'kernel32::GetStringTypeW(i 1, w r8, i 1, *i .r9) i .r4'
      IntOp $9 $9 & 32
      ${If} $4 == 0
      ${OrIf} $9 != 0
        StrCpy $SafeDirReason "invalid-name-control-character"
        Goto name_done
      ${EndIf}
      ${If} $8 == ":"
        StrCpy $SafeDirReason "invalid-name-ads-colon"
        Goto name_done
      ${EndIf}
      ${If} $8 == "<"
      ${OrIf} $8 == ">"
      ${OrIf} $8 == '"'
      ${OrIf} $8 == "|"
      ${OrIf} $8 == "?"
      ${OrIf} $8 == "*"
        StrCpy $SafeDirReason "invalid-name-forbidden-character"
        Goto name_done
      ${EndIf}
      IntOp $7 $7 + 1
      Goto name_char_loop
    name_char_done:
    StrCpy $7 0
    StrCpy $8 $6
    name_base_loop:
      ${If} $7 >= $5
        Goto name_base_done
      ${EndIf}
      StrCpy $9 $6 1 $7
      ${If} $9 == "."
        StrCpy $8 $6 $7
        Goto name_base_done
      ${EndIf}
      IntOp $7 $7 + 1
      Goto name_base_loop
    name_base_done:
    ${If} $8 == "CON"
    ${OrIf} $8 == "PRN"
    ${OrIf} $8 == "AUX"
    ${OrIf} $8 == "NUL"
    ${OrIf} $8 == "CONIN$$"
    ${OrIf} $8 == "CONOUT$$"
    ${OrIf} $8 == "CLOCK$$"
    ${OrIf} $8 == "COM0"
    ${OrIf} $8 == "COM1"
    ${OrIf} $8 == "COM2"
    ${OrIf} $8 == "COM3"
    ${OrIf} $8 == "COM4"
    ${OrIf} $8 == "COM5"
    ${OrIf} $8 == "COM6"
    ${OrIf} $8 == "COM7"
    ${OrIf} $8 == "COM8"
    ${OrIf} $8 == "COM9"
    ${OrIf} $8 == "COM¹"
    ${OrIf} $8 == "COM²"
    ${OrIf} $8 == "COM³"
    ${OrIf} $8 == "LPT0"
    ${OrIf} $8 == "LPT1"
    ${OrIf} $8 == "LPT2"
    ${OrIf} $8 == "LPT3"
    ${OrIf} $8 == "LPT4"
    ${OrIf} $8 == "LPT5"
    ${OrIf} $8 == "LPT6"
    ${OrIf} $8 == "LPT7"
    ${OrIf} $8 == "LPT8"
    ${OrIf} $8 == "LPT9"
    ${OrIf} $8 == "LPT¹"
    ${OrIf} $8 == "LPT²"
    ${OrIf} $8 == "LPT³"
      StrCpy $SafeDirReason "invalid-name-reserved-device"
      Goto name_done
    ${EndIf}
    IntOp $2 $2 + 1
    Goto name_comp_loop
  name_ok:
  StrCpy $InstDirNameOk 1
  name_done:
  Pop $9
  Pop $8
  Pop $7
  Pop $6
  Pop $5
  Pop $4
  Pop $3
  Pop $2
  Pop $1
FunctionEnd
!macroend
!insertmacro ValidateInstDirNameFn ValidateInstDirName
!insertmacro ValidateInstDirNameFn un.ValidateInstDirName

; ПИНСТ230: безопасный INSTDIR — не корень диска, не UNC, не системные/
; пользовательские каталоги сами по себе и не внутри Windows/System32.
; $0 = кандидат, результат $SafeDir (1/0).
Function IsSafeInstDir
  StrCpy $SafeDir 0
  StrCpy $SafeDirReason "not-absolute-or-unc"
  Call ValidateInstDirName ; правила имён Windows до канонизации, причина поименна
  ${If} $InstDirNameOk == 0
    Return
  ${EndIf}
  ; ПBI17-230: канонизация до сравнений — trailing slash, "..",
  ; относительные и drive-relative пути больше не обходят guard.
  ; Абсолютный путь обязан быть вида X:\... (UNC запрещён ниже).
  StrCpy $1 $0 2
  ${If} $1 == "\\"
    Return
  ${EndIf}
  StrCpy $1 $0 1 1
  ${If} $1 != ":"
    Return
  ${EndIf}
  StrCpy $1 $0 1 2
  ${If} $1 != "\"
    Return
  ${EndIf}
  StrCpy $SafeDirReason "expand-long-path"
  ; CW07-230: 8.3 short-name (C:\PROGRA~1) разворачивается в длинный
  ; путь до сравнений; junction/reparse в любом существующем предке
  ; запрещён — иначе junction в профиль обходит запрет поддерева
  ; профиля и elevated Uninstall.exe оказывается в записываемом месте.
  !insertmacro ExpandLongPath isafe
  ; QC 22 Dec 2026: буква диска — не доказательство тома: несуществующий
  ; диск и read-only том проходили страницу папки с активной «Далее» и
  ; падали при копировании с ложной причиной; subst-диск внутрь профиля
  ; обходил запрет поддерева профиля; сетевой диск с буквой проходил тем
  ; же путём. Страж до копирования: тип диска (0/1 нет тома, 4 сеть,
  ; 5 CD-ROM), subst раскрывается QueryDosDevice в реальный путь (цепочка
  ; до 4, UNC — сеть) и все запреты ниже смотрят уже реальный путь,
  ; read-only том — флаг FILE_READ_ONLY_VOLUME GetVolumeInformation.
  ; Обычный локальный диск владельца (E:\Program Files\Blitz Stats)
  ; путь не меняет: QueryDosDevice даёт \Device\HarddiskVolume*.
  StrCpy $SafeDirReason "drive-not-found"
  StrCpy $1 $0 3
  System::Call 'kernel32::GetDriveTypeW(w r1) i .r2'
  ${If} $2 == 0
  ${OrIf} $2 == 1
    Return
  ${EndIf}
  ${If} $2 == 4
    StrCpy $SafeDirReason "network-drive"
    Return
  ${EndIf}
  ${If} $2 == 5
    StrCpy $SafeDirReason "drive-read-only"
    Return
  ${EndIf}
  StrCpy $6 0
  isafe_subst_loop:
  StrCpy $1 $0 2
  System::Call 'kernel32::QueryDosDeviceW(w r1, w .r3, i ${NSIS_MAX_STRLEN}) i .r2'
  ${If} $2 == 0
    StrCpy $SafeDirReason "drive-not-found"
    Return
  ${EndIf}
  StrCpy $4 $3 4
  ${If} $4 == "\??\"
    StrCpy $4 $3 "" 4
    StrCpy $5 $4 4
    ${If} $5 == "UNC\"
      StrCpy $SafeDirReason "network-drive"
      Return
    ${EndIf}
    StrCpy $5 $0 "" 2
    StrCpy $0 "$4$5"
    StrCpy $1 $0 1 1
    ${If} $1 != ":"
      StrCpy $SafeDirReason "subst-unresolved"
      Return
    ${EndIf}
    IntOp $6 $6 + 1
    ${If} $6 > 4
      StrCpy $SafeDirReason "subst-unresolved"
      Return
    ${EndIf}
    Goto isafe_subst_loop
  ${EndIf}
  StrCpy $1 $0 3
  System::Call 'kernel32::GetVolumeInformationW(w r1, p 0, i 0, p 0, p 0, *i .r2, p 0, i 0) i .r3'
  ${If} $3 == 0
    StrCpy $SafeDirReason "drive-not-found"
    Return
  ${EndIf}
  IntOp $4 $2 & 524288
  ${If} $4 != 0
    StrCpy $SafeDirReason "drive-read-only"
    Return
  ${EndIf}
  StrCpy $SafeDirReason "too-short-or-too-long"
  StrLen $1 $0
  ${If} $1 < 4
    Return
  ${EndIf}
  ; CW31-230/П23PB232: бюджет длины INSTDIR честно: самая глубокая
  ; вложенность полезной нагрузки — 100 символов
  ; (resources\app.asar.unpacked\node_modules\tesseract.js\src\
  ; worker-script\utils\arrayBufferToBase64.js), самый длинный
  ; сосед — .blitz-incomplete (17). Классический предел Windows —
  ; 259 символов пути: папка до 141 символа (141+17+1+100=259)
  ; влезает всегда. Папка 142–200 символов принимается только при
  ; включённой политике длинных путей Windows: манифест
  ; установщика сам по себе длинные пути не включает. Предел 200
  ; сохранён, чтобы существующие глубокие установки с включённой
  ; политикой обновлялись как прежде; отказ поименный, до
  ; копирования, а не падение посреди установки.
  ${If} $1 > 200
    Return
  ${EndIf}
  ${If} $1 > 141
    ; HKLM\SYSTEM не перенаправляется WOW64 — чтение одинаково в
    ; обоих видах реестра, SetRegView не нужен и вид вызывающего
    ; не меняется.
    ClearErrors
    ReadRegDWORD $2 HKLM "SYSTEM\CurrentControlSet\Control\FileSystem" "LongPathsEnabled"
    ${If} ${Errors}
    ${OrIf} $2 != 1
      StrCpy $SafeDirReason "long-path-policy-off"
      Return
    ${EndIf}
  ${EndIf}
  StrCpy $SafeDirReason "reparse-ancestor"
  StrCpy $3 $0
  isafe_reparse_loop:
    System::Call 'kernel32::GetFileAttributesW(w "$3") i.r4'
    ${If} $4 != -1
      IntOp $5 $4 & 1024
      ${If} $5 != 0
        Return
      ${EndIf}
    ${EndIf}
    ${GetParent} "$3" $6
    ${If} $6 == ""
    ${OrIf} $6 == $3
      Goto isafe_reparse_done
    ${EndIf}
    StrCpy $3 $6
    Goto isafe_reparse_loop
  isafe_reparse_done:
  StrCpy $SafeDirReason "system-or-user-folder"
  ${If} $0 == $WINDIR
  ${OrIf} $0 == $SYSDIR
  ${OrIf} $0 == $PROGRAMFILES
  ${OrIf} $0 == $PROGRAMFILES64
  ${OrIf} $0 == $PROFILE
  ${OrIf} $0 == $DOCUMENTS
  ${OrIf} $0 == $DESKTOP
  ${OrIf} $0 == $TEMP
  ${OrIf} $0 == $APPDATA
  ${OrIf} $0 == $LOCALAPPDATA
    Return
  ${EndIf}
  ; CW08-230: чувствительные родители сами по себе — не INSTDIR:
  ; C:\Users и чужие профили, ProgramData (PROGRAMDATA), Common Files.
  StrCpy $SafeDirReason "programdata-or-commonfiles-or-users"
  ReadEnvStr $2 ProgramData
  ${If} $2 != ""
    ${If} $0 == $2
      Return
    ${EndIf}
    ; HY11: поддерево ProgramData ("$2\\") запрещено как профиль:
    ; ACL позволяет user'у владеть подпапкой, elevated Uninstall.exe
    ; там подменяется.
    StrLen $3 $2
    IntOp $3 $3 + 1
    StrCpy $1 $0 $3
    ${If} $1 == "$2\"
      Return
    ${EndIf}
  ${EndIf}
  ${If} $0 == $COMMONFILES
    Return
  ${EndIf}
  StrLen $3 $COMMONFILES
  IntOp $3 $3 + 1
  StrCpy $1 $0 $3
  ${If} $1 == "$COMMONFILES\"
    Return
  ${EndIf}
  ReadEnvStr $2 "CommonProgramFiles"
  ${If} $2 != ""
  ${AndIf} $0 == $2
    Return
  ${EndIf}
  ReadEnvStr $2 "CommonProgramFiles(x86)"
  ${If} $2 != ""
  ${AndIf} $0 == $2
    Return
  ${EndIf}
  ReadEnvStr $2 SystemDrive
  ${If} $2 != ""
    ${If} $0 == "$2\Users"
      Return
    ${EndIf}
    StrLen $3 $2
    IntOp $3 $3 + 7
    StrCpy $1 $0 $3
    ${If} $1 == "$2\Users\"
      Return
    ${EndIf}
  ${EndIf}
  ; ПBI17b-230: поддерево профиля запрещено для установки
  ; (префиксы "$PROFILE\\", "$LOCALAPPDATA\\", "$APPDATA\\") — elevated
  ; Uninstall.exe в user-writable папке подменяется user-level малварью
  ; и запускается из ARP с правами админа. (Деинсталлятор ниже мягче:
  ; уже установленное в профиль должно уметь удалиться.)
  StrCpy $SafeDirReason "profile-subtree"
  StrLen $2 $PROFILE
  IntOp $2 $2 + 1
  StrCpy $1 $0 $2
  ${If} $1 == "$PROFILE\"
    Return
  ${EndIf}
  StrLen $2 $LOCALAPPDATA
  IntOp $2 $2 + 1
  StrCpy $1 $0 $2
  ${If} $1 == "$LOCALAPPDATA\"
    Return
  ${EndIf}
  StrLen $2 $APPDATA
  IntOp $2 $2 + 1
  StrCpy $1 $0 $2
  ${If} $1 == "$APPDATA\"
    Return
  ${EndIf}
  StrCpy $SafeDirReason "windows-or-system-subtree"
  StrLen $2 $WINDIR
  IntOp $2 $2 + 1
  StrCpy $1 $0 $2
  ${If} $1 == "$WINDIR\"
    Return
  ${EndIf}
  StrLen $2 $SYSDIR
  IntOp $2 $2 + 1
  StrCpy $1 $0 $2
  ${If} $1 == "$SYSDIR\"
    Return
  ${EndIf}
  ; DH2024-B2 + П28JM-ZW09: ACL ближайшего предка вне Program Files:
  ; владелец и любой Allow Write/Modify/WRITE_DAC/TakeOwnership (не
  ; inherit-only) — только SYSTEM/Administrators/службы/доменные
  ; админы, не конкретный обычный пользователь: elevated Uninstall.exe
  ; и refresh-taskbar-icon.ps1 там подменяются user-level кодом.
  ; Program Files/Program Files (x86) — доверенные корни Windows.
  ; 2.3.1: структурный режим (SafeDirAclMode=1) ACL здесь не решает:
  ; папка вне системного Program Files принимается вызывающим только
  ; по ярусу доверия (HKLM-прежняя/ручная пустая) и только с
  ; ужесточением ACL staging до копирования (HardenDirAcl).
  ${If} $SafeDirAclMode == 1
    Goto isafe_acl_done
  ${EndIf}
  StrCpy $SafeDirReason "acl-untrusted-or-unavailable"
  StrLen $3 $PROGRAMFILES64
  IntOp $3 $3 + 1
  StrCpy $1 $0 $3
  StrLen $4 $PROGRAMFILES
  IntOp $4 $4 + 1
  StrCpy $2 $0 $4
  ${If} $1 != "$PROGRAMFILES64\"
  ${AndIf} $2 != "$PROGRAMFILES\"
    StrCpy $3 $0
    isafe_acl_find:
      IfFileExists "$3\*.*" isafe_acl_found
      ${GetParent} "$3" $6
      ${If} $6 == ""
      ${OrIf} $6 == $3
        Return
      ${EndIf}
      StrCpy $3 $6
      Goto isafe_acl_find
    isafe_acl_found:
    !insertmacro AclCheckDir isafe_acl_self
    ${If} $3 == $0
      ${GetParent} "$3" $6
      ; parent ACL существующего INSTDIR — тем же правилом (VV02)
      ${If} $6 != ""
      ${AndIf} $6 != $3
        StrCpy $3 $6
        !insertmacro AclCheckDir isafe_acl_parent
      ${EndIf}
    ${EndIf}
  ${EndIf}
  isafe_acl_done:
  StrCpy $SafeDirReason ""
  StrCpy $SafeDir 1
FunctionEnd

; 2.3.1: только структурные запреты IsSafeInstDir (абсолютный путь,
; канонизация, длина, reparse в предках, корень/профиль/системные
; папки и поддеревья) без ACL-решения. $0 канонизируется на месте.
Function IsSafeInstDirStructural
  StrCpy $SafeDirAclMode 1
  Call IsSafeInstDir
  StrCpy $SafeDirAclMode 0
FunctionEnd

; Та же проверка для деинсталлятора (un.-функции), но без запрета
; поддерева профиля: установленное туда старыми версиями должно удаляться.
Function un.IsSafeInstDir
  StrCpy $SafeDir 0
  StrCpy $SafeDirReason "not-absolute-or-unc"
  Call un.ValidateInstDirName ; правила имён Windows до канонизации, причина поименна
  ${If} $InstDirNameOk == 0
    Return
  ${EndIf}
  StrCpy $1 $0 2
  ${If} $1 == "\\"
    Return
  ${EndIf}
  StrCpy $1 $0 1 1
  ${If} $1 != ":"
    Return
  ${EndIf}
  StrCpy $1 $0 1 2
  ${If} $1 != "\"
    Return
  ${EndIf}
  StrCpy $SafeDirReason "expand-long-path"
  !insertmacro ExpandLongPath un_isafe
  StrCpy $SafeDirReason "too-short-or-too-long-or-unc"
  StrLen $1 $0
  ${If} $1 < 4
    Return
  ${EndIf}
  ${If} $1 > 200
    Return
  ${EndIf}
  StrCpy $1 $0 2
  ${If} $1 == "\\"
    Return
  ${EndIf}
  ; HY13: паритет с IsSafeInstDir — reparse в предках запрещён и в
  ; деинсталляторе (junction под корнем PF не ведёт RMDir в чужое).
  StrCpy $SafeDirReason "reparse-ancestor"
  StrCpy $3 $0
  un_isafe_reparse_loop:
    System::Call 'kernel32::GetFileAttributesW(w "$3") i.r4'
    ${If} $4 != -1
      IntOp $5 $4 & 1024
      ${If} $5 != 0
        Return
      ${EndIf}
    ${EndIf}
    ${GetParent} "$3" $6
    ${If} $6 == ""
    ${OrIf} $6 == $3
      Goto un_isafe_reparse_done
    ${EndIf}
    StrCpy $3 $6
    Goto un_isafe_reparse_loop
  un_isafe_reparse_done:
  StrCpy $SafeDirReason "system-or-user-folder"
  ${If} $0 == $WINDIR
  ${OrIf} $0 == $SYSDIR
  ${OrIf} $0 == $PROGRAMFILES
  ${OrIf} $0 == $PROGRAMFILES64
  ${OrIf} $0 == $COMMONFILES
  ${OrIf} $0 == $PROFILE
  ${OrIf} $0 == $DOCUMENTS
  ${OrIf} $0 == $DESKTOP
  ${OrIf} $0 == $TEMP
  ${OrIf} $0 == $APPDATA
  ${OrIf} $0 == $LOCALAPPDATA
    Return
  ${EndIf}
  StrCpy $SafeDirReason "programdata-or-users"
  ReadEnvStr $2 ProgramData
  ${If} $2 != ""
  ${AndIf} $0 == $2
    Return
  ${EndIf}
  ReadEnvStr $2 SystemDrive
  ${If} $2 != ""
  ${AndIf} $0 == "$2\Users"
    Return
  ${EndIf}
  StrCpy $SafeDirReason "windows-or-system-subtree"
  StrLen $2 $WINDIR
  IntOp $2 $2 + 1
  StrCpy $1 $0 $2
  ${If} $1 == "$WINDIR\"
    Return
  ${EndIf}
  StrLen $2 $SYSDIR
  IntOp $2 $2 + 1
  StrCpy $1 $0 $2
  ${If} $1 == "$SYSDIR\"
    Return
  ${EndIf}
  StrCpy $SafeDirReason ""
  StrCpy $SafeDir 1
FunctionEnd

; CW09-230: downgrade проверяется по всем кустам/видам реестра, где
; могла зарегистрироваться более новая версия (HKLM/HKCU x 32/64).
; $9 = DisplayVersion кандидата; Abort, если новее установщика.
!macro RankPrerelease NAME OUT
  StrCpy ${OUT} 0
  ${If} ${NAME} == "alpha"
    StrCpy ${OUT} 1
  ${ElseIf} ${NAME} == "beta"
    StrCpy ${OUT} 2
  ${ElseIf} ${NAME} == "rc"
    StrCpy ${OUT} 3
  ${EndIf}
!macroend
; П28LK28-LN01: десятичное число (номер prerelease и, с П24DN234,
; компонент ядра) нормализуется как строка: только цифры, ведущие
; нули срезаны; пустое/нецифровое — порядок не доказан, fail-closed
; на civ_downgrade вызывающей функции.
!macro NormalizePreNum VALUE OUT TAG
  StrCpy ${OUT} ${VALUE}
  StrCpy $0 0
  civ_norm_${TAG}_loop:
    StrCpy $2 ${OUT} 1 $0
    ${If} $2 == ""
      Goto civ_norm_${TAG}_done
    ${EndIf}
    ${If} $2 != "0"
    ${AndIf} $2 != "1"
    ${AndIf} $2 != "2"
    ${AndIf} $2 != "3"
    ${AndIf} $2 != "4"
    ${AndIf} $2 != "5"
    ${AndIf} $2 != "6"
    ${AndIf} $2 != "7"
    ${AndIf} $2 != "8"
    ${AndIf} $2 != "9"
      Goto civ_downgrade
    ${EndIf}
    IntOp $0 $0 + 1
    Goto civ_norm_${TAG}_loop
  civ_norm_${TAG}_done:
  ${If} $0 == 0
    Goto civ_downgrade
  ${EndIf}
  civ_norm_${TAG}_strip:
    StrCpy $2 ${OUT} 1
    StrLen $1 ${OUT}
    ${If} $2 == "0"
    ${AndIf} $1 > 1
      StrCpy ${OUT} ${OUT} "" 1
      Goto civ_norm_${TAG}_strip
    ${EndIf}
!macroend
Var OtaUpdated ; П28LE28-LE01: объявлена до CheckInstalledVersion
Var PrevInstallLocation ; ПDH0529D16-VV01 объявлена до CheckInstalledVersion
Var PrevRelaunchDir ; ПDH0529D16-VV01 объявлена до CheckInstalledVersion
Var PrevRelaunchSource ; HKLM/HKCU: куст PrevRelaunchDir, ярус доверия перезапуска
Var PrevInstallLocationSource ; HKLM/HKCU: куст снимка PrevInstallLocation
Var PrevRelaunchOk ; RelaunchPrevCopy: 1 = доверенная прежняя копия перезапущена
Function CheckInstalledVersion
  ${If} $9 == ""
    Return
  ${EndIf}
  Push $0
  Push $1
  Push $2
  Push $3
  Push $4
  Push $5
  Push $6
  Push $7
  Push $R0
  Push $R1
  Push $R2
  Push $R3
  Push $R4
  Push $R5
  Push $R6
  Push $R7
  Push $R8
  Push $R9
  ; П24DN234: неканоническая форма установленной версии не обходит
  ; запрет понижения. Ведущие пробелы/табы и префикс v срезаются,
  ; как trim + ^v в compareVersions продукта; $9 не трогаем — он в
  ; сообщении и журнале как записан. Мусор ядра ниже закрыт
  ; наглухо, а не запасным VersionCompare: его первый компонент с
  ; буквой/пробелом превращался в единицу, а компонент с ведущими
  ; нулями считался старше того же компонента без нулей.
  StrCpy $R7 $9
  civ_trim_loop:
    StrCpy $2 $R7 1
    ${If} $2 == " "
    ${OrIf} $2 == "$\t"
      StrCpy $R7 $R7 "" 1
      Goto civ_trim_loop
    ${EndIf}
  StrCpy $2 $R7 1
  ${If} $2 == "v"
    StrCpy $R7 $R7 "" 1
  ${EndIf}
  ; П28JM-ZW08: semver целиком — ядро и prerelease alpha/beta/rc.
  ; $R0/$R1 = ядро/prerelease установленной, $R2 = VERSION_PRE установщика.
  StrCpy $R0 ""
  StrCpy $R1 ""
  StrCpy $0 0
  StrCpy $1 0
  civ_parse_loop:
    StrCpy $2 $R7 1 $0
    ${If} $2 == ""
    ${OrIf} $2 == " "
    ${OrIf} $2 == "$\t"
    ${OrIf} $2 == "$\r"
    ${OrIf} $2 == "$\n"
      Goto civ_parse_done
    ${EndIf}
    ${If} $2 == "-"
    ${AndIf} $1 == 0
      StrCpy $1 1
      Goto civ_parse_next
    ${EndIf}
    ${If} $1 == 0
      StrCpy $R0 "$R0$2"
    ${Else}
      StrCpy $R1 "$R1$2"
    ${EndIf}
    civ_parse_next:
    IntOp $0 $0 + 1
    Goto civ_parse_loop
  civ_parse_done:
  ; П24DN234: ядро — компоненты цифр через одну точку. Пустое ядро,
  ; пустой компонент, точка в начале/конце и любой нецифровой
  ; символ — порядок не доказан, fail-closed, как неизвестный
  ; prerelease. $1 = предыдущий символ был точкой или начало.
  StrCpy $0 0
  StrCpy $1 1
  civ_core_loop:
    StrCpy $2 $R0 1 $0
    ${If} $2 == ""
      Goto civ_core_done
    ${EndIf}
    ${If} $2 == "0"
    ${OrIf} $2 == "1"
    ${OrIf} $2 == "2"
    ${OrIf} $2 == "3"
    ${OrIf} $2 == "4"
    ${OrIf} $2 == "5"
    ${OrIf} $2 == "6"
    ${OrIf} $2 == "7"
    ${OrIf} $2 == "8"
    ${OrIf} $2 == "9"
      StrCpy $1 0
    ${ElseIf} $2 == "."
      ${If} $1 == 1
        Goto civ_downgrade
      ${EndIf}
      StrCpy $1 1
    ${Else}
      Goto civ_downgrade
    ${EndIf}
    IntOp $0 $0 + 1
    Goto civ_core_loop
  civ_core_done:
  ${If} $1 == 1
    Goto civ_downgrade
  ${EndIf}
  ; П24DN234: ядро сравнивается по компонентам десятичными
  ; строками — ведущие нули срезаны, затем длина и лексикографически
  ; по цифрам, как номер prerelease. VersionCompare считал 02
  ; старше 2 и переполнял 32-битное сравнение на огромном
  ; компоненте. Отсутствующий компонент — ноль: 2.3 равно 2.3.0,
  ; 2.3.4.0 равно 2.3.4, четвёртый компонент больше нуля новее.
  StrCpy $R7 $R0
  StrCpy $R8 "${VERSION_NUMERIC}"
  civ_core_cmp_loop:
    ${If} $R7 == ""
    ${AndIf} $R8 == ""
      Goto civ_core_equal
    ${EndIf}
    StrCpy $R9 "0"
    ${If} $R7 != ""
      StrCpy $0 0
      civ_core_inst_scan:
        StrCpy $2 $R7 1 $0
        ${If} $2 == ""
        ${OrIf} $2 == "."
          Goto civ_core_inst_done
        ${EndIf}
        IntOp $0 $0 + 1
        Goto civ_core_inst_scan
      civ_core_inst_done:
      StrCpy $R9 $R7 $0
      ${If} $2 == "."
        IntOp $0 $0 + 1
        StrCpy $R7 $R7 "" $0
      ${Else}
        StrCpy $R7 ""
      ${EndIf}
    ${EndIf}
    StrCpy $3 "0"
    ${If} $R8 != ""
      StrCpy $0 0
      civ_core_setup_scan:
        StrCpy $2 $R8 1 $0
        ${If} $2 == ""
        ${OrIf} $2 == "."
          Goto civ_core_setup_done
        ${EndIf}
        IntOp $0 $0 + 1
        Goto civ_core_setup_scan
      civ_core_setup_done:
      StrCpy $3 $R8 $0
      ${If} $2 == "."
        IntOp $0 $0 + 1
        StrCpy $R8 $R8 "" $0
      ${Else}
        StrCpy $R8 ""
      ${EndIf}
    ${EndIf}
    !insertmacro NormalizePreNum $R9 $5 coreinst
    !insertmacro NormalizePreNum $3 $6 coresetup
    StrLen $7 $5
    StrLen $1 $6
    ${If} $7 > $1
      Goto civ_downgrade
    ${EndIf}
    ${If} $7 < $1
      Goto civ_ok
    ${EndIf}
    StrCmp $5 $6 civ_core_cmp_loop
    StrCpy $0 0
    civ_core_digit_loop:
      StrCpy $2 $5 1 $0
      StrCpy $7 $6 1 $0
      ${If} $2 == ""
        Goto civ_core_cmp_loop
      ${EndIf}
      ${If} $2 > $7
        Goto civ_downgrade
      ${EndIf}
      ${If} $2 < $7
        Goto civ_ok
      ${EndIf}
      IntOp $0 $0 + 1
      Goto civ_core_digit_loop
  civ_core_equal:
  StrCpy $R2 "${VERSION_PRE}"
  ; Ядро то же: stable новее любого prerelease, prerelease старше stable.
  ${If} $R1 == ""
  ${AndIf} $R2 != ""
    Goto civ_downgrade
  ${EndIf}
  ${If} $R1 != ""
  ${AndIf} $R2 == ""
    Goto civ_ok
  ${EndIf}
  ${If} $R1 == ""
    Goto civ_ok
  ${EndIf}
  ; Оба prerelease: имя alpha<beta<rc, затем номер; неизвестное имя
  ; при другом имени установщика — fail-closed, порядок не доказан.
  StrCpy $R3 $R1
  StrCpy $R4 "0"
  StrCpy $0 0
  civ_pre1_loop:
    StrCpy $2 $R1 1 $0
    ${If} $2 == ""
      Goto civ_pre1_done
    ${EndIf}
    ${If} $2 == "."
      StrCpy $R3 $R1 $0
      IntOp $0 $0 + 1
      StrCpy $R4 $R1 "" $0
      Goto civ_pre1_done
    ${EndIf}
    IntOp $0 $0 + 1
    Goto civ_pre1_loop
  civ_pre1_done:
  StrCpy $R5 $R2
  StrCpy $R6 "0"
  StrCpy $0 0
  civ_pre2_loop:
    StrCpy $2 $R2 1 $0
    ${If} $2 == ""
      Goto civ_pre2_done
    ${EndIf}
    ${If} $2 == "."
      StrCpy $R5 $R2 $0
      IntOp $0 $0 + 1
      StrCpy $R6 $R2 "" $0
      Goto civ_pre2_done
    ${EndIf}
    IntOp $0 $0 + 1
    Goto civ_pre2_loop
  civ_pre2_done:
  !insertmacro RankPrerelease $R3 $3
  !insertmacro RankPrerelease $R5 $4
  ${If} $3 == 0
  ${AndIf} $R3 != $R5
    Goto civ_downgrade
  ${EndIf}
  ${If} $3 > $4
    Goto civ_downgrade
  ${EndIf}
  ${If} $3 < $4
    Goto civ_ok
  ${EndIf}
  ; П28LK28-LN01: сравнение номеров — десятичными строками (длина без
  ; ведущих нулей, затем лексикографически при равной длине), а не
  ; 32-битным IntOp: beta.4294967297 переполнялась в 1 и downgrade на
  ; beta.2 разрешался поверх более новой beta.
  !insertmacro NormalizePreNum $R4 $5 inst
  !insertmacro NormalizePreNum $R6 $6 setup
  StrLen $7 $5
  StrLen $1 $6
  ${If} $7 > $1
    Goto civ_downgrade
  ${EndIf}
  ${If} $7 < $1
    Goto civ_ok
  ${EndIf}
  ; П28OR28-OR02: равная длина — лексикографически по цифрам
  ; (StrCmp знает только равенство: beta.9 поверх beta.2 не downgrade
  ; в обратную сторону, установленная beta.9 при setup beta.2 — отказ).
  StrCmp $5 $6 civ_ok
  StrCpy $0 0
  civ_prenum_loop:
    StrCpy $2 $5 1 $0
    StrCpy $7 $6 1 $0
    ${If} $2 == ""
      Goto civ_ok
    ${EndIf}
    ${If} $2 > $7
      Goto civ_downgrade
    ${EndIf}
    ${If} $2 < $7
      Goto civ_ok
    ${EndIf}
    IntOp $0 $0 + 1
    Goto civ_prenum_loop
  civ_ok:
  Pop $R9
  Pop $R8
  Pop $R7
  Pop $R6
  Pop $R5
  Pop $R4
  Pop $R3
  Pop $R2
  Pop $R1
  Pop $R0
  Pop $7
  Pop $6
  Pop $5
  Pop $4
  Pop $3
  Pop $2
  Pop $1
  Pop $0
  Return
  civ_downgrade:
  MessageBox MB_OK|MB_ICONSTOP "$(MsgDowngrade)" /SD IDOK
  ; П28LE28-LE01: OTA закрыл приложение ради обновления — при отказе
  ; downgrade прежняя (более новая) версия перезапускается.
  ${If} $OtaUpdated == 1
    ; ПDH0529D16-VV01: перезапуск из зарегистрированной прежней папки
    ; (PrevRelaunchDir/PrevInstallLocation, заполнены в .onInit до
    ; downgrade-проверок и в TryPrevDir по маркеру), а не из $INSTDIR
    ; до TryPrevDir (значение по умолчанию или /D=). $INSTDIR — только
    ; fallback с маркером установки внутри.
    ; Доверие папке перезапуска (QC 21 Dec 2026 14:49 CET): только
    ; RelaunchPrevCopy с повторной проверкой IsTrustedPrevDir по кусту
    ; папки; непринятый кандидат TryPrevDir сюда не попадает.
    ${If} $PrevRelaunchDir == ""
      StrCpy $PrevRelaunchDir $PrevInstallLocation
      StrCpy $PrevRelaunchSource $PrevInstallLocationSource
    ${EndIf}
    Call RelaunchPrevCopy
    ${If} $PrevRelaunchOk == 1
      Goto civ_relaunch_done
    ${EndIf}
    civ_relaunch_fallback:
    IfFileExists "$INSTDIR\.blitz-stats-install" 0 civ_relaunch_done
      IfFileExists "$INSTDIR\${APPNAME}.exe" 0 civ_relaunch_done
        Exec '"$WINDIR\explorer.exe" "$INSTDIR\${APPNAME}.exe"'
    civ_relaunch_done:
  ${EndIf}
  !insertmacro InstallerLogLine fv_downgrade "Отказ установщика: уже установлена более новая версия $9, установщик ${VERSION}, downgrade запрещён, exit 2"
  Abort
FunctionEnd

Var PrevFound
Var PrevRegisteredDir ; живая зарегистрированная прежняя папка (exe на месте), даже если страж её не принял
Var PrevRegisteredSource ; HKLM/HKCU: куст PrevRegisteredDir
Var PrevTrusted ; DH2146D16-ZJF01 результат IsTrustedPrevDir
Var CmdInstDir
Var CmdInstDirExplicit
Var UninstHive
Var UninstHiveIdx

; Try one registry value as a previous install folder. $0 = candidate path.
; Accepts it only if it is non-empty and the folder exists (Blitz Stats.exe
; inside, or at least the folder itself). On success sets $INSTDIR and
; $PrevFound=1. Leaves $PrevFound untouched on failure.
; QC 23 Dec 2026 07:41 CET (P3): кавычки строки удаления режутся по
; закрывающей кавычке, а не срезанием последнего символа строки:
; аргумент-путь после кавычек (legacy/чужая запись) ломал вывод
; прежней папки во всех пяти копиях, страж тихого переезда прежнюю
; копию не видел и тихая установка уходила в папку по умолчанию.
; $0 вход/выход; без кавычек — как есть; незакрытая кавычка — вся
; строка без первой кавычки.
Function UnquoteUninstallString232
  StrCpy $1 $0 1
  ${If} $1 != '"'
    Return
  ${EndIf}
  StrCpy $0 $0 "" 1
  StrLen $1 $0
  StrCpy $2 0
  unquote232_loop:
    ${If} $2 >= $1
      Return
    ${EndIf}
    StrCpy $3 $0 1 $2
    ${If} $3 == '"'
      StrCpy $0 $0 $2
      Return
    ${EndIf}
    IntOp $2 $2 + 1
    Goto unquote232_loop
FunctionEnd

; П23GH234 (QC 00:14): ключ ARP — призрак, только если живой папки
; нет ни по InstallLocation, ни по UninstallString: fallback прежней
; папки выводит её именно из UninstallString, чистка раньше поиска
; не должна убивать регистрацию живой копии на несистемном диске.
!macro GhostAliveCheck234 HIVE
  StrCpy $GhostAlive234 0
  ReadRegStr $6 ${HIVE} "${UNINST_KEY}" "InstallLocation"
  ${If} $6 != ""
  ${AndIf} ${FileExists} "$6\Blitz Stats.exe"
    StrCpy $GhostAlive234 1
  ${EndIf}
  ${If} $GhostAlive234 == 0
    ReadRegStr $6 ${HIVE} "${UNINST_KEY}" "UninstallString"
    ${If} $6 != ""
      Push $0
      StrCpy $0 $6
      Call UnquoteUninstallString232
      ${GetParent} "$0" $7
      Pop $0
      ${If} $7 != ""
      ${AndIf} ${FileExists} "$7\Blitz Stats.exe"
        StrCpy $GhostAlive234 1
      ${EndIf}
    ${EndIf}
  ${EndIf}
!macroend

Function TryPrevDir
  ${If} $0 == ""
    Return
  ${EndIf}
  ${If} $PrevFound == 1
    Return
  ${EndIf}
  ; ПИНСТ230: чужая папка из HKCU не принимается — путь безопасен И
  ; внутри реально наш exe И маркер установки (или Uninstall.exe
  ; старых версий без маркера). Раньше хватало существующей папки.
  ; 2.3.1: сначала структура (корень/профиль/junction/системные
  ; папки запрещены для любого яруса), затем exe+маркер, затем ACL:
  ; строгий ACL — любой куст; ACL не доверен — только HKLM (запись
  ; elevated-установщика) с обязательным ужесточением при установке.
  ; Тихий переезд (QC 21 Dec 2026 14:02 CET): живая зарегистрированная
  ; копия записывается поименно до любого отказа стража, чтобы тихий
  ; OTA//S при непринятой прежней папке не переезжал молча в
  ; C:\Program Files с сиротой на прежнем диске (GuardSilentMove).
  ${If} $PrevRegisteredDir == ""
  ${AndIf} ${FileExists} "$0\Blitz Stats.exe"
    StrCpy $PrevRegisteredDir $0
    StrCpy $PrevRegisteredSource $PrevDirSource
  ${EndIf}
  Call IsSafeInstDirStructural
  ${If} $SafeDir == 0
    Return
  ${EndIf}
  ; QC 22 Dec 2026 17:16 CET (P3): вторая запись — только при пустой
  ; зарегистрированной папке, как первая. Функция вызывается по
  ; очереди для восьми кандидатов разных кустов/видов реестра, и
  ; без условия пустоты второй живой кандидат перезаписывал первую
  ; папку владельца (HKLM на E:): страж тихого переезда называл и
  ; писал маркер результата во вторую копию. Первая запись
  ; побеждает, приоритет HKLM сохраняется; сюда попадаем, только
  ; если живой exe виден лишь после канонизации структурной проверки.
  ${If} $PrevRegisteredDir == ""
  ${AndIf} ${FileExists} "$0\Blitz Stats.exe"
    StrCpy $PrevRegisteredDir $0
    StrCpy $PrevRegisteredSource $PrevDirSource
  ${EndIf}
  IfFileExists "$0\Blitz Stats.exe" 0 try_prev_done
  IfFileExists "$0\.blitz-stats-install" 0 try_prev_legacy
  ; ПBI17b-230: содержимое маркера проверяется, а не только наличие —
  ; подложенная папка с пустым/чужим маркером не принимается.
  ClearErrors
  FileOpen $3 "$0\.blitz-stats-install" r
  IfErrors try_prev_done
  FileRead $3 $4
  FileClose $3
  StrCpy $5 $4 12
  ${If} $5 != "Blitz Stats "
    Goto try_prev_done
  ${EndIf}
  ; HY14: версия из маркера сравнивается как DisplayVersion —
  ; downgrade без ключа ARP (ключ снесён) тоже запрещён.
  StrCpy $9 $4 "" 12
  ; Доверие папке перезапуска (QC 21 Dec 2026 14:49 CET): кандидат
  ; с маркером НЕ пишется в PrevRelaunchDir до яруса ACL — иначе
  ; страж тихого переезда/downgrade-Abort перезапустил бы exe из
  ; только что непринятой HKCU-папки. Запись — только try_prev_ok.
  Call CheckInstalledVersion
  Goto try_prev_acl
  try_prev_legacy:
  IfFileExists "$0\Uninstall.exe" 0 try_prev_done
  try_prev_acl:
  Call CheckSystemPF
  ${If} $InSystemPF == 1
    Goto try_prev_ok
  ${EndIf}
  ${If} $PrevDirSource == "HKLM"
    Goto try_prev_harden
  ${EndIf}
  ; HKCU вне системного Program Files: только строгий ACL, как раньше.
  Push $0
  Call IsSafeInstDir
  Pop $0
  ${If} $SafeDir == 1
    Goto try_prev_ok
  ${EndIf}
  DetailPrint "Прежняя папка $0 из $PrevDirSource не принята: ACL вне системного Program Files не доверен ($SafeDirReason), доверяется только запись HKLM elevated-установщика."
  Goto try_prev_done
  try_prev_harden:
  StrCpy $InstDirNeedsHarden 1
  DetailPrint "Прежняя папка $0 принята по записи HKLM вне системного Program Files: ACL будет ужесточён при установке (владелец Administrators, Users только чтение)."
  try_prev_ok:
    StrCpy $INSTDIR "$0"
    StrCpy $PrevFound 1
    ; Принятая стражем папка — доверенная папка перезапуска, с кустом.
    StrCpy $PrevRelaunchDir $0
    StrCpy $PrevRelaunchSource $PrevDirSource
  try_prev_done:
FunctionEnd

; DH2146D16-ZJF01: прежняя копия из любого куста (включая HKCU)
; принимается только тем же стражем, что TryPrevDir: IsSafeInstDir
; (безопасный путь, reparse, ACL ближайшего предка), наш exe и маркер
; .blitz-stats-install с содержимым «Blitz Stats …» либо legacy
; Uninstall.exe. $0 = кандидат, на выходе $0 каноничен, $PrevTrusted.
Function IsTrustedPrevDir
  StrCpy $PrevTrusted 0
  ${If} $0 == ""
    Return
  ${EndIf}
  ; 2.3.1: те же ярусы, что TryPrevDir: структура + exe + маркер,
  ; строгий ACL — любой куст, недоверенный ACL — только HKLM.
  Call IsSafeInstDirStructural
  ${If} $SafeDir == 0
    Return
  ${EndIf}
  IfFileExists "$0\Blitz Stats.exe" 0 trusted_prev_done
  IfFileExists "$0\.blitz-stats-install" 0 trusted_prev_legacy
  ClearErrors
  FileOpen $3 "$0\.blitz-stats-install" r
  IfErrors trusted_prev_done
  FileRead $3 $4
  FileClose $3
  StrCpy $5 $4 12
  ${If} $5 != "Blitz Stats "
    Goto trusted_prev_done
  ${EndIf}
  Goto trusted_prev_acl
  trusted_prev_legacy:
  IfFileExists "$0\Uninstall.exe" 0 trusted_prev_done
  trusted_prev_acl:
  Call CheckSystemPF
  ${If} $InSystemPF == 1
    StrCpy $PrevTrusted 1
    Return
  ${EndIf}
  ${If} $TrustedPrevSource == "HKLM"
    StrCpy $PrevTrusted 1
    Return
  ${EndIf}
  Push $0
  Call IsSafeInstDir
  Pop $0
  ${If} $SafeDir == 1
    StrCpy $PrevTrusted 1
  ${EndIf}
  trusted_prev_done:
FunctionEnd

; Доверие папке перезапуска (QC 21 Dec 2026 14:49 CET, P2): единый
; перезапуск прежней копии после честной остановки. Папка повторно
; проходит IsTrustedPrevDir по своему кусту (PrevRelaunchSource)
; непосредственно перед Exec: значение PrevRelaunchDir могло быть
; перезаписано поиском прежней папки после ранней проверки .onInit.
; Непринятый exe elevated-установщик не запускает никогда: отказ
; поименно в лог, папка очищается, прежняя версия не тронута,
; владелец откроет её сам. $PrevRelaunchOk=1 только при запуске.
Function RelaunchPrevCopy
  StrCpy $PrevRelaunchOk 0
  ${If} $PrevRelaunchDir == ""
    Return
  ${EndIf}
  Push $0
  Push $1
  Push $2
  Push $3
  Push $4
  Push $5
  Push $6
  Push $7
  Push $8
  Push $9
  StrCpy $TrustedPrevSource $PrevRelaunchSource
  StrCpy $0 $PrevRelaunchDir
  Call IsTrustedPrevDir
  ${If} $PrevTrusted == 1
    StrCpy $PrevRelaunchDir $0
    IfFileExists "$PrevRelaunchDir\${APPNAME}.exe" 0 relaunch_prev_done
      Exec '"$WINDIR\explorer.exe" "$PrevRelaunchDir\${APPNAME}.exe"'
      StrCpy $PrevRelaunchOk 1
  ${Else}
    !insertmacro InstallerLogLine fv_relaunch_refused "Перезапуск прежней копии запрещён: папка $PrevRelaunchDir (куст $PrevRelaunchSource) не прошла проверку доверия (структура/маркер/ACL), недоверенный exe не запускается, прежняя версия не тронута"
    StrCpy $PrevRelaunchDir ""
    StrCpy $PrevRelaunchSource ""
  ${EndIf}
  relaunch_prev_done:
  Pop $9
  Pop $8
  Pop $7
  Pop $6
  Pop $5
  Pop $4
  Pop $3
  Pop $2
  Pop $1
  Pop $0
FunctionEnd

; Ручной выбор папки на первой установке — та же валидация.
Function .onVerifyInstDir
  StrCpy $0 $INSTDIR
  ; 2.3.1: страница папки валидирует структуру, а не ACL: папка на
  ; несистемном диске (E:\Blitz-Stats, E:\Program Files\Blitz
  ; Stats) больше не даёт серую OK/«Далее» без причины. ACL такой
  ; папки ужесточает секция Install до копирования файлов, отказ
  ; ужесточения — поименный Abort там же. Структурные запреты
  ; (корень диска, профиль, junction, системные папки, длина)
  ; по-прежнему глушат «Далее», причина — текст страницы + лог.
  Call IsSafeInstDirStructural
  ${If} $SafeDir == 0
    DetailPrint "Папка $INSTDIR недопустима ($SafeDirReason): корень диска, несуществующий/сетевой/read-only диск, subst в запрещённое место, профиль пользователя, junction/симлинк, системная папка, слишком длинный путь или недопустимое имя Windows."
    Abort
  ${EndIf}
  StrCpy $INSTDIR $0
FunctionEnd

Var OtaForceRun
Var AppRunning
Var StagingDir
Var BackupDir
Var IncompleteDir ; П22BKP232 неполная папка установки без exe при восстановлении backup
Var AppLaunched
Var BackupKeep
Var RepairLeftoverName ; QC 12:14 CET вход классификатора остатков ремонта
Var RepairLeftoverResult
Var RepairLeftoverSuffix
Var RepairLeftoverPart
Var RepairLeftoverIndex
Var PrevDisplayVersion
Var PrevUninstallString
Var PrevDisplayIcon
Var PrevEstimatedSize
Var PrevInstallDate
Var PrevUrlInfoAbout ; П23RB234 снимок ссылок для отката переезда
Var PrevHelpLink
; ПBA234 (QC 10:14 CET 24 Dec 2026): рабочие переменные единой
; валидации снимка регистрации — дата, версия и ссылки проверяются
; одними функциями из любого источника (реестр любого куста/вида,
; файл-маркер прежней папки, запасной HKLM), а не по-разному.
Var PrevSnapValue ; вход/выход валидаторов снимка: невалидное очищается
Var PrevSnapOk
Var PrevSnapIdx
Var PrevSnapLen
Var PrevSnapChar
Var PrevSnapPrev
Var PrevSnapDots
Var PrevSnapHyphens
Var PrevSnapLetters
Var PrevSnapYear
Var PrevSnapMonth
Var PrevSnapDay
Var PrevSnapDaysInMonth
Var PrevSnapLeap
Var PrevSnapTodayDay
Var PrevSnapTodayMonth
Var PrevSnapTodayYear
Var PrevSnapTmp
Var ArpKeyLocationZHH ; DH1914D16-ZHH02 InstallLocation проверяемого ключа ARP
Var AssocReplayOwnsZHH ; DH1914D16-ZHH04 владение ассоциацией .wotbreplay отдельно
Var AssocLicenseOwnsZHH ; DH1914D16-ZHH04 владение ассоциацией .blitz-license отдельно
Var AppPathsOwnsZHH ; DH1914D16-ZHH04 владение App Paths отдельно от протокола
Var ProtocolOwnsZHH ; DH1914D16-ZHH04 владение HKLM-протоколом отдельно
Var PrevAppPath
Var PrevDesktopShortcut
Var PrevDesktopShortcutAll
Var PrevDesktopShortcutUser
Var ForeignDesktopAll
Var ForeignDesktopUser
Var ForeignStartAll
Var ShortcutTargetOk
Var PrevStartShortcut
Var PrevStartShortcutArgs
Var PrevStartShortcutPerUser
Var PrevStartShortcutAll ; ПAM234 (QC 07:59) all-users «Пуск» отдельно от per-user: откат равен снимку поименно
Var PrevStartShortcutArgsPerUser ; ПAM234 аргументы per-user «Пуск» отдельно от all-users
Var PrevStartUninstallAll ; ПAM234 ярлык удаления all-users в снимке отдельно от ярлыка программы
Var PrevStartUninstallPerUser ; ПAM234 ярлык удаления per-user в снимке отдельно от ярлыка программы
Var PrevStartFolderAll ; ПAM234 папка all-users «Пуск» в снимке
Var PrevStartFolderPerUser ; ПAM234 папка per-user «Пуск» в снимке
Var ForeignStartPerUser ; ПAM234 чужая цель per-user «Пуск»: секция и откат её не трогают
Var RelaunchFailed
Var RunArgsPreserved
Var PrevDesktopShortcutArgs
Var PrevRegDisplayVersion
Var DesktopShortcut
Var DesktopShortcutCtl
Var LangChosen
Var PrevRunElectron
Var PrevRunApp
Var PrevProtocolCmd
Var PrevReplayCmd
Var PrevLicenseCmd
Var PrevProtocolProgIdCmd
Var PrevHklmProtocolCmd
Var PrevAppPathDir
Var PrevAssocSnapshot
Var PrevCapsAppName ; П23CAP232 снимок Capabilities до перезаписи секцией
Var PrevCapsAppDesc ; П23CAP232
Var PrevCapsReplay ; П23CAP232
Var PrevCapsLicense ; П23CAP232
Var PrevCapsUrl ; П23CAP232
Var PrevRegisteredApp ; П23CAP232 снимок ссылки RegisteredApplications
Var RunExePreserved
Var WipeData
Var RegWriteFailed
Var UpdateAttemptId
Var UpdateAttemptValid
Var UpdateMarkerDirReady
; ПIMAX230 (diffA/MAXC): перезапись Run/протокола проверяется явным
; флагом, а не error-flag: опциональные ReadRegStr отсутствующих
; значений и EnumRegKey в конце HKU-цикла ставят error-flag, и свежий
; покупатель без автозапуска получал rollback успешной установки.
!macro WriteRegStrChecked ROOT KEY NAME VALUE
  ClearErrors
  WriteRegStr ${ROOT} "${KEY}" "${NAME}" "${VALUE}"
  IfErrors 0 +2
    StrCpy $RegWriteFailed 1
  ClearErrors
!macroend
Var UninstOwnsRun
Var UninstOwnsProtocol
Var UninstOwnsAssoc
Var UninstReplayOurs
Var UninstLicenseOurs
Var UninstCapsReplayOurs ; П24AW234 снимок HKLM-владения Replay для Capabilities до удаления ассоциаций
Var UninstCapsLicenseOurs ; П24AW234 снимок HKLM-владения License для Capabilities до удаления ассоциаций
; HO01-230 (остаток EB03): ассоциации .wotbreplay/.blitz-license
; объявлены в package.json, но сборка electron-builder только --dir,
; поэтому реестр пишет кастомный NSIS: свой ProgId + OpenWithProgids
; (расширение у игры не крадём); значением по умолчанию становимся
; только если его нет или оно уже наше. Удаление — только свои ключи
; по владению командой (UnDeleteFileAssoc ниже).
!macro RegisterFileAssoc EXT PROGID DESC LABEL
  ; ПDH0529D16-VV04: ProgId перезаписывается только при владении/
  ; устаревании по CheckRewriteOurs, как протокол и Run: живая чужая
  ; копия ассоциацию не теряет.
  ReadRegStr $0 HKLM "Software\Classes\${PROGID}\shell\open\command" ""
  StrCpy $R2 0
  ${If} $0 == ""
    StrCpy $R2 1
  ${Else}
    StrCpy $R3 $0
    !insertmacro CheckRewriteOurs $R2 ${LABEL}
  ${EndIf}
  ${If} $R2 == 1
    !insertmacro WriteRegStrChecked HKLM "Software\Classes\${PROGID}" "" "${DESC}"
    !insertmacro WriteRegStrChecked HKLM "Software\Classes\${PROGID}\DefaultIcon" "" "$INSTDIR\icon.ico"
    !insertmacro WriteRegStrChecked HKLM "Software\Classes\${PROGID}\shell\open\command" "" "$\"$INSTDIR\${APPNAME}.exe$\" $\"%1$\""
    !insertmacro WriteRegStrChecked HKLM "Software\Classes\.${EXT}\OpenWithProgids" "${PROGID}" ""
    ReadRegStr $0 HKLM "Software\Classes\.${EXT}" ""
    ${If} $0 == ""
    ${OrIf} $0 == "${PROGID}"
      !insertmacro WriteRegStrChecked HKLM "Software\Classes\.${EXT}" "" "${PROGID}"
    ${EndIf}
  ${EndIf}
!macroend
; DH1914D16-ZHH02: ключ ARP сносится только призрак (InstallLocation
; пуст или exe нет) или своя копия ($INSTDIR); живая вторая копия в
; HKCU/64-битном виде регистрацию не теряет при установке/удалении первой.
!macro DeleteGhostOrOwnArpKey HIVE
  ReadRegStr $ArpKeyLocationZHH ${HIVE} "${UNINST_KEY}" "InstallLocation"
  ${If} $ArpKeyLocationZHH == ""
  ${OrIf} $ArpKeyLocationZHH == $INSTDIR
    DeleteRegKey ${HIVE} "${UNINST_KEY}"
  ${ElseIfNot} ${FileExists} "$ArpKeyLocationZHH\Blitz Stats.exe"
    DeleteRegKey ${HIVE} "${UNINST_KEY}"
  ${EndIf}
!macroend
Var PendingDeleteCode

; ПBI21-230: запущенное приложение — по процессу (tasklist), а не только
; по заголовку окна текущей сессии: чужая сессия (fast user switching)
; и чужое окно с тем же заголовком больше не обманывают проверку.
; CW10-230: запущенное приложение — по ExecutablePath процесса
; (Get-Process .Path == $INSTDIR\Blitz Stats.exe), не по заголовку
; окна и не по имени образа: чужое окно и portable из TEMP установку
; установленной копии больше не блокируют. Путь передаётся через
; окружение, не интерполяцией в командную строку (CW06).
; Журнал попытки OTA: приложение передаёт только валидированный
; attemptId, никогда путь. Marker пишется в фиксированный INSTDIR/
; staging после проверки папки; elevated NSIS не пишет по чужому пути.
Function ValidateUpdateAttemptId
  StrCpy $UpdateAttemptValid 0
  StrLen $0 $UpdateAttemptId
  ${If} $0 < 8
    Return
  ${EndIf}
  ${If} $0 > 64
    Return
  ${EndIf}
  StrCpy $1 0
  update_attempt_validate_loop:
    ${If} $1 >= $0
      StrCpy $UpdateAttemptValid 1
      Return
    ${EndIf}
    StrCpy $2 $UpdateAttemptId 1 $1
    StrCpy $3 0
    ; П25CN-PX08: первый символ — только буква или цифра, как
    ; cleanAttemptId в JS; "-" и "_" допустимы со второго символа.
    ${If} $1 == 0
      StrCpy $5 "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"
    ${Else}
      StrCpy $5 "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-"
    ${EndIf}
    update_attempt_alphabet_loop:
      StrCpy $4 $5 1 $3
      StrCmp $4 "" update_attempt_invalid
      StrCmp $2 $4 update_attempt_validate_next
      IntOp $3 $3 + 1
      Goto update_attempt_alphabet_loop
    update_attempt_validate_next:
    IntOp $1 $1 + 1
    Goto update_attempt_validate_loop
  update_attempt_invalid:
FunctionEnd
; П28JM-ZW03/ZW05: аргументы ярлыка читаются PowerShell job с
; таймаутом 10 с (зависший COM не вешает установку/OTA); таймаут или
; ошибка — честно пустые аргументы. $R9 = путь ярлыка, $R8 = аргументы.
Function ReadShortcutArgs
  ; Цель ярлыка сверяется с прежним/новым exe (TargetPath), аргументы
  ; проходят белый список как Run: только --hidden и --portable-exe=,
  ; флаги вида --remote-debugging-port=/--inspect= не сохраняются и
  ; чужой ярлык не превращается в all-users ярлык с чужими флагами.
  ; DH2229D16-ZJU03 regex без якоря конца строки: пара --hidden +
  ; --portable-exe= сохраняется целиком в любом порядке, --hidden
  ; перед чужим флагом не теряется (остаток P3 22:21 CET: якорь
  ; $$ в обоих выражениях тогда остался вопреки комментарию);
  ; границы токенов (?<!\S) и (?!\S) у обоих выражений.
  StrCpy $R8 ""
  StrCpy $ShortcutTargetOk 0 ; П23SC234 цель ярлыка своя только при exit 0 пробы
  System::Call 'kernel32::SetEnvironmentVariableW(w "BLITZ_LNK_PATH", w "$R9")'
  System::Call 'kernel32::SetEnvironmentVariableW(w "BLITZ_INSTDIR", w "$INSTDIR")'
  ClearErrors
  ; 2.3.3: скрипт файлом, не -Command ~1218 символов (обрезка
  ; NSIS_MAX_STRLEN=1024, см. AclCheckDir): аргументы ярлыка
  ; молча терялись fail-open. Таймаут nsExec /TIMEOUT=10000,
  ; ошибка/таймаут — пустые аргументы, как раньше.
  StrCpy $0 2
  InitPluginsDir
  ClearErrors
  FileOpen $PsProbeHandle "$PLUGINSDIR\blitz-shortcut-probe.ps1" w
  IfErrors rsa_probe_done
  FileWrite $PsProbeHandle "$$ErrorActionPreference='Stop'$\r$\n"
  FileWrite $PsProbeHandle "try {$\r$\n"
  FileWrite $PsProbeHandle "  $$s=(New-Object -ComObject WScript.Shell).CreateShortcut($$env:BLITZ_LNK_PATH)$\r$\n"
  FileWrite $PsProbeHandle "  $$t=[string]$$s.TargetPath$\r$\n"
  FileWrite $PsProbeHandle "  if ([IO.Path]::GetFileName($$t) -ne 'Blitz Stats.exe') { exit 2 }$\r$\n"
  FileWrite $PsProbeHandle "  $$d=[IO.Path]::GetDirectoryName($$t)$\r$\n"
  FileWrite $PsProbeHandle "  $$mk=Join-Path $$d '.blitz-stats-install'$\r$\n"
  FileWrite $PsProbeHandle "  $$mkOk=(Test-Path $$mk) -and ((Get-Content $$mk -TotalCount 1 -ErrorAction SilentlyContinue) -like 'Blitz Stats *')$\r$\n"
  FileWrite $PsProbeHandle "  if ($$d -ne $$env:BLITZ_INSTDIR -and -not $$mkOk -and -not (Test-Path (Join-Path $$d 'Uninstall.exe'))) { exit 2 }$\r$\n"
  FileWrite $PsProbeHandle "  $$a=[string]$$s.Arguments$\r$\n"
  FileWrite $PsProbeHandle "  $$keep=@()$\r$\n"
  FileWrite $PsProbeHandle "  if ($$a -match '(?<!\S)--hidden(?!\S)') { $$keep+='--hidden' }$\r$\n"
  FileWrite $PsProbeHandle "  $$m=[regex]::Match($$a,'(?<!\S)--portable-exe=(?:' + [char]34 + '([^' + [char]34 + ']+)' + [char]34 + '|(\S+))(?!\S)')$\r$\n"
  FileWrite $PsProbeHandle "  if ($$m.Success) {$\r$\n"
  FileWrite $PsProbeHandle "    $$p=$$m.Groups[1].Value$\r$\n"
  FileWrite $PsProbeHandle "    if (-not $$p) { $$p=$$m.Groups[2].Value }$\r$\n"
  ; П23PCT232: одинокий % в папке разрешён как в приложении
  ; (cleanExePath): отклоняются только %VAR% и незакрытая %VAR.
  FileWrite $PsProbeHandle "    if ($$p -match '^[A-Za-z]:\\[^<>|*?\x22]+\.exe$$' -and $$p -notmatch '%[^%\\/]+%' -and $$p -notmatch '%[A-Za-z_][A-Za-z0-9_]*(?=[\\/]|$$)') { $$keep+=('--portable-exe=' + [char]34 + $$p + [char]34) }$\r$\n"
  FileWrite $PsProbeHandle "  }$\r$\n"
  FileWrite $PsProbeHandle "  [Console]::Out.Write(($$keep -join ' '))$\r$\n"
  FileWrite $PsProbeHandle "  exit 0$\r$\n"
  FileWrite $PsProbeHandle "} catch { exit 2 }$\r$\n"
  FileClose $PsProbeHandle
  IfErrors rsa_probe_done
  ClearErrors
  nsExec::ExecToStack /TIMEOUT=10000 '"$WINDIR\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\blitz-shortcut-probe.ps1"'
  Pop $0
  Pop $R8
  rsa_probe_done:
  Delete "$PLUGINSDIR\blitz-shortcut-probe.ps1"
  ${If} $0 != 0
    StrCpy $R8 ""
  ${Else}
    StrCpy $ShortcutTargetOk 1
  ${EndIf}
  ; Хвостовой CRLF вывода PowerShell — не часть аргументов.
  rsa_trim_loop:
    StrLen $0 $R8
    ${If} $0 == 0
      Return
    ${EndIf}
    IntOp $0 $0 - 1
    StrCpy $1 $R8 1 $0
    ${If} $1 == "$\r"
    ${OrIf} $1 == "$\n"
      StrCpy $R8 $R8 $0
      Goto rsa_trim_loop
    ${EndIf}
FunctionEnd
; $R9 = фаза, $R8 = exitCode JSON (число или null), $R7 = папка.
Function WriteUpdateAttemptMarkerTo
  ${If} $UpdateAttemptValid != 1
    Return
  ${EndIf}
  ${If} $R7 == ""
    Return
  ${EndIf}
  IfFileExists "$R7" 0 update_marker_done
  ClearErrors
  ; П25CN-PX07: маркер пишется во временный файл рядом и
  ; переименовывается — падение посреди записи не оставляет
  ; обрезанный JSON по конечному пути.
  FileOpen $6 "$R7\.blitz-update-result-$UpdateAttemptId.json.tmp" w
  IfErrors update_marker_done
  ClearErrors
  FileWrite $6 '{"schemaVersion":1,"attemptId":"$UpdateAttemptId","toVersion":"${VERSION}","phase":"$R9","exitCode":$R8}'
  IfErrors update_marker_write_failed
  FileClose $6
  IfErrors update_marker_write_failed
  Goto update_marker_replace
  update_marker_write_failed:
  ; П28JM-ZW07: обрезанный JSON прежний хороший маркер не заменяет.
  FileClose $6
  Delete "$R7\.blitz-update-result-$UpdateAttemptId.json.tmp"
  Goto update_marker_done
  update_marker_replace:
  ; П25CS-QG08: атомарная замена MoveFileEx REPLACE_EXISTING|WRITE_THROUGH
  ; (1|8) — окна отсутствия конечного маркера нет, прежний или новый.
  ClearErrors
  System::Call 'kernel32::MoveFileExW(w "$R7\.blitz-update-result-$UpdateAttemptId.json.tmp", w "$R7\.blitz-update-result-$UpdateAttemptId.json", i 9) i.r6'
  StrCmp $6 "0" 0 update_marker_done
  Delete "$R7\.blitz-update-result-$UpdateAttemptId.json.tmp"
  update_marker_done:
  ClearErrors
FunctionEnd
Function WriteUpdateAttemptMarker
  ${If} $UpdateMarkerDirReady != 1
    Return
  ${EndIf}
  StrCpy $R7 $INSTDIR
  Call WriteUpdateAttemptMarkerTo
FunctionEnd
; Тихий переезд (QC 21 Dec 2026 14:02 CET): прежняя регистрация есть
; и exe на месте, но страж папку не принял (HKCU вне системного
; Program Files при недоверенном ACL, битый/отсутствующий маркер),
; PrevFound=0 и $INSTDIR остался папкой по умолчанию. Тихий OTA//S
; без явного /D= обязан остановиться честно, а не молча ставиться в
; C:\Program Files, оставляя сироту старой версии на прежнем диске
; без согласия владельца. GUI-страница папки и явный /D= — согласие
; пользователя, страж их не трогает. HKCU-безопасность не ослаблена:
; недоверенная папка по-прежнему не принимается, просто исход честный.
; Перезапуск — только через RelaunchPrevCopy с повторной проверкой
; доверия по кусту папки (QC 21 Dec 2026 14:49 CET): ранняя
; проверка .onInit не доказательство, поиск прежней папки мог
; перезаписать PrevRelaunchDir непринятым кандидатом.
Function GuardSilentMove
  ${If} $PrevFound == 1
    Return
  ${EndIf}
  ${If} $CmdInstDirExplicit == 1
    Return
  ${EndIf}
  ${If} $PrevRegisteredDir == ""
    Return
  ${EndIf}
  IfSilent silent_move_check
    Return
  silent_move_check:
  ; Та же папка, что зарегистрирована (без завершающего слеша), —
  ; не переезд: установка поверх той же папки решает страж секции.
  StrCpy $1 $PrevRegisteredDir
  StrLen $2 $1
  IntOp $2 $2 - 1
  StrCpy $3 $1 1 $2
  ${If} $3 == "\"
    StrCpy $1 $1 $2
  ${EndIf}
  StrCpy $4 $INSTDIR
  StrLen $2 $4
  IntOp $2 $2 - 1
  StrCpy $3 $4 1 $2
  ${If} $3 == "\"
    StrCpy $4 $4 $2
  ${EndIf}
  ${If} $1 == $4
    Return
  ${EndIf}
  MessageBox MB_OK|MB_ICONSTOP "$(MsgSilentMoveRefused)" /SD IDOK
  ; QC 22 Dec 2026 23:10 CET (P3): маркер результата — повышенная
  ; запись, поэтому только в папку, прошедшую ту же проверку
  ; доверия, что перезапуск прежней копии (IsTrustedPrevDir по
  ; кусту зарегистрированной папки: структура/reparse/профиль/
  ; системные папки, exe+маркер, ACL). Первая запись
  ; зарегистрированной папки делается до структурной проверки
  ; намеренно (иначе тихий переезд не остановить), но писать
  ; повышенным установщиком в непринятую папку (junction из HKCU,
  ; профиль, системная) нельзя: маркер не пишется, отказ поименно
  ; в лог, честный отказ тихого переезда ниже сохраняется.
  StrCpy $TrustedPrevSource $PrevRegisteredSource
  StrCpy $0 $PrevRegisteredDir
  Call IsTrustedPrevDir
  ${If} $PrevTrusted == 1
    StrCpy $R9 "failed"
    StrCpy $R8 "2"
    StrCpy $R7 $0
    Call WriteUpdateAttemptMarkerTo
  ${Else}
    !insertmacro InstallerLogLine fv_silent_move_marker_skipped "Маркер результата не записан: зарегистрированная папка $PrevRegisteredDir (куст $PrevRegisteredSource) не прошла проверку доверия (структура/reparse/маркер/ACL), повышенная запись в непринятую папку запрещена"
  ${EndIf}
  ${If} $OtaUpdated == 1
  ${AndIf} $PrevRelaunchDir != ""
    Call RelaunchPrevCopy
  ${EndIf}
  !insertmacro InstallerLogLine fv_silent_move_refused "Отказ установщика: тихая установка не переезжает молча из зарегистрированной папки $PrevRegisteredDir (куст $PrevRegisteredSource, страж её не принял) в $INSTDIR, прежняя версия не тронута, exit 2"
  SetErrorLevel 2
  Abort
FunctionEnd
; П22PD232: отложенные удаления системы (PendingFileRenameOperations)
; после деинсталляции с /REBOOTOK: переустановка в ту же папку до
; перезагрузки не должна сноситься отложенным удалением при
; перезагрузке. Проба читает список пар «источник, назначение» и в
; режиме clean вычищает только записи своих путей ($INSTDIR и
; соседи staging/backup/incomplete), чужие записи сохраняет
; дословно, тип MultiString проверяет до записи, результат
; перечитывает. Коды: 0 = своих нет, 10 = свои были (clean:
; вычищены и проверены; check: остаток запланирован), 20 = проверить
; или вычистить не удалось (fail-closed у вызывающего).
!macro PendingDeleteProbe MODE
  System::Call 'kernel32::SetEnvironmentVariableW(w "BLITZ_PD_DIR", w "$INSTDIR")'
  System::Call 'kernel32::SetEnvironmentVariableW(w "BLITZ_PD_MODE", w "${MODE}")'
  ClearErrors
  ; Побег 2.3.3 (diag 51136290385): прежняя команда -Command была
  ; ~2165 декодированных символов при NSIS_MAX_STRLEN=1024: стек
  ; плагина обрезал её посреди 'PendingFileRenameOperation...',
  ; PowerShell получал синтаксическую ошибку и возвращал общий
  ; код 1 вместо 0/10/20 на любой Windows, fail-closed страж
  ; останавливал установку exit=2. Экранирование $$/$\'/\??\ и
  ; env были исправны. Корень — скрипт файлом .ps1 в $PLUGINSDIR
  ; и короткая команда -File (как HardenDirAcl); таймаут nsExec
  ; /TIMEOUT=15000 вместо Start-Job/Receive-Job (таймаут даёт
  ; нечисловой код — тот же fail-closed отказ вызывающего).
  ; $found=$found+1, не $found++: ++ в PowerShell пишет старое
  ; значение в вывод и загрязнял результат Receive-Job массивом.
  StrCpy $PendingDeleteCode 20
  InitPluginsDir
  ClearErrors
  FileOpen $PsProbeHandle "$PLUGINSDIR\blitz-pending-delete.ps1" w
  IfErrors pd_${MODE}_done
  FileWrite $PsProbeHandle "$$ErrorActionPreference='Stop'$\r$\n"
  FileWrite $PsProbeHandle "try {$\r$\n"
  FileWrite $PsProbeHandle "  $$base=$$env:BLITZ_PD_DIR.TrimEnd([char]92)$\r$\n"
  FileWrite $PsProbeHandle "  if (-not $$base) { exit 20 }$\r$\n"
  FileWrite $PsProbeHandle "  $$dirs=@($$base,($$base+'.blitz-staging'),($$base+'.blitz-backup'),($$base+'.blitz-incomplete'))$\r$\n"
  FileWrite $PsProbeHandle "  $$norm={ param($$p) $$s=[string]$$p; if ($$s.StartsWith('!')) { $$s=$$s.Substring(1) }; if ($$s.StartsWith('\??\')) { $$s=$$s.Substring(4) }; if ($$s.StartsWith('!')) { $$s=$$s.Substring(1) }; $$s.TrimEnd([char]92) }$\r$\n"
  FileWrite $PsProbeHandle "  $$ours={ param($$p) $$s=& $$norm $$p; if (-not $$s) { return $$false }; foreach ($$d in $$dirs) { if ($$s.Equals($$d,[StringComparison]::OrdinalIgnoreCase) -or $$s.StartsWith($$d+[char]92,[StringComparison]::OrdinalIgnoreCase)) { return $$true } }; return $$false }$\r$\n"
  FileWrite $PsProbeHandle "  $$writable=($$env:BLITZ_PD_MODE -eq 'clean')$\r$\n"
  FileWrite $PsProbeHandle "  $$key=[Microsoft.Win32.Registry]::LocalMachine.OpenSubKey('SYSTEM\CurrentControlSet\Control\Session Manager',$$writable)$\r$\n"
  FileWrite $PsProbeHandle "  if ($$null -eq $$key) { exit 20 }$\r$\n"
  FileWrite $PsProbeHandle "  try {$\r$\n"
  FileWrite $PsProbeHandle "    if ($$key.GetValueNames() -notcontains 'PendingFileRenameOperations') { exit 0 }$\r$\n"
  FileWrite $PsProbeHandle "    if ($$key.GetValueKind('PendingFileRenameOperations') -ne [Microsoft.Win32.RegistryValueKind]::MultiString) { exit 20 }$\r$\n"
  FileWrite $PsProbeHandle "    $$vals=@($$key.GetValue('PendingFileRenameOperations'))$\r$\n"
  FileWrite $PsProbeHandle "    $$keep=@(); $$found=0$\r$\n"
  FileWrite $PsProbeHandle "    for ($$i=0; $$i -lt $$vals.Count; $$i+=2) {$\r$\n"
  FileWrite $PsProbeHandle "      $$src=[string]$$vals[$$i]$\r$\n"
  FileWrite $PsProbeHandle "      $$dst=if ($$i+1 -lt $$vals.Count) { [string]$$vals[$$i+1] } else { $$null }$\r$\n"
  FileWrite $PsProbeHandle "      if ((& $$ours $$src) -or ($$null -ne $$dst -and (& $$ours $$dst))) { $$found=$$found+1 } else { $$keep+=$$src; if ($$null -ne $$dst) { $$keep+=$$dst } }$\r$\n"
  FileWrite $PsProbeHandle "    }$\r$\n"
  FileWrite $PsProbeHandle "    if ($$found -eq 0) { exit 0 }$\r$\n"
  FileWrite $PsProbeHandle "    if (-not $$writable) { exit 10 }$\r$\n"
  FileWrite $PsProbeHandle "    if ($$keep.Count -eq 0) { $$key.DeleteValue('PendingFileRenameOperations',$$false) } else { $$key.SetValue('PendingFileRenameOperations',[string[]]$$keep,[Microsoft.Win32.RegistryValueKind]::MultiString) }$\r$\n"
  FileWrite $PsProbeHandle "    $$again=@()$\r$\n"
  FileWrite $PsProbeHandle "    if ($$key.GetValueNames() -contains 'PendingFileRenameOperations') { $$again=@($$key.GetValue('PendingFileRenameOperations')) }$\r$\n"
  FileWrite $PsProbeHandle "    for ($$i=0; $$i -lt $$again.Count; $$i=$$i+1) { if (& $$ours ([string]$$again[$$i])) { exit 20 } }$\r$\n"
  FileWrite $PsProbeHandle "    exit 10$\r$\n"
  FileWrite $PsProbeHandle "  } finally { $$key.Close() }$\r$\n"
  FileWrite $PsProbeHandle "} catch { exit 20 }$\r$\n"
  FileClose $PsProbeHandle
  IfErrors pd_${MODE}_done
  ClearErrors
  nsExec::ExecToStack /TIMEOUT=15000 '"$WINDIR\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\blitz-pending-delete.ps1"'
  Pop $PendingDeleteCode
  Pop $0
  pd_${MODE}_done:
  Delete "$PLUGINSDIR\blitz-pending-delete.ps1"
!macroend
Function GuardPendingDeletes
  !insertmacro PendingDeleteProbe clean
  ${If} $PendingDeleteCode == 0
    Return
  ${EndIf}
  ${If} $PendingDeleteCode == 10
    !insertmacro InstallerLogLine fv_pd_cleaned "Отложенные удаления прежней копии из папки $INSTDIR вычищены из PendingFileRenameOperations до копирования, чужие записи сохранены"
    Return
  ${EndIf}
  !insertmacro InstallerLogLine fv_pd_refused "Отказ установщика: отложенные удаления для папки $INSTDIR проверить или вычистить не удалось (код $PendingDeleteCode), установка остановлена до копирования, прежняя версия не тронута, exit 2"
  MessageBox MB_OK|MB_ICONSTOP "$(MsgPendingDeleteReboot)" /SD IDOK
  SetErrorLevel 2
  Abort
FunctionEnd
Function un.PendingDeleteForInstDir
  !insertmacro PendingDeleteProbe check
FunctionEnd
Function .onInstSuccess
  !insertmacro InstallerLogLine fv_success "Установка ${VERSION} завершена успешно: INSTDIR=$INSTDIR"
  ; П28LE28-LE02: провал обязательного перезапуска не переписывается
  ; в completed финальным колбэком.
  ${If} $RelaunchFailed == 1
    StrCpy $R9 "failed"
    StrCpy $R8 "3"
    Call WriteUpdateAttemptMarker
    Return
  ${EndIf}
  StrCpy $R9 "completed"
  StrCpy $R8 "0"
  Call WriteUpdateAttemptMarker
FunctionEnd
Function .onInstFailed
  !insertmacro InstallerLogLine fv_failed "Установка ${VERSION} не завершена: INSTDIR=$INSTDIR, причина поименно выше в этом логе"
  StrCpy $R9 "failed"
  StrCpy $R8 "null"
  Call WriteUpdateAttemptMarker
FunctionEnd
Function CheckAppRunning
  StrCpy $AppRunning 0
  System::Call 'kernel32::SetEnvironmentVariableW(w "BLITZ_EXE_PATH", w "$INSTDIR\Blitz Stats.exe")'
  ClearErrors
  ; HY20: PowerShell с timeout (job 4 c, DH2146D16-ZJF03) + fallback tasklist:
  ; зависший/заблокированный PowerShell не вешает установку навсегда.
  ; Ф56V: протокол кодов 10/20/0, а не 1/2/0: общий код ошибки
  ; PowerShell равен 1 и раньше читался как «эта копия запущена»
  ; (тихий Abort на чистом Windows, release-build #14). 10 = доказано
  ; эта копия (Path == INSTDIR), 20 = процесс есть, но Path
  ; недоступен или проверка недоступна, 0 = не запущена; любой
  ; другой код (1, error, пустой Receive-Job) — ошибка проверки,
  ; fallback tasklist, а не доказанный запуск. Результат job —
  ; значение (return/вывод), не exit внутри job: exit дочернего
  ; процесса Receive-Job не возвращает, внешний exit получал null.
  nsExec::ExecToStack '"$WINDIR\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -Command "$$j=Start-Job -ScriptBlock { try { $$p=@(Get-Process -Name $\'Blitz Stats$\' -ErrorAction SilentlyContinue); if ($$p | Where-Object { $$_.Path -eq $$env:BLITZ_EXE_PATH }) {10} elseif ($$p | Where-Object { $$null -eq $$_.Path }) {20} else {0} } catch {20} }; if (Wait-Job $$j -Timeout 4) { $$a=Receive-Job $$j; if ($$null -eq $$a) {exit 20}; exit $$a } else { Stop-Job $$j -Force; exit 20 }"'
  Pop $0
  Pop $1
  !insertmacro InstallerLogLine fv_check_primary "Проверка запущенного приложения (CheckAppRunning): PowerShell код $0, INSTDIR=$INSTDIR (10=эта копия запущена, 20=не доказано, 0=не запущена, прочее=ошибка проверки)"
  ${If} $0 != 0
  ${AndIf} $0 != 10
  ${AndIf} $0 != 20
    ; П28JM-ZW04: fallback тоже с таймаутом job 4 с; таймаут/ошибка
    ; = 20 «проверка недоступна» по существующей ветке ниже.
    ; Ф56V: tasklist по имени образа запуск именно этой копии не
    ; доказывает: найденный образ и ошибка — 20, нет образа — 0.
    System::Call 'kernel32::SetEnvironmentVariableW(w "BLITZ_TASKLIST_EXE", w "$WINDIR\System32\tasklist.exe")'
    ClearErrors
    nsExec::ExecToStack '"$WINDIR\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -Command "$$j=Start-Job -ScriptBlock { try { $$o=& $$env:BLITZ_TASKLIST_EXE /FI $\'IMAGENAME eq Blitz Stats.exe$\' /NH; if ($$LASTEXITCODE -ne 0) {return 20}; if ($$o -match $\'^Blitz Stats\.exe\s+\d+\s$\') {return 20} else {return 0} } catch {return 20} }; if (Wait-Job $$j -Timeout 4) { $$a=Receive-Job $$j; if ($$null -eq $$a) {exit 20}; exit $$a } else { Stop-Job $$j -Force; exit 20 }"'
    Pop $0
    Pop $1
    !insertmacro InstallerLogLine fv_check_fallback "Проверка запущенного приложения (CheckAppRunning): fallback tasklist код $0 (0=образа нет, прочее=не доказано)"
    ${If} $0 != 0
      StrCpy $0 20
    ${EndIf}
  ${EndIf}
  ; 10 = доказано эта копия, 20 и любой прочий ненулевой код =
  ; не доказано: чужой/portable процесс другого пользователя и
  ; ошибка проверки установку не блокируют, залоченные файлы
  ; ловит staging/rollback.
  ${If} $0 == 10
    StrCpy $AppRunning 1
  ${ElseIf} $0 != 0
    StrCpy $AppRunning 2
  ${EndIf}
FunctionEnd

Function un.CheckAppRunning
  StrCpy $AppRunning 0
  System::Call 'kernel32::SetEnvironmentVariableW(w "BLITZ_EXE_PATH", w "$INSTDIR\Blitz Stats.exe")'
  ClearErrors
  ; HY20: PowerShell с timeout (job 4 c, DH2146D16-ZJF03) + fallback tasklist:
  ; зависший/заблокированный PowerShell не вешает установку навсегда.
  ; Ф56V: протокол кодов 10/20/0, а не 1/2/0: общий код ошибки
  ; PowerShell равен 1 и раньше читался как «эта копия запущена»
  ; (тихий Abort на чистом Windows, release-build #14). 10 = доказано
  ; эта копия (Path == INSTDIR), 20 = процесс есть, но Path
  ; недоступен или проверка недоступна, 0 = не запущена; любой
  ; другой код (1, error, пустой Receive-Job) — ошибка проверки,
  ; fallback tasklist, а не доказанный запуск. Результат job —
  ; значение (return/вывод), не exit внутри job: exit дочернего
  ; процесса Receive-Job не возвращает, внешний exit получал null.
  nsExec::ExecToStack '"$WINDIR\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -Command "$$j=Start-Job -ScriptBlock { try { $$p=@(Get-Process -Name $\'Blitz Stats$\' -ErrorAction SilentlyContinue); if ($$p | Where-Object { $$_.Path -eq $$env:BLITZ_EXE_PATH }) {10} elseif ($$p | Where-Object { $$null -eq $$_.Path }) {20} else {0} } catch {20} }; if (Wait-Job $$j -Timeout 4) { $$a=Receive-Job $$j; if ($$null -eq $$a) {exit 20}; exit $$a } else { Stop-Job $$j -Force; exit 20 }"'
  Pop $0
  Pop $1
  !insertmacro InstallerLogLine fv_un_check_primary "Проверка запущенного приложения (un.CheckAppRunning): PowerShell код $0, INSTDIR=$INSTDIR (10=эта копия запущена, 20=не доказано, 0=не запущена, прочее=ошибка проверки)"
  ${If} $0 != 0
  ${AndIf} $0 != 10
  ${AndIf} $0 != 20
    ; П28JM-ZW04: fallback тоже с таймаутом job 4 с; таймаут/ошибка
    ; = 20 «проверка недоступна» по существующей ветке ниже.
    ; Ф56V: tasklist по имени образа запуск именно этой копии не
    ; доказывает: найденный образ и ошибка — 20, нет образа — 0.
    System::Call 'kernel32::SetEnvironmentVariableW(w "BLITZ_TASKLIST_EXE", w "$WINDIR\System32\tasklist.exe")'
    ClearErrors
    nsExec::ExecToStack '"$WINDIR\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -Command "$$j=Start-Job -ScriptBlock { try { $$o=& $$env:BLITZ_TASKLIST_EXE /FI $\'IMAGENAME eq Blitz Stats.exe$\' /NH; if ($$LASTEXITCODE -ne 0) {return 20}; if ($$o -match $\'^Blitz Stats\.exe\s+\d+\s$\') {return 20} else {return 0} } catch {return 20} }; if (Wait-Job $$j -Timeout 4) { $$a=Receive-Job $$j; if ($$null -eq $$a) {exit 20}; exit $$a } else { Stop-Job $$j -Force; exit 20 }"'
    Pop $0
    Pop $1
    !insertmacro InstallerLogLine fv_un_check_fallback "Проверка запущенного приложения (un.CheckAppRunning): fallback tasklist код $0 (0=образа нет, прочее=не доказано)"
    ${If} $0 != 0
      StrCpy $0 20
    ${EndIf}
  ${EndIf}
  ; 10 = доказано эта копия, 20 и любой прочий ненулевой код =
  ; не доказано: чужой/portable процесс другого пользователя и
  ; ошибка проверки установку не блокируют, залоченные файлы
  ; ловит staging/rollback.
  ${If} $0 == 10
    StrCpy $AppRunning 1
  ${ElseIf} $0 != 0
    StrCpy $AppRunning 2
  ${EndIf}
FunctionEnd


; Skip the directory page entirely on reinstall (Abort in the PRE function
; makes MUI move on to the next page). First install shows it as before.
; ПБК6-230: первый запуск НЕ elevated: установщик admin, и прямой RUN
; запустил бы приложение с правами админа (userData с чужим ACL, хоткеи
; и вотчер в другом integrity level). Запуск через explorer.exe — процесс
; получает токен пользователя, как в integrity repair (main.js).
!define MUI_FINISHPAGE_RUN
!define MUI_FINISHPAGE_RUN_FUNCTION LaunchAppRunAsUser
!define MUI_FINISHPAGE_RUN_TEXT "$(MsgFinishRun)" ; П24BJ-NE04: LangString RU/EN ниже, как остальные Msg*
Function LaunchAppRunAsUser
  ; --force-run уже запустил приложение в секции: finish-page не плодит второй старт.
  ${If} $AppLaunched == 1
    Return
  ${EndIf}
  ClearErrors
  Exec '"$WINDIR\explorer.exe" "$INSTDIR\${APPNAME}.exe"'
  IfErrors launch_fallback
  StrCpy $AppLaunched 1
  Return
  launch_fallback:
  ClearErrors
  Exec '"$INSTDIR\${APPNAME}.exe"'
  IfErrors launch_failed
  StrCpy $AppLaunched 1
  launch_failed:
FunctionEnd
; ПDT3-230: проприетарная LICENSE показывается и принимается явно.
; ПLIC-NSIS-230: для NSIS — LICENSE-nsis.txt (UTF-16LE BOM+CRLF, текст равен
; LICENSE); сам LICENSE остаётся UTF-8 для репозитория/приложения.
!define MUI_CUSTOMFUNCTION_ABORT onUserAbort
; DH2024-B9: отмена мастера не оставляет ключ Uninstall только с
; InstallerLanguage (призрак ARP без DisplayName/DisplayVersion).
Function CleanupInstallerLanguageOnly
  ReadRegStr $0 HKLM "${UNINST_KEY}" "DisplayVersion"
  ReadRegStr $1 HKLM "${UNINST_KEY}" "InstallLocation"
  ${If} $0 == ""
  ${AndIf} $1 == ""
    DeleteRegValue HKLM "${UNINST_KEY}" "InstallerLanguage"
    DeleteRegKey /ifempty HKLM "${UNINST_KEY}"
  ${EndIf}
FunctionEnd
Function onUserAbort
  ; Журнал попытки OTA: отмена подтверждена MUI-предупреждением.
  StrCpy $R9 "cancelled"
  StrCpy $R8 "null"
  Call WriteUpdateAttemptMarker
  Call CleanupInstallerLanguageOnly
FunctionEnd
; DH1629-KM12: выбор ярлыка рабочего стола при первой установке и
; ручной переустановке (П24BJ-NE06). OTA/тихая страница не показывает:
; прежнее отсутствие ярлыка уважается (DesktopShortcut = Prev при прежней).
Function DesktopShortcutPageCreate
  ${If} $OtaUpdated == 1
    Abort
  ${EndIf}
  IfSilent desktop_page_skip
  ; П24BJ-NE06: ручная переустановка поверх прежней версии страницу
  ; показывает с предвыбором по прежнему ярлыку ($DesktopShortcut из
  ; .onInit); пропускают только OTA и тихая установка выше.
  nsDialogs::Create 1018
  Pop $0
  ${If} $0 == error
    Abort
  ${EndIf}
  ${NSD_CreateLabel} 0 0 100% 36u "$(MsgDesktopShortcutLabel)" ; 2.3.1 один язык интерфейса, не три абзацем
  Pop $1
  ${NSD_CreateCheckbox} 0 44u 100% 14u "$(MsgDesktopShortcutCheck)"
  Pop $DesktopShortcutCtl
  ${If} $DesktopShortcut != 0
    ${NSD_Check} $DesktopShortcutCtl
  ${EndIf}
  nsDialogs::Show
  Return
  desktop_page_skip:
  Abort
FunctionEnd
Function DesktopShortcutPageLeave
  ${NSD_GetState} $DesktopShortcutCtl $DesktopShortcut
FunctionEnd
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_LICENSE "${__FILEDIR__}\LICENSE-nsis.txt"
!define MUI_PAGE_CUSTOMFUNCTION_PRE SkipDirPage
; ПDIFFA9-230: причина, по которой кнопка «Далее» может быть неактивна.
!define MUI_DIRECTORYPAGE_TEXT_TOP "$(MsgDirTop)" ; 2.3.1 один язык интерфейса + честные причины отказа
!insertmacro MUI_PAGE_DIRECTORY
Page custom DesktopShortcutPageCreate DesktopShortcutPageLeave
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
; ПИ 2.2.8: деинсталлятор — те же эмблема/фон, что у установщика
; (раньше страниц MUI у него не было вовсе — голый диалог NSIS).
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_UNPAGE_FINISH
; ПEF-TOPA-230 (№130): выбранный язык пишется в реестр, чтобы
; деинсталлятор (MUI_UNGETLANGUAGE в un.onInit) говорил на нём же.
!define MUI_LANGDLL_REGISTRY_ROOT "HKLM"
!define MUI_LANGDLL_REGISTRY_KEY "${UNINST_KEY}"
!define MUI_LANGDLL_REGISTRY_VALUENAME "InstallerLanguage"
!insertmacro MUI_LANGUAGE "Russian"
!insertmacro MUI_LANGUAGE "English"
!insertmacro MUI_LANGUAGE "Ukrainian" ; П29PS29-PS07
; ПSKILL2-230 (A-N03): один установщик/деинсталлятор за раз. Ручной
; Setup и OTA-Setup (--updated) раньше могли идти параллельно и
; разрушать общие staging/backup друг друга. Kernel mutex через
; System-плагин: CreateMutexW (Unicode-сборка, не A), ?e кладёт
; GetLastError на стек. ERROR_ALREADY_EXISTS=183 — уже запущен;
; DH1146D16-ZCC11 прочие ошибки (ERROR_ACCESS_DENIED=5 от чужой
; сессии/DACL) и нулевой handle — честный отказ, а не тихий пропуск
; guard: без mutex ручной и OTA Setup разрушают общие staging.
; Handle намеренно
; НЕ закрываем: mutex живёт весь процесс, освобождает его выход.
; Global\ — одна копия на всю машину, не на сессию: OTA под админом и
; ручной Setup из другой сессии тоже не пересекутся. Имя общее у
; установщика и деинсталлятора: uninstall во время install запрещён.
Var InstallerMutexHandle
Var InstallerMutexTry
Var InstallerMutexName
Var InstallerMutexOwner
Var InstallerMutexTrusted
!macro AcquireInstallerMutex
  ; Ф56V: диагностика (PSModulePath/лог) — внутри mutex-макроса до
  ; CreateMutexW: mutex остаётся первым в .onInit/un.onInit
  ; (ПSKILL2), а отказ по mutex уже пишется в файл лога поименно.
  !insertmacro InitInstallerDiagnostics
  ${If} ${Silent}
    !insertmacro InstallerLogLine fv_start_silent "Старт установщика/деинсталлятора ${VERSION}: тихий режим, INSTDIR=$INSTDIR, admin=$InstallerAdmin, TEMP=$TEMP, PROGRAMFILES64=$PROGRAMFILES64, лог=$InstallerLogPath"
  ${Else}
    !insertmacro InstallerLogLine fv_start_gui "Старт установщика/деинсталлятора ${VERSION}: обычный режим, INSTDIR=$INSTDIR, admin=$InstallerAdmin, TEMP=$TEMP, PROGRAMFILES64=$PROGRAMFILES64, лог=$InstallerLogPath"
  ${EndIf}
  ; П22MX232: имя предсказуемо, поэтому существующий мьютекс — ещё не
  ; доказательство идущей установки: любой локальный процесс мог
  ; занять имя заранее. Владелец существующего объекта проверяется
  ; поименно: честный установщик идёт с повышением, владелец его
  ; мьютекса — Administrators, SYSTEM или текущий пользователь.
  ; Чужой держатель (или ERROR_ACCESS_DENIED от чужого DACL) не
  ; абортит навсегда, а ведёт к запасному имени; честный второй
  ; установщик найдёт доверенного держателя на том же имени, что и
  ; первый, и остановится как прежде.
  StrCpy $InstallerMutexTry 0
  ${Do}
    ${If} $InstallerMutexTry == 0
      StrCpy $InstallerMutexName "Global\BlitzStats-Setup-SingleInstance"
    ${Else}
      StrCpy $InstallerMutexName "Global\BlitzStats-Setup-SingleInstance-$InstallerMutexTry"
    ${EndIf}
    System::Call 'kernel32::CreateMutexW(p 0, i 0, w "$InstallerMutexName") p .r1 ?e'
    Pop $0
    StrCpy $InstallerMutexHandle $1
    ${If} $0 == 0
    ${AndIf} $1 != 0
      ${ExitDo}
    ${EndIf}
    ${If} $0 == 183
    ${AndIf} $1 != 0
      StrCpy $InstallerMutexTrusted 0
      StrCpy $InstallerMutexOwner 0
      StrCpy $2 0
      StrCpy $3 0
      System::Call 'advapi32::GetSecurityInfo(p $1, i 6, i 1, *p .r2, p 0, p 0, p 0, *p .r3) i.r4'
      ${If} $4 == 0
      ${AndIf} $2 != 0
        StrCpy $InstallerMutexOwner $2
        System::Call 'advapi32::IsWellKnownSid(p $InstallerMutexOwner, i 26) i.r5'
        ${If} $5 != 0
          StrCpy $InstallerMutexTrusted 1
        ${EndIf}
        System::Call 'advapi32::IsWellKnownSid(p $InstallerMutexOwner, i 22) i.r5'
        ${If} $5 != 0
          StrCpy $InstallerMutexTrusted 1
        ${EndIf}
        ${If} $InstallerMutexTrusted == 0
          System::Call 'kernel32::GetCurrentProcess() p.r6'
          System::Call 'advapi32::OpenProcessToken(p $6, i 8, *p .r7) i.r8'
          ${If} $8 != 0
            System::Alloc 256
            Pop $9
            System::Call 'advapi32::GetTokenInformation(p $7, i 1, p $9, i 256, *i .r5) i.r8'
            ${If} $8 != 0
              System::Call '*$9(p .r5)'
              System::Call 'advapi32::EqualSid(p $InstallerMutexOwner, p $5) i.r5'
              ${If} $5 != 0
                StrCpy $InstallerMutexTrusted 1
              ${EndIf}
            ${EndIf}
            System::Free $9
            System::Call 'kernel32::CloseHandle(p $7)'
          ${EndIf}
        ${EndIf}
      ${EndIf}
      ${If} $3 != 0
        System::Call 'kernel32::LocalFree(p $3)'
      ${EndIf}
      ; П23MX234 (QC 22:44): владелец не прочитан — не чужой захват и
      ; не запасное имя: честный отказ, параллельность не открываем.
      ${If} $4 != 0
      ${OrIf} $2 == 0
        !insertmacro InstallerLogLine fv_mutex_owner_unread "Отказ установщика: владелец мьютекса $InstallerMutexName не прочитан (код $4), exit 2"
        MessageBox MB_OK|MB_ICONEXCLAMATION "$(MsgSetupRunning)" /SD IDOK
        SetErrorLevel 2
        Abort
      ${EndIf}
      ${If} $InstallerMutexTrusted == 1
        !insertmacro InstallerLogLine fv_mutex_running "Отказ установщика: другой установщик/деинсталлятор уже работает (mutex $InstallerMutexName, владелец доверенный), exit 2"
        MessageBox MB_OK|MB_ICONEXCLAMATION "$(MsgSetupRunning)" /SD IDOK
        SetErrorLevel 2
        Abort
      ${EndIf}
      !insertmacro InstallerLogLine fv_mutex_squatted "Имя мьютекса $InstallerMutexName занято чужим процессом (владелец не Administrators/SYSTEM/текущий пользователь), пробуем запасное имя"
      System::Call 'kernel32::CloseHandle(p $1)'
      StrCpy $InstallerMutexHandle 0
    ${ElseIf} $0 == 5
      !insertmacro InstallerLogLine fv_mutex_squatted_2 "Имя мьютекса $InstallerMutexName недоступно (ERROR_ACCESS_DENIED, чужой DACL), пробуем запасное имя"
    ${Else}
      !insertmacro InstallerLogLine fv_mutex_fail "Отказ установщика: mutex не создан, код $0, handle $1, exit 2"
      MessageBox MB_OK|MB_ICONSTOP "$(MsgSetupMutexFail)" /SD IDOK
      SetErrorLevel 2
      Abort
    ${EndIf}
    IntOp $InstallerMutexTry $InstallerMutexTry + 1
    ${If} $InstallerMutexTry > 7
      !insertmacro InstallerLogLine fv_mutex_squatted_all "Отказ установщика: все имена мьютекса заняты чужими процессами, exit 2"
      MessageBox MB_OK|MB_ICONSTOP "$(MsgSetupMutexSquatted)" /SD IDOK
      SetErrorLevel 2
      Abort
    ${EndIf}
  ${Loop}
!macroend

Function .onInit
  !insertmacro AcquireInstallerMutex
  StrCpy $PrevFound 0
  StrCpy $PrevRegisteredDir ""
  StrCpy $PrevRegisteredSource ""
  StrCpy $SafeDirAclMode 0
  StrCpy $PrevDirSource ""
  StrCpy $TrustedPrevSource ""
  StrCpy $InstDirNeedsHarden 0
  ; ПDIFFA5-230: явный /D=путь (последний параметр, без кавычек — так
  ; требует NSIS) уже записан NSIS в $INSTDIR до .onInit. Раньше
  ; TryPrevDir перезаписывал его папкой из реестра и /D= игнорировался.
  ; Сохраняем и восстанавливаем после поиска прежней установки (поиск
  ; нужен для downgrade-проверки маркера/реестра, а не для выбора папки).
  StrCpy $CmdInstDir $INSTDIR
  StrCpy $CmdInstDirExplicit 0
  ${GetParameters} $R0
  ClearErrors
  ${GetOptions} $R0 "/D=" $R1
  ${IfNot} ${Errors}
    StrCpy $CmdInstDirExplicit 1
  ${EndIf}
  ${If} $CmdInstDir != "$PROGRAMFILES64\${APPNAME}"
    StrCpy $CmdInstDirExplicit 1
  ${EndIf}
  StrCpy $OtaUpdated 0
  StrCpy $DesktopShortcut 1
  StrCpy $LangChosen 0
  StrCpy $OtaForceRun 0
  StrCpy $AppLaunched 0
  StrCpy $RelaunchFailed 0
  StrCpy $PrevRelaunchDir ""
  StrCpy $PrevRelaunchSource ""
  StrCpy $PrevInstallLocationSource ""
  StrCpy $PrevRelaunchOk 0
  StrCpy $PrevStartShortcutPerUser 0
  StrCpy $PrevStartShortcutAll 0 ; ПAM234 снимок «Пуск» до секции — отсутствие, не воскрешение при откате
  StrCpy $PrevStartShortcutArgsPerUser ""
  StrCpy $PrevStartUninstallAll 0
  StrCpy $PrevStartUninstallPerUser 0
  StrCpy $PrevStartFolderAll 0
  StrCpy $PrevStartFolderPerUser 0
  StrCpy $ForeignStartPerUser 0
  ; ПBI14-230: OTA-аргументы electron-builder конвенции: main.js спавнит
  ; Setup с --updated --force-run и закрывается — установщик обязан
  ; ставиться тихо и гарантированно перезапускать приложение, а не
  ; открывать полный мастер поверх закрытого приложения.
  ${GetParameters} $R0
  ClearErrors
  ${GetOptions} $R0 "--updated" $R1
  ${IfNot} ${Errors}
    StrCpy $OtaUpdated 1
    SetSilent silent
  ${EndIf}
  ClearErrors
  ${GetOptions} $R0 "--force-run" $R1
  ${IfNot} ${Errors}
    StrCpy $OtaForceRun 1
  ${EndIf}
  StrCpy $UpdateAttemptId ""
  StrCpy $UpdateAttemptValid 0
  StrCpy $UpdateMarkerDirReady 0
  ClearErrors
  ${GetOptions} $R0 "--blitz-update-attempt=" $UpdateAttemptId
  ${IfNot} ${Errors}
    Call ValidateUpdateAttemptId
    ${If} $UpdateAttemptValid != 1
      StrCpy $UpdateAttemptId ""
    ${EndIf}
  ${EndIf}
  ${If} $OtaUpdated == 0
    StrCpy $UpdateAttemptId ""
    StrCpy $UpdateAttemptValid 0
  ${EndIf}
  ${If} $OtaUpdated == 0
    ; CW32-230: ручной Setup /S тоже тихий — LangDLL в silent не показываем.
    IfSilent langdll_skip
    ; Выбор языка (RU/EN) — вручную через LangDLL: макрос
    ; MUI_LANGDLL_DISPLAY нельзя вставить до MUI_LANGUAGE, а .onInit
    ; определён раньше страниц.
    ; ПEF-TOPA-230 (№130): LangDLL требует список языков в стеке:
    ; Push <lang id>, Push "<имя>" на каждый язык, затем Push A.
    ; Без списка диалог показывал пустой/первый язык, а отмена
    ; (Pop = "cancel") не проверялась — установка шла дальше.
    ; DH1629-KM08: сохранённый язык предвыбирается, диалог не спрашивает заново.
    ReadRegStr $LANGUAGE HKLM "${UNINST_KEY}" "InstallerLanguage"
    ; П23LG234: живой сохранённый язык из допустимого набора —
    ; диалог пропускается, берётся сохранённый (переустановка не
    ; спрашивает заново); диалог только при первой установке и
    ; при битом сохранённом значении.
    ${If} $LANGUAGE == 1049
    ${OrIf} $LANGUAGE == 1033
    ${OrIf} $LANGUAGE == 1058
      Goto langdll_skip
    ${EndIf}
    StrCpy $LANGUAGE 1049
    Push 1058 ; Ukrainian LCID (П29PS29-PS07)
    Push "Українська"
    Push 1033 ; English LCID (${LANG_ENGLISH} ещё не определён здесь)
    Push "English"
    Push 1049 ; Russian LCID
    Push "Русский"
    Push A
    LangDLL::LangDialog "Язык установщика / Installer language / Мова встановлювача" "Выберите язык / Please select a language / Виберіть мову"
    Pop $LANGUAGE
    StrCmp $LANGUAGE "cancel" 0 langdll_ok
    !insertmacro InstallerLogLine fv_lang_cancel "Отказ установщика: выбор языка отменён пользователем, exit 2"
    SetErrorLevel 2
    Abort
    langdll_ok:
    ; DH1629-KM08: язык в реестр НЕ пишем здесь — проверки отказа ниже
    ; (64-бит, понижение версии) не должны оставлять призрак и менять
    ; язык деинсталлятора прерванной установкой. Запись после проверок.
    StrCpy $LangChosen 1
    langdll_skip:
  ${EndIf}
  ${IfNot} ${RunningX64}
    !insertmacro InstallerLogLine fv_need64 "Отказ установщика: нужна 64-битная Windows, exit 2"
    MessageBox MB_OK|MB_ICONSTOP "$(MsgNeed64)" /SD IDOK
    Abort
  ${EndIf}
  ; ПDIFFA6-230: призрачные ключи HKCU/64-битного вида без живой
  ; установки (InstallLocation пуст или exe нет) убираются ДО
  ; downgrade-проверки: раньше устаревший DisplayVersion призрака
  ; навсегда блокировал установку, а чистка была только после swap.
  ; Живая старая установка (exe на месте) не трогается: её версия
  ; проверяется ниже, папка находится TryPrevDir, ключ чистит секция.
  !insertmacro GhostAliveCheck234 HKCU
  ${If} $GhostAlive234 == 0
    DeleteRegKey HKCU "${UNINST_KEY}"
  ${EndIf}
  ; ПE4-230: собственный куст установщика — HKLM default (32-битный)
  ; вид: призрак там (exe снесён вручную, DisplayVersion остался)
  ; раньше не чистился и навсегда блокировал установку как downgrade.
  ; Гард DisplayVersion: ключ только с InstallerLanguage от LangDLL
  ; выше — не призрак, язык установщика не сносим до секции.
  ReadRegStr $0 HKLM "${UNINST_KEY}" "InstallLocation"
  ReadRegStr $1 HKLM "${UNINST_KEY}" "DisplayVersion"
  ReadRegStr $2 HKLM "${UNINST_KEY}" "InstallerLanguage"
  !insertmacro GhostAliveCheck234 HKLM
  ${If} $1 != ""
  ${AndIf} $GhostAlive234 == 0
    DeleteRegKey HKLM "${UNINST_KEY}"
    ${If} $2 != ""
      WriteRegStr HKLM "${UNINST_KEY}" "InstallerLanguage" $2
    ${EndIf}
  ${EndIf}
  ${If} ${RunningX64}
    SetRegView 64
    !insertmacro GhostAliveCheck234 HKCU
    ${If} $GhostAlive234 == 0
      DeleteRegKey HKCU "${UNINST_KEY}"
    ${EndIf}
    !insertmacro GhostAliveCheck234 HKLM
    ${If} $GhostAlive234 == 0
      DeleteRegKey HKLM "${UNINST_KEY}"
    ${EndIf}
    SetRegView 32
  ${EndIf}
  ; ПBI20-230: downgrade поверх более новой версии запрещён (схема
  ; store/лицензии новее установщика) — DisplayVersion читается и
  ; сравнивается, а не только пишется.
  ; ПDH0529D16-VV01: зарегистрированная прежняя папка — до
  ; downgrade-проверок, чтобы Abort перезапускал именно её.
  StrCpy $TrustedPrevSource "HKLM" ; 2.3.1 ярус доверия прежней папки
  StrCpy $PrevRelaunchSource "HKLM"
  ReadRegStr $PrevRelaunchDir HKLM "${UNINST_KEY}" "InstallLocation"
  IfFileExists "$PrevRelaunchDir\${APPNAME}.exe" vv01_prev_dir_done 0
    StrCpy $TrustedPrevSource "HKCU" ; 2.3.1 ярус доверия прежней папки
    StrCpy $PrevRelaunchSource "HKCU"
    ReadRegStr $PrevRelaunchDir HKCU "${UNINST_KEY}" "InstallLocation"
    IfFileExists "$PrevRelaunchDir\${APPNAME}.exe" vv01_prev_dir_done 0
      StrCpy $PrevRelaunchDir ""
      StrCpy $PrevRelaunchSource ""
  vv01_prev_dir_done:
  ; DH2146D16-ZJF01: папка перезапуска из HKCU — только доверенная
  ; прежняя копия (IsSafeInstDir/ACL/маркер), не произвольный exe.
  ${If} $PrevRelaunchDir != ""
    StrCpy $0 $PrevRelaunchDir
    Call IsTrustedPrevDir
    ${If} $PrevTrusted == 1
      StrCpy $PrevRelaunchDir $0
    ${Else}
      StrCpy $PrevRelaunchDir ""
      StrCpy $PrevRelaunchSource ""
    ${EndIf}
  ${EndIf}
  ReadRegStr $9 HKLM "${UNINST_KEY}" "DisplayVersion"
  Call CheckInstalledVersion
  ReadRegStr $9 HKCU "${UNINST_KEY}" "DisplayVersion"
  Call CheckInstalledVersion
  ${If} ${RunningX64}
    SetRegView 64
    ReadRegStr $9 HKLM "${UNINST_KEY}" "DisplayVersion"
    Call CheckInstalledVersion
    ReadRegStr $9 HKCU "${UNINST_KEY}" "DisplayVersion"
    Call CheckInstalledVersion
    SetRegView 32
  ${EndIf}
  ; DH1629-KM08: все проверки отказа .onInit пройдены — теперь язык
  ; пишется для MUI_UNGETLANGUAGE деинсталлятора.
  ${If} $LangChosen == 1
    WriteRegStr HKLM "${UNINST_KEY}" "InstallerLanguage" $LANGUAGE
  ${EndIf}
  ; 1) InstallLocation, HKLM then HKCU (default registry view — the same
  ;    view this installer writes to, so a previous install by this
  ;    installer is found here first).
  ReadRegStr $0 HKLM "${UNINST_KEY}" "InstallLocation"
  StrCpy $PrevDirSource "HKLM" ; 2.3.1 ярус доверия прежней папки
  Call TryPrevDir
  ReadRegStr $0 HKCU "${UNINST_KEY}" "InstallLocation"
  StrCpy $PrevDirSource "HKCU" ; 2.3.1 ярус доверия прежней папки
  Call TryPrevDir
  ; 2) Fallback: derive the folder from UninstallString
  ;    ("<dir>\Uninstall.exe" -> "<dir>"), HKLM then HKCU.
  ReadRegStr $0 HKLM "${UNINST_KEY}" "UninstallString"
  StrCpy $PrevDirSource "HKLM" ; 2.3.1 ярус доверия прежней папки
  ${If} $0 != ""
    ; ПБК4-230: UninstallString теперь в кавычках — снять их перед GetParent.
    Call UnquoteUninstallString232
    ${GetParent} "$0" $0
    Call TryPrevDir
  ${EndIf}
  ReadRegStr $0 HKCU "${UNINST_KEY}" "UninstallString"
  StrCpy $PrevDirSource "HKCU" ; 2.3.1 ярус доверия прежней папки
  ${If} $0 != ""
    ; ПБК4-230: UninstallString теперь в кавычках — снять их перед GetParent.
    Call UnquoteUninstallString232
    ${GetParent} "$0" $0
    Call TryPrevDir
  ${EndIf}
  ; 3) Same keys in the 64-bit registry view (covers an install written
  ;    by a 64-bit-view writer, e.g. a future installer or a manual entry).
  ${If} ${RunningX64}
    SetRegView 64
    ReadRegStr $0 HKLM "${UNINST_KEY}" "InstallLocation"
    StrCpy $PrevDirSource "HKLM" ; 2.3.1 ярус доверия прежней папки
    Call TryPrevDir
    ; HY04: HKCU вид 64 тоже ищется — иначе старая копия осиротеет
    ; без ARP после чистки призраков в секции.
    ReadRegStr $0 HKCU "${UNINST_KEY}" "InstallLocation"
    StrCpy $PrevDirSource "HKCU" ; 2.3.1 ярус доверия прежней папки
    Call TryPrevDir
    ReadRegStr $0 HKLM "${UNINST_KEY}" "UninstallString"
    StrCpy $PrevDirSource "HKLM" ; 2.3.1 ярус доверия прежней папки
    ${If} $0 != ""
      ; ПБК4-230: UninstallString теперь в кавычках — снять их перед GetParent.
    Call UnquoteUninstallString232
    ${GetParent} "$0" $0
      Call TryPrevDir
    ${EndIf}
    ReadRegStr $0 HKCU "${UNINST_KEY}" "UninstallString"
    StrCpy $PrevDirSource "HKCU" ; 2.3.1 ярус доверия прежней папки
    ${If} $0 != ""
      Call UnquoteUninstallString232
      ${GetParent} "$0" $0
      Call TryPrevDir
    ${EndIf}
    SetRegView 32
  ${EndIf}
  ; If nothing was found, $INSTDIR stays at the default
  ; ($PROGRAMFILES\Blitz Stats) and $PrevFound stays 0.
  ; ПDIFFA5-230: явный /D= побеждает папку из реестра; страница каталога
  ; при этом не пропускается (PrevFound сброшен), секция проверит папку
  ; тем же IsSafeInstDir/маркером, что и ручной выбор.
  ${If} $CmdInstDirExplicit == 1
    StrCpy $INSTDIR $CmdInstDir
    StrCpy $PrevFound 0
  ${EndIf}
  ; Тихий переезд: страж до страниц и секции (вторая линия — секция).
  Call GuardSilentMove
  ; П25DF-RL01: снимок прежнего ярлыка и прежней версии — в .onInit ДО
  ; страниц: предвыбор страницы по прежнему состоянию, а не всегда «вкл»;
  ; OTA/тихая установка (страница не показана) сохраняют этот предвыбор,
  ; ручная переустановка — выбор пользователя со страницы. Секция Install
  ; выбор больше не затирает прежним значением.
  StrCpy $PrevDesktopShortcut 0
  ; П23SC234 владение ярлыком — по цели, не по имени: ручной ярлык
  ; на переносную копию прежним не считается и галочку не предвыбирает.
  SetShellVarContext all
  ${If} ${FileExists} "$DESKTOP\${APPNAME}.lnk"
    StrCpy $R9 "$DESKTOP\${APPNAME}.lnk"
    Call ReadShortcutArgs
    ${If} $ShortcutTargetOk == 1
      StrCpy $PrevDesktopShortcut 1
    ${EndIf}
  ${EndIf}
  SetShellVarContext current
  ${If} ${FileExists} "$DESKTOP\${APPNAME}.lnk"
    StrCpy $R9 "$DESKTOP\${APPNAME}.lnk"
    Call ReadShortcutArgs
    ${If} $ShortcutTargetOk == 1
      StrCpy $PrevDesktopShortcut 1
    ${EndIf}
  ${EndIf}
  SetShellVarContext all
  ReadRegStr $9 HKLM "${UNINST_KEY}" "DisplayVersion"
  ${If} $9 == ""
    ReadRegStr $9 HKCU "${UNINST_KEY}" "DisplayVersion"
  ${EndIf}
  ${If} $9 == ""
  ${AndIf} ${RunningX64}
    SetRegView 64
    ReadRegStr $9 HKLM "${UNINST_KEY}" "DisplayVersion"
    ${If} $9 == ""
      ReadRegStr $9 HKCU "${UNINST_KEY}" "DisplayVersion"
    ${EndIf}
    SetRegView 32
  ${EndIf}
  ${If} $9 != ""
    ${If} $PrevDesktopShortcut == 1
      StrCpy $DesktopShortcut 1
    ${Else}
      StrCpy $DesktopShortcut 0
    ${EndIf}
  ${EndIf}
  !insertmacro InstallerLogLine fv_oninit_done "Подготовка установщика завершена (.onInit): INSTDIR=$INSTDIR, PrevFound=$PrevFound, admin=$InstallerAdmin"
FunctionEnd

; ПSKILL2-230: деинсталлятор берёт тот же mutex, что установщик
; (макрос выше): параллельные install/uninstall не разрушают папку.
Function SkipDirPage
  ${If} $PrevFound == 1
    Abort
  ${EndIf}
FunctionEnd

Function un.onInit
  !insertmacro AcquireInstallerMutex
  ; ПEF-TOPA-230 (№130): деинсталлятор на языке установки, а не
  ; всегда RU: язык читается из реестра (MUI_LANGDLL_REGISTRY_*).
  !insertmacro MUI_UNGETLANGUAGE
FunctionEnd
LangString MsgFinishRun ${LANG_RUSSIAN} "Запустить Blitz Stats"
LangString MsgNoSpace ${LANG_RUSSIAN} "Не хватает свободного места на диске установки: нужно около 363 МБ под промежуточную копию. Освободите место и запустите установщик снова."
LangString MsgNoSpace ${LANG_ENGLISH} "Not enough free space on the install drive: about 363 MB is needed for the staging copy. Free up space and run setup again."
LangString MsgNoSpace ${LANG_UKRAINIAN} "Не вистачає вільного місця на диску встановлення: потрібно близько 363 МБ під проміжну копію. Звільніть місце і запустіть встановлювач знову."
LangString MsgFinishRun ${LANG_ENGLISH} "Run Blitz Stats"
LangString MsgFinishRun ${LANG_UKRAINIAN} "Запустити Blitz Stats" ; П29PS29-PS07
LangString MsgReplayDesc ${LANG_RUSSIAN} "Реплей боя World of Tanks Blitz"
LangString MsgReplayDesc ${LANG_ENGLISH} "World of Tanks Blitz battle replay"
LangString MsgReplayDesc ${LANG_UKRAINIAN} "Реплей бою World of Tanks Blitz"
LangString MsgLicenseDesc ${LANG_RUSSIAN} "Резервная копия лицензии Blitz Stats"
LangString MsgLicenseDesc ${LANG_ENGLISH} "Blitz Stats licence backup"
LangString MsgLicenseDesc ${LANG_UKRAINIAN} "Резервна копія ліцензії Blitz Stats"
LangString MsgAppDesc ${LANG_RUSSIAN} "Статистика World of Tanks Blitz"
LangString MsgAppDesc ${LANG_ENGLISH} "World of Tanks Blitz statistics"
LangString MsgAppDesc ${LANG_UKRAINIAN} "Статистика World of Tanks Blitz"
LangString MsgProtocolDesc ${LANG_RUSSIAN} "URL:Протокол Blitz Stats"
LangString MsgProtocolDesc ${LANG_ENGLISH} "URL:Blitz Stats protocol"
LangString MsgProtocolDesc ${LANG_UKRAINIAN} "URL:Протокол Blitz Stats"
LangString MsgSafeDir ${LANG_RUSSIAN} "Недопустимая папка установки: $INSTDIR (причина: $SafeDirReason). Выберите папку не в корне диска и не в профиле пользователя, без junction/симлинков и недопустимых имён Windows (запрещённые и управляющие символы, второе двоеточие, зарезервированные имена устройств CON/PRN/AUX/NUL/COM1-COM9/LPT1-LPT9/COM¹-COM³/LPT¹-LPT³, точка или пробел в конце имени папки), Диск должен существовать и быть записываемым локальным томом: несуществующий, сетевой и read-only диски недопустимы, subst-диск проверяется по реальному пути. Папка длиннее 141 символа допустима только при включённых длинных путях Windows. Например C:\\Program Files\\Blitz Stats или E:\\Blitz-Stats."
LangString MsgSafeDir ${LANG_ENGLISH} "Invalid install folder: $INSTDIR (reason: $SafeDirReason). Choose a folder that is not a drive root or a user profile and has no junctions/symlinks and no invalid Windows names (forbidden and control characters, a second colon, reserved device names CON/PRN/AUX/NUL/COM1-COM9/LPT1-LPT9/COM¹-COM³/LPT¹-LPT³, a trailing dot or space in a folder name), The drive must exist and be a writable local volume: nonexistent, network and read-only drives are not allowed, a subst drive is checked by its real path. A folder longer than 141 characters is allowed only with Windows long paths enabled. For example C:\\Program Files\\Blitz Stats or E:\\Blitz-Stats."
LangString MsgSafeDir ${LANG_UKRAINIAN} "Неприпустима папка встановлення: $INSTDIR (причина: $SafeDirReason). Виберіть папку не в корені диска і не в профілі користувача, без junction/симлінків і неприпустимих імен Windows (заборонені та керуючі символи, друга двокрапка, зарезервовані імена пристроїв CON/PRN/AUX/NUL/COM1-COM9/LPT1-LPT9/COM¹-COM³/LPT¹-LPT³, крапка або пробіл у кінці імені папки), Диск має існувати і бути записуваним локальним томом: неіснуючий, мережевий і read-only диски неприпустимі, subst-диск перевіряється за реальним шляхом. Папка довша за 141 символ допустима лише за увімкнених довгих шляхів Windows. Наприклад C:\\Program Files\\Blitz Stats або E:\\Blitz-Stats." ; П29PS29-PS07
LangString MsgSilentMoveRefused ${LANG_RUSSIAN} "Обновление остановлено: прежняя версия Blitz Stats зарегистрирована в папке $PrevRegisteredDir, но установщик не может доверять этой папке, а молча переносить установку в $INSTDIR без вашего согласия нельзя. Прежняя версия не тронута. Запустите установщик вручную и выберите папку сами."
LangString MsgSilentMoveRefused ${LANG_ENGLISH} "Update stopped: the previous Blitz Stats version is registered in $PrevRegisteredDir, but setup cannot trust that folder, and silently moving the installation to $INSTDIR without your consent is not allowed. The previous version is untouched. Run setup manually and choose the folder yourself."
LangString MsgSilentMoveRefused ${LANG_UKRAINIAN} "Оновлення зупинено: попередня версія Blitz Stats зареєстрована в папці $PrevRegisteredDir, але встановлювач не може довіряти цій папці, а мовчки переносити встановлення в $INSTDIR без вашої згоди не можна. Попередню версію не зачеплено. Запустіть встановлювач вручну і виберіть папку самі."
LangString MsgDirTop ${LANG_RUSSIAN} "Выберите папку установки. Можно на любом диске, например E:\\Blitz-Stats или E:\\Program Files\\Blitz Stats: установщик сам защитит папку (владелец Administrators, обычным пользователям только чтение). Недопустимы: корень диска, папка профиля пользователя, junction/симлинк, системные папки, слишком длинные пути (папка длиннее 141 символа — только при включённых длинных путях Windows) и недопустимые имена Windows (запрещённые и управляющие символы, второе двоеточие, зарезервированные имена устройств, точка или пробел в конце имени папки) — несуществующий, сетевой и read-only диски недопустимы, subst-диск проверяется по реальному пути — кнопка «Далее» останется неактивной, пока папка не станет допустимой. На диске установки нужно около 363 МБ свободного места под промежуточную копию: при нехватке свободного места кнопка «Далее» тоже неактивна."
LangString MsgDirTop ${LANG_ENGLISH} "Choose the install folder. Any drive is allowed, for example E:\\Blitz-Stats or E:\\Program Files\\Blitz Stats: setup will protect the folder itself (owner Administrators, standard users read-only). Not allowed: a drive root, a user-profile folder, junctions/symlinks, system folders, over-long paths (a folder longer than 141 characters needs Windows long paths enabled) and invalid Windows names (forbidden and control characters, a second colon, reserved device names, a trailing dot or space in a folder name) — nonexistent, network and read-only drives are not allowed, a subst drive is checked by its real path — Next stays disabled until the folder is valid. About 363 MB of free space is needed on the install drive for the staging copy: with not enough free space, Next stays disabled too."
LangString MsgDirTop ${LANG_UKRAINIAN} "Виберіть папку встановлення. Можна на будь-якому диску, наприклад E:\\Blitz-Stats або E:\\Program Files\\Blitz Stats: встановлювач сам захистить папку (власник Administrators, звичайним користувачам лише читання). Неприпустимі: корінь диска, папка профілю користувача, junction/симлінк, системні папки, задовгі шляхи (папка довша за 141 символ — лише за увімкнених довгих шляхів Windows) та неприпустимі імена Windows (заборонені та керуючі символи, друга двокрапка, зарезервовані імена пристроїв, крапка або пробіл у кінці імені папки) — неіснуючий, мережевий і read-only диски неприпустимі, subst-диск перевіряється за реальним шляхом — кнопка «Далі» лишиться неактивною, поки папка не стане допустимою. На диску встановлення потрібно близько 363 МБ вільного місця під проміжну копію: за нестачі вільного місця кнопка «Далі» теж неактивна."
LangString MsgHardenFailed ${LANG_RUSSIAN} "Не удалось защитить папку установки $INSTDIR (права доступа). Установка в эту папку остановлена, прежняя версия не тронута. Папку менять не нужно: пришлите лог установщика из папки %TEMP% разработчику, прежняя папка установки сохранена."
LangString MsgHardenFailed ${LANG_ENGLISH} "Could not protect the install folder $INSTDIR (access rights). Installation into this folder was stopped, the previous version is untouched. You do not need to choose another folder: send the installer log from the %TEMP% folder to the developer; your previous install folder is kept."
LangString MsgHardenFailed ${LANG_UKRAINIAN} "Не вдалося захистити папку встановлення $INSTDIR (права доступу). Встановлення в цю папку зупинено, попередню версію не зачеплено. Папку змінювати не потрібно: надішліть лог встановлювача з папки %TEMP% розробнику, попередню папку встановлення збережено."
LangString MsgDesktopShortcutLabel ${LANG_RUSSIAN} "Ярлык на рабочем столе: приложение также доступно из меню «Пуск» и трея. Снимите галочку, если ярлык не нужен — обновление его не вернёт."
LangString MsgDesktopShortcutLabel ${LANG_ENGLISH} "Desktop shortcut: the app is also available from the Start menu and tray. Uncheck if you do not need the shortcut — updates will not restore it."
LangString MsgDesktopShortcutLabel ${LANG_UKRAINIAN} "Ярлик на робочому столі: застосунок також доступний із меню «Пуск» і трея. Зніміть позначку, якщо ярлик не потрібен — оновлення його не поверне."
LangString MsgDesktopShortcutCheck ${LANG_RUSSIAN} "Создать ярлык рабочего стола"
LangString MsgDesktopShortcutCheck ${LANG_ENGLISH} "Create desktop shortcut"
LangString MsgDesktopShortcutCheck ${LANG_UKRAINIAN} "Створити ярлик робочого столу"
LangString MsgForeignDir ${LANG_RUSSIAN} "Папка $INSTDIR не пуста и не является установкой Blitz Stats. Выберите пустую папку, чтобы чужие файлы не были затронуты."
LangString MsgForeignDir ${LANG_ENGLISH} "Folder $INSTDIR is not empty and is not a Blitz Stats installation. Choose an empty folder so foreign files are not touched."
LangString MsgForeignDir ${LANG_UKRAINIAN} "Папка $INSTDIR не порожня і не є встановленням Blitz Stats. Виберіть порожню папку, щоб чужі файли не було зачеплено." ; П29PS29-PS07
LangString MsgRunning ${LANG_RUSSIAN} "Blitz Stats запущен. Закройте приложение и нажмите «Повторить»."
LangString MsgRunning ${LANG_ENGLISH} "Blitz Stats is running. Close the app and click Retry."
LangString MsgRunning ${LANG_UKRAINIAN} "Blitz Stats запущено. Закрийте застосунок і натисніть «Повторити»." ; П29PS29-PS07
LangString MsgCopyFailed ${LANG_RUSSIAN} "Копирование файлов не удалось (нет места или файл занят). Установка отменена, прежняя версия не зарегистрирована как обновлённая."
LangString MsgCopyFailed ${LANG_ENGLISH} "Copying files failed (disk full or file locked). Install cancelled."
LangString MsgCopyFailed ${LANG_UKRAINIAN} "Копіювання файлів не вдалося (немає місця або файл зайнятий). Встановлення скасовано, попередню версію не зареєстровано як оновлену." ; П29PS29-PS07
LangString MsgVersionMismatch ${LANG_RUSSIAN} "Версия файлов приложения не совпадает с версией установщика (${VERSION}). Установка отменена."
LangString MsgVersionMismatch ${LANG_ENGLISH} "App files version does not match installer version (${VERSION}). Install cancelled."
LangString MsgVersionMismatch ${LANG_UKRAINIAN} "Версія файлів застосунку не збігається з версією встановлювача (${VERSION}). Встановлення скасовано." ; П29PS29-PS07
; FH06: все пользовательские сообщения и ярлык удаления — по языку MUI.
LangString MsgUninstallLnk ${LANG_RUSSIAN} "Удалить ${APPNAME}"
LangString MsgUninstallLnk ${LANG_ENGLISH} "Uninstall ${APPNAME}"
LangString MsgUninstallLnk ${LANG_UKRAINIAN} "Видалити ${APPNAME}" ; П29PS29-PS07
LangString MsgStagingForeign ${LANG_RUSSIAN} "Папка $StagingDir уже существует и не является staging Blitz Stats. Установка отменена."
LangString MsgStagingForeign ${LANG_ENGLISH} "Folder $StagingDir already exists and is not a Blitz Stats staging folder. Install cancelled."
LangString MsgStagingForeign ${LANG_UKRAINIAN} "Папка $StagingDir вже існує і не є staging Blitz Stats. Встановлення скасовано." ; П29PS29-PS07
LangString MsgBackupLeft ${LANG_RUSSIAN} "В папке $BackupDir остались файлы прежней установки, которые не удалось вернуть автоматически. Установка отменена, файлы сохранены в $BackupDir."
LangString MsgBackupLeft ${LANG_ENGLISH} "Folder $BackupDir still contains files from the previous install that could not be restored automatically. Install cancelled, files kept in $BackupDir."
LangString MsgBackupLeft ${LANG_UKRAINIAN} "У папці $BackupDir залишилися файли попереднього встановлення, які не вдалося повернути автоматично. Встановлення скасовано, файли збережено в $BackupDir." ; П29PS29-PS07
LangString MsgBackupForeign ${LANG_RUSSIAN} "Папка $BackupDir уже существует и не является backup Blitz Stats. Установка отменена."
LangString MsgBackupForeign ${LANG_ENGLISH} "Folder $BackupDir already exists and is not a Blitz Stats backup folder. Install cancelled."
LangString MsgBackupForeign ${LANG_UKRAINIAN} "Папка $BackupDir вже існує і не є backup Blitz Stats. Встановлення скасовано." ; П29PS29-PS07
; Честный откат: сообщение называет, где прежняя версия и что делать,
; поименно на каждом пути (swap, восстановление backup, RollbackSwap).
LangString MsgPrevRestored ${LANG_RUSSIAN} "Установка не завершена. Прежняя версия возвращена в папку $INSTDIR."
LangString MsgPrevRestored ${LANG_ENGLISH} "The installation did not finish. The previous version has been restored into $INSTDIR."
LangString MsgPrevRestored ${LANG_UKRAINIAN} "Встановлення не завершено. Попередню версію повернено до папки $INSTDIR."
LangString MsgSwapRollbackBackupKept ${LANG_RUSSIAN} "Обновление не завершено: новую папку не удалось поставить на место, а прежнюю версию не удалось вернуть автоматически. Прежняя версия целиком сохранена в папке $BackupDir; папки установки $INSTDIR сейчас нет. Не удаляйте $BackupDir. Запустите установщик ещё раз: он сначала вернёт прежнюю версию в $INSTDIR."
LangString MsgSwapRollbackBackupKept ${LANG_ENGLISH} "The update did not finish: the new folder could not be put in place, and the previous version could not be restored automatically. The previous version is kept whole in $BackupDir; the install folder $INSTDIR does not exist right now. Do not delete $BackupDir. Run setup again: it will first restore the previous version into $INSTDIR."
LangString MsgSwapRollbackBackupKept ${LANG_UKRAINIAN} "Оновлення не завершено: нову папку не вдалося поставити на місце, а попередню версію не вдалося повернути автоматично. Попередню версію цілком збережено в папці $BackupDir; папки встановлення $INSTDIR зараз немає. Не видаляйте $BackupDir. Запустіть встановлювач ще раз: він спочатку поверне попередню версію до $INSTDIR."
LangString MsgBackupRestoreFailed ${LANG_RUSSIAN} "Прежнюю версию не удалось вернуть из папки $BackupDir в $INSTDIR. Прежняя версия целиком сохранена в $BackupDir, не удаляйте эту папку. Закройте программы, которые могут держать её файлы, и запустите установщик ещё раз: он повторит восстановление прежней версии."
LangString MsgBackupRestoreFailed ${LANG_ENGLISH} "The previous version could not be restored from $BackupDir into $INSTDIR. The previous version is kept whole in $BackupDir; do not delete that folder. Close programs that may hold its files and run setup again: it will retry restoring the previous version."
LangString MsgBackupRestoreFailed ${LANG_UKRAINIAN} "Попередню версію не вдалося повернути з папки $BackupDir до $INSTDIR. Попередню версію цілком збережено в $BackupDir, не видаляйте цю папку. Закрийте програми, які можуть тримати її файли, і запустіть встановлювач ще раз: він повторить відновлення попередньої версії."
LangString MsgBackupRestoreBlocked ${LANG_RUSSIAN} "Прежнюю версию не удалось вернуть из папки $BackupDir: мешает существующая папка $INSTDIR — она не пуста и не доказано наша неполная установка, поэтому установщик её не трогает. Прежняя версия целиком сохранена в $BackupDir, не удаляйте эту папку. Переименуйте или удалите папку $INSTDIR вручную и запустите установщик ещё раз: он вернёт прежнюю версию."
LangString MsgBackupRestoreBlocked ${LANG_ENGLISH} "The previous version could not be restored from $BackupDir: the existing folder $INSTDIR is in the way — it is not empty and not a proven incomplete Blitz Stats install, so setup does not touch it. The previous version is kept whole in $BackupDir; do not delete that folder. Rename or delete the folder $INSTDIR manually and run setup again: it will restore the previous version."
LangString MsgBackupRestoreBlocked ${LANG_UKRAINIAN} "Попередню версію не вдалося повернути з папки $BackupDir: заважає існуюча папка $INSTDIR — вона не порожня і не доведено наша неповна установка, тому встановлювач її не чіпає. Попередню версію цілком збережено в $BackupDir, не видаляйте цю папку. Перейменуйте або видаліть папку $INSTDIR вручну і запустіть встановлювач ще раз: він поверне попередню версію."
LangString MsgSwapFailedPrevKept ${LANG_RUSSIAN} "Установка не завершена: не удалось начать замену папки установки. Прежняя версия сохранена в папке $INSTDIR и не перемещалась. Запустите установщик ещё раз."
LangString MsgSwapFailedPrevKept ${LANG_ENGLISH} "The installation did not finish: replacing the install folder could not be started. The previous version is kept in $INSTDIR and was not moved. Run setup again."
LangString MsgSwapFailedPrevKept ${LANG_UKRAINIAN} "Встановлення не завершено: не вдалося розпочати заміну папки встановлення. Попередню версію збережено в папці $INSTDIR, її не переміщували. Запустіть встановлювач ще раз."
LangString MsgSwapFailedFresh ${LANG_RUSSIAN} "Установка не завершена: не удалось создать папку установки $INSTDIR. Запустите установщик ещё раз."
LangString MsgSwapFailedFresh ${LANG_ENGLISH} "The installation did not finish: the install folder $INSTDIR could not be created. Run setup again."
LangString MsgSwapFailedFresh ${LANG_UKRAINIAN} "Встановлення не завершено: не вдалося створити папку встановлення $INSTDIR. Запустіть встановлювач ще раз."
LangString MsgRollbackBackupKept ${LANG_RUSSIAN} "Установка не завершена. Прежняя версия сохранена в папке $BackupDir, а в $INSTDIR осталась незавершённая новая версия. Не удаляйте $BackupDir вручную. Повторный запуск установщика завершит установку."
LangString MsgRollbackBackupKept ${LANG_ENGLISH} "The installation did not finish. The previous version is kept in $BackupDir, and $INSTDIR still holds the unfinished new version. Do not delete $BackupDir manually. Running setup again will finish the installation."
LangString MsgRollbackBackupKept ${LANG_UKRAINIAN} "Встановлення не завершено. Попередню версію збережено в папці $BackupDir, а в $INSTDIR лишилася незавершена нова версія. Не видаляйте $BackupDir вручну. Повторний запуск встановлювача завершить встановлення."
LangString MsgRollbackNoBackup ${LANG_RUSSIAN} "Установка не завершена, незавершённая папка $INSTDIR удалена."
LangString MsgRollbackNoBackup ${LANG_ENGLISH} "The installation did not finish; the unfinished folder $INSTDIR has been removed."
LangString MsgRollbackNoBackup ${LANG_UKRAINIAN} "Встановлення не завершено, незавершену папку $INSTDIR видалено."
LangString MsgRollbackFailed ${LANG_RUSSIAN} "Установка не завершена, и откат тоже не удался. Папки оставлены как есть: $INSTDIR, $StagingDir и $BackupDir. Если папка $BackupDir существует, прежняя версия находится в ней. Не удаляйте эти папки и не запускайте установщик повторно: пришлите лог установщика из папки %TEMP% разработчику."
LangString MsgRollbackFailed ${LANG_ENGLISH} "The installation did not finish, and the rollback failed too. The folders are left as they are: $INSTDIR, $StagingDir and $BackupDir. If $BackupDir exists, the previous version is in it. Do not delete these folders and do not run setup again: send the installer log from the %TEMP% folder to the developer."
LangString MsgRollbackFailed ${LANG_UKRAINIAN} "Встановлення не завершено, і відкат також не вдався. Папки залишено як є: $INSTDIR, $StagingDir і $BackupDir. Якщо папка $BackupDir існує, попередня версія перебуває в ній. Не видаляйте ці папки і не запускайте встановлювач повторно: надішліть лог встановлювача з папки %TEMP% розробнику."
LangString MsgBadUninstallDir ${LANG_RUSSIAN} "Недопустимая папка удаления: $INSTDIR"
LangString MsgBadUninstallDir ${LANG_ENGLISH} "Invalid uninstall folder: $INSTDIR"
LangString MsgBadUninstallDir ${LANG_UKRAINIAN} "Неприпустима папка видалення: $INSTDIR" ; П29PS29-PS07
LangString MsgNoMarker ${LANG_RUSSIAN} "В папке $INSTDIR нет маркера установки Blitz Stats — удаление отменено."
LangString MsgNoMarker ${LANG_ENGLISH} "Folder $INSTDIR has no Blitz Stats install marker — uninstall cancelled."
LangString MsgNoMarker ${LANG_UKRAINIAN} "У папці $INSTDIR немає маркера встановлення Blitz Stats — видалення скасовано." ; П29PS29-PS07
LangString MsgNotFullyRemoved ${LANG_RUSSIAN} "Папка $INSTDIR не удалена полностью (в ней остались файлы). Удалите её вручную, если она не нужна."
LangString MsgNotFullyRemoved ${LANG_ENGLISH} "Folder $INSTDIR was not fully removed (files remain). Delete it manually if you no longer need it."
LangString MsgNotFullyRemoved ${LANG_UKRAINIAN} "Папку $INSTDIR не видалено повністю (у ній залишилися файли). Видаліть її вручну, якщо вона не потрібна." ; П29PS29-PS07
LangString MsgPendingDeleteReboot ${LANG_RUSSIAN} "Установка остановлена: для папки $INSTDIR в системе запланировано удаление файлов при перезагрузке, и установщик не смог безопасно убрать эти записи. Перезагрузите компьютер и запустите установщик ещё раз: прежняя версия не тронута, папку менять не нужно."
LangString MsgPendingDeleteReboot ${LANG_ENGLISH} "Setup stopped: file deletions for folder $INSTDIR are scheduled at reboot, and setup could not safely remove those entries. Restart the computer and run setup again: the previous version is untouched and you do not need to choose another folder."
LangString MsgPendingDeleteReboot ${LANG_UKRAINIAN} "Встановлення зупинено: для папки $INSTDIR у системі заплановано видалення файлів при перезавантаженні, і встановлювач не зміг безпечно прибрати ці записи. Перезавантажте комп’ютер і запустіть встановлювач ще раз: попередню версію не зачеплено, папку змінювати не потрібно."
LangString MsgNotFullyRemovedReboot ${LANG_RUSSIAN} "Папка $INSTDIR будет удалена полностью при перезагрузке компьютера: занятые файлы уже запланированы на удаление. Перезагрузите компьютер, самим ничего удалять не нужно."
LangString MsgNotFullyRemovedReboot ${LANG_ENGLISH} "Folder $INSTDIR will be fully removed when the computer restarts: the locked files are already scheduled for deletion. Restart the computer; nothing needs to be deleted by hand."
LangString MsgNotFullyRemovedReboot ${LANG_UKRAINIAN} "Папку $INSTDIR буде видалено повністю при перезавантаженні комп’ютера: зайняті файли вже заплановано на видалення. Перезавантажте комп’ютер, нічого прибирати самому не потрібно."
LangString MsgDeleteBackup ${LANG_RUSSIAN} "Удалить также резервную копию прежней версии $BackupDir? В ней могут быть файлы, не возвращённые при обновлении."
LangString MsgDeleteBackup ${LANG_ENGLISH} "Also delete the backup of the previous version $BackupDir? It may contain files that were not restored during the update."
LangString MsgDeleteBackup ${LANG_UKRAINIAN} "Видалити також резервну копію попередньої версії $BackupDir? У ній можуть бути файли, не повернуті під час оновлення." ; П29PS29-PS07
LangString MsgDeleteData ${LANG_RUSSIAN} "Удалить также данные приложения (настройки, ключи, лицензия, история и логи) всех профилей Windows на этом компьютере (папки $APPDATA\${APPNAME} каждого пользователя)? Привязка ключа и использованный триал на сервере этим не сбрасываются: для переноса сначала деактивируйте ключ в приложении (вкладка «Лицензия»). Это действие нельзя отменить."
LangString MsgDeleteData ${LANG_ENGLISH} "Also delete app data (settings, keys, licence, history and logs) for all Windows user profiles on this computer (each user's $APPDATA\${APPNAME} folder)? This does not release the key seat or reset a used trial on the server: deactivate the key in the app first (License tab) to move it. This cannot be undone."
LangString MsgDeleteData ${LANG_UKRAINIAN} "Видалити також дані застосунку (налаштування, ключі, ліцензія, історія та логи) усіх профілів Windows на цьому комп’ютері (папки $APPDATA\${APPNAME} кожного користувача)? Прив’язка ключа та використаний тріал на сервері цим не скидаються: для перенесення спочатку деактивуйте ключ у застосунку (вкладка «Ліцензія»). Цю дію не можна скасувати." ; П29PS29-PS07
LangString MsgDowngrade ${LANG_RUSSIAN} "Уже установлена более новая версия Blitz Stats ($9). Установка ${VERSION} отменена."
LangString MsgDowngrade ${LANG_ENGLISH} "A newer version of Blitz Stats ($9) is already installed. Installing ${VERSION} was cancelled."
LangString MsgDowngrade ${LANG_UKRAINIAN} "Уже встановлено новішу версію Blitz Stats ($9). Встановлення ${VERSION} скасовано."
LangString MsgNeed64 ${LANG_RUSSIAN} "Blitz Stats требует 64-битную Windows."
LangString MsgNeed64 ${LANG_ENGLISH} "Blitz Stats requires 64-bit Windows."
LangString MsgNeed64 ${LANG_UKRAINIAN} "Blitz Stats потребує 64-бітну Windows."
LangString MsgSetupRunning ${LANG_RUSSIAN} "Blitz Stats уже устанавливается или удаляется. Дождитесь завершения и запустите снова. / Blitz Stats setup is already running. Wait for it to finish and try again. / Blitz Stats уже встановлюється або видаляється. Дочекайтеся завершення і запустіть знову."
LangString MsgSetupRunning ${LANG_ENGLISH} "Blitz Stats уже устанавливается или удаляется. Дождитесь завершения и запустите снова. / Blitz Stats setup is already running. Wait for it to finish and try again. / Blitz Stats уже встановлюється або видаляється. Дочекайтеся завершення і запустіть знову."
LangString MsgSetupRunning ${LANG_UKRAINIAN} "Blitz Stats уже устанавливается или удаляется. Дождитесь завершения и запустите снова. / Blitz Stats setup is already running. Wait for it to finish and try again. / Blitz Stats уже встановлюється або видаляється. Дочекайтеся завершення і запустіть знову."
LangString MsgSetupMutexFail ${LANG_RUSSIAN} "Не удалось проверить, что Blitz Stats не устанавливается в другой сессии (код $0). Установка остановлена, чтобы не повредить файлы. Запустите установщик ещё раз. / Could not verify that Blitz Stats setup is not running in another session (code $0). Setup was stopped to avoid corrupting files. Run setup again. / Не вдалося перевірити, що Blitz Stats не встановлюється в іншій сесії (код $0). Встановлення зупинено, щоб не пошкодити файли. Запустіть встановлювач ще раз."
LangString MsgSetupMutexFail ${LANG_ENGLISH} "Не удалось проверить, что Blitz Stats не устанавливается в другой сессии (код $0). Установка остановлена, чтобы не повредить файлы. Запустите установщик ещё раз. / Could not verify that Blitz Stats setup is not running in another session (code $0). Setup was stopped to avoid corrupting files. Run setup again. / Не вдалося перевірити, що Blitz Stats не встановлюється в іншій сесії (код $0). Встановлення зупинено, щоб не пошкодити файли. Запустіть встановлювач ще раз."
LangString MsgSetupMutexFail ${LANG_UKRAINIAN} "Не удалось проверить, что Blitz Stats не устанавливается в другой сессии (код $0). Установка остановлена, чтобы не повредить файлы. Запустите установщик ещё раз. / Could not verify that Blitz Stats setup is not running in another session (code $0). Setup was stopped to avoid corrupting files. Run setup again. / Не вдалося перевірити, що Blitz Stats не встановлюється в іншій сесії (код $0). Встановлення зупинено, щоб не пошкодити файли. Запустіть встановлювач ще раз."
LangString MsgSetupMutexSquatted ${LANG_RUSSIAN} "Установка остановлена: имя защиты от параллельной установки занято чужим процессом, а не установщиком Blitz Stats, и запасные имена тоже заняты. Закройте программу, которая держит это имя, или перезагрузите компьютер, затем запустите установщик снова. / Setup stopped: the single-instance guard name is held by a foreign process, not by Blitz Stats setup, and the fallback names are taken too. Close the program holding the name or restart the computer, then run setup again. / Встановлення зупинено: ім'я захисту від паралельного встановлення зайняте чужим процесом, а не встановлювачем Blitz Stats, і запасні імена теж зайняті. Закрийте програму, яка тримає це ім'я, або перезавантажте комп'ютер, потім запустіть встановлювач знову."
LangString MsgSetupMutexSquatted ${LANG_ENGLISH} "Установка остановлена: имя защиты от параллельной установки занято чужим процессом, а не установщиком Blitz Stats, и запасные имена тоже заняты. Закройте программу, которая держит это имя, или перезагрузите компьютер, затем запустите установщик снова. / Setup stopped: the single-instance guard name is held by a foreign process, not by Blitz Stats setup, and the fallback names are taken too. Close the program holding the name or restart the computer, then run setup again. / Встановлення зупинено: ім'я захисту від паралельного встановлення зайняте чужим процесом, а не встановлювачем Blitz Stats, і запасні імена теж зайняті. Закрийте програму, яка тримає це ім'я, або перезавантажте комп'ютер, потім запустіть встановлювач знову."
LangString MsgSetupMutexSquatted ${LANG_UKRAINIAN} "Установка остановлена: имя защиты от параллельной установки занято чужим процессом, а не установщиком Blitz Stats, и запасные имена тоже заняты. Закройте программу, которая держит это имя, или перезагрузите компьютер, затем запустите установщик снова. / Setup stopped: the single-instance guard name is held by a foreign process, not by Blitz Stats setup, and the fallback names are taken too. Close the program holding the name or restart the computer, then run setup again. / Встановлення зупинено: ім'я захисту від паралельного встановлення зайняте чужим процесом, а не встановлювачем Blitz Stats, і запасні імена теж зайняті. Закрийте програму, яка тримає це ім'я, або перезавантажте комп'ютер, потім запустіть встановлювач знову."

; CW04-230: откат swap'а: новая папка уезжает в staging и удаляется,
; backup прежней версии возвращается на место INSTDIR.
; ПDT3-230: каждый Rename проверяется IfErrors; реестр/ярлыки,
; записанные до отката, тоже откатываются: свежая установка не
; оставляет ghost-ARP/ярлыки на удалённый INSTDIR, обновление
; возвращает прежний DisplayVersion. Неудачный Rename backup'а не
; удаляет ни staging, ни backup (INSTDIR не теряется целиком).
; HY05: Run/протокол откатываются к snapshot'у до секции, а не
; остаются указывать на удалённый INSTDIR после rollback'а.

; DH2024-B3 + ПQC1333-232: значение Run/протокола/ассоциации наше для
; перезаписи только в двух состояниях поименно: команда ведёт именно
; в папку этой установки ($INSTDIR) либо exe по старому пути уже
; отсутствует (мёртвая запись, переезд с удалением старой папки).
; Живая копия в другой папке своей не признаётся: маркер установки и
; Uninstall.exe есть у каждой живой копии, и признание по ним уводило
; у первой копии ассоциации, протокол, App Paths и автозапуск при
; установке второй, а удаление второй снимало их целиком.
; VALUE в $R3 на входе (макрос портит $R3-$R9), результат OUTVAR 0/1.
!macro CheckRewriteOurs OUTVAR LABEL
  StrCpy ${OUTVAR} 0
  StrCpy $R4 $R3 1
  ${If} $R4 == '"'
    StrCpy $R3 $R3 "" 1
  ${EndIf}
  StrLen $R8 $R3
  StrCpy $R9 0
  ${LABEL}_scan:
    IntOp $R7 $R9 + 16
    ${If} $R7 > $R8
      Goto ${LABEL}_done
    ${EndIf}
    StrCpy $R6 $R3 16 $R9
    ${If} $R6 == "\Blitz Stats.exe"
      Goto ${LABEL}_found
    ${EndIf}
    IntOp $R9 $R9 + 1
    Goto ${LABEL}_scan
  ${LABEL}_found:
  IntOp $R7 $R9 + 16
  StrCpy $R5 $R3 $R7
  ${GetParent} "$R5" $R4
  ${If} $R4 == $INSTDIR
    StrCpy ${OUTVAR} 1
    Goto ${LABEL}_done
  ${EndIf}
  ; ПQC1333-232: живая копия в другой папке (exe на месте) — не наша,
  ; запись не перезаписывается; мёртвая запись (exe нет) — наша.
  IfFileExists "$R5" ${LABEL}_done 0
    StrCpy ${OUTVAR} 1
  ${LABEL}_done:
!macroend

; П28LE28-LE05: аргументы существующего значения Run сохраняются при
; перезаписи exe (как argsForWrite приложения: --hidden гарантирован,
; остальные аргументы пользователя не сбрасываются). Вход $0 — исходное
; значение, выход $RunArgsPreserved с ведущим пробелом. Портит $R1-$R9.
!macro ExtractRunArgs LABEL
  StrCpy $RunArgsPreserved " --hidden" ; DH0744D16-WY03 белый список как safeRunArgs приложения: только --hidden и --portable-exe=, флаги вида --remote-debugging-port=/--inspect/--proxy-server= не сохраняются
  StrCpy $RunExePreserved ""
  StrCpy $R3 $0
  StrLen $R8 $R3
  StrCpy $R9 0
  ${LABEL}_scan:
    IntOp $R7 $R9 + 16
    ${If} $R7 > $R8
      Goto ${LABEL}_done
    ${EndIf}
    StrCpy $R6 $R3 16 $R9
    ${If} $R6 == "\Blitz Stats.exe"
      Goto ${LABEL}_found
    ${EndIf}
    IntOp $R9 $R9 + 1
    Goto ${LABEL}_scan
  ${LABEL}_found:
  IntOp $R7 $R9 + 16
  StrCpy $RunExePreserved $R3 $R7
  StrCpy $R6 $RunExePreserved 1
  ${If} $R6 == '"'
    StrCpy $RunExePreserved $RunExePreserved "" 1
  ${EndIf}
  StrCpy $R5 $R3 "" $R7
  StrLen $R8 $R5
  StrCpy $R9 0
  ${LABEL}_pscan:
    IntOp $R7 $R9 + 15
    ${If} $R7 > $R8
      Goto ${LABEL}_done
    ${EndIf}
    StrCpy $R6 $R5 15 $R9
    ${If} $R6 == "--portable-exe="
      Goto ${LABEL}_pfound
    ${EndIf}
    IntOp $R9 $R9 + 1
    Goto ${LABEL}_pscan
  ${LABEL}_pfound:
  IntOp $R7 $R9 + 15
  StrCpy $R5 $R5 "" $R7
  StrCpy $R6 $R5 1
  ${If} $R6 == '"'
    StrCpy $R5 $R5 "" 1
    StrLen $R8 $R5
    StrCpy $R9 0
    ${LABEL}_qscan:
      ${If} $R9 >= $R8
        Goto ${LABEL}_pvalidate
      ${EndIf}
      StrCpy $R6 $R5 1 $R9
      ${If} $R6 == '"'
        StrCpy $R5 $R5 $R9
        Goto ${LABEL}_pvalidate
      ${EndIf}
      IntOp $R9 $R9 + 1
      Goto ${LABEL}_qscan
  ${Else}
    StrLen $R8 $R5
    StrCpy $R9 0
    ${LABEL}_fscan:
      IntOp $R7 $R9 + 3
      ${If} $R7 > $R8
        Goto ${LABEL}_pvalidate
      ${EndIf}
      StrCpy $R6 $R5 3 $R9
      ${If} $R6 == " --"
        StrCpy $R5 $R5 $R9
        Goto ${LABEL}_pvalidate
      ${EndIf}
      IntOp $R9 $R9 + 1
      Goto ${LABEL}_fscan
  ${EndIf}
  ${LABEL}_pvalidate:
  ${LABEL}_ptrim:
    StrLen $R8 $R5
    ${If} $R8 == 0
      Goto ${LABEL}_done
    ${EndIf}
    IntOp $R7 $R8 - 1
    StrCpy $R6 $R5 1 $R7
    ${If} $R6 == " "
      StrCpy $R5 $R5 $R7
      Goto ${LABEL}_ptrim
    ${EndIf}
  StrLen $R8 $R5
  ${If} $R8 < 8
  ${OrIf} $R8 > 512
    Goto ${LABEL}_done
  ${EndIf}
  StrCpy $R6 $R5 1 1
  ${If} $R6 != ":"
    Goto ${LABEL}_done
  ${EndIf}
  StrCpy $R6 $R5 1 2
  ${If} $R6 != "\"
    Goto ${LABEL}_done
  ${EndIf}
  IntOp $R7 $R8 - 4
  StrCpy $R6 $R5 4 $R7
  ${If} $R6 != ".exe"
    Goto ${LABEL}_done
  ${EndIf}
  StrCpy $R9 0
  ${LABEL}_vscan:
    ${If} $R9 >= $R8
      Goto ${LABEL}_pkeep
    ${EndIf}
    StrCpy $R6 $R5 1 $R9
    ${If} $R6 == '"'
    ${OrIf} $R6 == "<"
    ${OrIf} $R6 == ">"
    ${OrIf} $R6 == "|"
    ${OrIf} $R6 == "*"
    ${OrIf} $R6 == "?"
      Goto ${LABEL}_done
    ${EndIf}
    ${If} $R6 == "%"
      ; П23PCT232: одинокий % в папке разрешён как в приложении
      ; (cleanExePath); отклоняются только пара %VAR% и
      ; незакрытая %VAR перед разделителем или концом строки.
      IntOp $R3 $R9 + 1
      StrCpy $R4 1
      ${LABEL}_pctscan:
        ${If} $R3 >= $R8
          Goto ${LABEL}_pctend
        ${EndIf}
        StrCpy $R6 $R5 1 $R3
        ${If} $R6 == "%"
          IntOp $R7 $R9 + 1
          ${If} $R3 > $R7
            Goto ${LABEL}_done
          ${EndIf}
          StrCpy $R9 $R3
          Goto ${LABEL}_vnext
        ${EndIf}
        ${If} $R6 == "\"
        ${OrIf} $R6 == "/"
          Goto ${LABEL}_pctend
        ${EndIf}
        IntOp $R7 $R9 + 1
        ${If} $R3 == $R7
          StrCpy $R1 "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_"
        ${Else}
          StrCpy $R1 "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_"
        ${EndIf}
        StrCpy $R2 0
        ${LABEL}_pctalpha:
          StrCpy $R7 $R1 1 $R2
          StrCmp $R7 "" ${LABEL}_pctbad
          StrCmp $R6 $R7 ${LABEL}_pctok
          IntOp $R2 $R2 + 1
          Goto ${LABEL}_pctalpha
        ${LABEL}_pctbad:
        StrCpy $R4 0
        ${LABEL}_pctok:
        IntOp $R3 $R3 + 1
        Goto ${LABEL}_pctscan
      ${LABEL}_pctend:
      IntOp $R7 $R9 + 1
      ${If} $R4 == 1
      ${AndIf} $R3 > $R7
        Goto ${LABEL}_done
      ${EndIf}
      StrCpy $R9 $R3
      Goto ${LABEL}_vscan
    ${EndIf}
    ${LABEL}_vnext:
    IntOp $R9 $R9 + 1
    Goto ${LABEL}_vscan
  ${LABEL}_pkeep:
  StrCpy $RunArgsPreserved " --hidden --portable-exe=$\"$R5$\""
  ${LABEL}_done:
!macroend
; П28LE28-LE05: откат HKU-значения Run, переписанного секцией на
; INSTDIR: путь возвращается на прежнюю папку с теми же аргументами
; (обратное преобразование, снимок чужих кустов не нужен), при свежей
; установке значение удаляется, при той же папке не трогается —
; независимо от наличия exe после отката.
!macro RestoreHkuRunValue LABEL VALUENAME
  ReadRegStr $R3 HKU "$UninstHive\Software\Microsoft\Windows\CurrentVersion\Run" "${VALUENAME}"
  ${If} $R3 != ""
    StrCpy $0 $R3
    StrCpy $R4 $R3 1
    ${If} $R4 == '"'
      StrCpy $R3 $R3 "" 1
    ${EndIf}
    StrLen $R4 $INSTDIR
    StrCpy $R5 $R3 $R4
    StrCpy $R6 $R3 1 $R4
    ${If} $R5 == $INSTDIR
    ${AndIf} $R6 == "\"
      ${If} $PrevInstallLocation != ""
      ${AndIf} $PrevInstallLocation != $INSTDIR
        !insertmacro ExtractRunArgs ${LABEL}_args
        WriteRegStr HKU "$UninstHive\Software\Microsoft\Windows\CurrentVersion\Run" "${VALUENAME}" "$\"$PrevInstallLocation\${APPNAME}.exe$\"$RunArgsPreserved"
      ${ElseIf} $PrevInstallLocation == ""
        DeleteRegValue HKU "$UninstHive\Software\Microsoft\Windows\CurrentVersion\Run" "${VALUENAME}"
      ${EndIf}
    ${EndIf}
  ${EndIf}
!macroend
!macro RestoreHkuProtocol LABEL
  ReadRegStr $R3 HKU "$UninstHive\Software\Classes\blitz-stats\shell\open\command" ""
  ${If} $R3 != ""
    StrCpy $R4 $R3 1
    ${If} $R4 == '"'
      StrCpy $R3 $R3 "" 1
    ${EndIf}
    StrLen $R4 $INSTDIR
    StrCpy $R5 $R3 $R4
    StrCpy $R6 $R3 1 $R4
    ${If} $R5 == $INSTDIR
    ${AndIf} $R6 == "\"
      ${If} $PrevInstallLocation != ""
      ${AndIf} $PrevInstallLocation != $INSTDIR
        WriteRegStr HKU "$UninstHive\Software\Classes\blitz-stats\shell\open\command" "" "$\"$PrevInstallLocation\${APPNAME}.exe$\" $\"%1$\""
      ${ElseIf} $PrevInstallLocation == ""
        DeleteRegKey HKU "$UninstHive\Software\Classes\blitz-stats"
      ${EndIf}
    ${EndIf}
  ${EndIf}
!macroend
!macro RestoreRunProtocol LABEL ; П28LE28: метки уникальны на вставку
  ${If} $PrevRunElectron != ""
    StrCpy $0 $PrevRunElectron
    !insertmacro ExtractRunArgs ${LABEL}_run_electron
    ${If} $RunExePreserved != ""
      WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "electron.app.${APPNAME}" "$\"$RunExePreserved$\"$RunArgsPreserved" ; DH0744D16-WY03 снимок Run возвращается белым списком аргументов
    ${Else}
      WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "electron.app.${APPNAME}" "$PrevRunElectron"
    ${EndIf}
  ${Else}
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "electron.app.${APPNAME}"
  ${EndIf}
  ${If} $PrevRunApp != ""
    StrCpy $0 $PrevRunApp
    !insertmacro ExtractRunArgs ${LABEL}_run_app
    ${If} $RunExePreserved != ""
      WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${APPNAME}" "$\"$RunExePreserved$\"$RunArgsPreserved" ; DH0744D16-WY03 снимок Run возвращается белым списком аргументов
    ${Else}
      WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${APPNAME}" "$PrevRunApp"
    ${EndIf}
  ${Else}
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${APPNAME}"
  ${EndIf}
  ${If} $PrevProtocolCmd != ""
    StrCpy $0 $PrevProtocolCmd
    !insertmacro ExtractRunArgs ${LABEL}_proto_cmd
    ${If} $RunExePreserved != ""
      WriteRegStr HKCU "Software\Classes\blitz-stats\shell\open\command" "" "$\"$RunExePreserved$\" $\"%1$\"" ; DH0744D16-WY03 команда протокола без чужих флагов
    ${Else}
      WriteRegStr HKCU "Software\Classes\blitz-stats\shell\open\command" "" "$PrevProtocolCmd"
    ${EndIf}
  ${Else}
    DeleteRegKey HKCU "Software\Classes\blitz-stats"
  ${EndIf}
  ; DH2024-B3 + П28LE28-LE05: откат покрывает HKU независимо от
  ; наличия exe: значения, переписанные секцией на INSTDIR,
  ; возвращаются на прежнюю папку с сохранёнными аргументами
  ; каждого пользователя (не снимком HKCU администратора).
  StrCpy $UninstHiveIdx 0
  ${Do}
    EnumRegKey $UninstHive HKU "" $UninstHiveIdx
    ${If} $UninstHive == ""
      ${ExitDo}
    ${EndIf}
    !insertmacro RestoreHkuRunValue ${LABEL}_electron "electron.app.${APPNAME}"
    !insertmacro RestoreHkuRunValue ${LABEL}_app "${APPNAME}"
    !insertmacro RestoreHkuProtocol ${LABEL}_proto
    IntOp $UninstHiveIdx $UninstHiveIdx + 1
  ${Loop}
  ; HO01-230: свежая установка откатилась и exe на месте нет —
  ; ассоциации на несуществующий exe не остаются (свои/устаревшие
  ; по CheckRewriteOurs; живая чужая копия не трогается). Backup
  ; вернулся и exe на месте — ассоциации валидны, не трогаем.
  IfFileExists "$INSTDIR\${APPNAME}.exe" ${LABEL}_assoc_done 0
    ReadRegStr $R3 HKLM "Software\Classes\BlitzStats.Replay\shell\open\command" ""
    StrCpy $R2 0
    ${If} $R3 != ""
      !insertmacro CheckPointsInstDir ${LABEL}_rw_replay $R2 ; DH0744D16-WY02 восстановленная прежняя ассоциация не сносится
    ${EndIf}
    ${If} $R2 == 1
      DeleteRegKey HKLM "Software\Classes\BlitzStats.Replay"
      DeleteRegValue HKLM "Software\Classes\.wotbreplay\OpenWithProgids" "BlitzStats.Replay"
      ReadRegStr $R3 HKLM "Software\Classes\.wotbreplay" ""
      ${If} $R3 == "BlitzStats.Replay"
        DeleteRegValue HKLM "Software\Classes\.wotbreplay" ""
      ${EndIf}
    ${EndIf}
    ReadRegStr $R3 HKLM "Software\Classes\BlitzStats.License\shell\open\command" ""
    StrCpy $R2 0
    ${If} $R3 != ""
      !insertmacro CheckPointsInstDir ${LABEL}_rw_license $R2 ; DH0744D16-WY02 восстановленная прежняя ассоциация не сносится
    ${EndIf}
    ${If} $R2 == 1
      DeleteRegKey HKLM "Software\Classes\BlitzStats.License"
      DeleteRegValue HKLM "Software\Classes\.blitz-license\OpenWithProgids" "BlitzStats.License"
      ReadRegStr $R3 HKLM "Software\Classes\.blitz-license" ""
      ${If} $R3 == "BlitzStats.License"
        DeleteRegValue HKLM "Software\Classes\.blitz-license" ""
      ${EndIf}
    ${EndIf}
  ${LABEL}_assoc_done:
!macroend
; Значение в $R3 указывает именно на exe этой установки (или сама
; папка INSTDIR для App Paths Path): секция его и записала.
!macro CheckPointsInstDir LABEL OUTVAR
  StrCpy ${OUTVAR} 0
  StrCpy $R4 $R3 1
  ${If} $R4 == '"'
    StrCpy $R3 $R3 "" 1
  ${EndIf}
  StrLen $R4 $INSTDIR
  StrCpy $R5 $R3 $R4
  StrCpy $R6 $R3 15 $R4
  ${If} $R5 == $INSTDIR
  ${AndIf} $R6 == "\Blitz Stats.exe"
    StrCpy ${OUTVAR} 1
  ${EndIf}
  ${If} $R3 == $INSTDIR
    StrCpy ${OUTVAR} 1
  ${EndIf}
!macroend
!macro RestorePrevCmd LABEL REGKEY VALUENAME PREVVAR
  ${If} $PrevAssocSnapshot == 1
    ReadRegStr $R3 HKLM "${REGKEY}" "${VALUENAME}"
    ${If} ${PREVVAR} != ""
      ${If} $R3 != ${PREVVAR}
        StrCpy $R2 0
        ${If} $R3 != ""
          !insertmacro CheckRewriteOurs $R2 ${LABEL}_rw
          ReadRegStr $R3 HKLM "${REGKEY}" "${VALUENAME}"
          !insertmacro CheckPointsInstDir ${LABEL}_pi $R7
          ${If} $R7 == 1
            StrCpy $R2 1
          ${EndIf}
        ${EndIf}
        ${If} $R2 == 1
        ${OrIf} $R3 == ""
          WriteRegStr HKLM "${REGKEY}" "${VALUENAME}" ${PREVVAR} ; DH0744D16-WY02 снимок прежнего значения, только поверх своего/пустого
        ${EndIf}
      ${EndIf}
    ${ElseIf} $R3 != ""
      !insertmacro CheckPointsInstDir ${LABEL}_pi $R2
      ${If} $R2 == 1
        DeleteRegValue HKLM "${REGKEY}" "${VALUENAME}" ; DH0744D16-WY02 регистрации раньше не было — созданную секцией не оставляем
      ${EndIf}
    ${EndIf}
  ${EndIf}
!macroend
; П23CAP232: откат восстанавливает снимок Capabilities и ссылки
; RegisteredApplications целиком — все три регистрации поименно, а
; не решает удаление только по команде протокола: протокол чужой
; при своих файловых ассоциациях больше не оставляет заявление
; удалённой копии, пустая команда протокола не сносит Capabilities
; другой копии, записанные за её файловые ассоциации. Пустой
; снимок снимает ключ и нашу ссылку; чужая ссылка не трогается.
!macro RestorePrevCapabilities
  ${If} $PrevAssocSnapshot == 1
    ${If} $PrevCapsAppName != ""
      WriteRegStr HKLM "Software\BlitzStats\Capabilities" "ApplicationName" "$PrevCapsAppName"
    ${Else}
      DeleteRegValue HKLM "Software\BlitzStats\Capabilities" "ApplicationName"
    ${EndIf}
    ${If} $PrevCapsAppDesc != ""
      WriteRegStr HKLM "Software\BlitzStats\Capabilities" "ApplicationDescription" "$PrevCapsAppDesc"
    ${Else}
      DeleteRegValue HKLM "Software\BlitzStats\Capabilities" "ApplicationDescription"
    ${EndIf}
    ${If} $PrevCapsReplay != ""
      WriteRegStr HKLM "Software\BlitzStats\Capabilities\FileAssociations" ".wotbreplay" "$PrevCapsReplay"
    ${Else}
      DeleteRegValue HKLM "Software\BlitzStats\Capabilities\FileAssociations" ".wotbreplay"
    ${EndIf}
    ${If} $PrevCapsLicense != ""
      WriteRegStr HKLM "Software\BlitzStats\Capabilities\FileAssociations" ".blitz-license" "$PrevCapsLicense"
    ${Else}
      DeleteRegValue HKLM "Software\BlitzStats\Capabilities\FileAssociations" ".blitz-license"
    ${EndIf}
    ${If} $PrevCapsUrl != ""
      WriteRegStr HKLM "Software\BlitzStats\Capabilities\URLAssociations" "blitz-stats" "$PrevCapsUrl"
    ${Else}
      DeleteRegValue HKLM "Software\BlitzStats\Capabilities\URLAssociations" "blitz-stats"
    ${EndIf}
    ${If} $PrevCapsAppName == ""
    ${AndIf} $PrevCapsAppDesc == ""
    ${AndIf} $PrevCapsReplay == ""
    ${AndIf} $PrevCapsLicense == ""
    ${AndIf} $PrevCapsUrl == ""
      DeleteRegKey HKLM "Software\BlitzStats\Capabilities"
      DeleteRegKey /ifempty HKLM "Software\BlitzStats"
    ${EndIf}
    ${If} $PrevRegisteredApp != ""
      WriteRegStr HKLM "Software\RegisteredApplications" "${APPNAME}" "$PrevRegisteredApp"
    ${Else}
      ReadRegStr $R3 HKLM "Software\RegisteredApplications" "${APPNAME}"
      ${If} $R3 == "Software\BlitzStats\Capabilities"
        DeleteRegValue HKLM "Software\RegisteredApplications" "${APPNAME}"
      ${EndIf}
    ${EndIf}
  ${EndIf}
!macroend
; DH1629-KM02: откат при переезде в новую папку восстанавливает прежнюю
; регистрацию и ярлыки старой копии, а не сносит ключ удаления целиком.
; ПAM234 (QC 07:59 CET 24 Dec 2026): восстановление «Пуск» при откате
; равно снимку поименно в обоих откатах одним макросом. Прежде откат
; переезда создавал all-users папку, ярлык программы и ярлык удаления
; безусловно (удалённый пользователем «Пуск» воскресал), а откат с
; backup all-users «Пуск» не восстанавливал вовсе (успешная секция
; удаляет его до создания ярлыка рабочего стола, ошибка там уходила
; в откат без «Пуск»). Теперь папка, ярлык программы и ярлык удаления
; all-users и per-user возвращаются только по своим флагам снимка,
; отсутствие в снимке убирает созданное упавшей секцией, чужая цель
; all-users не трогается. DIR — папка прежней копии поименно.
!macro RestoreStartShortcuts234 DIR
  SetShellVarContext all
  ${If} $PrevStartShortcutAll == 1
  ${OrIf} $PrevStartUninstallAll == 1
  ${OrIf} $PrevStartFolderAll == 1
    CreateDirectory "$SMPROGRAMS\${APPNAME}"
  ${EndIf}
  ${If} $ForeignStartAll != 1
    ${If} $PrevStartShortcutAll == 1
      CreateShortcut "$SMPROGRAMS\${APPNAME}\${APPNAME}.lnk" "${DIR}\${APPNAME}.exe" "$PrevStartShortcutArgs" "${DIR}\icon.ico" 0
    ${Else}
      Delete "$SMPROGRAMS\${APPNAME}\${APPNAME}.lnk"
    ${EndIf}
  ${EndIf}
  ${If} $PrevStartUninstallAll == 1
    CreateShortcut "$SMPROGRAMS\${APPNAME}\$(MsgUninstallLnk).lnk" "${DIR}\Uninstall.exe" "" "${DIR}\icon.ico" 0
  ${Else}
    Delete "$SMPROGRAMS\${APPNAME}\$(MsgUninstallLnk).lnk"
    Delete "$SMPROGRAMS\${APPNAME}\Удалить ${APPNAME}.lnk"
    Delete "$SMPROGRAMS\${APPNAME}\Uninstall ${APPNAME}.lnk"
    Delete "$SMPROGRAMS\${APPNAME}\Видалити ${APPNAME}.lnk"
  ${EndIf}
  ${If} $PrevStartFolderAll != 1
  ${AndIf} $PrevStartShortcutAll != 1
  ${AndIf} $PrevStartUninstallAll != 1
    RMDir "$SMPROGRAMS\${APPNAME}"
  ${EndIf}
  ${If} $PrevStartShortcutPerUser == 1
  ${OrIf} $PrevStartUninstallPerUser == 1
  ${OrIf} $PrevStartFolderPerUser == 1
    SetShellVarContext current
    CreateDirectory "$SMPROGRAMS\${APPNAME}"
    ${If} $PrevStartShortcutPerUser == 1
      CreateShortcut "$SMPROGRAMS\${APPNAME}\${APPNAME}.lnk" "${DIR}\${APPNAME}.exe" "$PrevStartShortcutArgsPerUser" "${DIR}\icon.ico" 0
    ${EndIf}
    ${If} $PrevStartUninstallPerUser == 1
    ${AndIf} $ForeignStartPerUser != 1
      CreateShortcut "$SMPROGRAMS\${APPNAME}\$(MsgUninstallLnk).lnk" "${DIR}\Uninstall.exe" "" "${DIR}\icon.ico" 0
    ${EndIf}
    SetShellVarContext all
  ${EndIf}
!macroend
; ПBA234 (QC 10:14 CET 24 Dec 2026): все двенадцать полей
; регистрации и EstimatedSize восстанавливаются одним макросом в
; обоих откатах — переезда (DIR = папка прежней копии) и поверх той
; же папки с backup (DIR = $INSTDIR). Раньше откат поверх той же
; папки возвращал только версию и дату: ссылки, уже перезаписанные
; секцией каноническими, и размер оставались от неудавшейся
; установки, а откат переезда при нулевом снимке размера размер не
; удалял, в отличие от остальных полей. Пустой снимок поля удаляет
; значение неудавшейся установки поименно; DisplayName выводится из
; проверенной версии снимка, UninstallString/QuietUninstallString/
; InstallLocation/DisplayIcon пересобираются из проверенной папки
; DIR, а не копируются дословно из реестра (тем более HKCU),
; Publisher/NoModify/NoRepair — константы регистрации.
!macro RestorePrevRegistrationFields234 DIR
  ${If} $PrevRegDisplayVersion != ""
    StrCpy $PrevDisplayVersion $PrevRegDisplayVersion
  ${EndIf}
  ${If} $PrevDisplayVersion != ""
    WriteRegStr HKLM "${UNINST_KEY}" "DisplayName" "${APPNAME} $PrevDisplayVersion"
  ${Else}
    WriteRegStr HKLM "${UNINST_KEY}" "DisplayName" "${APPNAME}"
  ${EndIf}
  WriteRegStr HKLM "${UNINST_KEY}" "UninstallString" "$\"${DIR}\Uninstall.exe$\""
  WriteRegStr HKLM "${UNINST_KEY}" "QuietUninstallString" "$\"${DIR}\Uninstall.exe$\" /S"
  WriteRegStr HKLM "${UNINST_KEY}" "InstallLocation" "${DIR}"
  WriteRegStr HKLM "${UNINST_KEY}" "DisplayIcon" "${DIR}\icon.ico"
  ${If} $PrevDisplayVersion != ""
    WriteRegStr HKLM "${UNINST_KEY}" "DisplayVersion" "$PrevDisplayVersion"
  ${Else}
    DeleteRegValue HKLM "${UNINST_KEY}" "DisplayVersion" ; П23RB234 пустой снимок — новая версия не остаётся
  ${EndIf}
  WriteRegStr HKLM "${UNINST_KEY}" "Publisher" "${COMPANY}"
  WriteRegDWORD HKLM "${UNINST_KEY}" "NoModify" 1
  WriteRegDWORD HKLM "${UNINST_KEY}" "NoRepair" 1
  ${If} $PrevUrlInfoAbout != ""
    WriteRegStr HKLM "${UNINST_KEY}" "URLInfoAbout" "$PrevUrlInfoAbout"
  ${Else}
    DeleteRegValue HKLM "${UNINST_KEY}" "URLInfoAbout"
  ${EndIf}
  ${If} $PrevHelpLink != ""
    WriteRegStr HKLM "${UNINST_KEY}" "HelpLink" "$PrevHelpLink"
  ${Else}
    DeleteRegValue HKLM "${UNINST_KEY}" "HelpLink"
  ${EndIf}
  ${If} $PrevInstallDate != ""
    WriteRegStr HKLM "${UNINST_KEY}" "InstallDate" "$PrevInstallDate"
  ${Else}
    DeleteRegValue HKLM "${UNINST_KEY}" "InstallDate" ; П23BP234 QC15:14 пустой снимок — дата неудавшейся установки не остаётся
  ${EndIf}
  ${If} $PrevEstimatedSize != 0
    WriteRegDWORD HKLM "${UNINST_KEY}" "EstimatedSize" $PrevEstimatedSize
  ${Else}
    DeleteRegValue HKLM "${UNINST_KEY}" "EstimatedSize" ; ПBA234 нулевой снимок размера удаляется, как остальные поля
  ${EndIf}
!macroend
!macro RestorePrevRegistration
  ${If} $PrevInstallLocation != ""
  ${AndIf} $PrevInstallLocation != $INSTDIR
  ${AndIf} ${FileExists} "$PrevInstallLocation\${APPNAME}.exe"
    ; ПBA234: поля регистрации — единым макросом обоих откатов;
    ; DH2146D16-ZJF01: UninstallString/DisplayIcon пересобираются из
    ; проверенной папки прежней копии внутри макроса.
    !insertmacro RestorePrevRegistrationFields234 $PrevInstallLocation
    !insertmacro RestorePrevCmd wy02_apppath "Software\Microsoft\Windows\CurrentVersion\App Paths\${APPNAME}.exe" "" $PrevAppPath ; DH0744D16-WY02 RestorePrevCmd пишет снимок только поверх своего по CheckRewriteOurs/пустого
    !insertmacro RestorePrevCmd wy02_apppathdir "Software\Microsoft\Windows\CurrentVersion\App Paths\${APPNAME}.exe" "Path" $PrevAppPathDir
    !insertmacro RestorePrevCmd wy02_replay "Software\Classes\BlitzStats.Replay\shell\open\command" "" $PrevReplayCmd
    !insertmacro RestorePrevCmd wy02_license "Software\Classes\BlitzStats.License\shell\open\command" "" $PrevLicenseCmd
    !insertmacro RestorePrevCmd wy02_protocol "Software\Classes\BlitzStats.Protocol\shell\open\command" "" $PrevProtocolProgIdCmd
    !insertmacro RestorePrevCmd wy02_hklm_proto "Software\Classes\blitz-stats\shell\open\command" "" $PrevHklmProtocolCmd ; DH0744D16-WY02 + ПDH0529D16-VV05 HKLM-протокол прежней копии снимком, чужая живая копия не теряется
    !insertmacro RestorePrevCapabilities ; П23CAP232 Capabilities прежней копии снимком целиком
    SetShellVarContext all
    SetOutPath "$PrevInstallLocation"
    ; П23SC234 остаток QC 21:59: откат чужой ярлык не трогает.
    ${If} $ForeignDesktopAll != 1
      ${If} $PrevDesktopShortcut == 1
        CreateShortcut "$DESKTOP\${APPNAME}.lnk" "$PrevInstallLocation\${APPNAME}.exe" "$PrevDesktopShortcutArgs" "$PrevInstallLocation\icon.ico" 0
      ${Else}
        Delete "$DESKTOP\${APPNAME}.lnk"
      ${EndIf}
    ${EndIf}
    ; ПAM234: «Пуск» прежней копии при откате переезда — ровно по
    ; снимку (all-users и per-user поименно), без воскрешения
    ; удалённого пользователем.
    !insertmacro RestoreStartShortcuts234 $PrevInstallLocation
    ; П24BJ-NE07: пересозданные при откате ярлыки получают AUMID тем же
    ; refresh-taskbar-icon.ps1 прежней копии, что успешная установка
    ; (KM01); best effort, откат из-за него не падает.
    System::Call 'kernel32::SetEnvironmentVariableW(w "BLITZ_REFRESH_PS1", w "$PrevInstallLocation\refresh-taskbar-icon.ps1")'
    System::Call 'kernel32::SetEnvironmentVariableW(w "BLITZ_REFRESH_EXE", w "$PrevInstallLocation\${APPNAME}.exe")'
    ; П23BP234: откат переезда — закреплённые ярлыки возвращаются на прежнюю копию.
    System::Call 'kernel32::SetEnvironmentVariableW(w "BLITZ_PREVIOUS_EXE_PATH", w "$INSTDIR\${APPNAME}.exe")'
    System::Call 'kernel32::SetEnvironmentVariableW(w "BLITZ_SHORTCUT_DESKTOP", w "$DESKTOP\${APPNAME}.lnk")'
    System::Call 'kernel32::SetEnvironmentVariableW(w "BLITZ_SHORTCUT_START", w "$SMPROGRAMS\${APPNAME}\${APPNAME}.lnk")'
    ; П28KA28-KL05: ";" легален в именах папок Windows, пути ярлыков не
    ; склеиваются разделителем; BLITZ_SHORTCUT_PATHS — только один путь
    ; рабочего стола для прежнего refresh-taskbar-icon.ps1 при откате.
    System::Call 'kernel32::SetEnvironmentVariableW(w "BLITZ_SHORTCUT_PATHS", w "$DESKTOP\${APPNAME}.lnk")'
    ClearErrors
    nsExec::ExecToStack '"$WINDIR\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -Command "$$j=Start-Job -ScriptBlock { & ([ScriptBlock]::Create([IO.File]::ReadAllText($$env:BLITZ_REFRESH_PS1).TrimStart([char]0xFEFF))) $$env:BLITZ_REFRESH_EXE }; if (Wait-Job $$j -Timeout 20) { Receive-Job $$j; exit 0 } else { Stop-Job $$j -Force; exit 124 }"' ; DH2146D16-ZJF02 скрытый nsExec без аргумента политики, скрипт проверенной папки
    Pop $0
    Pop $1
    System::Call "shell32::SHChangeNotify(i 0x8000000, i 0, i 0, i 0)"
  ${EndIf}
!macroend
Function RollbackSwap
  ; Ф56Z (release-build #18): SetOutPath меняет и текущий каталог
  ; процесса, а Windows не переименовывает и не удаляет текущий
  ; каталог. Откат зовётся после SetOutPath "$INSTDIR", поэтому
  ; Rename "$INSTDIR" "$StagingDir" падал всегда. Выходим из папок
  ; swap'а до первого Rename/RMDir; ярлыки ниже ставят свой
  ; SetOutPath заново.
  SetOutPath "$WINDIR"
  ; Откат также: HKCU Software\Microsoft\Windows\CurrentVersion\Run
  ; и Software\Classes\blitz-stats (макрос RestoreRunProtocol выше).
  IfFileExists "$BackupDir\.blitz-stats-backup" 0 rollback_no_backup
    ; П22BKP232: папки установки может не быть (swap прервался между
    ; Rename'ами) — тогда нечего убирать в staging, backup сразу
    ; возвращается на место, а не детерминированный отказ Rename.
    IfFileExists "$INSTDIR" 0 rollback_backup_only
    StrCpy $RollbackOutcome "failed-rename-instdir-to-staging"
    ClearErrors
    Rename "$INSTDIR" "$StagingDir"
    IfErrors rollback_failed
    rollback_backup_only:
    StrCpy $RollbackOutcome "failed-rename-backup-to-instdir"
    ClearErrors
    Rename "$BackupDir" "$INSTDIR"
    IfErrors rollback_restore_staging
    StrCpy $RollbackOutcome "backup-restored"
    Delete "$INSTDIR\.blitz-stats-backup"
    RMDir /r "$StagingDir"
    ; ПBA234 (QC 10:14): откат поверх той же папки возвращает все
    ; поля регистрации тем же макросом, что откат переезда, — не
    ; только версию и дату (П23BP234), но и ссылки с размером,
    ; уже перезаписанные секцией.
    !insertmacro RestorePrevRegistrationFields234 $INSTDIR
    ; П25CD-OR06 (остаток KM12/NE07): откат с backup восстанавливает
    ; ярлык рабочего стола прежней версии по PrevDesktopShortcut —
    ; снятая в упавшей установке галочка ярлык прежней не хоронит.
    SetShellVarContext all
    SetOutPath "$INSTDIR"
    ${If} $ForeignDesktopAll != 1 ; П23SC234 остаток QC 21:59
      ${If} $PrevDesktopShortcut == 1
        CreateShortcut "$DESKTOP\${APPNAME}.lnk" "$INSTDIR\${APPNAME}.exe" "$PrevDesktopShortcutArgs" "$INSTDIR\icon.ico" 0
      ${Else}
        Delete "$DESKTOP\${APPNAME}.lnk"
      ${EndIf}
    ${EndIf}
    ; ПAM234: «Пуск» при откате с backup — ровно по снимку тем же
    ; макросом, что откат переезда: all-users, удалённый успешной
    ; секцией до ошибки, возвращается, отсутствовавший не создаётся,
    ; per-user возвращается только по своему флагу с его аргументами.
    !insertmacro RestoreStartShortcuts234 $INSTDIR
    ; П26DU-TD03: пересозданные откатом ярлыки (рабочий стол и меню
    ; «Пуск», который упавшая секция могла пересоздать до refresh-шага)
    ; получают AUMID тем же скриптом восстановленной копии, что
    ; успешная секция и RestorePrevRegistration; best effort.
    System::Call 'kernel32::SetEnvironmentVariableW(w "BLITZ_REFRESH_PS1", w "$INSTDIR\refresh-taskbar-icon.ps1")'
    System::Call 'kernel32::SetEnvironmentVariableW(w "BLITZ_REFRESH_EXE", w "$INSTDIR\${APPNAME}.exe")'
    System::Call 'kernel32::SetEnvironmentVariableW(w "BLITZ_SHORTCUT_DESKTOP", w "$DESKTOP\${APPNAME}.lnk")'
    System::Call 'kernel32::SetEnvironmentVariableW(w "BLITZ_SHORTCUT_START", w "$SMPROGRAMS\${APPNAME}\${APPNAME}.lnk")'
    ; П28KA28-KL05: ";" легален в именах папок Windows, пути ярлыков не
    ; склеиваются разделителем; BLITZ_SHORTCUT_PATHS — только один путь
    ; рабочего стола для прежнего refresh-taskbar-icon.ps1 при откате.
    System::Call 'kernel32::SetEnvironmentVariableW(w "BLITZ_SHORTCUT_PATHS", w "$DESKTOP\${APPNAME}.lnk")'
    ClearErrors
    nsExec::ExecToStack '"$WINDIR\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -Command "$$j=Start-Job -ScriptBlock { & ([ScriptBlock]::Create([IO.File]::ReadAllText($$env:BLITZ_REFRESH_PS1).TrimStart([char]0xFEFF))) $$env:BLITZ_REFRESH_EXE }; if (Wait-Job $$j -Timeout 20) { Receive-Job $$j; exit 0 } else { Stop-Job $$j -Force; exit 124 }"' ; DH2146D16-ZJF02 скрытый nsExec без аргумента политики, скрипт проверенной папки
    Pop $0
    Pop $1
    System::Call "shell32::SHChangeNotify(i 0x8000000, i 0, i 0, i 0)"
    !insertmacro RestorePrevCapabilities ; П23CAP232 снимок Capabilities при возврате backup
    !insertmacro RestoreRunProtocol rrp_backup
    Return
  rollback_restore_staging:
    StrCpy $RollbackOutcome "failed-rename-staging-back"
    ClearErrors
    Rename "$StagingDir" "$INSTDIR"
    IfErrors rollback_failed
    StrCpy $RollbackOutcome "backup-kept"
    DetailPrint "Откат: backup не вернулся на место, сохранён в $BackupDir, незавершённая новая версия возвращена в $INSTDIR"
    Return
  rollback_no_backup:
    ; П22BKP232: нет ни backup, ни папки установки — убирать нечего.
    IfFileExists "$INSTDIR" 0 rollback_no_backup_absent
    StrCpy $RollbackOutcome "failed-no-backup-rename-instdir"
    ClearErrors
    Rename "$INSTDIR" "$StagingDir"
    IfErrors rollback_failed
    Goto rollback_no_backup_removed
    rollback_no_backup_absent:
    StrCpy $RollbackOutcome "no-backup-removed"
    Return
    rollback_no_backup_removed:
    StrCpy $RollbackOutcome "no-backup-removed"
    RMDir /r "$StagingDir"
    ; DH1629-KM02: прежняя копия в другой папке — её регистрация и
    ; ярлыки восстанавливаются; свежая установка — прежняя чистка.
    ${If} $PrevInstallLocation != ""
    ${AndIf} $PrevInstallLocation != $INSTDIR
    ${AndIf} ${FileExists} "$PrevInstallLocation\${APPNAME}.exe"
      !insertmacro RestorePrevRegistration
    ${Else}
      DeleteRegKey HKLM "${UNINST_KEY}"
      DeleteRegKey HKCU "${UNINST_KEY}"
      ${If} ${RunningX64}
        SetRegView 64
        DeleteRegKey HKLM "${UNINST_KEY}"
        DeleteRegKey HKCU "${UNINST_KEY}"
        SetRegView 32
      ${EndIf}
      ReadRegStr $0 HKLM "Software\Microsoft\Windows\CurrentVersion\App Paths\${APPNAME}.exe" ""
      ${If} $0 == "$INSTDIR\${APPNAME}.exe"
        DeleteRegKey HKLM "Software\Microsoft\Windows\CurrentVersion\App Paths\${APPNAME}.exe"
      ${EndIf}
      rw_restore_caps232: ; Ф31 метка отката Capabilities поименно, как rw_rollback_proto/protocol ниже
      !insertmacro RestorePrevCapabilities ; П23CAP232 откат свежей установки — снимок целиком по всем трём регистрациям, не только по протоколу
      ; ПDH0529D16-VV05: откат свежей установки снимает HKLM-протокол,
      ; записанный секцией, по владению командой (чужая копия цела).
      ReadRegStr $R3 HKLM "Software\Classes\blitz-stats\shell\open\command" ""
      StrCpy $R2 0
      ${If} $R3 != ""
        !insertmacro CheckPointsInstDir rw_rollback_proto $R2 ; DH0744D16-WY02 чужая установленная копия протокол не теряет
      ${EndIf}
      ${If} $R2 == 1
        DeleteRegKey HKLM "Software\Classes\blitz-stats"
      ${EndIf}
      ReadRegStr $R3 HKLM "Software\Classes\BlitzStats.Protocol\shell\open\command" ""
      StrCpy $R2 0
      ${If} $R3 != ""
        !insertmacro CheckPointsInstDir rw_rollback_protocol $R2 ; DH0744D16-WY02 чужая установленная копия ProgId не теряет
      ${EndIf}
      ${If} $R2 == 1
        DeleteRegKey HKLM "Software\Classes\BlitzStats.Protocol"
      ${EndIf}
      ${If} $ForeignDesktopAll != 1 ; П23SC234 остаток QC 21:59
        Delete "$DESKTOP\${APPNAME}.lnk"
      ${EndIf}
      ${If} $ForeignStartAll != 1
        Delete "$SMPROGRAMS\${APPNAME}\${APPNAME}.lnk"
      ${EndIf}
      Delete "$SMPROGRAMS\${APPNAME}\$(MsgUninstallLnk).lnk"
      Delete "$SMPROGRAMS\${APPNAME}\Удалить ${APPNAME}.lnk" ; DH2024-B6: известные имена, не wildcard
      Delete "$SMPROGRAMS\${APPNAME}\Uninstall ${APPNAME}.lnk"
Delete "$SMPROGRAMS\${APPNAME}\Видалити ${APPNAME}.lnk" ; ПDH0626D16-XE01 украинский ярлык
      RMDir "$SMPROGRAMS\${APPNAME}"
    ${EndIf}
    !insertmacro RestoreRunProtocol rrp_nobackup
    Return
  rollback_failed:
    DetailPrint "Откат не удался ($RollbackOutcome): папки оставлены как есть ($INSTDIR, $StagingDir, $BackupDir)"
FunctionEnd

; QC 23 Dec 2026 12:14 CET: остатки ремонта целостности в корне
; папки установки (имя.blitz-repair-tmp-<16 hex>,
; имя.blitz-repair-bak-<16 hex>, plain имя.blitz-repair-bak и
; имя.blitz-repair-tmp) не удалял деинсталлятор и возвращало
; обновление в новую папку. Классификатор точный: только
; известные файлы приложения верхнего уровня (белый список
; dist в build-makensis минус каталоги и маркеры) и только
; точная форма суффикса, как признаёт integrity-core5; чужой
; файл покупателя с похожим именем остатком не считается.
!macro RepairLeftoverBaseCheck LABEL ID BASE
  StrLen $RepairLeftoverIndex "${BASE}"
  StrCpy $RepairLeftoverPart $RepairLeftoverName $RepairLeftoverIndex
  StrCmp $RepairLeftoverPart "${BASE}" 0 ${LABEL}repair_base_${ID}_done
  StrCpy $RepairLeftoverSuffix $RepairLeftoverName "" $RepairLeftoverIndex
  StrCmp $RepairLeftoverSuffix ".blitz-repair-bak" ${LABEL}repair_leftover_yes
  StrCmp $RepairLeftoverSuffix ".blitz-repair-tmp" ${LABEL}repair_leftover_yes
  StrLen $RepairLeftoverIndex $RepairLeftoverSuffix
  ${If} $RepairLeftoverIndex != 34
    Goto ${LABEL}repair_base_${ID}_done
  ${EndIf}
  StrCpy $RepairLeftoverPart $RepairLeftoverSuffix 18
  StrCmp $RepairLeftoverPart ".blitz-repair-bak-" ${LABEL}repair_hex_check
  StrCmp $RepairLeftoverPart ".blitz-repair-tmp-" ${LABEL}repair_hex_check
  ${LABEL}repair_base_${ID}_done:
!macroend
!macro RepairLeftoverClassifier FUNC LABEL
Function ${FUNC}IsRepairLeftover
  StrCpy $RepairLeftoverResult 0
  !insertmacro RepairLeftoverBaseCheck "${LABEL}" 1 "Blitz Stats.exe"
  !insertmacro RepairLeftoverBaseCheck "${LABEL}" 2 "Blitz Stats_wer.dll"
  !insertmacro RepairLeftoverBaseCheck "${LABEL}" 3 "LICENSE.electron.txt"
  !insertmacro RepairLeftoverBaseCheck "${LABEL}" 4 "LICENSES.chromium.html"
  !insertmacro RepairLeftoverBaseCheck "${LABEL}" 5 "chrome_100_percent.pak"
  !insertmacro RepairLeftoverBaseCheck "${LABEL}" 6 "chrome_200_percent.pak"
  !insertmacro RepairLeftoverBaseCheck "${LABEL}" 7 "d3dcompiler_47.dll"
  !insertmacro RepairLeftoverBaseCheck "${LABEL}" 8 "dxcompiler.dll"
  !insertmacro RepairLeftoverBaseCheck "${LABEL}" 9 "ffmpeg.dll"
  !insertmacro RepairLeftoverBaseCheck "${LABEL}" 10 "icudtl.dat"
  !insertmacro RepairLeftoverBaseCheck "${LABEL}" 11 "libEGL.dll"
  !insertmacro RepairLeftoverBaseCheck "${LABEL}" 12 "libGLESv2.dll"
  !insertmacro RepairLeftoverBaseCheck "${LABEL}" 13 "resources.pak"
  !insertmacro RepairLeftoverBaseCheck "${LABEL}" 14 "snapshot_blob.bin"
  !insertmacro RepairLeftoverBaseCheck "${LABEL}" 15 "v8_context_snapshot.bin"
  !insertmacro RepairLeftoverBaseCheck "${LABEL}" 16 "vk_swiftshader.dll"
  !insertmacro RepairLeftoverBaseCheck "${LABEL}" 17 "vk_swiftshader_icd.json"
  !insertmacro RepairLeftoverBaseCheck "${LABEL}" 18 "vulkan-1.dll"
  !insertmacro RepairLeftoverBaseCheck "${LABEL}" 19 "icon.ico"
  !insertmacro RepairLeftoverBaseCheck "${LABEL}" 20 "refresh-taskbar-icon.ps1"
  Return
  ${LABEL}repair_hex_check:
  StrCpy $RepairLeftoverIndex 18
  ${LABEL}repair_hex_loop:
  StrCpy $RepairLeftoverPart $RepairLeftoverSuffix 1 $RepairLeftoverIndex
  StrCmp $RepairLeftoverPart "0" ${LABEL}repair_hex_ok
  StrCmp $RepairLeftoverPart "1" ${LABEL}repair_hex_ok
  StrCmp $RepairLeftoverPart "2" ${LABEL}repair_hex_ok
  StrCmp $RepairLeftoverPart "3" ${LABEL}repair_hex_ok
  StrCmp $RepairLeftoverPart "4" ${LABEL}repair_hex_ok
  StrCmp $RepairLeftoverPart "5" ${LABEL}repair_hex_ok
  StrCmp $RepairLeftoverPart "6" ${LABEL}repair_hex_ok
  StrCmp $RepairLeftoverPart "7" ${LABEL}repair_hex_ok
  StrCmp $RepairLeftoverPart "8" ${LABEL}repair_hex_ok
  StrCmp $RepairLeftoverPart "9" ${LABEL}repair_hex_ok
  StrCmp $RepairLeftoverPart "a" ${LABEL}repair_hex_ok
  StrCmp $RepairLeftoverPart "b" ${LABEL}repair_hex_ok
  StrCmp $RepairLeftoverPart "c" ${LABEL}repair_hex_ok
  StrCmp $RepairLeftoverPart "d" ${LABEL}repair_hex_ok
  StrCmp $RepairLeftoverPart "e" ${LABEL}repair_hex_ok
  StrCmp $RepairLeftoverPart "f" ${LABEL}repair_hex_ok
  Return
  ${LABEL}repair_hex_ok:
  IntOp $RepairLeftoverIndex $RepairLeftoverIndex + 1
  ${If} $RepairLeftoverIndex < 34
    Goto ${LABEL}repair_hex_loop
  ${EndIf}
  ${LABEL}repair_leftover_yes:
  StrCpy $RepairLeftoverResult 1
FunctionEnd
!macroend
!insertmacro RepairLeftoverClassifier "" "inst_"
!insertmacro RepairLeftoverClassifier "un." "un_"

; Деинсталлятор: остатки ремонта удаляются поименно по
; классификатору; каталог и reparse с таким именем — не файл
; ремонта, не трогаются. Имена сначала собираются в стек:
; удаление во время перечисления пропускает записи, а повтор
; перечисления после неудачного удаления зацикливается.
Function un.DeleteRepairLeftovers
  StrCpy $4 0
  FindFirst $0 $1 "$INSTDIR\*.*"
  un_repair_loop:
    StrCmp $1 "" un_repair_collected
    StrCmp $1 "." un_repair_next
    StrCmp $1 ".." un_repair_next
    StrCpy $RepairLeftoverName $1
    Call un.IsRepairLeftover
    ${If} $RepairLeftoverResult != 1
      Goto un_repair_next
    ${EndIf}
    System::Call 'kernel32::GetFileAttributesW(w "$INSTDIR\$1") i.r2'
    IntOp $3 $2 & 1040
    ${If} $3 != 0
      Goto un_repair_next
    ${EndIf}
    Push $1
    IntOp $4 $4 + 1
    un_repair_next:
    FindNext $0 $1
    Goto un_repair_loop
  un_repair_collected:
  FindClose $0
  ${While} $4 > 0
    Pop $1
    Delete /REBOOTOK "$INSTDIR\$1"
    IntOp $4 $4 - 1
  ${EndWhile}
FunctionEnd

; Не-коллидирующие файлы пользователя из backup возвращаются в новый
; INSTDIR (установка поверх раньше их не трогала). По одному за проход
; с перезапуском перечисления: Rename во время FindNext может
; пропускать записи. Не удалось вернуть — backup сохраняется целиком.
; ПDT3-230: файлы пользователя внутри resources/locales/swiftshader
; MoveBackExtras не возвращает (поддеревья приложения). Неизвестный
; файл там = BackupKeep=1: backup не удаляется молча с чужими данными.
Function CheckBackupSubtreeExtras
  ; resources: известны app.asar, app.asar.unpacked, elevate.exe,
  ; app-update.yml, integrity.json, integrity-manifest.json(.sig)
  ; (FH02/HO03: каждая установка; без них BackupKeep=1 навсегда и
  ; второй upgrade подряд Abort; список сверяется с dist в
  ; build-makensis checkBackupKnownList)
  FindFirst $8 $9 "$BackupDir\resources\*.*"
  check_res_loop:
    StrCmp $9 "" check_res_done
    StrCmp $9 "." check_res_next
    StrCmp $9 ".." check_res_next
    StrCmp $9 "app.asar" check_res_next
    StrCmp $9 "app.asar.unpacked" check_res_next
    StrCmp $9 "elevate.exe" check_res_next
    StrCmp $9 "app-update.yml" check_res_next
    StrCmp $9 "integrity.json" check_res_next
    StrCmp $9 "integrity-manifest.json" check_res_next
    StrCmp $9 "integrity-manifest.json.sig" check_res_next
    StrCpy $BackupKeep 1
    DetailPrint "В backup\resources есть файл пользователя $9; backup сохранён: $BackupDir"
    check_res_next:
    FindNext $8 $9
    Goto check_res_loop
  check_res_done:
  FindClose $8
  ; locales: известны только *.pak
  FindFirst $8 $9 "$BackupDir\locales\*.*"
  check_loc_loop:
    StrCmp $9 "" check_loc_done
    StrCmp $9 "." check_loc_next
    StrCmp $9 ".." check_loc_next
    StrCpy $7 $9 "" -4
    StrCmp $7 ".pak" check_loc_next
    StrCpy $BackupKeep 1
    DetailPrint "В backup\locales есть файл пользователя $9; backup сохранён: $BackupDir"
    check_loc_next:
    FindNext $8 $9
    Goto check_loc_loop
  check_loc_done:
  FindClose $8
  ; HY07: swiftshader — известны только DLL/ICD Electron; чужой файл
  ; там не удаляется молча с backup'ом.
  FindFirst $8 $9 "$BackupDir\swiftshader\*.*"
  check_swift_loop:
    StrCmp $9 "" check_swift_done
    StrCmp $9 "." check_swift_next
    StrCmp $9 ".." check_swift_next
    StrCmp $9 "libEGL.dll" check_swift_next
    StrCmp $9 "libGLESv2.dll" check_swift_next
    StrCmp $9 "vk_swiftshader.dll" check_swift_next
    StrCmp $9 "vk_swiftshader_icd.json" check_swift_next
    StrCmp $9 "vulkan-1.dll" check_swift_next
    StrCpy $BackupKeep 1
    DetailPrint "В backup\swiftshader есть файл пользователя $9; backup сохранён: $BackupDir"
    check_swift_next:
    FindNext $8 $9
    Goto check_swift_loop
  check_swift_done:
  FindClose $8
  ; HY07: вложенный resources\app.asar.unpacked\ — известны
  ; traineddata OCR и node_modules; остальное = файл пользователя.
  ; П28OB28-OB01: верхние записи всех asarUnpack-паттернов поименно
  ; (worker/replay-модули и каталог renderer из П26DR-SQ01), иначе
  ; BackupKeep=1 и второй upgrade подряд Abort. Список сверяется с
  ; asarUnpack и реальным dist в build-makensis checkBackupKnownList.
  FindFirst $8 $9 "$BackupDir\resources\app.asar.unpacked\*.*"
  check_unpacked_loop:
    StrCmp $9 "" check_unpacked_done
    StrCmp $9 "." check_unpacked_next
    StrCmp $9 ".." check_unpacked_next
    StrCmp $9 "eng.traineddata" check_unpacked_next
    StrCmp $9 "rus.traineddata" check_unpacked_next
    StrCmp $9 "ocr-worker-entry.js" check_unpacked_next
    StrCmp $9 "replay-worker230.js" check_unpacked_next
    StrCmp $9 "replay-parser-core2.js" check_unpacked_next
    StrCmp $9 "replay-parser-core3.js" check_unpacked_next
    StrCmp $9 "replay-parser.js" check_unpacked_next
    StrCmp $9 "replay-pickle230.js" check_unpacked_next
    StrCmp $9 "replay-source-core230.js" check_unpacked_next
    StrCmp $9 "replay-source230.js" check_unpacked_next
    StrCmp $9 "diagnostics-scrub230.js" check_unpacked_next
    StrCmp $9 "strict-num230.js" check_unpacked_next
    StrCmp $9 "renderer" check_unpacked_next
    StrCmp $9 "node_modules" check_unpacked_next
    StrCmp $9 "assets" check_unpacked_next
    StrCpy $BackupKeep 1
    DetailPrint "В backup\resources\app.asar.unpacked есть файл пользователя $9; backup сохранён: $BackupDir"
    check_unpacked_next:
    FindNext $8 $9
    Goto check_unpacked_loop
  check_unpacked_done:
  FindClose $8
FunctionEnd

Function MoveBackExtras
  StrCpy $BackupKeep 0
  move_extras_again:
  StrCpy $7 0
  FindFirst $0 $1 "$BackupDir\*.*"
  move_extras_loop:
    StrCmp $1 "" move_extras_done
    StrCmp $1 "." move_extras_next
    StrCmp $1 ".." move_extras_next
    StrCmp $1 ".blitz-stats-backup" move_extras_next
    StrCpy $8 $1 21
    StrCmp $8 ".blitz-update-result-" move_extras_next
    ; П28OB28-OB03: остаток set-fuses прежней сборки не файл
    ; пользователя — в новый INSTDIR не возвращается.
    StrCpy $8 $1 26
    StrCmp $8 "Blitz Stats.exe.fuses-bak-" move_extras_next
    ; QC 12:14 CET: остаток ремонта целостности известного файла
    ; не возвращается в новый INSTDIR и backup не держит; каталог
    ; или reparse с таким именем — чужой, карантин в backup.
    StrCpy $RepairLeftoverName $1
    Call IsRepairLeftover
    ${If} $RepairLeftoverResult == 1
      System::Call 'kernel32::GetFileAttributesW(w "$BackupDir\$1") i.r2'
      IntOp $3 $2 & 1040
      ${If} $3 != 0
        StrCpy $BackupKeep 1
        DetailPrint "Каталог или ссылка $1 с именем остатка ремонта не возвращены в $INSTDIR; backup сохранён: $BackupDir"
      ${EndIf}
      Goto move_extras_next
    ${EndIf}
    ; Известные файлы приложения/legacy не возвращаются: свежая папка
    ; уже содержит актуальные, а отсутствующие в новой версии —
    ; остатки прошлых версий (ПР 2.2.8 п.9), не файлы пользователя.
    StrCmp $1 "Blitz Stats.exe" move_extras_next
    StrCmp $1 "Uninstall.exe" move_extras_next
    StrCmp $1 "icon.ico" move_extras_next
    StrCmp $1 "refresh-taskbar-icon.ps1" move_extras_next
    StrCmp $1 ".blitz-stats-install" move_extras_next
    StrCmp $1 "chrome_100_percent.pak" move_extras_next
    StrCmp $1 "chrome_200_percent.pak" move_extras_next
    StrCmp $1 "d3dcompiler_47.dll" move_extras_next
    StrCmp $1 "dxcompiler.dll" move_extras_next
    StrCmp $1 "Blitz Stats_wer.dll" move_extras_next
    StrCmp $1 "ffmpeg.dll" move_extras_next
    StrCmp $1 "icudtl.dat" move_extras_next
    StrCmp $1 "libEGL.dll" move_extras_next
    StrCmp $1 "libGLESv2.dll" move_extras_next
    StrCmp $1 "LICENSE.electron.txt" move_extras_next
    StrCmp $1 "LICENSES.chromium.html" move_extras_next
    StrCmp $1 "resources.pak" move_extras_next
    StrCmp $1 "snapshot_blob.bin" move_extras_next
    StrCmp $1 "v8_context_snapshot.bin" move_extras_next
    StrCmp $1 "vk_swiftshader.dll" move_extras_next
    StrCmp $1 "vk_swiftshader_icd.json" move_extras_next
    StrCmp $1 "vulkan-1.dll" move_extras_next
    StrCmp $1 "resources" move_extras_next
    StrCmp $1 "locales" move_extras_next
    StrCmp $1 "swiftshader" move_extras_next
    ; HY12: неизвестные исполняемые не возвращаются в новый INSTDIR
    ; П23QE234: карантин поименно полон по исполняемым ассоциациям Windows
    ; (sideload version.dll/.exe/.ps1 из записываемой старой папки) —
    ; карантин в backup'е, BackupKeep=1.
    ; ПME10-230: неизвестный каталог верхнего уровня целиком не
    ; возвращаем (вложенный exe/dll не проверен) — карантин в backup.
    System::Call 'kernel32::GetFileAttributesW(w "$BackupDir\$1") i.r2'
    IntOp $3 $2 & 16
    ${If} $3 != 0
      StrCpy $BackupKeep 1
      DetailPrint "Каталог $1 не возвращён в $INSTDIR (содержимое не проверено); backup сохранён: $BackupDir"
      Goto move_extras_next
    ${EndIf}
    StrCpy $8 $1 "" -4
    StrCpy $6 $1 "" -5
    StrCmp $6 ".node" move_extras_quarantine
    StrCmp $6 ".psm1" move_extras_quarantine
    StrCmp $8 ".dll" move_extras_quarantine
    StrCmp $8 ".exe" move_extras_quarantine
    StrCmp $8 ".ps1" move_extras_quarantine
    StrCmp $8 ".bat" move_extras_quarantine
    StrCmp $8 ".cmd" move_extras_quarantine
    StrCmp $8 ".com" move_extras_quarantine
    StrCmp $8 ".scr" move_extras_quarantine
    StrCmp $8 ".msi" move_extras_quarantine
    StrCmp $8 ".vbs" move_extras_quarantine
    StrCmp $8 ".js" move_extras_quarantine
    StrCmp $8 ".hta" move_extras_quarantine
    StrCmp $8 ".lnk" move_extras_quarantine
    StrCmp $8 ".reg" move_extras_quarantine
    StrCmp $8 ".cpl" move_extras_quarantine
    StrCmp $8 ".ocx" move_extras_quarantine
    StrCmp $8 ".jse" move_extras_quarantine
    StrCmp $8 ".vbe" move_extras_quarantine
    StrCmp $8 ".wsf" move_extras_quarantine
    StrCmp $8 ".wsh" move_extras_quarantine
    StrCmp $8 ".msc" move_extras_quarantine
    StrCmp $8 ".msp" move_extras_quarantine
    StrCmp $8 ".jar" move_extras_quarantine
    StrCmp $8 ".sys" move_extras_quarantine
    StrCmp $8 ".drv" move_extras_quarantine
    StrCmp $8 ".xll" move_extras_quarantine
    StrCmp $8 ".wll" move_extras_quarantine
    StrCmp $8 ".pif" move_extras_quarantine
    StrCmp $8 ".scf" move_extras_quarantine
    StrCmp $8 ".inf" move_extras_quarantine
    StrCmp $8 ".wsc" move_extras_quarantine
    StrCmp $8 ".sct" move_extras_quarantine
    StrCmp $8 ".url" move_extras_quarantine
    Goto move_extras_ext_ok
    move_extras_quarantine:
    StrCpy $BackupKeep 1
    DetailPrint "Исполняемый файл $1 не возвращён в $INSTDIR; backup сохранён: $BackupDir"
    Goto move_extras_next
    move_extras_ext_ok:
    IfFileExists "$INSTDIR\$1" move_extras_next
    FindClose $0
    ClearErrors
    Rename "$BackupDir\$1" "$INSTDIR\$1"
    IfErrors move_extras_failed
    StrCpy $7 1
    Goto move_extras_again
    move_extras_next:
    FindNext $0 $1
    Goto move_extras_loop
  move_extras_failed:
    StrCpy $BackupKeep 1
    DetailPrint "Не удалось вернуть файл $1 из прежней папки; backup сохранён: $BackupDir"
    Return
  move_extras_done:
  FindClose $0
  Call CheckBackupSubtreeExtras
FunctionEnd

; ПBA234 (QC 10:14 CET 24 Dec 2026): единая валидация снимка
; регистрации. Раньше дата проверялась только длиной 8 (мусор при
; откате писался в реестр как есть), версия из файла-маркера не
; имела ни капа 32, ни проверки формата в отличие от версии из
; реестра, а ссылки читались только из HKLM вида по умолчанию.
; Теперь каждое поле снимка из любого источника проходит одну
; функцию: $PrevSnapValue на входе, невалидное очищается на выходе,
; откат пустое поле удаляет, а не пишет мусор.
Function PrevSnapCharIsDigit234
  StrCpy $PrevSnapOk 0
  ${If} $PrevSnapChar == "0"
  ${OrIf} $PrevSnapChar == "1"
  ${OrIf} $PrevSnapChar == "2"
  ${OrIf} $PrevSnapChar == "3"
  ${OrIf} $PrevSnapChar == "4"
  ${OrIf} $PrevSnapChar == "5"
  ${OrIf} $PrevSnapChar == "6"
  ${OrIf} $PrevSnapChar == "7"
  ${OrIf} $PrevSnapChar == "8"
  ${OrIf} $PrevSnapChar == "9"
    StrCpy $PrevSnapOk 1
  ${EndIf}
FunctionEnd

; Версия снимка: кап 32 и формат ядро из 2-4 числовых компонентов
; через точку, необязательный prerelease -alpha/-beta/-rc.N буквами
; только после дефиса; первый и последний символы — цифры, точек
; подряд и точки после дефиса нет, пробелов/кавычек/путей нет.
; Одна проверка для реестра любого куста/вида и файла-маркера.
Function ValidatePrevVersion234
  StrLen $PrevSnapLen $PrevSnapValue
  ${If} $PrevSnapLen == 0
  ${OrIf} $PrevSnapLen > 32
    StrCpy $PrevSnapValue ""
    Return
  ${EndIf}
  StrCpy $PrevSnapDots 0
  StrCpy $PrevSnapHyphens 0
  StrCpy $PrevSnapLetters 0
  StrCpy $PrevSnapPrev ""
  StrCpy $PrevSnapIdx 0
  validate_version234_loop:
    ${If} $PrevSnapIdx >= $PrevSnapLen
      Goto validate_version234_done
    ${EndIf}
    StrCpy $PrevSnapChar $PrevSnapValue 1 $PrevSnapIdx
    Call PrevSnapCharIsDigit234
    ${If} $PrevSnapOk == 1
      Goto validate_version234_next
    ${EndIf}
    ${If} $PrevSnapChar == "."
      ${If} $PrevSnapPrev == ""
      ${OrIf} $PrevSnapPrev == "."
      ${OrIf} $PrevSnapPrev == "-"
        Goto validate_version234_invalid
      ${EndIf}
      IntOp $PrevSnapDots $PrevSnapDots + 1
      ${If} $PrevSnapHyphens == 0
      ${AndIf} $PrevSnapDots > 3
        Goto validate_version234_invalid
      ${EndIf}
      ${If} $PrevSnapHyphens == 1
      ${AndIf} $PrevSnapDots > 4
        Goto validate_version234_invalid
      ${EndIf}
      Goto validate_version234_next
    ${EndIf}
    ${If} $PrevSnapChar == "-"
      IntOp $PrevSnapHyphens $PrevSnapHyphens + 1
      ${If} $PrevSnapHyphens > 1
        Goto validate_version234_invalid
      ${EndIf}
      StrCpy $PrevSnapTmp $PrevSnapPrev
      StrCpy $PrevSnapChar $PrevSnapPrev
      Call PrevSnapCharIsDigit234
      ${If} $PrevSnapOk != 1
        Goto validate_version234_invalid
      ${EndIf}
      StrCpy $PrevSnapChar "-"
      Goto validate_version234_next
    ${EndIf}
    ; Буквы — только строчные и только в prerelease после дефиса.
    ${If} $PrevSnapHyphens != 1
      Goto validate_version234_invalid
    ${EndIf}
    StrCpy $PrevSnapOk 0
    ${If} $PrevSnapChar == "a"
    ${OrIf} $PrevSnapChar == "b"
    ${OrIf} $PrevSnapChar == "c"
    ${OrIf} $PrevSnapChar == "d"
    ${OrIf} $PrevSnapChar == "e"
    ${OrIf} $PrevSnapChar == "f"
    ${OrIf} $PrevSnapChar == "g"
    ${OrIf} $PrevSnapChar == "h"
    ${OrIf} $PrevSnapChar == "i"
    ${OrIf} $PrevSnapChar == "j"
    ${OrIf} $PrevSnapChar == "k"
    ${OrIf} $PrevSnapChar == "l"
    ${OrIf} $PrevSnapChar == "m"
    ${OrIf} $PrevSnapChar == "n"
    ${OrIf} $PrevSnapChar == "o"
    ${OrIf} $PrevSnapChar == "p"
    ${OrIf} $PrevSnapChar == "q"
    ${OrIf} $PrevSnapChar == "r"
    ${OrIf} $PrevSnapChar == "s"
    ${OrIf} $PrevSnapChar == "t"
    ${OrIf} $PrevSnapChar == "u"
    ${OrIf} $PrevSnapChar == "v"
    ${OrIf} $PrevSnapChar == "w"
    ${OrIf} $PrevSnapChar == "x"
    ${OrIf} $PrevSnapChar == "y"
    ${OrIf} $PrevSnapChar == "z"
      StrCpy $PrevSnapOk 1
    ${EndIf}
    ${If} $PrevSnapOk != 1
      Goto validate_version234_invalid
    ${EndIf}
    IntOp $PrevSnapLetters $PrevSnapLetters + 1
    validate_version234_next:
    StrCpy $PrevSnapPrev $PrevSnapChar
    IntOp $PrevSnapIdx $PrevSnapIdx + 1
    Goto validate_version234_loop
  validate_version234_done:
  ; Ядро минимум x.y, последний символ — цифра, prerelease без
  ; букв (вида 2.3.4-1) форматом не считается.
  ${If} $PrevSnapDots < 1
    Goto validate_version234_invalid
  ${EndIf}
  ${If} $PrevSnapHyphens == 1
  ${AndIf} $PrevSnapLetters == 0
    Goto validate_version234_invalid
  ${EndIf}
  StrCpy $PrevSnapChar $PrevSnapPrev
  Call PrevSnapCharIsDigit234
  ${If} $PrevSnapOk != 1
    Goto validate_version234_invalid
  ${EndIf}
  Return
  validate_version234_invalid:
  StrCpy $PrevSnapValue ""
FunctionEnd

; Дата установки снимка ГГГГММДД: ровно 8 цифр, существующий
; календарный день (месяц 01-12, день по месяцу и високосному
; году), год не раньше 2000 и дата не в будущем против локальной
; даты установщика. Мусорная дата очищается и при откате удаляется,
; а не переписывается в реестр как есть.
Function ValidatePrevInstallDate234
  StrLen $PrevSnapLen $PrevSnapValue
  ${If} $PrevSnapLen != 8
    StrCpy $PrevSnapValue ""
    Return
  ${EndIf}
  StrCpy $PrevSnapIdx 0
  validate_date234_loop:
    ${If} $PrevSnapIdx >= 8
      Goto validate_date234_digits_done
    ${EndIf}
    StrCpy $PrevSnapChar $PrevSnapValue 1 $PrevSnapIdx
    Call PrevSnapCharIsDigit234
    ${If} $PrevSnapOk != 1
      Goto validate_date234_invalid
    ${EndIf}
    IntOp $PrevSnapIdx $PrevSnapIdx + 1
    Goto validate_date234_loop
  validate_date234_digits_done:
  StrCpy $PrevSnapYear $PrevSnapValue 4
  StrCpy $PrevSnapMonth $PrevSnapValue 2 4
  StrCpy $PrevSnapDay $PrevSnapValue 2 6
  ; Ведущий ноль месяца/дня срезается до числовых сравнений:
  ; NSIS читает числа с ведущим нулём не как десятичные.
  StrCpy $PrevSnapChar $PrevSnapMonth 1
  ${If} $PrevSnapChar == "0"
    StrCpy $PrevSnapMonth $PrevSnapMonth "" 1
  ${EndIf}
  StrCpy $PrevSnapChar $PrevSnapDay 1
  ${If} $PrevSnapChar == "0"
    StrCpy $PrevSnapDay $PrevSnapDay "" 1
  ${EndIf}
  ${If} $PrevSnapYear < 2000
  ${OrIf} $PrevSnapMonth < 1
  ${OrIf} $PrevSnapMonth > 12
  ${OrIf} $PrevSnapDay < 1
    Goto validate_date234_invalid
  ${EndIf}
  StrCpy $PrevSnapDaysInMonth 31
  ${If} $PrevSnapMonth == 4
  ${OrIf} $PrevSnapMonth == 6
  ${OrIf} $PrevSnapMonth == 9
  ${OrIf} $PrevSnapMonth == 11
    StrCpy $PrevSnapDaysInMonth 30
  ${EndIf}
  ${If} $PrevSnapMonth == 2
    StrCpy $PrevSnapDaysInMonth 28
    StrCpy $PrevSnapLeap 0
    IntOp $PrevSnapTmp $PrevSnapYear % 4
    ${If} $PrevSnapTmp == 0
      StrCpy $PrevSnapLeap 1
      IntOp $PrevSnapTmp $PrevSnapYear % 100
      ${If} $PrevSnapTmp == 0
        StrCpy $PrevSnapLeap 0
        IntOp $PrevSnapTmp $PrevSnapYear % 400
        ${If} $PrevSnapTmp == 0
          StrCpy $PrevSnapLeap 1
        ${EndIf}
      ${EndIf}
    ${EndIf}
    ${If} $PrevSnapLeap == 1
      StrCpy $PrevSnapDaysInMonth 29
    ${EndIf}
  ${EndIf}
  ${If} $PrevSnapDay > $PrevSnapDaysInMonth
    Goto validate_date234_invalid
  ${EndIf}
  ; Будущая дата — мусор прежней регистрации, а не дата установки.
  ${GetTime} "" "L" $PrevSnapTodayDay $PrevSnapTodayMonth $PrevSnapTodayYear $PrevSnapTmp $PrevSnapTmp $PrevSnapTmp $PrevSnapTmp
  ${If} $PrevSnapTodayYear != ""
    StrCpy $PrevSnapChar $PrevSnapTodayMonth 1
    ${If} $PrevSnapChar == "0"
      StrCpy $PrevSnapTodayMonth $PrevSnapTodayMonth "" 1
    ${EndIf}
    StrCpy $PrevSnapChar $PrevSnapTodayDay 1
    ${If} $PrevSnapChar == "0"
      StrCpy $PrevSnapTodayDay $PrevSnapTodayDay "" 1
    ${EndIf}
    ${If} $PrevSnapYear > $PrevSnapTodayYear
      Goto validate_date234_invalid
    ${EndIf}
    ${If} $PrevSnapYear == $PrevSnapTodayYear
    ${AndIf} $PrevSnapMonth > $PrevSnapTodayMonth
      Goto validate_date234_invalid
    ${EndIf}
    ${If} $PrevSnapYear == $PrevSnapTodayYear
    ${AndIf} $PrevSnapMonth == $PrevSnapTodayMonth
    ${AndIf} $PrevSnapDay > $PrevSnapTodayDay
      Goto validate_date234_invalid
    ${EndIf}
  ${EndIf}
  Return
  validate_date234_invalid:
  StrCpy $PrevSnapValue ""
FunctionEnd

; Ссылка снимка (URLInfoAbout/HelpLink): только http:// или
; https://, кап 512, точка в адресе, без пробелов, кавычек и
; угловых скобок — чужая схема из HKCU в HKLM при откате не едет.
Function ValidatePrevUrl234
  StrLen $PrevSnapLen $PrevSnapValue
  ${If} $PrevSnapLen == 0
    Return
  ${EndIf}
  ${If} $PrevSnapLen > 512
    Goto validate_url234_invalid
  ${EndIf}
  StrCpy $PrevSnapTmp $PrevSnapValue 8
  ${If} $PrevSnapTmp == "https://"
    StrCpy $PrevSnapIdx 8
  ${Else}
    StrCpy $PrevSnapTmp $PrevSnapValue 7
    ${If} $PrevSnapTmp == "http://"
      StrCpy $PrevSnapIdx 7
    ${Else}
      Goto validate_url234_invalid
    ${EndIf}
  ${EndIf}
  StrCpy $PrevSnapDots 0
  validate_url234_loop:
    ${If} $PrevSnapIdx >= $PrevSnapLen
      Goto validate_url234_done
    ${EndIf}
    StrCpy $PrevSnapChar $PrevSnapValue 1 $PrevSnapIdx
    ${If} $PrevSnapChar == " "
    ${OrIf} $PrevSnapChar == "$\""
    ${OrIf} $PrevSnapChar == "<"
    ${OrIf} $PrevSnapChar == ">"
    ${OrIf} $PrevSnapChar == "$\t"
    ${OrIf} $PrevSnapChar == "$\r"
    ${OrIf} $PrevSnapChar == "$\n"
      Goto validate_url234_invalid
    ${EndIf}
    ${If} $PrevSnapChar == "."
      IntOp $PrevSnapDots $PrevSnapDots + 1
    ${EndIf}
    IntOp $PrevSnapIdx $PrevSnapIdx + 1
    Goto validate_url234_loop
  validate_url234_done:
  ${If} $PrevSnapDots == 0
    Goto validate_url234_invalid
  ${EndIf}
  Return
  validate_url234_invalid:
  StrCpy $PrevSnapValue ""
FunctionEnd

; П28JM-ZW06: снимок прежней регистрации из того же куста/вида, где
; нашлась прежняя копия (HKLM/HKCU x вид по умолчанию/64), а не только
; HKLM вида по умолчанию; поля берутся из одного куста целиком.
!macro SnapshotPrevInstallLocation ROOT SUFFIX
  ${If} $PrevInstallLocation == ""
    ReadRegStr $PrevInstallLocation ${ROOT} "${UNINST_KEY}" "InstallLocation"
    ReadRegStr $PrevUninstallString ${ROOT} "${UNINST_KEY}" "UninstallString"
    ${If} $PrevInstallLocation == ""
    ${AndIf} $PrevUninstallString != ""
      StrCpy $0 $PrevUninstallString
      Call UnquoteUninstallString232
      ${GetParent} "$0" $0
      ${If} ${FileExists} "$0\${APPNAME}.exe"
        StrCpy $PrevInstallLocation $0
      ${EndIf}
    ${EndIf}
    ; DH2146D16-ZJF01: снимок любого куста (HKCU включительно) проходит
    ; IsTrustedPrevDir — IsSafeInstDir с ACL-проверкой, exe и маркер
    ; .blitz-stats-install с содержимым; недоверенная папка снимком не
    ; становится и не ведёт откат в HKLM/elevated PowerShell, поиск
    ; продолжается следующим кустом. UninstallString пересобирается.
    ${If} $PrevInstallLocation != ""
      StrCpy $0 $PrevInstallLocation
      StrCpy $TrustedPrevSource "${ROOT}" ; 2.3.1 ярус доверия прежней папки
      Call IsTrustedPrevDir
      ${If} $PrevTrusted == 1
        StrCpy $PrevInstallLocation $0
        StrCpy $PrevInstallLocationSource "${ROOT}"
        StrCpy $PrevUninstallString "$\"$PrevInstallLocation\Uninstall.exe$\""
        ReadRegStr $PrevDisplayIcon ${ROOT} "${UNINST_KEY}" "DisplayIcon"
        ${If} $PrevDisplayIcon != "$PrevInstallLocation\icon.ico"
          StrCpy $PrevDisplayIcon ""
        ${EndIf}
        ; ПBA234: дата — цифры и календарная валидность, версия —
        ; кап 32 и формат, ссылки — из того же куста/вида, где
        ; нашлась прежняя копия (HKCU и 64-битный вид поименно), а
        ; не только из HKLM вида по умолчанию.
        ReadRegStr $PrevInstallDate ${ROOT} "${UNINST_KEY}" "InstallDate"
        StrCpy $PrevSnapValue $PrevInstallDate
        Call ValidatePrevInstallDate234
        StrCpy $PrevInstallDate $PrevSnapValue
        ReadRegStr $PrevRegDisplayVersion ${ROOT} "${UNINST_KEY}" "DisplayVersion"
        StrCpy $PrevSnapValue $PrevRegDisplayVersion
        Call ValidatePrevVersion234
        StrCpy $PrevRegDisplayVersion $PrevSnapValue
        ReadRegStr $PrevUrlInfoAbout ${ROOT} "${UNINST_KEY}" "URLInfoAbout"
        StrCpy $PrevSnapValue $PrevUrlInfoAbout
        Call ValidatePrevUrl234
        StrCpy $PrevUrlInfoAbout $PrevSnapValue
        ReadRegStr $PrevHelpLink ${ROOT} "${UNINST_KEY}" "HelpLink"
        StrCpy $PrevSnapValue $PrevHelpLink
        Call ValidatePrevUrl234
        StrCpy $PrevHelpLink $PrevSnapValue
        ClearErrors
        ReadRegDWORD $PrevEstimatedSize ${ROOT} "${UNINST_KEY}" "EstimatedSize"
        IfErrors 0 +2
          StrCpy $PrevEstimatedSize 0
        ${If} $PrevEstimatedSize < 0
        ${OrIf} $PrevEstimatedSize > 10000000
          StrCpy $PrevEstimatedSize 0
        ${EndIf}
        ReadRegStr $PrevAppPath ${ROOT} "Software\Microsoft\Windows\CurrentVersion\App Paths\${APPNAME}.exe" ""
        ${If} $PrevAppPath != "$PrevInstallLocation\${APPNAME}.exe"
          StrCpy $PrevAppPath ""
        ${EndIf}
      ${Else}
        StrCpy $PrevInstallLocation ""
        StrCpy $PrevInstallLocationSource ""
        StrCpy $PrevUninstallString ""
      ${EndIf}
    ${Else}
      StrCpy $PrevUninstallString ""
    ${EndIf}
  ${EndIf}
!macroend
; DH2146D16-ZJF01: команда регистрации из снимка принимается только
; указывающей на exe проверенной прежней папки (в кавычках или без);
; чужая команда в HKLM при откате не восстанавливается.
!macro ValidatePrevCmd VAR
  ${If} ${VAR} != ""
    ${If} $PrevInstallLocation == ""
      StrCpy ${VAR} ""
    ${Else}
      StrLen $0 $PrevInstallLocation
      IntOp $0 $0 + 2
      StrCpy $1 ${VAR} $0
      IntOp $0 $0 - 1
      StrCpy $2 ${VAR} $0
      ${If} $1 != "$\"$PrevInstallLocation\"
      ${AndIf} $2 != "$PrevInstallLocation\"
        StrCpy ${VAR} ""
      ${EndIf}
    ${EndIf}
  ${EndIf}
!macroend
Section "Install"
  !insertmacro InstallerLogLine fv_section_start "Секция Install начата: INSTDIR=$INSTDIR, admin=$InstallerAdmin"
  ; Тихий переезд: вторая линия стража в самой секции — тихий OTA//S
  ; при живой непринятой прежней папке не ставится молча в папку по
  ; умолчанию (QC 21 Dec 2026 14:02 CET).
  Call GuardSilentMove
  ; П24SO234 (QC 05:44): структурная валидация папки — первым шагом
  ; секции после стража тихого переезда, до очистки отложенных
  ; удалений (запись HKLM PendingFileRenameOperations) и проверки
  ; места: явная недопустимая папка из командной строки (профиль,
  ; системная, корень) отказывает поименно, не отменив сначала чужие
  ; отложенные удаления под ней и не получив чужую причину нехватки
  ; места. 2.3.1: ACL папки вне системного Program Files не отказ, а
  ; обязательное ужесточение staging ниже (HardenDirAcl, fail-closed).
  ; PrevRelaunchDir здесь — из .onInit, как у GuardSilentMove выше.
  StrCpy $0 $INSTDIR
  Call IsSafeInstDirStructural
  ${If} $SafeDir == 0
    MessageBox MB_OK|MB_ICONSTOP "$(MsgSafeDir)" /SD IDOK
    ; П28LE28-LE01: OTA закрыл приложение — прежняя версия перезапускается.
    ${If} $OtaUpdated == 1
    ${AndIf} $PrevRelaunchDir != ""
      Call RelaunchPrevCopy
    ${EndIf}
    !insertmacro InstallerLogLine fv_safe_dir "Отказ установщика: недопустимая папка установки $INSTDIR, причина=$SafeDirReason, exit 2"
    SetErrorLevel 2
    Abort
  ${EndIf}
  StrCpy $INSTDIR $0
  Call GuardPendingDeletes ; П22PD232 до копирования: отложенные удаления прежней копии не снесут новую
  ; П23FS234 (QC 23:29): место проверяется до копирования и в тихом
  ; режиме: AddSize работает только на странице папки, тихая установка
  ; поверх несистемного диска падала посреди копирования общим текстом.
  ${DriveSpace} "$INSTDIR" "/D=F /S=K" $0
  ${If} $0 != ""
    StrLen $1 $0
    ${If} $1 <= 6
    ${AndIf} $0 < 363375
      !insertmacro InstallerLogLine fv_no_space "Не хватает свободного места: свободно $0 КБ, нужно 363375 КБ (INSTDIR=$INSTDIR)"
      MessageBox MB_OK|MB_ICONSTOP "$(MsgNoSpace)"
      SetErrorLevel 2
      Abort
    ${EndIf}
  ${Else}
    ; П24SO234 (QC 05:44): пустой DriveSpace — место неизвестно, а не
    ; достаточно: поименная строка лога и названное решение продолжать
    ; (копирование честно упадёт при настоящей нехватке), не молчание.
    !insertmacro InstallerLogLine fv_space_unknown "Свободное место для папки $INSTDIR проверить не удалось (DriveSpace вернул пустой результат, нужно 363375 КБ): место считается неизвестным, установка продолжается до копирования"
  ${EndIf}
  ; ПDT3-230: прежняя версия для отката реестра + место под staging:
  ; пик = старая папка + staging (2 копии), NSIS считает одну File-копию.
  ReadRegStr $PrevDisplayVersion HKLM "${UNINST_KEY}" "DisplayVersion"
  ${If} $PrevDisplayVersion == ""
    ReadRegStr $PrevDisplayVersion HKCU "${UNINST_KEY}" "DisplayVersion"
  ${EndIf}
  ${If} $PrevDisplayVersion == ""
  ${AndIf} ${RunningX64}
    SetRegView 64
    ReadRegStr $PrevDisplayVersion HKLM "${UNINST_KEY}" "DisplayVersion"
    ${If} $PrevDisplayVersion == ""
      ReadRegStr $PrevDisplayVersion HKCU "${UNINST_KEY}" "DisplayVersion"
    ${EndIf}
    SetRegView 32
  ${EndIf}
  ; ПBA234: версия цепочки кустов проходит ту же валидацию (кап 32
  ; и формат), что версия снимка и маркера; мусорная версия реестр
  ; не дополняет, а уступает место маркеру ниже.
  StrCpy $PrevSnapValue $PrevDisplayVersion
  Call ValidatePrevVersion234
  StrCpy $PrevDisplayVersion $PrevSnapValue
  ; HY05: snapshot Run/протокола до перезаписи в секции. Ссылки
  ; ПBA234 читаются снимком из куста найденной прежней копии ниже,
  ; а не только из HKLM вида по умолчанию, как раньше.
  ; П23RB234: пустой снимок версии из реестра дополняется маркером
  ; прежней папки — откат не заявит новую версию поверх прежних файлов.
  ; ПBA234: версия маркера — с тем же капом 32 и проверкой формата,
  ; что версия из реестра, дословно в версию и имя программы при
  ; откате не пишется; хвостовые CR/LF старого маркера срезаются.
  ${If} $PrevDisplayVersion == ""
  ${AndIf} ${FileExists} "$INSTDIR\.blitz-stats-install"
    ClearErrors
    FileOpen $3 "$INSTDIR\.blitz-stats-install" r
    ${IfNot} ${Errors}
      FileRead $3 $4
      FileClose $3
      StrCpy $5 $4 12
      ${If} $5 == "Blitz Stats "
        StrCpy $PrevDisplayVersion $4 "" 12
        ba234_marker_trim:
          StrLen $6 $PrevDisplayVersion
          ${If} $6 > 0
            IntOp $6 $6 - 1
            StrCpy $7 $PrevDisplayVersion 1 $6
            ${If} $7 == "$\r"
            ${OrIf} $7 == "$\n"
              StrCpy $PrevDisplayVersion $PrevDisplayVersion $6
              Goto ba234_marker_trim
            ${EndIf}
          ${EndIf}
        StrCpy $PrevSnapValue $PrevDisplayVersion
        Call ValidatePrevVersion234
        StrCpy $PrevDisplayVersion $PrevSnapValue
      ${EndIf}
    ${EndIf}
  ${EndIf}
  ReadRegStr $PrevRunElectron HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "electron.app.${APPNAME}"
  ReadRegStr $PrevRunApp HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${APPNAME}"
  ReadRegStr $PrevProtocolCmd HKCU "Software\Classes\blitz-stats\shell\open\command" ""
  ; П23FS232: File /r дистрибутива ниже уже даёт секции размер
  ; распакованной копии (~362351 КБ); AddSize прибавляется поверх
  ; размера файлов секции, поэтому здесь только небольшой запас
  ; на extra-файлы, а не вторая копия: прежняя папка уже на диске
  ; и переименовывается без копирования, свободное место нужно
  ; под одну промежуточную копию. build-makensis сверяет порог
  ; portable с реальным dist (>5% — сборка останавливается).
  AddSize 1024
  ; Ярлыки — для всех пользователей (установка в Program Files, admin).
  SetShellVarContext all
  ; DH1629-KM02/KM12: snapshot прежней регистрации и ярлыков ДО
  ; перезаписи реестра/ярлыков — откат и уважение отсутствия ярлыка.
  StrCpy $PrevInstallLocation ""
  StrCpy $PrevInstallLocationSource ""
  StrCpy $PrevRegDisplayVersion ""
  ; ПBA234: все поля снимка сбрасываются поименно до поиска прежней
  ; копии — снимок не наследует значения прошлого чтения.
  StrCpy $PrevInstallDate ""
  StrCpy $PrevEstimatedSize 0
  StrCpy $PrevUrlInfoAbout ""
  StrCpy $PrevHelpLink ""
  StrCpy $PrevDisplayIcon ""
  StrCpy $PrevUninstallString ""
  StrCpy $PrevAppPath ""
  !insertmacro SnapshotPrevInstallLocation HKLM hklm32
  !insertmacro SnapshotPrevInstallLocation HKCU hkcu32
  ${If} ${RunningX64}
    SetRegView 64
    !insertmacro SnapshotPrevInstallLocation HKLM hklm64
    !insertmacro SnapshotPrevInstallLocation HKCU hkcu64
    SetRegView 32
  ${EndIf}
  ; ПBA234: прежняя копия не нашлась ни в одном кусте (например,
  ; регистрация HKLM без живого InstallLocation поверх той же
  ; папки) — дата, размер и ссылки запасным снимком берутся из
  ; HKLM вида по умолчанию, который секция перезапишет, с той же
  ; валидацией; при найденной копии запасной снимок не примешивается
  ; к её кусту.
  ${If} $PrevInstallLocation == ""
    ReadRegStr $PrevInstallDate HKLM "${UNINST_KEY}" "InstallDate"
    StrCpy $PrevSnapValue $PrevInstallDate
    Call ValidatePrevInstallDate234
    StrCpy $PrevInstallDate $PrevSnapValue
    ClearErrors
    ReadRegDWORD $PrevEstimatedSize HKLM "${UNINST_KEY}" "EstimatedSize"
    IfErrors 0 +2
      StrCpy $PrevEstimatedSize 0
    ${If} $PrevEstimatedSize < 0
    ${OrIf} $PrevEstimatedSize > 10000000
      StrCpy $PrevEstimatedSize 0
    ${EndIf}
    ReadRegStr $PrevUrlInfoAbout HKLM "${UNINST_KEY}" "URLInfoAbout"
    StrCpy $PrevSnapValue $PrevUrlInfoAbout
    Call ValidatePrevUrl234
    StrCpy $PrevUrlInfoAbout $PrevSnapValue
    ReadRegStr $PrevHelpLink HKLM "${UNINST_KEY}" "HelpLink"
    StrCpy $PrevSnapValue $PrevHelpLink
    Call ValidatePrevUrl234
    StrCpy $PrevHelpLink $PrevSnapValue
  ${EndIf}
  StrCpy $PrevAssocSnapshot 1
  ReadRegStr $PrevReplayCmd HKLM "Software\Classes\BlitzStats.Replay\shell\open\command" ""
  ReadRegStr $PrevLicenseCmd HKLM "Software\Classes\BlitzStats.License\shell\open\command" ""
  ReadRegStr $PrevProtocolProgIdCmd HKLM "Software\Classes\BlitzStats.Protocol\shell\open\command" ""
  ReadRegStr $PrevHklmProtocolCmd HKLM "Software\Classes\blitz-stats\shell\open\command" ""
  ReadRegStr $PrevAppPathDir HKLM "Software\Microsoft\Windows\CurrentVersion\App Paths\${APPNAME}.exe" "Path" ; DH0744D16-WY02 снимок регистрации до перезаписи секцией
  ReadRegStr $PrevCapsAppName HKLM "Software\BlitzStats\Capabilities" "ApplicationName" ; П23CAP232 снимок Capabilities до перезаписи
  ReadRegStr $PrevCapsAppDesc HKLM "Software\BlitzStats\Capabilities" "ApplicationDescription" ; П23CAP232
  ReadRegStr $PrevCapsReplay HKLM "Software\BlitzStats\Capabilities\FileAssociations" ".wotbreplay" ; П23CAP232
  ReadRegStr $PrevCapsLicense HKLM "Software\BlitzStats\Capabilities\FileAssociations" ".blitz-license" ; П23CAP232
  ReadRegStr $PrevCapsUrl HKLM "Software\BlitzStats\Capabilities\URLAssociations" "blitz-stats" ; П23CAP232
  ReadRegStr $PrevRegisteredApp HKLM "Software\RegisteredApplications" "${APPNAME}" ; П23CAP232
  !insertmacro ValidatePrevCmd $PrevReplayCmd ; DH2146D16-ZJF01
  !insertmacro ValidatePrevCmd $PrevLicenseCmd
  !insertmacro ValidatePrevCmd $PrevProtocolProgIdCmd
  !insertmacro ValidatePrevCmd $PrevHklmProtocolCmd
  ${If} $PrevAppPathDir != $PrevInstallLocation
    StrCpy $PrevAppPathDir ""
  ${EndIf}
  StrCpy $PrevDesktopShortcut 0
  StrCpy $PrevDesktopShortcutAll 0
  StrCpy $PrevDesktopShortcutUser 0
  StrCpy $ForeignDesktopAll 0
  StrCpy $ForeignDesktopUser 0
  StrCpy $ForeignStartAll 0
  StrCpy $PrevDesktopShortcutArgs ""
  ; П23SC234 снимок владения по цели ярлыка (та же проба, что
  ; аргументы): чужая цель — ручной ярлык, не удаляется и не
  ; перецеливается; своя цель на любом рабочем столе — прежний.
  ${If} ${FileExists} "$DESKTOP\${APPNAME}.lnk"
    StrCpy $R9 "$DESKTOP\${APPNAME}.lnk"
    Call ReadShortcutArgs
    ${If} $ShortcutTargetOk == 1
      StrCpy $PrevDesktopShortcut 1
      StrCpy $PrevDesktopShortcutAll 1
      StrCpy $PrevDesktopShortcutArgs $R8
    ${Else}
      StrCpy $ForeignDesktopAll 1
    ${EndIf}
  ${EndIf}
  SetShellVarContext current
  ${If} ${FileExists} "$DESKTOP\${APPNAME}.lnk"
    StrCpy $R9 "$DESKTOP\${APPNAME}.lnk"
    Call ReadShortcutArgs
    ${If} $ShortcutTargetOk == 1
      StrCpy $PrevDesktopShortcut 1
      StrCpy $PrevDesktopShortcutUser 1
      ${If} $PrevDesktopShortcutArgs == ""
        StrCpy $PrevDesktopShortcutArgs $R8
      ${EndIf}
    ${Else}
      StrCpy $ForeignDesktopUser 1
    ${EndIf}
  ${EndIf}
  SetShellVarContext all
  StrCpy $PrevStartShortcut 0
  StrCpy $PrevStartShortcutPerUser 0
  StrCpy $PrevStartShortcutArgs ""
  StrCpy $PrevStartShortcutAll 0 ; ПAM234 снимок «Пуск» поименно по контекстам
  StrCpy $PrevStartShortcutArgsPerUser ""
  StrCpy $PrevStartUninstallAll 0
  StrCpy $PrevStartUninstallPerUser 0
  StrCpy $PrevStartFolderAll 0
  StrCpy $PrevStartFolderPerUser 0
  StrCpy $ForeignStartPerUser 0
  ; П23SC234 «Пуск» тоже по цели: чужая цель all-users не
  ; перезаписывается, per-user своя копия снимается с аргументами.
  ${If} ${FileExists} "$SMPROGRAMS\${APPNAME}\*.*"
    StrCpy $PrevStartFolderAll 1
  ${EndIf}
  ${If} ${FileExists} "$SMPROGRAMS\${APPNAME}\$(MsgUninstallLnk).lnk"
  ${OrIf} ${FileExists} "$SMPROGRAMS\${APPNAME}\Удалить ${APPNAME}.lnk"
  ${OrIf} ${FileExists} "$SMPROGRAMS\${APPNAME}\Uninstall ${APPNAME}.lnk"
  ${OrIf} ${FileExists} "$SMPROGRAMS\${APPNAME}\Видалити ${APPNAME}.lnk"
    StrCpy $PrevStartUninstallAll 1
  ${EndIf}
  ${If} ${FileExists} "$SMPROGRAMS\${APPNAME}\${APPNAME}.lnk"
    StrCpy $R9 "$SMPROGRAMS\${APPNAME}\${APPNAME}.lnk"
    Call ReadShortcutArgs
    ${If} $ShortcutTargetOk == 1
      StrCpy $PrevStartShortcut 1
      StrCpy $PrevStartShortcutAll 1
      StrCpy $PrevStartShortcutArgs $R8
    ${Else}
      StrCpy $ForeignStartAll 1
    ${EndIf}
  ${EndIf}
  SetShellVarContext current
  ${If} ${FileExists} "$SMPROGRAMS\${APPNAME}\*.*"
    StrCpy $PrevStartFolderPerUser 1
  ${EndIf}
  ${If} ${FileExists} "$SMPROGRAMS\${APPNAME}\$(MsgUninstallLnk).lnk"
  ${OrIf} ${FileExists} "$SMPROGRAMS\${APPNAME}\Удалить ${APPNAME}.lnk"
  ${OrIf} ${FileExists} "$SMPROGRAMS\${APPNAME}\Uninstall ${APPNAME}.lnk"
  ${OrIf} ${FileExists} "$SMPROGRAMS\${APPNAME}\Видалити ${APPNAME}.lnk"
    StrCpy $PrevStartUninstallPerUser 1
  ${EndIf}
  ${If} ${FileExists} "$SMPROGRAMS\${APPNAME}\${APPNAME}.lnk"
    StrCpy $R9 "$SMPROGRAMS\${APPNAME}\${APPNAME}.lnk"
    Call ReadShortcutArgs
    ${If} $ShortcutTargetOk == 1
      StrCpy $PrevStartShortcut 1
      StrCpy $PrevStartShortcutPerUser 1
      StrCpy $PrevStartShortcutArgsPerUser $R8
      ${If} $PrevStartShortcutArgs == ""
        StrCpy $PrevStartShortcutArgs $R8
      ${EndIf}
    ${Else}
      StrCpy $ForeignStartPerUser 1
    ${EndIf}
  ${EndIf}
  SetShellVarContext all
  ; П28LE28-LE01: папка прежней версии для перезапуска при OTA-отказе:
  ; зарегистрированная, иначе INSTDIR с нашим маркером и exe.
  StrCpy $PrevRelaunchDir $PrevInstallLocation
  StrCpy $PrevRelaunchSource $PrevInstallLocationSource
  ${If} $PrevRelaunchDir == ""
  ${AndIf} ${FileExists} "$INSTDIR\.blitz-stats-install"
  ${AndIf} ${FileExists} "$INSTDIR\${APPNAME}.exe"
    StrCpy $PrevRelaunchDir $INSTDIR
    ; Без снимка реестра ярус строжайший (HKCU): системный Program
    ; Files и строгий ACL пройдут повторную проверку, недоверенная
    ; папка ручного выбора перезапуском не станет.
    StrCpy $PrevRelaunchSource "HKCU"
  ${EndIf}
  ; П25DF-RL01: $DesktopShortcut здесь НЕ затирается прежним значением:
  ; он уже предвыбран в .onInit по снимку (OTA/тихая) или выбран
  ; пользователем на странице (ручная переустановка).
  ; П24SO234: структурная валидация папки уже первым шагом секции
  ; (после GuardSilentMove, до очистки отложенных удалений и места);
  ; здесь только вычисление ужесточения ACL канонической папки
  ; (CheckSystemPF читает кандидат из $0, как в TryPrevDir).
  StrCpy $0 $INSTDIR
  Call CheckSystemPF
  ${If} $InSystemPF == 1
    StrCpy $InstDirNeedsHarden 0
  ${Else}
    StrCpy $InstDirNeedsHarden 1
    DetailPrint "Папка установки $INSTDIR вне системного Program Files: ACL будет ужесточён (владелец Administrators, Users только чтение) до копирования файлов."
  ${EndIf}
  ; ПIMAX230: существующая папка — пустая или наша (маркер с версией
  ; или legacy exe+Uninstall.exe). Чужая непустая папка при ручном
  ; выборе не поглощается swap'ом, а версия из маркера проверяется
  ; на downgrade и здесь (TryPrevDir покрывает только реестр).
  IfFileExists "$INSTDIR" 0 instdir_guard_done
    System::Call 'kernel32::GetFileAttributesW(w "$INSTDIR") i.r2'
    ${If} $2 != -1
      IntOp $3 $2 & 16
      ${If} $3 == 0
        Goto instdir_foreign
      ${EndIf}
    ${EndIf}
    IfFileExists "$INSTDIR\.blitz-stats-install" 0 instdir_guard_legacy
      ClearErrors
      FileOpen $3 "$INSTDIR\.blitz-stats-install" r
      IfErrors instdir_foreign
      FileRead $3 $4
      FileClose $3
      StrCpy $5 $4 12
      ${If} $5 != "Blitz Stats "
        Goto instdir_foreign
      ${EndIf}
      StrCpy $9 $4 "" 12
      Call CheckInstalledVersion
      Goto instdir_guard_done
    instdir_guard_legacy:
    IfFileExists "$INSTDIR\Blitz Stats.exe" 0 instdir_guard_empty
    IfFileExists "$INSTDIR\Uninstall.exe" instdir_guard_done instdir_foreign
    instdir_guard_empty:
    FindFirst $R7 $R8 "$INSTDIR\*.*"
    instdir_guard_loop:
      ${If} $R8 == ""
        Goto instdir_guard_empty_done
      ${EndIf}
      ${If} $R8 != "."
      ${AndIf} $R8 != ".."
        FindClose $R7
        Goto instdir_foreign
      ${EndIf}
      FindNext $R7 $R8
      Goto instdir_guard_loop
    instdir_guard_empty_done:
    FindClose $R7
    Goto instdir_guard_done
    instdir_foreign:
    MessageBox MB_OK|MB_ICONSTOP "$(MsgForeignDir)" /SD IDOK
    ; П28LE28-LE01: OTA закрыл приложение — прежняя версия перезапускается.
    ${If} $OtaUpdated == 1
    ${AndIf} $PrevRelaunchDir != ""
      Call RelaunchPrevCopy
    ${EndIf}
    !insertmacro InstallerLogLine fv_foreign_dir "Отказ установщика: папка $INSTDIR не пуста и не является установкой Blitz Stats, exit 2"
    Abort
  instdir_guard_done:
  ; DH2146D16-ZJF03: журнал попытки — installer-started до ожидания
  ; закрытия при OTA, а не после него (тихий OTA виден в журнале).
  StrCpy $UpdateMarkerDirReady 1
  StrCpy $R9 "installer-started"
  StrCpy $R8 "null"
  Call WriteUpdateAttemptMarker
  ; ПИНСТ230: запущенное приложение не перезаписываем (залоченные
  ; файлы = полуобновление при новой записи в реестре).
  check_running:
  Call CheckAppRunning
  ${If} $AppRunning == 1
    ; OTA: приложение само закрывается после спавна установщика — ждём
    ; вместо диалога в тихом режиме. DH2146D16-ZJF03: общий дедлайн
    ; 20 секунд от старта ожидания, включая время самих проверок
    ; CheckAppRunning (job+fallback по 4 с), а не счётчик итераций.
    ${If} $OtaUpdated == 1
      StrCpy $6 0
      ota_wait:
      Sleep 500
      IntOp $6 $6 + 500
      System::Call "kernel32::GetTickCount()i.r8"
      Call CheckAppRunning
      System::Call "kernel32::GetTickCount()i.r9"
      IntOp $9 $9 - $8
      ${If} $9 > 0
        IntOp $6 $6 + $9
      ${EndIf}
      ${If} $AppRunning != 1
        Goto running_ok
      ${EndIf}
      ${If} $6 < 20000
        Goto ota_wait
      ${EndIf}
      ; CW11-230: OTA не дождалась закрытия: приложение, закрытое
      ; main ради обновления, перезапускаем, а не оставляем закрытым.
      ; Доверие папке перезапуска: только RelaunchPrevCopy, не голый
      ; $INSTDIR (та же папка могла быть непринятой HKCU-регистрацией).
      Call RelaunchPrevCopy
      ${If} $PrevRelaunchOk == 1
        !insertmacro InstallerLogLine fv_ota_wait_a "Отказ установщика: OTA не дождалась закрытия приложения за 20 с, прежняя версия перезапущена, exit 2"
      ${Else}
        !insertmacro InstallerLogLine fv_ota_wait_b "Отказ установщика: OTA не дождалась закрытия приложения за 20 с, прежняя версия НЕ перезапущена (доверенной папки перезапуска нет, причина поименно выше), exit 2"
      ${EndIf}
      Abort
    ${EndIf}
    !insertmacro InstallerLogLine fv_running "Blitz Stats запущен из $INSTDIR: установка ждёт закрытия, в тихом режиме отказ exit 2"
    MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "$(MsgRunning)" /SD IDCANCEL IDRETRY check_running
    Abort
  ${EndIf}
  running_ok:
  !insertmacro InstallerLogLine fv_running_ok "Проверка запущенного приложения пройдена: AppRunning=$AppRunning, INSTDIR=$INSTDIR"
  StrCpy $UpdateMarkerDirReady 1
  StrCpy $R9 "installer-started"
  StrCpy $R8 "null"
  Call WriteUpdateAttemptMarker
  ; CW04-230: атомарная установка через staging/rollback. Новые файлы
  ; распаковываются и проверяются в соседней staging-папке; прежняя
  ; версия не трогается до swap'а Rename'ами на том же томе. Ошибка
  ; копирования/версии оставляет прежнюю установку целой, ошибка после
  ; swap'а откатывает папку из backup.
  StrCpy $StagingDir "$INSTDIR.blitz-staging"
  StrCpy $BackupDir "$INSTDIR.blitz-backup"
  StrCpy $BackupKeep 0
  ; Ф56Z: текущий каталог унаследован от запускающего процесса и
  ; мог оказаться внутри INSTDIR/staging/backup (запуск установщика
  ; из папки приложения): Rename/RMDir текущего каталога Windows
  ; запрещает. Выходим до чистки остатков и восстановления backup.
  SetOutPath "$WINDIR"
  ; Остатки прерванной установки: только наши (маркер), чужие папки с
  ; такими именами не удаляем рекурсивно — честный Abort.
  IfFileExists "$StagingDir" 0 staging_absent
    IfFileExists "$StagingDir\.blitz-stats-staging" 0 staging_foreign
    ; ПDT3-230: содержимое маркера, а не только существование: пустой
    ; подложенный маркер в чужой папке не авторизует RMDir /r как admin.
    ClearErrors
    FileOpen $3 "$StagingDir\.blitz-stats-staging" r
    IfErrors staging_foreign
    FileRead $3 $4
    FileClose $3
    StrCpy $5 $4 20
    ${If} $5 != "Blitz Stats staging "
      Goto staging_foreign
    ${EndIf}
    ; HY16: junction staging не ведёт RMDir /r в цель как admin.
    System::Call 'kernel32::GetFileAttributesW(w "$StagingDir") i.r2'
    ${If} $2 != -1
      IntOp $3 $2 & 1024
      ${If} $3 != 0
        Goto staging_foreign
      ${EndIf}
    ${EndIf}
    RMDir /r "$StagingDir"
    Goto staging_absent
    staging_foreign:
    MessageBox MB_OK|MB_ICONSTOP "$(MsgStagingForeign)" /SD IDOK
    ; П28LE28-LE01: OTA закрыл приложение — прежняя версия перезапускается.
    ${If} $OtaUpdated == 1
    ${AndIf} $PrevRelaunchDir != ""
      Call RelaunchPrevCopy
    ${EndIf}
    !insertmacro InstallerLogLine fv_staging_foreign "Отказ установщика: папка $StagingDir существует и не является staging Blitz Stats, exit 2"
    Abort
  staging_absent:
  IfFileExists "$BackupDir" 0 backup_absent
    IfFileExists "$BackupDir\.blitz-stats-backup" 0 backup_foreign
    ClearErrors
    FileOpen $3 "$BackupDir\.blitz-stats-backup" r
    IfErrors backup_foreign
    FileRead $3 $4
    FileClose $3
    StrCpy $5 $4 19
    ${If} $5 != "Blitz Stats backup "
      Goto backup_foreign
    ${EndIf}
    System::Call 'kernel32::GetFileAttributesW(w "$BackupDir") i.r2'
    ${If} $2 != -1
      IntOp $3 $2 & 1024
      ${If} $3 != 0
        Goto backup_foreign
      ${EndIf}
    ${EndIf}
    IfFileExists "$INSTDIR\Blitz Stats.exe" backup_stale
      ; Swap прервался между Rename'ами: прежняя версия только в backup.
      ; П22BKP232: папка установки может существовать без exe
      ; (антивирус/ручное удаление/частичная чистка) — Rename backup
      ; на существующую папку Windows не выполняет, повторный запуск
      ; детерминированно повторял тот же отказ. Пустая папка убирается
      ; RMDir без /r, доказанно наша неполная (маркер установки)
      ; уезжает в соседнюю incomplete и её файлы пользователя
      ; возвращаются MoveBackExtras, чужая непустая не трогается и
      ; отказ честно называет её препятствием.
      StrCpy $IncompleteDir "$INSTDIR.blitz-incomplete"
      IfFileExists "$INSTDIR" 0 backup_restore_rename
        System::Call 'kernel32::GetFileAttributesW(w "$INSTDIR") i.r2'
        ${If} $2 != -1
          IntOp $3 $2 & 1024
          ${If} $3 != 0
            Goto backup_restore_blocked
          ${EndIf}
        ${EndIf}
        RMDir "$INSTDIR"
        IfFileExists "$INSTDIR" 0 backup_restore_rename
        IfFileExists "$INSTDIR\.blitz-stats-install" 0 backup_restore_blocked
        ClearErrors
        FileOpen $3 "$INSTDIR\.blitz-stats-install" r
        IfErrors backup_restore_blocked
        FileRead $3 $4
        FileClose $3
        StrCpy $5 $4 12
        ${If} $5 != "Blitz Stats "
          Goto backup_restore_blocked
        ${EndIf}
        IfFileExists "$IncompleteDir" backup_restore_blocked
        ClearErrors
        Rename "$INSTDIR" "$IncompleteDir"
        IfErrors backup_restore_blocked
        !insertmacro InstallerLogLine fv_backup_incomplete_aside "Неполная папка установки без exe убрана в $IncompleteDir перед восстановлением backup в $INSTDIR"
      backup_restore_rename:
      ClearErrors
      Rename "$BackupDir" "$INSTDIR"
      IfErrors backup_restore_failed
      Delete "$INSTDIR\.blitz-stats-backup"
      IfFileExists "$IncompleteDir\.blitz-stats-install" 0 backup_absent
        ; Файлы пользователя из неполной папки возвращаются в
        ; восстановленную прежнюю версию тем же MoveBackExtras;
        ; не вернулось — incomplete сохранена, установка остановлена.
        StrCpy $BackupDir $IncompleteDir
        Call MoveBackExtras
        ${If} $BackupKeep == 1
          MessageBox MB_OK|MB_ICONSTOP "$(MsgBackupLeft)" /SD IDOK
          ${If} $OtaUpdated == 1
          ${AndIf} $PrevRelaunchDir != ""
            Call RelaunchPrevCopy
          ${EndIf}
          !insertmacro InstallerLogLine fv_backup_incomplete_left "Отказ установщика: в $IncompleteDir остались невозвращённые файлы неполной установки, прежняя версия возвращена в $INSTDIR, exit 2"
          Abort
        ${EndIf}
        RMDir /r "$IncompleteDir"
        StrCpy $BackupDir "$INSTDIR.blitz-backup"
      Goto backup_absent
    backup_stale:
    ; ПDT3-230: crash после swap, до MoveBackExtras: сначала попытка
    ; вернуть файлы пользователя, и только потом удаление backup.
    ; Не вернулось (BackupKeep) — установка останавливается, backup
    ; с файлами пользователя не удаляется молча.
    Call MoveBackExtras
    ${If} $BackupKeep == 1
      MessageBox MB_OK|MB_ICONSTOP "$(MsgBackupLeft)" /SD IDOK
      ; П28LE28-LE01: OTA закрыл приложение — прежняя версия перезапускается.
      ${If} $OtaUpdated == 1
      ${AndIf} $PrevRelaunchDir != ""
        Call RelaunchPrevCopy
      ${EndIf}
      !insertmacro InstallerLogLine fv_backup_left "Отказ установщика: в $BackupDir остались невозвращённые файлы прежней установки, exit 2"
      Abort
    ${EndIf}
    RMDir /r "$BackupDir"
    Goto backup_absent
    backup_foreign:
    MessageBox MB_OK|MB_ICONSTOP "$(MsgBackupForeign)" /SD IDOK
    ; П28LE28-LE01: OTA закрыл приложение — прежняя версия перезапускается.
    ${If} $OtaUpdated == 1
    ${AndIf} $PrevRelaunchDir != ""
      Call RelaunchPrevCopy
    ${EndIf}
    !insertmacro InstallerLogLine fv_backup_foreign "Отказ установщика: папка $BackupDir существует и не является backup Blitz Stats, exit 2"
    Abort
    backup_restore_failed:
    ; Прежняя версия только в backup, вернуть её не удалось: это не
    ; чужая папка. Покупатель видит, где прежняя версия и что
    ; повторный запуск повторит восстановление.
    MessageBox MB_OK|MB_ICONSTOP "$(MsgBackupRestoreFailed)" /SD IDOK
    ${If} $OtaUpdated == 1
    ${AndIf} $PrevRelaunchDir != ""
      Call RelaunchPrevCopy
    ${EndIf}
    !insertmacro InstallerLogLine fv_backup_restore_failed "Отказ установщика: прежняя версия не возвращена из $BackupDir в $INSTDIR, сохранена в $BackupDir, восстановление — повторный запуск установщика, exit 2"
    Abort
    backup_restore_blocked:
    ; П22BKP232: препятствие поименно — существующая папка $INSTDIR,
    ; повтор без её ручного удаления/переименования не обещается.
    MessageBox MB_OK|MB_ICONSTOP "$(MsgBackupRestoreBlocked)" /SD IDOK
    ${If} $OtaUpdated == 1
    ${AndIf} $PrevRelaunchDir != ""
      Call RelaunchPrevCopy
    ${EndIf}
    !insertmacro InstallerLogLine fv_backup_restore_blocked "Отказ установщика: восстановлению прежней версии из $BackupDir мешает существующая папка $INSTDIR (не пуста и не доказано наша), прежняя версия сохранена в $BackupDir, exit 2"
    Abort
  backup_absent:
  ; Ф56W: fv_copy_failed раньше сливал десять причин в одну строку
  ; (CreateDirectory staging в Program Files — первая запись туда и
  ; главный подозреваемый при не-elevated процессе — неотличим от
  ; File /r). Каждая фаза называет себя в $StagingPhase до операции,
  ; отказ в логе поименен фазой, а не общим «копирование не удалось».
  StrCpy $StagingPhase "create-staging-dir"
  ClearErrors
  CreateDirectory "$StagingDir"
  IfErrors staging_failed
  ; 2.3.1: ACL staging ужесточается ДО маркера и копирования: файлы
  ; наследуют защищённый DACL, подмена содержимого обычным
  ; пользователем во время установки и после swap закрыта. Отказ —
  ; Abort до swap, прежняя установка не тронута.
  ${If} $InstDirNeedsHarden == 1
    StrCpy $StagingPhase "harden-staging-acl"
    StrCpy $3 $StagingDir
    !insertmacro HardenDirAcl staging_harden
    ${If} $HardenOk != 1
      SetOutPath "$WINDIR"
      RMDir /r "$StagingDir"
      MessageBox MB_OK|MB_ICONSTOP "$(MsgHardenFailed)" /SD IDOK
      ${If} $OtaUpdated == 1
      ${AndIf} $PrevRelaunchDir != ""
        Call RelaunchPrevCopy
      ${EndIf}
      !insertmacro InstallerLogLine fv_harden_failed "Отказ установщика: ACL папки $INSTDIR не ужесточён (staging $StagingDir), установка вне системного Program Files запрещена, exit 2"
      Abort
    ${EndIf}
    DetailPrint "ACL папки установки ужесточён: владелец Administrators, Users только чтение/исполнение."
  ${EndIf}
  StrCpy $StagingPhase "open-staging-marker"
  ClearErrors
  FileOpen $0 "$StagingDir\.blitz-stats-staging" w
  IfErrors staging_failed
  StrCpy $StagingPhase "write-staging-marker"
  ClearErrors
  FileWrite $0 "Blitz Stats staging ${VERSION}"
  IfErrors staging_failed
  FileClose $0
  SetOutPath "$StagingDir"
  StrCpy $StagingPhase "copy-file-r"
  ClearErrors
  File /r /x .blitz-stats-install /x .blitz-stats-staging /x .blitz-stats-backup /x *.blitz-repair-tmp /x *.blitz-repair-tmp-* /x *.blitz-repair-bak /x *.blitz-repair-bak-* "${__FILEDIR__}\dist\win-unpacked\*" ; DH1946D16-ZHS02 маркеры установки из dist в staging не едут, как portable
  IfErrors copy_failed
  ; QC 12:14 CET: вторая линия в собственной свежей staging —
  ; остаток ремонта из dist покупателю не едет.
  Delete "$StagingDir\*.blitz-repair-tmp"
  Delete "$StagingDir\*.blitz-repair-tmp-*"
  Delete "$StagingDir\*.blitz-repair-bak"
  Delete "$StagingDir\*.blitz-repair-bak-*"
  StrCpy $StagingPhase "staging-exe-missing"
  IfFileExists "$StagingDir\Blitz Stats.exe" 0 staging_failed
  ; ПBI12-230: версия скопированного exe сверяется с VERSION до swap'а
  ; и записи реестра — устаревший dist не уедет под чужой версией.
  ${GetFileVersion} "$StagingDir\Blitz Stats.exe" $0
  ${If} "${VERSION}" != "0.0.0-dev"
    ; Ф56P: electron-builder 26 (resedit) пишет FileVersion строкой
    ; ровно VERSION (2.3.0, для beta — полная), rcedit писал
    ; VERSION_NUMERIC.0; обе формы — та же версия, чужая (.1 и т.п.)
    ; по-прежнему Abort.
    ${If} $0 != "${VERSION}"
    ${AndIf} $0 != "${VERSION_NUMERIC}.0"
      SetOutPath "$WINDIR" ; Ф56Z: cwd=staging, иначе RMDir оставит пустую папку
      RMDir /r "$StagingDir"
      MessageBox MB_OK|MB_ICONSTOP "$(MsgVersionMismatch)" /SD IDOK
      ; П28LE28-LE01: OTA закрыл приложение — прежняя версия перезапускается.
      ${If} $OtaUpdated == 1
      ${AndIf} $PrevRelaunchDir != ""
        Call RelaunchPrevCopy
      ${EndIf}
      !insertmacro InstallerLogLine fv_version_mismatch "Отказ установщика: версия файлов приложения $0 не совпадает с версией установщика ${VERSION}, exit 2"
      Abort
    ${EndIf}
  ${EndIf}
  StrCpy $StagingPhase "copy-icon"
  ClearErrors
  File "${__FILEDIR__}\src\assets\icon.ico"
  IfErrors staging_failed
  StrCpy $StagingPhase "copy-refresh-taskbar-icon"
  ClearErrors
  File "${__FILEDIR__}\src\tools\refresh-taskbar-icon.ps1"
  IfErrors staging_failed
  StrCpy $StagingPhase "write-uninstaller"
  ClearErrors
  WriteUninstaller "$StagingDir\Uninstall.exe"
  IfErrors staging_failed
  ; Маркер нашей установки: следующий установщик/деинсталлятор
  ; проверяет его содержимое, а не верит реестру на слово (ПИНСТ230).
  StrCpy $StagingPhase "open-install-marker"
  ClearErrors
  FileOpen $0 "$StagingDir\.blitz-stats-install" w
  IfErrors staging_failed
  StrCpy $StagingPhase "write-install-marker"
  ClearErrors
  FileWrite $0 "Blitz Stats ${VERSION}"
  IfErrors staging_failed
  FileClose $0
  ; HY06: read-back маркера до swap'а — пустой маркер не уедет в INSTDIR.
  StrCpy $StagingPhase "readback-install-marker"
  ClearErrors
  FileOpen $0 "$StagingDir\.blitz-stats-install" r
  IfErrors staging_failed
  FileRead $0 $4
  FileClose $0
  StrCpy $5 $4 12
  ${If} $5 != "Blitz Stats "
    Goto staging_failed
  ${EndIf}
  Goto staging_ready
  copy_failed:
  staging_failed:
    ; Ф56Z: cwd=staging (SetOutPath перед File /r): RMDir /r сносил
    ; содержимое, но не саму папку — оставалась пустая staging без
    ; маркера, и следующий запуск отказывал как по чужой папке.
    ; Открытый хэндл маркера (провал FileWrite) закрывается поименно
    ; по фазе, иначе файл маркера не удаляется.
    ${If} $StagingPhase == "write-staging-marker"
    ${OrIf} $StagingPhase == "write-install-marker"
      FileClose $0
    ${EndIf}
    SetOutPath "$WINDIR"
    RMDir /r "$StagingDir"
    MessageBox MB_OK|MB_ICONSTOP "$(MsgCopyFailed)" /SD IDOK
    ; DH2024-B1: OTA закрыл приложение ради обновления — при ошибке
    ; прежняя версия перезапускается (не elevated, через explorer.exe).
    ${If} $OtaUpdated == 1
      IfFileExists "$INSTDIR\${APPNAME}.exe" 0 +2
        Exec '"$WINDIR\explorer.exe" "$INSTDIR\${APPNAME}.exe"'
    ${EndIf}
    !insertmacro InstallerLogLine fv_copy_failed "Отказ установщика: staging не готов, фаза=$StagingPhase, admin=$InstallerAdmin, INSTDIR=$INSTDIR, StagingDir=$StagingDir, exit 2"
    Abort
  staging_ready:
  !insertmacro InstallerLogLine fv_staging_ready "Staging готов: StagingDir=$StagingDir, INSTDIR=$INSTDIR"
  StrCpy $R9 "staging-ready"
  StrCpy $R8 "null"
  StrCpy $R7 $StagingDir
  Call WriteUpdateAttemptMarkerTo
  ; Swap: прежняя папка -> backup (с нашим маркером), staging -> INSTDIR.
  ; Ф56Z (release-build #18, свежая установка exit=2): SetOutPath
  ; "$StagingDir" перед File /r сделал staging текущим каталогом
  ; процесса, а Windows не переименовывает текущий каталог —
  ; Rename "$StagingDir" "$INSTDIR" падал всегда: при свежей
  ; установке в swap_failed (RMDir /r при том же cwd снёс
  ; содержимое, но оставил пустую staging — подпись в логе #18),
  ; при upgrade — в swap_rollback. Выходим из staging до первого
  ; Rename; после swap секция ставит SetOutPath "$INSTDIR" заново.
  SetOutPath "$WINDIR"
  IfFileExists "$INSTDIR" 0 swap_fresh
    StrCpy $SwapPhase "open-backup-marker"
    ClearErrors
    FileOpen $0 "$INSTDIR\.blitz-stats-backup" w
    IfErrors swap_failed
    StrCpy $SwapPhase "write-backup-marker"
    ClearErrors
    FileWrite $0 "Blitz Stats backup ${VERSION}"
    IfErrors swap_failed
    FileClose $0
    StrCpy $SwapPhase "rename-instdir-to-backup"
    ClearErrors
    Rename "$INSTDIR" "$BackupDir"
    IfErrors swap_failed
    StrCpy $SwapPhase "rename-staging-to-instdir"
    ClearErrors
    Rename "$StagingDir" "$INSTDIR"
    IfErrors swap_rollback
    Goto swap_done
    swap_rollback:
    StrCpy $SwapPhase "rename-backup-to-instdir-rollback"
    RMDir "$INSTDIR" ; П22BKP232: только пустая папка, непустая не трогается
    ClearErrors
    Rename "$BackupDir" "$INSTDIR"
    IfErrors swap_rollback_backup_kept
    ; ПDIFFA10-230: маркер backup не остаётся в восстановленной папке.
    Delete "$INSTDIR\.blitz-stats-backup"
    RMDir /r "$StagingDir"
    MessageBox MB_OK|MB_ICONSTOP "$(MsgPrevRestored)" /SD IDOK
    ; DH2024-B1: OTA закрыл приложение ради обновления — при ошибке
    ; прежняя версия перезапускается (не elevated, через explorer.exe).
    ${If} $OtaUpdated == 1
      IfFileExists "$INSTDIR\${APPNAME}.exe" 0 +2
        Exec '"$WINDIR\explorer.exe" "$INSTDIR\${APPNAME}.exe"'
    ${EndIf}
    !insertmacro InstallerLogLine fv_swap_rollback "Отказ установщика: swap staging в $INSTDIR не удался, фаза=$SwapPhase, прежняя папка возвращена из backup в $INSTDIR, StagingDir=$StagingDir, BackupDir=$BackupDir, exit 2"
    Abort
    swap_rollback_backup_kept:
    ; Переименование staging и возврат backup оба не удались: папки
    ; $INSTDIR нет, прежняя версия целиком в $BackupDir. Лог и
    ; сообщение называют это поименно; восстановление — повторный
    ; запуск установщика (backup восстанавливается до staging).
    RMDir /r "$StagingDir"
    MessageBox MB_OK|MB_ICONSTOP "$(MsgSwapRollbackBackupKept)" /SD IDOK
    ${If} $OtaUpdated == 1
      IfFileExists "$INSTDIR\${APPNAME}.exe" 0 +2
        Exec '"$WINDIR\explorer.exe" "$INSTDIR\${APPNAME}.exe"'
    ${EndIf}
    !insertmacro InstallerLogLine fv_swap_rollback_backup_kept "Отказ установщика: swap staging в $INSTDIR не удался и прежняя папка НЕ возвращена, фаза=$SwapPhase, прежняя версия сохранена в $BackupDir, папки $INSTDIR нет, восстановление — повторный запуск установщика, StagingDir=$StagingDir, BackupDir=$BackupDir, exit 2"
    Abort
  swap_fresh:
    ; Свежая установка: INSTDIR нет, backup не нужен — один Rename.
    StrCpy $SwapPhase "rename-staging-to-instdir-fresh"
    ClearErrors
    Rename "$StagingDir" "$INSTDIR"
    IfErrors swap_failed
    Goto swap_done
  swap_failed:
    ${If} $SwapPhase == "write-backup-marker"
      FileClose $0 ; Ф56Z: открытый маркер не даст Delete ниже
    ${EndIf}
    Delete "$INSTDIR\.blitz-stats-backup"
    RMDir /r "$StagingDir"
    ${If} $SwapPhase == "rename-staging-to-instdir-fresh"
      MessageBox MB_OK|MB_ICONSTOP "$(MsgSwapFailedFresh)" /SD IDOK
      !insertmacro InstallerLogLine fv_swap_failed_fresh "Отказ установщика: свежая установка, папка $INSTDIR не создана, фаза=$SwapPhase, StagingDir=$StagingDir, BackupDir=$BackupDir, exit 2"
    ${Else}
      ; Маркер backup или переименование прежней папки не удались:
      ; прежняя папка не перемещалась и осталась в $INSTDIR.
      MessageBox MB_OK|MB_ICONSTOP "$(MsgSwapFailedPrevKept)" /SD IDOK
      !insertmacro InstallerLogLine fv_swap_failed "Отказ установщика: swap в $INSTDIR не удался, фаза=$SwapPhase, прежняя папка не перемещалась и сохранена в $INSTDIR, StagingDir=$StagingDir, BackupDir=$BackupDir, exit 2"
    ${EndIf}
    ; DH2024-B1: OTA закрыл приложение ради обновления — при ошибке
    ; прежняя версия перезапускается (не elevated, через explorer.exe).
    ${If} $OtaUpdated == 1
      IfFileExists "$INSTDIR\${APPNAME}.exe" 0 +2
        Exec '"$WINDIR\explorer.exe" "$INSTDIR\${APPNAME}.exe"'
    ${EndIf}
    Abort
  swap_done:
  !insertmacro InstallerLogLine fv_swap_done "Swap staging в INSTDIR выполнен: INSTDIR=$INSTDIR"
  ; ПBI16-230: exe обязан существовать в INSTDIR после swap'а, иначе
  ; откат — успех не объявляется для сломанной установки.
  IfFileExists "$INSTDIR\Blitz Stats.exe" +2 0
    Goto install_failed_rollback
  Delete "$INSTDIR\.blitz-stats-staging"
  Delete "$INSTDIR\.blitz-stats-backup" ; DH1946D16-ZHS02 установленная копия не помечена backup
  ; 2.3.1: повторное ужесточение+проверка ACL уже INSTDIR после swap
  ; (Rename мог принести ACL staging как есть — проверка поименна,
  ; провал откатывает папку из backup, реестр не пишется).
  ${If} $InstDirNeedsHarden == 1
    StrCpy $3 $INSTDIR
    !insertmacro HardenDirAcl instdir_harden
    ${If} $HardenOk != 1
      !insertmacro InstallerLogLine fv_harden_instdir_failed "Отказ установщика: ACL папки $INSTDIR после swap не доверен, откат из backup, exit 2"
      Goto install_failed_rollback
    ${EndIf}
  ${EndIf}
  StrCpy $R9 "swapped"
  StrCpy $R8 "null"
  Call WriteUpdateAttemptMarker
  SetOutPath "$INSTDIR"
  ; CW05-230: каждая критическая запись после swap'а проверяется
  ; IfErrors; успех не объявляется без Uninstall.exe/маркера/ярлыков/
  ; реестра, ошибка откатывает папку из backup.
  ; П23SM234 (QC 03:29 CET 24 Dec 2026): прежнее отсутствие папки
  ; «Пуск» при обновлении уважается, как рабочий стол.
  ${If} $PrevInstallLocation == ""
  ${OrIf} $PrevStartShortcut == 1
    CreateDirectory "$SMPROGRAMS\${APPNAME}"
  ${EndIf}
  ${If} $ForeignStartAll != 1
    Delete "$SMPROGRAMS\${APPNAME}\${APPNAME}.lnk"
  ${EndIf}
  Delete "$SMPROGRAMS\${APPNAME}\$(MsgUninstallLnk).lnk"
  Delete "$SMPROGRAMS\${APPNAME}\Удалить ${APPNAME}.lnk" ; DH2024-B6: известные имена, не wildcard
  Delete "$SMPROGRAMS\${APPNAME}\Uninstall ${APPNAME}.lnk"
Delete "$SMPROGRAMS\${APPNAME}\Видалити ${APPNAME}.lnk" ; ПDH0626D16-XE01 украинский ярлык
  ; П26EF-UJ06: all-users ярлык сносится только если он был нашим
  ; прежним; ручной ярлык при прежнем отсутствии не трогаем.
  ${If} $PrevDesktopShortcutAll == 1
    Delete "$DESKTOP\${APPNAME}.lnk"
  ${EndIf}
  ; DH1629-KM12: ярлык рабочего стола — по выбору первой установки,
  ; обновление уважает прежнее отсутствие. П23SC234 чужой ручной
  ; ярлык all-users не перезаписывается.
  ${If} $DesktopShortcut == 1
  ${AndIf} $ForeignDesktopAll != 1
    ClearErrors
    CreateShortcut "$DESKTOP\${APPNAME}.lnk" "$INSTDIR\${APPNAME}.exe" "$PrevDesktopShortcutArgs" "$INSTDIR\icon.ico" 0
    IfErrors install_failed_rollback
  ${EndIf}
  ${If} $ForeignStartAll != 1
  ${AndIf} $PrevInstallLocation == ""
    ClearErrors
    CreateShortcut "$SMPROGRAMS\${APPNAME}\${APPNAME}.lnk" "$INSTDIR\${APPNAME}.exe" "$PrevStartShortcutArgs" "$INSTDIR\icon.ico" 0 ; П26EF-UJ06 аргументы сохранены
    IfErrors install_failed_rollback
  ${ElseIf} $ForeignStartAll != 1
  ${AndIf} $PrevStartShortcut == 1
    ClearErrors
    CreateShortcut "$SMPROGRAMS\${APPNAME}\${APPNAME}.lnk" "$INSTDIR\${APPNAME}.exe" "$PrevStartShortcutArgs" "$INSTDIR\icon.ico" 0
    IfErrors install_failed_rollback
  ${EndIf}
  ${If} $PrevInstallLocation == ""
  ${OrIf} $PrevStartShortcut == 1
    ClearErrors
    CreateShortcut "$SMPROGRAMS\${APPNAME}\$(MsgUninstallLnk).lnk" "$INSTDIR\Uninstall.exe" "" "$INSTDIR\icon.ico" 0
    IfErrors install_failed_rollback
  ${EndIf}
  ; ПDIFFA4-230: ярлыки 2.2.7/2.2.8 были per-user, теперь all-users:
  ; per-user копии текущего пользователя убираем, иначе дубли на
  ; рабочем столе и битые ярлыки после переезда папки. Чужие профили
  ; не трогаем (admin не обязан иметь к ним доступ).
  SetShellVarContext current
  ; П25CH-OY02 + П23SC232: per-user ярлык удаляется, когда создан
  ; all-users (DesktopShortcut=1, дубля нет) или когда прежний
  ; ярлык был в снимке, а галочка снята (PrevDesktopShortcut=1,
  ; DesktopShortcut=0): явный отказ применяется к обеим копиям,
  ; иначе личная копия оставалась и следующее тихое обновление
  ; возвращало ярлык вопреки отказу. Ярлык, появившийся после
  ; снимка при прежнем отсутствии, не трогаем.
  ${If} $PrevDesktopShortcutUser == 1
    Delete "$DESKTOP\${APPNAME}.lnk"
  ${EndIf}
  ; П28LE28-LE04: per-user «Пуск» удаляется только когда его
  ; аргументы сняты в снимок и all-users замена с ними создана выше;
  ; при свежей установке чужой ярлык не трогаем. ПAM234: удаление по
  ; флагам per-user поименно, не по общему PrevStartShortcut — иначе
  ; свой all-users при чужом per-user сносил чужой ярлык, который
  ; откат вернуть не может (цель чужого в снимок не пишется).
  ${If} $PrevStartShortcutPerUser == 1
  ${AndIf} $PrevInstallLocation != ""
    Delete "$SMPROGRAMS\${APPNAME}\${APPNAME}.lnk"
  ${EndIf}
  ${If} $PrevStartUninstallPerUser == 1
  ${AndIf} $ForeignStartPerUser != 1
  ${AndIf} $PrevInstallLocation != ""
    Delete "$SMPROGRAMS\${APPNAME}\Удалить ${APPNAME}.lnk" ; DH2024-B6 + DH0744D16-WY06 только при снимке прежней установки
    Delete "$SMPROGRAMS\${APPNAME}\Uninstall ${APPNAME}.lnk"
    Delete "$SMPROGRAMS\${APPNAME}\Видалити ${APPNAME}.lnk" ; ПDH0626D16-XE01 украинский ярлык
  ${EndIf}
  ${If} $PrevStartShortcutPerUser == 1
  ${OrIf} $PrevStartUninstallPerUser == 1
    ${If} $ForeignStartPerUser != 1
    ${AndIf} $PrevInstallLocation != ""
      RMDir "$SMPROGRAMS\${APPNAME}"
    ${EndIf}
  ${EndIf}
  SetShellVarContext all
  System::Call "shell32::SHChangeNotify(i 0x8000000, i 0, i 0, i 0)"
  ClearErrors
  WriteRegStr HKLM "${UNINST_KEY}" "DisplayName" "${APPNAME} ${VERSION}"
  WriteRegStr HKLM "${UNINST_KEY}" "UninstallString" "$\"$INSTDIR\Uninstall.exe$\""
  WriteRegStr HKLM "${UNINST_KEY}" "QuietUninstallString" "$\"$INSTDIR\Uninstall.exe$\" /S"
  WriteRegStr HKLM "${UNINST_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKLM "${UNINST_KEY}" "DisplayIcon" "$INSTDIR\icon.ico"
  WriteRegStr HKLM "${UNINST_KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKLM "${UNINST_KEY}" "Publisher" "${COMPANY}"
  WriteRegDWORD HKLM "${UNINST_KEY}" "NoModify" 1
  WriteRegDWORD HKLM "${UNINST_KEY}" "NoRepair" 1
  WriteRegStr HKLM "${UNINST_KEY}" "URLInfoAbout" "https://blitz-stats.pages.dev"
  WriteRegStr HKLM "${UNINST_KEY}" "HelpLink" "https://blitz-stats.pages.dev/help"
  ${GetTime} "" "L" $0 $1 $2 $3 $4 $5 $6
  WriteRegStr HKLM "${UNINST_KEY}" "InstallDate" "$2$1$0" ; DH1629-KM04 ГГГГММДД
  IfErrors install_failed_rollback
  ; DH1914D16-ZHH02: призраки ARP из HKCU и 64-битного вида убираются,
  ; канонический ключ один (HKLM 32-битный вид этого установщика), но
  ; живая вторая копия регистрацию не теряет.
  !insertmacro DeleteGhostOrOwnArpKey HKCU
  ${If} ${RunningX64}
    SetRegView 64
    !insertmacro DeleteGhostOrOwnArpKey HKLM
    !insertmacro DeleteGhostOrOwnArpKey HKCU
    SetRegView 32
  ${EndIf}
  StrCpy $RegWriteFailed 0
  ; ПBI24-230: установка в новую папку переписывает автозапуск на новый
  ; DH2024-B3: только своих значений — CheckRewriteOurs проверяет
  ; владение и границу каталога (StrCpy $R6 в макросе выше).
  ; exe (только если запись уже была — не включаем автозапуск сами).
  ; ПE3-230 + П28LE28-LE05: перезапись гарантирует --hidden (без него
  ; автозапуск открывал полное окно вместо трея), но остальные
  ; аргументы существующей записи сохраняются (ExtractRunArgs).
  ; ПIMAX230: записи — WriteRegStrChecked (явный флаг), чтения
  ; опциональны и error-flag не определяют исход установки.
  ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "electron.app.${APPNAME}"
  ${If} $0 != ""
    StrCpy $R3 $0
    !insertmacro CheckRewriteOurs $R2 rw_hkcu_electron
    ${If} $R2 == 1
      !insertmacro ExtractRunArgs le05_hkcu_electron
      !insertmacro WriteRegStrChecked HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "electron.app.${APPNAME}" "$\"$INSTDIR\${APPNAME}.exe$\"$RunArgsPreserved"
    ${EndIf}
  ${EndIf}
  ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${APPNAME}"
  ${If} $0 != ""
    StrCpy $R3 $0
    !insertmacro CheckRewriteOurs $R2 rw_hkcu_app
    ${If} $R2 == 1
      !insertmacro ExtractRunArgs le05_hkcu_app
      !insertmacro WriteRegStrChecked HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${APPNAME}" "$\"$INSTDIR\${APPNAME}.exe$\"$RunArgsPreserved"
    ${EndIf}
  ${EndIf}
  ; CW30-230: протокол blitz-stats:// тоже переписывается на новый exe,
  ; если был зарегистрирован (иначе deep-link ведёт в старую папку).
  ReadRegStr $0 HKCU "Software\Classes\blitz-stats\shell\open\command" ""
  StrCpy $R2 0
  ${If} $0 != ""
    StrCpy $R3 $0
    !insertmacro CheckRewriteOurs $R2 rw_hkcu_proto
  ${EndIf}
  ${If} $R2 == 1
    !insertmacro WriteRegStrChecked HKCU "Software\Classes\blitz-stats" "" "$(MsgProtocolDesc)"
    !insertmacro WriteRegStrChecked HKCU "Software\Classes\blitz-stats" "URL Protocol" ""
    !insertmacro WriteRegStrChecked HKCU "Software\Classes\blitz-stats\DefaultIcon" "" "$INSTDIR\icon.ico"
    !insertmacro WriteRegStrChecked HKCU "Software\Classes\blitz-stats\shell\open\command" "" "$\"$INSTDIR\${APPNAME}.exe$\" $\"%1$\""
  ${EndIf}
  ; HY15: Run/протокол переписываются и для остальных пользователей
  ; (HKU), не только HKCU admin'а — как деинсталлятор их чистит.
  StrCpy $UninstHiveIdx 0
  ${Do}
    EnumRegKey $UninstHive HKU "" $UninstHiveIdx
    ${If} $UninstHive == ""
      ${ExitDo}
    ${EndIf}
    ReadRegStr $0 HKU "$UninstHive\Software\Microsoft\Windows\CurrentVersion\Run" "electron.app.${APPNAME}"
    ${If} $0 != ""
      StrCpy $R3 $0
      !insertmacro CheckRewriteOurs $R2 rw_hku_electron
      ${If} $R2 == 1
        !insertmacro ExtractRunArgs le05_hku_electron
        !insertmacro WriteRegStrChecked HKU "$UninstHive\Software\Microsoft\Windows\CurrentVersion\Run" "electron.app.${APPNAME}" "$\"$INSTDIR\${APPNAME}.exe$\"$RunArgsPreserved"
      ${EndIf}
    ${EndIf}
    ReadRegStr $0 HKU "$UninstHive\Software\Microsoft\Windows\CurrentVersion\Run" "${APPNAME}"
    ${If} $0 != ""
      StrCpy $R3 $0
      !insertmacro CheckRewriteOurs $R2 rw_hku_app
      ${If} $R2 == 1
        !insertmacro ExtractRunArgs le05_hku_app
        !insertmacro WriteRegStrChecked HKU "$UninstHive\Software\Microsoft\Windows\CurrentVersion\Run" "${APPNAME}" "$\"$INSTDIR\${APPNAME}.exe$\"$RunArgsPreserved"
      ${EndIf}
    ${EndIf}
    ReadRegStr $0 HKU "$UninstHive\Software\Classes\blitz-stats\shell\open\command" ""
    ${If} $0 != ""
      StrCpy $R3 $0
      !insertmacro CheckRewriteOurs $R2 rw_hku_proto
      ${If} $R2 == 1
        ; П26EF-UJ05: HKU-протокол восстанавливается целиком, как HKCU.
        !insertmacro WriteRegStrChecked HKU "$UninstHive\Software\Classes\blitz-stats" "" "$(MsgProtocolDesc)"
        !insertmacro WriteRegStrChecked HKU "$UninstHive\Software\Classes\blitz-stats" "URL Protocol" ""
        !insertmacro WriteRegStrChecked HKU "$UninstHive\Software\Classes\blitz-stats\DefaultIcon" "" "$INSTDIR\icon.ico"
        !insertmacro WriteRegStrChecked HKU "$UninstHive\Software\Classes\blitz-stats\shell\open\command" "" "$\"$INSTDIR\${APPNAME}.exe$\" $\"%1$\""
      ${EndIf}
    ${EndIf}
    IntOp $UninstHiveIdx $UninstHiveIdx + 1
  ${Loop}
  ; HO01-230: ассоциации файлов регистрирует установщик (см.
  ; RegisterFileAssoc выше); ошибка записи — тот же rollback.
  !insertmacro RegisterFileAssoc wotbreplay BlitzStats.Replay "$(MsgReplayDesc)" rw_assoc_replay
  StrCpy $AssocReplayOwnsZHH $R2 ; DH1914D16-ZHH04 владение каждой ассоциацией запоминается отдельно
  !insertmacro RegisterFileAssoc blitz-license BlitzStats.License "$(MsgLicenseDesc)" rw_assoc_license
  StrCpy $AssocLicenseOwnsZHH $R2 ; DH1914D16-ZHH04
  ; DH1914D16-ZHH04: владение каждой регистрацией отдельно — App Paths,
  ; протокол и Capabilities не привязаны общим флагом: существующие
  ; записи пусты, мертвы или наши (CheckRewriteOurs), чужую не крадём.
  ReadRegStr $0 HKLM "Software\Microsoft\Windows\CurrentVersion\App Paths\${APPNAME}.exe" ""
  StrCpy $AppPathsOwnsZHH 0 ; DH1914D16-ZHH04
  ${If} $0 == ""
    StrCpy $AppPathsOwnsZHH 1
  ${Else}
    StrCpy $R3 $0
    !insertmacro CheckRewriteOurs $AppPathsOwnsZHH rw_apppath_guard
  ${EndIf}
  ReadRegStr $0 HKLM "Software\Classes\blitz-stats\shell\open\command" ""
  StrCpy $ProtocolOwnsZHH 1 ; DH1914D16-ZHH04 пустой протокол — наш для записи, чужой живой не крадём
  ${If} $0 != ""
    StrCpy $R3 $0
    !insertmacro CheckRewriteOurs $ProtocolOwnsZHH rw_hklm_proto
  ${EndIf}
  ; DH1629-KM05: App Paths — запуск по имени (Win+R), переезд переписывает.
  ${If} $AppPathsOwnsZHH == 1
    !insertmacro WriteRegStrChecked HKLM "Software\Microsoft\Windows\CurrentVersion\App Paths\${APPNAME}.exe" "" "$INSTDIR\${APPNAME}.exe"
    !insertmacro WriteRegStrChecked HKLM "Software\Microsoft\Windows\CurrentVersion\App Paths\${APPNAME}.exe" "Path" "$INSTDIR"
  ${EndIf}
  ; DH1629-KM11: протокол машинно при свежей установке, чужой не крадём.
  ${If} $ProtocolOwnsZHH == 1 ; DH1914D16-ZHH04
    !insertmacro WriteRegStrChecked HKLM "Software\Classes\blitz-stats" "" "$(MsgProtocolDesc)"
    !insertmacro WriteRegStrChecked HKLM "Software\Classes\blitz-stats" "URL Protocol" ""
    !insertmacro WriteRegStrChecked HKLM "Software\Classes\blitz-stats\DefaultIcon" "" "$INSTDIR\icon.ico"
    !insertmacro WriteRegStrChecked HKLM "Software\Classes\blitz-stats\shell\open\command" "" "$\"$INSTDIR\${APPNAME}.exe$\" $\"%1$\""
    !insertmacro WriteRegStrChecked HKLM "Software\Classes\BlitzStats.Protocol" "" "$(MsgProtocolDesc)"
    !insertmacro WriteRegStrChecked HKLM "Software\Classes\BlitzStats.Protocol" "URL Protocol" ""
    !insertmacro WriteRegStrChecked HKLM "Software\Classes\BlitzStats.Protocol\DefaultIcon" "" "$INSTDIR\icon.ico"
    !insertmacro WriteRegStrChecked HKLM "Software\Classes\BlitzStats.Protocol\shell\open\command" "" "$\"$INSTDIR\${APPNAME}.exe$\" $\"%1$\""
  ${EndIf}
  ; DH1629-KM06: Capabilities + RegisteredApplications — страница
  ; «Приложения по умолчанию» видит приложение со своими типами.
  ; П23CAP232: устаревшие значения за невладеемые типы удаляются
  ; поименно (только наша форма ProgId), иначе страница приложений
  ; по умолчанию заявляет типы, которыми копия не владеет.
  ${If} $AssocReplayOwnsZHH == 0
    ReadRegStr $0 HKLM "Software\BlitzStats\Capabilities\FileAssociations" ".wotbreplay"
    ${If} $0 == "BlitzStats.Replay"
      DeleteRegValue HKLM "Software\BlitzStats\Capabilities\FileAssociations" ".wotbreplay"
    ${EndIf}
  ${EndIf}
  ${If} $AssocLicenseOwnsZHH == 0
    ReadRegStr $0 HKLM "Software\BlitzStats\Capabilities\FileAssociations" ".blitz-license"
    ${If} $0 == "BlitzStats.License"
      DeleteRegValue HKLM "Software\BlitzStats\Capabilities\FileAssociations" ".blitz-license"
    ${EndIf}
  ${EndIf}
  ${If} $ProtocolOwnsZHH == 0
    ReadRegStr $0 HKLM "Software\BlitzStats\Capabilities\URLAssociations" "blitz-stats"
    ${If} $0 == "BlitzStats.Protocol"
      DeleteRegValue HKLM "Software\BlitzStats\Capabilities\URLAssociations" "blitz-stats"
    ${EndIf}
  ${EndIf}
  ${If} $AssocReplayOwnsZHH == 1 ; DH1914D16-ZHH04 Capabilities заявляют только свои ассоциации и свой протокол
  ${OrIf} $AssocLicenseOwnsZHH == 1
  ${OrIf} $ProtocolOwnsZHH == 1
    !insertmacro WriteRegStrChecked HKLM "Software\BlitzStats\Capabilities" "ApplicationName" "${APPNAME}"
    !insertmacro WriteRegStrChecked HKLM "Software\BlitzStats\Capabilities" "ApplicationDescription" "$(MsgAppDesc)"
    ${If} $AssocReplayOwnsZHH == 1
      !insertmacro WriteRegStrChecked HKLM "Software\BlitzStats\Capabilities\FileAssociations" ".wotbreplay" "BlitzStats.Replay"
    ${EndIf}
    ${If} $AssocLicenseOwnsZHH == 1
      !insertmacro WriteRegStrChecked HKLM "Software\BlitzStats\Capabilities\FileAssociations" ".blitz-license" "BlitzStats.License"
    ${EndIf}
    ${If} $ProtocolOwnsZHH == 1
      !insertmacro WriteRegStrChecked HKLM "Software\BlitzStats\Capabilities\URLAssociations" "blitz-stats" "BlitzStats.Protocol"
    ${EndIf}
    ; П23CAP232: ссылка пишется только поверх пустой или нашей,
    ; прежнее чужое значение без проверки не перезаписывается.
    ${If} $PrevRegisteredApp == ""
    ${OrIf} $PrevRegisteredApp == "Software\BlitzStats\Capabilities"
      !insertmacro WriteRegStrChecked HKLM "Software\RegisteredApplications" "${APPNAME}" "Software\BlitzStats\Capabilities"
    ${EndIf}
  ${Else}
    ; П23CAP232: не владеет ни одним типом — ключ и наша ссылка не
    ; остаются заявлять чужие типы.
    ReadRegStr $0 HKLM "Software\RegisteredApplications" "${APPNAME}"
    ${If} $0 == "Software\BlitzStats\Capabilities"
      DeleteRegValue HKLM "Software\RegisteredApplications" "${APPNAME}"
      DeleteRegKey HKLM "Software\BlitzStats\Capabilities"
      DeleteRegKey /ifempty HKLM "Software\BlitzStats"
    ${EndIf}
  ${EndIf}
  System::Call "shell32::SHChangeNotify(i 0x8000000, i 0, i 0, i 0)"
  ClearErrors
  ${If} $RegWriteFailed == 1
    Goto install_failed_rollback
  ${EndIf}
  ; Файлы пользователя из прежней папки — обратно, затем backup удаляется.
  IfFileExists "$BackupDir\.blitz-stats-backup" 0 backup_done
    Call MoveBackExtras
    ${If} $BackupKeep == 0
      RMDir /r "$BackupDir"
    ${EndIf}
  backup_done:
  ; П23AC234 (QC 18:59): возвращённые файлы переименованием внутри
  ; тома приносят старые права — нормализуем рекурсивно к ACL папки.
  ${If} $InstDirNeedsHarden == 1
    ; ПAE234 (QC 07:14): рекурсивный /T по всему дереву — щедрые 120 с,
    ; но не бесконечность; таймаут = код != 0 = предупреждение выше.
    nsExec::ExecToStack /TIMEOUT=120000 '"$WINDIR\System32\icacls.exe" "$INSTDIR\*" /reset /T /Q'
    Pop $6
    Pop $7
    ${If} $6 != 0
      !insertmacro InstallerLogLine fv_harden_returned_failed "Права возвращённых файлов в $INSTDIR не нормализованы: icacls reset код $6, вывод: $7"
      DetailPrint "Предупреждение: права возвращённых файлов не нормализованы (код $6)"
    ${Else}
      !insertmacro InstallerLogLine fv_harden_returned_ok "Права возвращённых файлов в $INSTDIR нормализованы к ACL папки (icacls reset /T)"
    ${EndIf}
  ${EndIf}
  ; ПБК4-230: EstimatedSize (КБ) для ARP — реальный размер папки.
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  ClearErrors
  WriteRegDWORD HKLM "${UNINST_KEY}" "EstimatedSize" $0
  IfErrors 0 estimated_ok
    DetailPrint "EstimatedSize не записан (некритично)"
  estimated_ok:
  Goto install_writes_done
  install_failed_rollback:
    Call RollbackSwap
    ; Сообщение и лог — по поименному итогу отката, а не общее
    ; «копирование не удалось» и не «откат выполнен» при провале.
    ${If} $RollbackOutcome == "backup-restored"
      MessageBox MB_OK|MB_ICONSTOP "$(MsgPrevRestored)" /SD IDOK
      !insertmacro InstallerLogLine fv_install_rollback_restored "Отказ установщика: запись после swap не удалась, прежняя папка возвращена из backup в $INSTDIR, итог=$RollbackOutcome, BackupDir=$BackupDir, exit 2"
    ${ElseIf} $RollbackOutcome == "backup-kept"
      MessageBox MB_OK|MB_ICONSTOP "$(MsgRollbackBackupKept)" /SD IDOK
      !insertmacro InstallerLogLine fv_install_rollback_backup_kept "Отказ установщика: запись после swap не удалась, прежняя версия сохранена в $BackupDir, незавершённая новая версия в $INSTDIR, итог=$RollbackOutcome, exit 2"
    ${ElseIf} $RollbackOutcome == "no-backup-removed"
      MessageBox MB_OK|MB_ICONSTOP "$(MsgRollbackNoBackup)" /SD IDOK
      !insertmacro InstallerLogLine fv_install_rollback_no_backup "Отказ установщика: запись после swap не удалась, backup не было, незавершённая папка $INSTDIR удалена, итог=$RollbackOutcome, exit 2"
    ${Else}
      MessageBox MB_OK|MB_ICONSTOP "$(MsgRollbackFailed)" /SD IDOK
      !insertmacro InstallerLogLine fv_install_rollback_failed "Отказ установщика: запись после swap не удалась и откат не удался, итог=$RollbackOutcome, папки оставлены как есть: INSTDIR=$INSTDIR, StagingDir=$StagingDir, BackupDir=$BackupDir, exit 2"
    ${EndIf}
    ; DH2024-B1: OTA закрыл приложение ради обновления — при ошибке
    ; прежняя версия перезапускается (не elevated, через explorer.exe).
    ${If} $OtaUpdated == 1
      IfFileExists "$INSTDIR\${APPNAME}.exe" 0 +2
        Exec '"$WINDIR\explorer.exe" "$INSTDIR\${APPNAME}.exe"'
    ${EndIf}
    Abort
  install_writes_done:
  ; П28LE28-LE02: маркер completed пишется только после обязательного
  ; перезапуска ниже; провал перезапуска — failed, а не completed.
  ; Taskbar icon refresh — best-effort. CW06-230: пути передаются через
  ; окружение, не интерполяцией в -Command: апостроф/$(...) в имени
  ; папки больше не ломает и не выполняет код в elevated PowerShell.
  System::Call 'kernel32::SetEnvironmentVariableW(w "BLITZ_REFRESH_PS1", w "$INSTDIR\refresh-taskbar-icon.ps1")'
  System::Call 'kernel32::SetEnvironmentVariableW(w "BLITZ_REFRESH_EXE", w "$INSTDIR\${APPNAME}.exe")'
  ; П23BP234 (QC 13:44): закреплённые ярлыки прежней папки перецеливаются скриптом на новую.
  ${If} $PrevInstallLocation != ""
  ${AndIf} $PrevInstallLocation != $INSTDIR
    System::Call 'kernel32::SetEnvironmentVariableW(w "BLITZ_PREVIOUS_EXE_PATH", w "$PrevInstallLocation\${APPNAME}.exe")'
  ${Else}
    System::Call 'kernel32::SetEnvironmentVariableW(w "BLITZ_PREVIOUS_EXE_PATH", w "")'
  ${EndIf}
  ; DH1629-KM01: ярлыки установщика получают AUMID тем же скриптом.
  SetShellVarContext all
  System::Call 'kernel32::SetEnvironmentVariableW(w "BLITZ_SHORTCUT_DESKTOP", w "$DESKTOP\${APPNAME}.lnk")'
  System::Call 'kernel32::SetEnvironmentVariableW(w "BLITZ_SHORTCUT_START", w "$SMPROGRAMS\${APPNAME}\${APPNAME}.lnk")'
  ; П28KA28-KL05: ";" легален в именах папок Windows, пути ярлыков не
  ; склеиваются разделителем; BLITZ_SHORTCUT_PATHS — только один путь
  ; рабочего стола для прежнего refresh-taskbar-icon.ps1 при откате.
  System::Call 'kernel32::SetEnvironmentVariableW(w "BLITZ_SHORTCUT_PATHS", w "$DESKTOP\${APPNAME}.lnk")'
  ClearErrors
    nsExec::ExecToStack '"$WINDIR\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -Command "$$j=Start-Job -ScriptBlock { & ([ScriptBlock]::Create([IO.File]::ReadAllText($$env:BLITZ_REFRESH_PS1).TrimStart([char]0xFEFF))) $$env:BLITZ_REFRESH_EXE }; if (Wait-Job $$j -Timeout 20) { Receive-Job $$j; exit 0 } else { Stop-Job $$j -Force; exit 124 }"' ; DH2146D16-ZJF02 скрытый nsExec без аргумента политики, скрипт проверенной папки
    Pop $0
    Pop $1
  ${If} $0 != 0
    DetailPrint "refresh-taskbar-icon.ps1: exit $0 (best effort, установка продолжается)"
  ${EndIf}
  ; П28JM-ZW02: обновление кэша иконок — best-effort с таймаутом job
  ; 10 с; зависший ie4uinit не держит mutex и OTA-перезапуск ниже.
  IfFileExists "$WINDIR\System32\ie4uinit.exe" 0 ie4_done
    System::Call 'kernel32::SetEnvironmentVariableW(w "BLITZ_IE4_EXE", w "$WINDIR\System32\ie4uinit.exe")'
    ClearErrors
    nsExec::ExecToStack '"$WINDIR\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -Command "$$j=Start-Job -ScriptBlock { & $$env:BLITZ_IE4_EXE -ClearIconCache; & $$env:BLITZ_IE4_EXE -show }; if (Wait-Job $$j -Timeout 10) { Receive-Job $$j; exit 0 } else { Stop-Job $$j -Force; exit 124 }"'
    Pop $1
    Pop $2
  ie4_done:
  ; ПBI14-230: OTA гарантированно перезапускает приложение (не elevated).
  ; П28LE28-LE02: exe проверяется до запуска; провал обоих Exec —
  ; маркер failed и ненулевой код выхода, не completed/0.
  StrCpy $RelaunchFailed 0
  ${If} $OtaForceRun == 1
  ${OrIf} $OtaUpdated == 1
    IfFileExists "$INSTDIR\${APPNAME}.exe" ota_exe_ok 0
      StrCpy $RelaunchFailed 1
      Goto ota_launch_done
    ota_exe_ok:
    ClearErrors
    Exec '"$WINDIR\explorer.exe" "$INSTDIR\${APPNAME}.exe"'
    IfErrors ota_launch_fallback
    StrCpy $AppLaunched 1
    Goto ota_launch_done
    ota_launch_fallback:
    ClearErrors
    Exec '"$INSTDIR\${APPNAME}.exe"'
    IfErrors ota_launch_failed
    StrCpy $AppLaunched 1
    Goto ota_launch_done
    ota_launch_failed:
    StrCpy $RelaunchFailed 1
    ota_launch_done:
  ${EndIf}
  ${If} $RelaunchFailed == 1
    DetailPrint "Приложение установлено, но перезапуск не удался: $INSTDIR\${APPNAME}.exe"
    StrCpy $R9 "failed"
    StrCpy $R8 "3"
    Call WriteUpdateAttemptMarker
    SetErrorLevel 3
  ${Else}
    StrCpy $R9 "completed"
    StrCpy $R8 "0"
    Call WriteUpdateAttemptMarker
  ${EndIf}
SectionEnd

; ПDT4-230: Run/протокол удаляются, только если значение указывает
; именно на этот INSTDIR (префикс после снятия кавычки) — вторая
; установка/portable не теряет свой автозапуск при чужой деинсталляции.
; OUTVAR вызывающий сбрасывает в 0; макрос только ставит 1.
; П23SC234 остаток QC 21:59: деинсталлятор сносит главный ярлык только
; если цель — exe удаляемой папки; ручной ярлык на переносную копию цел.
!macro UnDeleteOwnShortcut LABEL LNKPATH
  System::Call 'kernel32::SetEnvironmentVariableW(w "BLITZ_LNK_PATH", w "${LNKPATH}")'
  System::Call 'kernel32::SetEnvironmentVariableW(w "BLITZ_UNINST_EXE", w "$INSTDIR\${APPNAME}.exe")'
  InitPluginsDir
  ClearErrors
  FileOpen $PsProbeHandle "$PLUGINSDIR\blitz-un-lnk.ps1" w
  IfErrors ${LABEL}_done
  FileWrite $PsProbeHandle "$$ErrorActionPreference='Stop'$\r$\n"
  FileWrite $PsProbeHandle "try { $$s=(New-Object -ComObject WScript.Shell).CreateShortcut($$env:BLITZ_LNK_PATH); if (([string]$$s.TargetPath) -eq $$env:BLITZ_UNINST_EXE) { exit 0 } else { exit 2 } } catch { exit 2 }$\r$\n"
  FileClose $PsProbeHandle
  IfErrors ${LABEL}_done
  ClearErrors
  nsExec::ExecToStack /TIMEOUT=10000 '"$WINDIR\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\blitz-un-lnk.ps1"'
  Pop $0
  Pop $1
  ${If} $0 == 0
    Delete "${LNKPATH}"
  ${EndIf}
  ${LABEL}_done:
  Delete "$PLUGINSDIR\blitz-un-lnk.ps1"
!macroend
!macro UnCheckValueOurs ROOTKEY REGKEY VALUENAME OUTVAR
  ReadRegStr $R3 ${ROOTKEY} "${REGKEY}" "${VALUENAME}"
  StrCpy $R4 $R3 1
  ${If} $R4 == '"'
    StrCpy $R3 $R3 "" 1
  ${EndIf}
  StrLen $R4 $INSTDIR
  StrCpy $R5 $R3 $R4
  ; ПME1-230: граница каталога обязательна — "Blitz Stats 2" не наша
  ; для INSTDIR "Blitz Stats": следующий символ только разделитель.
  StrCpy $R6 $R3 1 $R4
  IntOp $R7 $R4 + 1
  StrCpy $R8 $R3 15 $R7
  IntOp $R7 $R4 + 16
  StrCpy $R9 $R3 1 $R7
  ${If} $R5 == $INSTDIR
  ${AndIf} $R6 == "\"
  ${AndIf} $R8 == "Blitz Stats.exe"
    ${If} $R9 == ""
    ${OrIf} $R9 == " "
    ${OrIf} $R9 == '"'
      StrCpy ${OUTVAR} 1 ; DH0744D16-WY05 владение — именно Blitz Stats.exe, не любой файл папки
    ${EndIf}
  ${EndIf}
!macroend
; ПME1-230: удаление по-значению: своё имя Run + его StartupApproved,
; чужие имена той же группы не трогаются.
!macro UnDeleteRunValueOurs ROOTKEY PREFIX VALUENAME
  StrCpy $UninstOwnsRun 0
  !insertmacro UnCheckValueOurs ${ROOTKEY} "${PREFIX}Software\Microsoft\Windows\CurrentVersion\Run" "${VALUENAME}" $UninstOwnsRun
  ${If} $UninstOwnsRun == 1
    DeleteRegValue ${ROOTKEY} "${PREFIX}Software\Microsoft\Windows\CurrentVersion\Run" "${VALUENAME}"
    DeleteRegValue ${ROOTKEY} "${PREFIX}Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "${VALUENAME}"
  ${EndIf}
!macroend
!macro UnDeleteRunOurs ROOTKEY PREFIX
  !insertmacro UnDeleteRunValueOurs ${ROOTKEY} "${PREFIX}" "electron.app.${APPNAME}"
  !insertmacro UnDeleteRunValueOurs ${ROOTKEY} "${PREFIX}" "electron.app.blitz-stats"
  !insertmacro UnDeleteRunValueOurs ${ROOTKEY} "${PREFIX}" "${APPNAME}"
  !insertmacro UnDeleteRunValueOurs ${ROOTKEY} "${PREFIX}" "blitz-stats"
!macroend
!macro UnCheckProtocolOurs ROOTKEY PREFIX OUTVAR
  !insertmacro UnCheckValueOurs ${ROOTKEY} "${PREFIX}Software\Classes\blitz-stats\shell\open\command" "" ${OUTVAR}
!macroend
; HO01-230: ассоциация удаляется только если команда ProgId ведёт в
; этот INSTDIR (граница каталога UnCheckValueOurs); чужое значение по
; умолчанию расширения и чужие OpenWithProgids не трогаются.
!macro UnDeleteFileAssoc ROOTKEY PREFIX EXT PROGID
  StrCpy $UninstOwnsAssoc 0
  !insertmacro UnCheckValueOurs ${ROOTKEY} "${PREFIX}Software\Classes\${PROGID}\shell\open\command" "" $UninstOwnsAssoc
  ${If} $UninstOwnsAssoc == 1
    DeleteRegKey ${ROOTKEY} "${PREFIX}Software\Classes\${PROGID}"
    DeleteRegValue ${ROOTKEY} "${PREFIX}Software\Classes\.${EXT}\OpenWithProgids" "${PROGID}"
    ReadRegStr $R3 ${ROOTKEY} "${PREFIX}Software\Classes\.${EXT}" ""
    ${If} $R3 == "${PROGID}"
      DeleteRegValue ${ROOTKEY} "${PREFIX}Software\Classes\.${EXT}" ""
    ${EndIf}
  ${EndIf}
!macroend
!macro UnDeleteFileAssocs ROOTKEY PREFIX
  !insertmacro UnDeleteFileAssoc ${ROOTKEY} "${PREFIX}" wotbreplay BlitzStats.Replay
  !insertmacro UnDeleteFileAssoc ${ROOTKEY} "${PREFIX}" blitz-license BlitzStats.License
!macroend
!macro UnCleanFileExts ROOTKEY PREFIX KEY PROGID OWNS
  ${If} ${OWNS} == 1
    ReadRegStr $R3 ${ROOTKEY} "${PREFIX}${KEY}\UserChoice" "ProgId"
    ${If} $R3 == "${PROGID}"
      DeleteRegKey ${ROOTKEY} "${PREFIX}${KEY}\UserChoice" ; DH0744D16-WY01 выбор по умолчанию на удалённый ProgId не остаётся
    ${EndIf}
    ReadRegStr $R3 ${ROOTKEY} "${PREFIX}${KEY}\UserChoiceLatest" "ProgId"
    ${If} $R3 == "${PROGID}"
      DeleteRegKey ${ROOTKEY} "${PREFIX}${KEY}\UserChoiceLatest"
    ${EndIf}
    DeleteRegValue ${ROOTKEY} "${PREFIX}${KEY}\OpenWithProgids" "${PROGID}"
    StrCpy $R8 "abcdefghijklmnopqrstuvwxyz"
    StrCpy $R9 0
    ${Do}
      ${If} $R9 >= 26
        ${ExitDo}
      ${EndIf}
      StrCpy $R7 $R8 1 $R9
      ReadRegStr $R3 ${ROOTKEY} "${PREFIX}${KEY}\OpenWithList" $R7
      ${If} $R3 == "${PROGID}"
        DeleteRegValue ${ROOTKEY} "${PREFIX}${KEY}\OpenWithList" $R7
      ${EndIf}
      IntOp $R9 $R9 + 1
    ${Loop}
    ReadRegStr $R3 ${ROOTKEY} "${PREFIX}${KEY}\OpenWithList" "MRUList"
    ${If} $R3 != ""
      StrCpy $R4 ""
      StrLen $R5 $R3
      StrCpy $R9 0
      ${Do}
        ${If} $R9 >= $R5
          ${ExitDo}
        ${EndIf}
        StrCpy $R7 $R3 1 $R9
        ReadRegStr $R6 ${ROOTKEY} "${PREFIX}${KEY}\OpenWithList" $R7
        ${If} $R6 != ""
          StrCpy $R4 "$R4$R7"
        ${EndIf}
        IntOp $R9 $R9 + 1
      ${Loop}
      ${If} $R4 == ""
        DeleteRegValue ${ROOTKEY} "${PREFIX}${KEY}\OpenWithList" "MRUList"
      ${Else}
        WriteRegStr ${ROOTKEY} "${PREFIX}${KEY}\OpenWithList" "MRUList" $R4
      ${EndIf}
    ${EndIf}
  ${EndIf}
!macroend
!macro UnCleanFileExtsBoth ROOTKEY PREFIX
  !insertmacro UnCleanFileExts ${ROOTKEY} "${PREFIX}" "Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts\.wotbreplay" BlitzStats.Replay $UninstReplayOurs
  !insertmacro UnCleanFileExts ${ROOTKEY} "${PREFIX}" "Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts\.blitz-license" BlitzStats.License $UninstLicenseOurs
!macroend

Section "Uninstall"
  ; Ф56Z: текущий каталог унаследован от запускающего процесса и
  ; мог быть самим $INSTDIR (запуск Uninstall.exe из папки
  ; приложения): RMDir текущего каталога Windows запрещает, пустая
  ; папка оставалась после деинсталляции. Выходим сразу.
  SetOutPath "$WINDIR"
  !insertmacro InstallerLogLine fv_un_section_start "Секция Uninstall начата: INSTDIR=$INSTDIR, admin=$InstallerAdmin"
  SetShellVarContext all
  StrCpy $0 $INSTDIR
  Call un.IsSafeInstDir
  ${If} $SafeDir == 0
    !insertmacro InstallerLogLine fv_un_bad_dir "Отказ деинсталлятора: недопустимая папка удаления $INSTDIR, причина=$SafeDirReason, exit 2"
    MessageBox MB_OK|MB_ICONSTOP "$(MsgBadUninstallDir)" /SD IDOK
    Abort
  ${EndIf}
  ; П22UN232: канонический путь пишется обратно, как в установщике
  ; (страница папки и секция Install): un.IsSafeInstDir канонизирует
  ; $0 (8.3 разворачивается, subst разрешается в настоящий путь),
  ; а проверка запущенного приложения сравнивает $INSTDIR с длинным
  ; путём процесса. Без записи обратно запуск удаления через
  ; короткое имя или subst читался как «не запущена» и удаление
  ; шло поверх работающего приложения.
  StrCpy $INSTDIR $0
  ; CW12-230: содержимое маркера проверяется, как в TryPrevDir:
  ; подложенный пустой маркер в чужой папке не разрешает RMDir /r.
  IfFileExists "$INSTDIR\.blitz-stats-install" 0 un_marker_legacy
    ClearErrors
    FileOpen $3 "$INSTDIR\.blitz-stats-install" r
    IfErrors un_marker_bad
    FileRead $3 $4
    FileClose $3
    StrCpy $5 $4 12
    ${If} $5 == "Blitz Stats "
      Goto un_marker_ok
    ${EndIf}
    Goto un_marker_bad
  un_marker_legacy:
  IfFileExists "$INSTDIR\Blitz Stats.exe" 0 un_marker_bad
  IfFileExists "$INSTDIR\Uninstall.exe" un_marker_ok un_marker_bad
  un_marker_bad:
    !insertmacro InstallerLogLine fv_un_no_marker "Отказ деинсталлятора: в папке $INSTDIR нет маркера установки Blitz Stats, exit 2"
    MessageBox MB_OK|MB_ICONSTOP "$(MsgNoMarker)" /SD IDOK
    Abort
  un_marker_ok:
  ; ПБК4-230: запущенное приложение не удаляем — залоченные файлы
  ; остались бы residue при уже снесённой записи в реестре. Тихая
  ; деинсталляция при запущенном приложении честно прерывается.
  un_check_running:
  Call un.CheckAppRunning
  ${If} $AppRunning == 1
    !insertmacro InstallerLogLine fv_un_running "Blitz Stats запущен из $INSTDIR: деинсталляция ждёт закрытия, в тихом режиме отказ exit 2"
    MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "$(MsgRunning)" /SD IDCANCEL IDRETRY un_check_running
    Abort
  ${EndIf}
  ; П23MX234 (QC 22:44): недоказанный запуск — лог поименно и тот же
  ; отказ, что при доказанном: удаление поверх залоченных файлов нет.
  ${If} $AppRunning == 2
    !insertmacro InstallerLogLine fv_un_running_unproven "Запуск Blitz Stats не доказан и не опровергнут (процесс есть, путь недоступен): деинсталляция ждёт, в тихом режиме отказ exit 2"
    MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "$(MsgRunning)" /SD IDCANCEL IDRETRY un_check_running
    Abort
  ${EndIf}
  ; П23UD234 (QC 04:14): вопрос об удалении данных задаётся ДО
  ; удаления файлов программы, пока приложение ещё можно открыть и
  ; деактивировать ключ на вкладке «Лицензия» для переноса. Раньше
  ; совет из вопроса приходил после сноса exe. Тихий режим /SD IDNO
  ; данные сохраняет без вопросов, как раньше.
  StrCpy $WipeData 0
  MessageBox MB_YESNO|MB_DEFBUTTON2|MB_ICONQUESTION "$(MsgDeleteData)" /SD IDNO IDYES un_wipe_data IDNO un_keep_data
  un_wipe_data:
    StrCpy $WipeData 1
  un_keep_data:
  ; 2.2.7 пакет 6д: автозапуск не переживает удаление приложения.
  ; Electron пишет значение electron.app.<app name> в HKCU Run;
  ; Windows при отключении в Параметрах добавляет деактивацию в
  ; Explorer\StartupApproved\Run. Чистим оба ключа и все варианты имени
  ; (productName «Blitz Stats» и dev-имя «blitz-stats» из
  ; package.json), иначе после удаления Windows каждый вход
  ; пытается запустить удалённый exe (битая запись в автозагрузке).
  StrCpy $UninstReplayOurs 0
  StrCpy $UninstLicenseOurs 0
  !insertmacro UnCheckValueOurs HKLM "Software\Classes\BlitzStats.Replay\shell\open\command" "" $UninstReplayOurs
  !insertmacro UnCheckValueOurs HKLM "Software\Classes\BlitzStats.License\shell\open\command" "" $UninstLicenseOurs
  ; П24AW234 (QC 09:29): снимок владения для Capabilities — только
  ; HKLM в виде по умолчанию, где установщик пишет Capabilities, и
  ; строго до удаления ассоциаций ниже: блок Capabilities стоит
  ; после UnDeleteFileAssocs HKLM, повторное чтение ProgId там уже
  ; мертво. HKCU и 64-битный вид ниже снимок не расширяют: владение
  ; только в HKCU чужие Capabilities другой копии не сносит.
  StrCpy $UninstCapsReplayOurs $UninstReplayOurs
  StrCpy $UninstCapsLicenseOurs $UninstLicenseOurs
  !insertmacro UnCheckValueOurs HKCU "Software\Classes\BlitzStats.Replay\shell\open\command" "" $UninstReplayOurs
  !insertmacro UnCheckValueOurs HKCU "Software\Classes\BlitzStats.License\shell\open\command" "" $UninstLicenseOurs
  ${If} ${RunningX64}
    SetRegView 64
    !insertmacro UnCheckValueOurs HKLM "Software\Classes\BlitzStats.Replay\shell\open\command" "" $UninstReplayOurs
    !insertmacro UnCheckValueOurs HKLM "Software\Classes\BlitzStats.License\shell\open\command" "" $UninstLicenseOurs
    SetRegView 32
  ${EndIf} ; DH0744D16-WY01 владение ProgId снято до чистки, FileExts всех кустов чистятся по нему
  !insertmacro UnDeleteRunOurs HKCU ""
  ; HKLM — на случай машинной записи; оба вида реестра (32/64).
  !insertmacro UnDeleteRunOurs HKLM ""
  ${If} ${RunningX64}
    SetRegView 64
    !insertmacro UnDeleteRunOurs HKLM ""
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
    !insertmacro UnDeleteRunOurs HKU "$UninstHive\"
    StrCpy $UninstOwnsProtocol 0
    !insertmacro UnCheckProtocolOurs HKU "$UninstHive\" $UninstOwnsProtocol
    ; ПБК4-230: протокол blitz-stats:// регистрируется приложением
    ; (setAsDefaultProtocolClient) в Classes — без чистки ссылка после
    ; удаления ведёт в несуществующий exe.
    ${If} $UninstOwnsProtocol == 1
      DeleteRegKey HKU "$UninstHive\Software\Classes\blitz-stats"
      DeleteRegKey HKU "$UninstHive\Software\Microsoft\Windows\Shell\Associations\UrlAssociations\blitz-stats"
    ${EndIf}
    !insertmacro UnDeleteFileAssocs HKU "$UninstHive\"
    !insertmacro UnCleanFileExtsBoth HKU "$UninstHive\"
    IntOp $UninstHiveIdx $UninstHiveIdx + 1
  ${Loop}
  ; ПИНСТ230: удаляем только известные файлы/подкаталоги приложения,
  ; а не рекурсивно всё содержимое INSTDIR (чужие данные не трогаем).
  Call un.DeleteRepairLeftovers ; QC 12:14 CET остатки ремонта поименно
  Delete /REBOOTOK "$INSTDIR\Blitz Stats.exe"
  Delete /REBOOTOK "$INSTDIR\Blitz Stats.exe.fuses-bak-*" ; П28OB28-OB03
  Delete /REBOOTOK "$INSTDIR\Uninstall.exe"
  Delete /REBOOTOK "$INSTDIR\icon.ico"
  Delete /REBOOTOK "$INSTDIR\refresh-taskbar-icon.ps1"
  Delete /REBOOTOK "$INSTDIR\.blitz-stats-install"
  Delete /REBOOTOK "$INSTDIR\.blitz-stats-staging" ; П25CW-QS01
  Delete /REBOOTOK "$INSTDIR\.blitz-stats-backup" ; П25CW-QS01
  Delete /REBOOTOK "$INSTDIR\.blitz-update-result-*.json"
  Delete /REBOOTOK "$INSTDIR\.blitz-update-result-*.json.tmp" ; П25CS-QG02
  Delete /REBOOTOK "$INSTDIR\chrome_100_percent.pak"
  Delete /REBOOTOK "$INSTDIR\chrome_200_percent.pak"
  Delete /REBOOTOK "$INSTDIR\d3dcompiler_47.dll"
  Delete /REBOOTOK "$INSTDIR\dxcompiler.dll"
  Delete /REBOOTOK "$INSTDIR\Blitz Stats_wer.dll"
  Delete /REBOOTOK "$INSTDIR\ffmpeg.dll"
  Delete /REBOOTOK "$INSTDIR\icudtl.dat"
  Delete /REBOOTOK "$INSTDIR\libEGL.dll"
  Delete /REBOOTOK "$INSTDIR\libGLESv2.dll"
  Delete /REBOOTOK "$INSTDIR\LICENSE.electron.txt"
  Delete /REBOOTOK "$INSTDIR\LICENSES.chromium.html"
  Delete /REBOOTOK "$INSTDIR\resources.pak"
  Delete /REBOOTOK "$INSTDIR\snapshot_blob.bin"
  Delete /REBOOTOK "$INSTDIR\v8_context_snapshot.bin"
  Delete /REBOOTOK "$INSTDIR\vk_swiftshader.dll"
  Delete /REBOOTOK "$INSTDIR\vk_swiftshader_icd.json"
  Delete /REBOOTOK "$INSTDIR\vulkan-1.dll"
  System::Call 'kernel32::GetFileAttributesW(w "$INSTDIR\resources") i.r2'
  IntOp $3 $2 & 1024
  ${If} $3 == 0
    RMDir /r /REBOOTOK "$INSTDIR\resources"
  ${EndIf}
  System::Call 'kernel32::GetFileAttributesW(w "$INSTDIR\locales") i.r2'
  IntOp $3 $2 & 1024
  ${If} $3 == 0
    RMDir /r /REBOOTOK "$INSTDIR\locales"
  ${EndIf}
  System::Call 'kernel32::GetFileAttributesW(w "$INSTDIR\swiftshader") i.r2'
  IntOp $3 $2 & 1024
  ${If} $3 == 0
    RMDir /r /REBOOTOK "$INSTDIR\swiftshader"
  ${EndIf}
  ClearErrors
  RMDir "$INSTDIR"
  IfErrors 0 un_rmdir_ok
  IfFileExists "$INSTDIR\*.*" 0 un_rmdir_ok
  Call un.PendingDeleteForInstDir ; П22PD232 остаток запланирован или настоящий
  ${If} $PendingDeleteCode == 10
    MessageBox MB_OK|MB_ICONEXCLAMATION "$(MsgNotFullyRemovedReboot)" /SD IDOK
  ${Else}
    MessageBox MB_OK|MB_ICONEXCLAMATION "$(MsgNotFullyRemoved)" /SD IDOK
  ${EndIf}
  un_rmdir_ok:
  ; ПDT4-230: соседи staging/backup (полная копия приложения) не
  ; переживают деинсталляцию; удаляем только с проверенным содержимым
  ; маркера, чужие папки с такими именами не трогаем.
  StrCpy $StagingDir "$INSTDIR.blitz-staging"
  StrCpy $BackupDir "$INSTDIR.blitz-backup"
  IfFileExists "$StagingDir\.blitz-stats-staging" 0 un_staging_done
    ClearErrors
    FileOpen $3 "$StagingDir\.blitz-stats-staging" r
    IfErrors un_staging_done
    FileRead $3 $4
    FileClose $3
    StrCpy $5 $4 20
    System::Call 'kernel32::GetFileAttributesW(w "$StagingDir") i.r2'
    IntOp $3 $2 & 1024
    ${If} $5 == "Blitz Stats staging "
    ${AndIf} $3 == 0
      RMDir /r /REBOOTOK "$StagingDir"
    ${EndIf}
  un_staging_done:
  IfFileExists "$BackupDir\.blitz-stats-backup" 0 un_backup_done
    ClearErrors
    FileOpen $3 "$BackupDir\.blitz-stats-backup" r
    IfErrors un_backup_done
    FileRead $3 $4
    FileClose $3
    StrCpy $5 $4 19
    System::Call 'kernel32::GetFileAttributesW(w "$BackupDir") i.r2'
    IntOp $3 $2 & 1024
    ${If} $5 == "Blitz Stats backup "
    ${AndIf} $3 == 0
      ; HY08: тихая деинсталляция backup сохраняет (/SD IDNO, как данные).
      MessageBox MB_YESNO|MB_DEFBUTTON2|MB_ICONQUESTION "$(MsgDeleteBackup)" /SD IDNO IDYES un_backup_delete IDNO un_backup_done
      un_backup_delete:
      RMDir /r /REBOOTOK "$BackupDir"
    ${EndIf}
  un_backup_done:
  ; П22BKP232: неполная папка без exe, убранная при восстановлении
  ; backup, не переживает деинсталляцию молча: только с проверенным
  ; маркером установки и с тем же вопросом, что backup.
  StrCpy $IncompleteDir "$INSTDIR.blitz-incomplete"
  IfFileExists "$IncompleteDir\.blitz-stats-install" 0 un_incomplete_done
    ClearErrors
    FileOpen $3 "$IncompleteDir\.blitz-stats-install" r
    IfErrors un_incomplete_done
    FileRead $3 $4
    FileClose $3
    StrCpy $5 $4 12
    System::Call 'kernel32::GetFileAttributesW(w "$IncompleteDir") i.r2'
    IntOp $3 $2 & 1024
    ${If} $5 == "Blitz Stats "
    ${AndIf} $3 == 0
      StrCpy $BackupDir $IncompleteDir
      MessageBox MB_YESNO|MB_DEFBUTTON2|MB_ICONQUESTION "$(MsgDeleteBackup)" /SD IDNO IDYES un_incomplete_delete IDNO un_incomplete_done
      un_incomplete_delete:
      RMDir /r /REBOOTOK "$IncompleteDir"
    ${EndIf}
  un_incomplete_done:
  !insertmacro UnDeleteOwnShortcut un_lnk_desktop_all "$DESKTOP\${APPNAME}.lnk"
  !insertmacro UnDeleteOwnShortcut un_lnk_start_all "$SMPROGRAMS\${APPNAME}\${APPNAME}.lnk"
  Delete "$SMPROGRAMS\${APPNAME}\$(MsgUninstallLnk).lnk"
  Delete "$SMPROGRAMS\${APPNAME}\Удалить ${APPNAME}.lnk" ; DH2024-B6: известные имена, не wildcard
  Delete "$SMPROGRAMS\${APPNAME}\Uninstall ${APPNAME}.lnk"
Delete "$SMPROGRAMS\${APPNAME}\Видалити ${APPNAME}.lnk" ; ПDH0626D16-XE01 украинский ярлык
  RMDir "$SMPROGRAMS\${APPNAME}"
  !insertmacro DeleteGhostOrOwnArpKey HKLM ; DH1914D16-ZHH02 деинсталлятор не сносит регистрацию живой второй копии
  !insertmacro DeleteGhostOrOwnArpKey HKCU ; DH1914D16-ZHH02
  ${If} ${RunningX64}
    SetRegView 64
    !insertmacro DeleteGhostOrOwnArpKey HKLM ; DH1914D16-ZHH02
    !insertmacro DeleteGhostOrOwnArpKey HKCU ; DH1914D16-ZHH02
    StrCpy $UninstOwnsProtocol 0
    !insertmacro UnCheckProtocolOurs HKLM "" $UninstOwnsProtocol
    ${If} $UninstOwnsProtocol == 1
      DeleteRegKey HKLM "Software\Classes\blitz-stats"
    ${EndIf}
    !insertmacro UnDeleteFileAssocs HKLM ""
    SetRegView 32
  ${EndIf}
  StrCpy $UninstOwnsProtocol 0
  !insertmacro UnCheckProtocolOurs HKCU "" $UninstOwnsProtocol
  ${If} $UninstOwnsProtocol == 1
    DeleteRegKey HKCU "Software\Classes\blitz-stats"
    ; ПBI19-230: UserChoice протокола не переживает удаление.
    DeleteRegKey HKCU "Software\Microsoft\Windows\Shell\Associations\UrlAssociations\blitz-stats"
  ${EndIf}
  !insertmacro UnDeleteFileAssocs HKCU ""
  !insertmacro UnCleanFileExtsBoth HKCU ""
  StrCpy $UninstOwnsProtocol 0
  !insertmacro UnCheckProtocolOurs HKLM "" $UninstOwnsProtocol
  ${If} $UninstOwnsProtocol == 1
    DeleteRegKey HKLM "Software\Classes\blitz-stats"
  ${EndIf}
  !insertmacro UnDeleteFileAssocs HKLM ""
  ; DH1629-KM05/KM06/KM11: App Paths, Capabilities и ProgId протокола
  ; снимаются только свои (значение ведёт в этот INSTDIR / наша ссылка).
  ReadRegStr $0 HKLM "Software\Microsoft\Windows\CurrentVersion\App Paths\${APPNAME}.exe" ""
  ${If} $0 == "$INSTDIR\${APPNAME}.exe"
    DeleteRegKey HKLM "Software\Microsoft\Windows\CurrentVersion\App Paths\${APPNAME}.exe"
  ${EndIf}
  ReadRegStr $0 HKLM "Software\RegisteredApplications" "${APPNAME}"
  StrCpy $UninstOwnsAssoc 0
  !insertmacro UnCheckValueOurs HKLM "Software\Classes\BlitzStats.Protocol\shell\open\command" "" $UninstOwnsAssoc
  ${If} $UninstOwnsAssoc == 0 ; DH1914D16-ZHH04 Capabilities могли писаться только за свои файловые ассоциации без протокола; П24AW234 владение — ранним снимком до удаления, ProgId к этому месту уже снесены UnDeleteFileAssocs HKLM выше и повторное чтение мертво
    StrCpy $UninstOwnsAssoc $UninstCapsReplayOurs
  ${EndIf}
  ${If} $UninstOwnsAssoc == 0
    StrCpy $UninstOwnsAssoc $UninstCapsLicenseOurs
  ${EndIf}
  ${If} $0 == "Software\BlitzStats\Capabilities"
  ${AndIf} $UninstOwnsAssoc == 1
    DeleteRegValue HKLM "Software\RegisteredApplications" "${APPNAME}"
    DeleteRegKey HKLM "Software\BlitzStats\Capabilities"
    DeleteRegKey /ifempty HKLM "Software\BlitzStats"
  ${EndIf}
  StrCpy $UninstOwnsAssoc 0
  !insertmacro UnCheckValueOurs HKLM "Software\Classes\BlitzStats.Protocol\shell\open\command" "" $UninstOwnsAssoc ; DH0744D16-WY05 лишняя пустая вставка ломала компиляцию NSIS
  ${If} $UninstOwnsAssoc == 1
    DeleteRegKey HKLM "Software\Classes\BlitzStats.Protocol"
  ${EndIf}
  ; Y10: папка данных (%APPDATA%\Blitz Stats: настройки, ключи, лицензия,
  ; история, логи, очереди, Crashpad) не удаляется молча и не остаётся
  ; молча — спрашиваем. Тихая деинсталляция (/S) данные сохраняет (/SD IDNO).
  SetShellVarContext current
  ; ПDIFFA4-230: per-user ярлыки старых версий при удалении тоже уходят.
  !insertmacro UnDeleteOwnShortcut un_lnk_desktop_user "$DESKTOP\${APPNAME}.lnk"
  !insertmacro UnDeleteOwnShortcut un_lnk_start_user "$SMPROGRAMS\${APPNAME}\${APPNAME}.lnk"
  Delete "$SMPROGRAMS\${APPNAME}\Удалить ${APPNAME}.lnk" ; DH2024-B6
  Delete "$SMPROGRAMS\${APPNAME}\Uninstall ${APPNAME}.lnk"
Delete "$SMPROGRAMS\${APPNAME}\Видалити ${APPNAME}.lnk" ; ПDH0626D16-XE01 украинский ярлык
  RMDir "$SMPROGRAMS\${APPNAME}"
  Delete "$APPDATA\Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar\${APPNAME}.lnk"
  Delete "$APPDATA\Microsoft\Internet Explorer\Quick Launch\User Pinned\StartMenu\${APPNAME}.lnk"
  System::Call 'kernel32::GetFileAttributesW(w "$LOCALAPPDATA\blitz-stats") i.r2'
  IntOp $3 $2 & 1024
  ${If} $3 == 0
    RMDir /r "$LOCALAPPDATA\blitz-stats"
  ${EndIf}
  ; П23UD234: ответ на вопрос о данных получен в начале секции,
  ; здесь только исполнение по $WipeData.
  ${If} $WipeData == 1
    System::Call 'kernel32::GetFileAttributesW(w "$APPDATA\${APPNAME}") i.r2'
    IntOp $3 $2 & 1024
    ${If} $3 == 0
      RMDir /r "$APPDATA\${APPNAME}"
    ${EndIf}
  ${EndIf}
  ; П06UP232: профили для кэша, данных и списка переходов — тот же
  ; список ProfileList реестра и известные папки куста, что у ярлыков
  ; ниже, а не перебор папок ProfilesDirectory: папка-копия рядом с
  ; профилями не трогается, профиль вне общей папки и перенаправленные
  ; AppData находятся. Кэш уходит всегда, данные и список переходов —
  ; только по согласию выше (тихая /S = /SD IDNO, данные сохраняются).
  ; Known folders всех профилей: Desktop/Programs/AppData берутся из
  ; User Shell Folders куста каждого профиля (загруженного или
  ; NTUSER.DAT через reg load), а не жёстким путём профиля.
  ; DH2146D16-ZJF04: reg.exe — абсолютный System32 через окружение,
  ; elevated деинсталлятор не ищет исполняемый файл по PATH.
  System::Call 'kernel32::SetEnvironmentVariableW(w "BLITZ_REG_EXE", w "$WINDIR\System32\reg.exe")'
  System::Call 'kernel32::SetEnvironmentVariableW(w "BLITZ_WIPE_DATA", w "$WipeData")'
  System::Call 'kernel32::SetEnvironmentVariableW(w "BLITZ_UNINST_EXE", w "$INSTDIR\${APPNAME}.exe")'
  ClearErrors
  ; 2.3.3: скрипт файлом, не -Command ~2406 символов (обрезка
  ; NSIS_MAX_STRLEN=1024, см. AclCheckDir): per-profile ярлыки и
  ; taskbar/startmenu пины молча не чистились fail-open. Имена
  ; ярлыков удаления по-русски/украински — кодами [char]: FileWrite
  ; пишет ANSI, кириллица в .ps1 зависела бы от кодовой страницы.
  InitPluginsDir
  ClearErrors
  FileOpen $PsProbeHandle "$PLUGINSDIR\blitz-known-folders.ps1" w
  IfErrors un_known_folders_done
  FileWrite $PsProbeHandle "$$ErrorActionPreference='Continue'$\r$\n"
  FileWrite $PsProbeHandle "$$names=@('Blitz Stats.lnk')$\r$\n"
  FileWrite $PsProbeHandle "$$unNames=@('Blitz Stats.lnk',((-join [char[]]@(1059,1076,1072,1083,1080,1090,1100)) + ' Blitz Stats.lnk'),'Uninstall Blitz Stats.lnk',((-join [char[]]@(1042,1080,1076,1072,1083,1080,1090,1080)) + ' Blitz Stats.lnk'))$\r$\n"
  FileWrite $PsProbeHandle "$$expand={ param($$v,$$prof) if (-not $$v) { $$null } else { [Environment]::ExpandEnvironmentVariables(([string]$$v).Replace('%USERPROFILE%',$$prof)) } }$\r$\n"
  FileWrite $PsProbeHandle "$$rmTree={ param($$p) try { $$it=Get-Item -LiteralPath $$p -Force -ErrorAction SilentlyContinue; if ($$it -and -not ($$it.Attributes -band [IO.FileAttributes]::ReparsePoint)) { Remove-Item -LiteralPath $$p -Recurse -Force -ErrorAction SilentlyContinue } } catch { } }$\r$\n"
  FileWrite $PsProbeHandle "$$list=Get-ChildItem 'Registry::HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\Windows NT\CurrentVersion\ProfileList' -ErrorAction SilentlyContinue$\r$\n"
  FileWrite $PsProbeHandle "foreach ($$key in $$list) {$\r$\n"
  FileWrite $PsProbeHandle "  try {$\r$\n"
  FileWrite $PsProbeHandle "    $$sid=$$key.PSChildName$\r$\n"
  FileWrite $PsProbeHandle "    $$prof=[Environment]::ExpandEnvironmentVariables([string](Get-ItemProperty $$key.PSPath -ErrorAction SilentlyContinue).ProfileImagePath)$\r$\n"
  FileWrite $PsProbeHandle "    if (-not $$prof -or -not (Test-Path $$prof)) { continue }$\r$\n"
  FileWrite $PsProbeHandle "    $$hive='Registry::HKEY_USERS\' + $$sid$\r$\n"
  FileWrite $PsProbeHandle "    $$loaded=$$false$\r$\n"
  FileWrite $PsProbeHandle "    if (-not (Test-Path $$hive)) {$\r$\n"
  FileWrite $PsProbeHandle "      $$dat=Join-Path $$prof 'NTUSER.DAT'$\r$\n"
  FileWrite $PsProbeHandle "      if (Test-Path $$dat) {$\r$\n"
  FileWrite $PsProbeHandle "        & $$env:BLITZ_REG_EXE load ('HKU\BlitzUninst-' + $$sid) $$dat | Out-Null$\r$\n"
  FileWrite $PsProbeHandle "        if (Test-Path ('Registry::HKEY_USERS\BlitzUninst-' + $$sid)) { $$hive='Registry::HKEY_USERS\BlitzUninst-' + $$sid; $$loaded=$$true }$\r$\n"
  FileWrite $PsProbeHandle "      }$\r$\n"
  FileWrite $PsProbeHandle "    }$\r$\n"
  FileWrite $PsProbeHandle "    $$usf=Get-ItemProperty ($$hive + '\Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders') -ErrorAction SilentlyContinue$\r$\n"
  FileWrite $PsProbeHandle "    $$desktop=& $$expand $$usf.Desktop $$prof$\r$\n"
  FileWrite $PsProbeHandle "    if (-not $$desktop) { $$desktop=Join-Path $$prof 'Desktop' }$\r$\n"
  FileWrite $PsProbeHandle "    $$programs=& $$expand $$usf.Programs $$prof$\r$\n"
  FileWrite $PsProbeHandle "    if (-not $$programs) { $$programs=Join-Path $$prof 'AppData\Roaming\Microsoft\Windows\Start Menu\Programs' }$\r$\n"
  FileWrite $PsProbeHandle "    $$appdata=& $$expand $$usf.AppData $$prof$\r$\n"
  FileWrite $PsProbeHandle "    if (-not $$appdata) { $$appdata=Join-Path $$prof 'AppData\Roaming' }$\r$\n"
  FileWrite $PsProbeHandle "    $$localappdata=& $$expand $$usf.'Local AppData' $$prof$\r$\n"
  FileWrite $PsProbeHandle "    if (-not $$localappdata) { $$localappdata=Join-Path $$prof 'AppData\Local' }$\r$\n"
  FileWrite $PsProbeHandle "    & $$rmTree (Join-Path $$localappdata 'blitz-stats')$\r$\n"
  FileWrite $PsProbeHandle "    if ($$env:BLITZ_WIPE_DATA -eq '1') { & $$rmTree (Join-Path $$appdata 'Blitz Stats') }$\r$\n"
  FileWrite $PsProbeHandle "    if ($$env:BLITZ_WIPE_DATA -eq '1') { foreach ($$pat in @('CustomDestinations\*.customDestinations-ms','AutomaticDestinations\*.automaticDestinations-ms')) { Get-ChildItem (Join-Path $$appdata ('Microsoft\Windows\Recent\' + $$pat)) -ErrorAction SilentlyContinue | ForEach-Object { try { $$t=[Text.Encoding]::Unicode.GetString([IO.File]::ReadAllBytes($$_.FullName)); if ($$t.Contains($$env:BLITZ_UNINST_EXE)) { Remove-Item -LiteralPath $$_.FullName -Force -ErrorAction SilentlyContinue } } catch { } } } } }$\r$\n"
  FileWrite $PsProbeHandle "    $$ownLnk={ param($$p) try { $$s=(New-Object -ComObject WScript.Shell).CreateShortcut($$p); ([string]$$s.TargetPath) -eq $$env:BLITZ_UNINST_EXE } catch { $$false } }$\r$\n"
  FileWrite $PsProbeHandle "    foreach ($$n in $$names) { $$lp=Join-Path $$desktop $$n; if (& $$ownLnk $$lp) { Remove-Item $$lp -Force -ErrorAction SilentlyContinue } }$\r$\n"
  FileWrite $PsProbeHandle "    foreach ($$n in $$unNames) { $$lp=Join-Path (Join-Path $$programs 'Blitz Stats') $$n; if ($$n -ne 'Blitz Stats.lnk' -or (& $$ownLnk $$lp)) { Remove-Item $$lp -Force -ErrorAction SilentlyContinue } }$\r$\n"
  FileWrite $PsProbeHandle "    Remove-Item (Join-Path $$programs 'Blitz Stats') -Force -ErrorAction SilentlyContinue$\r$\n"
  FileWrite $PsProbeHandle "    foreach ($$pin in @('Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar\Blitz Stats.lnk','Microsoft\Internet Explorer\Quick Launch\User Pinned\StartMenu\Blitz Stats.lnk')) { Remove-Item (Join-Path $$appdata $$pin) -Force -ErrorAction SilentlyContinue }$\r$\n"
  FileWrite $PsProbeHandle "    if ($$loaded) { [gc]::Collect(); & $$env:BLITZ_REG_EXE unload ('HKU\BlitzUninst-' + $$sid) | Out-Null }$\r$\n"
  FileWrite $PsProbeHandle "  } catch { }$\r$\n"
  FileWrite $PsProbeHandle "}$\r$\n"
  FileWrite $PsProbeHandle "exit 0$\r$\n"
  FileClose $PsProbeHandle
  IfErrors un_known_folders_done
  ClearErrors
  nsExec::ExecToStack /TIMEOUT=120000 '"$WINDIR\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\blitz-known-folders.ps1"'
  Pop $0
  Pop $1
  un_known_folders_done:
  Delete "$PLUGINSDIR\blitz-known-folders.ps1"
  ; DH1629-KM07: по согласию на удаление данных чистятся настройки
  ; уведомлений и список переходов своего AUMID по всем профилям;
  ; тихая деинсталляция (/SD IDNO) следы осознанно сохраняет.
  ${If} $WipeData == 1
    DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Notifications\Settings\com.blitzstats.app"
    StrCpy $UninstHiveIdx 0
    ${Do}
      EnumRegKey $UninstHive HKU "" $UninstHiveIdx
      ${If} $UninstHive == ""
        ${ExitDo}
      ${EndIf}
      DeleteRegKey HKU "$UninstHive\Software\Microsoft\Windows\CurrentVersion\Notifications\Settings\com.blitzstats.app"
      IntOp $UninstHiveIdx $UninstHiveIdx + 1
    ${Loop}
    ; П06UP232: список переходов снесён тем же проходом ProfileList
    ; выше (известная папка Recent каждого профиля), не wildcard-ом.
  ${EndIf}
  SetShellVarContext all
  ; DH1629-KM03: оболочка уведомляется об ассоциациях/ярлыках, как при установке.
  System::Call "shell32::SHChangeNotify(i 0x8000000, i 0, i 0, i 0)"
  ; П22PD232: отложенное удаление честно названо: GUI предлагает
  ; перезагрузку финальной страницей, тихий режим — лог + код 3010.
  IfRebootFlag 0 un_no_reboot_needed
  !insertmacro InstallerLogLine fv_un_reboot_needed "Деинсталляция завершена, для полного удаления файлов из папки $INSTDIR нужна перезагрузка компьютера"
  ${If} ${Silent}
    SetErrorLevel 3010
  ${EndIf}
  un_no_reboot_needed:
SectionEnd
