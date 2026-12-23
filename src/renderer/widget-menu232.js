'use strict';
/* widget-menu232.js — обработчики пунктов меню виджета с честным
 * отказом (P2 контроля качества 23 Dec 2026 02:05 CET): перенос на
 * следующий дисплей при одном мониторе молча ничего не делал, отказ
 * сброса сессии писался в сообщение главного окна и в виджете был
 * невидим, отказ открытия настроек глотался. Теперь отказ
 * называется прямо в пункте меню, как копирование статистики, и
 * объявляется диктору; меню успело закрыться (долгий диалог
 * подтверждения) — видимый тост в виджете. Грузится обычным
 * script-тегом сразу после основного inline-скрипта, глобалы
 * (closeWidgetMenu, announceLive, showGenericToast,
 * noteSwallowedError, wMenuOpen, wMenuGen) те же. */
function wMenuSay232(item, msg) {
  if (!item?.isConnected || (typeof wMenuOpen !== 'undefined' && !wMenuOpen)) {
    // Меню уже закрыто: причина обязана остаться видимой в виджете.
    if (typeof showGenericToast === 'function') showGenericToast(msg + '.');
    else if (typeof announceLive === 'function') announceLive(msg, { assertive: true });
    return;
  }
  const check = document.createElement('span');
  check.className = 'w-menu-check';
  item.replaceChildren(check, msg);
  if (typeof announceLive === 'function') announceLive(msg, { assertive: true });
  const gen = typeof wMenuGen !== 'undefined' ? wMenuGen : 0;
  setTimeout(() => {
    if (typeof wMenuOpen !== 'undefined' && wMenuOpen && gen === wMenuGen) {
      closeWidgetMenu();
    }
  }, 2600);
}

async function wMenuNextDisplay232(item) {
  let ok = false;
  try {
    ok = await window.blitz.moveWidgetNextDisplay();
  } catch (e) {
    noteSwallowedError(e);
  }
  if (ok === true) {
    closeWidgetMenu();
    return true;
  }
  wMenuSay232(item, 'Перенести не удалось: дисплей один или виджет занят');
  return false;
}

async function wMenuReset232(item) {
  let r = null;
  try {
    r = await window.blitz.resetSession();
  } catch (e) {
    wMenuSay232(item, 'Не удалось сбросить сессию: ' + (e?.message || 'ошибка'));
    return false;
  }
  if (r?.ok) {
    closeWidgetMenu();
    return true;
  }
  if (r?.reason === 'cancelled') {
    // Отмена подтверждения — выбор покупателя, не ошибка.
    closeWidgetMenu();
    if (typeof announceLive === 'function') announceLive('Сброс сессии отменён.');
    return false;
  }
  wMenuSay232(item, 'Не удалось сбросить сессию: ' + (r?.message || 'неизвестная ошибка'));
  return false;
}

async function wMenuSettings232(item) {
  let ok = false;
  try {
    ok = window.blitz.openWidgetSettings ? await window.blitz.openWidgetSettings() : false;
  } catch (e) {
    noteSwallowedError(e);
  }
  if (ok === true) {
    if (item) closeWidgetMenu();
    return true;
  }
  if (item) wMenuSay232(item, 'Не удалось открыть настройки виджета');
  else if (typeof showGenericToast === 'function') {
    showGenericToast('Не удалось открыть настройки виджета.');
  }
  return false;
}

globalThis.WMenu232 = {
  nextDisplay: wMenuNextDisplay232,
  reset: wMenuReset232,
  settings: wMenuSettings232,
  say: wMenuSay232,
};
