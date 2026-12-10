# Сбор крашей Electron (п.88)

Статус: **патч подготовлен, в main.js НЕ внедрён** (внедрение — у потока .exe,
т.к. main.js — живой код; этот файл — точная инструкция + готовый код).

## Что уже есть в main.js (не дублировать)
- `process.on('uncaughtException')` — пишет в лог и завершает процесс (строки ~68–70).
- `process.on('unhandledRejection')` — пишет в лог (строки ~80–83).
- Чего нет: `crashReporter` (нативные краши/минидампы) и кнопки «отправить отчёт».

## Патч: crashReporter (файл crash-reporter-snippet.js рядом)
1. В начало main.js, рядом с другими require: `const { crashReporter } = require('electron');`
2. До `app.whenReady()`: `crashReporter.start({ productName: 'Blitz Stats', companyName: 'Atomscar', submitURL: '', uploadToServer: false, compress: true, extra: { version: app.getVersion() } });`
   - `uploadToServer: false` — минидампы НЕ уходят никуда сами: краш-репорт отправляется только по кнопке пользователя (п.88, GDPR-минимум п.109).
3. Кнопка «Отправить отчёт о сбое» в настройках .exe (renderer): собирает `error.log` (последние 200 строк, ключ WG вычищен скраббером) + версию + ОС → открывает GitHub Issue с предзаполненным текстом (URL `.../issues/new?template=bug_report.yml&...`) или сохраняет файл `blitz-stats-crash-report.txt` рядом с логом.
4. Никогда не включать в отчёт: значение ключа WG, сырые серийники/HWID.

## Проверка (3×, на реальном Windows)
1. Вызвать тестовый краш в dev-сборке → минидамп появляется в `%APPDATA%/Blitz Stats/Crashpad/`.
2. Кнопка открывает Issue с версией/ОС без ключа в тексте.
3. После отправки — лог не содержит ключа (grep по error.log).

## Кнопка «Сообщить о проблеме» (п.177, сторона .exe)
Та же кнопка в настройках .exe открывает GitHub Issue с предзаполненными
версией .exe, версией Electron и ОС (шаблон `bug_report.yml` в публичном репо).
На сайте кнопка уже есть в футере → `issues/new?template=bug_report.yml`.
