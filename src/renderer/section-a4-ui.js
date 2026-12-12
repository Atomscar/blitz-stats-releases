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
  function modal(title, onClose) {
    closeModal(true);
    modalOnClose = typeof onClose === 'function' ? onClose : null;
    var back = el('div');
    back.id = 'a4Modal';
    back.setAttribute('role', 'dialog');
    back.setAttribute('aria-modal', 'true');
    back.setAttribute('aria-label', title);
    back.style.cssText =
      'position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:9999;display:flex;align-items:center;justify-content:center';
    var box = el('div', 'card');
    box.style.cssText = 'max-width:520px;width:92%;max-height:84vh;overflow-y:auto;padding:20px';
    var h = el('h2', '', title);
    h.style.marginTop = '0';
    var body = el('div');
    var close = el('button', 'btn small', 'Закрыть');
    close.setAttribute('aria-label', 'Закрыть');
    close.onclick = () => closeModal();
    box.appendChild(h);
    box.appendChild(body);
    box.appendChild(close);
    back.appendChild(box);
    back.addEventListener('click', (ev) => {
      if (ev.target === back) closeModal();
    });
    document.body.appendChild(back);
    close.focus();
    return body;
  }
  function closeModal(silent) {
    var m = document.getElementById('a4Modal');
    if (m) m.remove();
    var cb = modalOnClose;
    modalOnClose = null;
    // Закрытие крестиком/Esc/кликом по фону — тоже завершение:
    // онбординг и тур не должны возвращаться при каждом запуске.
    if (cb && !silent) cb();
  }
  function markTourDone() {
    try {
      localStorage.setItem('blitzTourDone', '1');
    } catch (_e) {
      /* ignore */
    }
    if (window.blitz?.saveSettings) window.blitz.saveSettings({ tourDone: true });
  }
  function markOnboardingDone() {
    if (window.blitz?.saveSettings) window.blitz.saveSettings({ onboardingDone: true });
  }
  // Первый запуск НЕ блокирует приложение модалкой: покупатель сразу
  // видит интерфейс и настройки, а онбординг/тур предлагает
  // необязательная плашка снизу. Модалка открывается только по клику.
  function showInvite(text, actionLabel, onAction, onDismiss) {
    var old = document.getElementById('a4Invite');
    if (old) old.remove();
    var bar = el('div', 'card');
    bar.id = 'a4Invite';
    bar.setAttribute('role', 'region');
    bar.setAttribute('aria-label', text);
    bar.style.cssText =
      'position:fixed;left:50%;transform:translateX(-50%);bottom:18px;z-index:9998;' +
      'max-width:560px;width:92%;display:flex;gap:10px;align-items:center;padding:12px 16px';
    var label = el('span', '', text);
    label.style.cssText = 'flex:1';
    var action = el('button', 'btn small primary', actionLabel);
    action.onclick = () => {
      bar.remove();
      onAction();
    };
    var dismiss = el('button', 'btn small', 'Пропустить');
    dismiss.onclick = () => {
      bar.remove();
      onDismiss();
    };
    bar.appendChild(label);
    bar.appendChild(action);
    bar.appendChild(dismiss);
    document.body.appendChild(bar);
  }
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') closeModal();
  });
  function showTour() {
    var i = 0;
    var body = modal('Знакомство с Blitz Stats', markTourDone);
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
    var step = (state && state.step) || 'nickname';
    var body = modal('Добро пожаловать в Blitz Stats', markOnboardingDone);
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
          if (window.blitz?.saveSettings)
            await window.blitz.saveSettings({ nickname: nick, onboardingStarted: true });
          showOnboarding({ step: 'stats' });
        }),
      ]);
      input.focus();
    } else if (step === 'stats') {
      body.appendChild(el('h3', '', 'Шаг 2 из 3 — статистика'));
      body.appendChild(
        el(
          'p',
          '',
          'Живые цифры тянет официальный API по вашему бесплатному ключу (настройки → ключ). Без ключа статистика не выдумывается — будут честные «—». Короткий тур покажет вкладки.',
        ),
      );
      row([
        btn('Пропустить', false, done),
        btn('Показать тур по интерфейсу', false, () => {
          if (window.blitz?.saveSettings) window.blitz.saveSettings({ onboardingDone: true });
          showTour();
        }),
        btn('Далее', true, () => showOnboarding({ step: 'widget' })),
      ]);
    } else {
      body.appendChild(el('h3', '', 'Шаг 3 из 3 — виджет поверх игры'));
      body.appendChild(
        el(
          'p',
          '',
          'Компактная плашка с винрейтом и уроном сессии рядом с игрой. Включается и выключается горячей клавишей из настроек.',
        ),
      );
      row([
        btn('Не сейчас', false, done),
        btn('Включить виджет', true, () => {
          done();
          if (window.blitz?.setWidgetMode) window.blitz.setWidgetMode(true);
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
    function render(q) {
      list.innerHTML = '';
      HELP.filter(
        (a) => !q || (a[0] + ' ' + a[1]).toLowerCase().indexOf(q.toLowerCase()) >= 0,
      ).forEach((a) => {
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
        if (r?.ok) setTimeout(closeModal, 900);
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
        var r = await window.blitz.exportSettings();
        var m = document.getElementById('bundleMsgExe');
        if (m)
          m.textContent = r?.ok ? 'Настройки сохранены (без ключей).' : r?.message || 'Отменено.';
      });
      addButton(parent, 'btnA4SettingsImport', 'Импорт настроек', async () => {
        if (
          typeof window.askDestructive === 'function' &&
          !(await window.askDestructive('import-settings'))
        )
          return; // ПД: импорт с перезаписью — только после подтверждения
        var r = await window.blitz.importSettings();
        var m = document.getElementById('bundleMsgExe');
        if (m) m.textContent = r?.message || (r?.ok ? 'Настройки импортированы.' : 'Отменено.'); // ПМ: честный список пропущенного
      });
      addButton(parent, 'btnA4AccountCard', 'Карточка аккаунта PNG', async () => {
        var r = await window.blitz.accountCardPng({ mode: 'copy' });
        var m = document.getElementById('bundleMsgExe');
        if (m)
          m.textContent = r?.ok ? 'Карточка скопирована в буфер.' : r?.message || 'Не удалось.';
      });
      addButton(parent, 'btnA4Feedback', 'Обратная связь', showFeedback);
    }
    var report = document.getElementById('btnReportHeaderExe');
    if (report?.parentElement) {
      addButton(report.parentElement, 'btnA4Help', 'Справка', showHelp);
    }
  }
  var observer = new MutationObserver(inject);
  observer.observe(document.body, { childList: true, subtree: true });
  inject();
  // Тур — один раз при первом запуске (флаг в настройках + localStorage).
  setTimeout(() => {
    var done = false;
    try {
      done = localStorage.getItem('blitzTourDone') === '1';
    } catch (_e) {
      /* ignore */
    }
    if (window.blitz && window.blitz.getState) {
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
  // Deep-link вкладок (п.80): main шлёт {action:'tab',tab}.
  if (window.blitz?.onDeepLink) {
    window.blitz.onDeepLink((link) => {
      if (!link) return;
      var ids = { main: 'tabMain', session: 'tabSession', vehicles: 'tabVehicles' };
      if (link.action === 'tab' && ids[link.tab]) {
        var b = document.getElementById(ids[link.tab]);
        if (b) b.click();
      } else if (link.tab === 'diagnostics' || link.tab === 'settings') {
        var r = document.getElementById('btnReportHeaderExe');
        if (r) r.click();
      }
    });
  }
})();
