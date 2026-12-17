// Blitz Stats — раздел А4, ядро 4 (распил порция 3): п.67 OCR,
// п.72 бенчмарк, п.73/74 обратная связь, п.75 справка, п.82
// i18n-линт дословно из section-a4.js; п.80 deep-link и п.81
// сезон вынесены дословно в section-a4-core6.js (≤540, тест
// ≤540), реэкспорт ниже — API прежний (===).
// Хаос/IPC-реестр (subject-first) и остальной А4 — в section-a4.js.
const { isObj } = require('./section-a4-core2.js'); // распил порция 1: общие хелперы
const {
  DEEP_LINK_TABS,
  parseDeepLink,
  deepLinkFromArgv,
  deepLinksFromArgv,
  cleanPendingDeepLink,
  argvFlagBeforeDashDash,
  replayPathsFromArgv,
  licensePathsFromArgv,
  seasonOf,
  seasonalQuests,
} = require('./section-a4-core6.js');

// ---------- п.67: OCR в utilityProcess (клиент с фолбэком) ----------
// fork(scriptPath) инжектится из main (electron.utilityProcess.fork).
// Падение/таймаут воркера не роняет main: запрос реджектится, следующий
// OCR стартует новый воркер; при недоступности utilityProcess — fallback.
function createOcrClient(opts) {
  const o = opts || {};
  // Мусорный timeoutMs (-5/NaN/строка) — не мгновенный таймаут с kill,
  // а дефолт; разумный диапазон клампится.
  const rawTimeout = Number(o.timeoutMs);
  const timeoutMs =
    Number.isFinite(rawTimeout) && rawTimeout >= 1000 ? Math.min(rawTimeout, 600000) : 120000;
  const MAX_PENDING = 4; // очередь OCR ограничена: шторм не копит работу в воркере
  let child = null;
  let stopped = false; // ПCY42-230: stop() терминальный
  let seq = 0;
  const pending = new Map();
  function log(msg) {
    try {
      if (typeof o.log === 'function') o.log(msg);
    } catch (_e) {
      /* лог не роняет OCR */ if (globalThis.__blitzNoteSwallowed)
        globalThis.__blitzNoteSwallowed(_e);
    }
  }
  // kill() возвращает boolean: false = процесс НЕ убит (зомби), честно
  // логируем, а не заявляем «остановлен».
  function killChild(c) {
    if (!c || typeof c.kill !== 'function') return false;
    try {
      const killed = c.kill();
      if (killed === false) log('[ocr] kill() вернул false — воркер мог остаться жив');
      return killed !== false;
    } catch (e) {
      // biome-ignore lint/complexity/useOptionalChain: брошенный falsy e печатается как есть, не undefined
      log('[ocr] kill() бросил: ' + (e && e.message));
      return false;
    }
  }
  // ПОКР-КЛИЕНТ230: падение/таймаут воркера реджектит только ЕГО запросы;
  // exit старого воркера после таймаута не убивает pending нового.
  function failAll(err, owner) {
    for (const [id, p] of [...pending.entries()]) {
      if (owner && p.owner !== owner) continue;
      pending.delete(id);
      clearTimeout(p.timer);
      p.reject(err);
    }
    if (!owner || child === owner) child = null;
  }
  function validResult(type, result) {
    if (!result || typeof result !== 'object' || Array.isArray(result)) return null;
    if (type === 'warmup')
      return result.warmed === true ? { warmed: true, paramsOk: result.paramsOk !== false } : null;
    const hasNames = result.names !== undefined;
    const hasText = result.text !== undefined;
    if (!hasNames && !hasText) return null;
    if (hasNames && !Array.isArray(result.names)) return null;
    if (hasText && typeof result.text !== 'string') return null;
    if (type === 'recognize' && !hasNames) return null;
    if (type === 'recognize-text' && !hasText) return null;
    const out = {};
    if (hasNames) {
      out.names = result.names
        .slice(0, 14)
        .map((n) => (typeof n === 'string' ? n.slice(0, 64) : '')); // KF13
    }
    if (hasText) {
      out.text = result.text.slice(0, 20000);
      out.truncated = result.truncated === true;
    }
    // SPEED230: confidence/paramsOk обязаны доходить до гейта записи
    // в a13 (раньше срезались здесь — low-confidence становился
    // записью на utility-пути). Значения капим, мусор не пропускаем.
    if (Number.isFinite(result.confidence))
      out.confidence = Math.min(100, Math.max(0, result.confidence));
    if (result.paramsOk === false) out.paramsOk = false;
    // П29PV29-PV08: words[] доходит до гейта слов-цифр (VK04), а не
    // срезается клиентом: снимок text/confidence с капом, мусор цел.
    if (Array.isArray(result.words)) {
      out.words = [];
      for (let wi = 0; wi < Math.min(result.words.length, 5000); wi++) {
        try {
          const w = result.words[wi];
          if (!w || typeof w !== 'object') continue;
          const wt = typeof w.text === 'string' ? w.text.slice(0, 64) : '';
          const wc = Number.isFinite(w.confidence) ? w.confidence : null;
          if (wt) out.words.push({ text: wt, confidence: wc });
        } catch (_e) {
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
          /* битое слово пропущено */
        }
      }
    }
    if (typeof result.warning === 'string') out.warning = result.warning.slice(0, 64);
    return out;
  }
  function ensureChild() {
    if (child) return child;
    if (typeof o.fork !== 'function') throw new Error('utilityProcess недоступен');
    let c = null;
    try {
      c = o.fork(o.scriptPath);
      if (!c || typeof c.on !== 'function' || typeof c.postMessage !== 'function') {
        throw new Error('utilityProcess fork вернул не процесс');
      }
      c.on('message', (msg) => {
        // ПLN13-230: бросающий getter msg.* не вылетает из handler'а и
        // не вешает запрос: снимок полей в try, при ошибке pending
        // этого воркера честно реджектится, воркер убивается.
        let p = null;
        let msgId;
        try {
          if (!msg) return;
          msgId = msg.id;
          if (!pending.has(msgId)) return;
          p = pending.get(msgId);
          if (p.owner !== c) return; // ответ старого воркера чужому запросу
          const okFlag = msg.ok;
          const errText = okFlag ? null : msg.error;
          const rawResult = okFlag ? msg.result : null;
          pending.delete(msgId);
          clearTimeout(p.timer);
          if (!okFlag) {
            p.reject(new Error(errText || 'OCR worker error'));
            return;
          }
          const result = validResult(p.type, rawResult);
          if (result) p.resolve(result);
          else p.reject(new Error('OCR worker вернул битый результат'));
        } catch (e) {
          if (p) {
            pending.delete(msgId);
            clearTimeout(p.timer);
            p.reject(e instanceof Error ? e : new Error('OCR worker message error'));
          }
          failAll(e instanceof Error ? e : new Error('OCR worker message error'), c);
          killChild(c);
        }
      });
      c.on('exit', (code) => failAll(new Error('OCR worker exited: ' + code), c));
      // UtilityProcess шлёт 'error' (FatalError): без слушателя
      // EventEmitter бросает его в main.
      c.on('error', (err) => {
        log('[ocr] worker error: ' + (err?.message || err));
        failAll(new Error('OCR worker error: ' + (err?.message || err)), c);
        killChild(c); // KF12: fatal error — воркер не остаётся зомби
      });
    } catch (e) {
      // Сбой fork/подписки не отравляет клиента навсегда: child не
      // запоминается, следующий запрос форкнет заново.
      child = null;
      if (c) killChild(c);
      throw e;
    }
    child = c;
    return child;
  }
  async function recognize(imagePath, geometry) {
    return recognizeTyped('recognize', imagePath, geometry);
  }
  // п.152: полный текст экрана результатов через тот же utilityProcess.
  async function recognizeText(imagePath) {
    return recognizeTyped('recognize-text', imagePath, null);
  }
  // SPEED230: прогрев воркера заранее (холодный старт — секунды).
  async function warmup() {
    return recognizeTyped('warmup', null, null);
  }
  let activeOps = 0; // KW06-230: fallback тоже в семафоре MAX_PENDING
  async function recognizeTyped(type, imagePath, geometry) {
    if (stopped) throw new Error('OCR client stopped');
    if (activeOps >= MAX_PENDING) {
      const full = new Error('OCR очередь переполнена');
      full.code = 'ocr-queue-full';
      throw full;
    }
    activeOps++;
    try {
      return await recognizeInner(type, imagePath, geometry);
    } finally {
      activeOps--;
    }
  }
  async function recognizeInner(type, imagePath, geometry) {
    const deadlineAt = Date.now() + timeoutMs; /* П26EF-UK02 единый дедлайн utility+fallback */
    const withDeadline = (promise) =>
      Promise.race([
        Promise.resolve(promise),
        new Promise((_resolve, reject) => {
          const left = deadlineAt - Date.now();
          if (left <= 0) {
            reject(new Error('OCR timeout'));
            return;
          }
          const t = setTimeout(() => reject(new Error('OCR timeout')), left);
          if (t.unref) t.unref();
        }),
      ]);
    if (stopped) throw new Error('OCR client stopped');
    // ПLN15-230: не-строка imagePath (Symbol/число/объект) отвергается
    // до воркера и до fallback'а: в utilityProcess это DataCloneError
    // с убийством воркера, в fallback — мусорный тип.
    if (type !== 'warmup' && typeof imagePath !== 'string')
      throw new Error('OCR imagePath должен быть строкой');
    // KW07-230: imagePath капится до воркера/fallback.
    imagePath =
      type === 'warmup'
        ? null
        : typeof imagePath === 'string' && imagePath.length <= 4096
          ? imagePath
          : '';
    let cappedGeometry = null;
    try {
      if (pending.size >= MAX_PENDING) {
        const full = new Error('OCR очередь переполнена');
        full.code = 'ocr-queue-full';
        throw full;
      }
      // Геометрия капится ДО IPC в глубину (7 строк, в строке только
      // left/right ячейки x/y/w/h или не больше 7 элементов), а не
      // после пересылки мегабайтов в воркер (AT14).
      const capCell = (cell) => {
        if (!cell || typeof cell !== 'object' || Array.isArray(cell)) return null;
        const out = {};
        for (const f of ['x', 'y', 'w', 'h']) {
          let v;
          try {
            v = cell[f];
          } catch (_e) {
            continue; // KF14: бросающий getter ячейки не роняет геометрию
          }
          // KF11: размер не отрицательный и не астрономический.
          if (Number.isFinite(v))
            out[f] = Math.min(100000, Math.max(f === 'w' || f === 'h' ? 0 : -100000, v));
        }
        return out;
      };
      const capSide = (row, f) => {
        try {
          return capCell(row[f]);
        } catch (_e) {
          return null; // KF14: getter стороны строки — null, не падение
        }
      };
      cappedGeometry =
        type === 'recognize'
          ? (Array.isArray(geometry) ? geometry.slice(0, 7) : []).map((row) =>
              Array.isArray(row)
                ? row.slice(0, 7).map(capCell)
                : row && typeof row === 'object'
                  ? { left: capSide(row, 'left'), right: capSide(row, 'right') }
                  : null,
            )
          : null;
      const c = ensureChild();
      // ПLN14-230: stop() мог сработать внутри fork() (reentrancy):
      // свежего воркера убиваем, postMessage не делаем, честный отказ.
      if (stopped) {
        if (child === c) child = null;
        killChild(c);
        throw new Error('OCR client stopped');
      }
      const id = ++seq;
      return await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id);
          killChild(c);
          // Воркер убит: остальные его запросы тоже честно падают сейчас,
          // а не висят до своих таймаутов; запросы нового воркера не трогаем.
          failAll(new Error('OCR timeout'), c);
          reject(new Error('OCR timeout'));
        }, timeoutMs);
        if (timer.unref) timer.unref();
        pending.set(id, { resolve: resolve, reject: reject, timer: timer, owner: c, type: type });
        try {
          c.postMessage({
            id: id,
            type: type,
            imagePath: imagePath,
            geometry: cappedGeometry,
            langPath: o.langPath || '',
          });
        } catch (e) {
          // Канал закрыт: воркер мёртв — сбрасываем его целиком, иначе
          // каждый следующий запрос падал бы на том же трупе.
          pending.delete(id);
          clearTimeout(timer);
          failAll(e, c);
          killChild(c);
          reject(e);
        }
      });
    } catch (e) {
      // Переполнение очереди фолбэком в main не лечится (тот же шторм,
      // только в главном процессе) — честный отказ.
      if (e && e.code === 'ocr-queue-full') throw e;
      // KW18-230: после stop() fallback в main не запускается вовсе.
      if (stopped) throw new Error('OCR client stopped');
      // Фолбэк — и для полного текста, не только для имён (AT14):
      // fallbackText точнее, общий fallback получает тип третьим аргументом.
      // ПCY41-230: результат фолбэка валидируется как результат воркера.
      if (type === 'warmup') {
        // Прогрев не лечится recognize-фолбэком: только явный warmupFallback.
        if (typeof o.warmupFallback === 'function') {
          const fb = validResult(type, await withDeadline(o.warmupFallback())); /* П26EF-UK02 */
          if (stopped) throw new Error('OCR client stopped');
          return fb || { warmed: false };
        }
        throw e;
      }
      if (type === 'recognize-text' && typeof o.fallbackText === 'function') {
        const fb = validResult(
          type,
          await withDeadline(o.fallbackText(imagePath)),
        ); /* П26EF-UK02 */
        if (stopped) throw new Error('OCR client stopped'); // HB15-230
        return fb || { text: '', truncated: false };
      }
      if (typeof o.fallback === 'function') {
        const fb = validResult(
          type,
          await withDeadline(
            o.fallback(imagePath, type === 'recognize' ? cappedGeometry : geometry, type),
          ) /* П26EF-UK02 */,
        );
        // HB15-230: stop() во время fallback — результат после стопа не отдаём.
        if (stopped) throw new Error('OCR client stopped');
        return fb || (type === 'recognize' ? { names: [] } : { text: '', truncated: false });
      }
      throw e;
    }
  }
  return {
    recognize: recognize,
    recognizeText: recognizeText,
    warmup: warmup,
    stop: function stop() {
      stopped = true;
      const c = child;
      failAll(new Error('OCR client stopped'));
      if (c) killChild(c);
    },
    running: function running() {
      return !!child;
    },
  };
}

// ---------- п.72: бенчмарк запуска ----------
function median(values) {
  // HB05-230: не-массив — null, не TypeError и не медиана символов строки.
  if (!Array.isArray(values)) return null;
  const a = values
    .filter((v) => Number.isFinite(v))
    .slice()
    .sort((x, y) => x - y);
  if (!a.length) return null;
  const m = Math.floor(a.length / 2);
  // ПLN2-230: a/2+b/2 не переполняется в Infinity на 1e308+1e308.
  return a.length % 2 ? a[m] : a[m - 1] / 2 + a[m] / 2;
}
function benchVerdict(samplesMs, budgetMs) {
  // Отрицательные/битые замеры — не «быстрый старт»: отбрасываются, без
  // валидных проб ok честно null, а не true (AT13).
  const valid = (Array.isArray(samplesMs) ? samplesMs : []).filter(
    (v) => Number.isFinite(v) && v >= 0,
  );
  const med = median(valid);
  const budget = Number.isFinite(budgetMs) && budgetMs >= 0 ? budgetMs : null;
  return {
    runs: valid.length,
    medianMs: med,
    budgetMs: budget,
    ok: med != null && budget != null ? med <= budget : null,
  };
}

// ---------- п.73/74: обратная связь + голосование ----------
const FEEDBACK_KINDS = ['bug', 'idea', 'vote', 'other'];
const VOTE_OPTIONS = ['widget', 'stats', 'quests', 'ai', 'site'];
function validateFeedback(input) {
  const i = input || {};
  const kind = FEEDBACK_KINDS.includes(i.kind) ? i.kind : null;
  if (!kind) return { ok: false, message: 'Выберите тип сообщения.' };
  // HB27-230: кап не режет суррогатную пару пополам.
  const text =
    typeof i.text === 'string'
      ? i.text
          .trim()
          .slice(0, 2000)
          .replace(/[\uD800-\uDBFF]$/, '')
      : '';
  const badChars = // KF18+KW09-230: управляющие/C1/bidi — битый ввод
    // biome-ignore lint/suspicious/noControlCharactersInRegex: запрещены намеренно
    /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u200B\u200C\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/;
  // ПLN3-230: одинокий суррогат — битый UTF-16 (JSON/UTF-8 потом
  // заменит его U+FFFD или отвергнет отчёт).
  const loneSurrogate =
    typeof text.isWellFormed === 'function'
      ? !text.isWellFormed()
      : /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|[\uDC00-\uDFFF]/.test(
          text.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, ''),
        );
  if (badChars.test(text) || loneSurrogate)
    return { ok: false, message: 'Текст содержит недопустимые символы.' };
  if (kind === 'vote') {
    if (!VOTE_OPTIONS.includes(i.vote))
      return { ok: false, message: 'Выберите вариант голосования.' };
    return { ok: true, feedback: { kind: kind, vote: i.vote, text: text } };
  }
  if (text.length < 3) return { ok: false, message: 'Напишите хотя бы пару слов.' };
  return { ok: true, feedback: { kind: kind, text: text } };
}

// ---------- п.75: справка в приложении (коротко, без внешних ссылок) ----------
const HELP_ARTICLES = [
  [
    'key',
    'Ключ и вход',
    'Ключ нужен для живых данных. Введите его один раз в настройках — он хранится только на этом ПК.',
  ],
  [
    'widget',
    'Виджет',
    'Плашка поверх игры: включение и горячая клавиша — в настройках виджета. Двойной клик возвращает полное окно.',
  ],
  [
    'session',
    'Сессия',
    'Сессия считается с запуска отслеживания. Сброс — кнопкой в виджете или на вкладке «Сессия».',
  ],
  [
    'update',
    'Обновления',
    'Проверка обновлений — в настройках. Бета-канал там же: ранние версии, стабильный канал не трогается.',
  ],
  [
    'backup',
    'Настройки: экспорт и импорт',
    'Файл настроек не содержит ключей и лицензии. Импорт битого файла ничего не ломает.',
  ],
  [
    'card',
    'Карточка PNG',
    'Карточка аккаунта и сессии копируется в буфер или сохраняется файлом. Только ваши цифры.',
  ],
  [
    'link',
    'Ссылки blitz-stats://',
    'Ссылка вида blitz-stats://tab/session открывает нужную вкладку, blitz-stats://tank/123 — танк.',
  ],
  [
    'diag',
    'Диагностика',
    'Вкладка «Диагностика» показывает здоровье приложения и форму сообщения о проблеме.',
  ],
].map(([id, title, text]) => ({ id, title, text }));
function searchHelp(query) {
  const q = (typeof query === 'string' ? query : '').trim().toLowerCase();
  // ПDJ4-230: копии статей — мутация результата не отравляет справку.
  const copy = (a) => Object.assign({}, a);
  if (!q) return HELP_ARTICLES.map(copy);
  // ПLN12-230: id статьи тоже ищется ('key'/'widget' — английские id).
  return HELP_ARTICLES.filter((a) =>
    (a.id + ' ' + a.title + ' ' + a.text).toLowerCase().includes(q),
  ).map(copy);
}

// ---------- п.82: i18n-линт + псевдо-локализация ----------
function i18nLint(dicts, baseLang) {
  const baseName = baseLang || 'ru';
  const problems = [];
  let suppressedProblems = 0; // KW11-230: кап problems 1000
  const pushProblem = (m) => (problems.length < 999 ? problems.push(m) : suppressedProblems++);
  if (!isObj(dicts) || !isObj(dicts[baseName])) {
    return { ok: false, problems: ['нет базового словаря ' + baseName] };
  }
  const base = dicts[baseName];
  if (Object.keys(base).length === 0) pushProblem(baseName + ': пустой базовый словарь'); // KF17
  // HB26-230: {name} != {{name}} и %%s (экранированный %) != %s —
  // плейсхолдер сравнивается целиком, как его увидит форматтер.
  // KF16: именованные {name} можно переставлять, позиционные %s/%d — нет:
  // порядок printf-плейсхолдеров сравнивается как есть.
  const placeholders = (v) => {
    if (typeof v !== 'string') return '';
    // ПLN4-230: {user-name} с дефисом — тоже плейсхолдер.
    const named = [...v.matchAll(/\{\{[a-zA-Z0-9_-]+\}\}|\{[a-zA-Z0-9_-]+\}/g)]
      .map((m) => m[0])
      .sort();
    // KW10-230: позиционные %1$s/%2$d видны, порядок переставлять можно.
    // ПLN4-230: %.2f/%f/%i и позиционные с точностью видны целиком.
    const positional = [...v.matchAll(/%\d+\$(?:\.\d+)?[sdfi]/g)].map((m) => m[0]).sort();
    const printf = [
      ...v.replace(/%\d+\$(?:\.\d+)?[sdfi]/g, '').matchAll(/%%|%(?:\.\d+)?[sdfi]/g),
    ].map((m) => m[0]);
    return named.join(',') + '|' + printf.join(',') + '|' + positional.join(',');
  };
  for (const k of Object.keys(base))
    if (typeof base[k] !== 'string' || !base[k].trim())
      pushProblem(baseName + ': пустой ключ ' + k);
  for (const lang of Object.keys(dicts)) {
    if (lang === baseName) continue;
    if (!isObj(dicts[lang])) {
      pushProblem(lang + ': словарь не объект');
      continue;
    }
    for (const k of Object.keys(base)) {
      if (!Object.hasOwn(dicts[lang], k) || !dicts[lang][k]) {
        pushProblem(lang + ': нет ключа ' + k); // KF17: наследованный ключ — не перевод
      } else if (typeof dicts[lang][k] !== 'string' || !dicts[lang][k].trim()) {
        pushProblem(lang + ': пустой ключ ' + k);
      } else if (placeholders(base[k]) !== placeholders(dicts[lang][k])) {
        pushProblem(lang + ': плейсхолдеры ключа ' + k + ' не совпадают с базовыми');
      }
    }
    for (const k of Object.keys(dicts[lang])) {
      // hasOwn, не in: 'constructor' в переводе — лишний ключ, не базовый.
      if (!Object.hasOwn(base, k)) pushProblem(lang + ': лишний ключ ' + k);
    }
  }
  if (suppressedProblems > 0) {
    const aZU = suppressedProblems % 100,
      bZU = aZU % 10;
    const wordZU =
      aZU > 10 && aZU < 20
        ? 'проблем'
        : bZU === 1
          ? 'проблема'
          : bZU > 1 && bZU < 5
            ? 'проблемы'
            : 'проблем';
    problems.push('и ещё ' + suppressedProblems.toLocaleString('ru-RU') + ' ' + wordZU);
  } /* DH0906D16-ZU06 склонение и группировка остатка */
  return { ok: problems.length === 0, problems: problems };
}

module.exports = {
  createOcrClient,
  median,
  benchVerdict,
  FEEDBACK_KINDS,
  VOTE_OPTIONS,
  validateFeedback,
  HELP_ARTICLES,
  searchHelp,
  DEEP_LINK_TABS,
  parseDeepLink,
  deepLinkFromArgv,
  deepLinksFromArgv,
  cleanPendingDeepLink,
  argvFlagBeforeDashDash,
  replayPathsFromArgv,
  licensePathsFromArgv,
  seasonOf,
  seasonalQuests,
  i18nLint,
};
