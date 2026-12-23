// Blitz Stats — раздел А4, ядро 5 (распил порция 4, финальная):
// п.63 тур первого запуска и п.64 бета-канал sticky дословно из
// section-a4.js. В section-a4-core4.js (542) блок не влезал:
// 542+62+экспорт >600, уведомления (48) родителя до ≤600 не
// доводили (649-48=601) — поэтому отдельное ядро. API прежний —
// реэкспорт из section-a4.js (===), хаос/IPC-реестр
// (subject-first) и остальной А4 — в section-a4.js.

// ---------- п.63: тур первого запуска (свой лёгкий, без Driver.js) ----------
const TOUR_STEPS = [
  {
    id: 'stats',
    title: 'Статистика',
    text: 'Винрейт, урон и точность по периодам. Цифры — только официальные.',
  },
  {
    id: 'session',
    title: 'Сессия',
    text: 'Бои с момента запуска: винрейт сессии, танки, серия побед.',
  },
  { id: 'vehicles', title: 'Техника', text: 'Топ танков, знаки классности и сравнение лоб в лоб.' },
  {
    id: 'widget',
    title: 'Виджет',
    text: 'Компактная плашка поверх игры: горячая клавиша в настройках.',
  },
  {
    id: 'settings',
    title: 'Настройки',
    text: 'Ключ, автозапуск, бета-канал, экспорт настроек и справка.',
  },
];
// ПLN5-230: экспорт не мутируется снаружи (шаг и массив заморожены).
for (const step of TOUR_STEPS) Object.freeze(step);
Object.freeze(TOUR_STEPS);
function safeGet5(obj, key) {
  try {
    return obj ? obj[key] : undefined;
  } catch {
    return undefined; // бросающий getter настроек — поле отсутствует
  }
}
function tourShouldShow(settings) {
  const s = settings || {};
  // ПDJ4-230: tourDone:'true' из импорта — тур пройден, не заново.
  const done = (v) =>
    v === true ||
    (typeof v === 'number' && v > 0) || // KF20: 2 — тоже пройден
    (typeof v === 'string' &&
      ['true', '1', 'yes', 'on', 'done', 'completed', 'finished'].includes(v.trim().toLowerCase()));
  return !done(safeGet5(s, 'tourDone')) && !done(safeGet5(s, 'widgetOnboarded'));
}

// ---------- п.64: бета-канал sticky ----------
// Грабли: (1) нет beta.yml — updater молча падает на latest.yml: клиент
// обязан знать свой канал и не считать stable-ответ «обновлений нет»
// доказательством; (2) каскад beta->stable теряет трек: выбор хранится
// явно (betaChannelChoice), а установленная prerelease-версия без явного
// выбора остаётся на beta.
// KF21/KF22: legacy-формы флага канала из импорта ('true'/1/'beta').
function betaFlag(v) {
  return (
    v === true ||
    // ПLN6-230: число >0 — как tourDone:2 (KF20), не только 1.
    (typeof v === 'number' && v > 0) ||
    (typeof v === 'string' && ['true', '1', 'yes', 'on', 'beta'].includes(v.trim().toLowerCase()))
  );
}
// QC 23 Dec 01:54: beta.yml в канале не публикуется (галочка в
// настройках отключена с той же причиной) — legacy-флаг или импорт
// настроек не вправе увести клиент на отсутствующий манифест и
// остановить стабильные обновления: эффективный канал честно
// откатывается на stable, сырой выбор в store не стирается и снова
// подействует в сборке, где манифест опубликован и галочка включена.
const BETA_MANIFEST_PUBLISHED = false;
function effectiveBetaChannel(settings, appVersion, betaPublished = BETA_MANIFEST_PUBLISHED) {
  if (!betaPublished) return false;
  const s = settings || {};
  // ПDJ4-230: регистр/пробелы выбора канала не теряют beta.
  const choiceRaw = safeGet5(s, 'betaChannelChoice');
  const choice = typeof choiceRaw === 'string' ? choiceRaw.trim().toLowerCase() : '';
  if (choice === 'beta' || betaFlag(choiceRaw)) return true;
  // П25CW-QS03: явный stable любой формой импорта (false/0/'false'/
  // 'no'/'off') старше legacy-флага и липкости prerelease.
  if (
    choice === 'stable' ||
    choiceRaw === false ||
    choiceRaw === 0 ||
    ['false', 'no', 'off', '0'].includes(choice)
  )
    return false;
  if (betaFlag(safeGet5(s, 'betaChannel'))) return true;
  // HB08-230: пустой prerelease '2.3.0-' — не beta; нужен непустой тег.
  // ПLN6-230: только форма semver x.y.z-tag: 'unknown-build' и дата
  // '2026-12-13' канал beta не включают.
  if (
    typeof appVersion === 'string' &&
    /^v?\d+\.\d+\.\d+-[0-9A-Za-z]/.test(appVersion.trim().split('+')[0])
  )
    return true;
  return false;
}
function betaChannelFileName(beta, platform, arch) {
  const base = betaFlag(beta) ? 'beta' : 'latest'; // KF22: 'false' — stable
  // ПА4-ВАЛ230: arch без значения/мусор не даёт beta-linux-undefined.yml.
  // HB08-230: регистр platform/arch не теряет суффикс канала.
  const plat = typeof platform === 'string' ? platform.trim().toLowerCase() : '';
  const archNorm = typeof arch === 'string' ? arch.trim().toLowerCase() : arch;
  const linuxArch = [
    'arm64',
    'armv7l',
    'arm',
    'ia32',
    'ppc64',
    's390x',
    'riscv64',
    'loong64',
    'mips64el',
  ].includes(archNorm)
    ? '-' + archNorm
    : ''; // ПDH1306D16-ZDC06 формула electron-updater: linux не-x64 всегда с суффиксом архитектуры
  const isMac = ['darwin', 'mac', 'macos', 'osx'].includes(plat); // KF22
  const suffix = plat === 'linux' ? '-linux' + linuxArch : isMac ? '-mac' : '';
  return base + suffix + '.yml';
}

module.exports = {
  TOUR_STEPS,
  tourShouldShow,
  effectiveBetaChannel,
  betaChannelFileName,
};
