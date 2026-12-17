// Blitz Stats 2.3.0 — экраны диагностики и лицензии (ППЕРФ230).
// Вынесено из inline renderer/index.html дословно (inline-ратчет С13:
// потолок байт, новый код — внешним модулем под biome). Глобалы
// (S, escHtml, diagRowHtml и др.) читаются в момент вызова из inline.

window.diagnosticsHtml = function diagnosticsHtml() {
  const d = S.diagnostics || {};
  const checks = Array.isArray(d.checks) ? d.checks.slice() : [];
  // ПАW1-230: локальная проверка скорости открытия (perf230) — в общий список.
  try {
    if (__perf230 && typeof Perf230 !== 'undefined')
      checks.push(Perf230.diagnosticsCheck(__perf230.summary()));
  } catch (e) {
    noteSwallowedError(e);
  }
  // Пакет 2: честная подпись статуса и действие по проблеме — в diagRowHtml.
  const anomalyIds = diagAnomalyIds(checks);
  const rows = checks.length
    ? checks
        .map((c, i) => diagRowHtml(c, anomalyIds, i === 0))
        .join('') /* ПDH1439IP04: roving — одна Tab-остановка */
    : '<div class="hint">Проверка ещё не выполнялась — нажмите «Проверить сейчас».</div>';
  // ПА 2.2.8: триаж — класс проблемы, причина и следующий шаг вместо
  // сырой ошибки; самовосстановления и безопасный режим — честно здесь же.
  const tri = d.triage && Array.isArray(d.triage.incidents) ? d.triage.incidents : [];
  const triHtml = tri.length
    ? `<div class="card" style="margin-top:10px;padding:10px 12px"><h2 class="lab">Что случилось и что делать</h2>${tri.map((x) => `<div style="margin-top:6px"><b>${escHtml(x.title || '')}</b><div class="hint" style="margin-top:2px">${escHtml(x.cause || '')}</div><div style="margin-top:2px">${escHtml(x.nextStep || '')}</div><div class="hint" style="margin-top:2px">Приложение само: ${escHtml(x.autoAction || '')}</div></div>`).join('')}</div>`
    : '';
  // 2.3.0 ИИ-мониторинг: кластеры ошибок по тяжести (причина+действие,
  // не сырой лог) и статус целостности файлов.
  const mon = d.monitoring && typeof d.monitoring === 'object' ? d.monitoring : null;
  const monClusters = mon && Array.isArray(mon.clusters) ? mon.clusters.slice(0, 5) : [];
  const monHtml =
    mon && (monClusters.length || (mon.integrity && mon.integrity.state !== 'ok'))
      ? `<div class="card" style="margin-top:10px;padding:10px 12px"><h2 class="lab">Мониторинг ошибок</h2>${mon.integrity && mon.integrity.state !== 'ok' ? `<div style="margin-top:6px"><b>Целостность файлов:</b> ${escHtml(mon.integrity.detail || '')} <span class="hint">${escHtml(mon.integrity.action || '')}</span></div>` : ''}${monClusters.map((c) => `<div style="margin-top:6px"><b>${escHtml(c.title || 'Ошибка')}</b> <span class="hint">· повторов: ${fmt(c.count)} · тяжесть: ${escHtml(c.severity || '')}</span><div class="hint" style="margin-top:2px">${escHtml(c.cause || '')}</div><div style="margin-top:2px">${escHtml(c.action || '')}</div></div>`).join('')}</div>`
      : '';
  const updAttempt =
    S.updateAttempt && typeof S.updateAttempt === 'object' ? S.updateAttempt : null;
  const updAttemptHtml = updAttempt
    ? `<div class="card" style="margin-top:10px;padding:10px 12px"><h2 class="lab">${escHtml(updAttempt.title || 'Журнал попытки обновления')}</h2><div style="margin-top:6px">${escHtml(updAttempt.summary || '')}</div><div class="hint" style="margin-top:4px">Загрузка: ${escHtml(updAttempt.modeLabel || '—')} · установка: ${escHtml(updAttempt.installKindLabel || 'не доказано')} · итог: ${escHtml(updAttempt.outcomeLabel || 'не доказано')}${updAttempt.percent != null ? ' · скачано ' + escHtml(String(updAttempt.percent)) + '%' : ''}</div><div class="hint" style="margin-top:4px">${escHtml(updAttempt.installerPercentText || '')}</div><div tabindex="0" role="region" aria-label="Этапы попытки обновления" style="max-height:calc(220px / var(--ui-zoom,1));overflow-y:auto;margin-top:8px;overscroll-behavior:contain"><div role="list">${(Array.isArray(updAttempt.timeline) ? updAttempt.timeline : []).map((event) => `<div class="hint" role="listitem" style="margin-top:4px">${escHtml(fmtDateTime(event.at))} — <b>${escHtml(event.label || event.phase || '')}</b>${event.percent != null ? ' · ' + escHtml(String(event.percent)) + '%' : ''}${event.detail ? ' · ' + escHtml(event.detail) : ''}${event.errorCode ? ' · код: ' + escHtml(event.errorCode) : ''}</div>`).join('')}</div></div><div style="margin-top:8px"><b>Что сделать:</b> ${escHtml(updAttempt.repairText || '')}</div></div>`
    : '<div class="hint" style="margin-top:8px">Попыток обновления ещё не было.</div>';
  const osRegHtml =
    d.protocolRegistered === false ||
    d.protocolRegistered === 'other-copy' ||
    d.jumpListOk === false
      ? `<div class="hint" style="margin-top:8px">${d.protocolRegistered === false ? '⚠ Ссылки blitz-stats:// не зарегистрированы: Windows отказала в регистрации протокола, ссылки не откроют приложение. Что сделать: переустановите Blitz Stats или выберите его обработчиком протокола в параметрах Windows (Приложения по умолчанию).<br>' : ''}${d.protocolRegistered === 'other-copy' ? 'Ссылки blitz-stats:// открывает другая установленная копия Blitz Stats или выбранный вами обработчик — эта копия регистрацию не перехватывает.<br>' : ''}${d.jumpListOk === false ? '⚠ Задачи «Сессия»/«Виджет» на панели задач Windows не приняла (список переходов отклонён) — открепите и закрепите ярлык приложения заново.' : ''}</div>`
      : d.protocolRegistered === true
        ? '<div class="hint" style="margin-top:8px">Ссылки blitz-stats:// зарегистрированы на эту копию приложения.</div>'
        : '';
  const recHtml =
    Array.isArray(d.recoveryNotices) && d.recoveryNotices.length
      ? `<div class="hint" style="margin-top:8px">${d.recoveryNotices.map((x) => '✓ ' + escHtml(x)).join('<br>')}</div>`
      : '';
  const safeHtml =
    d.safeMode && d.safeMode.active
      ? `<div class="hint" style="margin-top:8px">⚠ ${escHtml(d.safeMode.userText || '')}</div>`
      : '';
  const expl = d.explanation && d.explanation.explanation ? d.explanation : null;
  const explHtml = expl
    ? `<div class="card" style="margin-top:10px;padding:10px 12px">
    <div class="lab">Объяснение диагноза ${expl.source === 'local' ? '· локально по правилам' : expl.source === 'cache' ? '· из кэша' : '· ИИ-шлюз'}</div>
    ${expl.note ? `<div class="hint" style="margin-top:4px">${escHtml(expl.note)}</div>` : ''}
    <div style="margin-top:6px">${escHtml(expl.explanation.summary || '')}</div>
    ${(expl.explanation.likelyCauses || []).length ? `<div class="hint" style="margin-top:8px"><b>Вероятные причины:</b></div><ul style="margin:4px 0 0 18px;padding:0">${expl.explanation.likelyCauses.map((x) => `<li>${escHtml(x)}</li>`).join('')}</ul>` : ''}
    ${(expl.explanation.steps || []).length ? `<div class="hint" style="margin-top:8px"><b>Что сделать:</b></div><ol style="margin:4px 0 0 18px;padding:0">${expl.explanation.steps.map((x) => `<li>${escHtml(x)}</li>`).join('')}</ol>` : ''}
    ${expl.problems && Array.isArray(expl.problems.items) && expl.problems.items.length ? `<div class="hint" style="margin-top:8px"><b>По каждой проблеме (${escHtml(expl.problems.label || '')}):</b></div>${expl.problems.items.map((i) => `<div style="margin-top:6px"><b>${escHtml(i.title)}</b><div class="hint" style="margin-top:2px">Причина: ${escHtml(i.cause)}</div><div style="margin-top:2px">Что сделать: ${escHtml(i.action)}</div></div>`).join('')}` : ''}
    ${expl.problems && Array.isArray(expl.problems.unknowns) && expl.problems.unknowns.length ? `<div class="hint" style="margin-top:8px">Не проверено (не «всё хорошо»): ${expl.problems.unknowns.map((i) => escHtml(i.title)).join(', ')}.</div>` : ''}
  </div>`
    : '';
  return `<div class="card" style="margin-top:14px">
    <div class="lab">Самодиагностика</div>
    <div class="hint" style="margin-top:6px">Приложение само проверяет себя при запуске, каждые 5 минут и после каждого обновления: сервер статистики и ключ, интернет и приёмник отчётов, снимки статистики, кэш, канал обновлений, лицензия, офлайн-файлы, целостность файлов, виджет, кнопки и вкладки, раскладку интерфейса, правильность цифр и аномалии в статистике. <span id="diagLastRun">${d.lastRunAt ? 'Последняя проверка: ' + fmtDateTime(d.lastRunAt) + '.' : 'Проверка ещё не выполнялась.'}</span></div>
    <div id="diagLive"><div id="diagPulse" style="margin-top:10px">${diagPulseHtml(checks)}</div><div id="diagCoverage">${diagCoverageHtml()}</div>
    <div id="diagRows" role="listbox" aria-label="Проверки диагностики" style="margin-top:6px">${rows}</div></div>
    ${updAttemptHtml}${triHtml}${monHtml}${osRegHtml}${recHtml}${safeHtml}${(() => {
      const w = S.wgAccuracy || {};
      // П25CJ-PI01: турниры чужого account_id/региона не показываются.
      if (w.tournaments) {
        const canonRegDiag = (v) => {
          const r = typeof v === 'string' ? v.trim().toLowerCase() : '';
          return r === 'com' ? 'na' : ['eu', 'na', 'asia', 'ru'].includes(r) ? r : null;
        };
        const tourIdsDiag = [
          w.tournaments.accountId,
          w.tournaments.account_id,
          w.tournaments.ownerAccountId,
          w.tournaments.owner_account_id,
        ].filter((v) => v != null && v !== '');
        const tourRegsDiag = [
          w.tournaments.region,
          w.tournaments.ownerRegion,
          w.tournaments.owner_region,
        ].filter((v) => v != null && String(v).trim() !== '');
        const ownIdDiag = S.account
          ? S.account.account_id != null
            ? S.account.account_id
            : S.account.accountId
          : null;
        const ownRegDiag = S.account ? canonRegDiag(S.account.region) : null;
        if (
          !S.account ||
          ownIdDiag == null ||
          !tourIdsDiag.length ||
          tourIdsDiag.some((v) => String(v) !== String(ownIdDiag)) ||
          tourRegsDiag.some(
            (v) => !canonRegDiag(v) || (ownRegDiag && canonRegDiag(v) !== ownRegDiag),
          )
        )
          w.tournaments = null;
      }
      const contra = (w.masteryContradictions || [])
        .map(
          (x) =>
            '<div class="hint">Танк ID ' +
            fmt(x.tankId) +
            ': знак ' +
            fmt(x.mark) +
            ', сырые значения — tanks/stats: ' +
            fmt(x.raw && x.raw.stats) +
            ', достижения: ' +
            fmt(x.raw && x.raw.achievements) +
            '</div>',
        )
        .join('');
      return (
        '<div class="card" style="margin-top:10px;padding:10px 12px"><h2 class="lab">Точность статистики</h2><div class="hint" style="margin-top:4px">' +
        escHtml(w.dataAge ? w.dataAge.label : '') +
        ' · опрос: ' +
        fmt(w.budget ? w.budget.perSec : null) +
        ' запр/сек из лимита ' +
        fmt(w.budget ? w.budget.limitPerSec : null) +
        '</div>' +
        (contra
          ? '<div style="margin-top:6px"><b>Знаки классности: второй источник API отстаёт (знак — по максимуму источников, это не поломка)</b>' +
            contra +
            '</div>'
          : '<div class="hint" style="margin-top:6px">Знаки классности: источники сходятся.</div>') +
        (w.clanStats
          ? '<div class="hint" style="margin-top:6px">Клановые бои отдельно: ' +
            fmt(w.clanStats.battles) +
            ' · винрейт ' +
            pct(w.clanStats.winrate) +
            '</div>' +
            (w.tournaments.teams.length > 50
              ? '<div class="hint">Показаны первые 50 из ' +
                fmt(w.tournaments.teams.length) +
                ' команд.</div>'
              : '')
          : '') +
        (w.missed && w.missed.entries
          ? '<div class="hint" style="margin-top:6px">' +
            escHtml(w.missed.label) +
            ': ' +
            fmt(w.missed.battles) +
            ' · винрейт ' +
            pct(w.missed.winrate) +
            '</div>' +
            (w.tournaments.teams.length > 50
              ? '<div class="hint">Показаны первые 50 из ' +
                fmt(w.tournaments.teams.length) +
                ' команд.</div>'
              : '')
          : '') +
        (w.sessionGuard && !w.sessionGuard.ok
          ? '<div class="hint" style="margin-top:6px">⚠ Счётчики карьеры откатились ниже базы сессии — начните сессию заново.</div>'
          : '') +
        '<div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap"><button class="btn small" id="btnLoadTournaments">Загрузить турниры</button><span class="hint" id="tourMsg" role="status" aria-live="polite">' +
        (w.tournaments
          ? 'Турнирных боёв по командам: ' +
            (w.tournaments.tournamentBattles == null
              ? 'API сумму не назвал — честно «—»'
              : fmt(w.tournaments.tournamentBattles)) +
            (w.tournaments.updatedAt
              ? ' · обновлено ' + escHtml(fmtDateTime(w.tournaments.updatedAt)) // FP06-230: локальная дата, мусор — «—», не slice UTC
              : '')
          : 'Турниры ещё не загружались — данных нет, «—».') +
        '</span>' +
        (w.tournaments && Array.isArray(w.tournaments.teams) && w.tournaments.teams.length
          ? '<div tabindex="0" role="region" aria-label="Турнирные бои по командам: список команд" style="max-height:calc(160px / var(--ui-zoom,1));overflow-y:auto;margin-top:6px;overscroll-behavior:contain">' +
            w.tournaments.teams
              .slice(0, 50)
              .map(
                (t) =>
                  '<div class="hint">' +
                  escHtml(t.name || 'Команда без названия') +
                  ': боёв ' +
                  fmt(t.battles) +
                  ' · побед ' +
                  fmt(t.wins) +
                  '</div>',
              )
              .join('') +
            '</div>' +
            (w.tournaments.teams.length > 50
              ? '<div class="hint">Показаны первые 50 из ' +
                fmt(w.tournaments.teams.length) +
                ' команд.</div>'
              : '')
          : '') +
        '</div></div>'
      );
    })()}
    <div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap;align-items:center"><button class="btn small primary" id="btnDiagRun" aria-busy="${__diagRunUi.phase === 'running' ? 'true' : 'false'}" ${__diagRunUi.phase === 'running' ? 'disabled' : ''}>${__diagRunUi.phase === 'running' ? '<span class="longcheck-spin" aria-hidden="true"></span>Проверяю…' : 'Проверить сейчас'}</button><button class="btn small" id="btnDiagRefresh">Обновить состояние</button><button class="btn small" id="btnDiagExplain">Объясни диагноз</button><button class="btn small" id="btnDiagScreenshot">Снимок окна для диагностики</button><button class="btn small" id="btnOpenErrorLog">Открыть журнал ошибок</button><span class="hint" id="diagMsg">${__diagRunUi.phase === 'running' ? 'Идёт самодиагностика… начало: ' + fmtTimeOfDay(__diagRunUi.startedAt) + ' · прошло: ' + longCheckDurText(__diagRunUi) : __diagRunUi.phase === 'done' ? '✓ Самодиагностика завершена за ' + longCheckDurText(__diagRunUi) + '.' : __diagRunUi.phase === 'error' ? '🔴 Самодиагностика не выполнилась: ' + escHtml(__diagRunUi.error) : ''}</span></div>
    <div id="integrityBlock">${integrityHtml(d)}</div>
    <div class="hint" style="margin-top:6px">«Объясни диагноз» отправляет только очищенный технический пакет без ключей, ника и личных данных. Если ИИ выключен или шлюз недоступен — объяснение соберётся локально по правилам.</div>
    ${explHtml}
    <div class="hint" style="margin-top:6px">Графика: <b>${d.graphics && d.graphics.hwAccelerationDisabled ? 'программный рендер (аппаратное ускорение отключено' + (d.graphics.autoSafeMode ? ' автоматически после серии падений' : '') + ')' : 'аппаратное ускорение включено'}</b>. Переключатель — в Настройки → Остальное.</div>
    <div class="lab" style="margin-top:14px">Отчёты разработчику</div>
    <div class="hint" style="margin-top:6px">Отправка отчётов: <b>${S.settings.errorReporting === true ? 'включена' : 'выключена'}</b> (галочка — во вкладке «Остальное»). ${d.endpointSet ? 'Приёмник отчётов настроен — отчёты уходят разработчику.' : 'Приёмник отчётов пока не настроен — отчёты копятся на этом ПК и уйдут после настройки.'} В очереди сейчас: <b>${fmt(d.queued || 0)}</b>.${(() => {
      const v = d.v230 || {};
      const ob = v.outbox;
      const pv = v.reportPreview;
      const q = v.reportQuality;
      let h = '';
      if (ob)
        h +=
          ' Outbox: ошибок ' +
          fmt(ob.errors) + // П30XM04 группировка тысяч
          ', рабочих ' +
          fmt(ob.work) +
          ', попыток максимум ' +
          fmt(ob.maxAttempts) +
          '.';
      if (pv)
        h +=
          ' Предпросмотр последнего отчёта в очереди: ' +
          (pv.kind === 'work' ? 'рабочий' : 'ошибка') +
          ', версия ' +
          escHtml(pv.version || '—') +
          ', ' +
          fmt(pv.checksTotal) + // П30XM04
          ' ' +
          plural(pv.checksTotal, 'проверка', 'проверки', 'проверок') + // П28OH28
          ' (провалено ' +
          fmt(pv.checksFailed) + // П30XM04
          ')' +
          (pv.truncated ? ' (список в предпросмотре обрезан)' : '') /* DH0814D16-ZF05 */ +
          ', полнота контекста ' +
          pct(pv.completeness) +
          (pv.missing && pv.missing.length
            ? ' (не хватает: ' + pv.missing.map(escHtml).join(', ') + ')'
            : '') +
          ', размер ' +
          fmt(pv.bytes) + // П30XM04
          ' ' +
          plural(pv.bytes, 'байт', 'байта', 'байтов') +
          '.'; // П28OH28
      if (q)
        h +=
          ' Качество отчётов в очереди: средняя полнота ' +
          pct(q.avgCompleteness) +
          ', валидных ' +
          pct(q.validShare) +
          '.';
      const ht = v.health230 && v.health230.historyTrend;
      if (ht) h += ' История здоровья: ' + ht.days + ' дн., подряд ok: ' + ht.streakOkDays + '.';
      const ut = v.health230 && v.health230.unknownTags;
      if (ut && ut.withUnknown)
        h +=
          ' Неизвестных тегов реплеев: ' +
          fmt(ut.totalTags) +
          ' в ' +
          fmt(ut.withUnknown) /* П28JR-KC07 */ +
          ' ' +
          plural(ut.withUnknown, 'бое', 'боях', 'боях') +
          '.';
      return h;
    })()} В отчёт входят: тип, версия, платформа/архитектура, случайный ID отчётов (не отпечаток железа), время, ошибка, самодиагностика с деталями, счётчики, хвост лога и диагностика знаков. Ключ API, лицензионный ключ и почта вычищаются.</div>
    <div class="lab" style="margin-top:14px">Сообщить о проблеме</div>
    <div class="hint" style="margin-top:6px">Нашли ошибку или что-то не работает? Опишите её здесь — отчёт уйдёт разработчику напрямую, без GitHub. Ник и ключи в отчёт не попадают — не вставляйте свой ключ Wargaming в текст.</div>
    <div style="margin-top:8px"><textarea id="inDiagReport" maxlength="2000" rows="3" aria-label="Описание проблемы" placeholder="Что делали, что ожидали, что получилось…" style="width:100%;box-sizing:border-box"></textarea></div>
    <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap;align-items:center"><button class="btn small primary" id="btnDiagSendReport">Отправить отчёт разработчику</button><span class="hint" id="diagReportMsg" role="status" aria-live="polite"></span></div>
    <div id="diagHistory">${diagHistoryHtml(d)}</div>
  </div>`;
};
// ---- License tab (2.1.7) ----

window.licenseHtml = function licenseHtml() {
  const lic = S.license;
  const rc = lic.revokedCheck;
  // ПК1-230: импорт резервной копии доступен всегда — на новом ПК, после
  // деактивации и при истёкшем триале, а не только при активной лицензии.
  const licImportBtn = `<button class="btn small" id="btnLicImport" data-tip="<b>Импорт лицензии</b><br>Восстановить PRO из файла резервной копии .blitz-license.">Импорт лицензии из резервной копии (.blitz-license)</button>`;
  // 2.1.8: 'unavailable' stays SILENT — the key is active, the check just
  // could not reach the channel; an alarming line on a successful
  // activation was the bug. The check retries on the next update check.
  const rcLine = !lic.activated
    ? ''
    : rc === 'pending'
      ? 'Шаг 2/2 — проверяю, не отозван ли ключ у продавца…'
      : rc === 'ok'
        ? '✓ Онлайн-проверка пройдена: ключ не отозван.'
        : rc === 'revoked'
          ? '⚠ Этот ключ аннулирован продавцом.'
          : '';
  // 2.2.7: остаток ключа — из licenseState() (licenseRemaining); старые
  // записи без срока — бессрочные (kind 'perpetual').
  const rem = lic.licenseRemaining || {
    kind: 'perpetual',
    daysLeft: null,
    expiresAt: null,
    dateText: null,
  };
  // П23BN-FT04/FT01: жёсткий статус сохранённого ключа называется своим
  // именем до триальных веток (как в диагностике EL05), а не маскируется
  // под «пробный период ещё не начат» с предложением сжечь триал.
  const hardKeyLines = {
    frozen:
      '<b>Ключ временно заморожен.</b> Pro отключён — напишите продавцу. Пробный период при сохранённом ключе не начнётся и не сгорит.',
    bound_to_other_pc:
      '<b>Ключ привязан к другому ПК.</b> Pro отключён — для переноса деактивируйте ключ на старом ПК кнопкой «Деактивировать» и активируйте здесь; продавцу напишите, только если старый ПК недоступен. Пробный период при сохранённом ключе не начнётся и не сгорит.',
    unknown_key:
      '<b>Сохранённый ключ сервер не знает.</b> Проверьте ключ или напишите продавцу. Пробный период при сохранённом ключе не начнётся и не сгорит.',
    not_active:
      '<b>Ключ сейчас не активен.</b> Pro отключён — напишите продавцу. Пробный период при сохранённом ключе не начнётся и не сгорит.',
    already_revoked:
      '<b>Ключ уже аннулирован продавцом.</b> Pro отключён. Пробный период при сохранённом ключе не начнётся и не сгорит.',
    revoked:
      '<b>Ключ аннулирован продавцом.</b> Pro отключён. Пробный период при сохранённом ключе не начнётся и не сгорит.',
    // DH1634-KP06: тот же словарь жёстких причин, что диагностика.
    bad_key_checksum:
      '<b>Сохранённый ключ с опечаткой.</b> Pro отключён — проверьте ключ. Пробный период при сохранённом ключе не начнётся и не сгорит.',
    unknown_status:
      '<b>Статус ключа на сервере не распознан.</b> Pro отключён — напишите продавцу. Пробный период при сохранённом ключе не начнётся и не сгорит.',
    unknown_plan:
      '<b>Тариф ключа на сервере не распознан.</b> Pro отключён — напишите продавцу. Пробный период при сохранённом ключе не начнётся и не сгорит.',
    resets_exhausted:
      '<b>Бесплатные сбросы привязки закончились.</b> Pro отключён — напишите продавцу. Пробный период при сохранённом ключе не начнётся и не сгорит.',
    email_verification_required:
      '<b>Ключу нужна проверка email.</b> Pro отключён — подтвердите почту. Пробный период при сохранённом ключе не начнётся и не сгорит.',
    // П25DH-RS04: словарь жёстких причин как ядро (OS04) — деактивация
    // и истёкший триал не предлагают старт триала при сохранённом ключе.
    deactivated:
      '<b>Ключ деактивирован на этом ПК.</b> Pro отключён — активируйте тот же ключ заново или введите другой. Пробный период при сохранённом ключе не начнётся и не сгорит.',
    already_deactivated:
      '<b>Ключ уже деактивирован.</b> Pro отключён — активируйте тот же ключ заново или введите другой. Пробный период при сохранённом ключе не начнётся и не сгорит.',
    trial_expired:
      '<b>Пробный период закончился.</b> Pro отключён до активации ключом. Пробный период при сохранённом ключе не начнётся и не сгорит.',
  };
  // П23CM-HL02: rc — внешний ключ; прототипные ключи не дают функцию в HTML.
  const hardKeyLine = Object.hasOwn(hardKeyLines, rc) ? hardKeyLines[rc] : null;
  const statusLine =
    lic.activated && hardKeyLine
      ? hardKeyLine // ПDA1046D15-YP09: заморозка/привязка при activated не маскируется чистым PRO
      : lic.activated
        ? rem.kind === 'perpetual'
          ? `<b>Активировано ${S.license.activated ? '<span class="pro-badge">PRO</span>' : '<span class="free-badge">FREE</span>'}</b> — полный доступ без срока действия на этом ПК (онлайн-проверка нужна, если офлайн дольше 14 дней).`
          : rem.kind === 'expires_today'
            ? `<b>Активировано ${S.license.activated ? '<span class="pro-badge">PRO</span>' : '<span class="free-badge">FREE</span>'}</b> — полный доступ на этом ПК. <b>Истекает сегодня</b> (${rem.dateText}).`
            : rem.kind === 'unknown'
              ? // CG08-230: битый срок — честное «неизвестно», не «null дн.».
                `<b>Активировано ${S.license.activated ? '<span class="pro-badge">PRO</span>' : '<span class="free-badge">FREE</span>'}</b> — полный доступ на этом ПК. Срок ключа: <b>неизвестно</b> (запись срока повреждена) — проверьте ключ онлайн или напишите продавцу.`
              : `<b>Активировано ${S.license.activated ? '<span class="pro-badge">PRO</span>' : '<span class="free-badge">FREE</span>'}</b> — полный доступ на этом ПК. Осталось: <b>${rem.daysLeft} дн.</b> (до ${rem.dateText}).`
        : lic.keyExpired
          ? rem.dateText && rem.dateText !== '—'
            ? `<b>Срок действия ключа истёк.</b> Ключ действовал до ${rem.dateText}. Для продления купите новый ключ. Пробный период при сохранённом ключе не начнётся и не сгорит.`
            : // ПDA1046D15-YP03: битый срок — честно, без «действовал до null/—».
              '<b>Срок действия ключа истёк или запись срока повреждена.</b> Для продления купите новый ключ или напишите продавцу. Пробный период при сохранённом ключе не начнётся и не сгорит.'
          : lic.hwidMismatch
            ? // ПDH0929-WX01 (фронт GU): локальная привязка 2-из-3 не совпала —
              // причина названа своим именем, а не общим «решите вопрос выше».
              '<b>Сохранённый ключ привязан к другому ПК.</b> Pro отключён: привязка по железу не совпадает с этим ПК. Для переноса деактивируйте ключ на старом ПК и активируйте здесь; если старый ПК недоступен — напишите продавцу. Пробный период при сохранённом ключе не начнётся и не сгорит.'
            : lic.hwidPending
              ? // ПDH0929-WX02 (фронт GU): ожидание определения ПК — не чужой ключ,
                // живой ключ из-за этого деактивировать не надо.
                '<b>Проверка этого ПК ещё не завершена:</b> отпечаток ПК определяется или прочитался частично, Pro закрыт до сверки привязки. Подождите немного или перезапустите приложение; ключ не деактивируйте — это не значит, что он чужой. Пробный период при сохранённом ключе не начнётся и не сгорит.'
              : hardKeyLine
                ? hardKeyLine // revokedCheck: frozen/bound_to_other_pc/unknown_key/not_active — своим именем (П23BN-FT04)
                : lic.keySaved
                  ? // ПDA1046D15-YP02: сохранённый ключ раньше триальных веток — вкладка не обещает триальный Pro при ключе, как полоса и гейт main.
                    '<b>На этом ПК сохранён ключ Pro.</b> Пробный период при сохранённом ключе не начнётся и не сгорит, Pro по триалу не работает — решите вопрос с ключом выше или деактивируйте его.'
                  : lic.trialState === 'NETWORK_ERROR'
                    ? // П23BN-FT04: проверка не состоялась — не «триал закончился».
                      lic.trialDetail === 'weak_fingerprint'
                      ? '<b>Не удалось определить компьютер</b> — пробный период привязывается к компьютеру, а его не удалось опознать. Это не конец триала: перезапустите приложение и нажмите «Проверить пробный период на сервере» ниже.'
                      : lic.trialDetail === 'rate_limited'
                        ? '<b>Слишком много попыток проверки пробного периода</b> — сервер временно ограничил запросы. Это не конец триала: подождите минуту и нажмите «Проверить пробный период на сервере» ниже.'
                        : lic.trialDetail === 'turnstile_failed'
                          ? '<b>Проверка безопасности не пройдена</b> — сервер пробного периода отклонил проверку. Это не конец триала: нажмите «Проверить пробный период на сервере» ниже ещё раз.'
                          : lic.trialDetail === 'server_not_configured'
                            ? '<b>Сервер пробного периода временно недоступен</b> — это не конец триала и не ваша сеть: попробуйте позже кнопкой «Проверить пробный период на сервере» ниже.'
                            : lic.trialDetail === 'unknown_status'
                              ? '<b>Статус пробного периода на сервере не распознан</b> — это не конец триала: напишите в поддержку, указав адрес почты, с которой начинали триал.'
                              : '<b>Не удалось проверить пробный период</b> — нет связи с сервером (NETWORK_ERROR). Это не конец триала: проверьте интернет и нажмите «Проверить пробный период на сервере» ниже.'
                    : lic.trialState === 'TRIAL_GRACE'
                      ? // П23BN-FT07: льготное окно своим именем, не «осталось 0 дн.».
                        '<b>Пробный период закончился, действует офлайн-льгота</b> — Pro ещё работает до 2 дней, пока нет связи с сервером. Подключитесь к интернету.'
                      : lic.trialState === 'NO_TRIAL'
                        ? '<b>Пробный период ещё не начат.</b> 3 дня полного доступа бесплатно — начните его ниже, указав почту.'
                        : lic.trialState === 'TRIAL_REVOKED'
                          ? // CG08-230: отозванный/дубликат триала называется своим именем.
                            '<b>Пробный период отозван.</b> Полный доступ закрыт до активации ключом; статус можно перепроверить ниже.'
                          : lic.trialState === 'TRIAL_DENIED_DUPLICATE'
                            ? '<b>Пробный период уже использовался</b> на этом ПК или почте. Полный доступ закрыт до активации ключом; статус можно перепроверить ниже.'
                            : lic.trialExpired
                              ? '<b>Пробный период закончился.</b> Живое обновление и сессия закрыты до активации.'
                              : `<b>Пробный режим</b> — осталось <b>${escHtml(/^(?:—|0 дней|\d{1,3} (?:день|дня|дней|час|часа|часов))$/.test(lic.trialRemainingText || '') ? lic.trialRemainingText : lic.trialDaysLeft + ' дн.')}</b> полного доступа.`; /* DH2334D16-ZKM04 только формат formatDaysLeft; DH1529D16-ZET08 часы остатка, не ceil-дни */
  const bottomHint =
    lic.activated && hardKeyLine
      ? 'Pro отключён по причине выше. Ключ привязывается к этому компьютеру; для переноса на новый ПК деактивируйте ключ на старом ПК кнопкой «Деактивировать» на этой вкладке и активируйте тот же ключ на новом (2 бесплатных переноса за 12 месяцев); продавцу пишите, только если старый ПК недоступен.'
      : !lic.activated
        ? 'Ключ привязывается к этому компьютеру; для переноса на новый ПК деактивируйте ключ на старом ПК кнопкой «Деактивировать» на этой вкладке и активируйте тот же ключ на новом (2 бесплатных переноса за 12 месяцев); продавцу пишите, только если старый ПК недоступен.'
        : rem.kind === 'perpetual'
          ? 'Один ключ — один ПК, срок действия не ограничен; PRO работает без интернета до 14 дней после последней проверки на сервере, затем нужна онлайн-проверка. Ключ привязывается к этому компьютеру; для переноса на новый ПК деактивируйте ключ на старом ПК кнопкой «Деактивировать» на этой вкладке и активируйте тот же ключ на новом (2 бесплатных переноса за 12 месяцев); продавцу пишите, только если старый ПК недоступен.'
          : rem.kind === 'unknown'
            ? 'Один ключ — один ПК, срок ключа неизвестен (запись срока повреждена). Ключ привязывается к этому компьютеру; для переноса на новый ПК деактивируйте ключ на старом ПК кнопкой «Деактивировать» на этой вкладке и активируйте тот же ключ на новом (2 бесплатных переноса за 12 месяцев); продавцу пишите, только если старый ПК недоступен.'
            : `Один ключ — один ПК, действует до ${rem.dateText}. Ключ привязывается к этому компьютеру; для переноса на новый ПК деактивируйте ключ на старом ПК кнопкой «Деактивировать» на этой вкладке и активируйте тот же ключ на новом (2 бесплатных переноса за 12 месяцев); продавцу пишите, только если старый ПК недоступен.`;
  return `<div class="card" style="margin-top:14px">
    <div class="lab">Лицензия</div>
    <div style="margin-top:10px;font-size:16px">${statusLine}</div>
    <div class="hint" style="margin-top:6px">Ключ: <b>${lic.activated ? escHtml(maskKey(lic.key)) : '—'}</b><!-- П29QL29-QL09 -->${lic.activatedAt ? ' · Активирован: ' + fmtDateTime(lic.activatedAt) : ''}</div>
    ${lic.hwidShortId ? `<div class="hint" style="margin-top:6px">ID этого ПК: <b>${escHtml(lic.hwidShortId)}</b> · Привязка: по железу (2 из 3 компонентов) · Сбросов привязки осталось: <b>${escHtml(String(lic.resetsLeft))}</b></div>` : ''}
    ${rcLine && !hardKeyLine ? `<div class="hint" style="margin-top:6px">${rcLine}</div>` : ''}
    ${S.activationMsg ? `<div class="hint" style="margin-top:6px"><span style="color:${S.activationMsg.kind === 'error' ? 'var(--loss)' : S.activationMsg.kind === 'ok' ? 'var(--win)' : ''};font-weight:700">${escHtml(S.activationMsg.text)}</span></div>` : ''}
    ${
      !lic.activated
        ? `
    <div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap">
      <input id="inLicKey2" maxlength="128" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done" type="password" autocomplete="off" placeholder="BS-XXXX-XXXX-XXXX-XXXX-XXXX" aria-label="Ключ лицензии Pro" style="flex:2;min-width:220px;margin:0">
      <button class="btn primary" id="btnLicActivate">Активировать</button>
    </div>
    <div class="hint" id="licMsg2" style="margin-top:8px">Один ключ — один ПК. Срок ключа — по тарифу: 1, 6, 12 месяцев или бессрочно.</div>
    ${lic.keySaved ? `<div style="margin-top:12px"><button class="btn" id="btnLicDeactivate" data-tip="<b>Деактивировать</b><br>Убрать сохранённый ключ с этого ПК и освободить привязку; после этого можно начать пробный период.">Деактивировать сохранённый ключ</button><div class="hint" style="margin-top:6px">Сохранённый ключ не активен, но блокирует пробный период. Деактивация уберёт его с этого ПК.</div></div>` : ''}
    ${
      lic.trialState === 'NO_TRIAL' && !lic.keySaved && !hardKeyLine && !lic.keyExpired
        ? `<div style="margin-top:16px;border-top:1px solid var(--border,#263344) /* П29RD29-RD06 */;padding-top:12px">
      <div class="lab">🎁 Пробный период — 3 дня бесплатно</div>
      <div class="hint" style="margin-top:6px">Полный доступ на 3 дня с момента старта. Укажите почту и нажмите кнопку — ключ для пробного периода не нужен.</div>
      <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap">
        <input id="inTrialEmail" maxlength="254" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done" type="email" autocomplete="email" inputmode="email" placeholder="ваша@почта.ru" aria-label="Email для пробного периода" style="flex:2;min-width:220px;margin:0">
        <button class="btn primary" id="btnTrialStart">Начать пробный период</button>
      </div>
      <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap">
        <button class="btn small" id="btnTrialStatus">Статус пробного периода</button>
        <button class="btn small" id="btnTrialCheck">Проверить пробный период на сервере</button>
      </div>
      <div class="hint" id="trialMsg" style="margin-top:8px" role="status" aria-live="polite"></div>
    </div>`
        : // CG08-230 + П26DX-230 TK05-0326: перепроверка триала из любого состояния, включая офлайн-льготу.
          lic.trialState === 'TRIAL_REVOKED' ||
            lic.trialState === 'TRIAL_DENIED_DUPLICATE' ||
            lic.trialState === 'NETWORK_ERROR' ||
            lic.trialState === 'TRIAL_ACTIVE' ||
            lic.trialState === 'TRIAL_EXPIRED' ||
            lic.trialExpired ||
            lic.trialState === 'TRIAL_GRACE'
          ? `<div style="margin-top:16px;border-top:1px solid var(--border,#263344) /* П29RD29-RD06 */;padding-top:12px">
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn small" id="btnTrialStatus">Статус</button>
        <button class="btn small" id="btnTrialCheck">Проверить пробный период на сервере</button>
      </div>
      <div class="hint" id="trialMsg" style="margin-top:8px" role="status" aria-live="polite"></div>
    </div>`
          : ''
    }`
        : `
    <div style="margin-top:12px"><button class="btn" id="btnLicDeactivate" data-tip="<b>Деактивировать</b><br>Убрать ключ с этого ПК, PRO отключится. Режим после деактивации зависит от состояния пробного периода.">Деактивировать</button></div>`
    }
    <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap">${lic.activated && lic.serverEnabled && lic.hasServerToken ? `<button class="btn small" id="btnLicExport">Экспорт лицензии (.blitz-license)</button>` : ''}${licImportBtn}</div>
    <div class="hint" style="margin-top:6px">Резервная копия: в файле — только подписанный токен, не сам ключ. Импорт доступен и без активации. PRO работает без интернета до 14 дней после последней проверки на сервере.</div>
    <div class="hint" style="margin-top:10px">${bottomHint}</div>
    <div class="hint" style="margin-top:12px">© ${new Date().getFullYear()} Atomscar. Все права защищены.<br>Blitz Stats — неофициальный фан-проект, не связан с Wargaming. World of Tanks Blitz и Wargaming © Wargaming.net. Данные — из официального источника.</div>
    <div class="hint" style="margin-top:8px">Иконки интерфейса — Lucide. Полный список — в THIRD-PARTY-NOTICES.md.</div>
  </div>`;
};
