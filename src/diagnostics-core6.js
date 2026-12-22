// biome-ignore-all format: уплотнённый модуль, тесты сверяют проводку дословно.
// diagnostics-core6.js — проверки wg-api…ui самодиагностики (распил diagnostics.js, порция 4): порядок/статусы прежние, unknown не ok.
const Pr228 = require('./pr228.js'); // ПР 2.2.8: health приёмника, снимки
const ReportGuard = require('./report-guard230.js'); // 2.3.0 пакет 2: вердикт UI
const DiagCore2 = require('./diagnostics-core2.js'); // распил порция 1: вердикты сети
const { fetchFailReason } = DiagCore2;
const DiagCore7 = require('./diagnostics-core7.js'); // KL: ≤600 строк
const { cleanDetail, safeErrMessage } = DiagCore7;
const { trialLicenceVerdict } = require('./diag-sections230.js'); // CG05-230
async function runChecksWgToUi(ctx) {
  const { d, now, reusedCheck, fetchText, timed } = ctx;
  // DH2249-AM03: синхронные dep — через бюджет родителя, если дан.
  const syncDep = async (fn, label) =>
    typeof ctx.runSyncDep === 'function' ? (await ctx.runSyncDep(fn, label)).value : fn();
  // KL09-230: бросающий push не abort-ит остальные проверки.
  const rawPush = ctx.push;
  const push = (id, status, detail) => {
    try {
      rawPush(id, status, detail);
    } catch (e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    }
  };
  // 1. Wargaming API: ключ + доступность. Свежий успешный refresh (< 10 мин) засчитывается без лишнего запроса к WG.
  try {
    if (reusedCheck('wg-api')) {
    } else if (d.apiKeyFormat === 'bad') {
      // Формат ключа битый (не 32 hex) — fail локально, без запроса к WG и без значения ключа в тексте.
      push(
        'wg-api',
        'fail',
        'Ключ Wargaming не той формы: application_id — 32 шестнадцатеричных символа без пробелов.',
      );
    } else if (!d.hasApiKey && d.keyDecryptFailed === true) {
      push('wg-api', 'warn', 'Ключ Wargaming введён, но не расшифровался на этом ПК — введите его заново в настройках; показаны сохранённые данные.'); /* П22KEY232 */
    } else if (!d.hasApiKey && !(d.lastRefresh && d.lastRefresh.ok === true && d.lastRefresh.at && Date.now() - new Date(d.lastRefresh.at).getTime() < 10 * 60 * 1000)) {
      push('wg-api', 'warn', 'Ключ Wargaming не введён — живая статистика недоступна, показаны сохранённые данные.');
    } else if (d.lastRefresh && d.lastRefresh.ok === true && d.lastRefresh.at) {
      /* DH0106D17-ZLN41 */
      const ageMs = now().getTime() - new Date(d.lastRefresh.at).getTime();
      if (Number.isFinite(ageMs) && ageMs >= 0 && ageMs < 10 * 60 * 1000) {
        push(
          'wg-api',
          'ok',
          'Сервер отвечает — последнее обновление ' +
            new Date(d.lastRefresh.at).toLocaleTimeString('ru-RU') +
            '.',
        );
      } else {
        const kc = await timed(checkKey(d), 12000, 'ключ');
        push('wg-api', kc.status, kc.detail);
      }
    } else {
      const kc = await timed(checkKey(d), 12000, 'ключ');
      push('wg-api', kc.status, kc.detail);
    }
  } catch (e) {
    push('wg-api', 'fail', 'Проверка не выполнилась: ' + safeErrMessage(e));
  }
  // Интернет и приёмник отчётов (ПР п.7): здоровье — GET /health, не GET /report; зелёный только 200/204 + ok!=false.
  try {
    if (reusedCheck('internet')) {
    } else if (d.reportingEnabled === false || !d.reportUrl) {
      // Тумблер выкл: ноль сетевых попыток, включая health-probe и очередь.
      const m = d.reportingEnabled === false ? 'Отправка выключена.' : 'Нет адреса приёмника.';
      push('internet', 'skip', m);
    } else {
      const r = await fetchText(Pr228.receiverHealthUrl(d.reportUrl), 8000);
      const v = Pr228.receiverVerdict(r.status, r.text, r.error);
      push('internet', v.status, v.detail);
    }
  } catch (e) {
    push('internet', 'fail', 'Проверка не выполнилась: ' + safeErrMessage(e));
  }

  // 2. Снимки статистики: статус по истории — snapshotInfo(); живая проверка дополняет, не заменяет.
  try {
    // KL08-230: reusedCheck раньше snapshotInfo — reuse не дёргает deps.
    const reusedSnap = reusedCheck('snapshots');
    const infoRaw =
      !reusedSnap && typeof d.snapshotInfo === 'function'
        ? await syncDep(() => d.snapshotInfo(), 'снимки')
        : null;
    // KW13-230: snapshotInfo — allowlist статуса и чистый detail, verbatim 'green'/3000 символов в проверку не едут.
    const info =
      infoRaw && typeof infoRaw === 'object'
        ? {
            status: ['ok', 'warn', 'fail', 'skip'].includes(infoRaw.status)
              ? infoRaw.status
              : 'warn',
            detail: cleanDetail(infoRaw.detail, 800),
          }
        : null;
    if (reusedSnap) {
    } else if (Pr228.snapshotMismatchDetail(d.accountId, d.accountMismatchId)) {
      push('snapshots', 'warn', Pr228.snapshotMismatchDetail(d.accountId, d.accountMismatchId)); // ПК-230
    } else if (!d.accountId) {
      push('snapshots', 'skip', 'Аккаунт не выбран — снимок не к чему привязать.');
    } else if (!d.snapshotBaseUrl) {
      push(
        'snapshots',
        info ? info.status : 'skip',
        info ? info.detail : 'Адрес снимков не настроен.',
      );
    } else {
      const r = await fetchText(
        String(d.snapshotBaseUrl).replace(/\/?$/, '/') +
          encodeURIComponent(String(d.accountId)) +
          '.json',
        8000,
      );
      if (r?.ok !== true) {
        /* DH0106D17-ZLN41 класс строковых флагов */
        const reason =
          Pr228.snapshotFailDetail(r.status, d.accountId) ||
          'Не удалось загрузить снимок с сервера (' +
            fetchFailReason(r) +
            ') — периоды считаются по локальным данным.';
        if (r.status === 404) {
          // П22SNAP232: серверный снимок есть только для заранее настроенных
          // аккаунтов; 404 ожидаем и не держит предупреждение — статус даёт
          // локальная история поименно.
          // D3: причина честная (HTTP 404 в detail); без локальной истории
          // warn — зелёный только по доказанному info, не по самому 404.
          push('snapshots', info ? info.status : 'warn', (info ? info.detail + ' ' : '') + 'Серверный снимок для этого аккаунта не публикуется — ' + reason);
        } else if (info && info.status === 'ok') {
          push('snapshots', 'ok', info.detail + ' ' + reason);
        } else {
          push('snapshots', 'warn', (info ? info.detail + ' ' : '') + reason);
        }
      } else {
        let updatedAt = null;
        let fileAccountId = null;
        try {
          const j = JSON.parse(r.text);
          updatedAt = j.updated_at || j.updatedAt || null;
          fileAccountId = j.account_id != null ? j.account_id : j.accountId;
        } catch (_e) {
          /* не JSON — честно ниже */ if (globalThis.__blitzNoteSwallowed)
            globalThis.__blitzNoteSwallowed(_e);
        }
        // DH0106D17-ZLN42: ID сравниваются канонической десятичной
        // строкой — Number() склеивает соседние большие ID и массивы.
        const canonId230 = (v) =>
          typeof v === 'number' && Number.isSafeInteger(v) && v >= 0
            ? String(v)
            : typeof v === 'string' && /^\d+$/.test(v.trim())
              ? v.trim().replace(/^0+(?=\d)/, '')
              : null;
        if (fileAccountId != null && canonId230(fileAccountId) !== canonId230(d.accountId)) {
          // KW14-230: ID с сервера — только цифры, newline не инжектит строку.
          const safeId = (v) => (/^\d{1,20}$/.test(String(v).trim()) ? String(v).trim() : 'скрыт');
          push(
            'snapshots',
            'warn',
            (info ? info.detail + ' ' : '') +
              'Серверный снимок принадлежит другому аккаунту (ID ' +
              safeId(fileAccountId) +
              ' вместо ' +
              safeId(d.accountId) +
              ') — не используется, периоды по локальным данным.',
          );
        } else if (!updatedAt) {
          push(
            'snapshots',
            info && info.status === 'ok' ? 'ok' : 'warn',
            (info ? info.detail + ' ' : '') + 'Серверный снимок загружен, но без даты обновления.',
          );
        } else if (
          typeof updatedAt !== 'string' ||
          !Number.isFinite(new Date(updatedAt).getTime())
        ) {
          // KL04-230: битая дата названа прямо, без Invalid Date/«устарел».
          push(
            'snapshots',
            'warn',
            (info ? info.detail + ' ' : '') +
              'Серверный снимок без корректной даты обновления — свежесть неизвестна, периоды по локальным данным.',
          );
        } else if (new Date(updatedAt).getTime() > now().getTime() + 86400000) {
          push(
            'snapshots',
            'warn',
            (info ? info.detail + ' ' : '') +
              'Дата серверного снимка в будущем — свежесть неизвестна, периоды по локальным данным.',
          );
        } else {
          const ageH = (now().getTime() - new Date(updatedAt).getTime()) / 3600000;
          const fresh = Number.isFinite(ageH) && ageH >= 0 && ageH < 48;
          if (info) {
            push(
              'snapshots',
              info.status,
              info.detail +
                (fresh
                  ? ' Серверный снимок свежий — от ' +
                    new Date(updatedAt).toLocaleString('ru-RU') +
                    '.'
                  : ' Серверный снимок устарел — от ' +
                    new Date(updatedAt).toLocaleString('ru-RU') +
                    '; периоды опираются на локальную историю.'),
            );
          } else if (fresh) {
            push(
              'snapshots',
              'ok',
              'Снимок свежий — от ' + new Date(updatedAt).toLocaleString('ru-RU') + '.',
            );
          } else {
            push(
              'snapshots',
              'warn',
              'Снимок устарел — от ' +
                new Date(updatedAt).toLocaleString('ru-RU') +
                '. Периоды 7/30 дней считаются по старым данным.',
            );
          }
        }
      }
    }
  } catch (e) {
    push('snapshots', 'fail', 'Проверка не выполнилась: ' + safeErrMessage(e));
  }

  // 3. Локальный кэш (store.json).
  try {
    const st =
      typeof d.cacheStat === 'function'
        ? (await syncDep(() => d.cacheStat(), 'кэш')) || { exists: false, mtimeMs: null }
        : { exists: false, mtimeMs: null };
    // EU21-230: exists/mtime walidowane — garbage mtime to nie ok/Invalid Date.
    if (st?.exists !== true)
      push('cache', 'warn', 'Локальный кэш не найден — данные загрузятся заново.');
    else if (
      st.mtimeMs != null &&
      !(
        typeof st.mtimeMs === 'number' &&
        Number.isFinite(st.mtimeMs) &&
        st.mtimeMs >= Date.UTC(2020, 0, 1) &&
        st.mtimeMs <= now().getTime() + 86400000
      )
    )
      // GM13: mtime 1970/2999 — не «обновлён», а битое время кэша.
      push('cache', 'warn', 'Локальный кэш на месте, но время обновления неправдоподобно.');
    else
      push(
        'cache',
        'ok',
        'Локальный кэш на месте' +
          (st.mtimeMs ? ' — обновлён ' + new Date(st.mtimeMs).toLocaleString('ru-RU') + '.' : '.'),
      );
  } catch (e) {
    push('cache', 'fail', 'Проверка не выполнилась: ' + safeErrMessage(e));
  }

  // 4. Канал обновлений: файл канала пользователя (beta.yml у бета,
  // П28LK28-LN02) — проверка вынесена в diagnostics-core2 (≤600).
  try {
    if (!reusedCheck('update-channel'))
      await DiagCore2.updateChannelCheck(d, fetchText, push, DiagCore7.updateChannelBodyVerdict);
  } catch (e) {
    push('update-channel', 'fail', 'Проверка не выполнилась: ' + safeErrMessage(e));
  }

  // 5. Лицензия и пробный период.
  try {
    const lic =
      typeof d.licenseState === 'function'
        ? await syncDep(() => d.licenseState(), 'лицензия')
        : null;
    if (!lic || typeof lic !== 'object') push('licence', 'skip', 'Состояние лицензии неизвестно.');
    else if (
      lic.revoked === true ||
      (typeof lic.revokedCheck === 'string' && lic.revokedCheck.trim().toLowerCase() === 'revoked')
    )
      // GM11: онлайн-проверка сказала «отозван» — не ok.
      push('licence', 'fail', Pr228.LICENSE_REVOKE_MESSAGE); // ПК-230: честный ввод текущего ключа
    else if (lic.activated === true) {
      // ПР п.18: время последней онлайн-проверки и остаток офлайн-grace.
      const checkedAt = lic.lastOnlineCheckAt ? new Date(lic.lastOnlineCheckAt) : null;
      // KL05-230: проверка «из будущего» и неизвестный revokedCheck — warn.
      const checkedFuture =
        checkedAt &&
        !Number.isNaN(checkedAt.getTime()) &&
        checkedAt.getTime() > now().getTime() + 300000;
      const revokedNorm =
        typeof lic.revokedCheck === 'string'
          ? lic.revokedCheck.trim().toLowerCase()
          : lic.revokedCheck;
      const revokedUnknown =
        revokedNorm != null &&
        !['revoked', 'unavailable', 'ok', 'active', 'valid'].includes(revokedNorm);
      const checkedOk = checkedAt && !Number.isNaN(checkedAt.getTime()) && !checkedFuture;
      const checkedStale = checkedOk && now().getTime() - checkedAt.getTime() > 30 * 24 * 3600000; // DH1406-IB06
      const checked = checkedOk
        ? ' Последняя онлайн-проверка ключа: ' +
          checkedAt.toLocaleString('ru-RU') +
          ' (проверка каждые 5 минут).'
        : lic.lastOnlineCheckAt
          ? ' Дата последней онлайн-проверки ключа повреждена.'
          : ' Онлайн-проверка ключа ещё не выполнялась.';
      const checkedText = checkedStale
        ? checked + ' Проверка ключа устарела — актуальность PRO давно не доказана.'
        : checked;
      const graceAt = lic.offlineGraceUntil ? new Date(lic.offlineGraceUntil) : null;
      const gracePast =
        graceAt && !Number.isNaN(graceAt.getTime()) && graceAt.getTime() <= now().getTime();
      const grace =
        graceAt && !Number.isNaN(graceAt.getTime()) && revokedNorm === 'unavailable'
          ? gracePast
            ? ' Сети нет: офлайн-доступ истёк ' + graceAt.toLocaleString('ru-RU') + '.'
            : ' Сети нет: PRO держит офлайн-доступ до ' + graceAt.toLocaleString('ru-RU') + '.'
          : '';
      push(
        'licence',
        revokedNorm === 'unavailable' ||
          revokedUnknown ||
          checkedStale ||
          (lic.lastOnlineCheckAt && !checkedOk)
          ? 'warn'
          : 'ok',
        'PRO активен на этом ПК.' + checkedText + grace,
      );
    } else if (trialLicenceVerdict(lic)) {
      // CG05-230: trialState/keyExpired различаются в trialLicenceVerdict.
      const v = trialLicenceVerdict(lic);
      push('licence', v[0], v[1]);
    }
    // EU21-230: trialDaysLeft ujemny/garbage to nie ok z '-5 dni'.
    else if (
      lic.trialDaysLeft != null &&
      !(
        typeof lic.trialDaysLeft === 'number' &&
        Number.isInteger(lic.trialDaysLeft) &&
        lic.trialDaysLeft >= 0 &&
        lic.trialDaysLeft <= 3660
      )
    )
      push('licence', 'warn', 'Пробный режим — остаток дней неизвестен.');
    else if (lic.trialDaysLeft == null)
      // GM12: состояние триала неизвестно — не ok с «— дн.».
      push('licence', 'warn', 'Состояние пробного периода неизвестно.');
    else
      push(
        'licence',
        'ok',
        'Пробный режим — осталось ' +
          (typeof lic.trialRemainingText === 'string' &&
          /^(?:—|0 дней|меньше часа|\d{1,3} (?:день|дня|дней|час|часа|часов))$/.test(
            lic.trialRemainingText,
          )
            ? lic.trialRemainingText /* DH2334D16-ZKM04 только формат formatDaysLeft; DH1529D16-ZET08 часы, не ceil-дни */
            : lic.trialDaysLeft + ' дн.') +
          ' полного доступа.',
      );
  } catch (e) {
    push('licence', 'fail', 'Проверка не выполнилась: ' + safeErrMessage(e));
  }

  // 6. Офлайн-файлы (иконки, данные, фоны — без них приложение слепнет).
  try {
    const filesRaw = Array.isArray(d.offlineFiles) ? d.offlineFiles : [];
    // KW16-230: null/битая запись списка — warn о повреждении, а не TypeError-fail всей проверки.
    const files = filesRaw.filter(
      (f) => f && typeof f === 'object' && typeof f.path === 'string' && f.path,
    );
    const invalidFiles = filesRaw.length - files.length;
    if (!filesRaw.length) {
      push('offline-assets', 'skip', 'Список офлайн-файлов не задан.');
    } else if (!files.length) {
      push('offline-assets', 'warn', 'Список офлайн-файлов повреждён — проверить не удалось.');
    } else {
      // HG06-230: пустой файл/каталог — как отсутствующий (core7).
      const missing = files
        .filter((f) => DiagCore7.offlineAssetBad(f.path, d))
        // KL07b-230: label с newline — подделка строки, печатаем путь.
        .map((f) =>
          cleanDetail(
            typeof f.label === 'string' && f.label && !/[\r\n]/.test(f.label) ? f.label : f.path,
            120,
          ),
        )
        .slice(0, 10);
      const invalidNote = invalidFiles
        ? ' Повреждённых записей в списке: ' + invalidFiles + '.'
        : '';
      if (!missing.length && !invalidFiles)
        push('offline-assets', 'ok', 'Офлайн-файлы на месте (' + files.length + ').');
      else if (missing.length === files.length)
        push(
          'offline-assets',
          'fail',
          'Офлайн-файлы не найдены или пусты: ' + missing.join(', ') + '.' + invalidNote,
        );
      else if (!missing.length)
        push(
          'offline-assets',
          'warn',
          'Офлайн-файлы на месте (' + files.length + ').' + invalidNote,
        );
      else
        push(
          'offline-assets',
          'warn',
          'Не хватает или пустых офлайн-файлов: ' + missing.join(', ') + '.' + invalidNote,
        );
    }
  } catch (e) {
    push('offline-assets', 'fail', 'Проверка не выполнилась: ' + safeErrMessage(e));
  }

  // 6б. Целостность файлов: сверка с подписанным манифестом; ручной запуск считает заново, авто — кэш 10 минут.
  try {
    if (reusedCheck('integrity')) {
    } else if (typeof d.integrityCheck !== 'function') {
      push('integrity', 'skip', 'Проверка целостности недоступна.');
    } else {
      const r = await timed(d.integrityCheck(), 150000, 'целостность');
      if (!r || typeof r !== 'object') {
        push('integrity', 'skip', 'Проверка целостности ещё не выполнялась.');
      } else {
        push(
          'integrity',
          ['ok', 'warn', 'fail', 'skip'].includes(r.status) ? r.status : 'warn',
          cleanDetail(r.detail || '', 600), // KL07-230
        );
      }
    }
  } catch (e) {
    push('integrity', 'fail', 'Проверка не выполнилась: ' + safeErrMessage(e));
  }

  // 7. Виджет.
  try {
    const w =
      typeof d.widgetState === 'function' ? await syncDep(() => d.widgetState(), 'виджет') : null;
    if (!w) push('widget', 'skip', 'Состояние виджета неизвестно.');
    else if (
      w.enabled !== true &&
      w.autoShow === true &&
      w.autoDetect === true &&
      w.gameRunning !== true
    )
      // ПР п.13: авто-виджет включён, просто игра ещё не запущена — честно называем, какой процесс ждём, а не «не включён».
      push(
        'widget',
        'skip',
        'Виджет включится сам при запуске игры: ждём процесс ' +
          // KL06-230: строка вместо массива имён — дефолт, не TypeError.
          (Array.isArray(w.gameProcessNames) &&
          w.gameProcessNames.some((n) => typeof n === 'string' && n.trim())
            ? w.gameProcessNames
                .filter((n) => typeof n === 'string' && n.trim())
                .slice(0, 5)
                .map((n) => cleanDetail(n, 60))
            : ['wotblitz.exe']
          ).join(' / ') +
          '. Сейчас игра не запущена.',
      );
    else if (w.enabled !== true && w.autoShow === true && w.autoDetect !== true)
      push(
        'widget',
        'warn',
        'Авто-показ виджета включён, но автодетект игры выключен — виджет сам при игре не включится. Включите автодетект в настройках виджета.',
      );
    // EU21-230: enabled:'false' to nie wlaczony widget.
    else if (w.enabled !== true) push('widget', 'skip', 'Виджет не включён.');
    else if (w.gaveUp)
      // 2.2.7 (пакет 1): лимит автоматических перезапусков исчерпан — честное предупреждение с причиной, а не молчание.
      push(
        'widget',
        'warn',
        'Виджет падал повторно (' +
          cleanDetail(w.lastReason || 'причина неизвестна', 300) + // DH1406-IB07
          '), автоматический перезапуск остановлен после ' +
          (w.restarts || 0) +
          ' попыток — сверните и разверните виджет.',
      );
    else if (
      w.alive === true &&
      ((w.clicks &&
        (!Number.isInteger(w.clicks.lost) ||
          w.clicks.lost < 0 ||
          // KL06b-230: recovered=-5/дробный — повреждённый счётчик.
          (w.clicks.recovered != null &&
            (!Number.isInteger(w.clicks.recovered) || w.clicks.recovered < 0)))) ||
        (w.restarts != null && (!Number.isInteger(w.restarts) || w.restarts < 0)))
    )
      push('widget', 'warn', 'Окно виджета живо, но счётчики виджета повреждены.');
    else if (w.alive === true && w.clicks && w.clicks.lost > 0)
      push(
        'widget',
        'warn',
        'Окно виджета живо, но кликов по кнопкам без реакции: ' +
          w.clicks.lost +
          (w.clicks.recovered ? '; спасено самовосстановлением: ' + w.clicks.recovered : '') +
          '. Если кнопки не реагируют снова — пришлите отчёт из этой вкладки.',
      );
    else if (w.alive === true)
      push(
        'widget',
        'ok',
        'Окно виджета живо.' +
          (w.restarts ? ' Перезапусков после сбоев: ' + w.restarts + '.' : '') +
          (w.clicks?.recovered
            ? ' Кликов кнопок спасено самовосстановлением: ' + w.clicks.recovered + '.'
            : ''),
      );
    else
      push('widget', 'warn', 'Окно виджета не отвечает — попробуйте свернуть и развернуть виджет.');
  } catch (e) {
    push('widget', 'fail', 'Проверка не выполнилась: ' + safeErrMessage(e));
  }

  // 7б. Попап после боя и трей (2.3.0 пакет 1). deps.popupTrayState() -> {popupEnabled, popupAlive, trayAlive}; окно попапа создаётся по
  // требованию, поэтому main отдаёт popupAlive=true и когда окна ещё не было (отсутствие — не поломка), false — только мёртвое окно.
  try {
    const p =
      typeof d.popupTrayState === 'function'
        ? await syncDep(() => d.popupTrayState(), 'попап/трей')
        : null;
    if (!p || typeof p !== 'object') {
      push('popup-tray', 'skip', 'Состояние попапа и трея неизвестно.');
    } else if (p.trayAlive !== true) {
      push(
        'popup-tray',
        'warn',
        'Иконка в трее не отвечает — приложение может быть не видно в трее.',
      );
    } else if (p.popupEnabled === true && p.popupAlive !== true) {
      push('popup-tray', 'warn', 'Окно попапа после боя не отвечает, трей жив.');
    } else if (p.popupEnabled !== true) {
      push('popup-tray', 'skip', 'Попап после боя выключен, трей жив.');
    } else {
      push('popup-tray', 'ok', 'Попап после боя и трей живы.');
    }
  } catch (e) {
    push('popup-tray', 'fail', 'Проверка не выполнилась: ' + safeErrMessage(e));
  }

  // Кнопки и вкладки: самопроверка рендерера через window.__blitzUiSelfCheck перечисляет кнопки внутри вкладок настроек и живость делегированного обработчика; вердикт —
  // ReportGuard.uiCheckVerdict (мёртвая кнопка = fail с именем, непроверенная = warn). Окно не готово — пропуск.
  try {
    if (typeof d.uiSelfCheck !== 'function') {
      push('ui', 'skip', 'Самопроверка интерфейса недоступна.');
    } else {
      const u = await timed(d.uiSelfCheck(), 10000, 'интерфейс');
      const v = ReportGuard.uiCheckVerdict(u);
      push('ui', v.status, v.detail);
    }
  } catch (e) {
    push('ui', 'fail', 'Проверка не выполнилась: ' + safeErrMessage(e));
  }
}

async function checkKey(d) {
  // Возвращает {status, detail}: 'ok' — ключ принят, 'fail' — нет.
  if (!d || typeof d !== 'object' || typeof d.checkApiKey !== 'function')
    return { status: 'warn', detail: 'Проверка ключа недоступна.' };
  const r = await d.checkApiKey();
  // KW15-230: message — scrub + одна строка + кап.
  let rawMessage;
  let rawOk;
  try {
    rawMessage = r?.message;
    rawOk = r?.ok;
  } catch {
    rawMessage = null;
    rawOk = null;
  }
  const detail = cleanDetail(rawMessage || '', 500);
  // EU20-230: ok:'false' (string) to nie zielone wg-api.
  if (rawOk === true)
    return {
      status: 'ok',
      detail: detail || 'Ключ действителен — сервер принял application_id.',
    };
  return { status: 'fail', detail: detail || 'Ключ неверный или сервер не отвечает.' };
}

module.exports = {
  runChecksWgToUi,
  checkKey,
};
