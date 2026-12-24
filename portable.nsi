; Blitz Stats — portable self-extracting launcher (NSIS)
; ВАЖНО: файл ДОЛЖЕН сохраняться в UTF-8 С BOM, как installer.nsi —
; без BOM makensis читает русский текст как ANSI (mojibake).
; Extracts the app to a temp folder and runs it. No installation, no admin rights.
; VERSION comes from the build: makensis /DVERSION=x.y.z (like installer.nsi).
; Locally without the parameter it is a dev value — do not publish that build.
; DH1519-JD04: русские LangString и пути с кириллицей, как installer.nsi
Unicode true
!define APPNAME "Blitz Stats"
!ifndef VERSION
  !error "VERSION is required: dev build 0.0.0-dev must not be built or published (HY18)"
!endif
!if "${VERSION}" == "0.0.0-dev"
  !error "VERSION=0.0.0-dev is a dev build and must not be built or published (HY18)"
!endif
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
Name "${APPNAME} ${VERSION} Portable"
OutFile "BlitzStats-Portable-${VERSION}.exe"
; ПИ 2.2.8: пути абсолютные через ${__FILEDIR__}, как в installer.nsi
; (относительные ломали Windows makensis — класс сборки #6, 2.2.5).
Icon "${__FILEDIR__}\src-build\assets\icon.ico"
ManifestDPIAware true
; MAXC6-230: длинные пути в манифесте portable-лаунчера.
ManifestLongPathAware true
; 2.1.11: non-solid LZMA — the /SOLID stream crashes makensis (SIGBUS/SIGSEGV)
; on this low-memory Linux VM when it buffers the 201 MB app exe.
; Same LZMA algorithm, per-file streams; installed app identical.
SetCompressor lzma
RequestExecutionLevel user
; ПBI1-230: VersionInfo как у установщика (AV/SmartScreen метаданные).
!if "${VERSION}" != "0.0.0-dev"
  VIProductVersion "${VERSION_NUMERIC}.0"
  VIAddVersionKey /LANG=1049 "ProductName" "${APPNAME} Portable"
  VIAddVersionKey /LANG=1049 "CompanyName" "Atomscar"
  VIAddVersionKey /LANG=1049 "FileDescription" "${APPNAME} Portable"
  VIAddVersionKey /LANG=1049 "FileVersion" "${VERSION_NUMERIC}.0"
  VIAddVersionKey /LANG=1049 "ProductVersion" "${VERSION}"
  VIAddVersionKey /LANG=1049 "OriginalFilename" "BlitzStats-Portable-${VERSION}.exe"
  VIAddVersionKey /LANG=1033 "ProductName" "${APPNAME} Portable"
  VIAddVersionKey /LANG=1033 "CompanyName" "Atomscar"
  VIAddVersionKey /LANG=1033 "FileDescription" "${APPNAME} Portable"
  VIAddVersionKey /LANG=1033 "FileVersion" "${VERSION_NUMERIC}.0"
  VIAddVersionKey /LANG=1033 "ProductVersion" "${VERSION}"
  VIAddVersionKey /LANG=1033 "OriginalFilename" "BlitzStats-Portable-${VERSION}.exe"
  VIAddVersionKey /LANG=1033 "LegalCopyright" "Atomscar"
  VIAddVersionKey /LANG=1033 "InternalName" "BlitzStats-Portable"
  VIAddVersionKey /LANG=1033 "Comments" "Blitz Stats portable"
  VIAddVersionKey /LANG=1049 "LegalCopyright" "Atomscar"
  VIAddVersionKey /LANG=1049 "InternalName" "BlitzStats-Portable"
  VIAddVersionKey /LANG=1049 "Comments" "Blitz Stats portable"
  VIAddVersionKey /LANG=1058 "ProductName" "${APPNAME} Portable"
  VIAddVersionKey /LANG=1058 "CompanyName" "Atomscar"
  VIAddVersionKey /LANG=1058 "FileDescription" "${APPNAME} Portable"
  VIAddVersionKey /LANG=1058 "FileVersion" "${VERSION_NUMERIC}.0"
  VIAddVersionKey /LANG=1058 "ProductVersion" "${VERSION}"
  VIAddVersionKey /LANG=1058 "OriginalFilename" "BlitzStats-Portable-${VERSION}.exe"
  VIAddVersionKey /LANG=1058 "LegalCopyright" "Atomscar"
  VIAddVersionKey /LANG=1058 "InternalName" "BlitzStats-Portable"
  VIAddVersionKey /LANG=1058 "Comments" "Blitz Stats portable"
!endif
SilentInstall silent
; ПИНСТ230: папка распаковки непредсказуема и свежая на каждый запуск
; (задаётся в .onInit) — подложенный exe/DLL не подхватывается.

!include "FileFunc.nsh"
!include "LogicLib.nsh"
!include "WordFunc.nsh"
!insertmacro GetFileVersion
!insertmacro GetParameters
; Ф56U: макроса GetDiskFreeSpace в FileFunc.nsh нет (release-build
; #13: Invalid command на строке проверки места) — свободное место
; даёт DriveSpace /D=F, единица /S=K (КБ, как порог 362351 ниже),
; ошибка проверки — пустая строка, ветка ниже её пропускает.
!insertmacro DriveSpace

; HY17: сообщения portable по языку системы (RU/EN), как установщик.
LoadLanguageFile "${NSISDIR}\Contrib\Language files\English.nlf"
LoadLanguageFile "${NSISDIR}\Contrib\Language files\Russian.nlf"
LoadLanguageFile "${NSISDIR}\Contrib\Language files\Ukrainian.nlf" ; П29PS29-PS07
LangString MsgPortableTemp 1033 "Failed to create a temporary folder for Blitz Stats."
LangString MsgPortableTemp 1049 "Не удалось создать временную папку для Blitz Stats."
LangString MsgPortableTemp 1058 "Не вдалося створити тимчасову папку для Blitz Stats." ; П29PS29-PS07
LangString MsgPortableExtract 1033 "Extracting Blitz Stats failed."
LangString MsgPortableExtract 1049 "Распаковка Blitz Stats не удалась."
LangString MsgPortableExtract 1058 "Розпакування Blitz Stats не вдалося." ; П29PS29-PS07
LangString MsgPortableNoSpace 1033 "Not enough free space in the temporary folder to extract Blitz Stats (about 362 MB needed). Free up space and run it again." ; DH1914D16-ZHH05
LangString MsgPortableNoSpace 1049 "Недостаточно свободного места во временной папке для распаковки Blitz Stats (нужно около 362 МБ). Освободите место и запустите ещё раз." ; DH1914D16-ZHH05
LangString MsgPortableNoSpace 1058 "Недостатньо вільного місця у тимчасовій папці для розпакування Blitz Stats (потрібно близько 362 МБ). Звільніть місце і запустіть ще раз." ; DH1914D16-ZHH05
LangString MsgPortableLaunch 1033 "Failed to launch Blitz Stats. Your antivirus may have blocked it."
LangString MsgPortableLaunch 1049 "Не удалось запустить Blitz Stats. Возможно, запуск заблокировал антивирус."
LangString MsgPortableLaunch 1058 "Не вдалося запустити Blitz Stats. Можливо, запуск заблокував антивірус." ; П29PS29-PS07
LangString MsgPortableCheckError 1033 "Could not check whether Blitz Stats is already running (error). Launch cancelled."
LangString MsgPortableCheckError 1049 "Не удалось проверить, запущен ли Blitz Stats (error). Запуск отменён."
LangString MsgPortableCheckError 1058 "Не вдалося перевірити, чи запущено Blitz Stats (error). Запуск скасовано." ; П29PS29-PS07
LangString MsgPortableExtractBusy 1033 "Blitz Stats is still being extracted by the previous launch (slow disk). This launch is waiting and will continue automatically when extraction finishes - you do not need to run it again. Click OK to keep waiting." ; П23PW232
LangString MsgPortableExtractBusy 1049 "Blitz Stats всё ещё распаковывается предыдущим запуском (медленный диск). Этот запуск ждёт и продолжится автоматически, когда распаковка закончится, - запускать ещё раз не нужно. Нажмите ОК, чтобы продолжить ожидание." ; П23PW232
LangString MsgPortableExtractBusy 1058 "Blitz Stats усе ще розпаковується попереднім запуском (повільний диск). Цей запуск чекає і продовжиться автоматично, коли розпакування завершиться, - запускати ще раз не потрібно. Натисніть ОК, щоб продовжити очікування." ; П23PW232 
LangString MsgPortableLongPath 1033 "The temporary folder path is too long for Blitz Stats without Windows long paths enabled. Enable long paths in Windows or set TEMP to a shorter folder, then run it again." ; П23PB232
LangString MsgPortableLongPath 1049 "Путь временной папки слишком длинный для Blitz Stats без включённых длинных путей Windows. Включите длинные пути в Windows или задайте TEMP более короткой папкой и запустите ещё раз." ; П23PB232
LangString MsgPortableLongPath 1058 "Шлях тимчасової папки задовгий для Blitz Stats без увімкнених довгих шляхів Windows. Увімкніть довгі шляхи у Windows або задайте TEMP коротшою папкою і запустіть ще раз." ; П23PB232

Var CmdParams
Var ExtractTry
Var PID ; FH04: собственный PID лаунчера
Var RelaunchWaitTry ; П25DF-RL02: ожидание relaunch-экземпляра из той же распаковки
Var ExtractMutexZHH ; DH1914D16-ZHH05 mutex распаковки: повторный запуск не плодит вторую распаковку
Var ExtractMutexTryZHH ; DH1914D16-ZHH05

; Ф56V: тот же класс, что установщик (release-build #14): portable
; из PowerShell 7 передавал дочернему Windows PowerShell 5.1
; PSModulePath PowerShell 7, автозагрузка модулей 5.1 ломалась,
; общий код ошибки PowerShell 1 читался протоколом проверки как
; «экземпляр запущен». PSModulePath закрепляется только на
; системных модулях 5.1, WinPSModulePath убирается; протокол
; проверки 10/20/0, результат job — значение (return), не exit
; внутри job (Receive-Job его не возвращает). Лог — только при
; ошибке/отказе, не на каждый запуск:
; $TEMP\BlitzStats-Portable-<версия>-<pid>-<tick>.log.
Var InstallerLogPath
Var InstallerLogMsg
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
!macro InitInstallerDiagnostics
  System::Call 'kernel32::SetEnvironmentVariableW(w "PSModulePath", w "$WINDIR\System32\WindowsPowerShell\v1.0\Modules")'
  System::Call 'kernel32::SetEnvironmentVariableW(w "WinPSModulePath", p 0)'
  System::Call "kernel32::GetCurrentProcessId()i.r0"
  System::Call "kernel32::GetTickCount()i.r1"
  StrCpy $InstallerLogPath "$TEMP\BlitzStats-Portable-${VERSION}-$0-$1.log"
!macroend

Function .onInit
  !insertmacro InitInstallerDiagnostics
  ; ПDIFFA5-230: /D=путь portable сознательно НЕ поддерживает: распаковка
  ; только в свежую непредсказуемую папку %TEMP% (подложенный exe/DLL и
  ; RMDir /r по чужому пути — риск), поэтому $INSTDIR задаётся ниже и
  ; /D= игнорируется явно, а не молча случайно. Установщик /D= уважает.
  ; CW14-230: параметры/deep-link читаются до проверки экземпляра.
  ${GetParameters} $CmdParams
  ; DH1914D16-ZHH05 + DH2146D16-ZJF06: распаковка одна на сессию —
  ; повторный запуск во время распаковки ждёт её конца (до 600 с на
  ; медленном диске), а не распаковывает
  ; вторую копию рядом; после распаковки mutex отпускается в секции,
  ; deep-link к уже запущенному приложению не блокируется.
  StrCpy $ExtractMutexTryZHH 0
  extract_mutex_wait:
  System::Call 'kernel32::CreateMutexW(p 0, i 0, w "Local\BlitzStats-PortableExtract") p .r3 ?e'
  Pop $2
  StrCpy $ExtractMutexZHH $3
  ${If} $2 == 183
    System::Call 'kernel32::CloseHandle(p $ExtractMutexZHH)'
    IntOp $ExtractMutexTryZHH $ExtractMutexTryZHH + 1
    ${If} $ExtractMutexTryZHH > 600
      ; П22MX232: имя мьютекса предсказуемо, чужой процесс мог занять
      ; его заранее — вечный Abort врал про распаковку и блокировал
      ; каждый запуск. Папка распаковки свежая и непредсказуемая на
      ; каждый запуск, поэтому после ожидания запуск продолжается без
      ; замка с честной записью в лог, а не останавливается навсегда.
      !insertmacro InstallerLogLine fv_portable_mutex_timeout "Portable: мьютекс распаковки занят дольше 600 секунд (возможно, чужим процессом), запуск продолжается без замка в свежую папку распаковки"
      Goto extract_mutex_done
    ${EndIf}
    ; П23PW232: ожидание видно покупателю поименно — после 10 секунд
    ; и далее каждые 120 секунд сообщение показывается, а не молчит
    ; до десяти минут в тихом режиме; после ОК ожидание продолжается
    ; автоматически, повторный запуск не нужен.
    ${If} $ExtractMutexTryZHH == 10
    ${OrIf} $ExtractMutexTryZHH == 130
    ${OrIf} $ExtractMutexTryZHH == 250
    ${OrIf} $ExtractMutexTryZHH == 370
    ${OrIf} $ExtractMutexTryZHH == 490
      !insertmacro InstallerLogLine fv_portable_mutex_wait_visible "Portable: ожидание мьютекса распаковки $ExtractMutexTryZHH секунд, покупателю показано сообщение об ожидании"
      MessageBox MB_OK|MB_ICONINFORMATION "$(MsgPortableExtractBusy)"
    ${EndIf}
    Sleep 1000
    Goto extract_mutex_wait
  ${EndIf}
  ${If} $ExtractMutexZHH == 0
  ${OrIf} $2 != 0
    MessageBox MB_OK|MB_ICONSTOP "$(MsgPortableCheckError)"
    Abort
  ${EndIf}
  extract_mutex_done:
  ; Запущенный экземпляр — по процессу, не заголовку окна. Без
  ; параметров показываем открытое приложение и выходим; с параметрами
  ; (deep-link blitz-stats://) распаковываемся и запускаемся: single-
  ; instance приложения передаст argv уже открытому экземпляру.
  ; FH04: лаунчер сам называется «Blitz Stats.exe» — собственный
  ; процесс исключаем по PID, иначе portable без rename не стартует.
  System::Call "kernel32::GetCurrentProcessId()i.r0"
  StrCpy $PID $0
  ClearErrors
  ; HY09: фильтр по Path — блокирует только portable-распаковка из
  ; TEMP, установленная копия не блокирует (single-instance покажет
  ; её окно); ошибка PowerShell = "error" + fallback tasklist, не
  ; молчаливое «не запущен» и не тихий Abort без сообщения.
  ; ПME4-230: TEMP не подставляется в -like как паттерн: [] в имени
  ; пользователя — класс символов, хвостовой \ и 8.3-форма ломают
  ; совпадение. Нормализация + WildcardPattern::Escape в PowerShell.
  System::Call 'kernel32::SetEnvironmentVariableW(w "BLITZ_TEMP_DIR", w "$TEMP")'
  System::Call 'kernel32::SetEnvironmentVariableW(w "BLITZ_LAUNCHER_PID", w "$PID")'
  ; DH2024-B7: проверка ограничена по времени (job 10 c, как установщик):
  ; зависший PowerShell не вешает тихий запуск portable навсегда,
  ; timeout = exit 20 -> fallback tasklist ниже. PID лаунчера — через env:
  ; внутри job $PID чужой.
  nsExec::ExecToStack '"$WINDIR\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -Command "$$j=Start-Job -ScriptBlock { try { $$t = $$env:BLITZ_TEMP_DIR.TrimEnd($\'\\$\'); $$i = Get-Item -LiteralPath $$t -ErrorAction SilentlyContinue; if ($$i) { $$t = $$i.FullName.TrimEnd($\'\\$\') }; $$pat = [System.Management.Automation.WildcardPattern]::Escape($$t) + $\'\\BlitzStats-*\\Blitz Stats.exe$\'; $$p = Get-Process -Name $\'Blitz Stats$\' -ErrorAction SilentlyContinue | Where-Object { $$_.Id -ne [int]$$env:BLITZ_LAUNCHER_PID -and ($$_.Path -eq $$null -or $$_.Path -like $$pat) }; if ($$p) { return 10 } else { return 0 } } catch { return 20 } }; if (Wait-Job $$j -Timeout 10) { $$a=Receive-Job $$j; if ($$null -eq $$a) {exit 20}; exit $$a } else { Stop-Job $$j -Force; exit 20 }"'
  Pop $0
  Pop $1
  ; Ф56V: 10 = экземпляр из TEMP доказан, 0 = нет, прочее
  ; (20, общий 1 PowerShell, error) = проверка недоступна.
  ${If} $0 != 0
  ${AndIf} $0 != 10
    !insertmacro InstallerLogLine fv_portable_primary "Portable: проверка запущенного экземпляра PowerShell код $0, fallback tasklist (10=запущен, 0=нет, прочее=ошибка проверки)"
    StrCpy $2 "error"
    ; П28JM-ZW04: fallback с таймаутом job 10 с; таймаут/ошибка —
    ; честное «проверка недоступна» с сообщением, как прежде.
    System::Call 'kernel32::SetEnvironmentVariableW(w "BLITZ_TASKLIST_EXE", w "$WINDIR\System32\tasklist.exe")'
    ClearErrors
    nsExec::ExecToStack '"$WINDIR\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -Command "$$j=Start-Job -ScriptBlock { try { $$o=& $$env:BLITZ_TASKLIST_EXE /FI $\'IMAGENAME eq Blitz Stats.exe$\' /FI ($\'PID ne $\' + $$env:BLITZ_LAUNCHER_PID) /NH; if ($$LASTEXITCODE -ne 0) { return 20 }; if ($$o -match $\'^Blitz Stats\.exe\s+\d+\s$\') { return 10 } else { return 0 } } catch { return 20 } }; if (Wait-Job $$j -Timeout 10) { $$a=Receive-Job $$j; if ($$null -eq $$a) {exit 20}; exit $$a } else { Stop-Job $$j -Force; exit 20 }"'
    Pop $0
    Pop $1
    ${If} $0 != 0
    ${AndIf} $0 != 10
      !insertmacro InstallerLogLine fv_portable_check_error "Отказ portable: проверка запущенного экземпляра недоступна, fallback tasklist код $0, запуск отменён"
      MessageBox MB_OK|MB_ICONSTOP "$(MsgPortableCheckError)"
      Abort
    ${EndIf}
  ${EndIf}
  ${If} $0 == 10
  ${AndIf} $CmdParams == ""
    FindWindow $0 "" "Blitz Stats"
    ${If} $0 != 0
      ShowWindow $0 9 ; SW_RESTORE
      BringToFront
    ${EndIf}
    Abort
  ${EndIf}
  portable_not_running:
  StrCpy $ExtractTry 0
  pick_extract_dir:
    System::Call "kernel32::GetTickCount()i.r0"
    System::Call "kernel32::GetCurrentProcessId()i.r1"
    ; П28OR28-OR03: случайность сверх tick+pid — GUID от CoCreateGuid
    ; (криптостойкий источник Windows); пустой/нулевой GUID — отказ,
    ; а не предсказуемое имя. Существующая папка не используется.
    System::Call 'ole32::CoCreateGuid(g .r2)'
    ${If} $2 == ""
    ${OrIf} $2 == "{00000000-0000-0000-0000-000000000000}"
      MessageBox MB_OK|MB_ICONSTOP "$(MsgPortableTemp)"
      Abort
    ${EndIf}
    StrCpy $INSTDIR "$TEMP\BlitzStats-${VERSION}-$0-$1-$ExtractTry-$2"
    IfFileExists "$INSTDIR" 0 extract_dir_free
    IntOp $ExtractTry $ExtractTry + 1
    ${If} $ExtractTry > 20
      MessageBox MB_OK|MB_ICONSTOP "$(MsgPortableTemp)"
      Abort
    ${EndIf}
    Goto pick_extract_dir
  extract_dir_free:
    ClearErrors
    CreateDirectory "$INSTDIR"
    IfErrors 0 extract_dir_ok
    ; Гонка/коллизия при создании — новое имя со свежим GUID, не Abort
    ; с первой попытки и не чужая папка.
    IntOp $ExtractTry $ExtractTry + 1
    ${If} $ExtractTry > 20
      MessageBox MB_OK|MB_ICONSTOP "$(MsgPortableTemp)"
      Abort
    ${EndIf}
    Goto pick_extract_dir
  extract_dir_ok:
FunctionEnd

Section "Run"
  AddSize 1024 ; П23FS232 только запас поверх File-копии, порог места ниже — одна распакованная копия 362351 КБ
  ; DH1914D16-ZHH05: свободное место TEMP проверяется до распаковки,
  ; нехватка называется причиной, а не общим «не удалась» после паузы.
  ${DriveSpace} "$TEMP" "/D=F /S=K" $0
  ${If} $0 != ""
    StrLen $1 $0
    ${If} $1 <= 6
    ${AndIf} $0 < 362351
      MessageBox MB_OK|MB_ICONSTOP "$(MsgPortableNoSpace)"
      RMDir /r "$INSTDIR"
      Abort
    ${EndIf}
  ${Else}
    ; П24SO234 (QC 05:44): пустой DriveSpace — место неизвестно, а не
    ; достаточно: поименная строка лога и названное решение продолжать
    ; распаковку (она честно упадёт при настоящей нехватке).
    !insertmacro InstallerLogLine fv_portable_space_unknown "Portable: свободное место временной папки $TEMP проверить не удалось (DriveSpace вернул пустой результат, нужно 362351 КБ): место считается неизвестным, распаковка продолжается"
  ${EndIf}
  ; П23PB232: бюджет длины папки распаковки честно: самая глубокая
  ; вложенность полезной нагрузки — 100 символов, классический
  ; предел Windows — 259: папка до 158 символов (158+1+100=259)
  ; влезает всегда, глубже — только при включённой политике
  ; длинных путей Windows, иначе поименный отказ до распаковки, а
  ; не падение посреди неё на глубоком TEMP.
  StrLen $1 $INSTDIR
  ${If} $1 > 158
    ClearErrors
    ReadRegDWORD $2 HKLM "SYSTEM\CurrentControlSet\Control\FileSystem" "LongPathsEnabled"
    ${If} ${Errors}
    ${OrIf} $2 != 1
      MessageBox MB_OK|MB_ICONSTOP "$(MsgPortableLongPath)"
      RMDir /r "$INSTDIR"
      Abort
    ${EndIf}
  ${EndIf}
  SetOutPath "$INSTDIR"
  ; Всегда свежая распаковка в только что созданную папку: повторный
  ; запуск не исполняет чужой/старый exe из предсказуемого TEMP.
  ; Single-instance самого приложения покажет уже открытое окно.
  ClearErrors
  File /r /x .blitz-stats-install /x .blitz-stats-staging /x .blitz-stats-backup /x *.blitz-repair-tmp /x *.blitz-repair-tmp-* /x *.blitz-repair-bak /x *.blitz-repair-bak-* "${__FILEDIR__}\dist\win-unpacked\*" ; DH1914D16-ZHH03 маркеры установки в portable-распаковку не едут
  Delete "$INSTDIR\.blitz-stats-install" ; DH1914D16-ZHH03 временная папка не считается установленной копией
  Delete "$INSTDIR\.blitz-stats-staging" ; DH1914D16-ZHH03
  Delete "$INSTDIR\.blitz-stats-backup" ; DH1914D16-ZHH03
  ; QC 12:14 CET: вторая линия в собственной свежей распаковке —
  ; остаток ремонта из dist не запускается и не остаётся; вся
  ; папка распаковки после выхода убирается RMDir /r ниже.
  Delete "$INSTDIR\*.blitz-repair-tmp"
  Delete "$INSTDIR\*.blitz-repair-tmp-*"
  Delete "$INSTDIR\*.blitz-repair-bak"
  Delete "$INSTDIR\*.blitz-repair-bak-*"
  ; П28KA28-KL01: extra-файлы подписанного манифеста целостности
  ; (icon.ico, refresh-taskbar-icon.ps1) кладутся рядом с exe, как в
  ; установщике, иначе проверка целостности portable всегда красная
  ; на исправной распаковке.
  File "${__FILEDIR__}\src-build\assets\icon.ico"
  File "${__FILEDIR__}\src-build\tools\refresh-taskbar-icon.ps1"
  IfErrors extract_failed
  IfFileExists "$INSTDIR\Blitz Stats.exe" 0 extract_failed
  ${GetFileVersion} "$INSTDIR\Blitz Stats.exe" $0
  ${If} "${VERSION}" != "0.0.0-dev"
    ; Ф56P: electron-builder 26 (resedit) пишет FileVersion строкой
    ; ровно VERSION (2.3.0, для beta — полная), rcedit писал
    ; VERSION_NUMERIC.0; обе формы — та же версия, чужая (.1 и т.п.)
    ; по-прежнему отказ.
    ${If} $0 != "${VERSION}"
    ${AndIf} $0 != "${VERSION_NUMERIC}.0"
      Goto extract_failed
    ${EndIf}
  ${EndIf}
  Goto extract_ok
  extract_failed:
    MessageBox MB_OK|MB_ICONSTOP "$(MsgPortableExtract)"
    SetOutPath "$TEMP" ; Ф56Z: cwd=INSTDIR, иначе RMDir оставит пустую папку
    RMDir /r "$INSTDIR"
    Abort
  extract_ok:
  System::Call 'kernel32::CloseHandle(p $ExtractMutexZHH)' ; DH1914D16-ZHH05 распаковка завершена, mutex отпущен до запуска приложения
  ; ПBI2-230: ExecWait + уборка распаковки после выхода приложения —
  ; раньше каждый запуск оставлял полную копию в %TEMP%. Параметры
  ; пробрасываются как получены (кавычки вызывающего сохраняются).
  ExecWait '"$INSTDIR\Blitz Stats.exe" --portable-exe="$EXEPATH" $CmdParams --portable-launcher=1' $0
  ; П29PT29-PT08: ошибка запуска — сообщение пользователю, не молчание.
  ${If} $0 == "error"
    MessageBox MB_OK|MB_ICONSTOP "$(MsgPortableLaunch)"
  ${EndIf}
  ; П25DF-RL02: relaunch (GPU safe mode, зависшее окно, перезапуск из UI)
  ; стартует второй экземпляр из той же TEMP-распаковки после выхода
  ; первого. Уборка под ним удаляла незалоченные файлы посреди старта,
  ; поэтому лаунчер ждёт процесс именно из своей распаковки (путь через
  ; env, как HY09; чужой/установленный экземпляр не ждём) и только потом
  ; чистит. Кап ожидания — сутки поллинга по 2 с; по истечении распаковка
  ; НЕ удаляется под живым процессом, а остаётся (честнее краша).
  System::Call 'kernel32::SetEnvironmentVariableW(w "BLITZ_EXTRACT_EXE", w "$INSTDIR\Blitz Stats.exe")'
  StrCpy $RelaunchWaitTry 0
  relaunch_wait:
  ; П28JM-ZW01: проверка relaunch ограничена job 10 с, как .onInit;
  ; таймаут = exit 20, распаковка сохраняется (П26DU-TD01 ниже).
  nsExec::ExecToStack '"$WINDIR\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -Command "$$j=Start-Job -ScriptBlock { $$p=Get-Process -Name $\'Blitz Stats$\' -ErrorAction SilentlyContinue | Where-Object { $$_.Id -ne [int]$$env:BLITZ_LAUNCHER_PID -and $$_.Path -eq $$env:BLITZ_EXTRACT_EXE }; if ($$p) { return 10 } else { return 0 } }; if (Wait-Job $$j -Timeout 10) { $$a=Receive-Job $$j; if ($$null -eq $$a) {exit 20}; exit $$a } else { Stop-Job $$j -Force; exit 20 }"'
  Pop $1
  Pop $2
  ${If} $1 == 10
    IntOp $RelaunchWaitTry $RelaunchWaitTry + 1
    ${If} $RelaunchWaitTry > 43200
      Goto cleanup_done
    ${EndIf}
    Sleep 2000
    Goto relaunch_wait
  ${Else}
    ${If} $1 != 0
      ; П26DU-TD01: ошибка проверки (PowerShell недоступен, сбой
      ; Get-Process, любой код кроме доказанных 10/0) — НЕ «процесса
      ; нет»: распаковка сохраняется, уборка под возможным живым
      ; relaunch-экземпляром не делается.
      !insertmacro InstallerLogLine fv_portable_relaunch_error "Portable: проверка relaunch-экземпляра код $1, распаковка $INSTDIR сохранена без уборки"
      Goto cleanup_done
    ${EndIf}
  ${EndIf}
  StrCpy $ExtractTry 0
  ; Ф56Z: cwd=INSTDIR распаковки (SetOutPath перед File /r) —
  ; RMDir /r сносил содержимое, но не саму папку. Выходим в TEMP,
  ; родителя распаковки, до цикла уборки.
  SetOutPath "$TEMP"
  cleanup_retry:
  ; Cleanup только своей папки распаковки в TEMP (VERSION валидирована
  ; без символов пути, имя задано в .onInit).
  StrLen $1 $TEMP
  IntOp $1 $1 + 12
  StrCpy $2 $INSTDIR $1
  ${If} $2 != "$TEMP\BlitzStats-"
    Goto cleanup_done
  ${EndIf}
  RMDir /r "$INSTDIR"
  IfFileExists "$INSTDIR\*.*" 0 cleanup_done
  IntOp $ExtractTry $ExtractTry + 1
  ${If} $ExtractTry < 5
    Sleep 500
    Goto cleanup_retry
  ${EndIf}
  cleanup_done:
  ; ПDT5-230: код выхода приложения пробрасывается лаунчером: краш
  ; приложения не выглядит успехом для ярлыков/скриптов/OTA-check.
  ${If} $0 == "error"
    SetErrorLevel 1
  ${ElseIf} $0 != 0
    SetErrorLevel $0
  ${EndIf}
SectionEnd
