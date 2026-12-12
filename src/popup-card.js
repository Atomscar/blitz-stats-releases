// popup-card.js — 2.2.7 пакет 4 (п.9–10): шаблоны попапа после боя и
// карточка сессии PNG. Чистая логика без Electron: main.js только
// wiring (окно тоста, буфер обмена, диалог сохранения).
//
// Честные определения (API Wargaming не отдаёт ни рекорды за бой, ни
// танк одного боя):
// - «рекорд» = урон одиночного боя выше максимума, который приложение
//   само наблюдало (maxBattleDamage / журнал боёв), ЛИБО выше всех
//   предыдущих одиночных боёв текущей сессии по журналу. Подпись в
//   попапе называет, какой именно рекорд побит; «рекорд карьеры» не
//   обещаем — настоящий карьерный максимум API не публикует.
// - «серия ≥3» = текущая серия побед по журналу (Celebrate.
//   currentWinStreak: агрегаты «k боёв» серию обрывают — порядок
//   внутри агрегата неизвестен).
// - лучший танк сессии = по среднему урону среди танков сессии
//   (tracking-строки API; если их нет — ручные записи с названием
//   танка). Нет данных — null, карточка честно пишет, что танк не
//   определён, а не выдумывает.

const POPUP_TEMPLATES = ['always', 'win', 'record', 'streak', 'off'];
const POPUP_POSITIONS = ['bottom-right', 'bottom-left', 'top-right', 'top-left', 'widget-display'];
const POPUP_DURATION_MIN = 3;
const POPUP_DURATION_MAX = 15;
const POPUP_DURATION_DEFAULT = 6;

// Нормализация настроек попапа. Старый store без новых полей: шаблон
// выводится из battlePopups (выкл → 'off', иначе 'always') — поведение
// существующих пользователей не меняется, настройки не сбрасываются.
function normalizePopupSettings(settings) {
  const s = settings && typeof settings === 'object' ? settings : {};
  let template = POPUP_TEMPLATES.includes(s.popupTemplate) ? s.popupTemplate : null;
  if (s.battlePopups === false) template = 'off';
  if (!template) template = 'always';
  const position = POPUP_POSITIONS.includes(s.popupPosition) ? s.popupPosition : 'bottom-right';
  let durationSec = Number(s.popupDurationSec);
  if (!Number.isFinite(durationSec)) durationSec = POPUP_DURATION_DEFAULT;
  durationSec = Math.min(POPUP_DURATION_MAX, Math.max(POPUP_DURATION_MIN, Math.round(durationSec)));
  return { template, position, durationSec };
}

// Показывать ли попап для этого боя по шаблону. battle:
// {win: true|false|null, record, sessionRecord, winStreak, test}.
// Тестовый показ (кнопка «Проверить») — всегда: пользователь явно
// нажал проверку, даже если шаблон «выключено». Настоящий бой при
// шаблоне 'off' не показывается никогда.
function shouldShowPopup(settings, battle) {
  const b = battle && typeof battle === 'object' ? battle : {};
  if (b.test === true) return true;
  const { template } = normalizePopupSettings(settings);
  if (template === 'off') return false;
  if (template === 'always') return true;
  if (template === 'win') return b.win === true;
  if (template === 'record') return b.record === true || b.sessionRecord === true;
  if (template === 'streak') return Number(b.winStreak) >= 3;
  return true;
}

// Позиция окна попапа в workArea дисплея. 'widget-display' здесь — тот
// же правый нижний угол: выбор дисплея делает main (дисплей виджета,
// если виджет виден, иначе основной) — честно, монитор игры по
// списку процессов определить нельзя.
function popupPosition(position, workArea, width, height, margin) {
  const wa =
    workArea && typeof workArea === 'object' ? workArea : { x: 0, y: 0, width: 1280, height: 800 };
  const m = Number.isFinite(margin) ? margin : 16;
  const left = wa.x + m;
  const right = wa.x + wa.width - width - m;
  const top = wa.y + m;
  const bottom = wa.y + wa.height - height - m;
  if (position === 'bottom-left') return { x: left, y: bottom };
  if (position === 'top-right') return { x: right, y: top };
  if (position === 'top-left') return { x: left, y: top };
  return { x: right, y: bottom }; // bottom-right и widget-display
}

// Рекорд сессии: урон боя выше всех предыдущих одиночных боёв сессии
// (prevDamages — только известные уроны одиночных боёв). Первый бой
// сессии рекордом не считается: сравнивать не с чем.
function isSessionRecord(prevDamages, damage) {
  if (!Array.isArray(prevDamages) || !prevDamages.length) return false;
  const d = Number(damage);
  if (!Number.isFinite(d) || d <= 0) return false;
  let max = null;
  for (const v of prevDamages) {
    if (v == null || v === '') continue; // Number(null)===0 дал бы ложный рекорд
    const n = Number(v);
    if (Number.isFinite(n) && (max == null || n > max)) max = n;
  }
  return max != null && d > max;
}

// Лучший танк сессии по среднему урону. rows — tracking-строки
// ({name, battles, wins, winrate, avgDamage}); sessionBattles — ручные
// записи ({tank, damage, win}) как запасной источник.
function bestSessionTank(rows, sessionBattles) {
  let best = null;
  const consider = (cand) => {
    if (!cand || !cand.name || !(cand.battles > 0) || cand.avgDamage == null) return;
    if (
      !best ||
      cand.avgDamage > best.avgDamage ||
      (cand.avgDamage === best.avgDamage && cand.battles > best.battles)
    )
      best = cand;
  };
  if (Array.isArray(rows)) {
    for (const r of rows) {
      if (!r) continue;
      const battles = Number(r.battles) || 0;
      const avgDamage =
        r.avgDamage != null
          ? Math.round(Number(r.avgDamage))
          : battles > 0 && r.damage != null
            ? Math.round(Number(r.damage) / battles)
            : null;
      consider({
        name: String(r.name || ''),
        battles,
        wins: r.wins != null ? Number(r.wins) : null,
        winrate:
          r.winrate != null
            ? Number(r.winrate)
            : battles > 0 && r.wins != null
              ? +((100 * Number(r.wins)) / battles).toFixed(2)
              : null,
        avgDamage,
        source: 'tracking',
      });
    }
  }
  if (!best && Array.isArray(sessionBattles)) {
    const byTank = {};
    for (const b of sessionBattles) {
      if (!b || !b.tank) continue;
      const name = String(b.tank);
      if (!byTank[name]) byTank[name] = { name, battles: 0, wins: 0, damage: 0 };
      byTank[name].battles += 1;
      if (b.win) byTank[name].wins += 1;
      byTank[name].damage += Number(b.damage) || 0;
    }
    for (const name of Object.keys(byTank)) {
      const t = byTank[name];
      consider({
        name: t.name,
        battles: t.battles,
        wins: t.wins,
        winrate: +((100 * t.wins) / t.battles).toFixed(2),
        avgDamage: Math.round(t.damage / t.battles),
        source: 'manual',
      });
    }
  }
  return best;
}

// Данные карточки сессии — только реальные цифры из sessionStats().
// Пустая сессия: {empty:true} — карточку с нулями не рисуем.
function sessionCardData(input) {
  const inp = input && typeof input === 'object' ? input : {};
  const ses = inp.session && typeof inp.session === 'object' ? inp.session : {};
  const battles = Math.max(0, Number(ses.battles) || 0);
  if (!battles) return { empty: true, battles: 0 };
  const wins = Math.min(Math.max(0, Number(ses.wins) || 0), battles);
  return {
    empty: false,
    nickname: inp.nickname ? String(inp.nickname) : '',
    battles,
    wins,
    winrate: ses.winrate != null ? Number(ses.winrate) : +((100 * wins) / battles).toFixed(2),
    avgDamage: ses.avgDamage != null ? Math.round(Number(ses.avgDamage)) : null,
    totalDamage: ses.damage != null ? Math.round(Number(ses.damage)) : null,
    bestTank: bestSessionTank(inp.sessionTankRows, inp.sessionBattles),
    startedAt: ses.startedAt || null,
    generatedAt: inp.generatedAt || new Date().toISOString(),
  };
}

function escXml(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}
function fmtInt(n) {
  if (n == null || !Number.isFinite(Number(n))) return '—';
  return String(Math.round(Number(n))).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0');
}
function fmtPct(v) {
  if (v == null || !Number.isFinite(Number(v))) return '—';
  return Number(v).toFixed(2).replace('.', ',') + '%';
}
function plural(n, one, few, many) {
  const a = Math.abs(Math.round(Number(n) || 0)) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b > 1 && b < 5) return few;
  if (b === 1) return one;
  return many;
}
function fmtDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const p = (x) => String(x).padStart(2, '0');
  return (
    p(d.getDate()) +
    '.' +
    p(d.getMonth() + 1) +
    '.' +
    d.getFullYear() +
    ' ' +
    p(d.getHours()) +
    ':' +
    p(d.getMinutes())
  );
}

const CARD_W = 1200;
const CARD_H = 630;

// SVG карточки 1200×630 в стиле приложения: тёмная тема, оранжевый
// акцент, эмблема-щит. main рендерит SVG в скрытом окне и снимает
// PNG через capturePage. Цвета цифр — нейтральные (пороговая шкала
// винрейта приложения здесь не применяется и не переопределяется).
function renderSessionCardSvg(data) {
  const d = data && typeof data === 'object' ? data : { empty: true };
  const font = "'Segoe UI', Arial, sans-serif";
  const head =
    '<svg xmlns="http://www.w3.org/2000/svg" width="' +
    CARD_W +
    '" height="' +
    CARD_H +
    '" viewBox="0 0 ' +
    CARD_W +
    ' ' +
    CARD_H +
    '">' +
    '<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">' +
    '<stop offset="0" stop-color="#1c2836"/><stop offset="1" stop-color="#0d141f"/></linearGradient></defs>' +
    '<rect width="' +
    CARD_W +
    '" height="' +
    CARD_H +
    '" fill="url(#bg)"/>' +
    '<rect x="0" y="0" width="' +
    CARD_W +
    '" height="8" fill="#ff7a1a"/>' +
    // Эмблема: щит со звездой (свой вектор, без чужих ассетов).
    '<g transform="translate(64,52)"><path d="M40 0 L80 14 V46 C80 74 62 92 40 104 C18 92 0 74 0 46 V14 Z" fill="#16202e" stroke="#ff7a1a" stroke-width="4"/>' +
    '<path d="M40 22 L47 40 L66 40 L51 52 L56 71 L40 59 L24 71 L29 52 L14 40 L33 40 Z" fill="#ffb347"/></g>' +
    '<text x="172" y="104" font-family="' +
    font +
    '" font-size="46" font-weight="700" fill="#f5f8fc">Blitz Stats</text>' +
    '<text x="174" y="146" font-family="' +
    font +
    '" font-size="26" fill="#9aa7b5">Карточка сессии' +
    (d.nickname ? ' · ' + escXml(d.nickname) : '') +
    '</text>';
  if (d.empty) {
    return (
      head +
      '<text x="64" y="330" font-family="' +
      font +
      '" font-size="40" font-weight="700" fill="#e8edf3">В сессии пока нет боёв</text>' +
      '<text x="64" y="382" font-family="' +
      font +
      '" font-size="26" fill="#9aa7b5">Сыграйте бой — и здесь появятся реальные цифры сессии.</text>' +
      '</svg>'
    );
  }
  const stats = [
    ['Бои', fmtInt(d.battles)],
    ['Винрейт', fmtPct(d.winrate)],
    ['Ср. урон', fmtInt(d.avgDamage)],
    ['Победы', fmtInt(d.wins)],
  ];
  let blocks = '';
  stats.forEach((st, i) => {
    const x = 64 + i * 272;
    blocks +=
      '<rect x="' +
      x +
      '" y="208" width="248" height="148" rx="16" fill="#16202e" stroke="#2b3a4d"/>' +
      '<text x="' +
      (x + 24) +
      '" y="262" font-family="' +
      font +
      '" font-size="24" fill="#9aa7b5">' +
      escXml(st[0]) +
      '</text>' +
      '<text x="' +
      (x + 24) +
      '" y="326" font-family="' +
      font +
      '" font-size="54" font-weight="700" fill="#f5f8fc">' +
      escXml(st[1]) +
      '</text>';
  });
  const bt = d.bestTank;
  const tankLine = bt
    ? 'Лучший танк сессии (по ср. урону): ' +
      bt.name +
      ' · ' +
      bt.battles +
      ' ' +
      plural(bt.battles, 'бой', 'боя', 'боёв') +
      ' · винрейт ' +
      fmtPct(bt.winrate) +
      ' · ср. урон ' +
      fmtInt(bt.avgDamage)
    : 'Лучший танк сессии не определён: API не отдаёт танк по одному бою, а записей с танком нет.';
  return (
    head +
    blocks +
    '<text x="64" y="428" font-family="' +
    font +
    '" font-size="28" fill="#e8edf3">' +
    escXml(tankLine) +
    '</text>' +
    '<text x="64" y="492" font-family="' +
    font +
    '" font-size="24" fill="#9aa7b5">Всего урона за сессию: ' +
    fmtInt(d.totalDamage) +
    '</text>' +
    '<text x="64" y="566" font-family="' +
    font +
    '" font-size="22" fill="#6b7a8c">Сессия с ' +
    escXml(fmtDateTime(d.startedAt)) +
    ' · сформировано ' +
    escXml(fmtDateTime(d.generatedAt)) +
    '</text>' +
    '</svg>'
  );
}

module.exports = {
  POPUP_TEMPLATES,
  POPUP_POSITIONS,
  POPUP_DURATION_MIN,
  POPUP_DURATION_MAX,
  POPUP_DURATION_DEFAULT,
  CARD_W,
  CARD_H,
  normalizePopupSettings,
  shouldShowPopup,
  popupPosition,
  isSessionRecord,
  bestSessionTank,
  sessionCardData,
  renderSessionCardSvg,
};
