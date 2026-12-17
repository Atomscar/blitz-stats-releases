// main-core4-230.js — распил порция 4 (2.3.0): дословно из
// main-core2-230.js (AI-провайдеры/cleanAiText, allowlist каналов
// IPC, isPlainObj) и main-core3-230.js (формат ключа, отпечаток
// машины) — core2 был 600 строк/47041 байт, core3 40724 байт при
// ratchet ≤550 строк/≤40000 байт. core2/core3 реэкспортируют те же
// имена (===), main.js не тронут. Без Electron/store/окон.
// biome-ignore-all format: дословный вынос (formatter в main выкл).
const os = require('node:os');
const crypto = require('node:crypto');
const KeyLayout = require('./key-layout.js');
const OtaMax230 = require('./ota-max230.js'); // DH2144-S07: allowlist хоста свежей проверки
const noteSwallowedError = (e) => { if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e); }; // ПBF16-230
// ---------- External AI post-battle analysis (2.1.8) ----------
// Free default: Pollinations Classic (text.pollinations.ai) — a public,
// documented, no-key OpenAI-compatible endpoint. Verified live 2026-12-09:
// GET /models answers (model openai-fast / GPT-6 Luna), POST /openai works;
// anonymous limits are 1 request per 45 s and 100 replies/day per IP
// (HTTP 402 FREE_LIMIT when exhausted — the app then says so honestly and
// keeps the local analysis). No key is ever embedded: a shared key would be
// exhausted/abused by all buyers at once.
// Optional own key (Settings): DeepSeek (api.deepseek.com) or OpenRouter
// (openrouter.ai, :free models exist) — the user enters THEIR OWN key, it
// stays on their PC and is sent only to that provider. Where to get one
// for free is explained in the Settings UI.
// Local rules-based analysis ALWAYS works and is always shown; the external
// one is an optional extra, clearly labelled with its source. Prompts carry
// only battle numbers (result, damage, averages, tank if known) — no
// account ids, no keys, no personal data.
const AI_PROVIDERS = {
  pollinations: { label: 'Pollinations (бесплатно, без ключа)', base: 'https://text.pollinations.ai/openai', model: 'openai', needsKey: false },
  deepseek: { label: 'DeepSeek (свой ключ)', base: 'https://api.deepseek.com/v1/chat/completions', model: 'deepseek-chat', needsKey: true },
  openrouter: { label: 'OpenRouter (свой ключ)', base: 'https://openrouter.ai/api/v1/chat/completions', model: 'openai/gpt-oss-20b:free', needsKey: true }
};
// 2.2.3: чистим ответ ИИ от markdown — звёздочек, решёток, лишних
// пробелов. Модель и так проинструктирована отвечать без них, но
// страховка на стороне приложения гарантирует чистый текст в любом
// случае (пользователь: «без звёздочек форматирования»).
function cleanAiText(t) {
  let s = String(t || '').replace(
    /(?<![\p{L}\d_-])(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkeys?|keyboard|keybinds?|monkey|hockey|donkey|turkey)["']?\s*(?:[:=]|\s))((?:ключ(?:\s+(?:активации|лицензии|доступа|wg|wargaming|api|ssh))?|лицензионный\s+ключ|секретный\s+ключ|код(?:\s+активации)?|токен|секрет|пароль|логин|никнейм|ник|[A-Za-z0-9_-]{0,64}(?:api[-_]?key|access[-_]?token|refresh[-_]?token|licen[cs]e(?:[-_]?key)?|activation(?:[-_]?key|[-_]?code)?|private[-_]?key|secret(?:[-_]?key)?|token|password|passwd|passphrase|credential|auth|cookie|session|bearer|jwt|key|code|login|username)[A-Za-z0-9_-]{0,64}))["']?\s*(?:(?:это|is)\s+|[:=]\s*|->\s*|=>\s*|\s+-\s+|\s+)["'(`[]?(?:(?:BS[-_ ])?[A-Za-z0-9]{4}(?:(?:\s+|[-_.]\s*)[A-Za-z0-9]{4}){3,}|(?:[A-Z0-9]{4,8}|(?=[a-z0-9]*\d)[a-z0-9]{4,8})(?:(?:\s+|[-_.]\s*)(?:[A-Z0-9]{4,8}|(?=[a-z0-9]*\d)[a-z0-9]{4,8})){2,})(?![A-Za-z0-9])/giu,
    '$1=[скрыто]',
  ) // DH0814D16-ZD01 групповой ключ после подписи целиком
    .replace(
      /(?<![A-Za-z0-9])(?:BS[-_ ])?[A-Za-z0-9]{4}(?:(?:\s+|[-_.]\s*)[A-Za-z0-9]{4}){3,}(?![A-Za-z0-9])|(?<![A-Za-z0-9])BS[-_][A-Za-z0-9]{4}(?:[-_][A-Za-z0-9]{1,4})+(?![A-Za-z0-9])|(?<![A-Za-z0-9])(?:[0-9a-fA-F]{8}(?:\s+|[-_.]\s*)){3}[0-9a-fA-F]{8}(?![A-Za-z0-9])/g,
      '[скрыто: ключ]',
    ); // DH0814D16-ZD01 голый групповой ключ целиком
  s = s.replace(/\bsk-(?:proj-)?[A-Za-z0-9_-]{8,}|\bsk_live_[A-Za-z0-9]{8,}|\bghp_[A-Za-z0-9]{20,}|\bBS-[A-Za-z0-9-]{8,}\b|\bBearer\s+\S+|(?:пароль|токен|секрет|ключ)\s*[:=]\s*\S+/gi, '[скрыто]'); // П30UW05 секрет не показывается и не кэшируется
  // П29PW07: fullwidth-разметка — та же разметка, что ASCII.
  s = s.replace(/＊/g, '*').replace(/＃/g, '#');
  // П24AT-LI04: спойлер/цитата/таблица/курсив подчёркиванием/ссылочная
  // сноска — та же сырая разметка, что звёздочки (промпт: простой текст).
  s = s.replace(/\|\|([^|]+)\|\|/g, '$1');
  s = s.replace(/!?\[([^\]]*)\]\[[^\]]*\]/g, '$1');
  s = s.replace(/\[\^[^\]]*\]/g, ''); // П29PW07 сноска [^1]
  s = s.replace(/==([^=\n]+)==/g, '$1').replace(/==+/g, ''); // П29PW07 highlight
  s = s
    .split('\n')
    .filter((line) => !/^\s*\|[\s:|-]+\|?\s*$/.test(line))
    .filter((line) => !/^\s*(?:=+|-{3,})\s*$/.test(line)) // П29PW07 setext/разделитель
    .map((line) => line.replace(/^\s*[-*+]\s+\[[ xX]\]\s*/, '• ')) // П29PW07 task-list
    .map((line) =>
      /^\s*\|/.test(line)
        ? line.replace(/\s*\|\s*/g, ' ').trim()
        : line.replace(/^\s*>\s?/, ''),
    )
    .join('\n');
  s = s.replace(/(^|[\s(«"'])_([^_\n]+)_(?=$|[\s).,;:!?%»"'])/g, '$1$2');
  // KP16-230: ссылки/код/зачёркивание/HTML — не чистый текст совета.
  s = s.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1');
  s = s.replace(/https?:\/\/\S+/g, '');
  // DH2114-M10: блок рассуждения Ollama вырезается целиком, не теги.
  s = s.replace(/<think>[\s\S]*?<\/think>/gi, '');
  // П25CR-QD03: незакрытый хвост рассуждения при обрыве — тоже не совет.
  s = s.replace(/<think>[\s\S]*$/gi, '');
  // П25CR-QD02: декоративные звёздочки-символы убираются, как *.
  s = s.replace(/[\u2217\u2042\u204e\u2055\u2605\u2606\u2726-\u273f\u2749-\u274b\u22c6\u2b50-\u2b5f\u066d\uff0a]/g, '') /* DH1806D16-ZGG06 всё семейство звёзд, как guard совета */.replace(/\p{Extended_Pictographic}/gu, '').replace(/www\.\S+/g, '').replace(/_{3,}/g, '').replace(/\p{Cf}/gu, ''); // ZN04 эмодзи/www/___/bidi-ZWSP не хранятся
  // DH2114-M9: HTML — только теги; сравнения «урон < 1500 и > 55%» целы.
  s = s.replace(/<\/?[a-z][^>]*>/gi, '');
  s = s.replace(/`+/g, '').replace(/~~/g, '');
  s = s.replace(/\*\*([^*]+)\*\*/g, '$1');
  // DH2114-M9: __ — markdown только на границах слов, ник с __ цел.
  s = s.replace(/(^|[\s(«"'])__([^_]+)__(?=$|[\s).,;:!?%»"'])/g, '$1$2');
  s = s.replace(/(^|\n)\s*#{1,6}\s*/g, '$1');
  s = s.replace(/(^|\n)\s*\*\s+/g, '$1• ');
  s = s.replace(/(\d)\s*\*\s*(?=\d)/g, '$1×'); // П24BL-NJ11: умножение 2*3 — знак ×, не склеенное 23, как web
  s = s.replace(/\*/g, '');
  s = s.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n');
  return s.trim();
}
// KP03-230 + ПLV1-230: allowlist нельзя расширить снаружи. Сам Set
// с данными не экспортируется: снаружи пустой Set-приманка, а has/
// итерация/size смотрят в приватный снимок замыкания — даже
// Set.prototype.add.call по приманке авторизацию не меняет.
function immutableSet(items) {
  const priv = new Set(items);
  const decoy = new Set();
  decoy.has = (v) => priv.has(v);
  decoy.add = () => decoy;
  decoy.delete = () => false;
  decoy.clear = () => undefined;
  decoy.forEach = (cb, thisArg) => priv.forEach(cb, thisArg);
  decoy.keys = () => priv.keys();
  decoy.values = () => priv.values();
  decoy.entries = () => priv.entries();
  decoy[Symbol.iterator] = () => priv[Symbol.iterator]();
  Object.defineProperty(decoy, 'size', { get: () => priv.size });
  return Object.freeze(decoy);
}
const TOAST_CHANNELS = immutableSet([
  'get-state', 'close-battle-toast', 'battle-toast-hover',
  'open-tank-card', 'open-session-tab', 'log-renderer-error', 'copy-registry',
]);
const WIDGET_CHANNELS = immutableSet([
  'get-state', 'refresh', 'set-mode', 'set-period', 'set-custom-period',
  'set-recent-n', 'get-tank-profile', 'set-widget-view', 'set-muted',
  'set-widget-mode', 'hide-widget', 'reset-widget-position', 'reset-widget-settings',
  'reset-session', 'analytics-event', 'get-tank-directory',
  'discord-status', 'hotkey-status', 'view-hotkey-status',
  'copy-widget-stats', 'copy-registry', 'trial-status', // П24BG-MV06 trial-check не нужен; П28MS28-MS08 widget-layout только панели/главному (профили/импорт), copy — пункт меню плашки
  'save-settings', 'get-session-tanks', 'reload-top-tanks',
  'reload-achievements', 'mark-whats-new-seen', 'dismiss-whats-new',
  'get-vehicles', 'widget-height', 'widget-width', // П28MS28-MS08 start-tracking только главному окну
  'widget-shape', 'widget-drag-start', 'widget-drag-end', 'widget-menu-focus',
  'widget-manual-drag-start', 'widget-manual-drag-move', 'widget-manual-drag-end', // П24X-230
  'move-widget-next-display', 'move-widget-by', 'toggle-widget-dock', // П28LF28-LF01: стрелки ручки, канал разрешён плашке
  'open-widget-settings', 'widget-click-diag', 'close-widget-settings',
  'open-tank-card', 'set-widget-display', 'snap-widget-to-grid',
  'widget-pong', /* DH1026D16-ZAT04 battle-toast-hover только окну тоста, виджету обработчик всегда отвечает false */
  'session-card-png', // П24BG-MV06: только copy (гард в main), battle-card-png виджету не нужен; ПDH0426D16-VB04 open-session-tab только попапу
  'log-renderer-error',
  // FL15-230/AG9 + П26DW-TH04: виджет не зовёт диагностику/поиск/
  // сравнение/турниры/профиль танка/duo/ИИ — этих вызовов в
  // виджетном виде нет, каналы живут только в главном окне.
]);
// AC8: каналы с boolean-ответом получают boolean и при отказе
// валидатора/авторизации, а не truthy {ok:false}.
const BOOLEAN_CHANNELS = immutableSet([
  'set-mode', 'set-period', 'set-widget-view', 'set-muted',
  'set-widget-mode', 'hide-widget', 'toggle-widget-dock', 'widget-drag-start', 'widget-menu-focus',
  'widget-drag-end', 'battle-toast-hover', 'close-battle-toast',
  'widget-manual-drag-start', 'widget-manual-drag-move', 'widget-manual-drag-end', // П24X-230
  'open-session-tab', 'widget-pong', 'set-recent-n', 'save-goal',
  'delete-goal', 'mark-whats-new-seen', 'dismiss-whats-new', 'clear-account',
  'clear-recent', // DH2114-O8
  // ПDU3-230: все обработчики с boolean-ответом (контракт не врёт).
  'analytics-event', 'open-widget-settings', 'widget-click-diag',
  'close-widget-settings', 'open-tank-card', 'open-updater-log',
  'log-renderer-error', 'open-error-log', 'widget-shape',
  'widget-height', 'widget-width', 'sound-cue-ack', // EC06-230
  'move-widget-next-display', // ПDH0339D16-UK04: boolean-handler, остаток sweep ПDU3-230
]);
// CL1: виджет/настройки виджета пишут только widget-поля save-settings;
// apiKey/aiKey/errorReporting/gpuSafeMode — только главное окно.
const WIDGET_SETTINGS_FIELDS = immutableSet([
  'autostart', 'closeBehavior', 'minimizeToTray', // П26DR-SP02
  'widgetAccent', 'widgetAiAdvice', 'widgetAutoCompact', 'widgetAutoHide',
  'widgetAutoPhase', 'widgetAutoShow', 'widgetBg', 'widgetClickThrough',
  'widgetColorThresholds', 'widgetContentProtection', 'widgetCountUp',
  'widgetDisplay', 'widgetDocked', 'widgetFontFamily', 'widgetFontSize',
  'widgetGoalShow', 'widgetHoverDim', 'widgetIcons', 'widgetLocked',
  'widgetOpacity', 'widgetOnboarded', 'widgetPalette',
  'widgetCustomPalette', 'widgetPulse', 'widgetRows', // П28MO28-MO02: поля до комментария (П28MK28-MK02 онбординг, П26DR-SP02 своя палитра панели)
  'widgetScale', 'widgetShowSession', 'widgetShowTank', 'widgetSize',
  'widgetSnapEdges', 'widgetSparkline', 'widgetStats', 'widgetStatsOpacity',
  'widgetTextScale', 'widgetTiltFree', 'widgetTiltWarning', 'widgetViewsEnabled',
]);
// ПDU1-230: окно настроек виджета — только панель + превью (клик по
// превью инертен): без reset-session/search/compare/fetch/ai/png/
// diagnostics/duo. Список = реальные вызовы панели в index.html.
const WIDGET_SETTINGS_CHANNELS = immutableSet([
  'get-state', 'save-settings', 'widget-layout', 'set-widget-view',
  'set-widget-display', 'snap-widget-to-grid', 'toggle-widget-dock',
  'reset-widget-position', 'reset-widget-settings',
  'close-widget-settings', 'log-renderer-error', 'find-in-page', // фронт L: Ctrl+F в окне настроек
]);
// ФF-230: autostart/closeBehavior — только панель настроек виджета и
// главное окно; сама плашка виджета автозапуск Windows не переключает.
const WIDGET_PANEL_ONLY_FIELDS = immutableSet(['autostart', 'closeBehavior', 'minimizeToTray']); // П26DR-SP02: трей — панель настроек, не плашка
function rejectedSettingsFields(kind, fields) {
  if (kind === 'main') return [];
  const list = Array.isArray(fields) ? fields : [];
  return list.filter(
    (f) =>
      !WIDGET_SETTINGS_FIELDS.has(f) ||
      (kind === 'widget' && WIDGET_PANEL_ONLY_FIELDS.has(f)),
  );
}
function channelAllowedForWindow(channel, kind) {
  if (kind === 'main') return true;
  if (kind === 'toast') return TOAST_CHANNELS.has(channel);
  if (kind === 'widget') return WIDGET_CHANNELS.has(channel);
  if (kind === 'widget-settings') return WIDGET_SETTINGS_CHANNELS.has(channel);
  return false;
}
function isPlainObj(v) {
  // KP18-230: Date/экземпляр класса — не plain object.
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}
// Key format XXXX-XXXX-XXXX-XXXX, alphabet without ambiguous chars.
// Last group is a checksum of the first 12 chars (SHA-256, mapped to the alphabet).
// No ready-made keys are stored in this code; keys are issued by Muse with tools/generate-key.js.
const TRIAL_DAYS = 3;
// 2.2.8 (П4б): формат/checksum и перекодировка русской раскладки и
// омоглифов — key-layout.js. Кириллица, после перекодировки прошедшая
// checksum, принимается с подсказкой; не прошедшая — отказ с подсказкой
// про раскладку вместо голого «Ключ неверный».
function validateKeyFormat(k) { return KeyLayout.validateLicenseKey(k); }
// KQ04-230: экранирование разделителя убирает коллизии (a|b,c)==(a,b|c),
// не меняя хэш обычных компонентов без | и %.
function machinePart(v) { return String(v == null ? '' : v).replace(/%/g, '%25').replace(/\|/g, '%7C'); }
function safeHostname() { try { return os.hostname() || ''; } catch (e) { noteSwallowedError(e); return ''; } }
function safeUsername() { try { return (os.userInfo() && os.userInfo().username) || ''; } catch (e) { noteSwallowedError(e); return ''; } }
function machineId() {
  // KQ05-230: MAC выбирается детерминированно (минимум), не по порядку адаптеров.
  const macs = [];
  try {
    for (const list of Object.values(os.networkInterfaces() || {})) for (const i of (list || [])) {
      if (i && i.mac && i.mac !== '00:00:00:00:00:00') macs.push(String(i.mac).toLowerCase());
    }
  } catch (e) { noteSwallowedError(e); }
  macs.sort();
  const mac = macs[0] || '';
  return crypto.createHash('sha256').update(machinePart(safeHostname()) + '|' + machinePart(safeUsername()) + '|' + machinePart(mac) + '|blitz-stats-pc').digest('hex').slice(0, 16);
}
// 2.2.3: СТАБИЛЬНЫЙ отпечаток машины — без MAC: MAC меняется при
// смене сетевого адаптера/VPN, и старый machineId тогда «терял» ПК —
// лицензия вдруг считалась чужой, а пробный период давно истёк.
// Стабильные компоненты: hostname + пользователь + модель CPU +
// объём памяти. Привязка ключа — к стабильному отпечатку; MAC
// остаётся записанным как второй сигнал, но сам по себе не решает.
function machineIdStable() {
  let cpu = '';
  try { cpu = (os.cpus()[0] && os.cpus()[0].model) || ''; } catch (e) { noteSwallowedError(e); /* ignore */ }
  // KQ06-230: userInfo/hostname/totalmem под guard, как cpu.
  let mem = '';
  try { mem = os.totalmem(); } catch (e) { noteSwallowedError(e); }
  return crypto.createHash('sha256').update(machinePart(safeHostname()) + '|' + machinePart(safeUsername()) + '|' + machinePart(cpu) + '|' + machinePart(mem) + '|blitz-stats-pc').digest('hex').slice(0, 16);
}
const LICENSE_VALIDATE_INTERVAL_MS = 5 * 60 * 1000;
// Ремонт gates/unit 13 Dec 2026: averagesToCompact/pruneTankSnapshots
// дословно из main-core2-230.js (core2 был 40057 байт > ratchet 40000);
// core2 реэкспортирует те же имена (===), main.js не тронут.
function averagesToCompact(dec) {
  // KP13-230: null/битое время не бросает; __proto__-танк не теряется
  // (null-proto карта); NaN — явный null, не JSON-null из NaN.
  const r2 = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v * 100) / 100 : null); // П28LO28 LU03: отрицательное — null
  const r4 = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v * 10000) / 10000 : null);
  const src = dec && typeof dec === 'object' && !Array.isArray(dec) ? dec : {};
  const tanksIn = src.tanks && typeof src.tanks === 'object' && !Array.isArray(src.tanks) ? src.tanks : {};
  const tanks = Object.create(null);
  const conflictCompact = new Set(); // П28LO28 LU03
  Object.keys(tanksIn).forEach((id) => {
    const canonId = /^\d+$/.test(String(id).trim()) ? Number(String(id).trim()) : NaN;
    if (!Number.isSafeInteger(canonId) || canonId <= 0 || conflictCompact.has(canonId)) return;
    const e = tanksIn[id] && typeof tanksIn[id] === 'object' ? tanksIn[id] : {};
    const m = e.mu && typeof e.mu === 'object' ? e.mu : {}, g = e.sigma && typeof e.sigma === 'object' ? e.sigma : {};
    const candCompact = { mu: { b: r2(m.battles), d: r2(m.damage_dealt), w: r2(m.wins), s: r2(m.spotted), f: r2(m.frags), c: r2(m.dropped_capture_points), x: r2(m.xp), v: r2(m.survived_battles), h: r2(m.hits), t: r2(m.shots) }, sg: { d: r4(g.damage_dealt), w: r4(g.wins) }, estimated: e.estimated === true };
    if (!Object.values(candCompact.mu).some((v) => typeof v === 'number' && Number.isFinite(v))) return; // ПDH1849D16-ZGW05 запись без единого числа в mu — не эталон
    const keyCompact = String(canonId);
    if (tanks[keyCompact] && JSON.stringify(tanks[keyCompact]) !== JSON.stringify(candCompact)) { delete tanks[keyCompact]; conflictCompact.add(canonId); return; }
    tanks[keyCompact] = candCompact;
  });
  const t = src.time != null ? new Date(src.time).getTime() : NaN;
  // П28LO28 LU07: будущее/до-Blitz время в кэш как свежее не пишется.
  return { time: Number.isFinite(t) && t >= Date.UTC(2014, 0, 1) && t <= Date.now() + 86400000 ? new Date(t).toISOString() : null, tanks };
}
function pruneTankSnapshots(snaps) {
  // KP14-230: массив — не снимки; выход — глубокая копия, не алиас входа.
  if (!snaps || typeof snaps !== 'object' || Array.isArray(snaps)) return {};
  const clone = (v) => (Array.isArray(v) ? v.map(clone) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clone(x)])) : v);
  // П26EK-UZ06: некалендарные и будущие ключи отбрасываются до обрезки,
  // иначе они вытесняют настоящие дни из окна 400 (остаток RT01/JF10).
  const limitDate = new Date(Date.now());
  limitDate.setDate(limitDate.getDate() + 1); // П29PO29-PO02 завтра календарно, не +86400000 мс: в день отката допуск не исчезает
  const todayKey = limitDate.getFullYear() + '-' + String(limitDate.getMonth() + 1).padStart(2, '0') + '-' + String(limitDate.getDate()).padStart(2, '0'); // +1 день: локальная дата впереди UTC не теряется
  const validDay = (k) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(k) || k > todayKey) return false;
    const d = new Date(k + 'T00:00:00Z');
    return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === k;
  };
  const keys = Object.keys(snaps).filter(validDay).sort();
  if (keys.length <= 400) {
    const outValid = {};
    for (const k of keys) outValid[k] = clone(snaps[k]);
    return outValid;
  }
  // ПСКАЛ1-230: снимки delta-формата; при обрезке первый оставшийся
  // день становится полным baseline (состояние на эту дату), иначе
  // carry-forward читатели теряют танки без изменений в этот день.
  const keep = keys.slice(-400);
  const state = {};
  keys.forEach((k) => {
    if (k > keep[0]) return;
    const day = snaps[k] || {};
    Object.keys(day).forEach((id) => { state[id] = clone(day[id]); });
  });
  const out = {};
  keep.forEach((k, i) => { out[k] = i === 0 ? Object.assign({}, state, clone(snaps[k])) : clone(snaps[k]); });
  return out;
}
// Ремонт gates/unit 13 Dec 2026: константы канала обновлений дословно
// из main.js (main вырос чужим фронтом до 17115 > cap 17105; распил,
// а не подъём baseline). core2 реэкспортирует, main берёт оттуда.
// Канал обновлений — GitHub (DIRECT_UPDATE_BASE ниже). Muse-канал
// удалён полностью (dev-security P0): страница Blitz Stats Updates
// больше не используется.
// Direct raw-file base for latest.yml: the PERMANENT GitHub feed —
// https://raw.githubusercontent.com/Atomscar/blitz-stats-releases/main
// (repo created by the user 2026-12-09, public, branch main). The file
// latest.yml lives at the repo root and is updated IN PLACE by pushing
// a new commit to the same path, so this URL never changes and never
// expires. electron-updater appends /latest.yml to it. The installer
// binary itself cannot be pushed through the GitHub connector (push_files:
// UTF-8 only, 16 MiB max, no binaries; create_or_update_file: text only;
// no create-release tool; gh auth is forbidden by the connector guide),
// so files[].url inside latest.yml is the ABSOLUTE direct URL of the
// current installer (remote-storage, 48h) — it is refreshed with every
// release together with latest.yml. Full permanence for the installer
// needs a GitHub Release (user drags the .exe into a release once on
// github.com) — the app already switches to the github provider by
// itself when the channel feed carries githubOwner/githubRepo.
const DIRECT_UPDATE_BASE = 'https://raw.githubusercontent.com/Atomscar/blitz-stats-releases/main';
// Revoked license keys live in this file at the channel root (seller edits
// it in the repo; the app fetches it with a plain GET). GitHub raw is the
// same channel as OTA — единственный канал обновлений и проверки ключей
// (Muse-discovery удалён, dev-security P0).
const REVOKED_KEYS_URL = DIRECT_UPDATE_BASE + '/revoked.json';

// ---------- Волна 103: OTA-чистые функции из main.js ----------
function updateInfoToState(info, deps) {
  // AT04-230: битый ответ канала никогда не бросает (в обработчике
  // update-available try нет — throw уходил в эмиттер updater) и типы
  // полей не проходят в store как есть: version/size/sha512/
  // blockMapSize/releaseDate нормализуются fail-closed, мусор — null
  // плюс честный urlError там, где без поля скачивать нельзя.
  const get = (o, k) => { try { return o && typeof o === 'object' ? o[k] : undefined; } catch (e) { noteSwallowedError(e); return undefined; } };
  const log = (msg) => { try { if (deps && typeof deps.logUpdater === 'function') deps.logUpdater(msg); } catch (e) { noteSwallowedError(e); } };
  let portable = false;
  try { portable = !!(deps && typeof deps.isPortable === 'function' && deps.isPortable()); } catch (e) { noteSwallowedError(e); }
  const badState = (urlError) => {
    log('updateInfoToState URL REJECTED: ' + urlError);
    try { console.error('[updater] ' + urlError); } catch (e) { noteSwallowedError(e); }
    return { version: null, downloadUrl: null, urlError, releaseNotes: '', publishedAt: '', portable, sha512: null, size: null, blockMapSize: null };
  };
  if (!info || typeof info !== 'object' || Array.isArray(info)) {
    return badState('Канал обновлений вернул некорректные данные — обновление остановлено, обратитесь к разработчику.');
  }
  const rawVersion = get(info, 'version');
  const versionM = typeof rawVersion === 'string' && /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-(?:alpha|beta|rc)\.(?:0|[1-9]\d*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/.test(rawVersion.trim()) ? /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(?:alpha|beta|rc)\.(0|[1-9]\d*))?$/.exec(rawVersion.trim().split('+')[0]) : null; /* DH1429D16-ZED01 грамматика установщика по ядру, build-метаданные версию канала не теряют */ /* DH0729D16-WS02 грамматика канала установщика, капы ниже */ const version = versionM && [versionM[1], versionM[2], versionM[3], versionM[4] || '0'].every((n) => Number(n) <= 65535) ? rawVersion.trim() : null;
  const rawFiles = get(info, 'files');
  if (rawFiles != null && (!Array.isArray(rawFiles) || rawFiles.some((x) => !x || typeof x !== 'object' || Array.isArray(x)))) {
    const st = badState('Канал обновлений вернул некорректный список файлов — обновление остановлено, обратитесь к разработчику.');
    st.version = version;
    return st;
  }
  const files = Array.isArray(rawFiles) ? rawFiles : [];
  // DH2144-S06: выбор файла как electron-updater findFile — .exe с аркой
  // в имени предпочитается первому, иначе сверяется sha не того файла.
  const exeFiles = files.filter((x) => /\.exe$/i.test(typeof get(x, 'url') === 'string' ? get(x, 'url') : ''));
  const arch = deps && typeof deps.arch === 'string' && deps.arch ? deps.arch : process.arch;
  // CD-HB13: своя арка > нейтральный .exe > чужая арка (arm64 на x64 не побеждает нейтральный).
  const ARCH_TOKENS = ['arm64', 'x64', 'ia32', 'armv7l', 'arm'];
  // DH1459-IX01: арка — токен имени файла по границе [-_.], не
  // подстрока URL (notx64/arm64 при арке arm не побеждают
  // нейтральный); паритет delta-latest-yml CD-HB13/HO04:
  // своя арка > нейтральный, чужая арка не выбирается.
  const archOf = (x) => {
    const base = String(get(x, 'url') || '').split(/[\\/]/).pop().toLowerCase();
    return ARCH_TOKENS.find((t) => new RegExp('(^|[-_.])' + t + '([-_.]|$)').test(base)) || null;
  };
  // П28NL28-NL01: тот же ранг, что подписанный парсер дельты
  // (П28ND28-ND04): Setup выше Portable внутри своей/нейтральной арки,
  // чужая арка не выбирается; sha512/size — той же выбранной записи.
  const isSetupFile = (x) => /^BlitzStats-Setup-[^/]*\.[eE][xX][eE]$/.test(String(get(x, 'url') || '').split(/[\\/]/).pop() || ''); // П28OR28-OR04
  const pickFile = (setupOnly) =>
    exeFiles.find((x) => (!setupOnly || isSetupFile(x)) && archOf(x) === arch.toLowerCase()) ||
    exeFiles.find((x) => (!setupOnly || isSetupFile(x)) && archOf(x) === null);
  const f = pickFile(true) || pickFile(false) || {};
  // 2.2.6 (O6): URL из канала валидируется СТРОГО — только абсолютный
  // https. Относительный url раньше молча резолвился против feedBaseUrl
  // (raw.githubusercontent.com) — ровно баг 2.1.15, который ловился
  // только на этапе скачивания (404). Теперь относительный/http/пустой
  // URL — это ошибка канала: downloadUrl=null + urlError, а вызывающие
  // места обязаны это обработать громко, а не предлагать обновление
  // с битым адресом и не говорить «у вас последняя версия».
  // П27FF-VX07: files[] задан, но своей/нейтральной арки в нём нет —
  // path не воскрешает отсутствующий установщик: electron-updater
  // скачает чужую арку из files[], а не файл из path.
  const noUsableFile = files.length > 0 && typeof get(f, 'url') !== 'string';
  const rawUrl = noUsableFile ? '' : typeof get(f, 'url') === 'string' ? get(f, 'url') : (typeof get(info, 'path') === 'string' ? get(info, 'path') : '');
  let downloadUrl = null;
  let urlError = null;
  if (!version) {
    urlError = 'Канал обновлений вернул некорректную версию — обновление остановлено, обратитесь к разработчику.';
  } else if (noUsableFile) {
    urlError = 'В канале обновлений нет установщика для архитектуры этого ПК — обновление остановлено, обратитесь к разработчику.';
  } else if (/^https:\/\//i.test(rawUrl)) {
    try {
      const parsed = new URL(rawUrl);
      // ПE2-230: credentials/query/fragment/порт в адресе установщика —
      // не наш канал (allowlist ota-max230 их всё равно режет): такой URL
      // нельзя сохранять в store.updateAvailable и писать в updater.log —
      // токен из канала жил бы на диске и уезжал с журналом разработчику.
      // Сырой URL в urlError/лог не кладём никогда.
      if (parsed.username || parsed.password || parsed.search || parsed.hash || parsed.port) {
        urlError = 'URL обновления в канале содержит credentials, query, fragment или порт — обновление остановлено для безопасности.';
      } else if (!(deps && deps.allowForeignHost === true) && !OtaMax230.isAllowedChannelDownloadUrl(parsed.href)) {
        // DH2144-S07: чужой хост свежей проверки не попадает в баннер/store.
        urlError = 'Адрес установщика в канале вне GitHub-канала — обновление остановлено для безопасности.';
      } else if (!(deps && deps.allowForeignHost === true) && !OtaMax230.channelAssetMatchesVersion(parsed.href, version)) {
        // П25DC-RH01: Frankenstein-канал (версия новее, ассет/тег старый)
        // режется уже на свежей проверке, а не только по кнопке скачивания:
        // баннер не предлагает обновление, которого не существует.
        urlError = 'Версия канала не совпадает с именем файла установщика — обновление остановлено для безопасности. Обратитесь к разработчику.';
      } else {
        downloadUrl = parsed.toString();
      }
    } catch (_e) { urlError = 'Некорректный URL обновления в канале.'; }
  } else if (rawUrl) {
    urlError = 'Относительный или не-https URL обновления в канале (требуется абсолютный https — см. баг 2.1.15).';
  } else {
    urlError = 'В канале нет URL установщика для версии ' + (version || '?');
  }
  if (urlError) { log('updateInfoToState URL REJECTED: ' + urlError); try { console.error('[updater] ' + urlError); } catch (e) { noteSwallowedError(e); /* ignore */ } }
  const cleanSize = (v) => (Number.isSafeInteger(v) && v > 0 ? v : null);
  const rawSha = get(f, 'sha512') != null ? get(f, 'sha512') : get(info, 'sha512');
  // DH2144-S01: без правдоподобного sha512 обновление не предлагается —
  // подпись yml не защищает exe, если sha в канале потеряли.
  const shaOk = typeof rawSha === 'string' && /^[A-Za-z0-9+/]{85}[AQgw]==$/.test(rawSha.trim());
  if (!urlError && !shaOk)
    urlError = 'В канале обновлений нет sha512 установщика — обновление остановлено для безопасности. Обратитесь к разработчику.';
  const releaseDate = get(info, 'releaseDate');
  return {
    version,
    downloadUrl,
    urlError,
    releaseNotes: typeof get(info, 'releaseNotes') === 'string' ? get(info, 'releaseNotes').slice(0, 4000) : '', // DH2144-S08: кап, не мегабайт в store/broadcast
    publishedAt: typeof releaseDate === 'string' ? releaseDate.slice(0, 64) : '',
    portable,
    // 2.1.11: kept so the downloaded installer can be verified (size +
    // sha512) BEFORE it is launched — a bad file must never be run.
    sha512: shaOk ? rawSha.trim() : null,
    size: cleanSize(get(f, 'size')),
    // 2.2.7 пакет 7: размер blockmap из канала — сверяется при скачивании
    // blockmap дельты (старый канал без поля — null, проверка пропускается).
    blockMapSize: cleanSize(get(f, 'blockMapSize'))
  };
}
// methods36-D M12e/M13b: generation/opSeq операций OTA. События
// electron-updater не несут id операции, поэтому привязываем их к
// активной операции: событие вне активной операции (зомби от
// тайм-аутнувшей/завершённой проверки или загрузки) игнорируется и
// не трогает флаги/состояние текущей операции. Одна generation —
// на всю операцию скачивания (все 3 попытки), не на попытку:
// update-downloaded в паузе между попытками принадлежит той же загрузке.
// Волна 103: состояние операции — один объект, main читает поля
// otaOpState.* в обработчиках событий (прежние let-переменные).
const otaOpState = { seq: 0, active: 0, kind: null, expectedVersion: null };
function beginOtaOp(kind, version) {
  otaOpState.active = ++otaOpState.seq;
  otaOpState.kind = kind;
  otaOpState.expectedVersion = version || null;
  return otaOpState.active;
}
function endOtaOp(seq) {
  if (seq != null && seq !== otaOpState.active) return;
  otaOpState.active = 0;
  otaOpState.kind = null;
  otaOpState.expectedVersion = null;
}
function otaEventIsCurrent(kind) {
  return otaOpState.active !== 0 && (kind == null || otaOpState.kind === kind);
}
// 2.2.6 (O7): таймаут для промисов electron-updater. checkForUpdates() и
// downloadUpdate() без таймаута могли висеть вечно — updateCheckInFlight /
// updateDownloading залипали, и кнопка обновления умирала молча.
// Таймаут НЕ отменяет саму операцию внутри electron-updater (отмены там
// нет): зависшая проверка/загрузка продолжает жить фоном, но наши флаги
// сбрасываются, и пользователь получает честную ошибку + рабочую кнопку
// повтора. Повторный downloadUpdate() присоединяется к уже идущей
// загрузке electron-updater (он возвращает тот же downloadPromise),
// поэтому таймаут не плодит параллельных загрузок.
// 2.2.6 (13b): честный статус каждого шага OTA для рендерера —
// store.updateStep ('idle'|'checking'|'downloading'|'verifying'|
// 'installing'|'failed') + updateStepDetail. Идёт в getState() через
// существующий канал 'state' (без правок preload): UI уже показывает
// lastUpdateCheckMessage/lastUpdaterError, а шаг даёт состояние
// «что происходит прямо сейчас» и никогда не залипает в прошлом шаге:
// каждый выход из check/download/install ставит шаг явно.
function withTimeout(promise, ms, label, _opSeq) { // _opSeq: generation-гард у вызывающих, параметр — контракт вызова
  // methods36-D M13b: отмена внутри electron-updater невозможна,
  // поэтому позднее завершение generation-гардится: вызывающий
  // передаёт opSeq своей операции, обработчики событий сверяют
  // активную generation (otaActiveOp) и зомби-события игнорируют.
  let timer = null;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(label + ': таймаут ' + Math.round(ms / 1000) + ' с')), ms);
  });
  return Promise.race([promise, timeout]).finally(() => { if (timer) clearTimeout(timer); });
}
// Фронт L фазы 23: allowlist ручной загрузки установщика (п.119) и
// открытие ссылки канала — дословно из main.js (main не растёт).
// Только GitHub-канал: downloadUrl строится из latest.yml нашего
// репозитория, но если канал скомпрометирован, браузер не должен
// открывать произвольный адрес. Одно место истины allowlist —
// ota-max230.js; гейтит ручную ссылку, дельту, полную загрузку и
// ремонт одинаково. Наружу — только нормализованный href
// распарсенного URL, не сырая строка из канала обновлений.
function createDownloadOpener(deps) {
  const d = deps || {};
  const shell = d.shell;
  const log = typeof d.log === 'function' ? d.log : () => {};
  const note = typeof d.note === 'function' ? d.note : noteSwallowedError;
  function isAllowedDownloadUrl(url) {
    return OtaMax230.isAllowedChannelDownloadUrl(url);
  }
  async function openDownloadUrl(url, version) {
    let settleOpen;
    const opened = new Promise((r) => { settleOpen = r; });
    // П28MS28-MS07: ручная ссылка сверяется с версией канала, как
    // OTA-загрузка (channelAssetMatchesVersion), не только allowlist.
    // П29PK29-PK06: пустая версия сверку не пропускает — legacy-запись
    // без версии не открывает установщик любой версии канала.
    let allowed = false;
    try {
      const versionOk =
        typeof version === 'string' &&
        version !== '' &&
        OtaMax230.channelAssetMatchesVersion(url, version);
      allowed = isAllowedDownloadUrl(url) && versionOk;
    } catch (e) {
      try { note(e); } catch (_e) { if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e); /* note не должен ломать контракт false */ }
      return false;
    }
    if (allowed) {
      const failOpen = (e) => { try { note(e); } catch (_e) { if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e); /* note не должен ломать контракт false */ } settleOpen(false); };
      let opening;
      try {
        opening = shell.openExternal(new URL(String(url)).href); // nosemgrep: blitz-no-shell-open-unchecked -- allowlist канала + нормализованный href, сбой браузера — false (DH2049-G)
      } catch (e) {
        failOpen(e);
        return opened;
      }
      if (!opening || typeof opening.then !== 'function') {
        failOpen(new Error('shell.openExternal не вернул промис'));
        return opened;
      }
      // DH1804D16-ZGG03: молчащий промис shell обработчик навсегда не
      // вешает. Ждём исход ограниченно (deps.openGraceMs, по умолчанию
      // 25 мс — окно немедленного отказа ОС): отказ в окне — честный
      // false, разрешение — true; молчание дольше окна — передача ОС
      // выполнена (холодный браузер резолвится секундами, false в этот
      // момент врал бы «браузер не открылся»), поздний отказ уходит в
      // note/лог, а не теряется.
      const graceMs = Number.isFinite(d.openGraceMs) && d.openGraceMs >= 0 ? Math.min(d.openGraceMs, 30000) : 25;
      let settled = false;
      const settleOnce = (v) => {
        if (!settled) {
          settled = true;
          settleOpen(v);
        }
      };
      const graceTimer = setTimeout(() => {
        try { log('WARN', 'shell.openExternal не ответил за ' + graceMs + ' мс: ссылка передана ОС, поздний исход будет залогирован'); } catch (e) { try { note(e); } catch (_e) { if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e); /* лог не ломает контракт */ } }
        settleOnce(true);
      }, graceMs);
      Promise.resolve(opening).then(
        () => {
          clearTimeout(graceTimer);
          settleOnce(true);
        },
        (e) => {
          clearTimeout(graceTimer);
          if (settled) {
            try { note(e); } catch (_e) { if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e); /* поздний отказ только в лог */ }
            try { log('ERROR', 'shell.openExternal поздно отказал после передачи ОС'); } catch (_e) { if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e); /* лог не ломает контракт */ }
          } else {
            settled = true;
            failOpen(e);
          }
        },
      ); // ПDH0449D16-VK02: синхронный throw и не-промисный возврат shell — false, не rejection
      return opened;
    }
    try {
      log('ERROR', 'openExternal отклонён (не GitHub-канал; адрес не логируется — в нём могут быть credentials)');
    } catch (e) { try { note(e); } catch (_e) { if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e); /* note не должен ломать контракт false */ } }
    return false;
  }
  return { isAllowedDownloadUrl, openDownloadUrl };
}
// biome-ignore format: экспорт уплотнён (лимит ≤600).
module.exports = { AI_PROVIDERS, cleanAiText, TOAST_CHANNELS, WIDGET_CHANNELS, BOOLEAN_CHANNELS, WIDGET_SETTINGS_FIELDS, WIDGET_SETTINGS_CHANNELS, channelAllowedForWindow, rejectedSettingsFields, isPlainObj, TRIAL_DAYS, validateKeyFormat, machineId, machineIdStable, LICENSE_VALIDATE_INTERVAL_MS, averagesToCompact, pruneTankSnapshots, DIRECT_UPDATE_BASE, REVOKED_KEYS_URL, otaOpState, beginOtaOp, endOtaOp, otaEventIsCurrent, withTimeout, updateInfoToState, createDownloadOpener };
