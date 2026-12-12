// widget-countup.js — вынесено из widget-layout.js (ratchet ≤600):
// пресеты раскладки (builder поверх defaultLayout/rowsWith) и CountUp/
// skeleton (зеркало в рендерере). API widget-layout не меняется:
// он реэкспортирует всё отсюда.
'use strict';

function buildPresets(defaultLayout, rowsWith) {
  // Пресеты — готовые раскладки одной кнопкой. Применяются сразу; ручные
  // настройки после пресета — обычные настройки, пресет ничего не держит
  // (активный пресет определяется точным совпадением, см. matchPreset).
  // «Стрим» НЕ скрывает виджет от захвата экрана — это отдельная галочка
  // в настройках, пресет её честно не трогает.
  return [
    {
      id: 'standard',
      label: 'Обычный набор',
      hint: 'Как при установке: бои, ср. урон, винрейт',
      layout: defaultLayout(),
    },
    {
      id: 'compact',
      label: 'Компактный набор',
      hint: 'Минимум места: винрейт и ср. урон, масштаб 80%',
      layout: Object.assign(defaultLayout(), {
        view: 'mini',
        widgetScale: 0.8,
        widgetRows: rowsWith(['damage', 'winrate']),
        widgetShowSession: false,
        widgetGoalShow: false,
        widgetSparkline: false,
      }),
    },
    {
      id: 'session',
      label: 'Сессионный набор',
      hint: 'Текущая сессия: бои, урон, винрейт, серия, тренд и цель дня',
      layout: Object.assign(defaultLayout(), {
        view: 'session',
        widgetRows: rowsWith(['battles', 'damage', 'winrate', 'streak']),
      }),
    },
    {
      id: 'stream',
      label: 'Набор для стрима',
      hint: 'Крупно и читаемо на записи: масштаб 130%, непрозрачный фон',
      layout: Object.assign(defaultLayout(), {
        view: 'main',
        widgetScale: 1.3,
        widgetFontFamily: 'manrope',
        widgetOpacity: 1,
        widgetAccent: 'blue',
        widgetRows: rowsWith(['battles', 'damage', 'winrate', 'survival', 'accuracy', 'frags']),
      }),
    },
    {
      id: 'minimum',
      label: 'Минимальный набор',
      hint: 'Только винрейт и ср. урон иконками',
      layout: Object.assign(defaultLayout(), {
        view: 'mini',
        widgetScale: 0.75,
        widgetIcons: true,
        widgetRows: rowsWith(['damage', 'winrate']),
        widgetShowSession: false,
        widgetGoalShow: false,
        widgetSparkline: false,
        widgetHoverDim: true,
        widgetHoverDimLevel: 0.6,
      }),
    },
  ];
}

// ---------- CountUp (зеркало в рендерере) ----------
// Анимируем только чисто числовые значения вида «61,95%», «1 841»,
// «1,23». Серия «В3», время «2:34», «—» не анимируются. Финальное
// значение — всегда точная исходная строка, промежуточные — только
// по пути от старого значения к новому, без выдуманных цифр за
// пределами отрезка.
function parseCountValue(text) {
  if (typeof text !== 'string') return null;
  const m = text.match(/^(\d{1,3}(?:[  ]\d{3})+|\d+)(?:,(\d+))?(%)?$/);
  if (!m) return null;
  const intPart = m[1].replace(/[  ]/g, '');
  const decimals = m[2] ? m[2].length : 0;
  const value = Number(intPart + (m[2] ? '.' + m[2] : ''));
  if (!Number.isFinite(value)) return null;
  return { value: value, decimals: decimals, suffix: m[3] || '' };
}
function formatCountValue(value, decimals, suffix) {
  // ПВИД2-229: невозможное — «—», а не «NaN,undefined%»; decimals вне
  // 0..100 не бросает RangeError из toFixed.
  // ПФАЗ230: |value| >= 1e21 toFixed отдаёт экспоненту без точки —
  // выходило «1e+308,undefined»; такое значение счётчиком не является.
  if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) >= 1e21) return '—';
  const v = value;
  let dec =
    typeof decimals === 'number' && Number.isSafeInteger(decimals) && decimals >= 0 ? decimals : 0;
  dec = Math.min(100, dec);
  const fixed = v.toFixed(dec);
  const parts = fixed.split('.');
  const grouped = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  // Суффикс счётчика — только '%' (parseCountValue другого не даёт);
  // мусорный суффикс не эхоится в UI.
  return grouped + (dec ? ',' + (parts[1] || '') : '') + (suffix === '%' ? '%' : '');
}
// t: 0..1. При t>=1 возвращает ТОЧНУЮ финальную строку finalText.
function countUpText(fromText, toText, t) {
  const from = parseCountValue(fromText);
  const to = parseCountValue(toText);
  if (!from || !to || from.suffix !== to.suffix || from.decimals !== to.decimals) return toText;
  if (!(t < 1)) return toText;
  if (t <= 0) return fromText;
  const eased = 1 - (1 - t) ** 3;
  const value = from.value + (to.value - from.value) * eased;
  return formatCountValue(value, to.decimals, to.suffix);
}
function shouldCountUp(opts) {
  const o = opts || {};
  if (o.enabled === false) return false;
  if (o.reducedMotion) return false;
  if (o.settingsPreview) return false;
  if (!o.fromText || o.fromText === o.toText) return false;
  const from = parseCountValue(o.fromText);
  const to = parseCountValue(o.toText);
  return !!from && !!to && from.suffix === to.suffix && from.decimals === to.decimals;
}

// Skeleton — только честная загрузка: аккаунт выбран, карьеры ещё нет,
// идёт запрос (или ещё не было ни успешных данных, ни ошибки). Пустая
// сессия «Ожидание боёв...» skeleton-ом НЕ заменяется: там данные уже
// есть, боёв просто не было.
function shouldShowSkeleton(opts) {
  const o = opts || {};
  if (!o.hasAccount || o.hasCareer) return false;
  if (o.loading) return true;
  return !o.hasGoodData && !o.hasError;
}

module.exports = {
  buildPresets,
  parseCountValue,
  formatCountValue,
  countUpText,
  shouldCountUp,
  shouldShowSkeleton,
};
