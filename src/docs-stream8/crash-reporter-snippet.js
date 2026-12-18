// crash-reporter-snippet.js — готовый код для main.js (п.88). Вставлять по CRASH-REPORT.md.
// Требует: const { crashReporter } = require('electron');
function initCrashReporter(app) {
  const { crashReporter } = require('electron');
  crashReporter.start({
    productName: 'Blitz Stats',
    companyName: 'Atomscar',
    submitURL: '', // пусто: ничего не уходит само
    uploadToServer: false, // отчёт — только по кнопке пользователя
    compress: true,
    extra: { version: app.getVersion() },
  });
  // Нативный краш renderer-процесса — тоже в лог, а не молча.
  app.on('render-process-gone', (_e, _webContents, details) => {
    try {
      console.error('[crash] render-process-gone:', details.reason, 'exitCode:', details.exitCode);
    } catch (_) {
      // Лог краша best-effort: сам обработчик падать не должен.
      void _;
    }
  });
}
module.exports = { initCrashReporter };
