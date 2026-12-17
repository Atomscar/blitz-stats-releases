/* lab-html230.js — ПКОН3/4: HTML лаборатории вынесен из inline (С13 ратчет). Состояние передаёт index, escHtml/fmt/fmtSmallLab230/tankDirectoryOpts — глобалы renderer. */
(() => {
  function tankLabHtml(st) {
    const L = window.TankLab229;
    if (!L) return '';
    // П27GX-YA08: доступные имена процентов — русские подписи
    // характеристик из FIELDS лаборатории, не сырые ключи эффектов.
    const effectLabel = (k) => {
      const genitive = {
        hp: 'прочности',
        speed: 'скорости',
        viewRange: 'обзора',
        damage: 'разового урона',
        penetration: 'пробития',
        reload: 'перезарядки',
        dpm: 'ДПМ',
      };
      if (genitive[k]) return genitive[k];
      const f = (L.FIELDS || []).find((x) => x.key === k);
      return f ? f.label.toLowerCase() : 'характеристики';
    };
    const mods = L.MODIFIERS.map(
      (m) =>
        `<span class="hint" style="display:inline-flex;gap:4px;align-items:center;margin:2px 8px 2px 0"><label style="display:inline-flex;gap:4px;align-items:center"><input type="checkbox" data-lab-mod="${m.key}" ${st.labMods.includes(m.key) ? 'checked' : ''}> ${escHtml(m.label)}</label> ${Object.entries(
          m.effects,
        )
          .map(
            ([k, v]) =>
              `<input type="text" inputmode="decimal" pattern="-?[0-9]*[.,]?[0-9]*" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done" autocomplete="off" aria-label="Процент эффекта ${escHtml(effectLabel(k))}" data-lab-mod-pct="${m.key}:${k}" value="${escHtml(st.labModOverrides[m.key + ':' + k] ?? v)}" title="Процент эффекта ${escHtml(effectLabel(k))} (оценка, можно изменить; допустимо −90…100%, вне диапазона расчёт не выполняется; пусто = типовой ${v}%)" style="width:64px;margin:0">%`,
          )
          .join(' ')}</span>`,
    ).join('');
    const sub = L.subscriptionCalc({
      price: st.labSub.price,
      days: st.labSub.days,
      battlesPerDay: st.labSub.battles,
    });
    const scheme = L.armorScheme({ armorHull: { front: st.labArmor } }, st.labAngle);
    const schemeFront = scheme && scheme.hull ? scheme.hull.front : null;
    return `<div class="card"><h2 style="margin-top:0">🧪 Конфигуратор, броня и калькуляторы <span class="hint" style="font-size:12px;border:1px solid currentColor;border-radius:999px;padding:1px 8px;vertical-align:middle">Лаборатория · экспериментально</span></h2>
  <div class="hint">Лаборатория — экспериментальный раздел только приложения: цифры здесь — оценка и модель, а не точные ТТХ из игры; основные данные и статистика от лаборатории не меняются.</div>
  <div class="hint">Сборка: базовые ТТХ из файлов игры + редактируемые проценты-оценка (точные значения оборудования игра в API не отдаёт). Броня: приведённая = номинальная/cos(угол), шанс — модель разброса пробития ±25%.</div>
  <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap"><select id="inLabTank" aria-label="Танк для лаборатории" style="flex:1;min-width:180px;margin:0">${tankDirectoryOpts(st.labTankId) || '<option value="">— нет танков —</option>'}</select><button class="btn small primary" id="btnLabBuild">Рассчитать сборку и ранги</button></div>
  <div style="margin-top:6px"><span class="hint">Пресеты сборки: </span>${(window.DesktopWave103 ? DesktopWave103.BUILD_PRESETS : []).map((pr) => `<button class="btn small" data-lab-preset="${pr.key}" title="Выбрать модификаторы: ${escHtml(pr.mods.join(', ') || 'ни одного')}">${escHtml(pr.label)}</button>`).join(' ')}</div>
  <div style="margin-top:6px">${mods}</div><div id="labBox" role="status" aria-live="polite" aria-label="Результат расчёта сборки" style="margin-top:8px">${st.labBox}</div>
  <div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap;align-items:center"><label class="hint">Броня мм <input id="inLabArmor" inputmode="decimal" pattern="[0-9]*[.,]?[0-9]*" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done" autocomplete="off" type="text" value="${escHtml(st.labArmor)}" style="width:90px;margin:0"></label><label class="hint">угол ° <input id="inLabAngle" inputmode="decimal" pattern="[0-9]*[.,]?[0-9]*" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done" autocomplete="off" type="text" value="${escHtml(st.labAngle)}" style="width:80px;margin:0"></label><label class="hint">пробитие мм <input id="inLabPen" inputmode="decimal" pattern="[0-9]*[.,]?[0-9]*" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done" autocomplete="off" type="text" value="${escHtml(st.labPen)}" style="width:90px;margin:0"></label><button class="btn small" id="btnLabArmor">Шанс пробития</button><span id="labArmorOut" class="hint" role="status"></span></div>
  <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap;align-items:center"><span class="hint">Зоны схемы брони, мм (пусто = «—» на схеме):</span><label class="hint">борт <input id="inLabArmorSide" inputmode="decimal" pattern="[0-9]*[.,]?[0-9]*" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done" autocomplete="off" type="text" value="${escHtml(st.labArmorSide)}" style="width:80px;margin:0"></label><label class="hint">корма <input id="inLabArmorRear" inputmode="decimal" pattern="[0-9]*[.,]?[0-9]*" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done" autocomplete="off" type="text" value="${escHtml(st.labArmorRear)}" style="width:80px;margin:0"></label><label class="hint">лоб башни <input id="inLabArmorTurret" inputmode="decimal" pattern="[0-9]*[.,]?[0-9]*" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done" autocomplete="off" type="text" value="${escHtml(st.labArmorTurret)}" style="width:80px;margin:0"></label></div>
  <div style="margin-top:12px"><div class="lab">Сравнение до 8 танков (Ctrl+клик)</div><select id="inLabCmp" multiple size="6" aria-label="Сравнение танков: выберите до 8 танков" style="width:100%;margin-top:6px">${tankDirectoryOpts('', st.labCmpIds) || ''}</select><button class="btn small primary" id="btnLabCmp" style="margin-top:6px">Сравнить выбранные</button><div id="labCmpBox" tabindex="0" role="region" aria-live="polite" aria-label="Сравнение танков лаборатории: таблица" style="margin-top:8px;overflow:auto;max-height:calc(420px / var(--ui-zoom,1));max-width:100%;overscroll-behavior:contain">${st.labCmpBox}</div></div>
  <div style="margin-top:12px"><div class="lab">Калькулятор контейнеров (шанс — из описания в игре)</div><div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px;align-items:center"><label class="hint">цена <input id="inContPrice" inputmode="decimal" pattern="[0-9]*[.,]?[0-9]*" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done" autocomplete="off" type="text" value="${escHtml(st.labCont.price)}" style="width:90px;margin:0"></label><label class="hint">штук <input id="inContCount" inputmode="numeric" pattern="[0-9]*" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done" autocomplete="off" type="text" value="${escHtml(st.labCont.count)}" style="width:80px;margin:0"></label><label class="hint">шанс % <input id="inContChance" inputmode="decimal" pattern="[0-9]*[.,]?[0-9]*" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done" autocomplete="off" type="text" value="${escHtml(st.labCont.chance)}" style="width:80px;margin:0"></label><label class="hint">гарантия каждые <input id="inContGuar" inputmode="numeric" pattern="[0-9]*" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done" autocomplete="off" type="text" value="${escHtml(st.labCont.guaranteed)}" style="width:80px;margin:0"></label><button class="btn small" id="btnContCalc">Посчитать</button></div><div id="labContBox" class="hint" role="status" style="margin-top:6px">${st.labContBox}</div></div>
  <div style="margin-top:12px"><div class="lab">Калькулятор розыгрыша (шанс вводите вы — официальный не подтверждается)</div><div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px;align-items:center"><label class="hint">попыток <input id="inDrawTries" inputmode="numeric" pattern="[0-9]*" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done" autocomplete="off" type="text" value="${escHtml(st.labDraw.tries)}" style="width:80px;margin:0"></label><label class="hint">шанс % <input id="inDrawChance" inputmode="decimal" pattern="[0-9]*[.,]?[0-9]*" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done" autocomplete="off" type="text" value="${escHtml(st.labDraw.chance)}" style="width:80px;margin:0"></label><label class="hint">цена попытки <input id="inDrawPrice" inputmode="decimal" pattern="[0-9]*[.,]?[0-9]*" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done" autocomplete="off" type="text" value="${escHtml(st.labDraw.price)}" style="width:90px;margin:0"></label><button class="btn small" id="btnDrawCalc">Посчитать розыгрыш</button></div><div id="labDrawBox" class="hint" role="status" style="margin-top:6px">${st.labDrawBox}</div></div>
  <div style="margin-top:12px"><div class="lab">Калькулятор подписки</div><div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px;align-items:center"><label class="hint">цена <input id="inSubPrice" inputmode="decimal" pattern="[0-9]*[.,]?[0-9]*" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done" autocomplete="off" type="text" value="${escHtml(st.labSub.price)}" style="width:90px;margin:0"></label><label class="hint">дней <input id="inSubDays" inputmode="numeric" pattern="[0-9]*" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done" autocomplete="off" type="text" value="${escHtml(st.labSub.days)}" style="width:80px;margin:0"></label><label class="hint">боёв в день <input id="inSubBattles" inputmode="numeric" pattern="[0-9]*" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done" autocomplete="off" type="text" value="${escHtml(st.labSub.battles)}" style="width:80px;margin:0"></label><button class="btn small" id="btnSubCalc">Посчитать подписку</button></div><div id="labSubBox" class="hint" role="status" style="margin-top:6px">${sub ? 'Цена за день: ' + fmtSmallLab230(sub.perDay) /* DH1924D16-ZHK02 деньги до копеек */ + (sub.perBattle != null ? ' · за бой: ' + fmtSmallLab230(sub.perBattle) /* DH1924D16-ZHK02 */ : '') + '. ' + escHtml(sub.note) : 'Введите цену и дни.'}</div></div>
  <div class="hint" style="margin-top:8px">Схема брони (лоб корпуса при текущем угле): ${schemeFront == null ? '— (угол 90° и больше не считается)' : fmt(schemeFront) + ' мм приведённой'}.</div></div>`;
  }

  window.LabHtml230 = { tankLabHtml: tankLabHtml };
})();
