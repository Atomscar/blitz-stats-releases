// Blitz Stats — UI раздела А4 (2.2.8, П4): тур первого запуска (п.63),
// справка и обратная связь/голосование (п.73/75), кнопки карточки
// аккаунта и экспорта/импорта настроек (п.62/68), deep-link вкладок
// (п.80). Свой лёгкий слой без зависимостей; встраивается в существующий
// рендер идемпотентно (MutationObserver + проверка id).

(() => {
  if (window.__blitzA4Ui) return;
  window.__blitzA4Ui = true;
  var TOUR = [
    ['Статистика', 'Винрейт, урон и точность по периодам. Цифры — только официальные.'],
    ['Сессия', 'Бои с момента запуска: винрейт сессии, танки, серия побед.'],
    ['Техника', 'Топ танков, знаки классности и сравнение лоб в лоб.'],
    ['Виджет', 'Компактная плашка поверх игры: горячая клавиша в настройках.'],
    ['Настройки', 'Ключ, автозапуск, бета-канал, экспорт настроек и справка.'],
  ];
  var HELP = [
    ['Ключ и вход', 'Ключ нужен для живых данных. Он хранится только на этом ПК.'],
    ['Виджет', 'Плашка поверх игры: включение и горячая клавиша — в настройках виджета.'],
    ['Сессия', 'Сессия считается с запуска отслеживания. Сброс — на вкладке «Сессия».'],
    ['Обновления', 'Проверка и бета-канал — в настройках.'],
    ['Настройки: экспорт и импорт', 'Файл настроек не содержит ключей и лицензии.'],
    ['Карточка PNG', 'Карточка аккаунта копируется в буфер или сохраняется файлом.'],
    [
      'Ссылки blitz-stats://',
      'blitz-stats://tab/session открывает вкладку, blitz-stats://tank/123 — танк.',
    ],
    ['Диагностика', 'Вкладка «Диагностика» — здоровье приложения и форма сообщения.'],
  ];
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
    var active = document.activeElement || null;
    // Переход между шагами/экранами внутри модалки не должен терять
    // исходного «открывателя»: фокус вернётся ему, а не удалённой кнопке.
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
      'position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:var(--z-modal,900);display:flex;align-items:center;justify-content:center';
    var box = el('div', 'card');
    box.style.cssText = 'max-width:520px;width:92%;max-height:84vh;overflow-y:auto;padding:20px';
    box.tabIndex = -1;
    var h = el('h2', '', title);
    h.style.marginTop = '0';
    var body = el('div');
    box.appendChild(h);
    box.appendChild(body);
    // Экраны со своим «Пропустить»/«Не сейчас» не получают вторую кнопку
    // закрытия «Закрыть» — один экран, одно действие закрытия.
    var close = null;
    if (!opts?.hideClose) {
      close = el('button', 'btn small', 'Закрыть');
      close.setAttribute('aria-label', 'Закрыть');
      close.onclick = () => closeModal();
      box.appendChild(close);
    }
    back.appendChild(box);
    back.addEventListener('click', (ev) => {
      if (ev.target === back) closeModal();
    });
    document.body.appendChild(back);
    if (close) close.focus();
    else box.focus();
    return body;
  }
  function closeModal(silent, force, keepFocus) {
    var m = document.getElementById('a4Modal');
    if (!m) return true;
    if (!force && modalGuard && !modalGuard()) return false;
    m.remove();
    var cb = modalOnClose;
    modalOnClose = null;
    modalGuard = null;
    if (!keepFocus && previouslyFocused && previouslyFocused.focus) {
      // Открыватель мог исчезнуть при перерендере — тогда фокус не трогаем.
      if (previouslyFocused.isConnected !== false) {
        try {
          previouslyFocused.focus();
        } catch (_e) {
          /* фокус — удобство, не повод падать */
        }
      }
      previouslyFocused = null;
    }
    // Закрытие крестиком/Esc/кликом по фону — тоже завершение:
    // онбординг и тур не должны возвращаться при каждом запуске.
    if (cb && !silent) cb();
    return true;
  }
  function saveSettingsSafe(patch) {
    try {
      var r = window.blitz?.saveSettings?.(patch);
      if (r && typeof r.catch === 'function')
        r.catch((e) => {
          if (typeof noteSwallowedError === 'function') noteSwallowedError(e);
        });
    } catch (_e) {
      /* фоновая отметка «готово» не должна ронять интерфейс */
    }
  }
  function markTourDone() {
    try {
      localStorage.setItem('blitzTourDone', '1');
    } catch (_e) {
      /* ignore */
    }
    saveSettingsSafe({ tourDone: true });
  }
  function markOnboardingDone() {
    saveSettingsSafe({ onboardingDone: true });
  }
  // Первый запуск НЕ блокирует приложение модалкой: покупатель сразу
  // видит интерфейс и настройки, а онбординг/тур предлагает
  // необязательная плашка снизу. Модалка открывается только по клику.
  function showInvite(text, actionLabel, onAction, onDismiss, tries) {
    // buyer-audit229: не второй оверлей поверх «Что нового»/модалки —
    // ждём закрытия (до ~10 мин), плашка не помечена пройденной.
    if (document.querySelector('.wn-overlay') || document.getElementById('a4Modal')) {
      if ((tries || 0) < 600)
        setTimeout(
          () => showInvite(text, actionLabel, onAction, onDismiss, (tries || 0) + 1),
          1000,
        );
      return;
    }
    var old = document.getElementById('a4Invite');
    if (old) old.remove();
    var bar = el('div', 'card');
    bar.id = 'a4Invite';
    bar.setAttribute('role', 'region');
    bar.setAttribute('aria-label', text);
    // Плашка поднята над нижними контролами приложения и не перехватывает
    // клики сама: кликабельны только её кнопки.
    bar.style.cssText =
      'position:fixed;left:50%;transform:translateX(-50%);bottom:72px;z-index:var(--z-float,890);' +
      'max-width:560px;width:92%;display:flex;gap:10px;align-items:center;flex-wrap:wrap;' +
      'padding:12px 16px;pointer-events:none';
    var label = el('span', '', text);
    label.style.cssText = 'flex:1;min-width:180px';
    var action = el('button', 'btn small primary', actionLabel);
    action.id = 'a4InviteAction';
    action.style.cssText = 'pointer-events:auto';
    action.onclick = () => {
      bar.remove();
      onAction();
    };
    // «Позже» прячет плашку только на эту сессию: онбординг/тур НЕ
    // помечается пройденным и предложится при следующем запуске.
    var later = el('button', 'btn small', 'Позже');
    later.id = 'a4InviteLater';
    later.style.cssText = 'pointer-events:auto';
    later.setAttribute('aria-label', 'Скрыть напоминание до следующего запуска');
    later.onclick = () => {
      bar.remove();
    };
    var dismiss = el('button', 'btn small', 'Пропустить');
    dismiss.id = 'a4InviteDismiss';
    dismiss.style.cssText = 'pointer-events:auto';
    dismiss.onclick = () => {
      bar.remove();
      onDismiss();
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
      if (
        (tag === 'button' || tag === 'input' || tag === 'select' || tag === 'textarea') &&
        !c.disabled &&
        c.type !== 'hidden' &&
        c.offsetParent !== null
      )
        out.push(c);
      out = out.concat(focusableIn(c));
    });
    return out;
  }
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') {
      if (document.getElementById('a4Modal')) closeModal();
      else {
        // Esc по плашке = «Позже», а не «Пропустить навсегда».
        var invite = document.getElementById('a4Invite');
        if (invite) invite.remove();
      }
      return;
    }
    // aria-modal обещает недоступный фон: Tab не должен уводить фокус
    // из модалки в приложение под ней.
    if (ev.key === 'Tab') {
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
  function showTour() {
    var i = 0;
    var body = modal('Знакомство с Blitz Stats', markTourDone, { hideClose: true });
    function render() {
      body.innerHTML = '';
      body.appendChild(el('h3', '', TOUR[i][0] + ' (' + (i + 1) + '/' + TOUR.length + ')'));
      body.appendChild(el('p', '', TOUR[i][1]));
      var row = el('div');
      row.style.cssText = 'display:flex;gap:8px;margin:12px 0';
      var skip = el('button', 'btn small', 'Пропустить');
      skip.onclick = finish;
      row.appendChild(skip);
      if (i > 0) {
        var prev = el('button', 'btn small', 'Назад');
        prev.onclick = () => {
          i--;
          render();
        };
        row.appendChild(prev);
      }
      var next = el('button', 'btn small primary', i === TOUR.length - 1 ? 'Готово' : 'Далее');
      next.onclick = () => {
        if (i === TOUR.length - 1) finish();
        else {
          i++;
          render();
        }
      };
      row.appendChild(next);
      body.appendChild(row);
      next.focus();
    }
    function finish() {
      markTourDone();
      closeModal(true);
    }
    render();
  }

  // п.153: онбординг покупателя — 3 шага (ник → статистика → виджет),
  // без демо-данных. Тур П4 переиспользуется (showTour), не дублируется.
  function showOnboarding(state) {
    var step = state?.step;
    // Неизвестный/повреждённый шаг — честно с начала, а не шаг 3.
    if (step !== 'nickname' && step !== 'stats' && step !== 'widget') step = 'nickname';
    var body = modal('Добро пожаловать в Blitz Stats', markOnboardingDone, { hideClose: true });
    function done() {
      markOnboardingDone();
      closeModal(true);
    }
    function row(buttons) {
      var r = el('div');
      r.style.cssText = 'display:flex;gap:8px;margin:12px 0;flex-wrap:wrap';
      buttons.forEach((b) => {
        r.appendChild(b);
      });
      body.appendChild(r);
      return r;
    }
    function btn(label, primary, onclick) {
      var b = el('button', 'btn small' + (primary ? ' primary' : ''), label);
      b.onclick = onclick;
      return b;
    }
    if (step === 'nickname') {
      body.appendChild(el('h3', '', 'Шаг 1 из 3 — ваш ник в игре'));
      body.appendChild(
        el(
          'p',
          '',
          'Введите ник точно как в игре. Если наберёте в русской раскладке — поправим сами.',
        ),
      );
      var input = el('input');
      input.type = 'text';
      input.maxLength = 64;
      input.placeholder = 'Ник в игре';
      input.setAttribute('aria-label', 'Ник в игре');
      input.style.cssText = 'width:100%;margin:8px 0';
      body.appendChild(input);
      var msg = el('div', 'hint');
      body.appendChild(msg);
      row([
        btn('Пропустить', false, done),
        btn('Далее', true, async () => {
          var nick = input.value.trim();
          if (nick.length < 2) {
            msg.textContent = 'Введите ник — минимум 2 символа, как в игре.';
            return;
          }
          try {
            if (window.blitz?.saveSettings)
              await window.blitz.saveSettings({ nickname: nick, onboardingStarted: true });
          } catch (_e) {
            msg.textContent =
              'Не удалось сохранить ник. Приложение доступно без настройки — ' +
              'попробуйте ещё раз или нажмите «Пропустить».';
            return;
          }
          showOnboarding({ step: 'stats' });
        }),
      ]);
      input.focus();
    } else if (step === 'stats') {
      body.appendChild(el('h3', '', 'Шаг 2 из 3 — ключ API и аккаунт'));
      body.appendChild(
        el(
          'p',
          '',
          'Живые цифры тянет официальный API по вашему бесплатному ключу API (application_id из кабинета разработчика Wargaming). Порядок такой: 1) введите ключ API на экране входа в «Варианте 2» и нажмите «Сохранить ключ» — ключ сначала проверяется; 2) найдите свой аккаунт по нику и выберите его. Без ключа и выбранного аккаунта статистики нет: приложение открывается пустым экраном входа, чужие данные не подставляются.',
        ),
      );
      row([
        btn('Пропустить', false, done),
        btn('Ввести ключ API', true, () => {
          done();
          setTimeout(() => {
            var inp = document.getElementById('inKeyLogin');
            if (inp) {
              inp.scrollIntoView({ block: 'center' });
              inp.focus();
            }
          }, 50);
        }),
        btn('Показать тур по интерфейсу', false, () => {
          saveSettingsSafe({ onboardingDone: true });
          showTour();
        }),
        btn('Далее', true, () => showOnboarding({ step: 'widget' })),
      ]);
    } else if (step === 'widget') {
      body.appendChild(el('h3', '', 'Шаг 3 из 3 — виджет поверх игры'));
      body.appendChild(
        el(
          'p',
          '',
          'Компактная плашка с винрейтом и уроном сессии рядом с игрой. Цифры появятся после ввода ключа API и выбора аккаунта; до этого в виджете честные «—». Включается и выключается горячей клавишей из настроек.',
        ),
      );
      row([
        btn('Не сейчас', false, done),
        btn('Включить виджет', true, () => {
          done();
          try {
            var r = window.blitz?.setWidgetMode?.(true);
            if (r && typeof r.catch === 'function')
              r.catch((e) => {
                if (typeof noteSwallowedError === 'function') noteSwallowedError(e);
              });
          } catch (_e) {
            /* виджет включается и из настроек */
          }
        }),
      ]);
    }
  }
  window.__blitzShowOnboarding = showOnboarding; // крючок скриншот-проверки
  function showHelp() {
    var body = modal('Справка');
    var input = el('input');
    input.type = 'search';
    input.placeholder = 'Поиск по справке';
    input.setAttribute('aria-label', 'Поиск по справке');
    input.style.cssText = 'width:100%;margin-bottom:12px';
    var list = el('div');
    function render(rawQ) {
      var q = (rawQ || '').trim().toLowerCase();
      list.innerHTML = '';
      HELP.filter((a) => !q || (a[0] + ' ' + a[1]).toLowerCase().indexOf(q) >= 0).forEach((a) => {
        list.appendChild(el('h3', '', a[0]));
        list.appendChild(el('p', '', a[1]));
      });
      if (!list.children.length) list.appendChild(el('p', '', 'Ничего не нашлось.'));
    }
    input.oninput = () => {
      render(input.value);
    };
    body.appendChild(input);
    body.appendChild(list);
    var tourBtn = el('button', 'btn small', 'Показать тур по интерфейсу');
    tourBtn.onclick = showTour;
    body.appendChild(tourBtn);
    render('');
    input.focus();
  }
  function showFeedback() {
    var body = modal('Обратная связь');
    var kind = el('select');
    kind.setAttribute('aria-label', 'Тип сообщения');
    [
      ['bug', 'Ошибка'],
      ['idea', 'Идея'],
      ['vote', 'Голосование: что развивать'],
      ['other', 'Другое'],
    ].forEach((o) => {
      var opt = el('option', '', o[1]);
      opt.value = o[0];
      kind.appendChild(opt);
    });
    var vote = el('select');
    vote.setAttribute('aria-label', 'Вариант голосования');
    [
      ['widget', 'Виджет'],
      ['stats', 'Статистика'],
      ['quests', 'Квесты'],
      ['ai', 'ИИ-анализ'],
      ['site', 'Сайт'],
    ].forEach((o) => {
      var opt = el('option', '', o[1]);
      opt.value = o[0];
      vote.appendChild(opt);
    });
    vote.style.display = 'none';
    kind.onchange = () => {
      vote.style.display = kind.value === 'vote' ? '' : 'none';
    };
    var text = el('textarea');
    text.rows = 5;
    text.maxLength = 2000;
    text.placeholder = 'Опишите коротко';
    text.setAttribute('aria-label', 'Текст сообщения');
    text.style.cssText = 'width:100%;margin:10px 0';
    var msg = el('div', 'hint');
    // Набранный, но не отправленный текст Esc/фон/«Закрыть» не теряют
    // молча: первое закрытие предупреждает, второе — осознанный отказ.
    var discardWarned = false;
    text.oninput = () => {
      discardWarned = false;
    };
    modalGuard = () => {
      if (!text.value.trim() || discardWarned) return true;
      discardWarned = true;
      msg.textContent =
        'Текст ещё не отправлен. Нажмите «Отправить» или закройте ещё раз, чтобы выйти без отправки.';
      return false;
    };
    var send = el('button', 'btn small primary', 'Отправить');
    send.onclick = async () => {
      send.disabled = true;
      try {
        var r = await window.blitz.sendFeedback({
          kind: kind.value,
          vote: vote.value,
          text: text.value,
        });
        msg.textContent = r?.ok ? 'Спасибо, отправлено.' : r?.message || 'Не удалось отправить.';
        if (r?.ok) {
          text.value = '';
          discardWarned = false;
          // Закрываем только эту же модалку и только если покупатель не
          // начал писать новое сообщение за эти 900 мс.
          var thisModal = document.getElementById('a4Modal');
          setTimeout(() => {
            if (document.getElementById('a4Modal') === thisModal && !text.value.trim())
              closeModal(true);
          }, 900);
        }
      } catch (_e) {
        msg.textContent = 'Не удалось отправить.';
      }
      send.disabled = false;
    };
    body.appendChild(kind);
    body.appendChild(vote);
    body.appendChild(text);
    body.appendChild(send);
    body.appendChild(msg);
  }
  function addButton(parent, id, label, onclick) {
    if (!parent || document.getElementById(id)) return;
    var b = el('button', 'btn small', label);
    b.id = id;
    b.setAttribute('aria-label', label);
    b.onclick = onclick;
    parent.appendChild(b);
  }
  function inject() {
    var bundle = document.getElementById('btnExportBundleExe');
    if (bundle?.parentElement) {
      var parent = bundle.parentElement;
      addButton(parent, 'btnA4SettingsExport', 'Экспорт настроек', async () => {
        var m = document.getElementById('bundleMsgExe');
        try {
          var r = await window.blitz.exportSettings();
          if (m)
            m.textContent = r?.ok ? 'Настройки сохранены (без ключей).' : r?.message || 'Отменено.';
        } catch (_e) {
          if (m) m.textContent = 'Не удалось экспортировать настройки.';
        }
      });
      addButton(parent, 'btnA4SettingsImport', 'Импорт настроек', async () => {
        var m = document.getElementById('bundleMsgExe');
        try {
          if (
            typeof window.askDestructive === 'function' &&
            !(await window.askDestructive('import-settings'))
          )
            return; // ПД: импорт с перезаписью — только после подтверждения
          var r = await window.blitz.importSettings();
          if (m) m.textContent = r?.message || (r?.ok ? 'Настройки импортированы.' : 'Отменено.'); // ПМ: честный список пропущенного
        } catch (_e) {
          if (m) m.textContent = 'Не удалось импортировать настройки.';
        }
      });
      addButton(parent, 'btnA4AccountCard', 'Карточка аккаунта PNG', async () => {
        var m = document.getElementById('bundleMsgExe');
        try {
          var r = await window.blitz.accountCardPng({ mode: 'copy' });
          if (m)
            m.textContent = r?.ok ? 'Карточка скопирована в буфер.' : r?.message || 'Не удалось.';
        } catch (_e) {
          if (m) m.textContent = 'Не удалось сделать карточку аккаунта.';
        }
      });
      addButton(parent, 'btnA4Feedback', 'Обратная связь', showFeedback);
    }
    // Справка встаёт рядом с «Настройки» (btnSettings/btnSettingsWelcome),
    // иначе недостижима.
    var anchor =
      document.getElementById('btnSettings') || document.getElementById('btnSettingsWelcome');
    if (anchor?.parentElement) {
      addButton(anchor.parentElement, 'btnA4Help', 'Справка', showHelp);
    }
  }
  // Наблюдатель нужен, пока живёт окно: render() пересоздаёт шапку и
  // карточки, кнопки надо возвращать. Но он ограничен #app (не весь
  // body), всплески мутаций одного render() схлопываются в один inject,
  // а при закрытии окна наблюдатель отключается.
  var injectQueued = false;
  var observer = new MutationObserver(() => {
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
  observer.observe(document.getElementById('app') || document.body, {
    childList: true,
    subtree: true,
  });
  if (typeof window.addEventListener === 'function') {
    window.addEventListener('pagehide', () => observer.disconnect());
  }
  inject();
  // Тур — один раз при первом запуске (флаг в настройках + localStorage).
  setTimeout(() => {
    var done = false;
    try {
      done = localStorage.getItem('blitzTourDone') === '1';
    } catch (_e) {
      /* ignore */
    }
    if (window.blitz?.getState) {
      window.blitz
        .getState()
        .then((s) => {
          if (s?.a13?.onboarding?.show) {
            showInvite(
              'Добро пожаловать в Blitz Stats. Приложение уже доступно, настройка займёт минуту.',
              'Начать настройку',
              () => showOnboarding(s.a13.onboarding),
              markOnboardingDone,
            );
            return;
          }
          if (done) return;
          if (s?.tourDone) {
            try {
              localStorage.setItem('blitzTourDone', '1');
            } catch (_e) {
              /* ignore */
            }
            return;
          }
          if (s?.account)
            showInvite(
              'Короткий тур по вкладкам Blitz Stats.',
              'Показать тур',
              showTour,
              markTourDone,
            );
        })
        .catch(() => {
          /* тур не должен ломать старт */
        });
    }
  }, 1500);
  // Deep-link (п.80): main шлёт {action:'tab',tab}; ПBC5-230 — renderer
  // честно обрабатывает и tank/widget (parseDeepLink их производит, HELP
  // обещает blitz-stats://tank/123), а не молча игнорирует.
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
  if (window.blitz?.onDeepLink) {
    window.blitz.onDeepLink((link) => {
      if (!link || typeof link !== 'object') return;
      var ids = {
        main: 'tabMain',
        session: 'tabSession',
        vehicles: 'tabVehicles',
        progress: 'tabProgress',
      };
      if (link.action === 'tab' && ids[link.tab]) {
        var b = document.getElementById(ids[link.tab]);
        if (b) b.click();
        else deepLinkToast('Ссылка blitz-stats://: вкладка недоступна на этом экране.');
      } else if (link.action === 'tank') {
        var tankId =
          typeof link.tankId === 'number' ||
          (typeof link.tankId === 'string' && link.tankId.trim() !== '')
            ? Number(link.tankId)
            : NaN;
        if (!Number.isInteger(tankId) || tankId <= 0) {
          deepLinkToast('Ссылка blitz-stats://tank/: некорректный ID танка.');
        } else if (typeof window.openTankCard === 'function') {
          window.openTankCard(tankId);
        } else if (window.blitz.openTankCard) {
          window.blitz.openTankCard(tankId);
        } else {
          deepLinkToast('Карточка танка недоступна на этом экране.');
        }
      } else if (link.action === 'widget') {
        if (window.blitz.setWidgetMode) window.blitz.setWidgetMode(true);
        else {
          var w = document.getElementById('btnWidget');
          if (w) w.click();
          else deepLinkToast('Виджет недоступен на этом экране.');
        }
      } else if (link.tab === 'diagnostics') {
        // Диагностика — своя кнопка шапки (Настройки → Диагностика).
        var d = document.getElementById('btnDiagDot');
        if (d) d.click();
      } else if (link.tab === 'settings') {
        // Настройки — кнопка «Настройки», а не отчёт/диагностика.
        var s =
          document.getElementById('btnSettings') || document.getElementById('btnSettingsWelcome');
        if (s) s.click();
      } else {
        deepLinkToast('Ссылка blitz-stats:// не распознана.');
      }
    });
  }
})();
