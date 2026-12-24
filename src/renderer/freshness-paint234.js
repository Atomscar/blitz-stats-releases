// freshness-paint234.js — обратный отсчёт автообновления и баннер
// свежести главного окна (autoRefreshIvMs/autoRefreshDeadline/
// autoRefreshCountdownSec/countdownLabel/paintFreshnessBanner/
// paintCountdown и лексические nextAutoRefreshAtLocal/
// lastSafetyRefreshAt/noDeadlineSince). Вынесено из inline
// renderer/index.html 24 Dec 2026 (пакет AN): ratchet inlineBytes
// пробит (1635611 > 1632358), потолок только вниз. Грузится classic-
// скриптом БЕЗ defer непосредственно перед inline (как
// widget-panel230.js), поэтому функции определены до первого render/
// load из inline; тела резолвят глобалы inline (S, IS_WIDGET, tr,
// fmtTimeWithDate, noteSwallowedError, load) в момент вызова, как
// раньше внутри inline. Слушатели onAutoRefreshDeadline и
// visibilitychange остались в хвосте inline на прежнем месте:
// момент регистрации не меняется.
// 2.2.7: обратный отсчёт автообновления — от дедлайна main
// (nextAutoRefreshAt + onAutoRefreshDeadline), не декрементом тиков:
// Chromium душит setInterval скрытого окна, тиковый счётчик врал.
// Цифра = ceil((дедлайн - сейчас)/1000), visibilitychange перекрашивает
// при возврате окна. Расписание только у main; страховка — дедлайн
// просрочен >2 интервалов: одно refresh(false), lastSafetyRefreshAt
// не даёт стрелять чаще раза в интервал. Формула — копия
// auto-refresh.js countdownSec/safetyDue, тест следит за обеими.
let nextAutoRefreshAtLocal = null; // последний дедлайн из лёгкого события main
let lastSafetyRefreshAt = 0;
let noDeadlineSince = 0; // ПBQ1-230: дедлайн пропал (failSchedule/stop в main) — страховка после грейса
function autoRefreshIvMs() {
  const raw = S && S.settings ? S.settings.refreshIntervalMs : undefined;
  const v =
    typeof raw === 'number'
      ? raw
      : typeof raw === 'string' && /^[+]?\d+([.,]\d+)?([eE][+-]?\d+)?$/.test(raw.trim())
        ? Number(raw.trim().replace(',', '.'))
        : raw === undefined
          ? 1000
          : 0;
  return v > 0 ? Math.min(300000, Math.max(1000, v)) : v;
} /* DH2146D16-ZJG09 запятая интервала, копия effectiveIntervalMs */
function autoRefreshDeadline() {
  const raw =
    S && typeof S.nextAutoRefreshAt === 'number' ? S.nextAutoRefreshAt : nextAutoRefreshAtLocal;
  return typeof raw === 'number' && raw > 0 && raw < 1e11 ? raw * 1000 : raw;
} // ПDH0559D16-WA03 epoch-секунды дедлайна — тот же момент, копия auto-refresh
function autoRefreshCountdownSec(nowMs) {
  const ivMs = autoRefreshIvMs();
  if (!(ivMs > 0)) return null; // ручной режим/мусорный интервал — отсчёта нет
  const deadline = autoRefreshDeadline();
  if (typeof deadline !== 'number' || !Number.isFinite(deadline)) return null; // ПBQ1-230: дедлайна нет — честный null контракта модуля, не вечный полный интервал
  /* DH2146D16-ZJG07/08: потолок — выбранный интервал+30 с, копия
     countdownSec; отрицательное время — честный null. */
  const nowWA =
    typeof nowMs === 'number' && nowMs > 0 && nowMs < 1e11
      ? nowMs * 1000
      : typeof nowMs === 'number'
        ? nowMs
        : Date.now();
  if (!(nowWA >= 0) || !(deadline >= 0)) return null;
  return Math.min(Math.ceil(ivMs / 1000) + 30, Math.max(0, Math.ceil((deadline - nowWA) / 1000)));
}
function countdownLabel() {
  const sec = autoRefreshCountdownSec();
  if (sec !== null) return sec + ' ' + tr('hdr.refreshSec', 'с');
  return autoRefreshIvMs() > 0 ? '…' : tr('hdr.refreshManual', 'вручную');
} // DH1046-FB03: пропал дедлайн при включённом интервале — не «вручную»
// СВЕЖЕСТЬ230: баннер свежести перекрашивается точечно (без полного
// рендера: выбор/ввод пользователя не сбрасываются). Если broadcast не
// приходит, а опрос молчит дольше порога (копия staleThresholdMs из
// freshness230.js), баннер появляется по локальному возрасту и
// восстановление просит страховка paintCountdown по возрасту опроса
// (дедлайн планировщика при мёртвом опросе может быть жив).
// biome-ignore lint/correctness/noUnusedVariables: глобал для inline/local-tick232
function paintFreshnessBanner() {
  try {
    const el = document.getElementById('freshnessBanner');
    if (!el || !S || IS_WIDGET || IS_WIDGET_SETTINGS) return;
    const fr = S.freshness;
    let txt = (fr && fr.bannerText) || '';
    const ivMs = autoRefreshIvMs();
    const lg = S.lastGoodDataAt;
    const threshold = Math.min(600000, Math.max(90000, 3 * ivMs + 30000));
    const pollDead =
      ivMs > 0 &&
      typeof lg === 'number' &&
      lg > 0 &&
      (lg > Date.now() || Date.now() - lg > threshold); // П25DI-RW06 будущая метка не свежесть
    if (!txt && pollDead) {
      const srv = S.career && S.career.updatedAt ? fmtTimeWithDate(S.career.updatedAt) : null;
      txt =
        'Обновляю… опрос молчит дольше обычного — показаны данные от ' +
        fmtTimeWithDate(lg) +
        (srv ? ', сервер отдаёт данные от ' + srv : '') +
        '; автообновление восстанавливается само, нажимать ничего не нужно, кнопка «Обновить» — запасная.'; // ID03-230
    }
    if (el.textContent !== txt) el.textContent = txt;
    // П25CX-QW05: секундный тик пишет DOM только при изменении.
    const disp = txt ? '' : 'none';
    if (el.style.display !== disp) el.style.display = disp;
    const cls = (fr && fr.kind === 'poll-error') || pollDead ? 'warn' : 'notice';
    if (el.className !== cls) el.className = cls;
  } catch (e) {
    noteSwallowedError(e);
  }
}
// biome-ignore lint/correctness/noUnusedVariables: глобал для inline/local-tick232
function paintCountdown() {
  const cd = document.getElementById('cd');
  const ivMs = autoRefreshIvMs();
  if (cd) {
    const cdTxt = '(' + countdownLabel() + ')';
    if (cd.textContent !== cdTxt) cd.textContent = cdTxt;
  } // П25CX-QW05
  if (ivMs <= 0 || IS_WIDGET || IS_WIDGET_SETTINGS) return; // окно настроек и виджет сами данные не обновляют (п.4)
  const deadline = autoRefreshDeadline();
  const now = Date.now();
  if (typeof deadline !== 'number') {
    if (!noDeadlineSince) noDeadlineSince = now;
    else if (noDeadlineSince > now) noDeadlineSince = now - 2 * ivMs - 1;
  } // П25DI-RW06: будущая метка протухла (откат часов)
  else noDeadlineSince = 0;
  // СВЕЖЕСТЬ230: страховка также по возрасту опроса — дедлайн может быть
  // жив, а опрос молча мёртв (баннер владельца 15:07); не чаще раза в 30 с.
  const lgAge =
    S && typeof S.lastGoodDataAt === 'number' && S.lastGoodDataAt > 0
      ? S.lastGoodDataAt > now
        ? Math.min(600000, Math.max(90000, 3 * ivMs + 30000)) + 1
        : now - S.lastGoodDataAt
      : 0; // П25DI-RW06: будущая метка опроса — опрос мёртв, не вечная свежесть
  const pollDead = lgAge > Math.min(600000, Math.max(90000, 3 * ivMs + 30000));
  if (
    (((typeof deadline === 'number' &&
      (now - deadline > 2 * ivMs || deadline - now > 300000 + 30000 + 2 * ivMs)) ||
      (noDeadlineSince && now - noDeadlineSince > 2 * ivMs)) &&
      (now - lastSafetyRefreshAt >= 0 ? now - lastSafetyRefreshAt >= ivMs : true)) ||
    (pollDead && (now - lastSafetyRefreshAt >= 0 ? now - lastSafetyRefreshAt >= 30000 : true))
  ) {
    // П23BZ-GX04 + П25DI-RW06: будущая метка страховки протухла, откат часов не блокирует
    lastSafetyRefreshAt = now;
    window.blitz
      .refresh(false)
      .then((r) => {
        if (r && !r.ok && r.reason === 'api-error') {
          updateMsg = r.message || 'Не удалось обновить.';
          load();
        } else if (r && r.ok && updateMsg) {
          updateMsg = '';
          load();
        }
      })
      .catch((e) => {
        noteSwallowedError(e);
      });
  }
}
