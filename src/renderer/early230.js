// early230.js — ранний скрипт renderer, вынесен из inline
// index.html (ремонт гейта Ф55E 22 Dec 2026: inline превысил
// потолок ратчета; потолок не поднят, код ушёл внешним модулем
// по С13). Подключается классическим скриптом без defer на том
// же месте, где стоял inline-блок, — до модулей premium-look:
// порядок и глобальная семантика (noteSwallowedError,
// window.__swallowedErrors, сторож первого рендера Ф50A)
// сохранены; форматирование — biome, как у внешних модулей.
// ПКАТЧ230 + П28KT28-KY02/KY03: счётчик проглоченных ошибок ставится ДО
// модулей (premium-look и др. без defer), обработчик сам не бросает и
// флаг лога сбрасывается всегда. Лог — первая и каждая сотая, только имя.
window.__swallowedErrors = 0;
let __swallowedLogging = false;
function noteSwallowedError(err) {
  try {
    window.__swallowedErrors += 1;
    if (
      __swallowedLogging ||
      (window.__swallowedErrors !== 1 && window.__swallowedErrors % 100 !== 0)
    )
      return;
    __swallowedLogging = true;
    let name = '';
    try {
      name =
        err && typeof err.name === 'string'
          ? err.name.replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 40)
          : '';
    } catch {
      window.__swallowedErrors += 1;
    }
    try {
      console.warn(
        '[swallowed] count=' + window.__swallowedErrors + ' last=' + (name || 'unknown'),
      );
    } catch {
      window.__swallowedErrors += 1;
    }
  } catch {
    window.__swallowedErrors += 1;
  } finally {
    __swallowedLogging = false;
  }
}
globalThis.__blitzNoteSwallowed = noteSwallowedError;
// Ф50A (buyer #39): сторож первого рендера — скелет дольше 20 с честно
// заменяется карточкой ошибки; поздний рендер её перетрёт, виджет не трогаем.
(function () {
  try {
    var m = new URLSearchParams(location.search).get('mode');
    if (m === 'widget' || m === 'widget-settings') return;
    setTimeout(function () {
      try {
        var app = document.getElementById('app');
        if (!app || !app.querySelector('.skel')) return;
        app.innerHTML =
          '<div class="card" style="margin-top:16px"><h2 class="lab">⚠ Приложение не загрузилось</h2><div class="hint" style="margin-top:8px">Загрузка статистики не завершилась за 20 секунд. Данные при этом не повреждены: если приложение ответит, экран обновится сам. Иначе обновите окно приложения.</div><div style="margin-top:10px"><button class="btn primary" id="btnReloadAppWatch230">Обновить окно</button></div></div>';
        var rb = document.getElementById('btnReloadAppWatch230');
        if (rb)
          rb.addEventListener('click', function () {
            location.reload();
          });
      } catch (e) {
        noteSwallowedError(e);
      }
    }, 20000);
  } catch (e) {
    noteSwallowedError(e);
  }
})();
