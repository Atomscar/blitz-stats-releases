// Blitz Stats — экраны раздела А4 (2.2.8, П4): тур первого запуска (п.63), онбординг покупателя (п.153), справка и обратная связь/
// голосование (п.73/75). Выделено из section-a4-ui.js распилом
// ≤600 строк (2.3.0) дословно; ядро (модалка, плашка, кнопки,
// MutationObserver, deep-link) осталось в section-a4-ui.js и
// передаёт сюда хелперы через init(deps) до первого вызова.

(() => {
  if (window.__blitzA4Screens) return;
  var el;
  var modal;
  var closeModal;
  var markTourDone;
  var markOnboardingDone;
  var setModalGuard;
  var TOUR = [
    ['Статистика', 'Винрейт, урон и точность по периодам. Цифры — только официальные.'],
    [
      'Сессия',
      'Бои с запуска отслеживания (сессия переживает перезапуск, сброс — на вкладке «Сессия»): винрейт сессии, танки, серия побед.',
    ],
    ['Техника', 'Топ танков, знаки классности и сравнение лоб в лоб.'],
    ['Прогресс', 'Эволюция, цели, рекорды, медали и разбор боёв по реплеям.'],
    ['Игры', 'Викторина и случайный танк: проверьте знание техники.'], // П23BX-GS02
    ['Виджет', 'Компактная плашка поверх игры: горячая клавиша в настройках.'],
    [
      'Настройки',
      'Ключ, автозапуск, бета-канал и экспорт настроек. Справка — кнопка «Справка» в шапке рядом с настройками.',
    ], // П27IH-YX06
  ];
  var HELP = [
    [
      'Ключ и вход',
      'Ключ нужен для живых данных и хранится только на этом ПК; ключ не отправляется никуда, кроме API Wargaming (application_id уходит в каждый запрос Wargaming). Как создать бесплатный ключ: 1) откройте кабинет разработчика Wargaming — developers.wargaming.net/applications — и войдите в свой аккаунт; 2) нажмите «Создать приложение», название любое, тип — Mobile; 3) скопируйте application_id созданного приложения и вставьте его в поле ключа API на экране входа. Первый запуск после ключа: выберите регион своего аккаунта (EU, NA или Asia) до поиска — регион выбирается в поиске по нику, по умолчанию EU; затем найдите игрока по нику и выберите его в выдаче. Можно также войти через Wargaming на экране входа.',
    ],
    ['Виджет', 'Плашка поверх игры: включение и горячая клавиша — в настройках виджета.'],
    ['Сессия', 'Сессия считается с запуска отслеживания. Сброс — на вкладке «Сессия».'],
    ['Обновления', 'Проверка и бета-канал — в настройках.'],
    ['Настройки: экспорт и импорт', 'Файл настроек не содержит ключей и лицензии.'],
    ['Карточка PNG', 'Карточка аккаунта копируется в буфер или сохраняется файлом.'],
    [
      'Ссылки blitz-stats://',
      'blitz-stats://tab/session открывает вкладку, blitz-stats://tank/123 — танк.',
    ],
    // П23BX-GS05: триал/офлайн как на вебе; диагностика — вкладка настроек.
    [
      'Пробный период и лицензия Pro',
      'Триал — 3 дня бесплатно, один раз на ПК и email: запускается вручную на вкладке «Лицензия» в настройках, 3 дня считаются с момента запуска. Лицензия Pro привязывается к одному ПК (2 из 3 компонентов железа); при смене железа деактивируйте привязку в настройках лицензии или напишите продавцу — перенос бесплатный: до 2 бесплатных переносов привязки за 12 месяцев. После онлайн-проверки лицензия работает офлайн до 14 дней.',
    ],
    [
      'Офлайн',
      'Без сети приложение показывает последнюю сессию и сохранённую статистику с честной датой; живые данные появятся при восстановлении связи.',
    ],
    ['Диагностика', 'Настройки → Диагностика — здоровье приложения и форма сообщения.'],
    [
      'Метрики: WN8, винрейт, знаки, периоды',
      'WN8 — рейтинг по эталонным средним танков (742 танка: 655 эталонных значений + 87 оценок-медиан); 1000 — эталонное среднее, шкала: до 300 — «Очень плохо», 300+ «Плохо», 450+ «Ниже среднего», 650+ «Средне», 900+ «Выше среднего», 1200+ «Хорошо», 1600+ «Очень хорошо», 2000+ «Отлично», 2450+ «Единорог», 2900+ «Супер-единорог». Винрейт — победы / бои за выбранный период, средний урон — весь урон / бои; цвета по порогам (по умолчанию винрейт 70/60/50/40%, урон 2200/1800/1400/1000). Знак классности — иконка степени: III, II, I класс и «Мастер»; «?» — значение неизвестно, не «без знака». Периоды: сессия, сегодня с 05:00, 7/30/60/90/365 дней — прирост по снимкам, всё время — карьера, свой период — свои даты.',
    ],
  ];
  // П27IH-YX04: адрес кабинета — ссылка-копирование. Внешние переходы
  // из главного окна запрещены политикой навигации (main.js), поэтому
  // клик честно копирует адрес в буфер, а не обещает открытие; href
  // настоящий — адрес копируется и через контекстное меню ссылки.
  var DEV_CABINET_URL = 'https://developers.wargaming.net/applications';
  function devCabinetLink() {
    var a = document.createElement('a');
    a.href = DEV_CABINET_URL;
    a.textContent = 'developers.wargaming.net/applications';
    a.title = 'Нажмите, чтобы скопировать адрес кабинета разработчика';
    a.setAttribute(
      'aria-label',
      'Скопировать адрес кабинета разработчика Wargaming: developers.wargaming.net/applications',
    );
    a.onclick = (e) => {
      e.preventDefault();
      a._bsCopyGen = (a._bsCopyGen || 0) + 1;
      var copyGenZAC = a._bsCopyGen; /* DH0944D16-ZAC08 */
      var done = (ok) => {
        if (a._bsCopyGen !== copyGenZAC) return;
        a.textContent = ok
          ? '✓ Адрес скопирован: developers.wargaming.net/applications'
          : 'Не удалось скопировать — адрес: developers.wargaming.net/applications';
        if (a._bsDevTimer) clearTimeout(a._bsDevTimer); // П29QT29-QT02
        a._bsDevTimer = setTimeout(() => {
          a._bsDevTimer = null;
          a.textContent = 'developers.wargaming.net/applications';
        }, 2500);
      };
      try {
        if (typeof copyTextHC10 === 'function') {
          copyTextHC10(DEV_CABINET_URL).then(done, () => {
            done(false);
          });
        } else if (navigator.clipboard?.writeText) {
          globalThis.__bsCopyReg = globalThis.__bsCopyReg || { gen: 0, lastGen: 0, lastText: null };
          const regVP09 =
            globalThis.__bsCopyReg; /* ПDH0509D16-VP09 реестр поколений и дедлайн, как companion */
          const genVP09 = ++regVP09.gen;
          const startedVP09 = Date.now(); /* П23CR232 начало для сверки сброса с main */
          let timedOutVP09 = false;
          const writeVP09 = (() => {
            const w = navigator.clipboard.writeText(DEV_CABINET_URL);
            return w && typeof w.then === 'function' ? w : Promise.reject(new Error('clipboard'));
          })(); // ПDH0314D16-UF01 sweep: не-промис — отказ, не успех
          writeVP09.then(
            () => {
              if (
                regVP09.lastGen > genVP09 &&
                (regVP09.lastText || regVP09.lastUnknown) &&
                regVP09.lastText !== DEV_CABINET_URL
              ) {
                const restoreLocal232 = () => {
                  try {
                    Promise.resolve(navigator.clipboard.writeText(regVP09.lastText || '')).catch(
                      (_e) => {
                        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
                      },
                    );
                  } catch (_e) {
                    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
                  }
                };
                // П23CR232: служебный экран перед локальным восстановлением
                // сверяется с main — сброс реестра после начала копирования
                // гасит локальный реестр, прежняя копия не возвращается.
                let queried232 = false;
                try {
                  const api232 = typeof window !== 'undefined' ? window.blitz : null;
                  if (api232 && typeof api232.copyRegistry === 'function') {
                    queried232 = true;
                    Promise.resolve(
                      api232.copyRegistry({
                        action: 'restore',
                        text: DEV_CABINET_URL,
                        since: startedVP09,
                      }),
                    ).then(
                      (latest) => {
                        if (latest && latest.reset) {
                          regVP09.gen += 1;
                          regVP09.lastGen = regVP09.gen;
                          regVP09.lastText = null;
                          regVP09.lastUnknown = true;
                          regVP09.lastRestore = null;
                        } else if (!(latest && latest.restored)) restoreLocal232();
                      },
                      () => restoreLocal232(),
                    );
                  }
                } catch (_e) {
                  if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
                }
                if (!queried232) restoreLocal232();
              } else if (timedOutVP09 && !(regVP09.lastGen > genVP09)) {
                regVP09.lastGen = genVP09;
                regVP09.lastText = DEV_CABINET_URL;
                regVP09.lastUnknown = false;
              }
            },
            () => {},
          ); /* ПDH0144D17-ZLW01 старое поколение после более нового успеха не откатывает буфер и реестр */
          Promise.race([
            writeVP09,
            new Promise((_, rej) =>
              setTimeout(() => {
                timedOutVP09 = true;
                rej(new Error('clipboard timeout'));
              }, 2000),
            ),
          ]).then(
            () => {
              if (regVP09.lastGen > genVP09 && regVP09.lastText !== DEV_CABINET_URL) {
                done(false);
                return;
              }
              regVP09.lastGen = genVP09;
              regVP09.lastText = DEV_CABINET_URL;
              regVP09.lastUnknown = false;
              done(true);
            } /* ПDH0144D17-ZLW01 */,
            () => {
              done(false);
            },
          );
        } else done(false);
      } catch (_e) {
        done(false);
      }
    };
    a.onauxclick = (e) => {
      if (e.button === 1) a.onclick(e);
    }; // ПDH0609D16-WD02 средний клик — та же копия, как статичная ссылка
    var p = el('p', 'hint');
    p.appendChild(document.createTextNode('Адрес кабинета (нажмите, чтобы скопировать): '));
    p.appendChild(a);
    return p;
  }
  function showTour() {
    var i = 0;
    var body = modal('Знакомство с Blitz Stats', markTourDone, { hideClose: true });
    if (!body) return; // FXR19-230: guard не дал заменить модалку
    function render() {
      body.innerHTML = '';
      // П25CX-QU02: шаг назван диалогу (aria-labelledby/describedby) и
      // фокус на заголовок шага — диктор читает шаг без Shift+Tab.
      var head = el('h3', '', TOUR[i][0] + ' (' + (i + 1) + '/' + TOUR.length + ')');
      head.id = 'a4TourStepTitle';
      head.tabIndex = -1;
      var text = el('p', '', TOUR[i][1]);
      text.id = 'a4TourStepText';
      var dlg = document.getElementById('a4Modal');
      if (dlg) {
        dlg.setAttribute('aria-labelledby', 'a4TourStepTitle');
        dlg.setAttribute('aria-describedby', 'a4TourStepText');
      }
      body.appendChild(head);
      body.appendChild(text);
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
      head.focus(); // П25CX-QU02
    }
    function finish() {
      markTourDone();
      closeModal(true);
    }
    render();
  }

  // п.153: онбординг покупателя — 3 шага (ник → статистика → виджет),
  // без демо-данных. Тур П4 переиспользуется (showTour), не дублируется.
  // П23BJ-FH05: ник в русской раскладке показывается исправленным на
  // всех шагах, а не только сохраняется исправленным в main.
  function nickLatinOf(nick) {
    var ru = 'йцукенгшщзхъфывапролджэячсмитьбюё';
    var en = "qwertyuiop[]asdfghjkl;'zxcvbnm,.`";
    return [...String(nick || '')]
      .map((ch) => {
        var i = ru.indexOf(ch.toLowerCase());
        if (i < 0) return ch;
        return ch === ch.toUpperCase() ? en[i].toUpperCase() : en[i];
      })
      .join('');
  }
  function showOnboarding(state) {
    var step = state?.step;
    if (state && typeof state.nickname === 'string') {
      state = { ...state, nickname: nickLatinOf(state.nickname) };
    }
    // Неизвестный/повреждённый шаг — честно с начала, а не шаг 3.
    if (step !== 'nickname' && step !== 'stats' && step !== 'widget') step = 'nickname';
    var body = modal('Добро пожаловать в Blitz Stats', markOnboardingDone, { hideClose: true });
    if (!body) return; // FXR19-230
    var thisModal = document.getElementById('a4Modal');
    var doneBusyUD05 = false; // ПDH0304D16-UD05
    function warnSaveFailedUD05() {
      if (document.getElementById('a4Modal') !== thisModal) return;
      if (!body.querySelector('[data-onb-save-failed]')) {
        const warn = el(
          'p',
          'hint',
          'Не удалось сохранить завершение настройки — приглашение может вернуться при следующем запуске. Попробуйте ещё раз.',
        );
        warn.setAttribute('data-onb-save-failed', '1');
        warn.setAttribute('role', 'alert');
        body.appendChild(warn);
      }
    }
    async function done() {
      // ПDH0304D16-UD05: busy на время сохранения и сверка модалки —
      // устаревший «Пропустить» следующий шаг не закрывает, двойной
      // клик не сохраняет завершение дважды.
      if (doneBusyUD05) return;
      doneBusyUD05 = true;
      try {
        // П29RI29-RI05 sweep: отказ сохранения назван, модалка не закрывается молча.
        const ok = await markOnboardingDone();
        if (ok === false) {
          warnSaveFailedUD05();
          return;
        }
        if (document.getElementById('a4Modal') !== thisModal) return;
        closeModal(true);
      } catch (_e) {
        warnSaveFailedUD05();
      } finally {
        doneBusyUD05 = false;
      }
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
          'Введите ник точно как в игре. Если наберёте в русской раскладке — поправим сами. Регион аккаунта (EU, NA или Asia) выбирается на экране входа в поиске по нику, по умолчанию EU: если ваш аккаунт не европейский, смените регион там до поиска и входа.',
        ),
      );
      var input = el('input');
      input.type = 'text';
      input.maxLength = 64;
      if (typeof state?.nickname === 'string') input.value = state.nickname;
      input.setAttribute('autocapitalize', 'off');
      input.setAttribute('autocorrect', 'off');
      input.setAttribute('spellcheck', 'false');
      input.placeholder = 'Ник в игре';
      input.setAttribute('aria-label', 'Ник в игре');
      input.style.cssText = 'width:100%;margin:8px 0';
      body.appendChild(input);
      var msg = el('div', 'hint');
      msg.setAttribute('role', 'status');
      msg.setAttribute('aria-live', 'polite'); // П26EA-TT01: предупреждение guard и ошибки объявляются диктору
      body.appendChild(msg);
      var nextBtn = btn('Далее', true, async () => {
        if (nextBtn.disabled) return;
        var nick = input.value.trim();
        // DH0514-AW05: та же проверка, что ядро normalizeOnboardingNickname:
        // латиница/цифры/подчёркивание; кириллица русской раскладки
        // отображается в латиницу (main поправит), «!!»/«ёё»/«..»/«--»
        // останавливаются здесь, а не уходят на шаг ключа несохранёнными.
        var nickLatin = nickLatinOf(nick);
        if (!/^[A-Za-z0-9][A-Za-z0-9_]{2,23}$/.test(nickLatin)) {
          // П29PM29-PM02 тот же контракт 3–24, что поиск
          msg.textContent =
            nickLatin.length < 3
              ? 'Введите ник — минимум 3 символа, как в игре, без пробелов.'
              : nickLatin.length > 24
                ? 'Ник длиннее 24 символов — введите ник как в игре (максимум 24 символа).'
                : 'Ник содержит недопустимые символы — введите ник как в игре (латиница, цифры, подчёркивание).';
          return;
        }
        if (nextBtn.getAttribute('aria-disabled') === 'true') return;
        nextBtn.setAttribute('aria-disabled', 'true');
        nextBtn.setAttribute('aria-busy', 'true'); // PZ08
        try {
          // FE24: нет saveSettings — ник не сохранён, шаг не пропускаем.
          if (!window.blitz?.saveSettings) throw new Error('saveSettings unavailable');
          var r = await window.blitz.saveSettings({ nickname: nickLatin, onboardingStarted: true }); // П23BJ-FH05
          // HR27-230: ok:'false' строкой — porażka, нужен строгий true.
          if (r?.ok !== true) throw new Error('saveSettings failed');
        } catch (_e) {
          nextBtn.removeAttribute('aria-disabled');
          nextBtn.removeAttribute('aria-busy');
          if (document.getElementById('a4Modal') !== thisModal) return;
          msg.textContent =
            'Не удалось сохранить ник. Приложение доступно без настройки — ' +
            'попробуйте ещё раз или нажмите «Пропустить».';
          return;
        }
        // FXR16-230: «Пропустить»/замена модалки во время await —
        // шаг 2 не открывает модалку заново поверх закрытой.
        if (document.getElementById('a4Modal') !== thisModal) return;
        showOnboarding({ step: 'stats', nickname: nickLatin }); // П23BJ-FH05
      });
      input.onkeydown = (ev) => {
        // DH1519-JC08: Enter IME-композиции и с модификаторами — не шаг.
        if (
          ev &&
          ev.key === 'Enter' &&
          !ev.isComposing &&
          ev.keyCode !== 229 &&
          !ev.ctrlKey &&
          !ev.metaKey &&
          !ev.altKey &&
          !ev.shiftKey &&
          !ev.repeat
        ) {
          ev.preventDefault();
          nextBtn.click();
        }
      };
      row([btn('Пропустить', false, done), nextBtn]);
      input.focus();
    } else if (step === 'stats') {
      body.appendChild(el('h3', '', 'Шаг 2 из 3 — ключ API и аккаунт'));
      if (state?.nickname)
        body.appendChild(el('p', 'hint', 'Ваш ник: ' + nickLatinOf(state.nickname)));
      if (state?.notice) body.appendChild(el('p', 'hint', state.notice));
      body.appendChild(
        el(
          'p',
          '',
          'Настройка не помечается завершённой, пока ключ и аккаунт не введены: если закроете приложение, приглашение вернётся при следующем запуске. Шаг 3 — виджет поверх игры: кнопка «Далее: виджет» ниже, позже виджет включается в настройках и горячей клавишей. Живые цифры тянет официальный API по вашему бесплатному ключу API. Как создать ключ: 1) откройте кабинет разработчика Wargaming — developers.wargaming.net/applications — и войдите в свой аккаунт; 2) нажмите «Создать приложение», название любое, тип — Mobile; 3) скопируйте application_id созданного приложения. Дальше: введите ключ API на экране входа в «Варианте 2» и нажмите «Сохранить ключ» — ключ сначала проверяется; затем найдите свой аккаунт по нику и выберите его. Без ключа и выбранного аккаунта статистики нет: приложение открывается пустым экраном входа, чужие данные не подставляются.',
        ),
      );
      body.appendChild(devCabinetLink()); // П27IH-YX04
      row([
        btn('Назад', false, () => showOnboarding({ step: 'nickname', nickname: state?.nickname })),
        btn('Пропустить', false, done),
        btn('Ввести ключ API', true, () => {
          // GD22-230: нет поля ключа — не закрываем молча с отметкой
          // «готово»: возвращаемся на шаг с честным объяснением.
          closeModal(true);
          setTimeout(async () => {
            // П29RX29-RX04
            // ПLZ8-230: пользователь уже открыл другую модалку —
            // таймер не помечает онбординг завершённым и не крадёт
            // фокус у чужой модалки (наша уже закрыта выше).
            if (document.getElementById('a4Modal')) return;
            var inp = document.getElementById('inKeyLogin');
            if (inp) {
              // П30ZBC06: завершение НЕ помечается до ввода ключа и
              // выбора аккаунта: закрыл приложение у кабинета — при
              // следующем запуске приглашение настройки вернётся;
              // после выбора аккаунта ветеранская миграция закроет флаг.
              inp.scrollIntoView({ block: 'center' });
              inp.focus();
            } else {
              showOnboarding({
                step: 'stats',
                nickname: state?.nickname,
                notice:
                  'Поле ввода ключа сейчас недоступно на этом экране. Откройте экран входа и введите ключ там — настройка не помечена завершённой.',
              });
            }
          }, 50);
        }),
        btn('Показать тур по интерфейсу', false, async () => {
          if (doneBusyUD05) return; // ПDH0304D16-UD05
          doneBusyUD05 = true;
          try {
            const okTour = await markOnboardingDone(); // П29RX29-RX04 отказ сохранения назван, тур молча не прячет онбординг
            if (okTour === false) {
              warnSaveFailedUD05();
              return;
            }
            if (document.getElementById('a4Modal') !== thisModal) return;
            showTour();
          } catch (_e) {
            warnSaveFailedUD05();
          } finally {
            doneBusyUD05 = false;
          }
        }),
        btn('Далее: виджет', false, () =>
          showOnboarding({ step: 'widget', nickname: state?.nickname }),
        ), // П28JX-KI08: одна primary — «Ввести ключ API»
      ]);
    } else if (step === 'widget') {
      body.appendChild(el('h3', '', 'Шаг 3 из 3 — виджет поверх игры'));
      if (state?.nickname)
        body.appendChild(el('p', 'hint', 'Ваш ник: ' + nickLatinOf(state.nickname)));
      body.appendChild(
        el(
          'p',
          '',
          'Компактная плашка с винрейтом и уроном сессии рядом с игрой. Цифры появятся после ввода ключа API и выбора аккаунта; до этого в виджете честные «—». Включается и выключается горячей клавишей из настроек.',
        ),
      );
      var widgetMsg = el('div', 'hint');
      widgetMsg.setAttribute('role', 'status'); // П27HG-YG02: отказ объявляется диктору, как шаг 1
      widgetMsg.setAttribute('aria-live', 'polite');
      body.appendChild(widgetMsg);
      var widgetBtn = btn('Включить виджет', true, () => {
        if (widgetBtn.getAttribute('aria-disabled') === 'true') return;
        widgetBtn.setAttribute('aria-disabled', 'true');
        widgetBtn.setAttribute('aria-busy', 'true'); // DH0514-AW06 + PZ08
        // GD21-230: нет setWidgetMode и нет кнопки виджета — честное
        // сообщение в модалке, а не тихое «готово» без виджета.
        // П23BX-GS07 (остаток Z02): кнопка btnWidget сама зовёт
        // setWidgetMode — без этого API fallback-клик успех не доказывает.
        if (!window.blitz?.setWidgetMode) {
          widgetMsg.textContent =
            'Включение виджета сейчас недоступно. Виджет можно включить позже в настройках — настройка не помечена завершённой.';
          widgetBtn.removeAttribute('aria-disabled');
          widgetBtn.removeAttribute('aria-busy');
          return;
        }
        // MAXR2-Z02: завершаем шаг только после успеха; отказ виден.
        var failWidget = (e) => {
          if (typeof noteSwallowedError === 'function') noteSwallowedError(e);
          // DH0514-AW06: модалка уже чужая/закрыта — чужое не трогаем.
          if (document.getElementById('a4Modal') !== thisModal) return;
          widgetBtn.removeAttribute('aria-disabled');
          widgetBtn.removeAttribute('aria-busy');
          widgetMsg.textContent =
            'Не удалось включить виджет: ' +
            (e?.message ? e.message : 'ошибка приложения') +
            '. Настройка не помечена завершённой — виджет можно включить позже в настройках.';
        };
        try {
          if (window.blitz?.setWidgetMode) {
            var r = window.blitz.setWidgetMode(true);
            if (r && typeof r.then === 'function')
              r.then((res) => {
                // DH0514-AW06: Esc/замена модалки во время await —
                // resolve не закрывает чужую модалку.
                if (document.getElementById('a4Modal') !== thisModal) return;
                if (res && res.ok === false)
                  failWidget(new Error(res.message || 'отказ приложения'));
                else done();
              }, failWidget);
            else if (document.getElementById('a4Modal') === thisModal) done();
          } else {
            // П23BX-GS07: шаг завершается только после проверенного
            // успеха; здесь проверить нечем — честный отказ, не done().
            failWidget(new Error('включение виджета недоступно'));
          }
        } catch (_e) {
          failWidget(_e);
        }
      });
      row([
        btn('Назад', false, () => showOnboarding({ step: 'stats', nickname: state?.nickname })),
        btn('Не сейчас', false, done),
        widgetBtn,
      ]);
    }
  }
  function showHelp() {
    var body = modal('Справка');
    if (!body) return; // FXR19-230
    var input = el('input');
    input.type = 'search';
    input.placeholder = 'Поиск по справке';
    input.setAttribute('aria-label', 'Поиск по справке');
    input.style.cssText = 'width:100%;margin-bottom:12px';
    var list = el('div');
    // П23BX-GS04: поиск как на вебе — по словам, ё нормализуется,
    // счёт найденного объявляется скринридеру (aria-live).
    var helpCount = el('p', '', '');
    helpCount.setAttribute('aria-live', 'polite');
    function render(rawQ) {
      var norm = (t) =>
        String(t || '')
          .normalize('NFD')
          .replace(/([A-Za-z0-9])[\u0300-\u036f]+/g, '$1')
          .replace(/([А-Яа-яЁёІіЇїЄєҐґ])[\u0300\u0301\u0308]+/g, '$1')
          .normalize('NFC')
          .toLowerCase()
          .replace(/ё/g, 'е'); // ПDH1939D16-ZHO03 NFD-вставка и ударение складываются, как в поиске техники и палитре; й не теряется
      var words = norm(rawQ)
        .split(/\s+/)
        .map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''))
        .filter(Boolean); // ПDH2354D15-SA05
      list.innerHTML = '';
      var found = HELP.filter(
        (a) => !words.length || words.every((w) => norm(a[0] + ' ' + a[1]).indexOf(w) >= 0),
      );
      found.forEach((a) => {
        list.appendChild(el('h3', '', a[0]));
        list.appendChild(el('p', '', a[1]));
        if (a[0] === 'Ключ и вход') list.appendChild(devCabinetLink()); // П27IH-YX04
      });
      helpCount.textContent = words.length ? 'Найдено разделов: ' + found.length : '';
      if (!list.children.length) list.appendChild(el('p', '', 'Ничего не нашлось.'));
    }
    input.oninput = () => {
      render(input.value);
    };
    body.appendChild(input);
    body.appendChild(helpCount);
    body.appendChild(list);
    var tourBtn = el('button', 'btn small', 'Показать тур по интерфейсу');
    tourBtn.onclick = showTour;
    body.appendChild(tourBtn);
    var repeatBtn = el('button', 'btn small', 'Повторить настройку');
    repeatBtn.onclick = () => {
      // BO07: повторный мастер с предзаполнением сохранённого ника.
      var open = (nickname) => showOnboarding({ step: 'nickname', nickname: nickname || '' });
      if (window.blitz?.getState) {
        window.blitz
          .getState()
          .then((s) => open(s?.settings?.nickname))
          .catch(() => open(''));
      } else open('');
    };
    body.appendChild(repeatBtn);
    render('');
    input.focus();
  }
  function showFeedback() {
    var body = modal('Обратная связь');
    if (!body) return; // FXR19-230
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
    msg.setAttribute('role', 'status');
    msg.setAttribute('aria-live', 'polite'); // П26EA-TT01: предупреждение guard и ошибки объявляются диктору
    // Набранный, но не отправленный текст Esc/фон/«Закрыть» не теряют
    // молча: первое закрытие предупреждает, второе — осознанный отказ.
    var discardWarned = false;
    text.oninput = () => {
      discardWarned = false;
    };
    setModalGuard(() => {
      if (!text.value.trim() || discardWarned) return true;
      discardWarned = true;
      msg.textContent =
        'Текст ещё не отправлен. Нажмите «Отправить» или закройте ещё раз, чтобы выйти без отправки.';
      return false;
    });
    var send = el('button', 'btn small primary', 'Отправить');
    send.onclick = async () => {
      if (!text.value.trim()) {
        msg.textContent = 'Напишите текст сообщения.';
        return;
      }
      if (send.getAttribute('aria-disabled') === 'true') return;
      send.setAttribute('aria-disabled', 'true');
      send.setAttribute('aria-busy', 'true'); // PZ08
      var sentText = text.value;
      try {
        var r = await window.blitz.sendFeedback({
          kind: kind.value,
          vote: kind.value === 'vote' ? vote.value : undefined,
          text: sentText,
        });
        msg.textContent =
          r?.ok === true ? 'Спасибо, отправлено.' : r?.message || 'Не удалось отправить.';
        if (r?.ok === true) {
          // FXR15-230: черновик, дописанный во время отправки, не стирается.
          if (text.value === sentText) text.value = '';
          else msg.textContent = 'Спасибо, отправлено. Новый текст ещё не отправлен.';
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
      send.removeAttribute('aria-disabled');
      send.removeAttribute('aria-busy');
    };
    body.appendChild(kind);
    body.appendChild(vote);
    body.appendChild(text);
    body.appendChild(send);
    body.appendChild(msg);
  }
  window.__blitzA4Screens = {
    init(deps) {
      el = deps.el;
      modal = deps.modal;
      closeModal = deps.closeModal;
      markTourDone = deps.markTourDone;
      markOnboardingDone = deps.markOnboardingDone;
      setModalGuard = deps.setModalGuard;
    },
    showTour,
    showOnboarding,
    showHelp,
    showFeedback,
  };
})();
