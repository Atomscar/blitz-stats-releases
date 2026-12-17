// tier-xi230.js — UP-H2/ADD-H3-230: уровень XI и Update 2.0 честно.
// Выход 6 января 2027 — будущее: предварительные данные открытого теста
// не показываются как официальные ТТХ, неизвестное всегда «—», WN8 и
// знаки XI без доверенных средних — «—». День выхода локально не закрывается.

const NO_DATA = '—';
const UPDATE_2_0_DATE = '2027-01-06';
const fin = (v) => typeof v === 'number' && Number.isFinite(v);
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});

// 9 танков XI из поста владельца/официального канала 13 Dec 2026.
// Black Rock — Tank Campaigns, не обычная прокачка. Механика/способности
// не выдумываются: chosenAbility только из источника или ручного выбора.
// Фронт AH (скриншот владельца 14 Dec 2026 16:13 CET): картинок XI в
// комплекте не было (742 webp — только танки с id; у XI id до выхода
// Update 2.0 нет, официальных изображений в WG API ещё не существует).
// Чужие ассеты не копируем: у каждого XI — собственная плашка Blitz
// Stats assets/offline/tanks/xi/<slug>.svg (web: assets/tanks/xi/,
// байт-в-байт та же) с честной подписью; после выхода официальная
// картинка по id (big/<id>.webp) имеет приоритет над плашкой.
const XI_IMAGE_CAPTION = 'своя плашка Blitz Stats; официальная картинка — после выхода Update 2.0';
const TIER_XI_TANKS = Object.freeze([
  Object.freeze({ name: 'AS-XX 40 t', slug: 'as-xx-40t', obtain: 'researchable' }),
  Object.freeze({ name: 'Object 432U', slug: 'object-432u', obtain: 'researchable' }),
  Object.freeze({ name: 'Hirschkäfer', slug: 'hirschkafer', obtain: 'researchable' }),
  Object.freeze({ name: 'BZ-79', slug: 'bz-79', obtain: 'researchable' }),
  Object.freeze({ name: 'Ho-Ri 4', slug: 'ho-ri-4', obtain: 'researchable' }),
  Object.freeze({ name: 'Taschenratte', slug: 'taschenratte', obtain: 'researchable' }),
  Object.freeze({ name: 'XM69 Hacker', slug: 'xm69-hacker', obtain: 'researchable' }),
  Object.freeze({ name: 'KR-1', slug: 'kr-1', obtain: 'researchable' }),
  Object.freeze({ name: 'Black Rock', slug: 'black-rock', obtain: 'tank-campaigns' }),
]);

// Плашка XI по имени (в т.ч. написание со скриншота владельца:
// AS-XX40T, HO-RI4, ОБЪЕКТ 432У, КР-1); неизвестное имя — null.
const XI_ALIASES = Object.freeze({
  'as-xx40t': 'as-xx-40t',
  'объект 432у': 'object-432u',
  объект432у: 'object-432u',
  object432u: 'object-432u',
  'ho-ri4': 'ho-ri-4',
  'кр-1': 'kr-1',
});
// ZDO02: один канон XI на картинку, isTierXi и строку — алиасы
// скриншота владельца узнаются всеми тремя поверхностями.
function knownXiTank(name) {
  const canon = canonTankName(name);
  if (!canon) return null;
  const byName = TIER_XI_TANKS.find((x) => canonTankName(x.name) === canon);
  if (byName) return byName;
  const slug = XI_ALIASES[canon];
  return slug ? TIER_XI_TANKS.find((x) => x.slug === slug) || null : null;
}
function tierXiImage(name) {
  const known = knownXiTank(name);
  const slug = known ? known.slug : null;
  if (!slug) return null;
  return Object.freeze({
    slug,
    exe: 'assets/offline/tanks/xi/' + slug + '.svg',
    web: 'assets/tanks/xi/' + slug + '.svg',
    caption: XI_IMAGE_CAPTION,
    official: false,
  });
}

const NEW_MAPS = Object.freeze(['Sierra Picada']);

const canonTankName = (v) =>
  typeof v === 'string'
    ? v
        .replace(/[\p{Cc}\p{Cf}]/gu, '')
        .trim()
        .replace(/\s+/g, ' ')
        .toLowerCase()
    : '';
function canonTier(v) {
  var n = typeof v === 'string' && /^\d+$/.test(v.trim()) ? Number(v.trim()) : v;
  return Number.isSafeInteger(n) && n >= 1 && n <= 11 ? n : null;
} // DH1419D16-ZDW05 строгая числовая строка уровня — тот же факт, что число
function isTierXi(tank) {
  const t = obj(tank);
  const known = knownXiTank(t.name);
  // Противоречащий уровень известного XI — не XI, как строка tierXiRow.
  if (known && t.tier != null && canonTier(t.tier) !== 11) return false;
  if (canonTier(t.tier) === 11) return true; // DH1419D16-ZDW05
  // Фронт C-230: регистр/лишние пробелы имени XI не теряют танк.
  return known != null; // ZDO02
}

// Строка XI без null-дыр: каждое поле либо значение из источника с
// пометкой, либо «—». Предварительное не называется официальным.
function tierXiRow(tank, source) {
  const t = obj(tank);
  const s = obj(source);
  const known = knownXiTank(t.name); // ZDO02
  const preliminary = s.official !== true;
  // MAX-COV MC4-230: способности триммятся и дедупятся, bidi/format
  // (Cf) режется из имени/механики/способностей, длины капируются.
  const clean = (v, cap) =>
    typeof v === 'string'
      ? [
          ...v
            .slice(0, 4096)
            .replace(/\p{Cf}/gu, '')
            .replace(/\p{Cc}/gu, ' '),
        ]
          .slice(0, cap)
          .join('')
          .replace(/\s+/g, ' ')
          .trim()
      : '';
  const abilities = Array.isArray(t.abilities)
    ? [...new Set(t.abilities.map((a) => clean(a, 80)).filter(Boolean))].slice(0, 3)
    : [];
  const tierCanon = canonTier(t.tier); // DH1419D16-ZDW05
  const tierContra = known && t.tier != null && tierCanon !== 11; // DH2304-AQ9 + DH1419D16-ZDW05 строка '11' не противоречие
  return {
    name: known ? known.name : clean(t.name, 128) || NO_DATA,
    // Строка не-XI танка не становится XI: уровень — из источника.
    // П28MT28-MT03: уровень выше XI невозможен (MAX_TIER=11) — «—»,
    // а не факт из источника, как фарм отклоняет tier 12+.
    tier: tierContra
      ? NO_DATA
      : known || tierCanon === 11
        ? 11
        : tierCanon != null
          ? tierCanon
          : NO_DATA, // DH1419D16-ZDW05
    tierLabel: tierContra
      ? NO_DATA
      : known || tierCanon === 11
        ? 'XI'
        : tierCanon != null
          ? String(tierCanon)
          : NO_DATA, // DH1419D16-ZDW05
    obtain: known ? (known.obtain === 'tank-campaigns' ? 'Tank Campaigns' : 'прокачка') : NO_DATA,
    image: known ? tierXiImage(known.name).exe : NO_DATA,
    imageCaption: known ? XI_IMAGE_CAPTION : NO_DATA,
    mechanic: clean(t.mechanic, 200) || NO_DATA,
    abilities: abilities.length ? abilities : NO_DATA,
    chosenAbility: abilities.includes(clean(t.chosenAbility, 80))
      ? clean(t.chosenAbility, 80)
      : NO_DATA,
    // WN8/знаки XI: только при доверенных средних, иначе «—».
    // Невозможное (WN8<0, мастерство 99, отметки 42) — тоже «—»:
    // доверенный источник не делает невозможную цифру фактом.
    wn8:
      s.trustedAverages === true && fin(t.wn8) && t.wn8 >= 0 && t.wn8 <= 20000
        ? Math.round(t.wn8)
        : NO_DATA, // П25CW-QT05 WN8 целый (округление доверенного), не дробная точность
    mastery:
      s.trustedAverages === true &&
      Number.isSafeInteger(t.mastery) &&
      t.mastery >= 0 &&
      t.mastery <= 4
        ? t.mastery
        : NO_DATA,
    gunMarks:
      s.trustedAverages === true &&
      Number.isSafeInteger(t.gunMarks) &&
      t.gunMarks >= 0 &&
      t.gunMarks <= 3
        ? t.gunMarks
        : NO_DATA,
    // ТТХ открытого теста — предварительные, не официальные.
    specsLabel: preliminary
      ? 'предварительно (открытый тест), не официальные ТТХ'
      : 'официальные данные',
    armorVersion: clean(s.gameVersion, 32) || NO_DATA, // П25CW-QT05 чистка Cf/bidi и кап, как имя/механика
  };
}

// ADD-H3: прогресс Tank Campaigns/Upgrades только из API/реплеев.
// Нет источника — «—», процент не выдумывается.
function campaignProgress(input) {
  const i = obj(input);
  const hasSource = i.source === 'api' || i.source === 'replay';
  // П28MT28-MT02: счётчики кампании ограничены разумным пределом, цель
  // не меньше единицы: 1e308/1 давал процент Infinity как факт.
  const MAX_CAMPAIGN_COUNTER = 1000000000;
  // ZDO03: счётчики кампании целые — дробные честно «—», не процент-факт.
  const current =
    fin(i.current) &&
    Number.isInteger(i.current) &&
    i.current >= 0 &&
    i.current <= MAX_CAMPAIGN_COUNTER
      ? i.current
      : null;
  const target =
    fin(i.target) && Number.isInteger(i.target) && i.target >= 1 && i.target <= MAX_CAMPAIGN_COUNTER
      ? i.target
      : null;
  if (!hasSource || current == null || target == null) {
    return {
      label: NO_DATA,
      percent: NO_DATA,
      note: 'Прогресс Tank Campaigns без источника API/реплея не показывается цифрой.',
    };
  }
  let percent = Math.max(0, Math.round((current / target) * 1000) / 10); // DH2304-AQ9 >100 честно
  // Округление не утверждает 100 до цели и 0 после старта.
  if (current < target && percent >= 100) percent = 99.9;
  if (current > 0 && percent <= 0) percent = 0.1;
  if (!Number.isFinite(percent)) {
    return {
      label: NO_DATA,
      percent: NO_DATA,
      note: 'Прогресс Tank Campaigns без источника API/реплея не показывается цифрой.',
    };
  }
  return {
    label: current + ' / ' + target,
    percent,
    note:
      'Источник: ' +
      (i.source === 'api' ? 'API' : 'реплеи') +
      '.' +
      (current > target ? ' Цель превышена.' : ''),
  };
}

// День выхода: чеклист, а не закрытие. До даты всё предварительное.
function update20Readiness(input) {
  const i = obj(input);
  const today = typeof i.today === 'string' ? i.today : '';
  // Только реальная календарная дата: 2027-02-31 релиз не открывает.
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(today);
  const probe = dm ? new Date(Date.UTC(2000, +dm[2] - 1, +dm[3])) : null;
  if (probe) probe.setUTCFullYear(+dm[1]);
  const calOk =
    probe &&
    probe.getUTCFullYear() === +dm[1] &&
    probe.getUTCMonth() === +dm[2] - 1 &&
    probe.getUTCDate() === +dm[3];
  const released = !!calOk && today >= UPDATE_2_0_DATE;
  return {
    releaseDate: UPDATE_2_0_DATE,
    released,
    status: released
      ? 'нужна проверка на ПК владельца после выхода'
      : 'будущее — день выхода не закрыт',
    checklist: [
      'encyclopedia-refresh после выхода, броня версионируется по версии игры (60+ танков)',
      'Sierra Picada в словаре карт/реплеев',
      'WN8/знаки XI = «—» до доверенных средних',
      'Tank Campaigns прогресс только из API/реплеев, иначе «—»',
      'FPS-лимит/VSync/виджет проверить на ПК владельца; клиент игры не модифицировать',
      'цены/XP сообщества не показывать как официальные',
    ],
  };
}

module.exports = {
  NO_DATA,
  UPDATE_2_0_DATE,
  TIER_XI_TANKS,
  NEW_MAPS,
  isTierXi,
  tierXiImage,
  XI_IMAGE_CAPTION,
  tierXiRow,
  campaignProgress,
  update20Readiness,
};
