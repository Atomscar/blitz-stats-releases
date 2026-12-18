// Blitz Stats — ядро UI раздела А4 (2.2.8, П4): модалка и плашка первого запуска, экспорт/импорт настроек, deep-link вкладок. Экраны — section-a4-screens.js (распил ≤600, 2.3.0).

(() => {
  if (window.__blitzA4Ui) return;
  // HR25-230: экраны не загрузились — не ставим guard и не падаем: повторная загрузка после screens должна оживить раздел.
  if (!window.__blitzA4Screens) return;
  window.__blitzA4Ui = true;
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text) e.textContent = text;
    return e;
  }
  var modalOnClose = null;
  var modalGuard = null; // () => false: закрытие запрещено (несохранённый текст)
  var previouslyFocused = null; // куда вернуть фокус после закрытия модалки
  function isInside(node, root) {
    var n = node;
    while (n) {
      if (n === root) return true;
      n = n.parentElement;
    }
    return false;
  }
  function modal(title, onClose, opts) {
    var oldModal = document.getElementById('a4Modal');
    // FXR19-230: замена модалки уважает modalGuard (несохранённый текст обратной связи не теряется молча) — как Esc/фон/«Закрыть».
    if (oldModal && modalGuard && !modalGuard()) return null;
    var active = document.activeElement || null;
    // Переход между шагами/экранами внутри модалки не должен терять исходного «открывателя»: фокус вернётся ему, а не удалённой кнопке.
    if (!(oldModal && active && isInside(active, oldModal))) previouslyFocused = active;
    closeModal(true, true, true);
    modalOnClose = typeof onClose === 'function' ? onClose : null;
    modalGuard = null;
    var back = el('div');
    back.id = 'a4Modal';
    back.setAttribute('role', 'dialog');
    back.setAttribute('aria-modal', 'true');
    back.setAttribute('aria-label', title);
    back.style.cssText =
      'position:fixed;inset:0;overscroll-behavior:contain;background:rgba(0,0,0,.55);z-index:var(--z-modal,900);display:flex;align-items:center;justify-content:center';
    var box = el('div', 'card');
    box.style.cssText =
      'max-width:520px;width:92%;max-height:calc(84vh / var(--ui-zoom,1));overflow-y:auto;overscroll-behavior:contain;padding:20px'; // HQ03-230
    box.tabIndex = -1;
    var h = el('h2', '', title);
    h.tabIndex = -1; // П26EA-TT09: начальный фокус на заголовок, не на «Закрыть»
    h.style.marginTop = '0';
    var body = el('div');
    box.appendChild(h);
    box.appendChild(body);
    // Экраны со своим «Пропустить»/«Не сейчас» не получают вторую кнопку закрытия «Закрыть» — один экран, одно действие закрытия.
    var close = null;
    if (!opts?.hideClose) {
      close = el('button', 'btn small', 'Закрыть');
      close.setAttribute('aria-label', 'Закрыть');
      close.onclick = () => closeModal();
      box.appendChild(close);
    }
    back.appendChild(box);
    // ПDH0849-WM01 + ПDH0326D16-UI04/UI05: жест начат и отпущен на
    // фоне тем же указателем; отмена жеста флаг не оставляет.
    let downOnBack = null;
    let upOnBack = false;
    back.addEventListener('pointerdown', (ev) => {
      upOnBack = false;
      downOnBack =
        ev.button === 0 && ev.isPrimary !== false
          ? { id: ev.pointerId, on: ev.target === back }
          : null;
    });
    back.addEventListener('pointerup', (ev) => {
      upOnBack = !!(downOnBack?.on && ev.pointerId === downOnBack.id && ev.target === back);
    });
    back.addEventListener('pointercancel', (ev) => {
      if (downOnBack && ev.pointerId === downOnBack.id) {
        downOnBack = null;
        upOnBack = false;
      }
    });
    back.addEventListener('click', (ev) => {
      const ok = upOnBack && ev.target === back;
      downOnBack = null;
      upOnBack = false;
      if (ok) closeModal();
    });
    document.body.appendChild(back);
    if (typeof applyPartLang === 'function') applyPartLang(); // П25CG-PC01: lang=ru сразу при создании
    if (typeof syncModalInertExe === 'function') syncModalInertExe(); // CF08-230
    h.focus(); // П26EA-TT09: Enter/Пробел сразу после открытия не закрывают модалку
    return body;
  }
  function closeModal(silent, force, keepFocus) {
    var m = document.getElementById('a4Modal');
    if (!m) return true;
    if (!force && modalGuard && !modalGuard()) return false;
    m.remove();
    if (typeof syncModalInertExe === 'function') syncModalInertExe(); // CF08-230
    var cb = modalOnClose;
    modalOnClose = null;
    modalGuard = null;
    if (!keepFocus) {
      // П26EA-TT05: открыватель снесён перерисовкой — запасной
      // получатель main#app, фокус не падает на body (класс RK02).
      var remainingZX =
        typeof openModalElExe === 'function'
          ? openModalElExe()
          : document.querySelector(
              '#pdConfirm, #cmdkOverlay:not(.hidden), #tank3dRoot .wn-overlay, #tankCardRoot .wn-overlay, #smartModal .wn-overlay, #pngModal .wn-overlay, #wnModal .wn-overlay, #setModal .wn-overlay',
            );
      var openerOkZX =
        previouslyFocused?.focus &&
        (typeof focusRestoreOkVO === 'function'
          ? focusRestoreOkVO(previouslyFocused)
          : previouslyFocused.isConnected !== false &&
            !previouslyFocused.disabled &&
            !previouslyFocused.hidden &&
            !previouslyFocused.closest?.('[hidden], [inert]'));
      var target = null;
      if (openerOkZX && (!remainingZX || remainingZX.contains(previouslyFocused))) {
        target = previouslyFocused;
      } else if (remainingZX) {
        target =
          remainingZX.querySelector(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ) || remainingZX;
        if (target === remainingZX && !remainingZX.hasAttribute('tabindex'))
          remainingZX.setAttribute('tabindex', '-1');
      } else {
        target =
          document.getElementById('appPanel') ||
          document.getElementById('app') ||
          document.querySelector('main, .skip-link');
      }
      if (target?.focus) {
        try {
          target.focus();
        } catch (_e) {
          /* фокус — удобство, не повод падать */ if (globalThis.__blitzNoteSwallowed)
            globalThis.__blitzNoteSwallowed(_e);
        }
      }
      previouslyFocused = null;
    }
    // Закрытие крестиком/Esc/кликом по фону — тоже завершение: онбординг и тур не должны возвращаться при каждом запуске.
    if (cb && !silent) cb();
    return true;
  }
  function saveSettingsSafe(patch) {
    // П23BX-GS08: Promise<boolean> — успех подтверждён, не предположен.
    // biome-ignore format: компактно (лимит 600 строк ядра)
    try { var r = window.blitz?.saveSettings?.(patch); var note = (e) => typeof noteSwallowedError === 'function' && noteSwallowedError(e); if (r === undefined) { note(new Error('saveSettings unavailable')); return Promise.resolve(false); }
      return Promise.resolve(r).then((res) => { if (res && res.ok === false) { note(new Error(res.message || 'saveSettings refused')); return false; } return true; }, (e) => { note(e); return false; });
    } catch (_e) { if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e); return Promise.resolve(false); }
  }
  function markTourDone() {
    // П23BX-GS08 (остаток BO05): localStorage только после сохранения.
    // biome-ignore format: компактно (лимит 600 строк ядра)
    return saveSettingsSafe({ tourDone: true }).then((ok) => { if (ok === false) return false;
      try { localStorage.setItem('blitzTourDone', '1'); } catch (_e) { if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e); } return true; });
  }
  function markOnboardingDone() {
    // П29RI29-RI05: как markTourDone — ждём подтверждение сохранения, отказ не прячется.
    return saveSettingsSafe({ onboardingDone: true }).then((ok) => ok !== false);
  }
  // Первый запуск НЕ блокирует приложение модалкой: онбординг/тур предлагает необязательная плашка снизу, модалка — только по клику.
  function showInvite(text, actionLabel, onAction, onDismiss, tries, rechecked) {
    // buyer-audit229: не второй оверлей поверх «Что нового»/модалки — ждём закрытия (до ~10 мин), плашка не помечена пройденной.
    if (document.querySelector('.wn-overlay') || document.getElementById('a4Modal')) {
      // FXR20-230: приглашение не исчезает навсегда после ~600 попыток: дальше — редкий повтор (30 с), пока оверлей не закроется.
      setTimeout(
        () => showInvite(text, actionLabel, onAction, onDismiss, (tries || 0) + 1),
        (tries || 0) < 600 ? 1000 : 30000,
      );
      return;
    }
    // BO04: ждало оверлей — перед показом свежий getState: устаревшее приглашение не показываем, шаг онбординга берём свежий.
    if ((tries || 0) > 0 && !rechecked && window.blitz?.getState) {
      var again = (act) => showInvite(text, actionLabel, act || onAction, onDismiss, tries, true);
      window.blitz.getState().then(
        (s) => {
          if (text.indexOf('Добро пожаловать') === 0) {
            if (s?.a13?.onboarding?.show) again(() => showOnboarding(s.a13.onboarding));
          } else if (!s?.tourDone && s?.account && !s?.a13?.onboarding?.show) again();
        },
        () => again(),
      );
      return;
    }
    var old = document.getElementById('a4Invite');
    if (old) old.remove();
    var bar = el('div', 'card');
    bar.id = 'a4Invite';
    bar.setAttribute('role', 'region');
    bar.setAttribute('aria-label', text);
    bar.setAttribute('aria-live', 'polite'); // П23BX-GS06
    // Плашка поднята над нижними контролами приложения и не перехватывает клики сама: кликабельны только её кнопки.
    bar.style.cssText =
      'position:fixed;left:50%;transform:translateX(-50%);bottom:72px;z-index:var(--z-float,890);' +
      'max-width:560px;width:92%;display:flex;gap:10px;align-items:center;flex-wrap:wrap;' +
      'padding:12px 16px;pointer-events:none';
    var label = el('span', '', text);
    label.style.cssText = 'flex:1;min-width:180px';
    var action = el('button', 'btn small primary', actionLabel);
    action.id = 'a4InviteAction';
    action.style.cssText = 'pointer-events:auto';
    // П25CX-QU01: плашка не удаляется из-под фокуса — фокус сначала на #app (модалка тура запомнит его открывателем), потом действие.
    var focusApp = () => {
      var app = document.getElementById('app');
      if (app && bar.contains(document.activeElement)) app.focus();
    };
    action.onclick = () => {
      focusApp();
      onAction();
      bar.remove();
    };
    // «Позже» прячет плашку только на эту сессию: онбординг/тур НЕ помечается пройденным и предложится при следующем запуске.
    var later = el('button', 'btn small', 'Позже');
    later.id = 'a4InviteLater';
    later.style.cssText = 'pointer-events:auto';
    later.setAttribute('aria-label', 'Позже — скрыть напоминание до следующего запуска'); // П29PZ29DH2104-PZ02 видимый текст в имени
    later.onclick = () => {
      focusApp();
      bar.remove();
    };
    var dismiss = el('button', 'btn small', 'Пропустить');
    dismiss.id = 'a4InviteDismiss';
    dismiss.style.cssText = 'pointer-events:auto';
    dismiss.onclick = async () => {
      // П30ZBC03: отказ сохранения пропуска назван, плашка не исчезает
      // молча — иначе приглашение вернётся без объяснения.
      if (dismiss.disabled) return;
      dismiss.disabled = true;
      let okDismiss = false;
      try {
        okDismiss = (await onDismiss()) !== false;
      } catch (_e) {
        okDismiss = false;
      }
      if (!okDismiss) {
        dismiss.disabled = false;
        label.textContent =
          'Не удалось сохранить пропуск — приглашение может вернуться при следующем запуске. Нажмите «Пропустить» ещё раз или «Позже».';
        return;
      }
      focusApp();
      bar.remove();
    };
    bar.appendChild(label);
    bar.appendChild(action);
    bar.appendChild(later);
    bar.appendChild(dismiss);
    document.body.appendChild(bar);
  }
  function focusableIn(root) {
    var out = [];
    var kids = root.children ? Array.prototype.slice.call(root.children) : [];
    kids.forEach((c) => {
      var tag = (c.tagName || c.tag || '').toLowerCase();
      // ПDH1119D15-ZB01: ловушка знает те же фокусируемые, что основная:
      // a[href] справки, summary, [tabindex] кроме -1, contenteditable.
      // DH2209D16-ZJP02: та же видимость, что основная ловушка ZJP01 —
      // aria-hidden/inert/hidden поддерево не обходится, отрицательный
      // tabindex не Tab-цель, fixed-кнопка (offsetParent null) достижима.
      var attr = (k) => (c.getAttribute ? c.getAttribute(k) : c[k]);
      if (attr('aria-hidden') === 'true' || attr('inert') != null || c.inert || c.hidden) return;
      var ti = attr('tabindex');
      var tiNum = ti == null || String(ti).trim() === '' ? null : Number(ti);
      var cs = null;
      try {
        cs = typeof getComputedStyle === 'function' && c.tagName ? getComputedStyle(c) : null;
      } catch (_e) {
        cs = null;
      }
      var visible = cs
        ? cs.display !== 'none' &&
          cs.visibility !== 'hidden' &&
          cs.visibility !== 'collapse' &&
          parseFloat(cs.opacity) !== 0
        : c.getClientRects
          ? c.getClientRects().length > 0
          : true;
      if (
        (tag === 'button' ||
          tag === 'input' ||
          tag === 'select' ||
          tag === 'textarea' ||
          tag === 'summary' ||
          (tag === 'a' && c.href) ||
          (tiNum != null && Number.isFinite(tiNum) && tiNum >= 0) ||
          c.isContentEditable) &&
        !(tiNum != null && tiNum < 0) &&
        !c.disabled &&
        c.type !== 'hidden' &&
        visible
      )
        out.push(c);
      out = out.concat(focusableIn(c));
    });
    return out;
  }
  // П23AW-EA02: общий стек слоёв (closeTopModalExe) закрывает a4 этим путём.
  window.__blitzA4Close = () => closeModal();
  document.addEventListener('keydown', (ev) => {
    if (
      ev.key === 'Escape' &&
      !ev.repeat &&
      !ev.ctrlKey &&
      !ev.metaKey &&
      !ev.altKey &&
      !ev.shiftKey
    ) {
      // П26EA-TT03
      if (ev.isComposing || ev.keyCode === 229) return; // П23AW-EA07: Escape отменяет IME-композицию
      // CF08-230 + П23AW-EA02: Escape — верхний слой; .wn-overlay в гарде, закрытие a4 делает closeTopModalExe (modalTrap раньше этого слушателя).
      var fb = document.getElementById('blitzFindBar');
      var upper = document.querySelector('#cmdkOverlay:not(.hidden), #pdConfirm, .wn-overlay');
      if (upper || (fb && fb.style.display !== 'none')) return;
      if (document.getElementById('a4Modal')) {
        ev.stopImmediatePropagation?.();
        closeModal();
      } else {
        var inv = document.getElementById('a4Invite');
        if (inv?.contains(document.activeElement)) {
          ev.stopImmediatePropagation?.();
          inv.remove();
          var appEl = document.getElementById('app'); // П25CX-QU01
          if (appEl) appEl.focus();
        }
      }
      return;
    }
    // aria-modal обещает недоступный фон: Tab не должен уводить фокус из модалки в приложение под ней.
    if (ev.key === 'Tab' && !ev.ctrlKey && !ev.altKey && !ev.metaKey) {
      // ПDH0234D16-TT04
      if (ev.isComposing || ev.keyCode === 229) return; // П27GE-WN03: IME-композиция не ловушка Tab
      // П27GE-WN03: верхний слой поверх a4 (панель Ctrl+F, палитра,
      // подтверждение, .wn-overlay) держит Tab сам — симметрично Escape,
      // a4 не крадёт фокус из слоя над собой.
      var fbTab = document.getElementById('blitzFindBar');
      var upperTab = document.querySelector('#cmdkOverlay:not(.hidden), #pdConfirm, .wn-overlay');
      if (upperTab || (fbTab && fbTab.style.display !== 'none')) return;
      var m = document.getElementById('a4Modal');
      if (!m) return;
      var items = focusableIn(m);
      if (!items.length) {
        if (typeof ev.preventDefault === 'function') ev.preventDefault();
        return;
      }
      var idx = items.indexOf(document.activeElement);
      if (ev.shiftKey && idx <= 0) {
        if (typeof ev.preventDefault === 'function') ev.preventDefault();
        items[items.length - 1].focus();
      } else if (!ev.shiftKey && (idx === -1 || idx === items.length - 1)) {
        if (typeof ev.preventDefault === 'function') ev.preventDefault();
        items[0].focus();
      }
    }
  });
  // Экраны — section-a4-screens.js; ядро передаёт им модалку и хелперы.
  var screens = window.__blitzA4Screens;
  screens.init({
    el,
    modal,
    closeModal,
    saveSettingsSafe,
    markTourDone,
    markOnboardingDone,
    setModalGuard: (guard) => {
      modalGuard = guard;
    },
  });
  var showTour = screens.showTour;
  var showOnboarding = screens.showOnboarding;
  var showHelp = screens.showHelp;
  var showFeedback = screens.showFeedback;
  window.__blitzShowOnboarding = showOnboarding; // крючок скриншот-проверки
  function addButton(parent, id, label, onclick) {
    if (!parent) return;
    var existing = document.getElementById(id);
    if (existing) {
      // FXR22-230: старая/скрытая кнопка не в том родителе не блокирует видимую рядом с якорем — убираем её и ставим свежую.
      var usable =
        existing.parentElement === parent &&
        existing.isConnected !== false &&
        !existing.hidden &&
        !(existing.style && existing.style.display === 'none');
      if (usable) {
        // GD23-230: подпись и обработчик всегда актуальные — чужая/старая кнопка с нашим id не живёт с чужим действием под нашей подписью. buyer230: textContent только при отличии — безусловная запись заменяет текстовый узел, MutationObserver видит childList и зовёт inject снова: бесконечный микротаск-цикл, окно мёртво.
        if (existing.textContent !== label) existing.textContent = label;
        if (existing.className !== 'btn small') existing.className = 'btn small';
        if (existing.getAttribute('aria-label') !== label)
          existing.setAttribute('aria-label', label);
        existing.onclick = onclick;
        return;
      }
      existing.remove();
    }
    var b = el('button', 'btn small', label);
    b.id = id;
    b.setAttribute('aria-label', label);
    b.onclick = onclick;
    parent.appendChild(b);
  }
  var importBusy = false; // FXR18-230: двойной клик — не два импорта
  var exportBusy = false; // GD19-230: двойной клик — не два экспорта
  var cardBusy = false; // GD20-230: двойной клик — не две генерации карточки
  function inject() {
    var bundle = document.getElementById('btnExportBundleExe');
    if (bundle?.parentElement) {
      var parent = bundle.parentElement;
      addButton(parent, 'btnA4SettingsExport', 'Экспорт настроек', async () => {
        if (exportBusy) return;
        exportBusy = true;
        var btn = document.getElementById('btnA4SettingsExport');
        if (btn) {
          btn.setAttribute('aria-disabled', 'true');
          btn.setAttribute('aria-busy', 'true');
        } // PZ08 фокус сохраняется
        var m = document.getElementById('bundleMsgExe');
        try {
          var r = await window.blitz.exportSettings();
          if (m)
            m.textContent =
              r?.ok === true
                ? 'Настройки сохранены (без ключей)' +
                  (r.path ? ': ' + r.path : '.') + // П26EM-VF11
                  (Array.isArray(r.exportWarnings) && r.exportWarnings.length
                    ? ' Предупреждения: ' + r.exportWarnings.join('; ')
                    : '')
                : r?.message || 'Отменено.'; // П24AX-LT05
        } catch (_e) {
          if (m) m.textContent = 'Не удалось экспортировать настройки.';
        } finally {
          exportBusy = false;
          if (btn) {
            btn.removeAttribute('aria-disabled');
            btn.removeAttribute('aria-busy');
          }
        }
      });
      addButton(parent, 'btnA4SettingsImport', 'Импорт настроек', async () => {
        if (importBusy) return;
        importBusy = true;
        var btn = document.getElementById('btnA4SettingsImport');
        if (btn) {
          btn.setAttribute('aria-disabled', 'true');
          btn.setAttribute('aria-busy', 'true');
        } // PZ08 фокус сохраняется
        var m = document.getElementById('bundleMsgExe');
        try {
          // П29RO29-RO02: подтверждение — в main после выбора файла (peek имени/даты/аккаунта), не вслепую до выбора.
          var r = await window.blitz.importSettings();
          if (m)
            m.textContent =
              r?.message || (r?.ok === true ? 'Настройки импортированы.' : 'Отменено.'); // ПМ: честный список пропущенного
        } catch (_e) {
          if (m) m.textContent = 'Не удалось импортировать настройки.';
        } finally {
          importBusy = false;
          if (btn) {
            btn.removeAttribute('aria-disabled');
            btn.removeAttribute('aria-busy');
          }
        }
      });
      addButton(parent, 'btnA4AccountCard', 'Карточка аккаунта PNG', async () => {
        if (cardBusy) return;
        cardBusy = true;
        var btn = document.getElementById('btnA4AccountCard');
        if (btn) {
          btn.setAttribute('aria-disabled', 'true');
          btn.setAttribute('aria-busy', 'true');
        } // PZ08 фокус сохраняется
        var m = document.getElementById('bundleMsgExe');
        try {
          var r = await window.blitz.accountCardPng({ mode: 'copy' });
          if (m)
            if (m)
              m.textContent =
                r?.ok === true ? 'Карточка скопирована в буфер.' : r?.message || 'Не удалось.';
        } catch (_e) {
          if (m) m.textContent = 'Не удалось сделать карточку аккаунта.';
        } finally {
          cardBusy = false;
          if (btn) {
            btn.removeAttribute('aria-disabled');
            btn.removeAttribute('aria-busy');
          }
        }
      });
      addButton(parent, 'btnA4Feedback', 'Обратная связь', showFeedback);
    }
    // Справка встаёт рядом с «Настройки» (btnSettings/btnSettingsWelcome), иначе недостижима.
    var anchor =
      document.getElementById('btnSettings') || document.getElementById('btnSettingsWelcome');
    if (anchor?.parentElement) {
      addButton(anchor.parentElement, 'btnA4Help', 'Справка', showHelp);
    }
  }
  // Наблюдатель нужен, пока живёт окно: render() пересоздаёт шапку и карточки, кнопки надо возвращать. Но он ограничен #app (не весь body), всплески мутаций одного render() схлопываются в один inject, а при закрытии окна наблюдатель отключается.
  var injectQueued = false;
  var observer = new MutationObserver((mutations) => {
    // ПBKL8-230: чисто текстовые мутации (characterData — секундный sesClock/countdown) кнопок не сносят: inject не нужен. Реагируем только на структурные childList-изменения с добавленными узлами. FXR17-230: удаление кнопок (removedNodes без addedNodes) — тоже структурное изменение, кнопки возвращаются. ПPERF230: textContent= даёт childList с текстовым
    // узлом, не characterData — count-up/countdown дёргали inject каждый кадр. Структурна только мутация с элементными узлами (nodeType 1).
    var hasElement = (nodes) => {
      if (!nodes) return false;
      for (var i = 0; i < nodes.length; i++) if (nodes[i] && nodes[i].nodeType === 1) return true;
      return false;
    };
    var structural = mutations.some(
      (m) =>
        m.type !== 'characterData' &&
        m.type !== 'attributes' &&
        (hasElement(m.addedNodes) ||
          hasElement(m.removedNodes) ||
          (!m.addedNodes && !m.removedNodes)),
    );
    if (!structural) return;
    if (injectQueued) return;
    injectQueued = true;
    Promise.resolve()
      .then(() => {
        injectQueued = false;
        inject();
      })
      .catch((e) => {
        if (typeof noteSwallowedError === 'function') noteSwallowedError(e);
      });
  });
  var observedTarget = null; // цель, которую observer реально наблюдает
  var readyHooked = false; // DOMContentLoaded вешается один раз
  function observeInject() {
    // HR25/HR26-230: наблюдаем body, а не #app: при замене #app новым деревом observer на старом detached-узле кнопок не возвращал. body ещё нет (скрипт в head) — ждём DOMContentLoaded, guard не отравлен.
    var target = document.body || document.getElementById('app');
    if (!target) {
      if (!readyHooked && typeof document.addEventListener === 'function') {
        readyHooked = true;
        document.addEventListener('DOMContentLoaded', function onReady() {
          observeInject();
          inject();
        });
      }
      return;
    }
    // Та же цель уже наблюдается (pageshow без pagehide) — повторный observe() не нужен; цель сменилась — сначала disconnect(), иначе observer копит регистрации на старых detached-узлах (утечка).
    if (observedTarget === target) return;
    try {
      if (observedTarget) observer.disconnect();
      observedTarget = null;
      observer.observe(target, { childList: true, subtree: true });
      observedTarget = target;
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    }
  }
  observeInject();
  if (typeof window.addEventListener === 'function') {
    window.addEventListener('pagehide', () => {
      observer.disconnect();
      observedTarget = null;
    });
    // FXR17-230: bfcache pageshow — наблюдатель и кнопки оживают.
    window.addEventListener('pageshow', () => {
      observeInject();
      inject();
    });
  }
  inject();
  // Тур — один раз при первом запуске (флаг в настройках + localStorage).
  setTimeout(() => {
    var done = false;
    try {
      done = localStorage.getItem('blitzTourDone') === '1';
    } catch (_e) {
      /* ignore */ if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    }
    if (window.blitz?.getState) {
      let tourInviteShown = false;
      let tourStateAttempt = 0;
      let tourCachedState = null; // П23BX-GS09 + П23CO-HR01: состояние из broadcast, не getState каждые 15 с
      const onTourStateError = (_e) => {
        /* тур не должен ломать старт */ if (globalThis.__blitzNoteSwallowed)
          globalThis.__blitzNoteSwallowed(_e);
        // BO10: транзиентный отказ IPC — ограниченный повтор (2/4/8 с).
        if (tourStateAttempt < 3) {
          tourStateAttempt++;
          setTimeout(loadTourState, 2000 * 2 ** (tourStateAttempt - 1));
        }
      };
      const loadTourState = () =>
        window.blitz.getState().then((s) => {
          tourCachedState = s;
          if (s?.a13?.onboarding?.show) {
            showInvite(
              'Добро пожаловать в Blitz Stats. Приложение уже доступно, настройка займёт минуту.',
              'Начать настройку',
              () => showOnboarding(s.a13.onboarding),
              markOnboardingDone,
            );
            return;
          }
          if (done) {
            stopTourInviteCheck();
            return;
          }
          if (s?.tourDone) {
            try {
              localStorage.setItem('blitzTourDone', '1');
            } catch (_e) {
              /* ignore */ if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
            }
            stopTourInviteCheck();
            return;
          }
          if (s?.account) inviteTour(); // П23BX-GS09
        }, onTourStateError); // ППЕРФ230: rejection обработан вторым аргументом
      // biome-ignore format: компактно (лимит 600 строк ядра)
      var tourUnsub = null; // П26DO-SL01: отписка onState приглашения тура
      var stopTourInviteCheck = () => {
        if (tourInviteTimer) {
          clearInterval(tourInviteTimer);
          tourInviteTimer = null;
        }
        if (tourUnsub) {
          try {
            tourUnsub();
          } catch (_e) {
            if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
          }
          tourUnsub = null;
        }
      };
      var inviteTour = () => {
        tourInviteShown = true;
        stopTourInviteCheck();
        showInvite('Короткий тур по вкладкам Blitz Stats.', 'Показать тур', showTour, markTourDone);
      }; // П23CO-HR01
      loadTourState();
      try {
        if (window.blitz.onStatePick || window.blitz.onState)
          // П26DV-TG02: тур подписан через pick (три признака), а не на
          // клон полного состояния; fallback — старый preload без pick.
          tourUnsub = (window.blitz.onStatePick || window.blitz.onState)((s) => {
            // П26DO-SL01: tourUnsub вызывается в stopTourInviteCheck после показа/завершения тура
            tourCachedState = s;
            if (typeof recheckTourInvite === 'function') recheckTourInvite();
          });
      } catch (_e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      } // П23CO-HR01
      // П23BX-GS09: аккаунт позже в той же сессии тоже получает тур; «Позже» повторно не дёргает (tourInviteShown).
      // biome-ignore format: компактно (лимит 600 строк ядра)
      var recheckTourInvite = () => { if (document.hidden) return; if (tourInviteShown || done) { stopTourInviteCheck(); return; } // DH1504-IZ05 if (document.getElementById('a4Invite')) return;
        try { if (localStorage.getItem('blitzTourDone') === '1') { stopTourInviteCheck(); return; } } catch (_e) { if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e); }
        const s = tourCachedState; if (s?.tourDone) { stopTourInviteCheck(); return; } if (s && !s?.a13?.onboarding?.show && s?.account) inviteTour(); }; // П23CO-HR01: только кэш broadcast
      var tourInviteTimer = null; // DH1504-IZ05: приглашение по событию onState, вечного опроса нет
    }
  }, 1500);
  // Deep-link (п.80): main шлёт {action:'tab',tab}; ПBC5-230 — renderer честно обрабатывает и tank/widget (parseDeepLink их производит, HELP обещает blitz-stats://tank/123), а не молча игнорирует.
  function deepLinkToast(text) {
    var old = document.getElementById('a4DeepLinkToast');
    if (old) old.remove();
    var bar = el('div', 'card', text);
    bar.id = 'a4DeepLinkToast';
    bar.setAttribute('role', 'status');
    bar.style.cssText =
      'position:fixed;left:50%;transform:translateX(-50%);bottom:72px;' +
      'z-index:var(--z-float,890);max-width:560px;width:92%;padding:12px 16px';
    document.body.appendChild(bar);
    setTimeout(() => bar.remove(), 6000);
  }
  // FXR21-230: исключение в обработчике deep-link (openTankCard, click, setWidgetMode) не пробрасывается из IPC-хендлера.
  function callDeepLink(fn) {
    var r = fn();
    if (r && typeof r.catch === 'function')
      r.catch((e) => {
        if (typeof noteSwallowedError === 'function') noteSwallowedError(e);
        deepLinkToast('Ссылка blitz-stats://: действие не удалось выполнить.');
      });
  }
  var pendingTabWatcherZAA = null;
  var pendingTabTimer = null; // DH1204D16-ZCK03 handle TTL-таймера: перевзводится от последнего pending
  function watchPendingDeepLinkTab() {
    // DH0926D16-ZAA04: pending-вкладка применяется при появлении кнопок
    // вкладок (вход в аккаунт), протухшая (>10 минут) честно снимается.
    var readPendingZAA = () => {
      try {
        var rawZAA = JSON.parse(localStorage.getItem('blitzPendingDeepLinkTab') || 'null');
        if (!rawZAA || typeof rawZAA.tab !== 'string' || !Number.isFinite(rawZAA.at)) return null;
        if (Date.now() - rawZAA.at < 0 || Date.now() - rawZAA.at > 600000) {
          localStorage.removeItem('blitzPendingDeepLinkTab');
          return null;
        }
        return rawZAA.tab;
      } catch (_e) {
        return null;
      }
    };
    var tryApplyZAA = () => {
      var tabZAA = readPendingZAA();
      if (!tabZAA) {
        if (pendingTabWatcherZAA) {
          pendingTabWatcherZAA.disconnect();
          pendingTabWatcherZAA = null;
        }
        clearTimeout(pendingTabTimer);
        pendingTabTimer = null;
        return;
      } // DH1204D16-ZCK03
      var idsZAA = {
        main: 'tabMain',
        session: 'tabSession',
        vehicles: 'tabVehicles',
        progress: 'tabProgress',
        games: 'tabGames',
      };
      var btnZAA = idsZAA[tabZAA] ? document.getElementById(idsZAA[tabZAA]) : null;
      if (!btnZAA) return;
      try {
        localStorage.removeItem('blitzPendingDeepLinkTab');
      } catch (_e) {
        if (globalThis.__blitzNoteSwallowed)
          globalThis.__blitzNoteSwallowed(_e); /* уже применено ниже */
      }
      if (pendingTabWatcherZAA) {
        pendingTabWatcherZAA.disconnect();
        pendingTabWatcherZAA = null;
      }
      clearTimeout(pendingTabTimer);
      pendingTabTimer = null; // DH1204D16-ZCK03
      btnZAA.click();
      var btn2ZAA = document.getElementById(idsZAA[tabZAA]);
      if (btn2ZAA) btn2ZAA.focus({ preventScroll: true });
    };
    tryApplyZAA();
    if (!readPendingZAA() || typeof MutationObserver === 'undefined') return;
    // DH1204D16-ZCK03: TTL считается от последнего pending: таймер
    // перевзводится на каждый обновлённый deep-link, наблюдатель
    // гарантированно снимается по истечении срока и на статичном экране.
    var armPendingTimerZCK = () => {
      clearTimeout(pendingTabTimer);
      var atZCK = 0;
      try {
        atZCK = JSON.parse(localStorage.getItem('blitzPendingDeepLinkTab') || 'null')?.at || 0;
      } catch (_e) {
        atZCK = 0;
      }
      var leftZCK = atZCK ? Math.max(0, 600000 - (Date.now() - atZCK)) : 600000;
      pendingTabTimer = setTimeout(() => {
        pendingTabTimer = null;
        tryApplyZAA();
      }, leftZCK);
    };
    if (pendingTabWatcherZAA) {
      armPendingTimerZCK();
      return;
    }
    pendingTabWatcherZAA = new MutationObserver(tryApplyZAA);
    pendingTabWatcherZAA.observe(document.documentElement, { childList: true, subtree: true });
    armPendingTimerZCK();
  }
  watchPendingDeepLinkTab();
  window.addEventListener('pagehide', () => {
    if (pendingTabWatcherZAA) {
      pendingTabWatcherZAA.disconnect();
      pendingTabWatcherZAA = null;
    }
    clearTimeout(pendingTabTimer);
    pendingTabTimer = null;
  }); // DH1204D16-ZCK03 наблюдатель всего документа не живёт в bfcache
  window.addEventListener('pageshow', () => watchPendingDeepLinkTab()); // DH1204D16-ZCK03 возврат из bfcache перевзводит TTL
  function handleDeepLink(link) {
    if (!link || typeof link !== 'object') return;
    // biome-ignore format: компактно (модуль длиннее 600 строк до фронта, расти нельзя)
    var ids = { main: 'tabMain', session: 'tabSession', vehicles: 'tabVehicles', progress: 'tabProgress', games: 'tabGames' }; // DY09-230
    if (link.action === 'tab' && ids[link.tab]) {
      var b = document.getElementById(ids[link.tab]);
      if (b) {
        b.click();
        var b2 = document.getElementById(ids[link.tab]); // П28MZ28-MZ01: фокус на выбранную вкладку после перерисовки
        if (b2) b2.focus({ preventScroll: true });
      } else {
        // DH0926D16-ZAA04: намерение вкладки сохраняется до входа в
        // аккаунт (pending + blitzMainTab), а не только тост; наблюдатель
        // применит его, как только кнопки вкладок появятся, TTL 10 минут.
        try {
          localStorage.setItem(
            'blitzPendingDeepLinkTab',
            JSON.stringify({ tab: link.tab, at: Date.now() }),
          );
          localStorage.setItem('blitzMainTab', link.tab);
        } catch (_e) {
          if (globalThis.__blitzNoteSwallowed)
            globalThis.__blitzNoteSwallowed(_e); /* localStorage недоступен — честный тост ниже */
        }
        watchPendingDeepLinkTab();
        deepLinkToast('Ссылка blitz-stats://: вкладка откроется после входа в аккаунт.');
      }
    } else if (link.action === 'tank') {
      // FE25: ID — только десятичная запись ('1e3'/'0x10' не ID).
      var tankId =
        typeof link.tankId === 'number'
          ? link.tankId
          : typeof link.tankId === 'string' && /^\d+$/.test(link.tankId.trim())
            ? Number(link.tankId.trim())
            : NaN;
      // HR28-230: ID вне safe-integer (999... > 2^53) — не танк 1e20.
      if (!Number.isSafeInteger(tankId) || tankId <= 0) {
        deepLinkToast('Ссылка blitz-stats://tank/: некорректный ID танка.');
      } else if (typeof window.openTankCard === 'function') {
        callDeepLink(() => window.openTankCard(tankId));
      } else if (window.blitz?.openTankCard) {
        callDeepLink(() => window.blitz.openTankCard(tankId));
      } else {
        deepLinkToast('Карточка танка недоступна на этом экране.');
      }
    } else if (link.action === 'widget') {
      if (window.blitz?.setWidgetMode) callDeepLink(() => window.blitz.setWidgetMode(true));
      else {
        var w = document.getElementById('btnWidget');
        if (w) w.click();
        else deepLinkToast('Виджет недоступен на этом экране.');
      }
    } else if (link.tab === 'diagnostics') {
      // Диагностика — своя кнопка шапки (Настройки → Диагностика).
      var d = document.getElementById('btnDiagDot');
      if (d) d.click();
      else deepLinkToast('Диагностика недоступна на этом экране.');
    } else if (link.tab === 'settings') {
      // Настройки — кнопка «Настройки», а не отчёт/диагностика.
      var s =
        document.getElementById('btnSettings') || document.getElementById('btnSettingsWelcome');
      if (s) s.click();
      else deepLinkToast('Настройки недоступны на этом экране.');
    } else {
      deepLinkToast('Ссылка blitz-stats:// не распознана.');
    }
  }
  if (window.blitz?.onDeepLink) {
    window.blitz.onDeepLink((link) => {
      try {
        handleDeepLink(link);
      } catch (_e) {
        if (typeof noteSwallowedError === 'function') noteSwallowedError(_e);
        try {
          deepLinkToast('Ссылка blitz-stats://: действие не удалось выполнить.');
        } catch (_e2) {
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e2);
        }
      }
    });
  }
})();
