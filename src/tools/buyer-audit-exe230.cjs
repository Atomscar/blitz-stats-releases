// buyer-audit-exe230.cjs — С12/DEL-H2 (2.3.0): buyer-аудит
// УПАКОВАННОГО .exe, опция B (фаза 46 фронт A, buyer #34): exe
// спавнится напрямую (child_process.spawn, BLITZ_E2E=1, свежий
// --user-data-dir) с --remote-debugging-port=<свободный порт> и
// --remote-debugging-address=127.0.0.1, аудит ждёт CDP endpoint
// /json/version и подключается chromium.connectOverCDP. Причина:
// Playwright Electron-launch ходит через Node-инспектор main-
// процесса, а fuse EnableNodeCliInspectArguments=false (покупателю
// НЕ ослабляется) вешал его до timeout 60с. CDP — renderer-протокол
// Chromium, fuse его не режет. Main-процесса в CDP нет: проверок
// через main evaluate в аудите не было и нет, все проверки —
// page.evaluate/preload-мост/DOM, как раньше.
// Фаза 45 фронт A: корень buyer #32 — launch/firstWindow timeout 60с,
// finally rmSync профиля бросал EBUSY (declarative_performance_
// observer.db) и маскировал исходную ошибку, deadline очищен после
// throw, node висел на дочерних до step timeout 12 мин. Теперь:
// cleanup никогда не бросает (retry + warning в progress), этапы
// launch/cdp/firstWindow раздельные с раздельными таймаутами и
// диагнозом в progress при каждом фейле, при ошибке и завершении
// дерево процесса exe убивается явно (browser.close() в CDP exe не
// убивает) с ожиданием exit, stdout/stderr — в evidence
// buyer-audit-app.log, main выходит exit 1 форсом.
// Фаза 47 фронт B (buyer #36): CDP подключился, окно создано, но
// renderer/index.html дал ERR_FILE_NOT_FOUND — артефакт не называл ни
// URL ошибки, ни содержимое app.asar, диагноз строился на догадках.
// Теперь did-fail-load класс ловится состоянием страницы (текст
// ERR_*), событием requestfailed навигации и проверкой цели URL в
// заголовке app.asar; evidence buyer-audit-load-failure.json несёт
// URL ошибки, этап progress и renderer/* поименно (или их отсутствие).
// Фаза 49 фронт B (buyer #38): страница загрузилась, но fresh-
// пробник шёл сразу после domcontentloaded, а fixture ждал
// фиксированные 600 мс — на холодном Windows CI первый рендер
// (скелет «Загрузка статистики…» → welcome/вкладки) позже, итог
// auditState/fixture=unknown и «шестерёнка не найдена» при живом
// приложении (inventory dead=0). Теперь ожидание рендера с
// дедлайном и поллингом пробника (fresh — шестерёнка, fixture —
// обязательные вкладки), а unknown несёт диагноз: какие маркерные
// id реально в DOM, скелет/оверлеи/readyState. Покупательский
// путь не меняется, только инструмент аудита.
// Фаза 52 фронт B (buyer #41): первый рендер не произошёл,
// карточка сторожа, клик inventory по «Обновить окно» теперь
// реально перезагружает окно (фаза 51) — и единственный большой
// evaluate инвентаря умирал Execution context was destroyed,
// аудит падал без отчёта на fresh:inventory. Теперь инвентарь
// поконтрольно через handles: навигация при клике = alive +
// восстановление с дедлайном + повторный снапшот без повторных
// кликов; все evaluate/скриншоты аудита повторяют после
// навигации с дедлайном; отсутствие шапки/вкладок/шестерёнки и
// карточка сторожа — проблема поименно даже при dead=0.
// Фаза 53 фронт A (buyer #42): темы fixture ставились прямым
// dataset.uiTheme, а клик по вкладке перерисовывал экран из
// настроек (premium) и затирал dataset — все 30 снимков были
// premium, аудит этого не ловил. Теперь тема меняется честным
// покупательским путём (шестерёнка → «Оформление» → плитка темы,
// renderer сам сохраняет настройку и перерисовывается), а пробник
// каждого снимка сверяет ожидаемую тему/схему с фактическими
// поименно. Скриншот 01-after-clicks висел Timeout 30000ms после
// fonts loaded: голый screenshot без опций ждал кадр compositor-а
// при бесконечных анимациях фона и возможном перекрытии главного
// окна дочерними окнами/оверлеями после кликов инвентаря, а
// внутренний таймаут Playwright (30с) не совпадал с обёрткой.
// Теперь все снимки: animations disabled + caret hide + scale css
// + явный таймаут, frame-probe до захвата (visibility/focus/
// размер/анимации/оверлеи, ожидание rAF с дедлайном), при timeout
// один повтор после bringToFront, финальная ошибка несёт диагноз.
// Фаза 54 фронт A (buyer #43): темы и diagnostics закрыты, но
// 01-after-clicks снова Timeout 20с×2: frames=0 за 3с frame-probe
// при visibility=visible и фокусе, overlays=[wnOverlayHist,
// stOverlay] открыты после кликов инвентаря («Что нового» +
// настройки), runningAnimations 10→4 при animations=disabled.
// Кадры останавливаются при открытых оверлеях, bringToFront не
// помог. Теперь перед 01-after-clicks (только он: снимки настроек
// оверлей требуют открытым) аудит закрывает оверлеи честным
// покупательским путём — Escape по одному слою (семантика
// приложения), при застревании Escape клик крестика оверлея
// поименно; не закрылось — проблема поименно в отчёте, не
// молчаливый пропуск и не удаление DOM. Кадры всё равно стоят —
// CDP Page.captureScreenshot fromSurface=false как названный в
// отчёте запасной захват, а не тихая подмена канона снимков.
// Фаза 54 фронт B (buyer #43): inventory dead=3 поименно —
// «Виджет», «Позже», «Пропустить» — не мёртвые кнопки приложения,
// а детектор эффекта только по DOM главного окна. «Виджет»
// (btnWidget/btnWidgetWelcome) через IPC показывает отдельное
// окно виджета и прячет главное: в DOM главного окна мутации
// нет. Плашка приглашения (a4InviteAction/Later/Dismiss) —
// взаимоисключающая тройка: первый клик удаляет плашку, клики
// по остальным шли по отсоединённым узлам и честно ничего не
// делали. Теперь аудит доказывает реальный эффект поименно:
// виджет — видимая CDP-страница ?mode=widget + возврат главного
// окна; каждая кнопка плашки кликается на свежей плашке (reload
// между взаимоисключающими, «Пропустить» последним с проверкой
// сохранённого пропуска). Не доказан эффект — dead поименно,
// детектор не ослаблен и контролы из inventory не убраны.
// Фаза 56 фронт A (buyer #51, голова 36b7a50): аудит зелёный на
// обоих раннерах, красный только screenshot-diff — малый L1
// ~340–460, 10–16 плиток x16–96/y16–96 на всех тёмных темах:
// бесконечная анимация логотипа #logoHome.logo-3d img
// (blitzLogoSway 7s) + блик ::after (blitzLogoGlare 7s,
// renderer/3d-effects.css:63-84), фаза зависит от времени
// прогона, эталоны buyer #49 не повторяются; light зелёная по
// фазе случайно. animations=disabled класс не закрывает: у
// CDP-захвата fromSurface=false (фаза 54) такой опции нет вовсе,
// а Playwright после снимка возобновляет анимации (проверено на
// локальном Chromium: paused@0 → после screenshot running@0),
// поэтому повторные stability-захваты и следующие снимки снова
// ловят произвольную фазу; runningAnimations=1 в buyer-audit.json
// — анимация жива в момент захвата. Теперь перед КАЖДЫМ захватом
// (playwright, CDP и stability-повторы) WAAPI-заморозка классом:
// бесконечные pause+currentTime=0 (фаза 0, как cancel у
// animations=disabled), конечные finish (конечное состояние, как
// fast-forward у animations=disabled — вход модалки не снимается
// в прозрачном начале), не замёрзло — проблема поименно, снимок
// всё равно снимается доказательством. emulateMedia
// reducedMotion отклонён: продуктовая aurora при явном включении
// пере-включается бесконечной под reduced-motion
// (renderer/index.html, data-bgfx-explicit !important) — класс не
// закрыт; matchMedia-слушатели продукта (3d-effects, фон,
// закрытие оверлеев) меняют покупательский путь аудита; кадр
// стал бы reduced-motion покупателем (логотип плоский, блик
// display:none) и маскировал рендер по умолчанию. Продукт не
// меняется, детектор diff не ослаблен, эталоны не переприняты.
// Фаза 56 фронт C (buyer #52, голова 7ca4c44): аудит зелёный на
// обоих раннерах, красный только screenshot-diff кадра
// 00-default-screen.png, L1 ~4.6–5.2 млн: в кадре плашка
// онбординга #a4Invite «Добро пожаловать…», в buyer #51 и
// эталонах #49 её нет; логотипные плитки детерминированы
// (L1 buyer51=buyer52 поименно). Корень — гонка кадра, не
// продукт: приглашение renderer/section-a4-ui.js показывает по
// setTimeout 1500 мс + onState, снимок 00 гонял таймер, а
// заморозка анимаций фронта A добавила ожидание перед захватом —
// плашка успела появиться на обоих раннерах. Установившееся
// состояние свежего профиля — плашка видима: покупатель её
// видит, inventory позже кликает её кнопки поименно (фаза 54).
// Поэтому перед 00 аудит честно дожидается появления #a4Invite
// видимой и стабильной поименно, DOM не удаляет и плашку до
// кадра не кликает. Не появилась за дедлайн — проблема поименно
// с диагнозом в отчёте, кадр всё равно снимается
// доказательством, а не тихим снимком гонки.
// Фаза 56 фронт E (buyer #55, голова 8ee562f): аудит ok=true,
// windows-2022 зелёный целиком, windows-2025 красный только
// screen-main-theme-premium.png — screenshot-diff L1 вне логотипа
// 109694, плиток 1921, визуально кадр равен эталону buyer #53
// кроме часов, diff на текстовых строках y352-448: растровый флип
// шрифта/композитора первого тематического кадра. Стабилизация
// фронта M сравнивала СЫРЫЕ байты PNG максимум 3 захватов с
// паузой 300 мс и требовала 2 одинаковых подряд: флип, переживший
// первые два захвата внутри одной секунды, объявлялся стабильным,
// а тикающие часы/обратный отсчёт внутри кадра, наоборот, ломали
// байтовое равенство осевшего кадра и съедали попытки. Теперь
// захват классом обязан повторяться ВНЕ масок времени
// (screenshot-diff maskedSha256/aaCompare, те же маски и те же
// aa-пороги, что у diff-гейта, пороги не ослаблены): стабилен —
// CAPTURE_STABILITY_REQUIRED_CONSECUTIVE подряд одинаковых вне
// масок, максимум CAPTURE_STABILITY_MAX_ATTEMPTS захватов с
// паузой поименно, сохраняется стабильный (последний) кадр,
// цепочка попыток с хэшами и вердиктами — в диагнозе и отчёте.
// Не стабилизировалось за максимум — проблема поименно у
// вызывающего, последний кадр сохраняется доказательством, а не
// тихим эталоном. CDP-запасной захват стабилизируется тем же
// путём, что первый. Продукт и эталоны не меняются.
// Фаза 56 фронт G (gate/all #65, голова 1cd8334): два остатка
// класса, не продукта. (1) Первый тематический кадр снова флип:
// windows-2025 screen-main-theme-premium.png diff L1 вне логотипа
// 109710, а цепочка захватов фронта E честно стабильна — все 3
// захвата (2 паузы по 500 мс) сняли один и тот же флип-вариант
// (attempt2 aa-only L1=401, attempt3 masked-equal), следующий
// экран нормальный. Buyer #55 тот же флип пережил 2 захвата
// внутри секунды. Отрезок стабильности ~1 с короче жизни флипа:
// первый fixture-снимок теперь прогревается throwaway-захватом
// (растр/шрифт композитора рождается на нём, файл удаляется),
// ждёт поименно дольше наблюдаемой жизни флипа и доказывает
// повторение на отрезке >=3 с пауз; diff и пороги не ослаблены,
// остальные снимки прежним путём. (2) windows-2022 inventory
// dead=[EN]: та же кнопка жива на windows-2025 того же gate и
// на обеих ногах buyer #57 — не мёртвая кнопка, а детектор:
// обработчик языка асинхронный (await сохранения настроек
// IPC в main, затем load() перерисовывает экран), а общий
// детектор ждал DOM-мутацию только settleMs=700 и отключал
// observer до перерисовки на медленном раннере; handle к тому же
// был из исходного снапшота, RU перед EN экран перерисовал.
// Теперь RU/EN/UK классом — поименный эффект, как виджет/плашка:
// свежий handle по data-lang, маркер на узле до клика, поллинг
// с дедлайном поименно docLang + aria-pressed + перерисованный
// узел (для уже выбранного RU состояние само по себе эффект не
// доказывает — доказывает замена узла). Не переключился за
// дедлайн — dead поименно с диагнозом, кнопка не маскируется.
// Фаза 56 фронт I (buyer #59, голова af439aa): аудит ok=true на
// обоих раннерах, красный только screenshot-diff — кадры neon и
// emerald всех экранов с тултипом «Вкладка «Прогресс»» поверх,
// L1 ~1,6–3,2 млн. Корень — настоящий handle.click плитки темы
// фронта H: мышь остаётся над плиткой, настройки закрываются
// синтетическим кликом, под неподвижным курсором оказывается
// вкладка «Прогресс» (data-tip), Chromium честно показывает
// hover-тултип продукта, а синтетические клики по вкладкам мышь
// не двигают — тултип живёт на всех экранах темы. Продукт прав:
// покупатель с курсором на вкладке видит ту же подсказку.
// Теперь перед КАЖДЫМ захватом классом (первый, warmup,
// stability-повторы, CDP и повтор после bringToFront) мышь
// уводится настоящей mouse.move в нейтральную точку поименно
// (угол/край viewport, под курсором нет [data-tip] и
// интерактива — пробник elementFromPoint, предпочтительно
// body/html), затем аудит дожидается исчезновения тултипа и
// hover-состояния ([data-tip]:hover и интерактив:hover) с
// дедлайном: грейс скрытия продукта 350 мс не обходится
// удалением DOM и не маскируется — не исчезло за дедлайн,
// проблема поименно с текстом тултипа, hover-элементом и
// точкой, кадр всё равно снимается доказательством. Фокус,
// держащий тултип, снимает frame-probe (blur поименно, фронт
// 55I) до увода мыши; порядок захвата: frame-probe → увод мыши
// → заморозка анимаций → захват, чтобы hover-transition ухода
// курсора тоже заморозился в финальном состоянии.
// Фаза 1: свежий профиль, дефолты БЕЗ предвключения (урок 2.2.6),
// welcome + настройки ключей/лицензии + инвентарь каждой контролы
// (клик по безопасным; опасные — честный skipped-danger, не PASS).
// Фаза 2: синтетический профиль без ключа — матрица экранов×тем +
// DOM-пробник. SHA артефакта сверяется с каналом до запуска.
// Нет Windows/.exe/Playwright = честный SKIP (STRICT=1 → exit 2).
// Запуск: node tools/buyer-audit-exe230.cjs [--check] [--out dir]
//         [--channel-latest latest.yml]
'use strict';
const { execFile, spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const config = require('./playwright.electron230.config.cjs');
const { checkEnvironment } = require('./pe2e230-electron-smoke.cjs');
const { writeFixtureProfile } = require('./buyer-audit-fixture230.cjs');
// Ф56E: маски времени и aa-бюджет — из screenshot-diff.cjs, того
// же модуля, что судит кадры против эталонов: стабилизация и
// diff-гейт обязаны видеть одно и то же «вне масок времени», а не
// две расходящиеся копии масок. tools/ в asar не пакуются
// (build.files — только продуктовый код), require внутри tools
// упаковки не требует; buyer-audit-etalons-accept.cjs уже
// требует этот модуль так же.
const { describe: describeScreenshot, aaCompare } = require('./screenshot-diff.cjs');
// Ф56E поименно: сколько подряд одинаковых вне масок кадров =
// стабильный снимок, максимум захватов и пауза между ними.
// 3 подряд с паузой 500 мс = повторение на отрезке >=1 с:
// флип первого тематического кадра buyer #55 пережил 2 захвата
// за 300 мс, отрезок короче секунды его не ловит. Максимум 7 =
// отрезок до 3 с пауз: флип первых двух кадров (F,F,N,N,N)
// успевает осесть и доказать повторение, вечный флип упирается
// в максимум поименно, а не в бесконечный цикл.
const CAPTURE_STABILITY_REQUIRED_CONSECUTIVE = 3;
const CAPTURE_STABILITY_MAX_ATTEMPTS = 7;
const CAPTURE_STABILITY_WAIT_MS = 500;
// Ф56G поименно: первый fixture-снимок (первый тематический
// кадр матрицы). Флип buyer #55 пережил 2 захвата внутри
// секунды, флип gate/all #65 — все 3 захвата фронта E на отрезке
// 2 пауз по 500 мс, следующий экран уже нормальный: жизнь флипа
// дольше ~1 с отрезка, но короче пути до следующего экрана.
// Поэтому первый кадр: throwaway-захват (флип рождается на нём,
// а не на эталонном), ожидание 3500 мс после него и только
// потом зачётные захваты — 4 подряд с паузой 1000 мс, повторение
// на отрезке >=3 с пауз; суммарно от throwaway до объявления
// стабильности >=6,5 с пауз, кратно дольше наблюдаемой жизни
// флипа. Максимум 9 зачётных захватов: флип, переживший прогрев
// и первые зачётные кадры, успевает осесть и доказать 4 подряд,
// вечный флип упирается в максимум поименно проблемой, а не
// тихим diff. Цена — только первый снимок матрицы, ~+7 с.
const FIRST_FIXTURE_CAPTURE_WARMUP_WAIT_MS = 3500;
const FIRST_FIXTURE_CAPTURE_REQUIRED_CONSECUTIVE = 4;
const FIRST_FIXTURE_CAPTURE_MAX_ATTEMPTS = 9;
const FIRST_FIXTURE_CAPTURE_WAIT_MS = 1000;
// Ф56I поименно: дедлайн ожидания исчезновения тултипа/hover
// после увода мыши в нейтральную точку. Грейс скрытия тултипа
// продукта — 350 мс (scheduleTipHide в renderer), плюс перерендер
// экрана под курсором и медленный CI: 5 с с поллингом 100 мс —
// запас на порядок, но вечного ожидания нет: не исчезло —
// проблема поименно, кадр-доказательство снимается как есть.
const HOVER_PARK_DEADLINE_MS = 5000;
const HOVER_PARK_POLL_MS = 100;
// Кнопки, которые аудит не нажимает: разрушительные/внешние/платёжные.
// Попадание сюда — не PASS, а явный skipped-danger в отчёте.
// Фаза 44 фронт B: корень cancelled buyer-audit #30 — job timeout
// 30 мин был ЕДИНСТВЕННОЙ границей: evaluate/screenshot/close
// без таймаута висели до отмены job GitHub-ом (conclusion cancelled,
// артефакт только prun/eventlog, этап зависания не назван). Теперь:
// внутренний дедлайн процесса, прогресс-файл перед каждым рискованным
// await и ограниченные evaluate/screenshot/close. Дедлайн = честный
// exit 1 (failure с названным этапом), а не cancelled без диагноза.
function deadlineMsFromEnv(env) {
  const raw = Number((env || process.env).BLITZ_BUYER_AUDIT_DEADLINE_MS);
  if (!Number.isFinite(raw) || raw <= 0) return 600000;
  return Math.max(30000, Math.min(900000, Math.round(raw)));
}
function withTimeout(promise, ms, label) {
  let timer = null;
  const limit = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('buyer-audit timeout ' + ms + 'ms: ' + label)), ms);
  });
  return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
}
// Фаза 52 (buyer #41): навигация/перезагрузка окна уничтожает
// execution context evaluate — это не провал аудита и не повод
// падать без диагноза: операция повторяется после навигации до
// дедлайна. Только навигационный класс ошибок повторяется;
// обычная ошибка evaluate бросается сразу, как раньше, а
// исчерпанный дедлайн называет этап, попытки и последнюю ошибку.
function isNavigationDestroyedError(err) {
  return /execution context was destroyed|most likely because of a navigation|cannot find context with specified id|frame was detached|render frame was disposed|interrupted by another navigation/i.test(
    String(err?.message || err || ''),
  );
}
async function withNavigationRetry(label, thunk, opts) {
  const o = opts || {};
  const deadlineMs = o.deadlineMs ?? config.timeoutMs;
  const pollMs = o.pollMs ?? 250;
  const startedAt = Date.now();
  let attempts = 0;
  let navigations = 0;
  let lastError = null;
  for (;;) {
    attempts += 1;
    try {
      const value = await thunk(attempts);
      return { value, attempts, navigations, waitedMs: Date.now() - startedAt, lastError };
    } catch (err) {
      if (!isNavigationDestroyedError(err)) throw err;
      navigations += 1;
      lastError = String(err?.message || err);
      if (Date.now() - startedAt >= deadlineMs) {
        throw new Error(
          label +
            ': навигация не завершилась за ' +
            deadlineMs +
            'мс, попыток=' +
            attempts +
            ', последняя ошибка: ' +
            lastError,
        );
      }
      await sleep(pollMs);
    }
  }
}
async function evaluateWithNavigationRetry(win, fn, arg, label, opts) {
  const o = opts || {};
  const result = await withNavigationRetry(
    label,
    () => withTimeout(win.evaluate(fn, arg), o.evaluateTimeoutMs ?? 15000, label),
    o,
  );
  return result.value;
}
// Фаза 53 (buyer #42): frame-probe перед захватом. Сериализуется
// в страницу, замыканий нет. Ждёт два rAF с дедлайном: кадр
// compositor-а реально производится, а не только fonts loaded.
// Факты для диагноза timeout: visibility/focus (окно перекрыто
// дочерним окном виджета/входа после кликов инвентаря — Chromium
// останавливает кадры occluded-окна), размер/DPR (captureBeyond-
// Viewport не нужен, снимок viewport в css-масштабе), число
// запущенных анимаций (бесконечные aurora/mesh фона на software-
// rasterizer CI), открытые оверлеи.
async function screenshotFrameProbeInPage(timeoutMs) {
  const startedAt = Date.now();
  // Фаза 55 фронт I (buyer #47 против эталонов #46): кадр обязан
  // быть детерминированным состоянием, а не гонкой загрузки.
  // 00-default #46 снят до декодирования логотипа/заголовка
  // (пустая плашка, нет BLITZ STATS), #47 после — 353 тыс.
  // пикселей diff без дефекта продукта. Тематические кадры
  // windows-2025 #47 несли focus-outline секции (3 px по
  // x15..17 от y365) после клика по вкладке, #46 нет. Перед
  // захватом классом: снять фокус, дождаться шрифтов и
  // декодирования картинок с дедлайном timeoutMs; не дождались
  // — факты поименно в диагнозе, захват не маскируется.
  let focusBlurred = false;
  try {
    const ae = document.activeElement;
    if (ae && ae !== document.body && typeof ae.blur === 'function') {
      ae.blur();
      focusBlurred = true;
    }
  } catch (_) {
    focusBlurred = false;
  }
  let fontsReady = null;
  let imagesPending = null;
  try {
    const imgs = Array.from(document.images || []);
    const waitFonts = document.fonts?.ready ? document.fonts.ready : Promise.resolve();
    // Фаза 55 фронт K (buyer #48): фронт I пропускал decode() у
    // complete-картинок и молча снимал по истечении timeoutMs —
    // windows-2025 00 снова незагружен (пустая плашка, нет BLITZ
    // STATS, байт-в-байт эталон #46), windows-2022 загружен.
    // Картинки шапки (логотип/заголовок) декодируются поименно
    // всегда, даже complete: complete != отрисовано. Остальные —
    // как раньше, только незавершённые.
    const brandImgs = Array.from(
      document.querySelectorAll('#logoHome img, #logoHomeWelcome img, img.hdr-title-img'),
    );
    const waitImgs = Promise.all(
      imgs.map((im) =>
        im.complete && !brandImgs.includes(im)
          ? Promise.resolve()
          : im.decode
            ? im.decode().catch(() => {})
            : new Promise((resolve) => {
                im.addEventListener('load', resolve, { once: true });
                im.addEventListener('error', resolve, { once: true });
              }),
      ),
    );
    await Promise.race([
      Promise.all([waitFonts, waitImgs]),
      new Promise((resolve) => setTimeout(resolve, timeoutMs)),
    ]);
    fontsReady = document.fonts ? document.fonts.status === 'loaded' : null;
    imagesPending = imgs.filter((im) => !im.complete).length;
  } catch (_) {
    fontsReady = null;
    imagesPending = null;
  }
  // Фаза 55 фронт M (buyer #50, windows-2025): фоновая фотография
  // темы (body background emblem_4k.jpg, cover) не входит в
  // document.images — probe её не ждал. Первый кадр фазы снят до
  // финального растра фона: screen-main-theme-premium delta 1..7
  // по 70 398 px текстуры звезды при целой геометрии/тексте, та же
  // полоса под модалкой в settings-keys/license (delta 1..2,
  // 8 610 px, diff обоих кадров байт-в-байт одинаков); остальные
  // 29 тематических кадров чисты, windows-2022 чист. Декодируем
  // url(...) из computed background-image body поименно с тем же
  // дедлайном; факт bgImagesDecoded в диагнозе кадра.
  let bgImagesDecoded = null;
  try {
    const bg = document.body ? getComputedStyle(document.body).backgroundImage || '' : '';
    const urls = Array.from(bg.matchAll(/url\(["']?([^"')]+)["']?\)/g))
      .map((m) => m[1])
      .filter((u) => u && !u.startsWith('data:'));
    let decoded = 0;
    await Promise.race([
      Promise.all(
        urls.map((u) => {
          const im = new Image();
          im.src = u;
          const done = im.decode
            ? im.decode().catch(() => {})
            : new Promise((resolve) => {
                im.addEventListener('load', resolve, { once: true });
                im.addEventListener('error', resolve, { once: true });
              });
          return done.then(() => {
            decoded += 1;
          });
        }),
      ),
      new Promise((resolve) => setTimeout(resolve, timeoutMs)),
    ]);
    bgImagesDecoded = decoded + '/' + urls.length;
  } catch (_) {
    bgImagesDecoded = null;
  }
  const frames = await new Promise((resolve) => {
    let count = 0;
    const timer = setTimeout(() => resolve(count), timeoutMs);
    const step = () => {
      count += 1;
      if (count >= 2) {
        clearTimeout(timer);
        resolve(count);
        return;
      }
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
  // Фаза 55 фронт K: факты шапки поименно в диагнозе каждого
  // кадра — гонка 00 видна по frame-probe, а не только глазами
  // по PNG после прогона.
  let headerBrand = null;
  try {
    const logoBox =
      document.getElementById('logoHomeWelcome') || document.getElementById('logoHome');
    const logoImg = logoBox ? logoBox.querySelector('img') : null;
    const titleImg = document.querySelector('img.hdr-title-img');
    const titleFallback = document.querySelector('.hdr-fallback');
    const rectOf = (el) => {
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      return Math.round(rect.width) + 'x' + Math.round(rect.height);
    };
    headerBrand =
      'logo=' +
      (logoBox ? logoBox.id : 'absent') +
      '/' +
      rectOf(logoImg) +
      '/natural=' +
      (logoImg ? logoImg.naturalWidth + 'x' + logoImg.naturalHeight : 'absent') +
      ' title=' +
      rectOf(titleImg) +
      '/natural=' +
      (titleImg ? titleImg.naturalWidth + 'x' + titleImg.naturalHeight : 'absent') +
      (titleFallback ? ' titleFallback=' + (titleFallback.textContent || '').trim() : '');
  } catch (_) {
    headerBrand = null;
  }
  let runningAnimations = null;
  try {
    runningAnimations = document.getAnimations().filter((a) => a.playState === 'running').length;
  } catch (_) {
    runningAnimations = null;
  }
  return {
    frames,
    frameWaitMs: Date.now() - startedAt,
    visibilityState: document.visibilityState || null,
    hasFocus: typeof document.hasFocus === 'function' ? document.hasFocus() : null,
    innerWidth: window.innerWidth || null,
    innerHeight: window.innerHeight || null,
    devicePixelRatio: window.devicePixelRatio || null,
    runningAnimations,
    overlayIds: Array.from(document.querySelectorAll('.wn-overlay'))
      .map((el) => el.id || el.getAttribute('aria-label') || 'wn-overlay')
      .slice(0, 8),
    uiTheme: document.body ? document.body.dataset.uiTheme || null : null,
    focusBlurred,
    fontsReady,
    imagesPending,
    headerBrand,
    bgImagesDecoded,
  };
}
// Ф56E: цепочка попыток стабилизации одной строкой для диагноза:
// номер захвата, короткий maskedSha256 вне масок времени и
// вердикт против предыдущего кадра поименно (masked-equal /
// aa-only / differs с L1 и плитками / undecodable / unreadable).
function captureStabilityChain(facts) {
  if (!Array.isArray(facts) || !facts.length) return '?';
  return facts
    .map(
      (f) =>
        f.attempt +
        ':' +
        (f.maskedSha256 ? f.maskedSha256.slice(0, 12) : 'нет') +
        ':' +
        f.verdict +
        (f.verdict === 'differs' || f.verdict === 'aa-only'
          ? '(L1=' + f.totalL1 + ',плиток=' + f.changedTiles + ')'
          : ''),
    )
    .join('->');
}
function screenshotDiagnosis(frame) {
  if (!frame || typeof frame !== 'object') return 'frame-probe не получен';
  return (
    'frames=' +
    frame.frames +
    ' frameWaitMs=' +
    frame.frameWaitMs +
    ' visibility=' +
    frame.visibilityState +
    ' hasFocus=' +
    frame.hasFocus +
    ' viewport=' +
    frame.innerWidth +
    'x' +
    frame.innerHeight +
    '@' +
    frame.devicePixelRatio +
    ' runningAnimations=' +
    frame.runningAnimations +
    ' overlays=[' +
    (Array.isArray(frame.overlayIds) ? frame.overlayIds.join(',') : '?') +
    '] uiTheme=' +
    frame.uiTheme +
    ' focusBlurred=' +
    frame.focusBlurred +
    ' fontsReady=' +
    frame.fontsReady +
    ' imagesPending=' +
    frame.imagesPending +
    ' headerBrand=' +
    frame.headerBrand +
    ' bgImagesDecoded=' +
    (frame.bgImagesDecoded ?? '?') +
    ' captureStable=' +
    (frame.captureStable ?? '?') +
    ' captureAttempts=' +
    (frame.captureAttempts ?? '?') +
    ' captureChain=[' +
    captureStabilityChain(frame.captureStabilityFacts) +
    ']' +
    ' animationFreeze=' +
    animationFreezeDiagnosis(frame.animationFreeze) +
    ' hoverPark=' +
    hoverParkDiagnosis(frame.hoverPark)
  );
}
// Фаза 56 фронт A (buyer #51): заморозка анимаций перед захватом.
// Сериализуется в страницу, замыканий нет. Классом по всем
// document.getAnimations() (CSS-анимации, включая псевдоэлементы
// ::after блика логотипа — проверено на Chromium, transitions и
// WAAPI), а не по имени blitzLogoSway: следующая бесконечная
// анимация (aurora, shimmer, пульс) не должна снова ломать
// эталоны. Бесконечная (iterations=Infinity) — pause +
// currentTime=0: детерминированная фаза 0 при живом продуктовом
// CSS (логотип наклонён как в начале цикла, блик opacity=0).
// Конечная — finish(): конечное состояние, та же семантика, что
// fast-forward у Playwright animations=disabled; заморозка
// конечной на 0 снимала бы вход модалки/карточек в прозрачном
// начале и маскировала экран. Idle/finished не трогаем: эффекта
// на кадре нет. После прохода — ожидание двух rAF с дедлайном
// (замороженный кадр обязан дойти до compositor-а), но кадры
// могут стоять (buyer #43) — дедлайн не вешает захват, CDP
// fromSurface=false произведёт кадр сам. Анимации, рождённые во
// время ожидания (animationend-цепочки), добираются повторными
// проходами, максимум 3; что осталось running/pending или
// бросило (scroll-timeline currentTime и т.п.) — поименно в
// фактах, а не молчаливый снимок произвольной фазы.
async function freezeAnimationsInPage(timeoutMs) {
  const nameOf = (a) => {
    const base = a.animationName || a.transitionProperty || a.id || 'waapi';
    const pseudo = a.effect?.pseudoElement || '';
    return base + pseudo;
  };
  const frozenInfinite = [];
  const finishedFinite = [];
  const errors = [];
  let total = 0;
  let passes = 0;
  let framesWaited = 0;
  const waitFrames = () =>
    new Promise((resolve) => {
      let count = 0;
      const timer = setTimeout(() => resolve(count), timeoutMs);
      const step = () => {
        count += 1;
        if (count >= 2) {
          clearTimeout(timer);
          resolve(count);
          return;
        }
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
  for (let pass = 0; pass < 3; pass += 1) {
    passes += 1;
    let animations = [];
    try {
      animations = document.getAnimations();
    } catch (err) {
      errors.push('getAnimations: ' + String(err?.message || err));
      break;
    }
    total = animations.length;
    let acted = 0;
    for (const a of animations) {
      if (a.playState === 'idle' || a.playState === 'finished') continue;
      let iterations = null;
      try {
        iterations = a.effect?.getTiming?.().iterations ?? null;
      } catch (_) {
        iterations = null;
      }
      try {
        if (iterations === Infinity) {
          a.pause();
          a.currentTime = 0;
          if (!frozenInfinite.includes(nameOf(a))) frozenInfinite.push(nameOf(a));
        } else {
          a.finish();
          if (!finishedFinite.includes(nameOf(a))) finishedFinite.push(nameOf(a));
        }
        acted += 1;
      } catch (err) {
        errors.push(nameOf(a) + ': ' + String(err?.message || err));
      }
    }
    framesWaited = await waitFrames();
    let still = [];
    try {
      still = document
        .getAnimations()
        .filter((a) => a.playState === 'running' || a.playState === 'pending');
    } catch (_) {
      still = [];
    }
    if (!still.length || !acted) break;
  }
  let stillRunning = [];
  try {
    stillRunning = document
      .getAnimations()
      .filter((a) => a.playState === 'running' || a.playState === 'pending')
      .map((a) => nameOf(a) + '@' + a.playState);
  } catch (err) {
    errors.push('getAnimations-verify: ' + String(err?.message || err));
  }
  return {
    total,
    passes,
    framesWaited,
    frozenInfinite: frozenInfinite.slice(0, 12),
    finishedFinite: finishedFinite.slice(0, 12),
    stillRunning: stillRunning.slice(0, 12),
    errors: errors.slice(0, 12),
  };
}
function animationFreezeDiagnosis(freeze) {
  if (!freeze || typeof freeze !== 'object') return '?';
  const list = (value) => '[' + (Array.isArray(value) ? value.join(',') : '?') + ']';
  return (
    'total=' +
    (freeze.total ?? '?') +
    ' frozenInfinite=' +
    list(freeze.frozenInfinite) +
    ' finishedFinite=' +
    list(freeze.finishedFinite) +
    ' stillRunning=' +
    list(freeze.stillRunning) +
    ' errors=' +
    list(freeze.errors) +
    ' passes=' +
    (freeze.passes ?? '?') +
    ' framesWaited=' +
    (freeze.framesWaited ?? '?') +
    (freeze.error ? ' error=' + freeze.error : '')
  );
}
// Фаза 56: обёртка заморозки для захвата. Навигация пробрасывается
// (withNavigationRetry повторит снимок целиком), прочий провал
// заморозки не отменяет снимок-доказательство, но становится
// проблемой поименно у вызывающего: кадр произвольной фазы не
// должен тихо сравниваться с эталоном как дефект продукта.
async function freezeAnimationsBeforeCapture(win, label, opts) {
  const o = opts || {};
  const timeoutMs = o.freezeTimeoutMs ?? 5000;
  const frameWaitMs = o.freezeFrameWaitMs ?? 500;
  try {
    const freeze = await withTimeout(
      win.evaluate(freezeAnimationsInPage, frameWaitMs),
      timeoutMs,
      label + ' animation-freeze',
    );
    const facts = freeze && typeof freeze === 'object' ? freeze : {};
    const problems = [];
    if (Array.isArray(facts.stillRunning) && facts.stillRunning.length) {
      problems.push(
        label +
          ': анимации не заморожены перед захватом поименно: [' +
          facts.stillRunning.join(',') +
          '] — фаза кадра недетерминирована, diff против эталона не является дефектом продукта',
      );
    }
    if (Array.isArray(facts.errors) && facts.errors.length) {
      problems.push(
        label +
          ': заморозка анимаций перед захватом с ошибками поименно: [' +
          facts.errors.join(',') +
          ']',
      );
    }
    return { ...facts, ok: problems.length === 0, problems };
  } catch (err) {
    if (isNavigationDestroyedError(err)) throw err;
    const message = String(err?.message || err);
    return {
      total: null,
      frozenInfinite: [],
      finishedFinite: [],
      stillRunning: [],
      errors: [message],
      error: message,
      ok: false,
      problems: [label + ': заморозка анимаций перед захватом не выполнена: ' + message],
    };
  }
}
// Фаза 56 фронт I (buyer #59): состояние тултипа/hover поименно.
// Сериализуется в страницу, замыканий нет. Тултип продукта —
// общий #tooltip (data-tip, hover/focus, грейс скрытия 350 мс);
// видимость — не класс hidden и реальный rect/display/visibility/
// opacity, а не факт наличия узла. Hover классом: [data-tip]:hover
// (источник подсказки) и любой интерактив:hover (кнопка/ссылка/
// поле/роль — hover-стиль в кадре тоже недетерминирован), плюс
// фокус на [data-tip] (тултип может держать фокус, а не мышь —
// диагноз обязан различать). Текст тултипа обрезан: диагноз
// называет подсказку, а не копирует экран в отчёт.
function hoverStateInPage() {
  const describe = (el) => {
    if (!el?.tagName) return null;
    const cls = String(el.className || '')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .join('.');
    const text =
      el === document.body || el === document.documentElement
        ? ''
        : String(el.textContent || '')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 40);
    return (
      String(el.tagName).toLowerCase() +
      (el.id ? '#' + el.id : '') +
      (cls ? '.' + cls : '') +
      (text ? ' «' + text + '»' : '')
    );
  };
  const tip = document.getElementById('tooltip');
  let tooltipVisible = false;
  let tooltipText = '';
  if (tip) {
    const rect = tip.getBoundingClientRect();
    const style = getComputedStyle(tip);
    tooltipVisible = !!(
      !tip.classList.contains('hidden') &&
      rect.width > 0 &&
      rect.height > 0 &&
      style.display !== 'none' &&
      style.visibility !== 'hidden' &&
      style.opacity !== '0'
    );
    tooltipText = String(tip.textContent || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80);
  }
  const hoverTipEl = document.querySelector('[data-tip]:hover');
  const hoverInteractiveEl = document.querySelector(
    'button:hover, a:hover, input:hover, select:hover, textarea:hover, ' +
      '[role="button"]:hover, [role="tab"]:hover',
  );
  const hovered = Array.from(document.querySelectorAll(':hover'));
  const active = document.activeElement;
  const activeTipEl = active?.closest ? active.closest('[data-tip]') : null;
  return {
    tooltipVisible,
    tooltipText,
    hoverTip: describe(hoverTipEl),
    hoverInteractive: describe(hoverInteractiveEl),
    hoverDeepest: describe(hovered[hovered.length - 1] || null),
    activeTip: describe(activeTipEl),
    innerWidth: window.innerWidth || null,
    innerHeight: window.innerHeight || null,
  };
}
// Ф56I: нейтральная точка увода мыши поименно. Кандидаты — углы и
// середины краёв viewport: там фон приложения, а не контролы.
// Точка годна, только если elementFromPoint не даёт [data-tip],
// интерактив или сам #tooltip ни в элементе, ни в предках:
// увод мыши на другую кнопку с подсказкой класс не закрывает.
// Предпочтение body/html (чистый фон) перед обычным контейнером
// (подложка оверлея настроек, фоновая декорация): hover-стиль
// карточки под курсором в кадр не попадает. Ни одного годного
// кандидата — x=null и отклонённые поименно, а не тихий (0,0).
// Сериализуется в страницу, замыканий нет.
function hoverNeutralPointInPage() {
  const describe = (el) => {
    if (!el?.tagName) return 'нет элемента';
    const cls = String(el.className || '')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .join('.');
    return String(el.tagName).toLowerCase() + (el.id ? '#' + el.id : '') + (cls ? '.' + cls : '');
  };
  const w = window.innerWidth || 0;
  const h = window.innerHeight || 0;
  const candidates = [
    { name: 'левый верхний угол', x: 2, y: 2 },
    { name: 'правый верхний угол', x: Math.max(2, w - 3), y: 2 },
    { name: 'левый нижний угол', x: 2, y: Math.max(2, h - 3) },
    { name: 'правый нижний угол', x: Math.max(2, w - 3), y: Math.max(2, h - 3) },
    { name: 'левый край, середина', x: 2, y: Math.round(h / 2) },
    { name: 'правый край, середина', x: Math.max(2, w - 3), y: Math.round(h / 2) },
    { name: 'верхний край, середина', x: Math.round(w / 2), y: 2 },
    { name: 'нижний край, середина', x: Math.round(w / 2), y: Math.max(2, h - 3) },
  ];
  const rejected = [];
  let best = null;
  for (const candidate of candidates) {
    const el = document.elementFromPoint(candidate.x, candidate.y);
    if (!el) {
      rejected.push(candidate.name + ': нет элемента');
      continue;
    }
    const bad = el.closest?.(
      '[data-tip], button, a, input, select, textarea, [role="button"], [role="tab"], #tooltip',
    );
    if (bad) {
      rejected.push(candidate.name + ': ' + describe(bad));
      continue;
    }
    const score = el === document.body || el === document.documentElement ? 0 : 1;
    if (!best || score < best.score) {
      best = { ...candidate, under: describe(el), score };
      if (score === 0) break;
    }
  }
  if (!best) return { x: null, y: null, name: null, under: null, rejected };
  return { x: best.x, y: best.y, name: best.name, under: best.under, rejected };
}
function hoverParkDiagnosis(park) {
  if (!park || typeof park !== 'object') return '?';
  const point = park.point
    ? park.point.name + '(' + park.point.x + ',' + park.point.y + ',под=' + park.point.under + ')'
    : 'нет';
  const state = (s) =>
    s
      ? 'tooltip=' +
        (s.tooltipVisible ? 'виден «' + (s.tooltipText || '') + '»' : 'скрыт') +
        '/hoverTip=' +
        (s.hoverTip || 'нет') +
        '/hoverInteractive=' +
        (s.hoverInteractive || 'нет') +
        '/activeTip=' +
        (s.activeTip || 'нет')
      : '?';
  return (
    'точка=' +
    point +
    ' moved=' +
    !!park.moved +
    ' clean=' +
    !!park.clean +
    ' waitedMs=' +
    (park.waitedMs ?? '?') +
    ' попыток=' +
    (park.attempts ?? '?') +
    ' до=[' +
    state(park.initial) +
    '] после=[' +
    state(park.final) +
    ']' +
    (park.error ? ' error=' + park.error : '')
  );
}
// Ф56I: увод мыши перед захватом классом. Настоящая mouse.move
// (CDP Input, как рука покупателя), а не синтетический mouseout и
// не правка DOM: продукт сам прячет тултип по своему грейсу
// 350 мс, аудит только дожидается и доказывает исчезновение
// пробником. Чисто = тултип не виден, [data-tip]:hover нет,
// интерактива:hover нет. Не чисто за дедлайн, нет нейтральной
// точки, нет mouse.move или пробник сломан — проблема поименно у
// вызывающего, снимок всё равно снимается доказательством, а не
// тихим кадром с подсказкой против эталона. Навигация
// пробрасывается: withNavigationRetry повторит снимок целиком.
async function parkMouseBeforeCapture(win, label, opts) {
  const o = opts || {};
  const deadlineMs = o.hoverParkDeadlineMs ?? HOVER_PARK_DEADLINE_MS;
  const pollMs = o.hoverParkPollMs ?? o.pollMs ?? HOVER_PARK_POLL_MS;
  const evaluateTimeoutMs = o.evaluateTimeoutMs ?? 5000;
  const startedAt = Date.now();
  const problems = [];
  let initial = null;
  let final = null;
  let point = null;
  let moved = false;
  let attempts = 0;
  let error = null;
  const isClean = (s) => !!s && s.tooltipVisible === false && !s.hoverTip && !s.hoverInteractive;
  const probe = async (stage) => {
    attempts += 1;
    const state = await withTimeout(
      win.evaluate(hoverStateInPage),
      evaluateTimeoutMs,
      label + ' hover-probe ' + stage,
    );
    if (!state || typeof state.tooltipVisible !== 'boolean') {
      throw new Error('hover-пробник вернул состояние без tooltipVisible');
    }
    return state;
  };
  try {
    initial = await probe('initial');
    const found = await withTimeout(
      win.evaluate(hoverNeutralPointInPage),
      evaluateTimeoutMs,
      label + ' hover-neutral-point',
    );
    if (!found || found.x == null || found.y == null) {
      problems.push(
        label +
          ': нейтральная точка для увода мыши перед снимком не найдена поименно: кандидаты отклонены [' +
          (Array.isArray(found?.rejected) ? found.rejected.join('; ') : 'пробник без кандидатов') +
          '] — мышь не уведена, hover-тултип может попасть в кадр',
      );
    } else {
      point = { name: found.name, x: found.x, y: found.y, under: found.under };
      if (!win.mouse || typeof win.mouse.move !== 'function') {
        problems.push(
          label +
            ': win.mouse.move недоступен, мышь перед снимком не уведена в нейтральную точку ' +
            point.name +
            ' (' +
            point.x +
            ',' +
            point.y +
            ', под курсором ' +
            point.under +
            ')',
        );
      } else {
        await withTimeout(win.mouse.move(point.x, point.y), 5000, label + ' mouse park');
        moved = true;
      }
    }
    // Дожидаемся исчезновения, а не фиксированной паузы: тултип
    // уже скрыт и hover чист — один подтверждающий пробник после
    // увода; виден — поллинг до грейса продукта и перерендера.
    final = await probe('after-park');
    while (!isClean(final) && Date.now() - startedAt < deadlineMs) {
      await sleep(pollMs);
      final = await probe('wait-hide');
    }
    if (!isClean(final)) {
      problems.push(
        label +
          ': тултип/hover не исчез за ' +
          deadlineMs +
          'мс после увода мыши в нейтральную точку ' +
          (point ? point.name + ' (' + point.x + ',' + point.y + ')' : 'нет') +
          ' поименно: ' +
          hoverParkDiagnosis({
            point,
            moved,
            clean: false,
            initial,
            final,
            waitedMs: Date.now() - startedAt,
            attempts,
          }) +
          ' — кадр снят доказательством, diff против эталона не является дефектом продукта',
      );
    }
  } catch (err) {
    if (isNavigationDestroyedError(err)) throw err;
    error = String(err?.message || err);
    problems.push(label + ': увод мыши перед снимком не выполнен: ' + error);
  }
  return {
    ok: problems.length === 0 && isClean(final),
    clean: isClean(final),
    moved,
    point,
    initial,
    final,
    attempts,
    waitedMs: Date.now() - startedAt,
    error,
    problems,
  };
}
// Фаза 54 (buyer #43): открытые слои поименно для закрытия перед
// снимком. Сериализуется в страницу, замыканий нет. Классом, а не
// двумя id из buyer #43: подтверждение, палитра, a4 и любой
// .wn-overlay (wnOverlayHist, stOverlay, карточка танка, smart…).
// Скрытые (hidden/display/visibility/нулевой размер) не считаются
// открытыми; .wn-closing честно помечается — анимация закрытия
// уже идёт, DOM уберёт animationend или страховка приложения.
function overlayStateInPage() {
  const visible = (el) => {
    if (!el || el.classList.contains('hidden')) return false;
    const rect = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    return (
      rect.width > 0 && rect.height > 0 && style.display !== 'none' && style.visibility !== 'hidden'
    );
  };
  const layers = [];
  const push = (el, kind) => {
    if (!visible(el)) return;
    const close = el.querySelector ? el.querySelector('.wn-close') : null;
    layers.push({
      id:
        el.id ||
        (el.parentElement?.id ? el.parentElement.id + ':overlay' : null) ||
        el.getAttribute('aria-label') ||
        kind,
      kind,
      closing: el.classList.contains('wn-closing'),
      closeButtonId: close ? close.id || null : null,
      hasCloseButton: !!close,
    });
  };
  push(document.getElementById('pdConfirm'), 'pdConfirm');
  push(document.getElementById('cmdkOverlay'), 'cmdkOverlay');
  push(document.getElementById('a4Modal'), 'a4Modal');
  document.querySelectorAll('.wn-overlay').forEach((el) => {
    push(el, 'wn-overlay');
  });
  return layers;
}
// Фаза 54: клик крестика конкретного оверлея поименно — тот же
// честный покупательский путь, что клики инвентаря/настроек
// аудита (el.click в странице). DOM аудит не удаляет и состояние
// приложения напрямую не правит: закрывает обработчик приложения.
function clickOverlayCloseInPage(overlayId) {
  const overlays = Array.from(document.querySelectorAll('.wn-overlay'));
  const el = overlays.find(
    (o) =>
      (o.id ||
        (o.parentElement?.id ? o.parentElement.id + ':overlay' : null) ||
        o.getAttribute('aria-label')) === overlayId,
  );
  if (!el) return { clicked: false, error: 'оверлей не найден: ' + overlayId };
  const btn = el.querySelector('.wn-close');
  if (!btn) {
    return {
      clicked: false,
      error: 'кнопка закрытия (.wn-close) не найдена в оверлее ' + overlayId,
    };
  }
  btn.click();
  return { clicked: true, buttonId: btn.id || null };
}
// Фаза 54 (buyer #43): закрыть оверлеи перед снимком честным
// путём. Escape — реальная клавиша (CDP Input), приложение само
// закрывает верхний слой: один Escape = один слой, поэтому цикл
// с ожиданием уменьшения списка, а не одна клавиша на всё.
// Escape может честно съесться верхним слоем без модалки
// (тултип/список select/грязная правка поля) — два застревания
// подряд переключают на клик крестика поименно, по одному
// оверлею. Не закрылось за дедлайн — проблема поименно с шагами:
// снимок дальше всё равно пытаются снять (evidence), но аудит
// красный, а не молчаливый пропуск.
async function closeOverlaysBeforeScreenshot(win, label, opts) {
  const o = opts || {};
  const deadlineMs = o.overlayCloseDeadlineMs ?? 10000;
  const stepWaitMs = o.overlayStepWaitMs ?? 2000;
  const pollMs = o.pollMs ?? 100;
  const evaluateTimeoutMs = o.evaluateTimeoutMs ?? 5000;
  const startedAt = Date.now();
  const steps = [];
  const problems = [];
  const triedClicks = new Set();
  let initial = null;
  let remaining = [];
  const probe = async () => {
    const layers = await withTimeout(
      win.evaluate(overlayStateInPage),
      evaluateTimeoutMs,
      label + ' overlay-probe',
    );
    return Array.isArray(layers) ? layers : [];
  };
  const ids = (layers) => layers.map((l) => l.id);
  const waitDecrease = async (beforeIds) => {
    const until = Math.min(Date.now() + stepWaitMs, startedAt + deadlineMs);
    for (;;) {
      const layers = await probe();
      const afterIds = ids(layers);
      if (afterIds.length < beforeIds.length || beforeIds.some((id) => !afterIds.includes(id))) {
        return layers;
      }
      if (Date.now() >= until) return layers;
      await sleep(pollMs);
    }
  };
  try {
    let layers = await probe();
    initial = ids(layers);
    remaining = initial;
    let escapeStalls = 0;
    while (layers.length && Date.now() - startedAt < deadlineMs && steps.length < 16) {
      const before = ids(layers);
      if (escapeStalls < 2 && win.keyboard && typeof win.keyboard.press === 'function') {
        await withTimeout(win.keyboard.press('Escape'), 5000, label + ' Escape');
        layers = await waitDecrease(before);
        const after = ids(layers);
        steps.push({ action: 'escape', before, after });
        escapeStalls = after.length < before.length ? 0 : escapeStalls + 1;
        remaining = after;
        continue;
      }
      const target = layers.find((l) => l.kind === 'wn-overlay' && !triedClicks.has(l.id));
      if (!target) {
        problems.push(
          label +
            ': Escape не закрыл слои и кнопки закрытия (.wn-close) нет у поименно: [' +
            before.join(',') +
            ']',
        );
        break;
      }
      triedClicks.add(target.id);
      const res = await withTimeout(
        win.evaluate(clickOverlayCloseInPage, target.id),
        evaluateTimeoutMs,
        label + ' close-click ' + target.id,
      );
      if (!res?.clicked) {
        steps.push({
          action: 'close-click',
          target: target.id,
          before,
          after: before,
          error: res?.error || 'клик закрытия не выполнен',
        });
        continue;
      }
      layers = await waitDecrease(before);
      const after = ids(layers);
      steps.push({
        action: 'close-click',
        target: target.id,
        buttonId: res.buttonId || null,
        before,
        after,
      });
      if (after.length < before.length) escapeStalls = 0;
      remaining = after;
    }
  } catch (err) {
    if (isNavigationDestroyedError(err)) throw err;
    problems.push(
      label + ': закрытие оверлеев перед снимком не выполнено: ' + String(err?.message || err),
    );
  }
  const closed = (initial || []).filter((id) => !remaining.includes(id));
  if (remaining.length) {
    problems.push(
      label +
        ': оверлеи не закрылись честным путём (Escape/клик закрытия) поименно: [' +
        remaining.join(',') +
        ']; было=[' +
        (initial || []).join(',') +
        ']; шаги=' +
        steps
          .map(
            (s) =>
              s.action +
              (s.target ? ':' + s.target : '') +
              ' [' +
              s.before.join(',') +
              ']->[' +
              s.after.join(',') +
              ']' +
              (s.error ? ' ошибка=' + s.error : ''),
          )
          .join(' -> '),
    );
  }
  return {
    ok: problems.length === 0 && remaining.length === 0,
    initial: initial || [],
    closed,
    remaining,
    steps,
    problems,
    waitedMs: Date.now() - startedAt,
  };
}
// Фаза 54 (buyer #43): кадры остановлены (frames=0 при visible и
// фокусе), Playwright-захват ждёт поверхность compositor-а до
// timeout. Запасной захват — CDP Page.captureScreenshot с
// fromSurface=false: кадр производит renderer, а не поверхность
// окна, перекрытие/остановка compositor-а его не держит. Это не
// канон animations=disabled: метод поименно возвращается
// вызывающему и пишется в отчёт, тихой подмены нет. Пустой/не-PNG
// ответ — ошибка поименно, файл не пишется.
async function cdpCaptureScreenshot(win, file, label, opts) {
  const o = opts || {};
  const timeoutMs = o.cdpTimeoutMs ?? o.screenshotTimeoutMs ?? 20000;
  if (!win || typeof win.context !== 'function') {
    throw new Error('CDP capture недоступен: у окна нет context()');
  }
  const context = win.context();
  if (!context || typeof context.newCDPSession !== 'function') {
    throw new Error('CDP capture недоступен: context без newCDPSession');
  }
  const session = await withTimeout(context.newCDPSession(win), 5000, label + ' CDP session');
  try {
    const result = await withTimeout(
      session.send('Page.captureScreenshot', {
        format: 'png',
        fromSurface: false,
        captureBeyondViewport: false,
      }),
      timeoutMs,
      label + ' CDP Page.captureScreenshot',
    );
    const data = result?.data;
    if (!data || typeof data !== 'string') {
      throw new Error('CDP Page.captureScreenshot вернул пустые данные');
    }
    const buf = Buffer.from(data, 'base64');
    if (
      buf.length < 8 ||
      buf[0] !== 0x89 ||
      buf[1] !== 0x50 ||
      buf[2] !== 0x4e ||
      buf[3] !== 0x47
    ) {
      throw new Error('CDP Page.captureScreenshot вернул не PNG (' + buf.length + ' байт)');
    }
    fs.writeFileSync(file, buf);
    return { bytes: buf.length, method: 'cdp-fromSurface-false' };
  } finally {
    if (session && typeof session.detach === 'function') {
      try {
        await session.detach();
      } catch (_) {
        /* сессия CDP не должна ронять аудит при отцеплении */
      }
    }
  }
}
// Фаза 53: захват классом для ВСЕХ снимков аудита, не только
// 01-after-clicks. Корень buyer #42: голый win.screenshot({path})
// — animations allow (бесконечные анимации фона держат compositor
// занятым на --disable-gpu/--disable-software-rasterizer CI),
// неявный внутренний таймаут Playwright 30000ms при обёртке 60с,
// ни frame-probe, ни bringToFront при перекрытии главного окна
// дочерними окнами после кликов инвентаря. Теперь: animations
// disabled (детерминированные эталоны), caret hide, scale css,
// явный таймаут захвата, frame-probe до захвата; кадра нет или
// захват timeout — один повтор после bringToFront (покупатель
// так же выводит окно вперёд; DOM-состояние не меняется);
// финальная ошибка называет попытки и диагноз frame-probe, а не
// голый Timeout 30000ms. Таймаут не поднят: 20с на попытку.
async function screenshotWithNavigationRetry(win, file, label, opts) {
  const o = opts || {};
  const shotTimeoutMs = o.screenshotTimeoutMs ?? 20000;
  const frameTimeoutMs = o.frameTimeoutMs ?? 3000;
  // Фаза 55 фронт M (buyer #50) + фаза 56 фронт E (buyer #55):
  // один захват может поймать промежуточный растр (фон buyer #50,
  // шрифт/композитор первого тематического кадра buyer #55) —
  // кадр честный, но не финальный, diff против эталона красный
  // без дефекта продукта. Классом для всех снимков: захват
  // повторяется с паузой, пока кадр не повторится вне масок
  // времени requiredConsecutive раз подряд (maskedSha256 равен,
  // либо разница только в aa-бюджете diff-гейта — те же пороги
  // screenshot-diff, не ослаблены), максимум maxAttempts
  // захватов поименно. Сырые байты не сравниваются: часы и
  // обратный отсчёт внутри кадра тикают между захватами и
  // ломали байтовое равенство осевшего кадра, а флип внутри
  // одной секунды байтово «стабилизировался». Не повторился за
  // максимум — captureProblems поименно вызывающему, последний
  // кадр остаётся доказательством; не декодируется/не читается
  // — тоже поименно, повторение недоказано, а не PASS.
  const stabilityMaxAttempts = Math.max(
    2,
    Math.round(o.captureStabilityAttempts ?? CAPTURE_STABILITY_MAX_ATTEMPTS),
  );
  const stabilityRequired = Math.max(
    2,
    Math.min(
      stabilityMaxAttempts,
      Math.round(o.captureStabilityRequired ?? CAPTURE_STABILITY_REQUIRED_CONSECUTIVE),
    ),
  );
  const stabilityWaitMs = o.captureStabilityWaitMs ?? CAPTURE_STABILITY_WAIT_MS;
  // Ф56G: прогрев первого тематического кадра поименно опцией
  // вызывающего (только первый fixture-снимок): throwaway-захват
  // в отдельный файл + ожидание дольше жизни флипа gate #65 до
  // зачётных захватов. 0/нет опции — прежний путь всех снимков.
  const warmupWaitMs = Math.max(0, Math.round(o.captureWarmupWaitMs ?? 0));
  // Ф56J (gate #68): инъекция времени прогрева только для
  // детерминированного теста. По умолчанию прежние Date.now и
  // setTimeout — поведение аудита не меняется; тест подставляет
  // фейковые часы/ожидание и доказывает запрошенную паузу
  // поименно, а не фактические миллисекунды: реальный setTimeout
  // может сработать чуть раньше срока, а усечение Date.now до
  // целых миллисекунд даёт waitedMs меньше запрошенного под
  // нагрузкой CI (ложный красный при честном ожидании).
  const warmupNow = typeof o.captureWarmupNow === 'function' ? o.captureWarmupNow : Date.now;
  const warmupSleep =
    typeof o.captureWarmupSleep === 'function'
      ? o.captureWarmupSleep
      : (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const shotName = path.basename(file);
  // Подпись кадра вне масок времени по имени файла (маски
  // screenshot-diff привязаны к имени снимка). null-подпись =
  // повторение этим захватом не доказать поименно.
  const captureSignature = (targetFile) => {
    let buf;
    try {
      buf = fs.readFileSync(targetFile || file);
    } catch (_) {
      return { signature: null, verdict: 'unreadable' };
    }
    const signature = describeScreenshot(buf, shotName);
    if (!signature.maskedSha256 || !signature.aaRef)
      return { signature: null, verdict: 'undecodable' };
    return { signature, verdict: null };
  };
  // Вердикт текущего кадра против предыдущего вне масок времени.
  const compareSignatures = (prev, cur) => {
    if (!prev || !cur) return { verdict: cur ? 'prev-unproven' : 'unproven', equal: false };
    if (prev.maskedSha256 === cur.maskedSha256)
      return { verdict: 'masked-equal', equal: true, totalL1: 0, changedTiles: 0 };
    const aa = aaCompare(cur, prev, shotName);
    if (!aa) return { verdict: 'aa-uncomparable', equal: false };
    return {
      verdict: aa.bgResampleOnly ? 'bg-resample' : aa.aaOnly ? 'aa-only' : 'differs',
      equal: aa.aaOnly,
      totalL1: aa.totalL1,
      changedTiles: aa.changedTiles,
      maxTileChannel: aa.maxTileChannel,
    };
  };
  const captureOnce = async (attempt, targetFile, stabilize) => {
    const shotFile = targetFile || file;
    let frame = null;
    try {
      frame = await withTimeout(
        win.evaluate(screenshotFrameProbeInPage, frameTimeoutMs),
        frameTimeoutMs + 5000,
        label + ' frame-probe',
      );
    } catch (err) {
      if (isNavigationDestroyedError(err)) throw err;
      frame = { frames: 0, probeError: String(err?.message || err) };
    }
    if ((!frame || frame.frames < 2) && typeof win.bringToFront === 'function') {
      try {
        await withTimeout(win.bringToFront(), 5000, label + ' bringToFront');
      } catch (err) {
        if (isNavigationDestroyedError(err)) throw err;
      }
      try {
        frame = await withTimeout(
          win.evaluate(screenshotFrameProbeInPage, frameTimeoutMs),
          frameTimeoutMs + 5000,
          label + ' frame-probe after bringToFront',
        );
      } catch (err) {
        if (isNavigationDestroyedError(err)) throw err;
        frame = { frames: 0, probeError: String(err?.message || err) };
      }
    }
    // Фаза 56 фронт I (buyer #59): увод мыши в нейтральную точку
    // и ожидание исчезновения тултипа/hover классом перед каждым
    // захватом, каким бы путём он ни пошёл (playwright/CDP,
    // warmup, повтор после bringToFront). После frame-probe:
    // его blur уже снял фокус, держащий тултип, осталась мышь
    // настоящего клика по плитке темы над вкладкой под курсором.
    // До заморозки: hover-transition ухода курсора заморозка
    // доводит до финального состояния, а не снимает середину.
    const hoverPark = await parkMouseBeforeCapture(win, label, o);
    if (frame && typeof frame === 'object') frame.hoverPark = hoverPark;
    // Фаза 56 фронт A (buyer #51): заморозка анимаций классом
    // непосредственно перед захватом, каким бы путём он ни пошёл:
    // у CDP fromSurface=false опции animations=disabled нет, а
    // Playwright после снимка анимации возобновляет. Факты и
    // проблемы поименно — в frame/результат, снимок при провале
    // заморозки всё равно снимается доказательством.
    const animationFreeze = await freezeAnimationsBeforeCapture(win, label, o);
    if (frame && typeof frame === 'object') frame.animationFreeze = animationFreeze;
    // Фаза 54 (buyer #43): кадры не производятся даже после
    // bringToFront — Playwright-захват поверхности зависнет до
    // timeout (20с×2 в buyer #43). Сначала названный CDP-захват
    // fromSurface=false; не вышло — обычный захват всё равно
    // пробуется, его timeout/ошибка и CDP-ошибка обе в диагнозе.
    let cdpError = null;
    if (!frame || frame.frames < 2) {
      try {
        const cdp = await cdpCaptureScreenshot(win, shotFile, label, o);
        const raw = {
          frame,
          method: cdp.method,
          cdpBytes: cdp.bytes,
          cdpError: null,
          animationFreeze,
          animationProblems: [...animationFreeze.problems],
          hoverPark,
          hoverProblems: [...hoverPark.problems],
        };
        return stabilize === false ? raw : stabilizeCapture(raw);
      } catch (err) {
        if (isNavigationDestroyedError(err)) throw err;
        cdpError = String(err?.message || err);
      }
    }
    try {
      await withTimeout(
        win.screenshot({
          path: shotFile,
          animations: 'disabled',
          caret: 'hide',
          scale: 'css',
          timeout: shotTimeoutMs,
        }),
        shotTimeoutMs + 5000,
        label,
      );
    } catch (err) {
      err.auditFrame = frame;
      err.auditAttempt = attempt;
      err.auditCdpError = cdpError;
      err.auditAnimationProblems = [...animationFreeze.problems];
      err.auditHoverProblems = [...hoverPark.problems];
      throw err;
    }
    const raw = {
      frame,
      method: 'playwright',
      cdpError,
      animationFreeze,
      animationProblems: [...animationFreeze.problems],
      hoverPark,
      hoverProblems: [...hoverPark.problems],
    };
    return stabilize === false ? raw : stabilizeCapture(raw);
  };
  // Повторный захват тем же путём, что первый (playwright/CDP),
  // без нового frame-probe: probe уже доказал состояние, здесь
  // доказывается только повторение кадра вне масок времени.
  // Timeout повторного захвата — честная ошибка попытки с
  // диагнозом, как первый. Сохраняется последний снятый кадр:
  // при стабильности это повторяющийся кадр, при вечном флипе —
  // кадр-доказательство к проблеме поименно.
  const stabilizeCapture = async (first) => {
    const animationProblems = [...(first.animationProblems || [])];
    let animationFreeze = first.animationFreeze || null;
    const hoverProblems = [...(first.hoverProblems || [])];
    // Факт увода мыши снимка: initial — состояние до первого
    // захвата (тултип buyer #59 виден именно там), clean/final —
    // по всем захватам цепочки: вернувшаяся между повторами
    // подсказка не прячется за чистым первым уводом.
    let hoverPark = first.hoverPark || null;
    let hoverParkClean = hoverPark ? !!hoverPark.clean : false;
    let hoverParkWaitedMs = hoverPark?.waitedMs || 0;
    let hoverParkAttempts = hoverPark?.attempts || 0;
    const facts = [];
    let prev = captureSignature();
    facts.push({
      attempt: 1,
      method: first.method,
      maskedSha256: prev.signature ? prev.signature.maskedSha256 : null,
      verdict: prev.signature ? 'first' : prev.verdict,
    });
    let captures = 1;
    let consecutive = prev.signature ? 1 : 0;
    let stable = consecutive >= stabilityRequired;
    while (!stable && captures < stabilityMaxAttempts) {
      await new Promise((resolve) => setTimeout(resolve, stabilityWaitMs));
      // Фаза 56 фронт I (buyer #59): повторный захват — снова увод
      // мыши и проверка тултипа/hover. Пауза стабильности и
      // перерендер экрана под неподвижным курсором могли вернуть
      // подсказку между захватами; нейтральная точка та же, мышь
      // уже там, подтверждающий пробник дешёв, а кадр с тултипом
      // не объявляется стабильным эталоном молча.
      const repeatPark = await parkMouseBeforeCapture(win, label, o);
      hoverProblems.push(...repeatPark.problems);
      hoverParkClean = hoverParkClean && !!repeatPark.clean;
      hoverParkWaitedMs += repeatPark.waitedMs || 0;
      hoverParkAttempts += repeatPark.attempts || 0;
      hoverPark = hoverPark
        ? {
            ...hoverPark,
            clean: hoverParkClean,
            final: repeatPark.final,
            waitedMs: hoverParkWaitedMs,
            attempts: hoverParkAttempts,
          }
        : repeatPark;
      if (first.frame && typeof first.frame === 'object') {
        first.frame.hoverPark = hoverPark;
      }
      // Фаза 56 фронт A (buyer #51): повторный захват — снова
      // заморозка. Playwright после предыдущего снимка возобновил
      // анимации, пауза stabilityWaitMs увела фазу логотипа, и без
      // повторной заморозки соседние кадры различались бы фазой, а
      // не растром: стабильность не наступала или наступала на
      // произвольной фазе против эталона.
      animationFreeze = await freezeAnimationsBeforeCapture(win, label, o);
      animationProblems.push(...animationFreeze.problems);
      if (first.frame && typeof first.frame === 'object') {
        first.frame.animationFreeze = animationFreeze;
      }
      try {
        if (first.method === 'playwright') {
          await withTimeout(
            win.screenshot({
              path: file,
              animations: 'disabled',
              caret: 'hide',
              scale: 'css',
              timeout: shotTimeoutMs,
            }),
            shotTimeoutMs + 5000,
            label + ' stability capture ' + (captures + 1),
          );
        } else {
          await cdpCaptureScreenshot(win, file, label, o);
        }
      } catch (err) {
        err.auditFrame = first.frame;
        err.auditAnimationProblems = [...animationProblems];
        err.auditHoverProblems = [...hoverProblems];
        throw err;
      }
      captures += 1;
      const cur = captureSignature();
      const compared = cur.signature
        ? compareSignatures(prev.signature, cur.signature)
        : { verdict: cur.verdict, equal: false };
      facts.push({
        attempt: captures,
        method: first.method,
        maskedSha256: cur.signature ? cur.signature.maskedSha256 : null,
        verdict: compared.verdict,
        totalL1: compared.totalL1 ?? null,
        changedTiles: compared.changedTiles ?? null,
        maxTileChannel: compared.maxTileChannel ?? null,
      });
      consecutive = compared.equal ? consecutive + 1 : cur.signature ? 1 : 0;
      prev = cur;
      stable = consecutive >= stabilityRequired;
    }
    const captureProblems = stable
      ? []
      : [
          label +
            ': кадр не стабилизировался за ' +
            captures +
            ' захватов (нужно ' +
            stabilityRequired +
            ' подряд одинаковых вне масок времени, максимум ' +
            stabilityMaxAttempts +
            ', пауза ' +
            stabilityWaitMs +
            'мс, метод ' +
            first.method +
            '): цепочка ' +
            captureStabilityChain(facts) +
            ' — последний кадр сохранён доказательством, эталоном не является',
        ];
    if (first.frame && typeof first.frame === 'object') {
      first.frame.captureStable = stable;
      first.frame.captureAttempts = captures;
      first.frame.captureStabilityFacts = facts;
    }
    return {
      ...first,
      captureStable: stable,
      captureAttempts: captures,
      captureRequiredConsecutive: stabilityRequired,
      captureMaxAttempts: stabilityMaxAttempts,
      captureStabilityWaitMs: stabilityWaitMs,
      captureStabilityFacts: facts,
      captureProblems,
      animationFreeze,
      animationProblems,
      hoverPark,
      hoverProblems,
    };
  };
  const result = await withNavigationRetry(
    label,
    async () => {
      // Фаза 54: закрытие оверлеев — только по явному флагу
      // вызывающего (01-after-clicks после инвентаря). Снимки
      // настроек/матрицы оверлей требуют открытым, их не трогаем.
      // Результат закрытия возвращается поименно и при успехе, и
      // при провале захвата (auditOverlayClose на ошибке):
      // незакрывшийся оверлей — проблема вызывающего, не пропуск.
      const overlayClose = o.closeOverlaysBeforeCapture
        ? await closeOverlaysBeforeScreenshot(win, label, o)
        : null;
      // Ф56G: throwaway-прогрев до зачётных захватов. Файл
      // прогрева удаляется в любом исходе и в артефакт/эталоны не
      // попадает; ожидание после него — поименно в фактах снимка.
      // Провал прогрева не маскируется: он уходит в тот же
      // timeout-повтор после bringToFront, что и провал захвата,
      // а его ошибка названа в результате/диагнозе.
      let captureWarmup = null;
      try {
        if (warmupWaitMs > 0) {
          const warmupFile = file + '.warmup.png';
          const warmupStartedAt = warmupNow();
          try {
            const warm = await captureOnce(0, warmupFile, false);
            captureWarmup = {
              waitMs: warmupWaitMs,
              method: warm.method,
              animationProblems: [...(warm.animationProblems || [])],
              hoverProblems: [...(warm.hoverProblems || [])],
            };
          } finally {
            try {
              fs.rmSync(warmupFile, { force: true });
            } catch (_) {
              /* throwaway не должен ронять аудит при удалении */
            }
          }
          await warmupSleep(warmupWaitMs);
          captureWarmup.waitedMs = warmupNow() - warmupStartedAt;
        }
        const shot = await captureOnce(1);
        return {
          attempts: 1,
          ...shot,
          overlayClose,
          captureWarmup,
          animationProblems: [
            ...new Set([
              ...(captureWarmup?.animationProblems || []),
              ...(shot.animationProblems || []),
            ]),
          ],
          hoverProblems: [
            ...new Set([...(captureWarmup?.hoverProblems || []), ...(shot.hoverProblems || [])]),
          ],
        };
      } catch (err) {
        err.auditOverlayClose = overlayClose;
        if (isNavigationDestroyedError(err)) throw err;
        if (!/timeout/i.test(String(err?.message || err))) throw err;
        // Один повтор после bringToFront: перекрытое/потерявшее
        // фокус окно снова производит кадры. Второй timeout —
        // честная проблема с диагнозом обеих попыток.
        if (typeof win.bringToFront === 'function') {
          try {
            await withTimeout(win.bringToFront(), 5000, label + ' bringToFront retry');
          } catch (_) {
            /* диагноз даст frame-probe повторной попытки */
          }
        }
        try {
          const shot = await captureOnce(2);
          return {
            attempts: 2,
            ...shot,
            overlayClose,
            captureWarmup,
            firstError: String(err?.message || err),
            animationProblems: [
              ...(err.auditAnimationProblems || []),
              ...(shot.animationProblems || []),
            ],
            hoverProblems: [...(err.auditHoverProblems || []), ...(shot.hoverProblems || [])],
          };
        } catch (err2) {
          if (isNavigationDestroyedError(err2)) throw err2;
          const failure = new Error(
            label +
              ': скриншот не снят за 2 попытки (таймаут захвата ' +
              shotTimeoutMs +
              'мс, animations=disabled, scale=css); попытка1: ' +
              String(err?.message || err) +
              ' [' +
              screenshotDiagnosis(err.auditFrame) +
              (err.auditCdpError ? '; CDP: ' + err.auditCdpError : '') +
              ']; попытка2 после bringToFront: ' +
              String(err2?.message || err2) +
              ' [' +
              screenshotDiagnosis(err2.auditFrame) +
              (err2.auditCdpError ? '; CDP: ' + err2.auditCdpError : '') +
              ']' +
              (overlayClose
                ? '; оверлеи до закрытия=[' +
                  overlayClose.initial.join(',') +
                  '] осталось=[' +
                  overlayClose.remaining.join(',') +
                  ']'
                : ''),
          );
          failure.auditOverlayClose = overlayClose;
          failure.auditAnimationProblems = [
            ...(err.auditAnimationProblems || []),
            ...(err2.auditAnimationProblems || []),
          ];
          failure.auditHoverProblems = [
            ...(err.auditHoverProblems || []),
            ...(err2.auditHoverProblems || []),
          ];
          throw failure;
        }
      }
    },
    o,
  );
  return result.value;
}
// Прогресс пишется ДО рискованного шага: даже при убийстве job по
// timeout артефакт называет последний этап и уже снятые скриншоты.
function writeProgress(outDir, stage, extra) {
  console.log('[BUYER-AUDIT] stage=' + stage);
  if (!outDir) return;
  try {
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(
      path.join(outDir, 'buyer-audit-progress.json'),
      JSON.stringify(Object.assign({ stage, at: new Date().toISOString() }, extra || {}), null, 2),
    );
  } catch (_) {
    /* прогресс не должен ронять аудит */
  }
}
// Фаза 45: stdout/stderr приложения и диагнозы запуска — в evidence
// файл рядом с progress, чтобы следующий провал был с причиной, а
// не голый timeout. Запись evidence никогда не роняет аудит.
function appendAppLog(outDir, phase, stream, chunk) {
  if (!outDir) return;
  try {
    fs.mkdirSync(outDir, { recursive: true });
    fs.appendFileSync(
      path.join(outDir, 'buyer-audit-app.log'),
      '[' + new Date().toISOString() + '] ' + phase + ' ' + stream + ': ' + String(chunk),
    );
  } catch (_) {
    /* evidence не должен ронять аудит */
  }
}
// Warning cleanup пишется В progress, но этап и исходную ошибку не
// затирает: предыдущий progress сохраняется, добавляется поле.
function writeCleanupWarning(outDir, warning) {
  console.error('[BUYER-AUDIT] WARNING cleanup: ' + warning);
  if (!outDir) return;
  try {
    fs.mkdirSync(outDir, { recursive: true });
    const file = path.join(outDir, 'buyer-audit-progress.json');
    let prev = { stage: 'cleanup-warning' };
    try {
      prev = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (_) {
      prev = { stage: 'cleanup-warning' };
    }
    fs.writeFileSync(
      file,
      JSON.stringify(
        Object.assign({}, prev, {
          cleanupWarning: warning,
          cleanupWarningAt: new Date().toISOString(),
        }),
        null,
        2,
      ),
    );
  } catch (_) {
    /* warning уже в консоли, progress не должен ронять аудит */
  }
}
// Фаза 47: этап, на котором аудит умер, не затирается финальным
// 'failed'/'deadline-exceeded': предыдущий stage сохраняется как
// lastStage, иначе артефакт красного рана не называет место провала.
function readProgressStage(outDir) {
  if (!outDir) return null;
  try {
    const prev = JSON.parse(
      fs.readFileSync(path.join(outDir, 'buyer-audit-progress.json'), 'utf8'),
    );
    return typeof prev.stage === 'string' ? prev.stage : null;
  } catch (_) {
    return null;
  }
}
function writeFailedProgress(outDir, stage, error, extra) {
  const lastStage = readProgressStage(outDir);
  writeProgress(outDir, stage, Object.assign({ error, lastStage }, extra || {}));
}
// Фаза 45 (#32): cleanup профиля НИКОГДА не бросает и не маскирует
// исходную ошибку. EBUSY/EPERM (Chromium держит .db профиля после
// timeout) — retry внутри rmSync, после исчерпания — warning в
// progress, не throw. rmImpl — только для seeded proof-теста.
function cleanupProfile(dir, outDir, rmImpl) {
  if (config.keepProfile) return { ok: true, kept: true };
  try {
    (rmImpl || fs.rmSync)(dir, {
      recursive: true,
      force: true,
      maxRetries: 10,
      retryDelay: 500,
    });
    return { ok: true };
  } catch (err) {
    const code = err?.code ? err.code : '?';
    const warning = 'профиль не удалён после retry (' + code + '): ' + dir + ' — ' + err?.message;
    writeCleanupWarning(outDir, warning);
    return { ok: false, warning, code };
  }
}
// Фаза 46: свободный порт CDP выбирается динамически (listen 0 на
// 127.0.0.1), фиксированный порт в CI сталкивался бы с чужими
// процессами и параллельными прогонами. Гонка «порт освободили —
// exe занял» честно ловится этапом cdp с диагнозом, не тишиной.
function pickFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = address && typeof address === 'object' ? address.port : null;
      server.close(() => {
        if (port) resolve(port);
        else reject(new Error('свободный порт CDP не получен'));
      });
    });
  });
}
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
function procExited(proc) {
  return (
    !proc ||
    (proc.exitCode !== null && proc.exitCode !== undefined) ||
    (proc.signalCode !== null && proc.signalCode !== undefined)
  );
}
function waitForExit(proc, ms) {
  if (procExited(proc)) return Promise.resolve(true);
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), ms);
    proc.once('exit', () => {
      clearTimeout(timer);
      resolve(true);
    });
  });
}
// Фаза 46: browser.close() в CDP только отключает Playwright, exe
// продолжает жить и держать профиль. Дерево процесса убивается
// явно: Windows — taskkill /T /F (Electron-дети GPU/renderer иначе
// остаются и держат .db профиля, класс EBUSY #32), fallback —
// proc.kill; exit ждётся с дедлайном, не «послали и забыли».
async function killProcessTree(proc, phase, outDir, opts) {
  const o = opts || {};
  if (!proc) {
    const reason = 'proc=null: spawn не вернул процесс, убивать некого';
    appendAppLog(outDir, phase, 'diagnosis', reason + '\n');
    return { killed: false, reason };
  }
  const pid = proc.pid || null;
  if (procExited(proc)) return { killed: true, alreadyExited: true, pid };
  const platform = o.platform || process.platform;
  let signalled = false;
  if (platform === 'win32' && pid) {
    signalled = await new Promise((resolve) => {
      try {
        (o.execFile || execFile)(
          'taskkill',
          ['/PID', String(pid), '/T', '/F'],
          { timeout: 10000, windowsHide: true },
          (err) => resolve(!err),
        );
      } catch (_) {
        resolve(false);
      }
    });
    appendAppLog(
      outDir,
      phase,
      'diagnosis',
      'taskkill /T /F pid=' + pid + ' ok=' + signalled + '\n',
    );
  }
  if (!signalled && typeof proc.kill === 'function') {
    try {
      signalled = proc.kill() !== false;
    } catch (_) {
      signalled = false;
    }
  }
  let exited = await waitForExit(proc, o.exitTimeoutMs || 10000);
  if (!exited && typeof proc.kill === 'function') {
    try {
      proc.kill('SIGKILL');
    } catch (_) {
      /* второй сигнал не удался — диагноз ниже по exited=false */
    }
    exited = await waitForExit(proc, 5000);
  }
  appendAppLog(
    outDir,
    phase,
    'diagnosis',
    'app process kill pid=' + (pid || '?') + ' exited=' + exited + '\n',
  );
  return { killed: exited, signalled, pid };
}
function handleProc(handle) {
  if (!handle) return null;
  if (handle.proc) return handle.proc;
  if (typeof handle.process === 'function') {
    try {
      return handle.process();
    } catch (_) {
      return null;
    }
  }
  return handle.pid || handle.kill ? handle : null;
}
// Фаза 45/46: при ошибке любого этапа процесс приложения убивается
// сразу, а не висит дочерним до step timeout. handle=null (launch
// не вернул процесс) — честный диагноз, завершение гарантирует
// force exit в main.
async function closeBrowser(handle, phase, outDir, ms) {
  if (handle?.browser && typeof handle.browser.close === 'function') {
    await withTimeout(handle.browser.close(), ms, 'browser.close').catch((err) =>
      appendAppLog(outDir, phase, 'diagnosis', 'browser.close: ' + err?.message + '\n'),
    );
  }
}
async function killApp(handle, phase, outDir, opts) {
  if (!handle) {
    const reason = 'app=null: процесс приложения не запущен, убивать некого';
    appendAppLog(outDir, phase, 'diagnosis', reason + '\n');
    return { killed: false, reason };
  }
  await closeBrowser(handle, phase, outDir, 5000);
  return killProcessTree(handleProc(handle), phase, outDir, opts);
}
async function closeApp(handle, phase, outDir, opts) {
  if (!handle) return { killed: false, reason: 'app=null' };
  // CDP: browser.close() exe НЕ убивает — после отключения
  // Playwright дерево процесса убивается явно и ждётся exit,
  // иначе профиль останется залочен для cleanup (EBUSY #32).
  await closeBrowser(handle, phase || 'close', outDir, 15000);
  return killProcessTree(handleProc(handle), phase || 'close', outDir, opts);
}
// Подписка на stdout/stderr сразу после spawn, ДО CDP/firstWindow:
// зависание любого этапа тогда оставляет вывод приложения в evidence.
function attachAppOutput(procOrHandle, outDir, phase) {
  const state = { tail: '', exit: null };
  const proc = handleProc(procOrHandle) || procOrHandle;
  try {
    for (const stream of ['stdout', 'stderr']) {
      if (typeof proc?.[stream]?.on === 'function') {
        proc[stream].on('data', (chunk) => {
          const text = String(chunk);
          state.tail = (state.tail + text).slice(-8000);
          appendAppLog(outDir, phase, stream, text);
        });
      }
    }
    if (typeof proc?.on === 'function') {
      proc.on('exit', (code, signal) => {
        state.exit = { code, signal };
        appendAppLog(outDir, phase, 'exit', 'code=' + code + ' signal=' + signal + '\n');
      });
      proc.on('error', (err) => {
        appendAppLog(outDir, phase, 'diagnosis', 'process error: ' + err?.message + '\n');
      });
    }
  } catch (err) {
    appendAppLog(outDir, phase, 'diagnosis', 'stdout/stderr недоступны: ' + err?.message + '\n');
  }
  return state;
}
// Ожидание CDP endpoint: поллинг /json/version до дедлайна этапа
// cdp. Ранний exit exe — фейл сразу с кодом, а не полные 60с
// молчания; ответ без webSocketDebuggerUrl/Browser — не CDP.
async function waitCdpEndpoint(endpoint, proc, output, timeoutMs, fetchImpl, pollMs) {
  const deadline = Date.now() + timeoutMs;
  let lastError = 'endpoint ещё не ответил';
  while (Date.now() < deadline) {
    if (procExited(proc)) {
      throw new Error(
        'exe завершился до CDP (exit=' + JSON.stringify(output?.exit || null) + '), ' + lastError,
      );
    }
    try {
      const res = await fetchImpl(endpoint + '/json/version', {
        signal: AbortSignal.timeout(2000),
      });
      if (res?.ok) {
        const info = await res.json();
        if (info && (info.webSocketDebuggerUrl || info.Browser)) return info;
        lastError = '/json/version без webSocketDebuggerUrl/Browser';
      } else {
        lastError = '/json/version HTTP ' + (res ? res.status : '?');
      }
    } catch (err) {
      lastError = String(err?.message || err);
    }
    await sleep(pollMs || 250);
  }
  throw new Error('CDP endpoint не поднялся за ' + timeoutMs + 'ms: ' + lastError);
}
// Окно приложения среди CDP-страниц: about:blank/devtools/chrome —
// служебные, аудит ждёт реальную страницу (file:// приложения) до
// дедлайна этапа firstWindow, виденные URL — в диагноз фейла.
function isAppPageUrl(url) {
  const u = String(url || '');
  return !!u && u !== 'about:blank' && !/^(devtools|chrome|chrome-extension):/i.test(u);
}
async function waitFirstWindow(browser, proc, output, timeoutMs, pollMs) {
  const deadline = Date.now() + timeoutMs;
  let seen = [];
  while (Date.now() < deadline) {
    if (procExited(proc)) {
      throw new Error(
        'exe завершился до окна приложения (exit=' +
          JSON.stringify(output?.exit || null) +
          '), страницы: ' +
          seen.join(', '),
      );
    }
    const pages = [];
    for (const context of browser.contexts ? browser.contexts() : []) {
      for (const page of context.pages ? context.pages() : []) pages.push(page);
    }
    seen = pages.map((page) => {
      try {
        return page.url();
      } catch (_) {
        return '?';
      }
    });
    const win = pages.find((_page, i) => isAppPageUrl(seen[i]));
    if (win) return win;
    await sleep(pollMs || 250);
  }
  throw new Error(
    'окно приложения не появилось за ' + timeoutMs + 'ms, страницы CDP: ' + seen.join(', '),
  );
}
// Фаза 47 (buyer #36): evidence падения загрузки главного фрейма
// (did-fail-load класс: ERR_FILE_NOT_FOUND renderer/index.html при
// живом CDP и созданном окне). Список app.asar читается из заголовка
// asar напрямую (plain Node внутрь .asar fs-ом не ходит): pickle
// [4][размер заголовка][размер строки][длина JSON], JSON дерева
// files с offset 16. Битый/отсутствующий asar — поименованная
// причина в evidence, не throw и не пустой список молча.
function listAsarEntries(asarPath) {
  let stat;
  try {
    stat = fs.statSync(asarPath);
  } catch (err) {
    return { exists: false, bytes: null, entries: [], error: String(err?.code || err) };
  }
  try {
    const fd = fs.openSync(asarPath, 'r');
    try {
      const head = Buffer.alloc(16);
      if (fs.readSync(fd, head, 0, 16, 0) < 16) throw new Error('asar короче заголовка');
      const jsonLen = head.readUInt32LE(12);
      if (!jsonLen || jsonLen > stat.size) throw new Error('asar: длина JSON заголовка вне файла');
      const jsonBuf = Buffer.alloc(jsonLen);
      if (fs.readSync(fd, jsonBuf, 0, jsonLen, 16) < jsonLen) {
        throw new Error('asar: JSON заголовка обрезан');
      }
      const header = JSON.parse(jsonBuf.toString('utf8'));
      const entries = [];
      const walk = (node, prefix) => {
        for (const [name, child] of Object.entries(node?.files || {})) {
          const rel = prefix ? prefix + '/' + name : name;
          if (child?.files) walk(child, rel);
          else entries.push(rel);
        }
      };
      walk(header, '');
      entries.sort();
      return { exists: true, bytes: stat.size, entries, error: null };
    } finally {
      fs.closeSync(fd);
    }
  } catch (err) {
    return { exists: true, bytes: stat.size, entries: [], error: String(err?.message || err) };
  }
}
// Цель loadFile из URL ошибки: .../resources/app.asar/renderer/
// index.html?mode=full -> renderer/index.html. URL без app.asar —
// не упакованная цель, asar-вердикт по ней не выносится.
function asarTargetFromUrl(url) {
  const clean = String(url || '').split(/[?#]/)[0];
  const marker = '/app.asar/';
  const at = clean.replace(/\\/g, '/').indexOf(marker);
  if (at < 0) return null;
  let target = clean.replace(/\\/g, '/').slice(at + marker.length);
  try {
    target = decodeURIComponent(target);
  } catch (_) {
    /* битый %-escape в URL — цель как есть, evidence честен */
  }
  return target || null;
}
function collectLoadFailureEvidence(input) {
  const exePath = input.exePath || null;
  const asarPath = exePath ? path.join(path.dirname(exePath), 'resources', 'app.asar') : null;
  const asar = asarPath
    ? listAsarEntries(asarPath)
    : { exists: false, bytes: null, entries: [], error: 'exePath не задан' };
  const rendererEntries = asar.entries.filter((e) => e.startsWith('renderer/'));
  const targetEntry = asarTargetFromUrl(input.url);
  let resourcesEntries = null;
  if (asarPath) {
    try {
      resourcesEntries = fs.readdirSync(path.dirname(asarPath)).sort();
    } catch (err) {
      resourcesEntries = ['<не читается: ' + String(err?.code || err) + '>'];
    }
  }
  return {
    at: new Date().toISOString(),
    phase: input.phase || null,
    stage: input.stage || null,
    errorCode: input.errorCode || null,
    errorUrl: input.url || null,
    pageTitle: input.page?.title || null,
    pageTextSnippet: input.page?.text ? String(input.page.text).slice(0, 500) : null,
    exePath,
    asarPath,
    asarExists: asar.exists,
    asarBytes: asar.bytes,
    asarParseError: asar.error,
    asarTotalEntries: asar.entries.length,
    targetEntry,
    targetPresent: targetEntry ? asar.entries.includes(targetEntry) : null,
    rendererAbsent: rendererEntries.length === 0,
    rendererEntries,
    resourcesEntries,
  };
}
// Evidence пишется в отдельный артефакт + диагноз в app.log; запись
// никогда не роняет аудит и не маскирует исходную ошибку загрузки.
function writeLoadFailureEvidence(outDir, evidence) {
  appendAppLog(
    outDir,
    evidence.phase || 'load',
    'diagnosis',
    'load-failure stage=' +
      evidence.stage +
      ' code=' +
      evidence.errorCode +
      ' url=' +
      evidence.errorUrl +
      ' target=' +
      evidence.targetEntry +
      ' targetPresent=' +
      evidence.targetPresent +
      ' asarExists=' +
      evidence.asarExists +
      ' asarParseError=' +
      evidence.asarParseError +
      ' rendererEntries=' +
      evidence.rendererEntries.length +
      (evidence.rendererAbsent
        ? ' (renderer/* в app.asar ОТСУТСТВУЮТ)'
        : ': ' + evidence.rendererEntries.join(', ')) +
      '\n',
  );
  if (!outDir) return null;
  try {
    fs.mkdirSync(outDir, { recursive: true });
    const file = path.join(outDir, 'buyer-audit-load-failure.json');
    let history = [];
    try {
      const prev = JSON.parse(fs.readFileSync(file, 'utf8'));
      history = Array.isArray(prev.history) ? prev.history : [prev];
    } catch (_) {
      history = [];
    }
    history.push(evidence);
    fs.writeFileSync(file, JSON.stringify({ ...evidence, history }, null, 2));
    return file;
  } catch (_) {
    return null;
  }
}
// Состояние страницы через CDP: страница ошибки Chromium несёт
// ERR_* текстом, приложение — маркеры welcome/вкладок. Только
// положительный ERR_* или отсутствие цели в распарсенном asar —
// вердикт падения; медленная загрузка без маркеров не фейлится.
async function inspectPageLoad(win) {
  if (!win || typeof win.evaluate !== 'function') return null;
  try {
    return await withTimeout(
      win.evaluate(() => ({
        href: location.href,
        title: document.title || '',
        readyState: document.readyState,
        text: document.body ? (document.body.textContent || '').slice(0, 1000) : '',
        hasAppMarker: !!document.querySelector(
          '#tabMain, #btnSaveKeyLogin, #btnSearchClan, #btnSettingsWelcome',
        ),
      })),
      5000,
      'inspect page load',
    );
  } catch (_) {
    return null;
  }
}
function loadFailureVerdict(page, evidence) {
  const errMatch = String(page?.text || page?.title || '').match(/\bERR_[A-Z_]+\b/);
  if (errMatch) return errMatch[0];
  if (evidence.asarExists && !evidence.asarParseError && evidence.targetPresent === false) {
    return 'ERR_FILE_NOT_FOUND';
  }
  return null;
}
// Полный диагноз падения загрузки: evidence в артефакт, progress
// этапом <phase>:load-failed (stage обнаружения внутри evidence),
// ошибка называет код, URL и цель в asar — без догадок по логам CI.
function failLoad(outDir, phase, stage, url, page, exePath, errorCode) {
  const evidence = collectLoadFailureEvidence({
    exePath,
    url,
    stage,
    phase,
    page,
    errorCode,
  });
  const file = writeLoadFailureEvidence(outDir, evidence);
  writeProgress(outDir, phase + ':load-failed', {
    errorCode: evidence.errorCode,
    errorUrl: evidence.errorUrl,
    detectedAtStage: stage,
    targetEntry: evidence.targetEntry,
    targetPresent: evidence.targetPresent,
    asarExists: evidence.asarExists,
    asarParseError: evidence.asarParseError,
    rendererAbsent: evidence.rendererAbsent,
    rendererEntries: evidence.rendererEntries,
    evidenceFile: file ? path.basename(file) : null,
  });
  return new Error(
    phase +
      ' load failed: ' +
      evidence.errorCode +
      ' url=' +
      evidence.errorUrl +
      ' target=' +
      evidence.targetEntry +
      ' targetPresent=' +
      evidence.targetPresent +
      ' renderer/* в app.asar: ' +
      (evidence.rendererAbsent
        ? 'отсутствуют'
        : evidence.rendererEntries.length + ' поименно в buyer-audit-load-failure.json'),
  );
}
// requestfailed навигации главного фрейма = did-fail-load через CDP:
// evidence пишется сразу по событию (этап — текущий progress), даже
// если падение случилось после первой инспекции страницы. Сбои
// подресурсов — только строка в app.log, не вердикт загрузки окна.
function attachLoadFailureWatch(win, env, outDir, phase) {
  if (!win || typeof win.on !== 'function') return;
  try {
    win.on('requestfailed', (req) => {
      try {
        const url = typeof req.url === 'function' ? req.url() : String(req.url || '');
        const failure = typeof req.failure === 'function' ? req.failure()?.errorText : req.failure;
        const isNavigation =
          typeof req.isNavigationRequest === 'function' ? req.isNavigationRequest() : false;
        if (!isNavigation) {
          appendAppLog(outDir, phase, 'diagnosis', 'requestfailed ' + failure + ' ' + url + '\n');
          return;
        }
        const code = String(failure || '').match(/\bERR_[A-Z_]+\b/)?.[0] || 'ERR_FAILED';
        const evidence = collectLoadFailureEvidence({
          exePath: env?.exePath,
          url,
          stage: readProgressStage(outDir) || phase + ':watch',
          phase,
          errorCode: code,
        });
        writeLoadFailureEvidence(outDir, evidence);
      } catch (_) {
        /* watch не должен ронять аудит */
      }
    });
  } catch (_) {
    /* страница без событий — инспекция состояния остаётся */
  }
}
// Проверка после domcontentloaded: страница ошибки к этому моменту
// закоммичена, ERR_* виден текстом. Приложение без маркеров, но и
// без ERR_* здесь не фейлится — его диагноз дадут следующие этапы.
async function checkPageLoaded(win, env, outDir, phase) {
  const page = await inspectPageLoad(win);
  if (!page) return;
  const url = page.href || (typeof win.url === 'function' ? win.url() : null);
  const probe = collectLoadFailureEvidence({ exePath: env?.exePath, url, phase });
  const code = loadFailureVerdict(page, probe);
  if (code) {
    throw failLoad(
      outDir,
      phase,
      readProgressStage(outDir) || phase + ':domcontentloaded',
      url,
      page,
      env?.exePath,
      code,
    );
  }
}
// Фаза 46 (buyer #34, опция B): spawn exe + CDP вместо Electron-
// launch через Node-инспектор. Этапы launch (spawn) / cdp
// (endpoint + connectOverCDP) / firstWindow (страница приложения)
// — раздельные progress и таймауты; ошибка любого — исходная
// ошибка сохранена, дерево процесса убито, диагноз и хвост вывода
// в progress/log. deps инъектируются только unit-тестами.
async function launchApp(deps, env, profileDir, outDir, phase, opts) {
  const o = opts || {};
  const chromium = deps?.chromium || (deps?.connectOverCDP ? deps : null);
  const spawnImpl = deps?.spawn || spawn;
  const fetchImpl = deps?.fetch || fetch;
  const pickPort = deps?.pickPort || pickFreePort;
  const launchTimeoutMs = o.launchTimeoutMs || config.timeoutMs;
  const cdpTimeoutMs = o.cdpTimeoutMs || config.timeoutMs;
  const firstWindowTimeoutMs = o.firstWindowTimeoutMs || config.timeoutMs;
  writeProgress(outDir, phase + ':launch');
  let proc = null;
  let port = null;
  let endpoint = null;
  let output = { tail: '', exit: null };
  try {
    if (!chromium || typeof chromium.connectOverCDP !== 'function') {
      throw new Error('Playwright без chromium.connectOverCDP');
    }
    port = await pickPort();
    endpoint = 'http://127.0.0.1:' + port;
    proc = spawnImpl(
      env.exePath,
      [
        '--user-data-dir=' + profileDir,
        '--remote-debugging-port=' + port,
        '--remote-debugging-address=127.0.0.1',
      ].concat(config.launchArgs),
      {
        env: Object.assign({}, process.env, config.env, { BLITZ_E2E: '1' }),
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      },
    );
    output = attachAppOutput(proc, outDir, phase);
    await withTimeout(
      new Promise((resolve, reject) => {
        proc.once('spawn', resolve);
        proc.once('error', reject);
      }),
      launchTimeoutMs,
      phase + ' spawn',
    );
  } catch (err) {
    const message = String(err?.message || err);
    const diagnosis =
      'spawn упакованного exe не удался (pid=' +
      (proc?.pid || 'нет') +
      ', порт CDP=' +
      (port || 'нет') +
      '), stdout/stderr и диагноз — в buyer-audit-app.log';
    appendAppLog(outDir, phase, 'diagnosis', diagnosis + '\n');
    const kill = proc ? await killProcessTree(proc, phase, outDir, o) : { killed: false };
    writeProgress(outDir, phase + ':launch-failed', {
      error: message,
      diagnosis,
      killed: kill.killed,
      pid: proc?.pid || null,
      port,
      endpoint,
      appOutputTail: output.tail.slice(-2000),
    });
    throw new Error(phase + ' launch failed: ' + message + ' [' + diagnosis + ']');
  }
  const pid = proc.pid || null;
  const handle = {
    browser: null,
    proc,
    pid,
    port,
    endpoint,
    process: () => proc,
  };
  writeProgress(outDir, phase + ':cdp', { pid, port, endpoint });
  try {
    await waitCdpEndpoint(endpoint, proc, output, cdpTimeoutMs, fetchImpl, o.pollMs);
    handle.browser = await withTimeout(
      chromium.connectOverCDP(endpoint),
      cdpTimeoutMs,
      phase + ' connectOverCDP',
    );
  } catch (err) {
    const message = String(err?.message || err);
    const diagnosis =
      'CDP не подключился к ' + endpoint + ' (pid=' + (pid || '?') + '), дерево процесса убито';
    appendAppLog(outDir, phase, 'diagnosis', diagnosis + '\n');
    const kill = await killApp(handle, phase, outDir, o);
    writeProgress(outDir, phase + ':cdp-failed', {
      error: message,
      diagnosis,
      killed: kill.killed,
      pid,
      port,
      endpoint,
      appOutputTail: output.tail.slice(-2000),
    });
    throw new Error(phase + ' cdp failed: ' + message + ' [' + diagnosis + ']');
  }
  writeProgress(outDir, phase + ':firstWindow', { pid, port, endpoint });
  let win;
  try {
    win = await waitFirstWindow(handle.browser, proc, output, firstWindowTimeoutMs, o.pollMs);
  } catch (err) {
    const message = String(err?.message || err);
    const diagnosis = 'страница приложения в CDP не появилась, дерево процесса убито';
    appendAppLog(outDir, phase, 'diagnosis', diagnosis + '\n');
    // Фаза 48 (buyer #37): страница не появилась — watch/checkPageLoaded
    // не запускались и evidence фазы 47 в артефакте не было. Пишем
    // evidence здесь: код/URL из хвоста вывода приложения, иначе
    // известная цель главного окна поименно.
    let evidenceFile = null;
    try {
      const tail = String(output.tail || '');
      const urlMatch = tail.match(/file:\/\/[^\s"']*renderer\/index\.html[^\s"']*/);
      const codeMatch = tail.match(/\bERR_[A-Z_]+\b/);
      const evidence = collectLoadFailureEvidence({
        exePath: env.exePath,
        url: urlMatch ? urlMatch[0] : null,
        stage: phase + ':firstWindow-failed',
        phase,
        errorCode: codeMatch ? codeMatch[0] : null,
      });
      const written = writeLoadFailureEvidence(outDir, evidence);
      evidenceFile = written ? path.basename(written) : null;
    } catch (_) {
      /* evidence не маскирует исходную ошибку firstWindow */
    }
    const kill = await killApp(handle, phase, outDir, o);
    writeProgress(outDir, phase + ':firstWindow-failed', {
      error: message,
      diagnosis,
      killed: kill.killed,
      pid,
      port,
      endpoint,
      evidenceFile,
      appOutputTail: output.tail.slice(-2000),
    });
    throw new Error(
      phase +
        ' firstWindow failed: ' +
        message +
        ' [app process kill: ' +
        JSON.stringify(kill) +
        ']',
    );
  }
  // Фаза 47 (#36): окно создано != renderer загрузился. Watch на
  // requestfailed навигации + инспекция состояния: ERR_* текстом
  // страницы ошибки или цель URL отсутствует в распарсенном asar —
  // фейл этапа load с полным evidence, а не загадочный провал
  // инвентаря пустой страницы ошибки этапами позже. Поллинг короткий:
  // маркер приложения или ERR_* останавливают его сразу, отсутствие
  // обоих за окно инспекции загрузку не фейлит (медленный CI).
  attachLoadFailureWatch(win, env, outDir, phase);
  const inspectDeadline = Date.now() + (o.loadInspectMs ?? 5000);
  for (;;) {
    const page = await inspectPageLoad(win);
    if (!page) break;
    const url = page.href || win.url();
    const probe = collectLoadFailureEvidence({ exePath: env.exePath, url, phase });
    const code = loadFailureVerdict(page, probe);
    if (code) {
      const err = failLoad(outDir, phase, phase + ':firstWindow', url, page, env.exePath, code);
      await killApp(handle, phase, outDir, o);
      throw err;
    }
    if (page.hasAppMarker || Date.now() >= inspectDeadline) break;
    await sleep(o.pollMs || 250);
  }
  writeProgress(outDir, phase + ':firstWindow-ok', { pid, port, endpoint, url: win.url() });
  return { app: handle, win, output, browser: handle.browser, proc, port, endpoint };
}
const DANGER_RE =
  /удалить|сбросить|сброс|обновить сейчас|установить|купить|оплатить|активировать|выйти|закрыть приложение|delete|reset|uninstall|buy|pay|activate|quit/i;

// Чистая классификация одной контролы из инвентаря страницы.
// c: {tag,type,id,text,visible,disabled,href,clicked,effect}
function classifyControl(c) {
  const text = String(c?.text || '').trim();
  const label = text || String(c?.id || '') || String(c?.tag || '?');
  if (!c?.visible) return { label, verdict: 'hidden', reason: 'не видна на дефолтном экране' };
  if (c.disabled) return { label, verdict: 'disabled', reason: 'выключена в дефолтном состоянии' };
  const href = String(c.href || '');
  if (/^javascript:\s*(void|;|$)/i.test(href)) {
    return { label, verdict: 'dead', reason: 'href=' + href };
  }
  if (DANGER_RE.test(label)) {
    return { label, verdict: 'skipped-danger', reason: 'опасное действие, аудит не нажимает' };
  }
  const clickable =
    c.tag === 'button' ||
    c.tag === 'a' ||
    c.role === 'button' ||
    (c.tag === 'input' && ['button', 'submit', 'checkbox', 'radio'].includes(c.type));
  if (!clickable) return { label, verdict: 'input', reason: 'поле ввода, клик не требуется' };
  // Фаза 52: note называет, почему клик не подтверждён (контрол
  // исчез после навигации, дедлайн, ошибка evaluate) — честный
  // not-clicked, а не тихий пропуск и не выдуманный alive.
  if (!c.clicked) return { label, verdict: 'not-clicked', reason: c.note || 'клик не выполнен' };
  if (c.effect) return { label, verdict: 'alive', reason: 'клик дал видимый эффект: ' + c.effect };
  return {
    label,
    verdict: 'dead',
    reason: c.note
      ? 'клик без видимого эффекта: ' + c.note
      : 'клик без видимого эффекта (DOM/навигация/диалог)',
  };
}

function summarizeInventory(controls) {
  const rows = (Array.isArray(controls) ? controls : []).map(classifyControl);
  const by = {};
  for (const r of rows) by[r.verdict] = (by[r.verdict] || 0) + 1;
  return {
    total: rows.length,
    by,
    dead: rows.filter((r) => r.verdict === 'dead'),
    // Критерий ПSKILL10: инвентарь = 0 мёртвых. not-clicked видимой
    // безопасной кнопки — тоже провал аудита, а не тихий пропуск.
    ok: rows.length > 0 && !by.dead && !by['not-clicked'],
    rows,
  };
}

// С12: все экраны главного окна и все 6 тем оформления. Экраны —
// вкладки tabMain/tabVehicles/tabSession/tabProgress (+tabGames,
// если видна на свежем профиле; её отсутствие не провал). Темы —
// UI_THEMES renderer/index.html; тест сверяет список с исходником,
// дрейф темы в UI без аудита не пройдёт.
const AUDIT_SCREENS = Object.freeze([
  { id: 'main', tabId: 'tabMain', label: 'Статистика', required: true },
  { id: 'vehicles', tabId: 'tabVehicles', label: 'Техника', required: true },
  { id: 'session', tabId: 'tabSession', label: 'Сессия', required: true },
  { id: 'progress', tabId: 'tabProgress', label: 'Прогресс', required: true },
  { id: 'games', tabId: 'tabGames', label: 'Игры', required: false },
]);
const AUDIT_THEMES = Object.freeze(['premium', 'military', 'neon', 'light', 'emerald', 'ice']);

// DEL-H2: экраны настроек, где живут парные контроли «Сохранить/
// Проверить ключ» и «Лицензия». Достижимы и со свежего профиля
// (шестерёнка welcome), в отличие от вкладок статистики, которым
// нужен аккаунт. «Найти клан» снимается на welcome/главной.
const AUDIT_SETTINGS = Object.freeze([
  { id: 'keys', setTab: 'keys', label: 'Настройки: Ключи' },
  { id: 'license', setTab: 'license', label: 'Настройки: Лицензия' },
]);

function planSettingsScreenshots() {
  return AUDIT_SETTINGS.map((s) => ({
    kind: 'settings',
    id: s.id,
    setTab: s.setTab,
    file: 'screen-settings-' + s.id + '.png',
  }));
}

// DEL-H2: одна функция — один видимый контрол на экране. Пары id —
// тот же контрол на разных экранах (welcome/настройки, вход/главная);
// оба видимы одновременно = дубль функции на одном экране = FAIL.
// «Сохранить ключ» и «Проверить без сохранения» — разные функции,
// подписи честно различают, парой дубля не считаются.
const FUNCTION_CONTROLS = Object.freeze({
  'save-key': Object.freeze(['btnSaveKey', 'btnSaveKeyLogin']),
  'check-key': Object.freeze(['btnCheckKey', 'btnCheckKeyLogin']),
  'find-clan': Object.freeze(['btnSearchClan', 'btnSearchClanMain']),
  'open-license': Object.freeze(['btnLicStrip']),
  'activate-license': Object.freeze(['btnLicActivate']),
});

function duplicateFunctionProblems(screen, visibleIds) {
  const visible = new Set(Array.isArray(visibleIds) ? visibleIds : []);
  const problems = [];
  for (const [fn, ids] of Object.entries(FUNCTION_CONTROLS)) {
    const present = ids.filter((id) => visible.has(id));
    if (present.length > 1) {
      problems.push(
        screen + ': функция ' + fn + ' продублирована на экране (' + present.join(', ') + ')',
      );
    }
  }
  return problems;
}

// Маркеры экрана для диагноза unknown (фаза 49): какие из этих id
// реально в DOM. Список дублируется литералом в probeInPage —
// функция сериализуется в страницу, замыканий у неё нет.
const AUDIT_MARKER_IDS = Object.freeze([
  'tabMain',
  'tabVehicles',
  'tabSession',
  'tabProgress',
  'tabGames',
  'btnSettings',
  'btnSettingsWelcome',
  'btnSaveKeyLogin',
  'btnSearchClan',
  'stOverlay',
  // Фаза 52: шапка и карточка сторожа поименно — отсутствие
  // главных экранов при dead=0 не маскируется (buyer #41).
  'logoHome',
  'logoHomeWelcome',
  'btnReloadAppWatch230',
  'btnReloadApp',
]);

// Состояние свежего профиля: вкладки статистики есть только при
// выбранном аккаунте; без него — welcome. Аудит не маскирует это
// PASS-ом: экраны без аккаунта честно остаются проблемой (нужен
// синтетический фикстурный профиль в CI, а не ключ владельца).
// Фаза 49: welcome определяется и по присутствию маркеров в DOM
// (markerIds), а не только по видимости — welcome под модалкой
// онбординга/«Что нового» это welcome, а не unknown; видимость
// при этом честно остаётся отдельным фактом диагноза. Одинокий
// btnSettings без tabMain аккаунтом не называется: unknown.
function classifyAuditState(tabIds, visibleIds, markerIds) {
  const tabs = new Set(Array.isArray(tabIds) ? tabIds : []);
  const visible = new Set(Array.isArray(visibleIds) ? visibleIds : []);
  const markers = new Set(Array.isArray(markerIds) ? markerIds : []);
  if (tabs.has('tabMain')) return 'account';
  if (
    visible.has('btnSaveKeyLogin') ||
    visible.has('btnSearchClan') ||
    visible.has('btnSettingsWelcome') ||
    markers.has('btnSettingsWelcome') ||
    markers.has('btnSaveKeyLogin') ||
    markers.has('btnSearchClan')
  ) {
    return 'welcome';
  }
  return 'unknown';
}

// Честный диагноз состояния/unknown одной строкой для problems:
// какие маркерные id в DOM и каких нет, видимые функции, скелет
// загрузки, открытые оверлеи, readyState и заголовки. Без этого
// buyer #38 давал голый unknown без причины.
function auditStateDiagnosis(phase, probe, wait) {
  const p = probe && typeof probe === 'object' ? probe : {};
  const markers = Array.isArray(p.markerIds) ? p.markerIds : [];
  const absent = AUDIT_MARKER_IDS.filter((id) => !markers.includes(id));
  const list = (value) => (Array.isArray(value) && value.length ? value.join(',') : 'нет');
  const waited =
    wait && typeof wait === 'object'
      ? ' ожидание=' +
        Math.round(wait.waitedMs || 0) +
        'мс попыток=' +
        (wait.attempts || 0) +
        (wait.timedOut ? ' дедлайн-исчерпан' : '') +
        (wait.lastError ? ' последняя-ошибка=' + wait.lastError : '')
      : '';
  return (
    phase +
    ': диагноз DOM markerIds=[' +
    list(markers) +
    '] отсутствуют=[' +
    list(absent) +
    '] tabIds=[' +
    list(p.tabIds) +
    '] visibleFunctionIds=[' +
    list(p.visibleFunctionIds) +
    '] visibleMarkerIds=[' +
    list(p.visibleMarkerIds) +
    '] skeleton=' +
    !!p.skeleton +
    ' overlays=[' +
    list(p.overlayIds) +
    '] readyState=' +
    (p.readyState || '?') +
    ' headings=[' +
    list(p.headings) +
    ']' +
    waited
  );
}

// Фаза 52 (buyer #41): главные экраны поименно. Живой экран —
// видимая шапка (logoHome/logoHomeWelcome) + видимая шестерёнка
// + видимые обязательные вкладки (account) или welcome-маркеры.
// Карточка/баннер сторожа (btnReloadAppWatch230/btnReloadApp в
// DOM — они создаются только при незавершённой загрузке) —
// проблема сама по себе: клик по «Обновить окно» честно alive и
// dead=0, но отсутствие шапки/вкладок этим не маскируется.
function mainScreenProblems(probe, phase) {
  const p = probe && typeof probe === 'object' ? probe : {};
  const markers = new Set(Array.isArray(p.markerIds) ? p.markerIds : []);
  const visible = new Set(Array.isArray(p.visibleMarkerIds) ? p.visibleMarkerIds : []);
  const watchdog = ['btnReloadAppWatch230', 'btnReloadApp'].filter((id) => markers.has(id));
  const missing = [];
  if (!visible.has('logoHome') && !visible.has('logoHomeWelcome')) {
    missing.push('шапка (logoHome/logoHomeWelcome)');
  }
  if (!visible.has('btnSettings') && !visible.has('btnSettingsWelcome')) {
    missing.push('шестерёнка (btnSettings/btnSettingsWelcome)');
  }
  const requiredTabs = AUDIT_SCREENS.filter((s) => s.required).map((s) => s.tabId);
  const tabsOk = requiredTabs.every((id) => visible.has(id));
  const welcomeOk = visible.has('btnSaveKeyLogin') || visible.has('btnSearchClan');
  if (!tabsOk && !welcomeOk) {
    missing.push(
      'вкладки главных экранов (' +
        requiredTabs.join('/') +
        ') и welcome-маркеры (btnSaveKeyLogin/btnSearchClan)',
    );
  }
  if (!watchdog.length && !missing.length) return [];
  const parts = [];
  if (watchdog.length) {
    parts.push('карточка сторожа загрузки в DOM (' + watchdog.join(', ') + ')');
  }
  if (missing.length) parts.push('отсутствуют: ' + missing.join('; '));
  return [
    phase +
      ': главные экраны не в порядке — ' +
      parts.join('; ') +
      '; dead=0 инвентаря это не маскирует, ' +
      auditStateDiagnosis(phase, p, null),
  ];
}

// План скриншотов С12: полная матрица каждый экран × каждая тема
// (5×6=30 при всех вкладках), а не экран в одной теме + темы на
// главной. Имена стабильны — манифест эталонов screenshot-diff
// ключуется ими. Нет вкладок (welcome) — снимков матрицы нет,
// недостающие обязательные экраны честно в missingRequired.
function planScreenshots(presentTabIds) {
  const present = new Set(Array.isArray(presentTabIds) ? presentTabIds : []);
  const shots = [];
  const missingRequired = [];
  for (const s of AUDIT_SCREENS) {
    if (!present.has(s.tabId)) {
      if (s.required) missingRequired.push(s.id);
      continue;
    }
    for (const t of AUDIT_THEMES) {
      shots.push({
        kind: 'screen',
        id: s.id,
        theme: t,
        tabId: s.tabId,
        file: 'screen-' + s.id + '-theme-' + t + '.png',
      });
    }
  }
  return { shots, missingRequired };
}

// Ожидаемый полный набор PNG аудита для манифеста эталонов: матрица
// всех экранов/тем + welcome + настройки ключей/лицензии + после
// кликов. Эталоны фиксируются только по реальным Windows-снимкам.
function expectedScreenshotFiles() {
  const allTabs = AUDIT_SCREENS.map((s) => s.tabId);
  return [
    '00-default-screen.png',
    ...planScreenshots(allTabs).shots.map((s) => s.file),
    ...planSettingsScreenshots().map((s) => s.file),
    '01-after-clicks.png',
  ];
}

// Фаза 53 (buyer #42): ожидаемая схема темы. Плитка «Светлая»
// ставит colorScheme=light, остальные тёмные темы — dark
// (system сохраняется только если был выбран до аудита; fixture
// стартует с dark, свежий профиль — premium+dark по умолчанию).
function expectedSchemeForTheme(theme) {
  return theme === 'light' ? 'light' : 'dark';
}
// Неприменение темы — проблема поименно: ожидаемая тема/схема
// против фактических из пробника. До фазы 53 пробник только
// записывал uiTheme=premium для каждой темы и аудит молчал.
function themeProblems(expectedTheme, probe, label) {
  if (!expectedTheme) return [];
  const p = probe && typeof probe === 'object' ? probe : {};
  const where = label || p.screen || '?';
  const problems = [];
  if (p.uiTheme !== expectedTheme) {
    problems.push(
      where +
        ': тема не применилась — ожидалась uiTheme=' +
        expectedTheme +
        ', фактически uiTheme=' +
        (p.uiTheme || 'нет') +
        ' (снимок не той темы, эталоном не является)',
    );
  }
  const expectedScheme = expectedSchemeForTheme(expectedTheme);
  if (p.scheme !== expectedScheme) {
    problems.push(
      where +
        ': схема темы не применилась — для uiTheme=' +
        expectedTheme +
        ' ожидалась scheme=' +
        expectedScheme +
        ', фактически scheme=' +
        (p.scheme || 'нет'),
    );
  }
  return problems;
}

// DOM-пробник одного экрана: чистый вердикт по собранным фактам.
// probe: {screen, uiTheme, scheme, tabIds, controls, headings,
//   horizontalOverflowPx, undefinedHits, brokenImages}
// expectedTheme (фаза 53): тема, которая обязана быть на снимке;
// расхождение — проблема поименно, а не тихая запись в отчёт.
function summarizeDomProbe(probe, expectedTheme) {
  const p = probe && typeof probe === 'object' ? probe : {};
  const expected = expectedTheme || p.expectedTheme || null;
  const problems = [];
  problems.push(...themeProblems(expected, p, p.screen));
  if (!p.controls) problems.push(p.screen + ': 0 контролов в DOM');
  if (p.horizontalOverflowPx > 1) {
    problems.push(p.screen + ': горизонтальный перелив ' + p.horizontalOverflowPx + 'px');
  }
  if (p.undefinedHits > 0) {
    problems.push(p.screen + ': видимый текст undefined/NaN x' + p.undefinedHits);
  }
  if (p.brokenImages > 0) problems.push(p.screen + ': битых картинок ' + p.brokenImages);
  problems.push(...duplicateFunctionProblems(p.screen || '?', p.visibleFunctionIds));
  return {
    screen: p.screen || '?',
    uiTheme: p.uiTheme || null,
    scheme: p.scheme || null,
    expectedTheme: expected,
    expectedScheme: expected ? expectedSchemeForTheme(expected) : null,
    // Фаза 49: факты DOM в отчёте, чтобы unknown/пропавший экран
    // диагностировался по артефакту, а не догадками.
    markerIds: Array.isArray(p.markerIds) ? p.markerIds : [],
    visibleMarkerIds: Array.isArray(p.visibleMarkerIds) ? p.visibleMarkerIds : [],
    overlayIds: Array.isArray(p.overlayIds) ? p.overlayIds : [],
    skeleton: !!p.skeleton,
    readyState: p.readyState || null,
    problems,
    ok: !problems.length,
  };
}

// Сверка артефакта с каналом: sha512 (base64) из latest.yml и/или
// ожидаемый sha256. Нет эталона = честно unknown, не «тот же артефакт».
function parseChannelLatest(text) {
  const m = String(text || '').match(/sha512:\s*'?([A-Za-z0-9+/=]+)'?/);
  const v = String(text || '').match(/^version:\s*'?([^'\s]+)'?/m);
  return { sha512: m ? m[1] : null, version: v ? v[1] : null };
}

function artifactVerdict(hashes, expected) {
  const e = expected || {};
  const checks = [];
  if (e.sha256) {
    checks.push({
      kind: 'sha256',
      ok: String(hashes.sha256).toLowerCase() === String(e.sha256).toLowerCase(),
    });
  }
  if (e.sha512) checks.push({ kind: 'sha512', ok: hashes.sha512 === e.sha512 });
  if (!checks.length) return { status: 'unknown', checks, reason: 'нет эталона канала' };
  return { status: checks.every((c) => c.ok) ? 'match' : 'mismatch', checks, reason: '' };
}

function hashFile(file) {
  const data = fs.readFileSync(file);
  return {
    sha256: crypto.createHash('sha256').update(data).digest('hex'),
    sha512: crypto.createHash('sha512').update(data).digest('base64'),
    bytes: data.length,
  };
}

// Свежий профиль: каталог создаётся пустым, настройки НЕ сидятся и
// переключатели НЕ предвключаются (урок 2.2.6). Возвращает путь и
// доказательство пустоты до запуска.
function freshProfileDir(seed) {
  const dir = fs.mkdtempSync(
    path.join(os.tmpdir(), config.profileDirName + ' audit ' + seed + '-'),
  );
  return { dir, entriesBefore: fs.readdirSync(dir) };
}

// Фаза 49 (подсказка фронта A, buyer #38): шаг 1 онбординга
// возможен только без ника/аккаунта, т.е. store фикстуры мог не
// дойти до приложения. Доказательство использования профиля
// снимается аудитом после закрытия приложения, до cleanup: если
// --user-data-dir дошёл до app.getPath('userData'), каталог полон
// файлов Chromium, а store.json переписан приложением; если в
// каталоге только исходный store.json (fixture) или пусто (fresh)
// — профиль приложением не использован, и это называется поименно,
// а не выводится из unknown. Секреты не читаются: только факт
// совпадения ника фикстуры и флаги онбординга.
function profileEvidence(dir, expectedNickname) {
  let entries = [];
  try {
    entries = fs.readdirSync(dir).sort();
  } catch (_) {
    entries = [];
  }
  const evidence = {
    entries: entries.slice(0, 40),
    entriesCount: entries.length,
    storePresent: entries.includes('store.json'),
    storeBytes: null,
    storeParseError: false,
    accountIsExpected: null,
    settingsNicknameIsExpected: null,
    onboardingDone: null,
    tourDone: null,
  };
  if (evidence.storePresent) {
    try {
      const raw = fs.readFileSync(path.join(dir, 'store.json'), 'utf8');
      evidence.storeBytes = Buffer.byteLength(raw);
      const store = JSON.parse(raw);
      if (expectedNickname) {
        evidence.accountIsExpected = store?.account?.nickname === expectedNickname;
        evidence.settingsNicknameIsExpected = store?.settings?.nickname === expectedNickname;
      }
      evidence.onboardingDone =
        typeof store?.settings?.onboardingDone === 'boolean' ? store.settings.onboardingDone : null;
      evidence.tourDone =
        typeof store?.settings?.tourDone === 'boolean' ? store.settings.tourDone : null;
    } catch (_) {
      evidence.storeParseError = true;
    }
  }
  return evidence;
}

function probeInPage(screenId) {
  const text = document.body ? document.body.innerText || '' : '';
  // Список дублирует AUDIT_MARKER_IDS литералом: функция
  // сериализуется в страницу, замыканий у неё нет.
  const markerIdList = [
    'tabMain',
    'tabVehicles',
    'tabSession',
    'tabProgress',
    'tabGames',
    'btnSettings',
    'btnSettingsWelcome',
    'btnSaveKeyLogin',
    'btnSearchClan',
    'stOverlay',
    'logoHome',
    'logoHomeWelcome',
    'btnReloadAppWatch230',
    'btnReloadApp',
  ];
  return {
    screen: screenId,
    uiTheme: document.body ? document.body.dataset.uiTheme || null : null,
    scheme: document.body ? document.body.dataset.scheme || null : null,
    tabIds: Array.from(document.querySelectorAll('[id^="tab"]'))
      .map((el) => el.id)
      .filter((id) => /^tab[A-Z]/.test(id)),
    controls: document.querySelectorAll('button, input, select, textarea, a[href], [role="button"]')
      .length,
    headings: Array.from(document.querySelectorAll('h1, h2'))
      .map((el) => (el.innerText || '').trim().slice(0, 60))
      .filter(Boolean)
      .slice(0, 8),
    horizontalOverflowPx: Math.max(
      0,
      document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
    undefinedHits: (text.match(/\bundefined\b|\bNaN\b/g) || []).length,
    brokenImages: Array.from(document.images).filter(
      (img) => img.complete && img.naturalWidth === 0 && img.src,
    ).length,
    // Фаза 49: маркеры экрана поименно (присутствие и видимость —
    // разные факты: модалка поверх welcome не делает его unknown),
    // скелет загрузки и открытые оверлеи для диагноза unknown.
    readyState: document.readyState,
    skeleton: !!document.querySelector('.skel, [aria-busy="true"]'),
    overlayIds: Array.from(document.querySelectorAll('.wn-overlay'))
      .map((el) => el.id || el.getAttribute('aria-label') || 'wn-overlay')
      .slice(0, 8),
    markerIds: markerIdList.filter((id) => document.getElementById(id)),
    visibleMarkerIds: markerIdList.filter((id) => {
      const el = document.getElementById(id);
      if (!el) return false;
      const rect = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return (
        rect.width > 0 &&
        rect.height > 0 &&
        style.visibility !== 'hidden' &&
        style.display !== 'none'
      );
    }),
    // DEL-H2: видимые контроли функций этого экрана. Панели
    // настроек с display:none и скрытые ветки не считаются:
    // rect 0 или visibility/display скрывают контрол честно.
    visibleFunctionIds: [
      'btnSaveKey',
      'btnSaveKeyLogin',
      'btnCheckKey',
      'btnCheckKeyLogin',
      'btnSearchClan',
      'btnSearchClanMain',
      'btnLicStrip',
      'btnLicActivate',
    ].filter((id) => {
      const el = document.getElementById(id);
      if (!el) return false;
      // Открытая модалка настроек перекрывает экран под ней:
      // контроли под оверлеем покупатель не видит и не нажимает.
      const overlay = document.getElementById('stOverlay');
      if (overlay && !overlay.contains(el)) return false;
      const rect = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return (
        rect.width > 0 &&
        rect.height > 0 &&
        style.visibility !== 'hidden' &&
        style.display !== 'none'
      );
    }),
  };
}

// Фаза 49 (buyer #38): ожидание первого рендера с дедлайном вместо
// фиксированных 600 мс / пробника сразу после domcontentloaded.
// Готовность по требованию фазы: 'gear' — состояние определено и
// шестерёнка (btnSettings|btnSettingsWelcome) в DOM; 'tabs' —
// состояние account и все обязательные вкладки в DOM; 'state' —
// только определённое состояние. Поллинг пробника, ошибка
// evaluate (навигация/перерендер) не роняет ожидание, а пишется
// в lastError; по дедлайну возвращается последний пробник и
// timedOut=true — вердикт и диагноз даёт вызывающая фаза, аудит
// не маскирует медленный рендер ни PASS-ом, ни голым unknown.
async function waitForAuditState(win, screen, opts) {
  const o = opts || {};
  const requireKind = o.require || 'state';
  const deadlineMs = o.deadlineMs ?? config.timeoutMs;
  const pollMs = o.pollMs ?? 250;
  const startedAt = Date.now();
  const requiredTabs = AUDIT_SCREENS.filter((s) => s.required).map((s) => s.tabId);
  let attempts = 0;
  let probe = null;
  let state = 'unknown';
  let lastError = null;
  for (;;) {
    attempts += 1;
    try {
      probe = await withTimeout(
        win.evaluate(probeInPage, screen),
        o.evaluateTimeoutMs ?? 5000,
        'probe ' + screen,
      );
      lastError = null;
    } catch (err) {
      lastError = String(err?.message || err);
    }
    if (probe) {
      state = classifyAuditState(probe.tabIds, probe.visibleFunctionIds, probe.markerIds);
      const markers = Array.isArray(probe.markerIds) ? probe.markerIds : [];
      const tabs = Array.isArray(probe.tabIds) ? probe.tabIds : [];
      const ready =
        state !== 'unknown' &&
        (requireKind === 'state' ||
          (requireKind === 'gear' &&
            (markers.includes('btnSettings') || markers.includes('btnSettingsWelcome'))) ||
          (requireKind === 'tabs' && requiredTabs.every((id) => tabs.includes(id))));
      if (ready) {
        return {
          probe,
          state,
          attempts,
          waitedMs: Date.now() - startedAt,
          timedOut: false,
          lastError,
        };
      }
    }
    if (Date.now() - startedAt >= deadlineMs) {
      return {
        probe,
        state,
        attempts,
        waitedMs: Date.now() - startedAt,
        timedOut: true,
        lastError,
      };
    }
    await sleep(pollMs);
  }
}

// Фаза 49: ожидание конкретного id с дедлайном (вкладки настроек
// после клика по шестерёнке рендерятся асинхронно; фиксированные
// 600 мс — тот же класс, что buyer #38). Возвращает факт наличия,
// не бросает: отсутствие называет вызывающая фаза в problems.
async function waitForDomId(win, id, opts) {
  const o = opts || {};
  const deadlineMs = o.deadlineMs ?? 15000;
  const pollMs = o.pollMs ?? 250;
  const startedAt = Date.now();
  for (;;) {
    try {
      const present = await withTimeout(
        win.evaluate((targetId) => !!document.getElementById(targetId), id),
        o.evaluateTimeoutMs ?? 5000,
        'wait id ' + id,
      );
      if (present) return true;
    } catch (_) {
      /* перерендер/навигация — продолжаем до дедлайна */
    }
    if (Date.now() - startedAt >= deadlineMs) return false;
    await sleep(pollMs);
  }
}

// Фаза 55 фронт C (buyer #44) + фронт G (buyer #45): баннер ключа
// «Введите ключ Wargaming API» на fixture-профиле без ключа НЕ
// появляется сам на вкладке «Статистика» ни за какой дедлайн
// (buyer #45: пассивное ожидание 15 с, 58–59 попыток, found=false
// на обоих раннерах). Корень по коду: баннер — это updateMsg из
// ответа getVehicles (renderer vehiclesHtml: первый рендер
// «Техники» без вида зовёт getVehicles(false), main fetchVehicles
// без ключа возвращает requireApiKey no-key с этим текстом,
// renderer ставит updateMsg и перерисовывается; .notice дальше
// видна на всех вкладках). Автообновление на главной no-key в
// updateMsg не ставит (только api-error), поэтому состояние
// детерминированно меняется между первым кадром матрицы
// (main/premium без баннера) и вторым (vehicles/premium с ним).
// Честная стабилизация — не длиннее ждать, а до матрицы пройти
// тот же покупательский путь, который матрица всё равно проходит
// вторым кадром: вкладка «Техника» → ожидание баннера с дедлайном
// → возврат на «Статистику» → баннер подтверждён уже на главной.
// Баннер не прячется и не подделывается: это реальное состояние
// fixture без ключа после посещения «Техники»; не дождались или
// вкладки нет — проблема аудита поименно, кадры не эталоны.
// Фаза 55 фронт K (buyer #48): поименное ожидание отрисовки
// заголовка/логотипа перед 00-default-screen. Корень гонки:
// frame-probe фронта I ждал fonts.ready и img.decode() вообще,
// но не саму шапку поименно, пропускал decode у complete и по
// истечении 3 с снимал молча — windows-2025 00 незагружен
// байт-в-байт как #46 (пустая плашка, нет BLITZ STATS, кнопки
// шапки перетекли наверх), windows-2022 загружен. Сериализуется
// в страницу, замыканий нет: логотип (#logoHomeWelcome на
// welcome / #logoHome с аккаунтом) и заголовок img.hdr-title-img
// обязаны быть complete, natural>0, видимы и не меньше поименных
// размеров (логотип 64x64, на узком окне 48x48; заголовок
// min(370px,100%) x ~44, на узком 269x32), decode() обеих
// картинок дожидается даже при complete, затем два rAF — кадр
// реально отрисован. Ошибка заголовка честно даёт текстовый
// .hdr-fallback «Blitz Stats» продукта — ready с фактом
// titleFallback поименно, diff против эталона разберётся сам.
async function headerBrandInPage() {
  const logoBox = document.getElementById('logoHomeWelcome') || document.getElementById('logoHome');
  const logoImg = logoBox ? logoBox.querySelector('img') : null;
  const titleImg = document.querySelector('img.hdr-title-img');
  const titleFallback = document.querySelector('.hdr-fallback');
  const headerTitle = document.querySelector('h1.hdr-title');
  const decodeOne = (im) =>
    im?.decode
      ? Promise.race([
          im.decode().catch(() => {}),
          new Promise((resolve) => setTimeout(resolve, 1000)),
        ])
      : Promise.resolve();
  await Promise.all([decodeOne(logoImg), decodeOne(titleImg)]);
  await new Promise((resolve) => {
    let count = 0;
    const timer = setTimeout(resolve, 1000);
    const step = () => {
      count += 1;
      if (count >= 2) {
        clearTimeout(timer);
        resolve();
        return;
      }
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
  const factsOf = (el) => {
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    return {
      width: Math.round(rect.width),
      height: Math.round(rect.height),
      visible:
        rect.width > 0 &&
        rect.height > 0 &&
        style.display !== 'none' &&
        style.visibility !== 'hidden' &&
        Number(style.opacity) > 0,
    };
  };
  const logoRect = factsOf(logoImg);
  const titleRect = factsOf(titleImg);
  const fallbackRect = factsOf(titleFallback);
  const missing = [];
  if (!logoBox) missing.push('logo-absent(logoHome/logoHomeWelcome)');
  else if (!logoImg) missing.push('logo-img-absent(' + logoBox.id + ')');
  else {
    if (!logoImg.complete) missing.push('logo-not-complete');
    if (!(logoImg.naturalWidth > 0 && logoImg.naturalHeight > 0)) missing.push('logo-natural-0');
    if (!logoRect?.visible) missing.push('logo-hidden');
    else if (logoRect.width < 40 || logoRect.height < 40)
      missing.push('logo-rect-small(' + logoRect.width + 'x' + logoRect.height + '<40x40)');
  }
  const fallbackText = titleFallback ? (titleFallback.textContent || '').trim() : '';
  if (titleFallback && fallbackText) {
    if (!fallbackRect?.visible) missing.push('title-fallback-hidden');
  } else if (!titleImg) missing.push('title-img-absent(img.hdr-title-img)');
  else {
    if (!titleImg.complete) missing.push('title-not-complete');
    if (!(titleImg.naturalWidth > 0 && titleImg.naturalHeight > 0)) missing.push('title-natural-0');
    if ((titleImg.alt || '') !== 'Blitz Stats')
      missing.push('title-alt(' + (titleImg.alt || '') + ')');
    if (!titleRect?.visible) missing.push('title-hidden');
    else if (titleRect.width < 180 || titleRect.height < 18)
      missing.push('title-rect-small(' + titleRect.width + 'x' + titleRect.height + '<180x18)');
  }
  const headerText = headerTitle ? (headerTitle.textContent || '').trim().replace(/\s+/g, ' ') : '';
  if (!headerText) missing.push('header-text-empty(h1.hdr-title)');
  return {
    ready: missing.length === 0,
    missing,
    logoId: logoBox ? logoBox.id : null,
    logoRect: logoRect ? logoRect.width + 'x' + logoRect.height : null,
    logoNatural: logoImg ? logoImg.naturalWidth + 'x' + logoImg.naturalHeight : null,
    titleRect: titleRect ? titleRect.width + 'x' + titleRect.height : null,
    titleNatural: titleImg ? titleImg.naturalWidth + 'x' + titleImg.naturalHeight : null,
    titleFallback: fallbackText || null,
    headerText: headerText.slice(0, 80),
  };
}
function headerBrandDiagnosis(waited) {
  const probe = waited?.probe || {};
  return (
    'ready=' +
    !!waited?.ready +
    ' attempts=' +
    (waited?.attempts ?? '?') +
    ' waitedMs=' +
    (waited?.waitedMs ?? '?') +
    ' missing=[' +
    (Array.isArray(probe.missing) ? probe.missing.join(',') : '?') +
    '] logo=' +
    probe.logoId +
    '/' +
    probe.logoRect +
    '/natural=' +
    probe.logoNatural +
    ' title=' +
    probe.titleRect +
    '/natural=' +
    probe.titleNatural +
    (probe.titleFallback ? ' titleFallback=' + probe.titleFallback : '') +
    ' headerText=' +
    JSON.stringify(probe.headerText || '') +
    (waited?.lastError ? ' lastError=' + waited.lastError : '')
  );
}
// Ожидание шапки с дедлайном поименно, как waitForKeyBanner:
// ready обязан держаться два опроса подряд с теми же размерами
// логотипа/заголовка — перерендер между опросами не даёт снять
// промежуточное состояние. Не дождались — ready=false с
// диагнозом, вызывающий пишет проблему и всё равно снимает кадр
// как доказательство, а не маскирует гонку.
async function waitForHeaderBrand(win, opts) {
  const o = opts || {};
  const deadlineMs = o.deadlineMs ?? 15000;
  const pollMs = o.pollMs ?? 100;
  const startedAt = Date.now();
  let attempts = 0;
  let lastError = null;
  let probe = null;
  let stableKey = null;
  let stablePolls = 0;
  for (;;) {
    attempts += 1;
    try {
      probe = await withTimeout(
        win.evaluate(headerBrandInPage),
        o.evaluateTimeoutMs ?? 5000,
        'wait header brand',
      );
      lastError = null;
    } catch (err) {
      lastError = String(err?.message || err);
      probe = null;
    }
    if (probe?.ready) {
      const key =
        probe.logoId + '|' + probe.logoRect + '|' + probe.titleRect + '|' + probe.titleFallback;
      stablePolls = key === stableKey ? stablePolls + 1 : 1;
      stableKey = key;
      if (stablePolls >= 2)
        return { ready: true, attempts, waitedMs: Date.now() - startedAt, probe, lastError };
    } else {
      stableKey = null;
      stablePolls = 0;
    }
    if (Date.now() - startedAt >= deadlineMs)
      return { ready: false, attempts, waitedMs: Date.now() - startedAt, probe, lastError };
    await sleep(pollMs);
  }
}

// Фаза 56 фронт C (buyer #52): поименный пробник плашки
// онбординга #a4Invite перед 00-default-screen. Сериализуется в
// страницу, замыканий нет. Ready — плашка в DOM, видима
// (размер/display/visibility/opacity), текст не пуст и все три
// кнопки поименно на месте (a4InviteAction/Later/Dismiss — их же
// позже кликает inventory, фаза 54). showInvite откладывает
// показ при открытом оверлее (.wn-overlay/#a4Modal, retry 1 с) —
// блокирующие слои поименно в фактах, чтобы отсутствие плашки по
// дедлайну диагностировалось, а не угадывалось. Пробник ничего
// не кликает и DOM не трогает.
function invitePlaqueInPage() {
  const bar = document.getElementById('a4Invite');
  const missing = [];
  let rect = null;
  let visible = false;
  let text = '';
  if (!bar) {
    missing.push('a4Invite-absent');
  } else {
    const box = bar.getBoundingClientRect();
    const style = getComputedStyle(bar);
    rect = Math.round(box.width) + 'x' + Math.round(box.height);
    visible =
      box.width > 0 &&
      box.height > 0 &&
      style.display !== 'none' &&
      style.visibility !== 'hidden' &&
      Number(style.opacity) > 0;
    if (!visible) {
      missing.push(
        'a4Invite-hidden(rect=' +
          rect +
          ',display=' +
          style.display +
          ',visibility=' +
          style.visibility +
          ',opacity=' +
          style.opacity +
          ')',
      );
    }
    text = (bar.getAttribute('aria-label') || bar.textContent || '').trim().replace(/\s+/g, ' ');
    if (!text) missing.push('a4Invite-text-empty');
    for (const id of ['a4InviteAction', 'a4InviteLater', 'a4InviteDismiss']) {
      if (!document.getElementById(id)) missing.push(id + '-absent');
    }
  }
  const overlayIds = Array.from(document.querySelectorAll('.wn-overlay'))
    .map((el) => el.id || el.getAttribute('aria-label') || 'wn-overlay')
    .slice(0, 8);
  if (document.getElementById('a4Modal')) overlayIds.push('a4Modal');
  return {
    ready: missing.length === 0,
    present: !!bar,
    visible,
    rect,
    text: text.slice(0, 80),
    missing,
    overlayIds,
  };
}
function invitePlaqueDiagnosis(waited) {
  const probe = waited?.probe || {};
  return (
    'ready=' +
    !!waited?.ready +
    ' attempts=' +
    (waited?.attempts ?? '?') +
    ' waitedMs=' +
    (waited?.waitedMs ?? '?') +
    ' present=' +
    !!probe.present +
    ' visible=' +
    !!probe.visible +
    ' rect=' +
    (probe.rect ?? 'absent') +
    ' text=' +
    JSON.stringify(probe.text || '') +
    ' missing=[' +
    (Array.isArray(probe.missing) ? probe.missing.join(',') : '?') +
    '] overlays=[' +
    (Array.isArray(probe.overlayIds) ? probe.overlayIds.join(',') : '?') +
    ']' +
    (waited?.lastError ? ' lastError=' + waited.lastError : '')
  );
}
// Ожидание плашки с дедлайном поименно, как waitForHeaderBrand:
// ready обязан держаться два опроса подряд с тем же размером и
// текстом — перерендер/пересоздание плашки между опросами не
// даёт снять промежуточное состояние. Дедлайн 15 с: таймер
// приглашения 1500 мс + onState + отложенный показ при оверлее
// (retry 1 с) укладываются с запасом, вечного ожидания нет. Не
// дождались — ready=false с диагнозом, вызывающий пишет проблему
// поименно и всё равно снимает кадр как доказательство.
async function waitForInvitePlaque(win, opts) {
  const o = opts || {};
  const deadlineMs = o.deadlineMs ?? 15000;
  const pollMs = o.pollMs ?? 100;
  const startedAt = Date.now();
  let attempts = 0;
  let lastError = null;
  let probe = null;
  let stableKey = null;
  let stablePolls = 0;
  for (;;) {
    attempts += 1;
    try {
      probe = await withTimeout(
        win.evaluate(invitePlaqueInPage),
        o.evaluateTimeoutMs ?? 5000,
        'wait invite plaque',
      );
      lastError = null;
    } catch (err) {
      lastError = String(err?.message || err);
      probe = null;
    }
    if (probe?.ready) {
      const key = probe.rect + '|' + probe.text;
      stablePolls = key === stableKey ? stablePolls + 1 : 1;
      stableKey = key;
      if (stablePolls >= 2)
        return { ready: true, attempts, waitedMs: Date.now() - startedAt, probe, lastError };
    } else {
      stableKey = null;
      stablePolls = 0;
    }
    if (Date.now() - startedAt >= deadlineMs)
      return { ready: false, attempts, waitedMs: Date.now() - startedAt, probe, lastError };
    await sleep(pollMs);
  }
}

function keyBannerInPage() {
  return [...document.querySelectorAll('.notice')].some((el) => {
    const rect = el.getBoundingClientRect();
    return (
      rect.width > 0 &&
      rect.height > 0 &&
      (el.textContent || '').includes('Введите ключ Wargaming API')
    );
  });
}

async function waitForKeyBanner(win, opts) {
  const o = opts || {};
  const deadlineMs = o.deadlineMs ?? 15000;
  const pollMs = o.pollMs ?? 250;
  const startedAt = Date.now();
  let attempts = 0;
  let lastError = null;
  for (;;) {
    attempts += 1;
    try {
      const found = await withTimeout(
        win.evaluate(keyBannerInPage),
        o.evaluateTimeoutMs ?? 5000,
        'wait key banner',
      );
      lastError = null;
      if (found) return { found: true, attempts, waitedMs: Date.now() - startedAt, lastError };
    } catch (err) {
      lastError = String(err?.message || err);
    }
    if (Date.now() - startedAt >= deadlineMs)
      return { found: false, attempts, waitedMs: Date.now() - startedAt, lastError };
    await sleep(pollMs);
  }
}

function auditClickTabInPage(tabId) {
  const tab = document.getElementById(tabId);
  if (!tab) return false;
  tab.click();
  return true;
}

// Фаза 55 фронт G: стабилизация баннера ключа до матрицы тем
// честной навигацией покупателя (см. корень выше): «Техника»
// триггерит getVehicles/no-key, ожидание с дедлайном ловит
// реальный баннер, возврат на «Статистику» и повторное ожидание
// доказывают, что первый тематический кадр (main/premium) уже в
// том же состоянии, что остальные 29. Любой шаг не удался —
// found=false с фактами visitedVehicles/returnedMain/lastError
// поименно, вызывающая фаза пишет проблему, а не маскирует её.
async function stabilizeKeyBanner(win, opts) {
  const o = opts || {};
  const startedAt = Date.now();
  let visitedVehicles = false;
  let returnedMain = false;
  let lastError = null;
  try {
    visitedVehicles = await evaluateWithNavigationRetry(
      win,
      auditClickTabInPage,
      'tabVehicles',
      'fixture key banner vehicles tab',
      o,
    );
  } catch (err) {
    lastError = String(err?.message || err);
  }
  const waited = visitedVehicles
    ? await waitForKeyBanner(win, o)
    : { found: false, attempts: 0, lastError };
  if (waited.lastError) lastError = waited.lastError;
  if (visitedVehicles) {
    try {
      returnedMain = await evaluateWithNavigationRetry(
        win,
        auditClickTabInPage,
        'tabMain',
        'fixture key banner main tab',
        o,
      );
    } catch (err) {
      lastError = String(err?.message || err);
    }
  }
  const onMain =
    waited.found && returnedMain
      ? await waitForKeyBanner(win, { ...o, deadlineMs: o.mainDeadlineMs ?? 5000 })
      : { found: false, attempts: 0, lastError: null };
  if (onMain.lastError) lastError = onMain.lastError;
  return {
    found: !!(waited.found && returnedMain && onMain.found),
    attempts: waited.attempts + onMain.attempts,
    waitedMs: Date.now() - startedAt,
    lastError,
    visitedVehicles: !!visitedVehicles,
    returnedMain: !!returnedMain,
  };
}

// Фаза 53 (buyer #42): смена темы честным покупательским путём.
// Корень: аудит ставил dataset.uiTheme напрямую, затем кликал
// вкладку; render() приложения ставит dataset из сохранённых
// настроек (fixture premium) и затирал чужую правку — все темы
// снимались premium. Приложение право: тема живёт в настройках,
// dataset — производное рендера. Теперь аудит, как покупатель:
// шестерёнка → вкладка «Оформление» (setTab-appearance) → плитка
// [data-ui-theme-btn] → renderer сам сохраняет настройку и
// перерисовывается (load) → ожидание фактической темы/схемы с
// дедлайном → закрыть настройки. Прямой записи dataset и прямого
// сохранения настроек из аудита нет. In-page функции
// сериализуются, замыканий нет.
function auditThemeStateInPage() {
  const overlay = document.getElementById('stOverlay');
  const overlayRect = overlay ? overlay.getBoundingClientRect() : null;
  return {
    uiTheme: document.body ? document.body.dataset.uiTheme || null : null,
    scheme: document.body ? document.body.dataset.scheme || null : null,
    settingsOpen: !!(
      overlay &&
      overlayRect &&
      overlayRect.width > 0 &&
      overlayRect.height > 0 &&
      getComputedStyle(overlay).display !== 'none'
    ),
  };
}
function auditClickGearInPage() {
  const btn =
    document.getElementById('btnSettings') || document.getElementById('btnSettingsWelcome');
  if (!btn) return false;
  btn.click();
  return true;
}
function auditClickSettingsTabInPage(setTab) {
  const tab = document.getElementById('setTab-' + setTab);
  if (!tab) return false;
  tab.click();
  return true;
}
function auditThemeTilePresentInPage(theme) {
  return !!document.querySelector('[data-ui-theme-btn="' + theme + '"]');
}
// Ф56H (gate/all #66, windows-2022): один синтетический
// tile.click() без проверки видимости/хита мог потеряться (панель
// «Оформление» ещё анимируется/перерендеривается, центр плитки
// перекрыт оверлеем), а аудит потом 15 с только поллил состояние
// и не кликал повторно — тема light применилась уже после
// таймаута, пробники снимков были light, но аудит красный.
// Пробник плитки на свежем handle: scrollIntoView, видимость,
// disabled и хит-тест центра (elementFromPoint обязан быть самой
// плиткой или её потомком; чужой элемент поверх = оверлей поименно,
// клик сквозь него не делается). Сериализуется, замыканий нет.
function auditThemeTileProbeInPage(el) {
  if (!el?.isConnected) {
    return { present: false, visible: false, hitOk: false, hit: 'нет узла', disabled: false };
  }
  el.scrollIntoView({ block: 'center', inline: 'nearest' });
  const rect = el.getBoundingClientRect();
  const style = getComputedStyle(el);
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const inViewport = cx >= 0 && cy >= 0 && cx < window.innerWidth && cy < window.innerHeight;
  const hitEl = inViewport ? document.elementFromPoint(cx, cy) : null;
  const hitOk = !!(hitEl && (hitEl === el || el.contains(hitEl)));
  const describeHit = (node) => {
    if (!node) return 'нет элемента в центре';
    const cls = String(node.className || '')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .join('.');
    return (
      String(node.tagName || '?').toLowerCase() +
      (node.id ? '#' + node.id : '') +
      (cls ? '.' + cls : '')
    );
  };
  return {
    present: true,
    visible:
      rect.width > 0 &&
      rect.height > 0 &&
      style.display !== 'none' &&
      style.visibility !== 'hidden' &&
      style.opacity !== '0' &&
      inViewport,
    hitOk,
    hit: hitOk ? 'плитка' : describeHit(hitEl),
    disabled: !!el.disabled || el.getAttribute('aria-disabled') === 'true',
    ariaPressed: el.getAttribute('aria-pressed'),
    on: !!el.classList?.contains('on'),
    rect: {
      x: Math.round(rect.x),
      y: Math.round(rect.y),
      width: Math.round(rect.width),
      height: Math.round(rect.height),
    },
  };
}
// Одна честная попытка клика по плитке: свежий handle на каждую
// попытку (узел мог пересоздаться перерендером), пробник
// видимости/оверлея, затем настоящий клик handle.click (мышь +
// actionability Playwright), а не синтетический el.click().
// Невидимая/перекрытая/disabled плитка не кликается сквозь
// оверлей — попытка честно записана с причиной поименно.
async function clickThemeTileHonest(win, theme, opts) {
  const o = opts || {};
  const label = 'fixture тема ' + theme + ' tile';
  const record = { present: false, visible: false, hitOk: false, hit: 'нет', clicked: false };
  if (!win || typeof win.$ !== 'function') {
    record.error = 'win.$ недоступен: свежий handle плитки не получен';
    return record;
  }
  let handle = null;
  try {
    handle = await withTimeout(
      win.$('[data-ui-theme-btn="' + theme + '"]'),
      o.evaluateTimeoutMs ?? 5000,
      label + ' handle',
    );
  } catch (err) {
    record.error = 'свежий handle не получен: ' + String(err?.message || err);
    return record;
  }
  if (!handle) {
    record.error = 'плитка [data-ui-theme-btn="' + theme + '"] отсутствует в DOM';
    return record;
  }
  try {
    const probe = await withTimeout(
      handle.evaluate(auditThemeTileProbeInPage),
      o.evaluateTimeoutMs ?? 5000,
      label + ' probe',
    );
    Object.assign(record, probe || {});
    if (!record.visible || !record.hitOk || record.disabled) {
      record.error = record.disabled
        ? 'плитка disabled/aria-disabled, клик не сделан'
        : !record.visible
          ? 'плитка не видима (rect/display/visibility/viewport), клик не сделан'
          : 'центр плитки перекрыт: ' + record.hit + ', клик сквозь оверлей не сделан';
      return record;
    }
    const clickTimeoutMs = o.tileClickTimeoutMs ?? 5000;
    await withTimeout(handle.click({ timeout: clickTimeoutMs }), clickTimeoutMs + 5000, label);
    record.clicked = true;
    return record;
  } catch (err) {
    record.error = String(err?.message || err);
    return record;
  } finally {
    if (handle && typeof handle.dispose === 'function') {
      try {
        await handle.dispose();
      } catch (_) {
        /* handle уже мёртв после перерендера — попытка записана выше */
      }
    }
  }
}
// Поименный диагноз попыток клика: каждая попытка — клик,
// видимость, хит, ожидание/пробы и фактическая тема после неё.
// Неприменение после всех попыток не маскируется: этот диагноз
// идёт в проблему вместе с ожидаемой/фактической темой.
function themeAttemptDiagnosis(attempts) {
  return (attempts || [])
    .map(
      (a) =>
        'попытка ' +
        a.attempt +
        ': клик=' +
        (a.clicked ? 'да' : 'нет') +
        ', видимость=' +
        (a.visible ? 'да' : 'нет') +
        ', хит=' +
        (a.hit || 'нет') +
        ', ожидание=' +
        (a.waitedMs ?? 0) +
        'мс/проб=' +
        (a.pollAttempts ?? 0) +
        ', факт=uiTheme=' +
        (a.uiThemeAfter || 'нет') +
        '/scheme=' +
        (a.schemeAfter || 'нет') +
        (a.error ? ', ошибка=' + a.error : ''),
    )
    .join('; ');
}
function auditCloseSettingsInPage() {
  const close = document.getElementById('btnSetCloseX');
  if (!close) return false;
  close.click();
  return true;
}
// Ф56L (buyer #62, windows-2022): закрытие настроек после смены
// темы классом, а не один синтетический клик + фиксированные
// 600 мс + одна проверка. Тема применилась за 4 мс по dataset, но
// сохранение/перерендер ещё в полёте: load() во время анимации
// закрытия (350 мс страховка closeModalAnimated) пересоздаёт
// оверлей открытым, пока setOpen не сброшен в done(), и проверка
// через 600 мс на медленном раннере ловила переоткрытые настройки
// — аудит красный без дефекта закрытия у покупателя. Теперь как
// покупатель и как клик плитки Ф56H: до 3 попыток, каждая —
// честное действие (свежий handle крестика с пробником
// видимости/хита, затем Escape настоящей клавишей, затем снова
// крестик) и ожидание исчезновения оверлея поллингом с
// дедлайном попытки; факты каждой попытки поименно в диагноз и
// в fixtureThemeAttempts.closeAttempts. Не закрылось за все
// попытки — проблема с диагнозом, не маскируется.
async function waitForSettingsClosed(win, opts) {
  const o = opts || {};
  const deadlineMs = o.deadlineMs ?? 3000;
  const pollMs = o.pollMs ?? 250;
  const startedAt = Date.now();
  let attempts = 0;
  let state = null;
  let lastError = null;
  for (;;) {
    attempts += 1;
    try {
      state = await withTimeout(
        win.evaluate(auditThemeStateInPage),
        o.evaluateTimeoutMs ?? 5000,
        'wait settings closed',
      );
      lastError = null;
      if (!state.settingsOpen) {
        return { ok: true, state, attempts, waitedMs: Date.now() - startedAt, timedOut: false };
      }
    } catch (err) {
      lastError = String(err?.message || err);
    }
    if (Date.now() - startedAt >= deadlineMs) {
      return {
        ok: false,
        state,
        attempts,
        waitedMs: Date.now() - startedAt,
        timedOut: true,
        lastError,
      };
    }
    await sleep(pollMs);
  }
}
async function clickSettingsCloseHonest(win, opts) {
  const o = opts || {};
  const record = { method: 'крестик', clicked: false };
  if (win && typeof win.$ === 'function') {
    let handle = null;
    try {
      handle = await withTimeout(
        win.$('#btnSetCloseX'),
        o.evaluateTimeoutMs ?? 5000,
        'settings close handle',
      );
    } catch (err) {
      record.error = 'свежий handle крестика не получен: ' + String(err?.message || err);
      return record;
    }
    if (handle) {
      try {
        const probe = await withTimeout(
          handle.evaluate(auditThemeTileProbeInPage),
          o.evaluateTimeoutMs ?? 5000,
          'settings close probe',
        );
        record.visible = !!probe?.visible;
        record.hitOk = !!probe?.hitOk;
        record.hit = probe?.hitOk ? 'крестик' : probe?.hit || 'нет';
        record.disabled = !!probe?.disabled;
        if (!record.visible || !record.hitOk || record.disabled) {
          record.error = record.disabled
            ? 'крестик disabled/aria-disabled, клик не сделан'
            : !record.visible
              ? 'крестик не видим (rect/display/visibility/viewport), клик не сделан'
              : 'центр крестика перекрыт: ' + record.hit + ', клик сквозь оверлей не сделан';
          return record;
        }
        const clickTimeoutMs = o.tileClickTimeoutMs ?? 5000;
        await withTimeout(
          handle.click({ timeout: clickTimeoutMs }),
          clickTimeoutMs + 5000,
          'settings close click',
        );
        record.clicked = true;
        return record;
      } catch (err) {
        record.error = String(err?.message || err);
        return record;
      } finally {
        if (typeof handle.dispose === 'function') {
          try {
            await handle.dispose();
          } catch (_) {
            /* handle уже мёртв после перерендера — попытка записана выше */
          }
        }
      }
    }
  }
  // Handle недоступен (фейк теста/старый путь): синтетический клик
  // поименно как запасной метод, а не молчаливая замена честного.
  record.method = 'крестик-синтетический';
  try {
    record.clicked = !!(await evaluateWithNavigationRetry(
      win,
      auditCloseSettingsInPage,
      undefined,
      'close settings synthetic',
      o,
    ));
    if (!record.clicked) record.error = 'кнопка закрытия настроек (btnSetCloseX) не найдена';
  } catch (err) {
    record.error = String(err?.message || err);
  }
  return record;
}
function settingsCloseDiagnosis(attempts) {
  return (attempts || [])
    .map(
      (a) =>
        'попытка ' +
        a.attempt +
        ': метод=' +
        a.method +
        ', действие=' +
        (a.clicked ? 'да' : 'нет') +
        (a.hit ? ', хит=' + a.hit : '') +
        ', ожидание=' +
        (a.waitedMs ?? 0) +
        'мс/проб=' +
        (a.pollAttempts ?? 0) +
        ', факт=settingsOpen=' +
        (a.settingsOpenAfter === null || a.settingsOpenAfter === undefined
          ? 'нет'
          : String(a.settingsOpenAfter)) +
        (a.error ? ', ошибка=' + a.error : ''),
    )
    .join('; ');
}
async function closeSettingsHonest(win, label, opts) {
  const o = opts || {};
  const maxAttempts = Math.max(1, o.settingsCloseAttempts ?? 3);
  const attemptWaitMs = o.settingsCloseWaitMs ?? 3000;
  const closeAttempts = [];
  let state = await evaluateWithNavigationRetry(
    win,
    auditThemeStateInPage,
    undefined,
    label + ' close state',
    o,
  );
  for (let attempt = 1; attempt <= maxAttempts && state.settingsOpen; attempt++) {
    let record;
    if (attempt === 2 && win.keyboard && typeof win.keyboard.press === 'function') {
      record = { method: 'Escape', clicked: false };
      try {
        await withTimeout(win.keyboard.press('Escape'), 5000, label + ' close Escape');
        record.clicked = true;
      } catch (err) {
        record.error = String(err?.message || err);
      }
    } else {
      record = await clickSettingsCloseHonest(win, o);
    }
    record.attempt = attempt;
    const waited = await waitForSettingsClosed(win, { ...o, deadlineMs: attemptWaitMs });
    record.waitedMs = waited.waitedMs;
    record.pollAttempts = waited.attempts;
    record.settingsOpenAfter = waited.state ? waited.state.settingsOpen : null;
    if (waited.lastError && !record.error) record.error = waited.lastError;
    closeAttempts.push(record);
    state = waited.state || state;
    if (waited.ok) break;
  }
  return { ok: !state.settingsOpen, state, closeAttempts };
}
// Ожидание фактической темы/схемы с дедлайном: плитка сохраняет
// настройку асинхронно и перерисовывает экран, фиксированная
// пауза классом не является. Не дождались — timedOut и последний
// фактический пробник для проблемы поименно.
async function waitForTheme(win, theme, opts) {
  const o = opts || {};
  const deadlineMs = o.deadlineMs ?? 15000;
  const pollMs = o.pollMs ?? 250;
  const startedAt = Date.now();
  let attempts = 0;
  let state = null;
  let lastError = null;
  for (;;) {
    attempts += 1;
    try {
      state = await withTimeout(
        win.evaluate(auditThemeStateInPage),
        o.evaluateTimeoutMs ?? 5000,
        'wait theme ' + theme,
      );
      lastError = null;
      if (state.uiTheme === theme && state.scheme === expectedSchemeForTheme(theme)) {
        return { ok: true, state, attempts, waitedMs: Date.now() - startedAt, timedOut: false };
      }
    } catch (err) {
      lastError = String(err?.message || err);
    }
    if (Date.now() - startedAt >= deadlineMs) {
      return {
        ok: false,
        state,
        attempts,
        waitedMs: Date.now() - startedAt,
        timedOut: true,
        lastError,
      };
    }
    await sleep(pollMs);
  }
}
async function waitForThemeTile(win, theme, opts) {
  const o = opts || {};
  const deadlineMs = o.deadlineMs ?? 15000;
  const pollMs = o.pollMs ?? 250;
  const startedAt = Date.now();
  for (;;) {
    try {
      const present = await withTimeout(
        win.evaluate(auditThemeTilePresentInPage, theme),
        o.evaluateTimeoutMs ?? 5000,
        'wait theme tile ' + theme,
      );
      if (present) return true;
    } catch (_) {
      /* перерендер/навигация — продолжаем до дедлайна */
    }
    if (Date.now() - startedAt >= deadlineMs) return false;
    await sleep(pollMs);
  }
}
// Применить тему через настройки; возвращает {ok, problems,
// state, clickedTile, clickAttempts}. Тема уже фактическая
// (premium fixture по умолчанию) — кликов нет, но факт проверяется
// тем же пробником. Ф56H: клик по плитке — до 3 честных попыток
// (свежий handle, видимость/оверлей, настоящий клик); тема не
// применилась за ожидание попытки — повторный клик, как покупатель,
// а не 15 с поллинга после одного потерянного клика. После
// последней попытки ожидание полное (deadlineMs): медленное
// сохранение не наказывается, а неприменение после всех попыток —
// проблема поименно с диагнозом каждой попытки, не маскируется.
async function applyThemeViaSettings(win, theme, opts) {
  const o = opts || {};
  const problems = [];
  const label = 'fixture тема ' + theme;
  let state = await evaluateWithNavigationRetry(
    win,
    auditThemeStateInPage,
    undefined,
    label + ' state',
    o,
  );
  if (state.uiTheme === theme && state.scheme === expectedSchemeForTheme(theme)) {
    return { ok: true, problems, state, clickedTile: false, clickAttempts: [], closeAttempts: [] };
  }
  // Настройки могли остаться открыты после сбоя закрытия на
  // предыдущей теме: повторный клик по шестерёнке мог бы закрыть
  // модалку вместо открытия — открытую не трогаем.
  const gearClicked =
    state.settingsOpen ||
    (await evaluateWithNavigationRetry(win, auditClickGearInPage, undefined, label + ' gear', o));
  if (!gearClicked) {
    problems.push(label + ': шестерёнка не найдена, тема не применена поименно');
    problems.push(...themeProblems(theme, state, label));
    return { ok: false, problems, state, clickedTile: false, clickAttempts: [], closeAttempts: [] };
  }
  await waitForDomId(win, 'setTab-appearance', o);
  const tabClicked = await evaluateWithNavigationRetry(
    win,
    auditClickSettingsTabInPage,
    'appearance',
    label + ' appearance tab',
    o,
  );
  const tilePresent = tabClicked && (await waitForThemeTile(win, theme, o));
  // Ф56H: попытки честного клика классом для всех тем. Ожидание
  // промежуточной попытки короче полного: потерянный клик
  // повторяется быстро, а после последней попытки тема ждётся
  // полный deadlineMs (медленный IPC сохранения на windows-2022
  // в gate/all #66 применил light уже после прежнего таймаута).
  const maxClickAttempts = Math.max(1, o.themeClickAttempts ?? 3);
  const finalWaitMs = o.deadlineMs ?? 15000;
  const attemptWaitMs =
    o.themeAttemptWaitMs ?? Math.min(5000, Math.max(250, Math.floor(finalWaitMs / 3)));
  const clickAttempts = [];
  let waited = null;
  for (let attempt = 1; attempt <= maxClickAttempts; attempt++) {
    if (attempt > 1) {
      // Перед повторным кликом состояние честно перечитывается:
      // тема могла примениться между попытками, настройки могли
      // закрыться перерендером — тогда покупательский путь
      // (шестерёнка → «Оформление») проходится заново поименно.
      state = await evaluateWithNavigationRetry(
        win,
        auditThemeStateInPage,
        undefined,
        label + ' state before attempt ' + attempt,
        o,
      );
      if (state.uiTheme === theme && state.scheme === expectedSchemeForTheme(theme)) break;
      if (!state.settingsOpen) {
        await evaluateWithNavigationRetry(
          win,
          auditClickGearInPage,
          undefined,
          label + ' gear attempt ' + attempt,
          o,
        );
        await waitForDomId(win, 'setTab-appearance', o);
      }
      await evaluateWithNavigationRetry(
        win,
        auditClickSettingsTabInPage,
        'appearance',
        label + ' appearance tab attempt ' + attempt,
        o,
      );
      await waitForThemeTile(win, theme, { ...o, deadlineMs: attemptWaitMs });
    }
    const record = await clickThemeTileHonest(win, theme, o);
    record.attempt = attempt;
    waited = await waitForTheme(win, theme, {
      ...o,
      deadlineMs: attempt === maxClickAttempts ? finalWaitMs : attemptWaitMs,
    });
    record.waitedMs = waited.waitedMs;
    record.pollAttempts = waited.attempts;
    record.uiThemeAfter = waited.state ? waited.state.uiTheme : null;
    record.schemeAfter = waited.state ? waited.state.scheme : null;
    if (waited.lastError && !record.error) record.error = waited.lastError;
    clickAttempts.push(record);
    state = waited.state || state;
    if (waited.ok) break;
  }
  const clickedTile = clickAttempts.some((a) => a.clicked);
  const themeApplied = state.uiTheme === theme && state.scheme === expectedSchemeForTheme(theme);
  if (!themeApplied) {
    if (!tabClicked) {
      problems.push(label + ': вкладка настроек «Оформление» (setTab-appearance) не найдена');
    }
    if (!tilePresent) {
      problems.push(
        label + ': плитка темы [data-ui-theme-btn="' + theme + '"] не найдена в настройках',
      );
    }
    problems.push(
      label +
        ': тема не применилась после ' +
        clickAttempts.length +
        ' честных попыток клика по плитке (ожидание после последней=' +
        finalWaitMs +
        'мс): ' +
        themeAttemptDiagnosis(clickAttempts),
    );
    problems.push(...themeProblems(theme, state, label));
  }
  // Настройки закрываются тем же путём, что у покупателя; открытая
  // модалка поверх экрана снимок матрицы не даёт. Ф56L: закрытие
  // классом closeSettingsHonest (честный клик/Escape + ожидание
  // исчезновения с дедлайном + повтор при переоткрытии
  // перерендером), а не один клик и фиксированная пауза.
  const closed = await closeSettingsHonest(win, label, o);
  state = closed.state || state;
  if (!closed.ok) {
    problems.push(
      label +
        ': настройки остались открыты поверх экрана после закрытия (' +
        closed.closeAttempts.length +
        ' попыток честного закрытия): ' +
        settingsCloseDiagnosis(closed.closeAttempts),
    );
  }
  problems.push(...themeProblems(theme, state, label + ' после закрытия настроек'));
  return {
    ok: problems.length === 0,
    problems,
    state,
    clickedTile,
    clickAttempts,
    closeAttempts: closed.closeAttempts,
  };
}

// Фаза 52 (buyer #41): инвентарь контролов поконтрольно через
// ElementHandle, а не одним большим evaluate на весь экран.
// Раньше клик по кнопке сторожа «Обновить окно» перезагружал
// окно посреди evaluate, контекст умирал, и аудит падал без
// отчёта (progress lastStage fresh:inventory). Теперь: снапшот
// handles+описаний, клик каждого контрола отдельным evaluate
// (handle жив и для detached-элемента после смены экрана, как
// раньше ссылка в цикле), навигация при клике = честный alive
// этого контрола + восстановление страницы с дедлайном +
// повторный снапшот: уже проверенные контролы по ключу не
// кликаются второй раз (сторож не перезагружает по кругу),
// новые контролы после перезагрузки инвентаризуются, исчезнувшие
// — not-clicked поименно. Ни одна ошибка инвентаря не роняет
// аудит без диагноза: всё уходит в problems/not-clicked.
const INVENTORY_SELECTOR = 'button, input, select, textarea, a[href], [role="button"]';
function describeControlInPage(el) {
  const rect = el.getBoundingClientRect();
  const style = getComputedStyle(el);
  return {
    tag: el.tagName.toLowerCase(),
    type: el.getAttribute('type') || '',
    role: el.getAttribute('role') || '',
    id: el.id || '',
    text: (el.innerText || el.value || el.getAttribute('aria-label') || '').trim().slice(0, 80),
    visible:
      rect.width > 0 &&
      rect.height > 0 &&
      style.visibility !== 'hidden' &&
      style.display !== 'none',
    disabled: !!el.disabled,
    href: el.getAttribute('href') || '',
    // Ф56G: кнопки языка шапки (data-lang ru/en/uk, id нет) —
    // поименный эффект языка ниже, а не общий DOM-детектор.
    lang: el.getAttribute('data-lang') || '',
  };
}
async function clickControlInPage(el, arg) {
  let mutated = false;
  const obs = new MutationObserver(() => {
    mutated = true;
  });
  obs.observe(document.body, { subtree: true, childList: true, attributes: true });
  const urlBefore = location.href;
  let clickError = '';
  try {
    el.click();
  } catch (e) {
    clickError = String(e?.message || e);
  }
  await new Promise((r) => setTimeout(r, arg.settleMs));
  obs.disconnect();
  let effect = '';
  if (!clickError && mutated) effect = 'dom-mutation';
  if (!clickError && !effect && location.href !== urlBefore) effect = 'navigation';
  return { clicked: true, effect, clickError };
}
function inventoryControlBase(d) {
  if (d.id) return 'id:' + d.id;
  // Ф56G: ключ кнопки языка стабилен между перерисовками экрана
  // (текст RU/EN/UK тот же, узел новый) — повторный снапшот не
  // кликает уже проверенный язык второй раз.
  if (d.lang) return 'lang:' + d.lang;
  return [d.tag, d.type, d.text, d.href].join('|');
}
function isInventoryClickable(d) {
  return (
    d.tag === 'button' ||
    d.tag === 'a' ||
    d.role === 'button' ||
    (d.tag === 'input' && ['button', 'submit', 'checkbox', 'radio'].includes(d.type))
  );
}
async function snapshotInventory(win, opts) {
  const o = opts || {};
  const result = await withNavigationRetry(
    'inventory snapshot',
    async () => {
      const handles = await withTimeout(
        win.$$(INVENTORY_SELECTOR),
        o.evaluateTimeoutMs ?? 15000,
        'inventory $$',
      );
      const items = [];
      const problems = [];
      const seenBase = new Map();
      for (let i = 0; i < handles.length; i++) {
        let descriptor;
        try {
          descriptor = await withTimeout(
            handles[i].evaluate(describeControlInPage),
            o.evaluateTimeoutMs ?? 15000,
            'inventory describe #' + i,
          );
        } catch (err) {
          if (isNavigationDestroyedError(err)) throw err;
          problems.push('inventory: контрол #' + i + ' не описан: ' + String(err?.message || err));
          continue;
        }
        const base = inventoryControlBase(descriptor);
        const occurrence = seenBase.get(base) || 0;
        seenBase.set(base, occurrence + 1);
        items.push({ handle: handles[i], descriptor, key: base + '#' + occurrence });
      }
      return { items, problems };
    },
    o,
  );
  return result.value;
}
// Фаза 54 (buyer #43): контролы, чей реальный эффект детектор
// «DOM-мутация главного окна за settleMs» не видит поименно.
// Виджет: эффект вне DOM (отдельное окно + главное спрятано).
// Плашка приглашения: взаимоисключающая тройка на одной плашке,
// первый клик её удаляет. Порядок кликов инвентаря: обычные,
// затем action/later плашки, затем виджет, «Пропустить»
// последним (он персистентно гасит приглашение, после него
// плашку reload-ом уже не вернуть). Внутри ранга — исходный
// порядок снапшота (стабильная сортировка).
const WIDGET_CONTROL_IDS = Object.freeze(['btnWidget', 'btnWidgetWelcome']);
const INVITE_CONTROL_IDS = Object.freeze(['a4InviteAction', 'a4InviteLater', 'a4InviteDismiss']);
// Ф56G (gate/all #65): кнопки языка шапки. Обработчик в продукте
// асинхронный: await сохранения языка — IPC в
// main и запись store, затем load() перерисовывает экран. Общий
// детектор ждал DOM-мутацию settleMs=700 и отключал observer:
// на медленном windows-2022 перерисовка EN пришла позже окна и
// живая кнопка названа dead (на windows-2025 того же gate и на
// обеих ногах buyer #57 EN alive). Классом все три языка —
// поименный эффект с дедлайном, как виджет/плашка.
const LANGUAGE_CONTROL_LANGS = Object.freeze(['ru', 'en', 'uk']);
function inventoryEffectKind(d) {
  if (d?.lang && LANGUAGE_CONTROL_LANGS.includes(d.lang)) return 'language';
  if (!d?.id) return '';
  if (WIDGET_CONTROL_IDS.includes(d.id)) return 'widget';
  if (INVITE_CONTROL_IDS.includes(d.id)) return 'invite';
  return '';
}
// Сериализуется в страницу, замыканий нет. Пробник языка поименно:
// docLang документа, aria-pressed кнопки языка и маркер аудита
// на узле до клика. Перерисовка load() заменяет узел шапки —
// маркер исчезает; для уже выбранного языка (RU первым) именно
// замена узла доказывает, что клик дошёл до обработчика, а не
// само состояние «язык и так ru».
function languageProbeInPage(lang) {
  const btn = document.querySelector('[data-lang="' + lang + '"]');
  return {
    present: !!btn,
    docLang: document.documentElement.lang || '',
    pressed: btn ? btn.getAttribute('aria-pressed') : null,
    marked: btn ? btn.hasAttribute('data-buyer-audit-lang-marker') : false,
  };
}
function markLanguageNodeInPage(lang) {
  const btn = document.querySelector('[data-lang="' + lang + '"]');
  if (btn) btn.setAttribute('data-buyer-audit-lang-marker', '1');
  return {
    present: !!btn,
    docLang: document.documentElement.lang || '',
    pressed: btn ? btn.getAttribute('aria-pressed') : null,
    marked: btn ? btn.hasAttribute('data-buyer-audit-lang-marker') : false,
  };
}
function inventoryClickRank(d) {
  const kind = inventoryEffectKind(d);
  if (kind === 'widget') return 2;
  if (kind === 'invite') return d.id === 'a4InviteDismiss' ? 3 : 1;
  return 0;
}
function orderInventoryQueue(items) {
  return (Array.isArray(items) ? items : [])
    .map((item, index) => ({ item, index }))
    .sort(
      (a, b) =>
        inventoryClickRank(a.item.descriptor) - inventoryClickRank(b.item.descriptor) ||
        a.index - b.index,
    )
    .map((entry) => entry.item);
}
// Сериализуется в страницу, замыканий нет.
function inviteProbeInPage() {
  return {
    bar: !!document.getElementById('a4Invite'),
    action: !!document.getElementById('a4InviteAction'),
    later: !!document.getElementById('a4InviteLater'),
    dismiss: !!document.getElementById('a4InviteDismiss'),
    modal: !!document.getElementById('a4Modal'),
  };
}
// Сохранённый пропуск поименно: онбординг больше не предлагается
// (a13.onboarding.show=false) или тур помечен пройденным.
async function invitePersistedInPage() {
  try {
    const s = await window.blitz.getState();
    return {
      onboardingShow: s?.a13?.onboarding?.show ?? null,
      tourDone: s?.tourDone === true,
    };
  } catch (e) {
    return { onboardingShow: null, tourDone: false, error: String(e?.message || e) };
  }
}
async function pageVisibilityInPage() {
  // Фаза 57 фронт R: видимость окон — правда main-процесса
  // (getState().mainWindowVisible/widgetWindowVisible), а не
  // document.hidden: под CDP focus emulation скрытое главное окно
  // остаётся 'visible' (smoke #66), и mainHidden/restore врали.
  // document.hidden остаётся только fallback для старого exe без полей.
  let mainWindowVisible = null;
  let widgetWindowVisible = null;
  try {
    const s = await window.blitz.getState();
    if (typeof s?.mainWindowVisible === 'boolean') mainWindowVisible = s.mainWindowVisible;
    if (typeof s?.widgetWindowVisible === 'boolean') widgetWindowVisible = s.widgetWindowVisible;
  } catch (_) {
    /* fallback ниже */
  }
  return {
    hidden: document.hidden,
    visibilityState: document.visibilityState,
    mainWindowVisible,
    widgetWindowVisible,
  };
}
async function restoreMainWindowInPage() {
  try {
    const r = await window.blitz.setWidgetMode(false);
    return { ok: r !== false };
  } catch (e) {
    return { ok: false, error: String(e?.message || e) };
  }
}
function isWidgetPageUrl(url) {
  return /[?&]mode=widget\b/.test(String(url || ''));
}
function safePageUrl(page) {
  try {
    return page.url();
  } catch (_) {
    return '';
  }
}
// Все CDP-страницы приложения: контекст главного окна плюс все
// контексты браузера (окно виджета может жить в своём).
function collectAuditPages(win, opts) {
  const o = opts || {};
  const pages = [];
  const seen = new Set();
  const add = (page) => {
    if (page && !seen.has(page)) {
      seen.add(page);
      pages.push(page);
    }
  };
  try {
    for (const context of o.browser?.contexts ? o.browser.contexts() : []) {
      for (const page of context.pages ? context.pages() : []) add(page);
    }
  } catch (_) {
    /* контекст главного окна ниже — запасной путь */
  }
  try {
    const context = win?.context ? win.context() : null;
    for (const page of context?.pages ? context.pages() : []) add(page);
  } catch (_) {
    /* нет контекста — виджет поименно не докажется, не маскируем */
  }
  add(win);
  return pages;
}
async function pollInventoryProbe(check, deadlineMs, pollMs) {
  const startedAt = Date.now();
  let last = null;
  let lastError = null;
  for (;;) {
    try {
      last = await check();
      lastError = null;
      if (last?.done) return { value: last, last, lastError, waitedMs: Date.now() - startedAt };
    } catch (err) {
      lastError = String(err?.message || err);
    }
    if (Date.now() - startedAt >= deadlineMs) {
      return { value: null, last, lastError, waitedMs: Date.now() - startedAt };
    }
    await sleep(pollMs);
  }
}
function inviteProbeKey(id) {
  if (id === 'a4InviteAction') return 'action';
  if (id === 'a4InviteLater') return 'later';
  return 'dismiss';
}
// Клик контрола с поименной проверкой реального эффекта.
// Возвращает {clicked, effect, note} в форме строки inventory:
// effect пуст — classifyControl честно назовёт контрол dead с
// note поименно; clicked=false — not-clicked, тоже не PASS.
async function clickNamedEffectControl(win, item, opts, snapshotOpts, addProblems) {
  const o = opts || {};
  const d = item.descriptor;
  const label = d.text || d.id || d.tag;
  const kind = inventoryEffectKind(d);
  const settleMs = o.clickSettleMs ?? 700;
  const pollMs = o.pollMs ?? 250;
  const evalTimeoutMs = o.evaluateTimeoutMs ?? 15000;
  const evaluate = (fn, stage, arg) =>
    withTimeout(win.evaluate(fn, arg), evalTimeoutMs, 'inventory ' + stage + ' ' + label);
  if (kind === 'invite') {
    // Каждая кнопка тройки кликается на живой плашке: предыдущий
    // клик плашку удалил — reload возвращает приглашение (пока
    // пропуск не сохранён; поэтому dismiss кликается последним).
    let probe = null;
    try {
      probe = await evaluate(inviteProbeInPage, 'invite probe');
    } catch (err) {
      if (!isNavigationDestroyedError(err)) {
        return {
          clicked: false,
          effect: '',
          note: 'пробник плашки приглашения не получен: ' + String(err?.message || err),
        };
      }
    }
    const key = inviteProbeKey(d.id);
    if (!probe?.bar || !probe[key]) {
      try {
        await withTimeout(
          win.reload({ waitUntil: 'domcontentloaded' }),
          o.reloadTimeoutMs ?? 30000,
          'inventory invite reload ' + label,
        );
      } catch (err) {
        return {
          clicked: false,
          effect: '',
          note:
            'плашка приглашения не восстановлена reload-ом перед кликом «' +
            label +
            '»: ' +
            String(err?.message || err),
        };
      }
      const restoreMs = o.inviteRestoreMs ?? 30000;
      const waited = await pollInventoryProbe(
        async () => {
          const p = await evaluate(inviteProbeInPage, 'invite restore probe');
          return { ...p, done: !!(p.bar && p[key]) };
        },
        restoreMs,
        pollMs,
      );
      if (!waited.value) {
        const last = waited.last || {};
        const note =
          'плашка приглашения не вернулась после reload за ' +
          restoreMs +
          'мс перед кликом «' +
          label +
          '» (bar=' +
          !!last.bar +
          ', modal=' +
          !!last.modal +
          (waited.lastError ? ', ошибка: ' + waited.lastError : '') +
          '), клик не подтверждён';
        addProblems(['inventory: ' + note]);
        return { clicked: false, effect: '', note };
      }
    }
  }
  // Свежий handle по id (язык — по data-lang, id у него нет):
  // исходный мог отсоединиться рендерами и reload-ами предыдущих
  // кликов, клик по нему эффект не докажет. Ф56G: именно так EN
  // кликался после перерисовки RU из исходного снапшота.
  let fresh;
  try {
    const snap = await snapshotInventory(win, snapshotOpts);
    addProblems(snap.problems);
    fresh =
      snap.items.find((entry) =>
        kind === 'language' ? entry.descriptor.lang === d.lang : entry.descriptor.id === d.id,
      ) || null;
  } catch (err) {
    return {
      clicked: false,
      effect: '',
      note:
        'свежий снапшот перед кликом «' + label + '» не получен: ' + String(err?.message || err),
    };
  }
  if (!fresh) {
    return {
      clicked: false,
      effect: '',
      note:
        'контрол ' +
        (kind === 'language' ? 'data-lang=' + d.lang : d.id) +
        ' («' +
        label +
        '») не найден в свежем снапшоте перед кликом',
    };
  }
  // Ф56G: маркер на текущем узле кнопки языка до клика —
  // перерисовка load() после сохранения языка заменяет узел, и
  // исчезновение маркера вместе с docLang/aria-pressed доказывает
  // эффект поименно даже для уже выбранного языка.
  let languageBefore = null;
  if (kind === 'language') {
    try {
      languageBefore = await evaluate(markLanguageNodeInPage, 'language mark', d.lang);
    } catch (err) {
      return {
        clicked: false,
        effect: '',
        note:
          'пробник языка перед кликом «' + label + '» не получен: ' + String(err?.message || err),
      };
    }
    if (!languageBefore?.present || !languageBefore?.marked) {
      return {
        clicked: false,
        effect: '',
        note:
          'кнопка языка data-lang=' +
          d.lang +
          ' («' +
          label +
          '») не найдена в DOM перед кликом, клик не подтверждён',
      };
    }
  }
  let beforePersisted = null;
  if (kind === 'invite' && d.id === 'a4InviteDismiss') {
    try {
      beforePersisted = await evaluate(invitePersistedInPage, 'invite persisted before');
    } catch (_) {
      beforePersisted = null;
    }
  }
  let clickResult;
  try {
    clickResult = await withTimeout(
      fresh.handle.evaluate(clickControlInPage, { settleMs }),
      o.clickTimeoutMs ?? 15000,
      'inventory click ' + label,
    );
  } catch (err) {
    return {
      clicked: false,
      effect: '',
      note: 'ошибка evaluate клика: ' + String(err?.message || err),
    };
  }
  if (clickResult?.clickError) {
    return { clicked: true, effect: '', note: 'click-error: ' + clickResult.clickError };
  }
  // Ф56G: эффект языка поименно с дедлайном, а не мутация за
  // settleMs: сохранение языка — IPC в main, перерисовка после
  // него на медленном раннере позже 700 мс (gate #65 EN dead при
  // живой кнопке). Доказательство: узел перерисован (маркер
  // исчез), docLang равен выбранному, aria-pressed=true. Не
  // дождались — dead поименно с фактическим состоянием, мёртвая
  // кнопка и отказ сохранения не маскируются.
  if (kind === 'language') {
    const effectMs = o.languageEffectMs ?? 10000;
    const waited = await pollInventoryProbe(
      async () => {
        const probe = await evaluate(languageProbeInPage, 'language effect probe', d.lang);
        return {
          ...probe,
          done: !!(
            probe.present &&
            !probe.marked &&
            probe.docLang === d.lang &&
            probe.pressed === 'true'
          ),
        };
      },
      effectMs,
      pollMs,
    );
    if (waited.value) return { clicked: true, effect: 'language-' + d.lang, note: '' };
    const last = waited.last || {};
    return {
      clicked: true,
      effect: '',
      note:
        'язык не переключился на ' +
        d.lang +
        ' за ' +
        effectMs +
        'мс после клика «' +
        label +
        '» (до клика docLang=' +
        (languageBefore?.docLang || '?') +
        ', после docLang=' +
        (last.docLang || 'нет данных') +
        ', aria-pressed=' +
        (last.pressed ?? 'нет данных') +
        ', узел перерисован=' +
        (last.present ? (last.marked ? 'нет' : 'да') : 'кнопка исчезла') +
        (waited.lastError ? ', ошибка пробника: ' + waited.lastError : '') +
        ') — сохранение/перерисовка языка не завершились, кнопка не доказана живой',
    };
  }
  if (kind === 'invite') {
    const effectMs = o.inviteEffectMs ?? 10000;
    const waited = await pollInventoryProbe(
      async () => {
        const p = await evaluate(inviteProbeInPage, 'invite effect probe');
        let persisted = null;
        if (d.id === 'a4InviteDismiss') {
          persisted = await evaluate(invitePersistedInPage, 'invite persisted after');
        }
        const barGone = !p.bar;
        const modalOk = d.id !== 'a4InviteAction' || p.modal;
        let persistOk = true;
        if (d.id === 'a4InviteDismiss') {
          const afterDone =
            !!persisted && (persisted.tourDone || persisted.onboardingShow === false);
          const changed =
            !beforePersisted ||
            persisted?.tourDone !== beforePersisted.tourDone ||
            persisted?.onboardingShow !== beforePersisted.onboardingShow;
          persistOk = afterDone && changed;
        }
        return {
          ...p,
          persisted,
          barGone,
          modalOk,
          persistOk,
          done: barGone && modalOk && persistOk,
        };
      },
      effectMs,
      pollMs,
    );
    if (waited.value) {
      const effect =
        d.id === 'a4InviteAction'
          ? 'invite-modal'
          : d.id === 'a4InviteLater'
            ? 'invite-bar-removed'
            : 'invite-dismiss-persisted';
      return { clicked: true, effect, note: '' };
    }
    const last = waited.last || {};
    const missing = [];
    if (!last.barGone) missing.push('плашка не исчезла');
    if (d.id === 'a4InviteAction' && !last.modalOk)
      missing.push('модалка онбординга/тура не открылась');
    if (d.id === 'a4InviteDismiss' && !last.persistOk) {
      missing.push(
        'пропуск не сохранён (onboardingShow=' +
          (last.persisted?.onboardingShow ?? 'нет данных') +
          ', tourDone=' +
          !!last.persisted?.tourDone +
          ')',
      );
    }
    return {
      clicked: true,
      effect: '',
      note:
        'эффект «' +
        label +
        '» не доказан за ' +
        effectMs +
        'мс: ' +
        (missing.join(', ') || waited.lastError || 'пробник не получен'),
    };
  }
  // Виджет: реальный эффект — видимое отдельное окно виджета
  // (CDP-страница ?mode=widget), а не мутация DOM главного окна.
  const widgetMs = o.widgetEffectMs ?? 15000;
  const waited = await pollInventoryProbe(
    async () => {
      const pages = collectAuditPages(win, o);
      const widgetPage = pages.find((page) => isWidgetPageUrl(safePageUrl(page))) || null;
      let widgetHidden = null;
      if (widgetPage) {
        try {
          const vis = await withTimeout(
            widgetPage.evaluate(pageVisibilityInPage),
            evalTimeoutMs,
            'inventory widget visibility ' + label,
          );
          widgetHidden =
            vis?.widgetWindowVisible === false
              ? true
              : vis?.widgetWindowVisible === true
                ? false
                : !!vis?.hidden;
        } catch (_) {
          widgetHidden = null;
        }
      }
      let mainHidden = null;
      try {
        const mainVis = await evaluate(pageVisibilityInPage, 'main visibility');
        mainHidden =
          mainVis?.mainWindowVisible === false
            ? true
            : mainVis?.mainWindowVisible === true
              ? false
              : !!mainVis?.hidden;
      } catch (_) {
        mainHidden = null;
      }
      return {
        done: !!(widgetPage && widgetHidden === false),
        widgetUrl: widgetPage ? safePageUrl(widgetPage) : null,
        widgetHidden,
        mainHidden,
      };
    },
    widgetMs,
    pollMs,
  );
  let effect = '';
  let note = '';
  if (waited.value) {
    effect = 'widget-window';
  } else {
    const last = waited.last || {};
    note =
      'окно виджета не стало видимым за ' +
      widgetMs +
      'мс после клика «' +
      label +
      '» (widgetPage=' +
      (last.widgetUrl || 'нет') +
      ', widgetHidden=' +
      last.widgetHidden +
      ', mainHidden=' +
      last.mainHidden +
      '), эффект вне DOM не доказан';
  }
  // Возврат главного окна в любом исходе: спрятанное главное окно
  // отравляет остаток инвентаря и снимок после кликов.
  let restoreNote = '';
  try {
    const restored = await evaluate(restoreMainWindowInPage, 'widget restore');
    if (restored?.ok === false) {
      restoreNote = 'setWidgetMode(false) отказал: ' + (restored.error || 'без причины');
    } else {
      const restoreMs = o.widgetRestoreMs ?? 10000;
      const back = await pollInventoryProbe(
        async () => {
          const vis = await evaluate(pageVisibilityInPage, 'main visibility after restore');
          return {
            done:
              vis?.mainWindowVisible === true ||
              (vis?.mainWindowVisible == null && vis?.hidden === false),
            hidden:
              vis?.mainWindowVisible === false
                ? true
                : vis?.mainWindowVisible === true
                  ? false
                  : (vis?.hidden ?? null),
          };
        },
        restoreMs,
        pollMs,
      );
      if (!back.value) {
        restoreNote =
          'главное окно не стало видимым за ' +
          restoreMs +
          'мс после setWidgetMode(false) (hidden=' +
          (back.last?.hidden ?? 'нет данных') +
          (back.lastError ? ', ошибка: ' + back.lastError : '') +
          ')';
      }
    }
  } catch (err) {
    restoreNote = 'возврат главного окна не выполнен: ' + String(err?.message || err);
  }
  if (restoreNote) {
    addProblems(['inventory: после клика «' + label + '» ' + restoreNote]);
    note = note ? note + '; ' + restoreNote : restoreNote;
  }
  return { clicked: true, effect, note };
}
// Восстановление после навигации/перезагрузки: поллинг пробника
// с дедлайном. Терминально: состояние определено, карточка
// сторожа в DOM (первый рендер снова не произошёл — дальше ждать
// нечего, диагноз даст mainScreenProblems) или скелета нет
// (отрендерилось что-то неопознанное). Скелет ждём до дедлайна:
// сторож заменяет его карточкой через 20 с, живой рендер —
// welcome/вкладками.
async function recoverAfterNavigation(win, label, opts) {
  const o = opts || {};
  const deadlineMs = o.recoveryDeadlineMs ?? config.timeoutMs;
  const pollMs = o.pollMs ?? 250;
  const startedAt = Date.now();
  let attempts = 0;
  let probe = null;
  let state = 'unknown';
  let lastError = null;
  for (;;) {
    attempts += 1;
    try {
      probe = await withTimeout(
        win.evaluate(probeInPage, 'inventory:after-navigation'),
        o.evaluateTimeoutMs ?? 5000,
        label,
      );
      lastError = null;
      state = classifyAuditState(probe.tabIds, probe.visibleFunctionIds, probe.markerIds);
      const markers = Array.isArray(probe.markerIds) ? probe.markerIds : [];
      const watchdog = markers.includes('btnReloadAppWatch230') || markers.includes('btnReloadApp');
      if (state !== 'unknown' || watchdog || !probe.skeleton) {
        return {
          probe,
          state,
          attempts,
          waitedMs: Date.now() - startedAt,
          timedOut: false,
          lastError,
        };
      }
    } catch (err) {
      lastError = String(err?.message || err);
    }
    if (Date.now() - startedAt >= deadlineMs) {
      return {
        probe,
        state,
        attempts,
        waitedMs: Date.now() - startedAt,
        timedOut: true,
        lastError,
      };
    }
    await sleep(pollMs);
  }
}
async function runInventory(win, opts) {
  const o = opts || {};
  const settleMs = o.clickSettleMs ?? 700;
  const deadlineMs = o.deadlineMs ?? 300000;
  const startedAt = Date.now();
  const rowsByKey = new Map();
  const problems = [];
  const problemSet = new Set();
  const navigations = [];
  let recovery = null;
  const addProblems = (list) => {
    for (const p of list) {
      if (!problemSet.has(p)) {
        problemSet.add(p);
        problems.push(p);
      }
    }
  };
  const markRemaining = (queue, note) => {
    const labels = [];
    for (const item of queue) {
      if (rowsByKey.has(item.key)) continue;
      rowsByKey.set(item.key, { ...item.descriptor, clicked: false, effect: '', note });
      labels.push(item.descriptor.text || item.descriptor.id || item.descriptor.tag);
    }
    return labels;
  };
  const snapshotOpts = {
    pollMs: o.pollMs,
    evaluateTimeoutMs: o.evaluateTimeoutMs,
    deadlineMs: o.snapshotDeadlineMs ?? config.timeoutMs,
  };
  let queue;
  try {
    const snap = await snapshotInventory(win, snapshotOpts);
    // Фаза 54: взаимоисключающие и режимные контролы кликаются
    // последними поименно (см. orderInventoryQueue), обычные —
    // в исходном порядке на видимом главном окне.
    queue = orderInventoryQueue(snap.items);
    addProblems(snap.problems);
  } catch (err) {
    addProblems(['inventory: снапшот контролов не получен: ' + String(err?.message || err)]);
    return { controls: [], problems, navigations, recovery };
  }
  while (queue.length) {
    if (Date.now() - startedAt >= deadlineMs) {
      const labels = markRemaining(
        queue,
        'inventory: дедлайн ' + deadlineMs + 'мс исчерпан до клика',
      );
      addProblems([
        'inventory: дедлайн ' +
          deadlineMs +
          'мс исчерпан, не проверены поименно: ' +
          labels.join(', '),
      ]);
      break;
    }
    const item = queue.shift();
    if (rowsByKey.has(item.key)) continue;
    const d = item.descriptor;
    const label = d.text || d.id || d.tag;
    if (!d.visible || d.disabled || !isInventoryClickable(d) || DANGER_RE.test(label)) {
      rowsByKey.set(item.key, { ...d, clicked: false, effect: '' });
      continue;
    }
    // Фаза 54 (buyer #43): виджет и плашка приглашения — эффект
    // доказывается поименно, а не DOM-мутацией главного окна.
    if (inventoryEffectKind(d)) {
      const named = await clickNamedEffectControl(win, item, o, snapshotOpts, addProblems);
      rowsByKey.set(item.key, {
        ...d,
        clicked: named.clicked,
        effect: named.effect,
        note: named.note || '',
      });
      continue;
    }
    // Проверка живости контекста ДО клика: отложенная навигация
    // от предыдущего клика не должна записывать этот контрол
    // alive/navigation, хотя его никто не нажимал.
    let clickResult = null;
    let clickFailure = null;
    let clickStage = 'ping';
    try {
      await withTimeout(
        item.handle.evaluate((el) => !!el),
        o.evaluateTimeoutMs ?? 15000,
        'inventory ping ' + label,
      );
      clickStage = 'click';
      clickResult = await withTimeout(
        item.handle.evaluate(clickControlInPage, { settleMs }),
        o.clickTimeoutMs ?? 15000,
        'inventory click ' + label,
      );
    } catch (err) {
      clickFailure = err;
    }
    if (!clickFailure) {
      rowsByKey.set(item.key, {
        ...d,
        clicked: !!clickResult?.clicked,
        effect: clickResult?.effect || '',
        note: clickResult?.clickError ? 'click-error: ' + clickResult.clickError : '',
      });
      continue;
    }
    if (!isNavigationDestroyedError(clickFailure)) {
      rowsByKey.set(item.key, {
        ...d,
        clicked: false,
        effect: '',
        note: 'ошибка evaluate клика: ' + String(clickFailure?.message || clickFailure),
      });
      continue;
    }
    // Навигация/перезагрузка при клике (сторож «Обновить окно»):
    // контрол честно alive, аудит не падает — восстановление с
    // дедлайном, проверка главных экранов и повторный снапшот.
    // Навигация на ping (отложенная, от предыдущего клика) этот
    // контрол alive НЕ делает: он вернётся в очередь из нового
    // снапшота или честно исчезнет поименно.
    const remaining = clickStage === 'click' ? queue : [item, ...queue];
    if (clickStage === 'click') {
      rowsByKey.set(item.key, { ...d, clicked: true, effect: 'navigation' });
      navigations.push({
        key: item.key,
        id: d.id || null,
        label,
        error: String(clickFailure?.message || clickFailure),
      });
    } else {
      navigations.push({
        key: null,
        id: null,
        label: 'отложенная навигация перед кликом «' + label + '»',
        error: String(clickFailure?.message || clickFailure),
      });
    }
    recovery = await recoverAfterNavigation(win, 'inventory recovery after ' + label, o);
    addProblems(mainScreenProblems(recovery.probe, 'fresh:inventory:after-navigation'));
    if (recovery.timedOut) {
      const labels = markRemaining(
        remaining,
        'страница не восстановилась после навигации, клик не подтверждён',
      );
      addProblems([
        'inventory: после навигации (' +
          label +
          ') страница не восстановилась за ' +
          (o.recoveryDeadlineMs ?? config.timeoutMs) +
          'мс, попыток=' +
          recovery.attempts +
          ', последняя ошибка=' +
          (recovery.lastError || 'нет') +
          ', не проверены поименно: ' +
          labels.join(', '),
      ]);
      break;
    }
    let snap;
    try {
      snap = await snapshotInventory(win, snapshotOpts);
    } catch (err) {
      const labels = markRemaining(remaining, 'повторный снапшот после навигации не получен');
      addProblems([
        'inventory: повторный снапшот после навигации (' +
          label +
          ') не получен: ' +
          String(err?.message || err) +
          ', не проверены поименно: ' +
          labels.join(', '),
      ]);
      break;
    }
    addProblems(snap.problems);
    const newKeys = new Set(snap.items.map((i) => i.key));
    for (const old of remaining) {
      if (!rowsByKey.has(old.key) && !newKeys.has(old.key)) {
        rowsByKey.set(old.key, {
          ...old.descriptor,
          clicked: false,
          effect: '',
          note: 'контрол исчез после навигации/перезагрузки, клик не подтверждён',
        });
      }
    }
    queue = orderInventoryQueue(snap.items.filter((i) => !rowsByKey.has(i.key)));
  }
  return { controls: [...rowsByKey.values()], problems, navigations, recovery };
}

// Ф56E: факты стабилизации одного снимка для отчёта поименно —
// метод, стабильность, число захватов и цепочка попыток; по ним
// видно, был ли флип и на каком захвате кадр осел, без догадок по
// одному финальному PNG.
function captureShotFacts(file, shot) {
  return {
    file,
    method: shot.method || null,
    captureStable: shot.captureStable ?? null,
    captureAttempts: shot.captureAttempts ?? null,
    captureRequiredConsecutive: shot.captureRequiredConsecutive ?? null,
    captureMaxAttempts: shot.captureMaxAttempts ?? null,
    captureStabilityWaitMs: shot.captureStabilityWaitMs ?? null,
    // Ф56G: прогрев первого тематического кадра поименно в
    // отчёте (метод throwaway-захвата и фактическое ожидание),
    // у остальных снимков null — прежний путь виден по факту.
    captureWarmup: shot.captureWarmup
      ? {
          waitMs: shot.captureWarmup.waitMs ?? null,
          waitedMs: shot.captureWarmup.waitedMs ?? null,
          method: shot.captureWarmup.method || null,
        }
      : null,
    captureStabilityFacts: shot.captureStabilityFacts || [],
    // Ф56I: увод мыши поименно в отчёте каждого снимка — точка,
    // что было под курсором, тултип/hover до и чистота после;
    // красный diff с подсказкой в кадре диагностируется по факту,
    // а не догадкой по PNG.
    hoverPark: shot.hoverPark
      ? {
          point: shot.hoverPark.point || null,
          moved: !!shot.hoverPark.moved,
          clean: !!shot.hoverPark.clean,
          waitedMs: shot.hoverPark.waitedMs ?? null,
          attempts: shot.hoverPark.attempts ?? null,
          initialTooltipVisible: shot.hoverPark.initial?.tooltipVisible ?? null,
          initialTooltipText: shot.hoverPark.initial?.tooltipText || null,
          initialHoverTip: shot.hoverPark.initial?.hoverTip || null,
          finalTooltipVisible: shot.hoverPark.final?.tooltipVisible ?? null,
          finalHoverTip: shot.hoverPark.final?.hoverTip || null,
          finalHoverInteractive: shot.hoverPark.final?.hoverInteractive || null,
        }
      : null,
  };
}

// С12: второй запуск — синтетический профиль без ключа (фикстура
// buyer-audit-fixture230): матрица экранов×тем + DOM-пробник каждого
// снимка. Отсутствующая обязательная вкладка = проблема аудита.
async function runFixturePhase(deps, env, outDir, problems) {
  const profile = freshProfileDir(config.seed + '-fixture');
  writeFixtureProfile(profile.dir);
  let app = null;
  let completed = false;
  let result = null;
  const screenshots = [];
  const captureShots = [];
  const domProbes = [];
  const themeAttempts = [];
  try {
    const launched = await launchApp(deps, env, profile.dir, outDir, 'fixture');
    app = launched.app;
    const win = launched.win;
    win.on('pageerror', (err) => problems.push('fixture pageerror: ' + err.message));
    await withNavigationRetry('fixture domcontentloaded', () =>
      win.waitForLoadState('domcontentloaded', { timeout: config.timeoutMs }),
    );
    await checkPageLoaded(win, env, outDir, 'fixture');
    // Фаза 49: не 600 мс, а ожидание обязательных вкладок с
    // дедлайном; не дождались — missingRequired + диагноз DOM.
    writeProgress(outDir, 'fixture:wait-render');
    const waited = await waitForAuditState(win, 'fixture:main', { require: 'tabs' });
    const first = waited.probe || { tabIds: [], visibleFunctionIds: [], markerIds: [] };
    const state = waited.state;
    const plan = planScreenshots(first.tabIds);
    for (const id of plan.missingRequired) {
      problems.push(
        'экран отсутствует на синтетическом профиле: ' + id + ' (состояние: ' + state + ')',
      );
    }
    if (plan.missingRequired.length || state === 'unknown') {
      problems.push(auditStateDiagnosis('fixture', first, waited));
    }
    // Фаза 52: шапка/шестерёнка/сторож поименно и на fixture.
    problems.push(...mainScreenProblems(first, 'fixture'));
    // Фаза 55 фронт C+G: баннер ключа стабилизируется до первого
    // тематического кадра честной навигацией «Техника» →
    // «Статистика» (buyer #44: premium/main снят до баннера,
    // остальные после; buyer #45: пассивное ожидание на главной
    // баннер не ловит в принципе — он рождается от getVehicles).
    writeProgress(outDir, 'fixture:stabilize-key-banner', { screenshots });
    const keyBannerWait = await stabilizeKeyBanner(win);
    if (!keyBannerWait.found)
      problems.push(
        'fixture: баннер ключа «Введите ключ Wargaming API» не появился за ' +
          keyBannerWait.waitedMs +
          'мс (попыток=' +
          keyBannerWait.attempts +
          ', вкладка «Техника» посещена=' +
          keyBannerWait.visitedVehicles +
          ', возврат на «Статистику»=' +
          keyBannerWait.returnedMain +
          (keyBannerWait.lastError ? ', последняя ошибка=' + keyBannerWait.lastError : '') +
          ') — тематические кадры сняты в нестабилизированном состоянии, эталонами не являются',
      );
    // Фаза 53: матрица исполняется по темам, а не по экранам:
    // тема применяется один раз честным путём через настройки
    // (applyThemeViaSettings), затем снимаются все экраны этой
    // темы. Имена файлов и состав матрицы не меняются. Клик по
    // вкладке после применения — проверка класса buyer #42:
    // перерендер из настроек тему не затирает, а пробник каждого
    // снимка сверяет ожидаемую тему с фактической поименно.
    // Ф56G: первый снимок матрицы — первый тематический кадр,
    // именно он флипил в buyer #55 и gate/all #65; только он
    // получает прогрев и длинный отрезок стабильности поименно.
    let firstFixtureShot = true;
    for (const theme of AUDIT_THEMES) {
      const themeShots = plan.shots.filter((shot) => shot.theme === theme);
      if (!themeShots.length) continue;
      writeProgress(outDir, 'fixture:theme:' + theme, { screenshots });
      const applied = await applyThemeViaSettings(win, theme);
      problems.push(...applied.problems);
      // Ф56H: попытки клика по плитке поименно в отчёте и при
      // восстановлении повторным кликом — след не теряется.
      themeAttempts.push({
        theme,
        ok: applied.ok,
        attempts: applied.clickAttempts || [],
        closeAttempts: applied.closeAttempts || [],
      });
      for (const shot of themeShots) {
        writeProgress(outDir, 'fixture:shot:' + shot.file, { screenshots });
        await evaluateWithNavigationRetry(
          win,
          (arg) => {
            const tab = document.getElementById(arg.tabId);
            if (tab) tab.click();
            return !!tab;
          },
          shot,
          'fixture tab ' + shot.file,
        );
        await win.waitForTimeout(600);
        if (outDir) {
          try {
            const fixtureShot = await screenshotWithNavigationRetry(
              win,
              path.join(outDir, shot.file),
              'fixture screenshot ' + shot.file,
              firstFixtureShot
                ? {
                    captureWarmupWaitMs: FIRST_FIXTURE_CAPTURE_WARMUP_WAIT_MS,
                    captureStabilityRequired: FIRST_FIXTURE_CAPTURE_REQUIRED_CONSECUTIVE,
                    captureStabilityAttempts: FIRST_FIXTURE_CAPTURE_MAX_ATTEMPTS,
                    captureStabilityWaitMs: FIRST_FIXTURE_CAPTURE_WAIT_MS,
                  }
                : undefined,
            );
            screenshots.push(shot.file);
            captureShots.push(captureShotFacts(shot.file, fixtureShot));
            // Фаза 56 (buyer #51): не замёрзшая анимация — проблема
            // поименно, а не красный diff фазы логотипа.
            problems.push(...(fixtureShot.animationProblems || []));
            problems.push(...(fixtureShot.hoverProblems || []));
            // Ф56E: не стабилизировавшийся кадр — проблема поименно,
            // кадр-доказательство уже сохранён захватом.
            problems.push(...(fixtureShot.captureProblems || []));
          } catch (err) {
            problems.push(...(err.auditAnimationProblems || []));
            problems.push(...(err.auditHoverProblems || []));
            problems.push(
              'fixture: скриншот ' + shot.file + ' не снят: ' + String(err?.message || err),
            );
          }
        }
        firstFixtureShot = false;
        const probe = summarizeDomProbe(
          await evaluateWithNavigationRetry(
            win,
            probeInPage,
            'screen:' + shot.id + ':theme:' + shot.theme,
            'fixture probe ' + shot.file,
          ),
          shot.theme,
        );
        domProbes.push(probe);
        problems.push(...probe.problems);
      }
    }
    completed = true;
    result = { state, screenshots, captureShots, domProbes, keyBannerWait, themeAttempts };
    return result;
  } finally {
    if (app) {
      if (completed) await closeApp(app, 'fixture', outDir);
      else await killApp(app, 'fixture', outDir);
    }
    // Фаза 49: доказательство, что store фикстуры дошёл до
    // приложения (см. profileEvidence), — до cleanup профиля.
    if (result) {
      const evidence = profileEvidence(profile.dir, 'BuyerAudit');
      result.profileEvidence = evidence;
      if (evidence.entriesCount <= 1) {
        problems.push(
          'fixture: каталог профиля не использован приложением ' +
            '(--user-data-dir не дошёл до userData приложения): entries=[' +
            evidence.entries.join(',') +
            '] storePresent=' +
            evidence.storePresent +
            ' accountIsFixture=' +
            evidence.accountIsExpected +
            ' profileDir=' +
            profile.dir,
        );
      }
    }
    cleanupProfile(profile.dir, outDir);
  }
}

async function runAudit(env, opts) {
  const { chromium } = require(env.playwright);
  if (!chromium || typeof chromium.connectOverCDP !== 'function') {
    throw new Error('Playwright без chromium.connectOverCDP: ' + env.playwright);
  }
  const deps = { chromium };
  const outDir = opts.outDir || null;
  if (outDir) fs.mkdirSync(outDir, { recursive: true });
  const profile = freshProfileDir(config.seed);
  if (profile.entriesBefore.length) throw new Error('профиль не свежий: ' + profile.dir);
  const problems = [];
  let app = null;
  try {
    const launched = await launchApp(deps, env, profile.dir, outDir, 'fresh');
    app = launched.app;
    const win = launched.win;
    win.on('pageerror', (err) => problems.push('pageerror: ' + err.message));
    await withNavigationRetry('fresh domcontentloaded', () =>
      win.waitForLoadState('domcontentloaded', { timeout: config.timeoutMs }),
    );
    await checkPageLoaded(win, env, outDir, 'fresh');
    // Фаза 49 (buyer #38): первый рендер ждём с дедлайном ДО
    // скриншота и пробника — раньше снимок/пробник шли по скелету
    // загрузки, состояние честно называлось unknown, а шестерёнка
    // через 600 мс ещё не существовала. Не дождались — unknown
    // остаётся проблемой с диагнозом DOM, не маскируется.
    writeProgress(outDir, 'fresh:wait-render');
    const waitedFresh = await waitForAuditState(win, 'main', { require: 'gear' });
    const defaultProbe = waitedFresh.probe || {
      screen: 'main',
      tabIds: [],
      visibleFunctionIds: [],
      markerIds: [],
      controls: 0,
    };
    const auditState = waitedFresh.state;
    if (auditState === 'unknown') {
      problems.push(
        'состояние свежего профиля не определено (auditState=unknown), ' +
          auditStateDiagnosis('fresh', defaultProbe, waitedFresh),
      );
    }
    // Фаза 55 фронт K: перед 00 поименно дождаться отрисовки
    // заголовка/логотипа с дедлайном; не дождались — проблема с
    // диагнозом, кадр всё равно снимается как доказательство.
    writeProgress(outDir, 'fresh:wait-header-brand');
    const headerBrandWait = await waitForHeaderBrand(win);
    if (!headerBrandWait.ready) {
      problems.push(
        'fresh: заголовок/логотип шапки не отрисованы перед 00-default-screen: ' +
          headerBrandDiagnosis(headerBrandWait),
      );
    }
    // Фаза 56 фронт C (buyer #52): перед 00 поименно дождаться
    // установившегося состояния плашки онбординга #a4Invite
    // (таймер 1500 мс + onState в section-a4-ui.js): видимая и
    // стабильная плашка — кадр детерминирован на обоих раннерах.
    // Плашку до кадра не кликаем и DOM не удаляем: inventory
    // позже кликает её кнопки поименно (фаза 54), порядок цел.
    // Не появилась за дедлайн — проблема поименно с диагнозом,
    // кадр всё равно снимается как доказательство.
    writeProgress(outDir, 'fresh:wait-invite-plaque');
    const invitePlaqueWait = await waitForInvitePlaque(win);
    if (!invitePlaqueWait.ready) {
      problems.push(
        'fresh: плашка онбординга #a4Invite не появилась видимой перед 00-default-screen: ' +
          invitePlaqueDiagnosis(invitePlaqueWait),
      );
    }
    writeProgress(outDir, 'fresh:first-screenshot');
    const screenshots = [];
    const captureShots = [];
    if (outDir) {
      try {
        const defaultShot = await screenshotWithNavigationRetry(
          win,
          path.join(outDir, '00-default-screen.png'),
          'screenshot 00-default-screen.png',
        );
        screenshots.push('00-default-screen.png');
        captureShots.push(captureShotFacts('00-default-screen.png', defaultShot));
        problems.push(...(defaultShot.animationProblems || []));
        problems.push(...(defaultShot.hoverProblems || []));
        problems.push(...(defaultShot.captureProblems || []));
      } catch (err) {
        problems.push(...(err.auditAnimationProblems || []));
        problems.push(...(err.auditHoverProblems || []));
        problems.push(
          'fresh: скриншот 00-default-screen.png не снят: ' + String(err?.message || err),
        );
      }
    }

    // С12: все экраны + все темы + DOM-пробник, ДО инвентаря кликов
    // (клики меняют состояние). Фаза 53: на свежем профиле аудит
    // тему не трогает вообще — дефолт premium+dark проверяется
    // пробником поименно, матрицу тем честным путём через
    // настройки снимает fixture-фаза.
    const collectProbe = (screen) =>
      evaluateWithNavigationRetry(win, probeInPage, screen, 'probe ' + screen);
    // Свежий профиль = welcome: матрицу экранов×тем снимает второй
    // запуск с синтетическим профилем (runFixturePhase ниже), здесь
    // welcome + настройки + инвентарь дефолтов без предвключения.
    const domProbes = [summarizeDomProbe(defaultProbe, 'premium')];
    // Вернуть дефолтный вид: только главная вкладка. Тему аудит
    // не правит: dataset — производное рендера из настроек
    // (фаза 53, buyer #42), правка dataset перерендером затирается.
    await evaluateWithNavigationRetry(
      win,
      () => {
        const tab = document.getElementById('tabMain');
        if (tab) tab.click();
      },
      undefined,
      'restore default view',
    );
    await win.waitForTimeout(600);
    // DEL-H2/С12: настройки «Ключи» и «Лицензия» скриншотами +
    // пробник дублей функций. Шестерёнка есть и на welcome, и при
    // аккаунте; отсутствие кнопки — честная проблема, не пропуск.
    writeProgress(outDir, 'fresh:settings');
    // Фаза 49: шестерёнку ждём с дедлайном, а не одним evaluate
    // после 600 мс; не появилась — проблема несёт диагноз DOM.
    const waitedGear = await waitForAuditState(win, 'main', { require: 'gear' });
    const settingsOpened = await evaluateWithNavigationRetry(
      win,
      () => {
        const btn =
          document.getElementById('btnSettings') || document.getElementById('btnSettingsWelcome');
        if (!btn) return false;
        btn.click();
        return true;
      },
      undefined,
      'open settings',
    );
    if (!settingsOpened) {
      problems.push(
        'настройки: кнопка шестерёнки не найдена, экраны ключей/лицензии не сняты, ' +
          auditStateDiagnosis('fresh:settings', waitedGear.probe, waitedGear),
      );
    } else {
      for (const shot of planSettingsScreenshots()) {
        // Вкладка настроек рендерится асинхронно после клика по
        // шестерёнке — ожидание id с дедлайном вместо 600 мс.
        await waitForDomId(win, 'setTab-' + shot.setTab);
        const tabClicked = await evaluateWithNavigationRetry(
          win,
          (setTab) => {
            const tab = document.getElementById('setTab-' + setTab);
            if (!tab) return false;
            tab.click();
            return true;
          },
          shot.setTab,
          'settings tab ' + shot.setTab,
        );
        if (!tabClicked) {
          problems.push('настройки: вкладка ' + shot.setTab + ' не найдена');
          continue;
        }
        await win.waitForTimeout(600);
        if (outDir) {
          try {
            const settingsShot = await screenshotWithNavigationRetry(
              win,
              path.join(outDir, shot.file),
              'screenshot ' + shot.file,
            );
            screenshots.push(shot.file);
            captureShots.push(captureShotFacts(shot.file, settingsShot));
            problems.push(...(settingsShot.animationProblems || []));
            problems.push(...(settingsShot.hoverProblems || []));
            problems.push(...(settingsShot.captureProblems || []));
          } catch (err) {
            problems.push(...(err.auditAnimationProblems || []));
            problems.push(...(err.auditHoverProblems || []));
            problems.push(
              'fresh: скриншот ' + shot.file + ' не снят: ' + String(err?.message || err),
            );
          }
        }
        domProbes.push(summarizeDomProbe(await collectProbe('settings:' + shot.id), 'premium'));
      }
      await evaluateWithNavigationRetry(
        win,
        () => {
          const close = document.getElementById('btnSetCloseX');
          if (close) close.click();
        },
        undefined,
        'close settings',
      );
      await win.waitForTimeout(600);
    }
    for (const probe of domProbes) problems.push(...probe.problems);

    // Инвентарь контролов дефолтного экрана + клик по безопасным.
    // Фаза 52 (buyer #41): перед инвентарём главные экраны
    // проверяются поименно (шапка/вкладки/шестерёнка/сторож) —
    // dead=0 по карточке сторожа отсутствие экранов не маскирует.
    // Сам инвентарь поконтрольный и переживает перезагрузку окна
    // кнопкой сторожа (runInventory), а не падает одним evaluate.
    writeProgress(outDir, 'fresh:inventory', { screenshots });
    try {
      const preProbe = await evaluateWithNavigationRetry(
        win,
        probeInPage,
        'fresh:inventory:pre',
        'probe fresh:inventory:pre',
      );
      problems.push(...mainScreenProblems(preProbe, 'fresh:inventory'));
    } catch (err) {
      problems.push(
        'fresh:inventory: пробник главных экранов не получен: ' + String(err?.message || err),
      );
    }
    const inventory = await runInventory(win, { browser: launched.browser });
    for (const p of inventory.problems) {
      if (!problems.includes(p)) problems.push(p);
    }
    const controls = inventory.controls;
    // Фаза 54 (buyer #43): клики инвентаря оставили оверлеи
    // открытыми (wnOverlayHist+stOverlay), кадры остановились и
    // захват висел Timeout 20с×2. Перед снимком главного экрана
    // оверлеи закрываются честным путём (Escape/крестик), метод
    // захвата и закрытие поименно — в отчёт; не закрылось —
    // проблема поименно даже если снимок снят CDP-захватом.
    let afterClicksScreenshot = null;
    if (outDir) {
      try {
        const shot = await screenshotWithNavigationRetry(
          win,
          path.join(outDir, '01-after-clicks.png'),
          'screenshot 01-after-clicks.png',
          { closeOverlaysBeforeCapture: true },
        );
        screenshots.push('01-after-clicks.png');
        captureShots.push(captureShotFacts('01-after-clicks.png', shot));
        afterClicksScreenshot = {
          method: shot.method,
          attempts: shot.attempts,
          frame: shot.frame,
          overlayClose: shot.overlayClose || null,
          cdpError: shot.cdpError || null,
          firstError: shot.firstError || null,
          animationFreeze: shot.animationFreeze || null,
          hoverPark: shot.hoverPark || null,
        };
        if (shot.overlayClose) problems.push(...shot.overlayClose.problems);
        problems.push(...(shot.animationProblems || []));
        problems.push(...(shot.hoverProblems || []));
        problems.push(...(shot.captureProblems || []));
        if (shot.method !== 'playwright') {
          console.log(
            '[BUYER-AUDIT] 01-after-clicks снят методом ' +
              shot.method +
              ' (кадры остановлены: ' +
              screenshotDiagnosis(shot.frame) +
              ')',
          );
        }
      } catch (err) {
        if (err.auditOverlayClose) {
          problems.push(...err.auditOverlayClose.problems);
          afterClicksScreenshot = { method: null, overlayClose: err.auditOverlayClose };
        }
        problems.push(...(err.auditAnimationProblems || []));
        problems.push(...(err.auditHoverProblems || []));
        problems.push(
          'fresh: скриншот 01-after-clicks.png не снят: ' + String(err?.message || err),
        );
      }
    }
    const summary = summarizeInventory(controls);
    const report = {
      seed: config.seed,
      exePath: env.exePath,
      profileDir: profile.dir,
      profileEntriesBefore: profile.entriesBefore,
      defaultsUntouched: true,
      auditState,
      headerBrandWait,
      invitePlaqueWait,
      screenshots,
      captureShots,
      afterClicksScreenshot,
      domProbes,
      problems,
      inventory: {
        total: summary.total,
        by: summary.by,
        dead: summary.dead,
        rows: summary.rows,
        navigations: inventory.navigations,
        problems: inventory.problems,
        recovery: inventory.recovery
          ? {
              state: inventory.recovery.state,
              attempts: inventory.recovery.attempts,
              waitedMs: inventory.recovery.waitedMs,
              timedOut: inventory.recovery.timedOut,
              lastError: inventory.recovery.lastError,
            }
          : null,
      },
      ok: summary.ok && problems.length === 0,
    };
    await closeApp(app, 'fresh', outDir);
    app = null;
    // Фаза 49: свежий каталог после закрытия пуст = --user-data-dir
    // не дошёл до userData, «свежий профиль» аудита был не тот.
    report.profileEvidence = profileEvidence(profile.dir, null);
    if (report.profileEvidence.entriesCount === 0) {
      problems.push(
        'fresh: каталог профиля пуст после закрытия приложения ' +
          '(--user-data-dir не дошёл до userData приложения): profileDir=' +
          profile.dir,
      );
    }
    const fixture = await runFixturePhase(deps, env, outDir, problems);
    report.fixture = fixture.state;
    report.fixtureKeyBannerWait = fixture.keyBannerWait || null;
    report.fixtureProfileEvidence = fixture.profileEvidence || null;
    report.screenshots.push(...fixture.screenshots);
    report.fixtureCaptureShots = fixture.captureShots || [];
    report.fixtureThemeAttempts = fixture.themeAttempts || [];
    report.domProbes.push(...fixture.domProbes);
    report.ok = summary.ok && problems.length === 0;
    if (outDir)
      fs.writeFileSync(path.join(outDir, 'buyer-audit.json'), JSON.stringify(report, null, 2));
    return report;
  } finally {
    // app не null здесь = путь ошибки (успех закрыл и обнулил выше):
    // убиваем процесс, а не ждём graceful close зависшего приложения.
    if (app) await killApp(app, 'fresh', outDir);
    cleanupProfile(profile.dir, outDir);
  }
}

async function main() {
  const argv = process.argv.slice(2);
  const env = checkEnvironment();
  const outIdx = argv.indexOf('--out');
  const outDir = outIdx >= 0 ? argv[outIdx + 1] : null;
  const latestIdx = argv.indexOf('--channel-latest');
  let artifact = { status: 'unknown', reason: 'нет .exe' };
  if (env.exePath) {
    const expected = { sha256: process.env.BLITZ_EXPECTED_SHA256 || null, sha512: null };
    if (latestIdx >= 0 && argv[latestIdx + 1]) {
      const ch = parseChannelLatest(fs.readFileSync(argv[latestIdx + 1], 'utf8'));
      expected.sha512 = ch.sha512;
      artifact.channelVersion = ch.version;
    }
    artifact = Object.assign(artifactVerdict(hashFile(env.exePath), expected), {
      channelVersion: artifact.channelVersion || null,
    });
  }
  if (argv.includes('--check')) {
    console.log(JSON.stringify(Object.assign({}, env, { artifact })));
    return;
  }
  console.log(
    '[BUYER-AUDIT] seed=' +
      env.seed +
      ' platform=' +
      env.platform +
      ' exe=' +
      (env.exePath || 'нет') +
      ' artifact=' +
      artifact.status,
  );
  if (artifact.status === 'mismatch') {
    console.error('[BUYER-AUDIT] FAIL: артефакт не совпадает с каналом, аудит не по тому exe');
    process.exitCode = 1;
    return;
  }
  if (env.status === 'skip') {
    console.log('[BUYER-AUDIT] SKIP (честно, не PASS): ' + env.reasons.join('; '));
    if (config.strict) process.exitCode = 2;
    return;
  }
  const deadlineMs = deadlineMsFromEnv(process.env);
  writeProgress(outDir, 'start', { deadlineMs });
  const deadline = setTimeout(() => {
    writeFailedProgress(outDir, 'deadline-exceeded', 'дедлайн ' + deadlineMs + 'ms исчерпан', {
      deadlineMs,
    });
    console.error(
      '[BUYER-AUDIT] FAIL: внутренний дедлайн ' +
        deadlineMs +
        'ms исчерпан, этап см. buyer-audit-progress.json',
    );
    process.exit(1);
  }, deadlineMs);
  // Фаза 45 (#32): deadline НЕ очищается до выхода процесса, а
  // ошибка аудита завершает процесс форсом exit 1 сразу: раньше
  // finally clearTimeout снимал единственную границу и node висел
  // на дочерних процессах Electron до step timeout 12 мин.
  void deadline;
  let report;
  try {
    report = await runAudit(env, { outDir });
  } catch (err) {
    const message = String(err?.message || err);
    writeFailedProgress(outDir, 'failed', message);
    console.error('[BUYER-AUDIT] FAIL: ' + message);
    process.exit(1);
  }
  writeProgress(outDir, 'done', { screenshots: report.screenshots });
  console.log(
    '[BUYER-AUDIT] контролов=' +
      report.inventory.total +
      ' dead=' +
      report.inventory.dead.length +
      ' problems=' +
      report.problems.length,
  );
  if (!report.ok) {
    console.error('[BUYER-AUDIT] FAIL: ' + JSON.stringify(report.inventory.dead));
    process.exit(1);
  }
  console.log('[BUYER-AUDIT] PASS: свежий профиль, дефолты, 0 мёртвых контролов');
  process.exit(0);
}

if (require.main === module) {
  main().catch((err) => {
    console.error('[BUYER-AUDIT] FAIL seed=' + config.seed + ': ' + err.message);
    // Форс: дочерние процессы Electron не должны держать аудит.
    process.exit(1);
  });
}

module.exports = {
  DANGER_RE,
  AUDIT_SCREENS,
  AUDIT_THEMES,
  AUDIT_SETTINGS,
  FUNCTION_CONTROLS,
  planScreenshots,
  expectedScreenshotFiles,
  planSettingsScreenshots,
  duplicateFunctionProblems,
  AUDIT_MARKER_IDS,
  classifyAuditState,
  auditStateDiagnosis,
  mainScreenProblems,
  isNavigationDestroyedError,
  withNavigationRetry,
  evaluateWithNavigationRetry,
  screenshotWithNavigationRetry,
  captureStabilityChain,
  captureShotFacts,
  CAPTURE_STABILITY_REQUIRED_CONSECUTIVE,
  CAPTURE_STABILITY_MAX_ATTEMPTS,
  CAPTURE_STABILITY_WAIT_MS,
  FIRST_FIXTURE_CAPTURE_WARMUP_WAIT_MS,
  FIRST_FIXTURE_CAPTURE_REQUIRED_CONSECUTIVE,
  FIRST_FIXTURE_CAPTURE_MAX_ATTEMPTS,
  FIRST_FIXTURE_CAPTURE_WAIT_MS,
  screenshotFrameProbeInPage,
  screenshotDiagnosis,
  freezeAnimationsInPage,
  freezeAnimationsBeforeCapture,
  animationFreezeDiagnosis,
  hoverStateInPage,
  hoverNeutralPointInPage,
  parkMouseBeforeCapture,
  hoverParkDiagnosis,
  HOVER_PARK_DEADLINE_MS,
  HOVER_PARK_POLL_MS,
  overlayStateInPage,
  clickOverlayCloseInPage,
  closeOverlaysBeforeScreenshot,
  cdpCaptureScreenshot,
  expectedSchemeForTheme,
  themeProblems,
  auditThemeStateInPage,
  auditClickGearInPage,
  auditClickSettingsTabInPage,
  auditThemeTilePresentInPage,
  auditThemeTileProbeInPage,
  clickThemeTileHonest,
  themeAttemptDiagnosis,
  auditCloseSettingsInPage,
  waitForSettingsClosed,
  clickSettingsCloseHonest,
  settingsCloseDiagnosis,
  closeSettingsHonest,
  waitForTheme,
  waitForThemeTile,
  applyThemeViaSettings,
  INVENTORY_SELECTOR,
  describeControlInPage,
  clickControlInPage,
  snapshotInventory,
  WIDGET_CONTROL_IDS,
  INVITE_CONTROL_IDS,
  LANGUAGE_CONTROL_LANGS,
  inventoryEffectKind,
  languageProbeInPage,
  markLanguageNodeInPage,
  orderInventoryQueue,
  inviteProbeInPage,
  invitePersistedInPage,
  pageVisibilityInPage,
  restoreMainWindowInPage,
  isWidgetPageUrl,
  collectAuditPages,
  clickNamedEffectControl,
  recoverAfterNavigation,
  runInventory,
  waitForAuditState,
  waitForDomId,
  keyBannerInPage,
  waitForKeyBanner,
  headerBrandInPage,
  waitForHeaderBrand,
  headerBrandDiagnosis,
  invitePlaqueInPage,
  waitForInvitePlaque,
  invitePlaqueDiagnosis,
  auditClickTabInPage,
  stabilizeKeyBanner,
  profileEvidence,
  probeInPage,
  summarizeDomProbe,
  classifyControl,
  summarizeInventory,
  parseChannelLatest,
  artifactVerdict,
  hashFile,
  freshProfileDir,
  deadlineMsFromEnv,
  withTimeout,
  writeProgress,
  cleanupProfile,
  killApp,
  closeApp,
  launchApp,
  attachAppOutput,
  appendAppLog,
  pickFreePort,
  isAppPageUrl,
  waitCdpEndpoint,
  waitFirstWindow,
  waitForExit,
  killProcessTree,
  listAsarEntries,
  asarTargetFromUrl,
  collectLoadFailureEvidence,
  writeLoadFailureEvidence,
  attachLoadFailureWatch,
  checkPageLoaded,
  readProgressStage,
  writeFailedProgress,
};
