'use strict';
// cmdk-palette232.js — командная палитра (Ctrl+K) главного окна.
// Вынесено дословно из inline renderer/index.html 23 Dec 2026: контроль
// качества 01:02 CET, ratchet inlineBytes пробит ростом inline-скриптов
// (1647130 -> 1648200), потолок только вниз — код ужат выносом в модуль,
// а не подъёмом потолка. Грузится обычным script-тегом сразу после
// основного inline-скрипта, порядок и глобалы (S, escHtml,
// runPremiumCommand, noteSwallowedError, IS_WIDGET) те же.
function initPremiumPalette() {
  if (
    typeof IS_WIDGET !== 'undefined' &&
    (IS_WIDGET || (typeof IS_WIDGET_SETTINGS !== 'undefined' && IS_WIDGET_SETTINGS))
  )
    return; // П27GE-WN05: палитра главного окна не открывается в виджете/его настройках (команды там мертвы)
  if (window.__cmdkInitDone) return; // D-R1a-fix defect 1: идемпотентность — повторный вызов (DOMContentLoaded, см. ниже) не должен дублировать слушатели/привязки.
  if (typeof PremiumLook === 'undefined' || !document.getElementById('cmdkOverlay')) return;
  window.__cmdkInitDone = true;
  var ov = document.getElementById('cmdkOverlay'),
    inp = document.getElementById('cmdkInput'),
    list = document.getElementById('cmdkList');
  var sel = 0,
    items = [],
    prevFocus = null;

  // П23BP234 (QC 13:39): язык палитры — язык интерфейса.
  function cmdkLang234() {
    var raw = '';
    try {
      raw = (typeof S !== 'undefined' && S && S.settings && S.settings.language) || '';
    } catch (_e) {
      raw = '';
    }
    var l = String(raw).trim().toLowerCase().split(/[-_]/)[0];
    if (l === 'ua') l = 'uk';
    return l === 'en' || l === 'uk' ? l : 'ru';
  }
  var CMDK_STR234 = {
    ru: {
      none: 'Ничего не найдено.',
      commands: 'Команды',
      search: 'Поиск команды',
      ph: 'Команда… (Ctrl+K — открыть, Esc — закрыть)',
      keys: '↑↓ — выбор, Enter — выполнить, Esc — закрыть.',
    },
    en: {
      none: 'Nothing found.',
      commands: 'Commands',
      search: 'Search commands',
      ph: 'Command… (Ctrl+K to open, Esc to close)',
      keys: '↑↓ to choose, Enter to run, Esc to close.',
    },
    uk: {
      none: 'Нічого не знайдено.',
      commands: 'Команди',
      search: 'Пошук команди',
      ph: 'Команда… (Ctrl+K — відкрити, Esc — закрити)',
      keys: '↑↓ — вибір, Enter — виконати, Esc — закрити.',
    },
  };
  function cmdkApplyLang234() {
    var t = CMDK_STR234[cmdkLang234()];
    ov.setAttribute('aria-label', t.commands);
    list.setAttribute('aria-label', t.commands);
    inp.setAttribute('aria-label', t.search);
    inp.setAttribute('placeholder', t.ph);
    var hintEl = ov.querySelector('.cmdk-modal > .hint');
    if (hintEl) hintEl.textContent = t.keys;
    return t;
  }
  function renderList() {
    cmdkApplyLang234();
    items = PremiumLook.filterCommands(inp.value, !!(S && S.account), cmdkLang234());
    if (sel >= items.length) sel = Math.max(0, items.length - 1);
    // П23CM234 список строится DOM-узлами, не innerHTML: semgrep
    // класс innerhtml не растёт, текст команд — textContent.
    list.replaceChildren();
    if (!items.length) {
      var noneEl = document.createElement('div');
      noneEl.className = 'hint';
      noneEl.setAttribute('aria-hidden', 'true');
      noneEl.textContent = CMDK_STR234[cmdkLang234()].none;
      list.appendChild(noneEl);
    }
    items.forEach(function (c, i) {
      var row = document.createElement('div');
      row.className = 'cmdk-item' + (i === sel ? ' sel' : '');
      row.setAttribute('role', 'option');
      row.setAttribute('tabindex', '-1');
      row.id = 'cmdkOpt-' + i;
      row.setAttribute('aria-selected', String(i === sel));
      row.setAttribute('data-cmd', c.id);
      row.appendChild(document.createTextNode(c.title));
      var hint = document.createElement('span');
      hint.className = 'hint';
      hint.textContent = c.hint;
      row.appendChild(hint);
      list.appendChild(row);
    });
    inp.setAttribute('aria-expanded', items.length ? 'true' : 'false'); // П28OG28-OG07: пустой список не обещает варианты
    if (items.length) inp.setAttribute('aria-activedescendant', 'cmdkOpt-' + sel);
    else {
      inp.removeAttribute('aria-activedescendant');
      if (typeof announceLive === 'function')
        announceLive(CMDK_STR234[cmdkLang234()].none, { dedup: true });
    }
    var selEl = list.querySelector('.cmdk-item.sel');
    if (selEl && selEl.scrollIntoView) selEl.scrollIntoView({ block: 'nearest' }); // DH0929-DS04
    list.querySelectorAll('[data-cmd]').forEach(function (b, idx) {
      b.onclick = function () {
        closePal();
        runPremiumCommand(b.dataset.cmd);
      };
      b.onmouseenter = function () {
        if (sel !== idx) {
          sel = idx;
          updateSel();
        }
      };
    }); // EK02-230 + П29PA29-PA05 hover только выделение, без пересборки списка
  }
  function updateSel() {
    list.querySelectorAll('[data-cmd]').forEach(function (b, idx) {
      var on = idx === sel;
      b.classList.toggle('sel', on);
      b.setAttribute('aria-selected', String(on));
    });
    if (items.length) inp.setAttribute('aria-activedescendant', 'cmdkOpt-' + sel);
    var selEl = list.querySelector('.cmdk-item.sel');
    if (selEl && selEl.scrollIntoView) selEl.scrollIntoView({ block: 'nearest' });
  } // П29PA29-PA05 лёгкий путь выделения палитры
  function openPal() {
    if (ov.classList.contains('hidden'))
      prevFocus =
        document.activeElement; /* П26EA-TT06: повторное открытие не перезаписывает точку возврата своим полем */
    ov.classList.remove('hidden');
    inp.setAttribute('aria-expanded', 'true');
    if (typeof syncModalInertExe === 'function') syncModalInertExe();
    sel = 0;
    renderList();
    setTimeout(function () {
      if (ov.classList.contains('hidden')) return;
      inp.focus();
      inp.select();
    }, 0);
  } // EK07-230
  function closePal() {
    ov.classList.add('hidden');
    inp.setAttribute('aria-expanded', 'false');
    inp.removeAttribute('aria-activedescendant'); /* EK03-230 */
    if (typeof syncModalInertExe === 'function') syncModalInertExe();
    var prevAlive =
      prevFocus && focusRestoreOkVO(prevFocus) ? prevFocus : null; /* ПDH0629D16-WG01 */
    var modal =
      typeof openModalElExe === 'function'
        ? openModalElExe()
        : document.querySelector('#pdConfirm, #a4Modal, .wn-overlay, [aria-modal="true"]');
    var pf = null;
    if (modal && (!prevAlive || (modal.contains && !modal.contains(prevAlive)))) {
      modal.inert = false;
      pf =
        (modal.querySelector
          ? modal.querySelector(
              'h2, h3, button:not([tabindex="-1"]), [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
            )
          : null) || modal;
      if (
        pf.setAttribute &&
        (pf === modal || pf.tagName === 'H2' || pf.tagName === 'H3') &&
        !(pf.getAttribute && pf.getAttribute('tabindex'))
      )
        pf.setAttribute('tabindex', '-1');
    } else if (prevAlive) {
      pf = prevAlive;
    } else {
      pf = document.getElementById('app') || document.querySelector('main, .skip-link');
    }
    if (pf && modal && pf !== modal && !focusRestoreOkVO(pf)) pf = modal;
    if (pf === modal && pf.setAttribute && !(pf.getAttribute && pf.getAttribute('tabindex')))
      pf.setAttribute('tabindex', '-1');
    if (pf && pf.focus) pf.focus(); /* ПDH0629D16-WG01 */
  }
  window.__openCmdk = openPal;
  inp.addEventListener('input', function (e) {
    if (e.isComposing) return;
    sel = 0;
    renderList();
  }); /* DH0859D16-ZQ02: список не перерисовывается посреди IME-композиции */
  inp.addEventListener('compositionend', function () {
    sel = 0;
    renderList();
  }); /* DH0859D16-ZQ02: завершённая композиция ищется один раз */
  inp.addEventListener('keydown', function (e) {
    // ПНЕИЗВ3-230: IME-композиция (CJK, dead keys): Enter подтверждает
    // кандидата, Escape отменяет композицию, стрелки выбирают
    // кандидата — палитра не должна запускать команду/закрываться.
    if (e.isComposing || e.keyCode === 229) return;
    if (e.repeat && (e.key === 'Enter' || e.key === 'Escape')) return; // DH0929-DS08
    if (
      (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) &&
      ['ArrowDown', 'ArrowUp', 'Home', 'End', 'PageDown', 'PageUp'].includes(e.key)
    )
      return; /* П26EH-UP02 */ // DH1554-JS06 модификаторы — редактирование текста
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      sel = Math.min(
        sel + 1,
        Math.max(0, items.length - 1),
      ); /* П24BB-MG11: пустой список не уводит sel в -1 */
      updateSel(); /* П29PA29-PA05 */
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      sel = Math.max(sel - 1, 0);
      updateSel(); /* П29PA29-PA05 */
    } else if (e.key === 'Home' && !inp.value) {
      e.preventDefault();
      sel = 0;
      updateSel();
    } /* DH0859D16-ZQ09: при непустом запросе Home — каретка текста */ /* П29PA29-PA05 */ else if (
      e.key === 'End' &&
      !inp.value
    ) {
      e.preventDefault();
      sel = Math.max(0, items.length - 1);
      updateSel();
    } /* DH0859D16-ZQ09: при непустом запросе End — каретка текста */ /* П29PA29-PA05 */ else if (
      e.key === 'PageDown'
    ) {
      e.preventDefault();
      sel = Math.min(sel + 10, Math.max(0, items.length - 1));
      updateSel();
    } /* П29PA29-PA05 */ /* П26EH-UP02 постраничный шаг listbox */ else if (e.key === 'PageUp') {
      e.preventDefault();
      sel = Math.max(sel - 10, 0);
      updateSel();
    } /* П29PA29-PA05 */ else if (
      e.key === 'Enter' &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey &&
      !e.shiftKey
    ) {
      e.preventDefault();
      if (items[sel]) {
        closePal();
        runPremiumCommand(items[sel].id);
      }
    } /* П26EA-TT04 Enter с модификаторами команду не выполняет */ else if (
      e.key === 'Escape' &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey &&
      !e.shiftKey
    ) {
      e.stopPropagation();
      closePal();
    } // DH0929-DS01: модалка под палитрой не закрывается
  });
  bindOverlayBackdropClose230(ov, closePal); // ПDH0849-WM01
  document.addEventListener('keydown', function (e) {
    if (e.repeat) return; // DH0929-DS08 автоповтор не переключает слои пачкой
    if (
      e.ctrlKey &&
      !e.metaKey &&
      !e.altKey &&
      !e.shiftKey &&
      (e.code === 'KeyK' /* DH1006D16-ZAN06 sweep Win+K системное (Cast), meta не Ctrl */ ||
        e.key === 'k' ||
        e.key === 'K' ||
        e.key === 'л' ||
        e.key === 'Л') /* П26EH-UP02 третья раскладка — по физической клавише */
    ) {
      if (document.getElementById('pdConfirm')) return;
      e.preventDefault(), ov.classList.contains('hidden') ? openPal() : closePal();
    } /* DH0859D16-ZQ07: Ctrl+K не трогает палитру под подтверждением */ // DH0929-DS07/DS08
    else if (
      e.key === 'Escape' &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey &&
      !e.shiftKey &&
      !e.isComposing &&
      e.keyCode !== 229 &&
      !ov.classList.contains('hidden')
    )
      closePal(); /* DH0859D16-ZQ01: Escape отмены композиции палитру не закрывает */
  });
  var kb = document.getElementById('btnCmdk');
  if (kb) kb.onclick = openPal;
}
try {
  initPremiumPalette();
} catch (e) {
  noteSwallowedError(e);
}
// D-R1a-fix defect 1: повторный вызов после deferred premium-look.js застаёт PremiumLook; __cmdkInitDone не даёт двойной привязки.
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', function () {
    try {
      initPremiumPalette();
    } catch (e) {
      noteSwallowedError(e);
    }
  });
} else {
  try {
    initPremiumPalette();
  } catch (e) {
    noteSwallowedError(e);
  }
}

// ---- Premium Look 1.0.0: командная палитра (Ctrl+K) + семантические звуки ----
// Палитра — только обёртка над существующими действиями; новых действий нет.
function runPremiumCommand(id) {
  if (id === 'refresh') {
    var b = document.getElementById('btnRefresh');
    if (b) {
      b.click();
    }
    return;
  }
  if (id === 'new-session') {
    var n = document.getElementById('btnResetSession');
    if (n) {
      n.click();
    } else if (typeof askDestructive === 'function') {
      askDestructive('reset-session')
        .then(function (ok) {
          if (ok && window.blitz)
            window.blitz
              .resetSession()
              .then(function () {
                load();
              })
              .catch(function (e) {
                noteSwallowedError(e);
              });
        })
        .catch(function (e) {
          noteSwallowedError(e);
        });
    }
    return;
  } // ПД: Ctrl+K тоже через подтверждение
  if (id === 'go-main') {
    var t = document.getElementById('tabMain');
    if (t) {
      t.click();
    }
    return;
  }
  if (id === 'go-vehicles') {
    var v = document.getElementById('tabVehicles');
    if (v) {
      v.click();
    }
    return;
  }
  if (id === 'go-session') {
    var s = document.getElementById('tabSession');
    if (s) {
      s.click();
    }
    return;
  }
  if (id === 'go-progress') {
    var pr = document.getElementById('tabProgress');
    if (pr) {
      pr.click();
    }
    return;
  } // П27GE-WN01: паритет web, команда палитры не мертва
  if (id === 'go-games') {
    var gm = document.getElementById('tabGames');
    if (gm) {
      gm.click();
    }
    return;
  } // П27GE-WN01
  if (id === 'settings') {
    var st =
      document.getElementById('btnSettings') || document.getElementById('btnSettingsWelcome');
    if (st) {
      st.click();
    }
    return;
  }
  if (id === 'colorblind') {
    if (window.blitz && S) {
      saveSettingsCaught({ colorblind: !(S.settings && S.settings.colorblind) }).then(() => load());
    }
    return;
  } /* DH2126D16-ZIV01 быстрый тогл той же дорогой с видимым отказом */
  if (id === 'scheme') {
    if (window.blitz && S) {
      const ut = (S.settings && S.settings.uiTheme) || 'premium';
      const csZCI = (S.settings && S.settings.colorScheme) || 'dark';
      const eff =
        ut === 'light'
          ? 'light'
          : ut === 'premium'
            ? csZCI === 'system'
              ? window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches
                ? 'dark'
                : 'light'
              : csZCI === 'light'
                ? 'light'
                : 'dark'
            : 'dark';
      saveSettingsCaught(schemeSettingsFor(eff === 'light' ? 'dark' : 'light')).then(() => load());
    }
    return;
  } /* DH2126D16-ZIV01 */ /* DH1206D16-ZCI02 фактическая схема system, не сырой colorScheme */ // ПК2-230: toggle в обе стороны, тема сохраняется
  if (id === 'copy-nick') {
    if (S && S.account) {
      if (typeof copyNickToClipboard === 'function') copyNickToClipboard(S.account.nickname, null);
      else if (typeof copyNick === 'function') copyNick(S.account.nickname, null);
    }
    return;
  }
  if (id === 'export-png') {
    var e = document.getElementById('btnExportPng');
    if (e) {
      e.click();
    } else if (typeof exportPngCard === 'function') {
      var sayPng232 = function (t) {
        if (typeof showGenericToast === 'function') showGenericToast(t, 5000);
        else if (typeof announceLive === 'function') announceLive(t);
      };
      sayPng232('Готовлю картинку…');
      Promise.resolve()
        .then(function () {
          return exportPngCard();
        })
        .then(function (r) {
          sayPng232(
            r && r.ok
              ? 'Картинка сохранена: ' +
                  (r.path || 'PNG') +
                  (r.warning ? ' Внимание: ' + r.warning + '.' : '')
              : r && r.reason === 'cancelled'
                ? 'Отменено.'
                : (r && r.message) || 'Не удалось сохранить.',
          );
        })
        .catch(function (err) {
          sayPng232('Не удалось сохранить: ' + ((err && err.message) || 'ошибка'));
        }); /* П23CMDK232 экспорт с чужих вкладок называет исход тостом, как кнопка строкой состояния */
    } else if (typeof showGenericToast === 'function') {
      showGenericToast('Экспорт PNG сейчас недоступен.', 4000);
    }
    return;
  }
  if (id === 'whats-new') {
    var w =
      document.getElementById('btnWhatsNewMain') || document.getElementById('btnWhatsNewWelcome');
    if (w) {
      w.click();
    }
    return;
  }
  if (id === 'search') {
    var focusSearch232 = function () {
      var f = document.getElementById('inNickMain') || document.getElementById('inNick');
      if (f) {
        f.focus();
        f.scrollIntoView({ block: 'center' });
        return true;
      }
      return false;
    };
    if (focusSearch232()) {
      if (window.__cmdkSearchWait234) {
        clearInterval(window.__cmdkSearchWait234);
        window.__cmdkSearchWait234 = null;
      }
      return;
    }
    var tab232 = document.getElementById('tabMain');
    if (tab232)
      tab232.click(); /* П23CMDK232 поле поиска только на вкладке «Статистика»: с чужих вкладок команда переходит туда и ждёт поле, а не умирает молча */
    // ПAY234 (QC 09:54): общая ручка ожидания — повторная команда
    // гасит прежний интервал, а не плодит параллельные со стопкой
    // одинаковых предупреждений; предупреждение ровно одно.
    if (window.__cmdkSearchWait234) clearInterval(window.__cmdkSearchWait234);
    var tries232 = 0;
    var iv232 = setInterval(function () {
      if (focusSearch232()) {
        clearInterval(iv232);
        if (window.__cmdkSearchWait234 === iv232) window.__cmdkSearchWait234 = null;
      } else if (++tries232 > 40) {
        clearInterval(iv232);
        if (window.__cmdkSearchWait234 === iv232) window.__cmdkSearchWait234 = null;
        if (typeof showGenericToast === 'function')
          showGenericToast(
            'Поле поиска игрока не появилось — откройте вкладку «Статистика».',
            4000,
          );
      }
    }, 50);
    window.__cmdkSearchWait234 = iv232;
    return;
  }
}
