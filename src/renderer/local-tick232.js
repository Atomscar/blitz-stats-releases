'use strict';
// local-tick232.js — секундный локальный тик главного окна/виджета.
// Вынесено дословно из inline renderer/index.html 23 Dec 2026
// (повторный проход гейтов перед заморозкой 2.3.4): ratchet
// inlineBytes пробит (1634909 > 1633332), потолок только вниз.
// Грузится script-тегом после основного inline-скрипта и модулей
// выносов; регистрация интервала — в том же парсинге документа,
// первый тик через 1000 мс, как раньше. Глобалы inline (S,
// IS_WIDGET, paintCountdown и др.) видны через глобальную область.
// 1 s local tick: перекраска отсчёта от дедлайна (см. выше), метка
// «данные на HH:MM»/истечение совета виджета и живые часы сессии.
// API тик не дёргает (кроме страховки в paintCountdown).
setInterval(() => {
  window.__blitzTickCount = (window.__blitzTickCount || 0) + 1; // диагностика/харнесс: жив ли тик скрытого окна
  if (typeof widgetSleeping !== 'undefined' && widgetSleeping) return; // DH1029D16-ZAY06 скрытый виджет тик целиком пропускает
  paintCountdown(); // П27GA-XD03: страховка автообновления работает и в скрытом окне/трее (Chromium душит тик ~до раза в минуту — одного восстановительного обновления достаточно), мёртвый планировщик main не остаётся без сторожа
  if (document.hidden) return; // AF6: скрытое окно не красит DOM; visibilitychange обновит при возврате
  paintFreshnessBanner(); // СВЕЖЕСТЬ230: баннер по возрасту опроса даже без broadcast
  // 2.2.7 (пакет 1): пометка «данные на HH:MM» появляется/исчезает по
  // времени, даже если broadcast не приходил (API лёг — broadcast может не быть).
  if (IS_WIDGET && S && !widgetSleeping) {
    const staleLbl = (widgetStaleInfo() || {}).label || '';
    if (staleLbl !== (window.__wStaleLabel || '')) renderDirect();
    // 2.2.7 (пакет 3): совет исчезает по истечении срока, даже если
    // broadcast не приходил; окно уменьшается через reportWidgetHeight.
    if (
      window.__wAdviceExpiresAt &&
      Date.now() > window.__wAdviceExpiresAt &&
      document.querySelector('.w-advice')
    )
      renderDirect();
  }
  const sc = document.getElementById('sesClock');
  // ПDH0206D16-TM04: запись DOM только при изменении текста, как web.
  if (sc && S && S.session && S.session.startedAt) {
    const scTxt = fmtDur((Date.now() - new Date(S.session.startedAt).getTime()) / 1000);
    if (sc.textContent !== scTxt) sc.textContent = scTxt;
  }
}, 1000);
