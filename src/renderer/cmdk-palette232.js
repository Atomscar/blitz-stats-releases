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
  function renderList() {
    items = PremiumLook.filterCommands(inp.value, !!(S && S.account));
    if (sel >= items.length) sel = Math.max(0, items.length - 1);
    list.innerHTML =
      items
        .map(function (c, i) {
          return (
            '<div class="cmdk-item' +
            (i === sel ? ' sel' : '') +
            '" role="option" tabindex="-1" id="cmdkOpt-' +
            i +
            '" aria-selected="' +
            (i === sel) +
            '" data-cmd="' +
            escHtml(c.id) +
            '">' +
            escHtml(c.title) +
            '<span class="hint">' +
            escHtml(c.hint) +
            '</span></div>'
          );
        })
        .join('') || '<div class="hint" aria-hidden="true">Ничего не найдено.</div>'; // П28OG28-OG07: статус не внутри listbox, объявляет liveRoot ниже
    inp.setAttribute('aria-expanded', items.length ? 'true' : 'false'); // П28OG28-OG07: пустой список не обещает варианты
    if (items.length) inp.setAttribute('aria-activedescendant', 'cmdkOpt-' + sel);
    else {
      inp.removeAttribute('aria-activedescendant');
      if (typeof announceLive === 'function') announceLive('Ничего не найдено.', { dedup: true });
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
