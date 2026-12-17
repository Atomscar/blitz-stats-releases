// gremlins230.js — ПФАЗЗ4-230: Gremlins.js (пин 2.2.0) ночной
// прогон по renderer в реальном браузере/Electron. Подключается
// ночным workflow после загрузки gremlins.min.js; seed фиксирован,
// опасные действия (удаление/сброс/обновление/покупка) исключены
// тем же списком, что buyer-audit. Ошибка страницы = провал прогона.

(() => {
  var DANGER = /удалить|сбросить|обновить сейчас|установить|купить|оплатить|delete|reset|buy|pay/i;
  function runGremlins230() {
    if (typeof window === 'undefined' || !window.gremlins) {
      throw new Error('gremlins230: gremlins.js не загружен (пин 2.2.0, ночной CI)');
    }
    // jsdom не реализует elementFromPoint (нужен clicker'у); в
    // реальном браузере/Electron шим не срабатывает.
    if (typeof document !== 'undefined' && !document.elementFromPoint) {
      document.elementFromPoint = () => document.body;
    }
    var errors = [];
    window.addEventListener('error', (e) => {
      errors.push(String(e.message || e.type));
    });
    var horde = window.gremlins.createHorde({
      randomizer: new window.gremlins.Chance(2304),
      species: [
        window.gremlins.species.clicker({
          canClick: (el) => !DANGER.test(el.textContent || ''),
        }),
        window.gremlins.species.formFiller(),
        window.gremlins.species.scroller(),
        window.gremlins.species.typer(),
      ],
      mogwais: [window.gremlins.mogwais.alert(), window.gremlins.mogwais.gizmo()],
    });
    return horde.unleash({ nb: 1000 }).then(() => {
      if (errors.length > 0) throw new Error('gremlins230: ошибки страницы: ' + errors.join('; '));
      return { actions: 1000, errors: 0 };
    });
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = { runGremlins230 };
  else window.runGremlins230 = runGremlins230;
})();
