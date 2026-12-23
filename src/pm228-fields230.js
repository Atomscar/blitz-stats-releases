// pm228-fields230.js — распил pm228-core.js под baseline 2.3.4
// (заморозка 23 Dec 2026): белый список полей импорта настроек
// дословно из pm228-core.js, API родителя прежний (реэкспорт ===).
// ---------- 07:26 (а): импорт настроек — белый список ---------- Consent-переключатели файл не меняет никогда (канал, автозапуск, отчёты, GPU, детект/OCR/Discord/ИИ, click-through, онбординг — только руками в UI); остальное — валидация save-settings, мусор в честном skipped.
const CONSENT_FIELDS = Object.freeze(
  (
    'betaChannel betaChannelChoice autostart autostartPath autostartExplicitOffAt ' +
    'errorReporting analyticsOptIn gpuSafeMode autoDetectGame autoSessionOnGameLaunch ' +
    'ocrResultPopup replayWatch discordEnabled speechEnabled aiEnabled widgetClickThrough ' +
    'ollama aiProvider discordClientId replayDir ' + // П25CF-OX06 провайдер/клиент/папка — только руками, как ollama в web
    // П27FE-VX02 (остаток ПDH2114OX06): OBS-оверлей слушает локальный HTTP-сервер…
    'obsOverlayEnabled widgetContentProtection onboardingDone tourDone crashDumpConsent'
  ) // ПDH0306D16-UD01 false применяется, true только вручную
    .split(' '),
); // ПDO12-230
const BOOL_FIELDS = (
  'notifyAfterBattle battlePopups popupModel popupAdvice confetti colorblind ' +
  'animatedBg widgetShowSession widgetShowTank widgetLocked widgetIcons widgetTiltFree ' +
  'widgetOnboarded widgetAutoPhase widgetDocked widgetCoarsePointer widgetAutoShow widgetAutoHide widgetPulse ' +
  'widgetAiAdvice widgetTiltWarning widgetAutoCompact widgetSnapEdges widgetGoalShow ' +
  // П24BB-MF01: guard-флаги одноразовых миграций едут в экспорте и обязаны возвращаться импортом…
  'dedupeMigrated228 widgetAutoPhaseMigrated228 widgetSizeControlsMigratedPv228 ' +
  'widgetOnboardMigrated230 widgetShowTankRepaired226 themeRemapMigrated227 ' +
  'refreshIntervalMigratedTo1s227 closeBehaviorMigratedToExit227 ' + // П25BN-NS08
  'achNamesMigrated222 masteryTailMigrated224 tailMigrated221 ' + // П26EI-UT04/ZA03 guard хвостов
  'widgetSparkline widgetCountUp notifyUpdate minimizeToTray updateDeferDuringGame updateMeteredConnection diagnosticsEnabled soundQuietHours'
) /* П26EF-UL01/UL03 */ // DH1024-EO01: обычные предпочтения roundtrip экспорт→импорт
  .split(' ');
const ENUM_FIELDS = {
  theme: (
    'battle metal sunset classic emblem dawn_battle winter_battle desert_battle ' +
    'night_city_ruins hangar forest_fog night_explosions coast_battle thunderstorm ' +
    'mountain_sunset city_day autumn_forest swamp_fog steppe industrial river_bridge ' +
    'snow_mountains airfield castle_ruins aurora'
  ).split(' '),
  uiTheme: ['premium', 'military', 'neon', 'light', 'emerald', 'ice'],
  prevDarkUiTheme: ['premium', 'military', 'neon', 'emerald', 'ice'], // П23BN-FU05
  widgetFontFamily: ['default', 'onest', 'manrope', 'jetbrains', 'russo'], // П23BN-FU08+П28NV28-NV10 inter канонизируется в default ниже, в FONT_FAMILIES его нет
  accent: ['orange', 'blue', 'green', 'purple', 'red'],
  widgetAccent: ['', 'orange', 'blue', 'green', 'purple', 'red'],
  widgetPalette: ['', 'premium', 'military', 'neon', 'light', 'emerald', 'ice', 'custom'], // AJ6 + DH1549-JP05
  uiStyle: ['classic', 'rounded', 'strict'],
  colorScheme: ['dark', 'light', 'system'],
  bgFxVariant: ['off', 'sparks', 'fire', 'smoke', 'snow', 'rain', 'aurora'],
  widgetSize: ['compact', 'medium', 'wide'],
  widgetFontSize: ['small', 'medium', 'large'], // ПJ-ИМПОРТ230: после миграции размера сворачиваются в widgetScale (см. конец sanitize)
  widgetBg: ['dark', 'transparent', 'tank'],
  popupTemplate: ['always', 'win', 'record', 'streak', 'off'],
  popupPosition: ['bottom-right', 'bottom-left', 'top-right', 'top-left', 'widget-display'],
  soundTheme: ['off', 'classic', 'soft', 'arcade'],
  language: ['ru', 'en', 'uk'],
  closeBehavior: ['tray', 'exit', 'ask'],
}; // MAXE-01-230: sessionModes без потребителя удалён из ENUM импорта
// ПJ-ИМПОРТ230: удалённые управления (ПЧ-дубли) импортом не воскресают и не числятся applied — честный skipped.
const DEAD_IMPORT_FIELDS = ['popupPreset', 'widgetHoverDimLevel', 'widgetHoverDim', 'sessionModes']; // MAXE-01-230: зомби-настройка без UI/потребителя — честный skipped, не applied
const INT_RANGE_FIELDS = new Set([
  'sessionAutoResetHour',
  'popupDurationSec',
  'soundVolume',
  'soundQuietFrom',
  'soundQuietTo',
  'widgetGridCell',
]); /* П26EF-UL01 + П28JD-ZN05 точка сетки — целое */ // CB06-230
const RANGE_FIELDS = {
  widgetOpacity: [0, 1],
  widgetStatsOpacity: [0, 1],
  speechRate: [0.5, 2],
  uiZoom: [0.5, 2], // П27GW-WZ03: масштаб интерфейса едет в экспорте/импорте, как тема и акцент
  popupDurationSec: [0, 15], // DH0844-CL04: эффективный максимум попапа 15 (popup-card), не 120
  widgetScale: [0.9, 2], // HH01-230: пол 90% как загрузка и web-импорт
  widgetTextScale: [0.8, 1.4],
  sessionAutoResetHour: [0, 23],
  soundVolume: [0, 100], // CB06-230: импорт переносит громкость с темой
  soundQuietFrom: [0, 23] /* П26EF-UL01 */,
  soundQuietTo: [0, 23],
  widgetGridCell: [0, 8], // П28JD-ZN05 правило getState: целое 0–8 или null
};
const TEXT_FIELDS = {
  aiModel: 128,
  widgetDisplay: 64,
}; // DH1114-FL02
const IMPORT_REFRESH_INTERVALS = [0, 1000, 5000, 30000, 60000, 120000, 300000]; // П25CU-QN02 ручной режим 0 — законный выбор UI/миграции
module.exports = {
  CONSENT_FIELDS,
  BOOL_FIELDS,
  ENUM_FIELDS,
  DEAD_IMPORT_FIELDS,
  INT_RANGE_FIELDS,
  RANGE_FIELDS,
  TEXT_FIELDS,
  IMPORT_REFRESH_INTERVALS,
};
