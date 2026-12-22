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
        // Карточка строится DOM-узлами и textContent, без innerHTML:
        // статичный текст не должен выглядеть для гейта как разметка
        // с недоверенными подстановками (gate/all 22 Dec 2026).
        var card = document.createElement('div');
        card.className = 'card';
        card.style.marginTop = '16px';
        var title = document.createElement('h2');
        title.className = 'lab';
        title.textContent = '⚠ Приложение не загрузилось';
        var hint = document.createElement('div');
        hint.className = 'hint';
        hint.style.marginTop = '8px';
        hint.textContent =
          'Загрузка статистики не завершилась за 20 секунд. Данные при этом не повреждены: если приложение ответит, экран обновится сам. Иначе обновите окно приложения.';
        var actions = document.createElement('div');
        actions.style.marginTop = '10px';
        var rb = document.createElement('button');
        rb.className = 'btn primary';
        rb.id = 'btnReloadAppWatch230';
        rb.textContent = 'Обновить окно';
        actions.appendChild(rb);
        card.appendChild(title);
        card.appendChild(hint);
        card.appendChild(actions);
        app.replaceChildren(card);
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
