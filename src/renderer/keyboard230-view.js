// Панель поиска по странице Ctrl+F (фаза 23, фронт L; proof
// test-deep-0740-keyboard-230). Меню приложения null — браузерного
// Ctrl+F нет, поэтому панель своя: ввод, Enter/Shift+Enter и F3/
// Shift+F3 листают совпадения через main findInPage (IPC find-in-page),
// Esc закрывает и снимает подсветку. Только главное окно и окно
// настроек виджета: у виджета своё меню и поиск по плашке не нужен.
// Внешний модуль, а не inline: inline-ратчет renderer не растёт (С13).
(() => {
  var mode = 'full';
  try {
    mode = new URLSearchParams(window.location.search).get('mode') || 'full';
  } catch (e) {
    if (window.__blitzNoteSwallowed) window.__blitzNoteSwallowed(e);
  }
  if (mode !== 'full' && mode !== 'widget-settings') return;

  var bar = null;
  var input = null;
  var count = null;
  var debounce = null;
  var lastText = '';
  var prevFocus = null; // CF07-230
  var lastRequestId = null; // DH1029D16-ZAX03 корреляция счётчика с запросом
  var modalWatchTimer = null; // DH1029D16-ZAX02 модалка после панели
  var hiddenByModal = false;

  function note(e) {
    if (window.__blitzNoteSwallowed) window.__blitzNoteSwallowed(e);
  }

  // П28OG28-OG01: панель не верхний слой над модалками — тот же стек,
  // что MODAL_SELS_EXE в renderer: подтверждение, палитра, настройки,
  // «Что нового», карточка/3D танка, smart/png/a4.
  function modalOpen() {
    return !!document.querySelector(
      '#pdConfirm, #cmdkOverlay:not(.hidden), #a4Modal, #tank3dRoot .wn-overlay, ' +
        '#tankCardRoot .wn-overlay, #smartModal .wn-overlay, #pngModal .wn-overlay, ' +
        '#wnModal .wn-overlay, #setModal .wn-overlay',
    );
  }

  // П28OG28-OG08: панель говорит на языке интерфейса. Словарь tr()
  // может переопределить ключи find.*; без ключа — локальный текст
  // текущего языка (ru/en/uk), а не всегда русский.
  var FIND_STRINGS = {
    ru: {
      placeholder: 'Найти на странице',
      prev: 'Предыдущее совпадение (Shift+Enter)',
      next: 'Следующее совпадение (Enter)',
      close: 'Закрыть поиск (Esc)',
      notFound: 'Не найдено',
      match: 'Совпадение {active} из {total}' /* DH1529D16-ZES04 контекст счётчика диктору */,
    },
    en: {
      placeholder: 'Find on page',
      prev: 'Previous match (Shift+Enter)',
      next: 'Next match (Enter)',
      close: 'Close find (Esc)',
      notFound: 'No matches',
      match: 'Match {active} of {total}' /* DH1529D16-ZES04 */,
    },
    uk: {
      placeholder: 'Знайти на сторінці',
      prev: 'Попередній збіг (Shift+Enter)',
      next: 'Наступний збіг (Enter)',
      close: 'Закрити пошук (Esc)',
      notFound: 'Не знайдено',
      match: 'Збіг {active} з {total}' /* DH1529D16-ZES04 */,
    },
  };
  var prevBtn = null;
  var nextBtn = null;
  var closeBtn = null;
  function findLang() {
    var lang = String(document.documentElement.lang || 'ru')
      .toLowerCase()
      .split(/[-_]/)[0];
    if (lang === 'ua') lang = 'uk'; /* П29QX29-QX07 алиас ua */
    return FIND_STRINGS[lang] ? lang : 'ru';
  }
  function findText(key) {
    var local = FIND_STRINGS[findLang()][key];
    try {
      if (typeof tr === 'function') return tr('find.' + key, local);
    } catch (e) {
      note(e);
    }
    return local;
  }
  function applyFindLang() {
    if (!bar || !input) return;
    var lang = findLang();
    if (lang === 'ru') bar.removeAttribute('lang');
    else bar.setAttribute('lang', lang);
    input.placeholder = findText('placeholder');
    input.setAttribute('aria-label', findText('placeholder'));
    if (prevBtn) {
      prevBtn.title = findText('prev');
      prevBtn.setAttribute('aria-label', findText('prev'));
    }
    if (nextBtn) {
      nextBtn.title = findText('next');
      nextBtn.setAttribute('aria-label', findText('next'));
    }
    if (closeBtn) {
      closeBtn.title = findText('close');
      closeBtn.setAttribute('aria-label', findText('close'));
    }
  }

  // П28MP28-MP01: дебаунс живёт только при открытой панели — close()
  // снимает его, иначе поздний find воскрешает подсветку после stop.
  function cancelDebounce() {
    if (debounce) clearTimeout(debounce);
    debounce = null;
  }
  function armDebounce() {
    debounce = setTimeout(() => {
      debounce = null;
      if (!bar || bar.style.display === 'none') return;
      find(true, false);
    }, 150);
  }

  function send(payload) {
    try {
      if (window.blitz && typeof window.blitz.findInPage === 'function') {
        var r = window.blitz.findInPage(payload);
        if (r && typeof r.then === 'function') {
          r.then((res) => {
            if (res && typeof res.requestId === 'number') lastRequestId = res.requestId;
          }).catch(note);
        }
      }
    } catch (e) {
      note(e);
    }
  }

  // DH1029D16-ZAX02: модалка, открытая после панели, гасит панель
  // (inert + скрытие + снятие подсветки), закрытие модалки возвращает
  // панель и повторяет поиск с тем же запросом.
  function syncModalState() {
    if (typeof document !== 'undefined' && document.hidden) return; // DH1204D16-ZCK02 скрытое окно (трей) DOM не опрашивает
    if (!bar || bar.style.display === 'none') return;
    if (modalOpen()) {
      if (!hiddenByModal) {
        hiddenByModal = true;
        cancelDebounce();
        bar.inert = true;
        bar.setAttribute('inert', '');
        bar.style.visibility = 'hidden';
        send({ stop: true });
      }
    } else if (hiddenByModal) {
      hiddenByModal = false;
      bar.inert = false;
      bar.removeAttribute('inert');
      bar.style.visibility = '';
      if (input?.value) find(true, false);
    }
  }
  function onModalVisibility() {
    if (!document.hidden) syncModalState();
  } // DH1204D16-ZCK02 возврат из трея синхронизируется сразу
  function startModalWatch() {
    if (modalWatchTimer) return;
    modalWatchTimer = setInterval(syncModalState, 250);
    document.addEventListener('visibilitychange', onModalVisibility); // DH1204D16-ZCK02
  }
  function stopModalWatch() {
    if (modalWatchTimer) clearInterval(modalWatchTimer);
    modalWatchTimer = null;
    document.removeEventListener('visibilitychange', onModalVisibility); // DH1204D16-ZCK02 слушатель не копится
    hiddenByModal = false;
  }

  function find(forward, findNext) {
    if (modalOpen()) {
      syncModalState();
      return;
    } // DH1029D16-ZAX02 под модалкой не ищем
    var text = input ? input.value : '';
    if (!text) {
      lastText = '';
      if (count) count.textContent = '';
      send({ stop: true });
      return;
    }
    lastText = text;
    send({ text: text, forward: forward !== false, findNext: findNext === true });
  }

  function build() {
    bar = document.createElement('div');
    bar.id = 'blitzFindBar';
    bar.setAttribute('role', 'search');
    bar.style.cssText =
      'position:fixed;top:12px;right:12px;z-index:99999;display:none;gap:6px;' +
      'align-items:center;background:#141c29;color:#e8edf3;border:1px solid #2a3648;' +
      'border-radius:10px;padding:8px 10px;box-shadow:0 8px 28px rgba(0,0,0,.45);' +
      'font:14px system-ui,sans-serif;max-width:min(calc(92vw / var(--ui-zoom,1)),460px)'; // HQ03-230
    input = document.createElement('input');
    input.type = 'text';
    input.placeholder = findText('placeholder');
    input.setAttribute('aria-label', findText('placeholder'));
    input.maxLength = 200;
    input.style.cssText =
      'flex:1;min-width:0;background:#0f141c;color:#e8edf3;border:1px solid #2a3648;' + // DH1519-JC04: комментарий не внутри cssText, цвет не теряется
      'border-radius:6px;padding:6px 8px;font:inherit';
    count = document.createElement('span');
    count.setAttribute('aria-live', 'polite');
    count.setAttribute('role', 'status'); /* DH1529D16-ZES04 */
    count.style.cssText = 'min-width:52px;text-align:center;color:#9fb0c3';
    function btn(label, title, onClick) {
      var b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.title = title;
      b.setAttribute('aria-label', title);
      b.style.cssText =
        'background:#1d2939;color:#e8edf3;border:1px solid #2a3648;border-radius:6px;' +
        'padding:6px 9px;cursor:pointer;font:inherit';
      b.addEventListener('click', onClick);
      return b;
    }
    bar.appendChild(input);
    bar.appendChild(count);
    prevBtn = btn('↑', findText('prev'), (e) => {
      find(false, true);
      // ПDH0326D16-UJ02: клавиатурная активация (detail=0) фокус с
      // кнопки не уводит; мышь возвращается в поле, как раньше.
      if (e?.detail !== 0) input.focus();
    });
    bar.appendChild(prevBtn);
    nextBtn = btn('↓', findText('next'), (e) => {
      find(true, true);
      if (e?.detail !== 0) input.focus(); // ПDH0326D16-UJ02
    });
    bar.appendChild(nextBtn);
    closeBtn = btn('✕', findText('close'), close);
    bar.appendChild(closeBtn);
    input.addEventListener('input', (e) => {
      cancelDebounce();
      if (e.isComposing) return; // П27FB-VS03: промежуточная IME-композиция не ищется и не объявляется
      armDebounce();
    });
    // П27FB-VS03: завершённая композиция ищется один раз (debounce
    // сливается с возможным последующим input без isComposing).
    input.addEventListener('compositionend', () => {
      cancelDebounce();
      armDebounce();
    });
    input.addEventListener('keydown', (e) => {
      if (e.isComposing || e.keyCode === 229) return; // П23AW-EA07: IME-композиция не закрывается Escape/Enter панели
      if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        find(!e.shiftKey, true);
      } else if (
        e.key === 'Escape' &&
        !e.repeat &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !e.shiftKey
      ) {
        // П26EA-TT03
        e.preventDefault();
        e.stopPropagation(); // CF07-230: модалка под панелью не закрывается
        close();
      }
    });
    document.body.appendChild(bar);
    applyFindLang(); // П28OG28-OG08: lang и подписи — язык интерфейса, не принудительный ru
  }

  function open() {
    // П23AW-EA06 + П28OG28-OG01: панель не открывается поверх любой
    // модалки (setModal/wnModal и весь стек), Tab остаётся в ловушке.
    if (modalOpen()) return;
    if (!bar) build();
    applyFindLang(); // П28OG28-OG08: язык мог смениться после создания
    if (bar.style.display === 'none' || !bar.style.display) prevFocus = document.activeElement;
    bar.style.display = 'flex';
    bar.style.visibility = '';
    bar.inert = false;
    bar.removeAttribute('inert');
    hiddenByModal = false;
    startModalWatch();
    var sel = '';
    try {
      // DH1029D16-ZAX08: кап по кодовым точкам, пара не режется.
      sel = [...String(window.getSelection() || '').trim()].slice(0, 200).join('');
    } catch (e) {
      note(e);
    }
    if (sel) input.value = sel;
    // DH1029D16-ZAX01: повторное открытие с сохранённым запросом ищет
    // заново — close() снял подсветку и очистил счётчик.
    if (input.value) find(true, false);
    input.focus();
    input.select();
  }

  function close() {
    cancelDebounce(); // П28MP28-MP01
    stopModalWatch();
    lastRequestId = null;
    if (bar) {
      bar.style.display = 'none';
      bar.style.visibility = '';
      bar.inert = false;
      bar.removeAttribute('inert');
    }
    // CF07-230: фокус открывателю.
    var t = prevFocus;
    prevFocus = null;
    var el = t && (t.isConnected ? t : t.id ? document.getElementById(t.id) : null);
    // П25DE-RK02: открыватель снесён перерисовкой и без id — фокус не
    // падает на body/скрытую панель: запасной получатель main#app.
    var elOkWG01 =
      el &&
      el !== document.body &&
      (typeof focusRestoreOkVO === 'function'
        ? focusRestoreOkVO(el)
        : el.isConnected && !el.disabled && !el.hidden); // ПDH0629D16-WG01 скрытый/disabled открыватель фокус не получает
    if (!elOkWG01)
      el =
        document.getElementById('appPanel') ||
        document.getElementById('app') ||
        document.querySelector('main, .skip-link');
    if (el) el.focus();
    lastText = '';
    if (count) count.textContent = '';
    send({ stop: true });
  }

  window.__blitzFindOpen = open;
  window.__blitzFindResult = (active, total, requestId) => {
    if (!count || !lastText || hiddenByModal || modalOpen()) return;
    // DH1029D16-ZAX03: устаревший результат прежнего запроса не проходит.
    if (typeof requestId === 'number' && lastRequestId !== null && requestId !== lastRequestId)
      return;
    count.textContent =
      total > 0
        ? findText('match')
            .replace('{active}', active)
            .replace('{total}', total) /* DH1529D16-ZES04 не голые числа */
        : findText('notFound');
  };

  document.addEventListener(
    'keydown',
    (e) => {
      // DH1519-JC03: поле захвата хоткея получает клавиши первым —
      // Ctrl+F/F3 там назначаются, а не открывают поиск.
      var tid = e.target && e.target.id;
      if (tid === 'inWidgetHotkey' || tid === 'inWidgetViewHotkey' || tid === 'inWidgetQuitHotkey')
        return;
      // code, а не key: в русской раскладке Ctrl+F даёт key «а».
      var isFind =
        e.ctrlKey &&
        !e.metaKey /* DH1006D16-ZAN06 Win+F системное, meta не Ctrl (SN01) */ &&
        !e.altKey &&
        !e.shiftKey &&
        (e.code === 'KeyF' || e.key === 'f' || e.key === 'F');
      if (isFind) {
        e.preventDefault();
        if (e.repeat) return; // ПDH0326D16-UJ03 повтор не перевыделяет запрос
        open();
        return;
      }
      if (!e.altKey && !e.ctrlKey && !e.metaKey && (e.key === 'F3' || e.code === 'F3')) {
        if (modalOpen()) return; // П29SB29-SB06 F3 не ищет под модалкой/палитрой, как Ctrl+F
        e.preventDefault();
        if (!bar || bar.style.display === 'none') open();
        else find(!e.shiftKey, true);
        return;
      }
      if (
        e.key === 'Escape' &&
        !e.repeat &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !e.shiftKey &&
        bar &&
        bar.style.display !== 'none' &&
        !modalOpen() // П28OG28-OG01: Escape сначала закрывает модалку
      ) {
        // П26EA-TT03
        if (e.isComposing || e.keyCode === 229) return; // П23AW-EA07
        e.stopPropagation();
        close();
      }
    },
    true,
  ); // CF07-230: capture — панель верхний слой Escape
})();
