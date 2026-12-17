// Слепая зона самодиагностики preload (useful №1272, фаза 24 фронт I).
// Electron webContents шлёт 'preload-error' (event, preloadPath, error),
// когда preload-скрипт бросает исключение. Без слушателя мост
// contextBridge молча не появляется, renderer теряет IPC, а журнал
// видит в лучшем случае did-fail-load без причины — класс «мёртвый
// интерфейс без следа». Обработчик ставится классом в
// hardenWebContents (main.js) на каждое окно: событие приходит только
// у окон с preload (главное, виджет, настройки виджета, тост), у окон
// без preload (WG-вход, скрытые) оно не наступает и вреда не даёт.
// Чистый модуль без require('electron'): webContents и зависимости
// передаются снаружи, тестируется в Node на фейках.
//
// Честно: событие не чинит preload, только называет причину в журнале
// (error.log) и в отчёте самодиагностики. Текст ошибки и путь перед
// записью чистятся переданным scrub (redactSecrets в main: живые
// ключи, имя пользователя в путях, форматы секретов) и ужимаются в
// одну строку с капом длины — журнал не раздувается стеком.

const MAX_LINE_CHARS = 600;

// Одна строка журнала: окно, путь preload и причина. Пустые/битые
// входы не роняют форматирование: отсутствующий путь/причина честно
// называются, а не печатаются как undefined.
function formatPreloadError(kind, preloadPath, error, scrub) {
  // П28OL28-OL01: scrub fail-closed — отсутствующий или бросающий
  // scrub никогда не пропускает сырой текст (секрет/имя пользователя)
  // в журнал и отчёт; вместо него честное «[скрыто]», как allowlist.
  const clean = typeof scrub === 'function' ? scrub : () => '[скрыто]';
  const oneLine = (v) => {
    let s = '';
    try {
      s = String(clean(String(v == null ? '' : v)));
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      s = '[скрыто]';
    }
    // ZDP04: одна строка журнала без ESC/bidi/control, не только CR/LF.
    return s
      .replace(
        // biome-ignore lint/suspicious/noControlCharactersInRegex: управляющие символы запрещены намеренно
        /[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]+/g,
        ' ',
      )
      .replace(/\s+/g, ' ')
      .trim();
  };
  const win = oneLine(kind) || 'окно без подписи';
  const where = oneLine(preloadPath) || 'путь preload не сообщён';
  // ZDP03: stack/message бросающего геттера — фолбэк, не throw наружу.
  let raw = error;
  if (error && typeof error === 'object') {
    raw = null;
    for (const field of ['stack', 'message']) {
      try {
        raw = error[field];
      } catch (_e) {
        raw = null;
      }
      if (raw) break;
    }
    if (!raw) {
      try {
        raw = String(error);
      } catch (_e) {
        raw = null;
      }
    }
  }
  const why = oneLine(raw) || 'причина не сообщена';
  const line = 'preload-error (' + win + '): ' + where + ' — ' + why;
  // ZDP04: кап включает многоточие — строка не длиннее MAX_LINE_CHARS.
  return line.length > MAX_LINE_CHARS ? line.slice(0, MAX_LINE_CHARS - 1) + '…' : line;
}

// Один обработчик на webContents: повторный harden того же окна дубль
// записи не плодит (WeakSet, окно умерло — запись ушла с ним).
const attached = new WeakSet();

function attachPreloadErrorHandler(wc, kind, deps) {
  let onFn;
  try {
    onFn = wc && wc.on;
  } catch {
    return false;
  } /* DH1814D16-ZGI12 */
  if (!wc || typeof onFn !== 'function') return false;
  try {
    if (attached.has(wc)) return false;
  } catch {
    return false;
  }
  const d = deps || {};
  let noteRaw;
  try {
    noteRaw = d.note;
  } catch {
    return false;
  } /* DH1814D16-ZGI12 */
  const note = typeof noteRaw === 'function' ? noteRaw : () => {};
  try {
    wc.on('preload-error', (_event, preloadPath, error) => {
      // Обработчик самодиагностики не должен ронять приложение и не
      // должен молчать о собственном сбое: сбой уходит в note.
      try {
        const line = formatPreloadError(kind, preloadPath, error, d.scrub);
        if (typeof d.log === 'function') d.log('ERROR', line);
        if (typeof d.report === 'function') {
          const r = d.report(new Error(line));
          if (r && typeof r.catch === 'function') {
            r.catch((e) => note(e));
          }
        }
      } catch (e) {
        note(e);
      }
    });
  } catch (e) {
    note(e);
    return false;
  }
  attached.add(wc);
  return true;
}

module.exports = { formatPreloadError, attachPreloadErrorHandler, MAX_LINE_CHARS };
