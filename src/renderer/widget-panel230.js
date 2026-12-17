// widget-panel230.js — панель настроек виджета (widgetPanelHtml), вынос из inline
// renderer/index.html (фронт B фазы 2в, html-taint inlineBytes): чистая функция-
// декларация, грузится classic-скриптом БЕЗ defer непосредственно перед inline,
// поэтому определена до первого renderWidget; тело резолвит глобалы inline
// (escHtml и др.) в момент вызова, как раньше внутри inline. Порядок загрузки
// относительно deferred-модулей не меняется: classic перед inline исполняется
// при парсинге, deferred — после, как и до выноса.
// Панель настроек виджета (2.2.1: заметно крупнее — 340 px, со своей
// прокруткой; живёт в постоянном #wPanelRoot вне #app, поэтому перерисовки
// виджета её не пересоздают и не роняют фокус/ползунки).
// biome-ignore lint/correctness/noUnusedVariables: глобал для inline renderer/index.html (renderWidget)
function widgetPanelHtml(
  views,
  v,
  sizes,
  wSize,
  wOp,
  wStatsOp,
  wStats,
  fontSize,
  wAccent,
  wBg,
  showSes,
  showTank,
  w2,
) {
  const ACCENTS = [
    ['', 'Как в приложении'],
    ['orange', 'Оранжевый'],
    ['blue', 'Синий'],
    ['green', 'Зелёный'],
    ['purple', 'Фиолетовый'],
    ['red', 'Красный'],
  ];
  const BGS = [
    ['dark', 'Тёмный'],
    ['tank', 'С картинкой танка'],
  ]; // ПЧ: «Прозрачный» дублировал непрозрачность фона 0%
  // П26DS-SY06: подсказка про неприменяемую светлую палитру — только
  // когда выбранная палитра реально светлая (light или своя со светлым
  // фоном, порог яркости как в applyWidgetPalette229), а не при любой.
  const wPalKey = (typeof S !== 'undefined' && S.settings && S.settings.widgetPalette) || '';
  const wCustomBg =
    typeof S !== 'undefined' && S.settings && S.settings.widgetCustomPalette
      ? S.settings.widgetCustomPalette.bg
      : null;
  const wCustomBgCanon =
    /* DH2026D16-ZII04 #RGB расширяется как normalizeLayout */
    typeof wCustomBg === 'string' && /^#[0-9a-f]{3}$/i.test(wCustomBg.trim())
      ? '#' +
        wCustomBg
          .trim()
          .slice(1)
          .toLowerCase()
          .split('')
          .map((c) => c + c)
          .join('') /* DH2026D16-ZII04 */
      : wCustomBg;
  const wCustomRgb =
    typeof wCustomBgCanon === 'string' && /^#[0-9a-f]{6}$/i.test(wCustomBgCanon)
      ? [1, 3, 5].map((i) => parseInt(wCustomBgCanon.slice(i, i + 2), 16))
      : null;
  // П27HM-YJ04: светлота своей тройки считается сама по себе, а не
  // только когда она выбрана: title кнопки «Своя палитра» предупреждает
  // о неприменении только реально светлой тройки, как подсказка SY06.
  const wCustomLight =
    !!wCustomRgb &&
    (0.2126 * wCustomRgb[0] + 0.7152 * wCustomRgb[1] + 0.0722 * wCustomRgb[2]) / 255 > 0.55;
  const wPalLight = wPalKey === 'light' || (wPalKey === 'custom' && wCustomLight);
  const wScaleCanon = (() => {
    /* DH2026D16-ZII05 масштаб панели каноном clampScale: запятая, 0,9–2 */
    const raw = w2?.scale;
    const n =
      typeof raw === 'number'
        ? raw
        : typeof raw === 'string' && /^[+-]?(\d+([.,]\d*)?|[.,]\d+)$/.test(raw.trim())
          ? Number(raw.trim().replace(',', '.'))
          : NaN;
    return Number.isFinite(n) ? Math.min(2, Math.max(0.9, n)) : 1;
  })();
  const opCanonZIP = (v, fb) => {
    const n =
      typeof v === 'number'
        ? v
        : typeof v === 'bigint' && v <= 9007199254740991n && v >= -9007199254740991n
          ? Number(v)
          : typeof v === 'string' && /^[+-]?(\d+([.,]\d*)?|[.,]\d+)$/.test(v.trim())
            ? Number(v.trim().replace(',', '.'))
            : NaN;
    return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : fb;
  }; /* DH2106D16-ZIP07 непрозрачность тем же десятичным каноном, что масштаб */
  wOp = opCanonZIP(wOp, 0.92);
  wStatsOp = opCanonZIP(wStatsOp, 1); /* DH2106D16-ZIP07 */
  const wScaleLabel = String(Math.round(wScaleCanon * 10000) / 100).replace(
    '.',
    typeof uiLocale === 'function' && uiLocale() === 'en-US' ? '.' : ',',
  ); /* DH2026D16-ZII05 подпись в локали */
  /* П26EH-UP04: группы кнопок связаны с подписями role=group + aria-labelledby. */
  return `<div class="w-settings" id="wSettings" role="region" tabindex="0" aria-label="Настройки виджета">
    <div class="w-set-head"><h2 class="w-set-title">Настройки виджета</h2> <button class="w-btn" id="wSetClose" title="Закрыть" aria-label="Закрыть">✕</button></div>
    <h3 class="w-set-lab" id="wLab-wSetViews">Что показывает виджет (вид)</h3>
    <div class="w-set-row" id="wSetViews" role="group" aria-labelledby="wLab-wSetViews">${views.map(([k, l]) => `<button aria-pressed="${k === v}" data-view="${k}" class="${k === v ? 'on' : ''}">${l}</button>`).join('')}</div>
    <h3 class="w-set-lab" id="wLab-wSetPresets">Готовые наборы настроек</h3>
    <div class="w-set-row" id="wSetPresets" role="group" aria-labelledby="wLab-wSetPresets">${(w2.layoutUi.presets || []).map((pr) => `<button aria-pressed="${w2.layoutUi.activePreset === pr.id}" data-preset="${escHtml(pr.id)}" class="${w2.layoutUi.activePreset === pr.id ? 'on' : ''}" title="${escHtml(pr.hint)}">${escHtml(pr.label)}</button>`).join('')}</div>
    <div class="hint" style="margin-top:4px">Вид выше — только содержимое плашки. Набор меняет всё сразу: вид, масштаб и строки; дальше настройки можно менять вручную — набор их не держит. «Стрим» не скрывает виджет от захвата экрана: для этого отдельная галочка «Скрыть виджет и попап после боя из захвата экрана» ниже. Материал Windows (Mica/Acrylic) к плашке не применяется: она прозрачная, материал убил бы прозрачность и читаемость поверх игры.</div>
    <h3 class="w-set-lab" id="wLab-wSetProfiles">Мои наборы настроек</h3>
    <div id="wSetProfiles" role="group" aria-labelledby="wLab-wSetProfiles">${
      w2.profiles.length
        ? w2.profiles
            .map((pr) =>
              w2.renameId === pr.id
                ? `<div class="w-profile-row"><input class="w-profile-name" id="wProfileRename" aria-label="Новое название профиля" maxlength="32" autocapitalize="off" autocorrect="off" spellcheck="false" autocomplete="off" value="${escHtml(pr.name)}" title="Новое название профиля"><button class="w-btn-txt" data-profile-rename-save="${escHtml(pr.id)}">Сохранить</button><button class="w-btn-txt" id="wProfileRenameCancel">Отмена</button></div>`
                : `<div class="w-profile-row"><button aria-pressed="${w2.layoutUi.activeProfile === pr.id}" class="w-profile-apply${w2.layoutUi.activeProfile === pr.id ? ' on' : ''}" data-profile-apply="${escHtml(pr.id)}" title="Применить профиль «${escHtml(pr.name)}»">${w2.layoutUi.activeProfile === pr.id ? '✓ ' : ''}<bdi>${escHtml(pr.name)}</bdi></button><button class="w-profile-ic" data-profile-update="${escHtml(pr.id)}" title="Обновить профиль «${escHtml(pr.name)}» текущей раскладкой" aria-label="Обновить профиль «${escHtml(pr.name)}» текущей раскладкой">⟳</button><button class="w-profile-ic" data-profile-rename="${escHtml(pr.id)}" title="Переименовать профиль «${escHtml(pr.name)}»" aria-label="Переименовать профиль «${escHtml(pr.name)}»">✎</button><button class="w-profile-ic" data-profile-delete="${escHtml(pr.id)}" title="Удалить набор «${escHtml(pr.name)}» (приложение спросит подтверждение)" aria-label="Удалить набор «${escHtml(pr.name)}» (приложение спросит подтверждение)">✕</button></div>`,
            )
            .join('')
        : '<div class="hint">Профилей пока нет — настройте виджет и сохраните раскладку ниже.</div>'
    }</div>
    <div class="w-profile-row"><input class="w-profile-name" id="wProfileNewName" maxlength="32" autocapitalize="off" autocorrect="off" spellcheck="false" autocomplete="off" placeholder="Название нового профиля" aria-label="Название нового профиля" value="${escHtml(w2.profileName || '')}"><button class="w-btn-txt" id="wProfileSave">Сохранить текущую</button></div>
    <h3 class="w-set-lab">Экспорт / импорт раскладки одной строкой</h3>
    <textarea class="w-layout-text" id="wLayoutText" autocapitalize="off" autocorrect="off" spellcheck="false" autocomplete="off" maxlength="65536" aria-label="Строка раскладки виджета" placeholder="Строка раскладки BLITZW1.… — сюда вставляется чужая, отсюда копируется своя. Ключей и секретов в строке нет." title="Строка раскладки виджета">${escHtml(w2.layoutText || '')}</textarea>
    <div class="w-set-row" style="margin-top:4px"><button class="w-btn-txt" id="wLayoutExport">Получить строку</button><button class="w-btn-txt" id="wLayoutCopy">Копировать</button><button class="w-btn-txt" id="wLayoutImport">Импортировать</button></div>
    <div class="w-layout-msg${w2.layoutMsgErr ? ' err' : ''}" id="wLayoutMsg" role="status" aria-live="polite">${escHtml(w2.layoutMsg || '')}</div>
    <h3 class="w-set-lab" id="wLab-wSetFontFamilies">Шрифт виджета (встроенные, с открытой лицензией)</h3>
    <div class="w-set-row" id="wSetFontFamilies" role="group" aria-labelledby="wLab-wSetFontFamilies">${(w2.layoutUi.fonts || []).map(([k, l]) => `<button aria-pressed="${k === w2.fontFamily}" data-wff="${k}" class="${k === w2.fontFamily ? 'on' : ''}">${escHtml(l)}</button>`).join('')}</div>
    <div><label class="w-set-check"><input type="checkbox" id="wSetCountUp" ${w2.countUp ? 'checked' : ''} title="Цифры плавно переходят к новому значению после боя (меньше секунды, финальное значение точное). При включённом системном «уменьшении движения» анимации нет."> Плавная смена цифр (CountUp)</label></div>
    <h3 class="w-set-lab" id="wLab-wSetScaleQuick">Размер плашки (масштаб): <span id="wSetScaleVal">${wScaleLabel}%</span></h3>
    <input id="wSetScale" type="range" min="90" max="200" step="1" value="${Math.round(wScaleCanon * 100)}" title="Единственный размер плашки: 90–200% (ниже цифры и кнопки нечитаемы), окно и цифры вместе; превью выше меняется сразу, окно настроек не меняется" aria-label="Масштаб виджета" data-unit="%" aria-valuetext="${wScaleLabel}%">
    <div class="w-set-row" id="wSetScaleQuick" role="group" aria-labelledby="wLab-wSetScaleQuick">${[90, 100, 125, 150].map((x) => `<button aria-pressed="${Math.round(wScaleCanon * 100) === x}" data-scale-quick="${x}" class="${Math.round(wScaleCanon * 100) === x ? 'on' : ''}" title="Быстрое значение того же ползунка масштаба">${x}%</button>`).join('')}</div>
    <h3 class="w-set-lab">Непрозрачность фона плашки: <span id="wSetOpVal">${String(Math.round(wOp * 10000) / 100).replace('.', typeof uiLocale === 'function' && uiLocale() === 'en-US' ? '.' : ',') /* П29PD29-PD03 */}%</span></h3>
    <input id="wSetOpacity" type="range" min="0" max="100" step="0.01" value="${Math.round(wOp * 10000) / 100}" data-exact-value="${Math.round(wOp * 10000) / 100}" title="Непрозрачность фона плашки: 100% — сплошной фон, 0% — фона и картинки нет совсем, только цифры и текст. При фоне-картинке ползунок — затемнение картинки: 1% картинка почти без затемнения, 50% картинка видна, 92% сильно затемнена, 100% сплошной тёмный фон. Окно настроек не меняется." aria-label="Непрозрачность фона виджета" data-unit="%" aria-valuetext="${String(Math.round(wOp * 10000) / 100).replace('.', typeof uiLocale === 'function' && uiLocale() === 'en-US' ? '.' : ',') /* П29PD29-PD03 */}%">
    <h3 class="w-set-lab">Непрозрачность цифр: <span id="wSetStatsOpVal">${String(Math.round(wStatsOp * 10000) / 100).replace('.', typeof uiLocale === 'function' && uiLocale() === 'en-US' ? '.' : ',') /* П29PD29-PD03 */}%</span></h3>
    <input id="wSetStatsOpacity" type="range" min="0" max="100" step="0.01" value="${Math.round(wStatsOp * 10000) / 100}" data-exact-value="${Math.round(wStatsOp * 10000) / 100}" title="Непрозрачность цифр и текста плашки: 100% — цифры сплошные, 0% — цифр не видно. Фон и окно настроек не меняются." aria-label="Непрозрачность цифр и текста виджета" data-unit="%" aria-valuetext="${String(Math.round(wStatsOp * 10000) / 100).replace('.', typeof uiLocale === 'function' && uiLocale() === 'en-US' ? '.' : ',') /* П29PD29-PD03 */}%">
    <div><label class="w-set-check"><input type="checkbox" id="wSetLock" ${w2.locked ? 'checked' : ''}> Заблокировать перетаскивание</label>
    <label class="w-set-check"><input type="checkbox" id="wSetIcons" ${w2.icons ? 'checked' : ''}> Иконки вместо подписей</label>
    <label class="w-set-check"><input type="checkbox" id="wSetTilt" ${w2.tilt ? 'checked' : ''}> Tilt-free — скрыть винрейт и серию</label>
    <label class="w-set-check"><input type="checkbox" id="wSetAutoPhase" ${w2.autoPhase ? 'checked' : ''} title="Включено: после боя виджет сам покажет вид «После боя» на 45 секунд и вернётся к вашему виду. Выключено (по умолчанию): вид виджета меняется только вами, результат боя показывает отдельный попап в углу экрана."> Сам переключать вид после боя («После боя» на 45 сек, потом ваш вид)</label></div>
    <h3 class="w-set-lab">Показ виджета</h3>
    <div><label class="w-set-check"><input type="checkbox" id="wSetAutoShow" ${w2.autoShow ? 'checked' : ''}> Показывать виджет при запуске игры</label>
    <label class="w-set-check"><input type="checkbox" id="wSetAutoHide" ${w2.autoHide ? 'checked' : ''}> Скрывать виджет при выходе из игры (даже если открыт вручную)</label>
    <label class="w-set-check"><input type="checkbox" id="wSetClickThrough" ${w2.clickThrough ? 'checked' : ''} title="Сквозной режим: клики проходят к игре только по пустому фону окна виджета. Плашка, ручка перетаскивания и кнопки всегда кликабельны. Показать/скрыть виджет — ${escHtml(w2.toggleHotkeyLabel || 'выключена')}, выход из приложения — ${escHtml(w2.quitHotkeyLabel || 'выключена')}"> Сквозной клик только по пустому фону (кнопки и плашка всегда работают)</label>
    <label class="w-set-check"><input type="checkbox" id="wSetPulse" ${w2.pulse ? 'checked' : ''}> ${typeof S !== 'undefined' && S.settings && S.settings.colorblind ? 'Пульсация плашки и цифр после боя (победа — голубым, поражение — вермильоном)' : 'Пульсация плашки и цифр после боя (победа — зелёным, поражение — красным)'}</label>
    <label class="w-set-check"><input type="checkbox" id="wSetAiAdvice" ${w2.aiAdvice ? 'checked' : ''} title="После боя, при рекорде сессии и серии поражений под цифрами появляется одна строка совета. С включённым ИИ совет пишет ИИ-шлюз по вашим цифрам; если ИИ выключен или шлюз недоступен — локальные правила без сети."> Совет после боя одной строкой</label>
    <label class="w-set-check"><input type="checkbox" id="wSetTiltWarning" ${w2.tiltWarning ? 'checked' : ''} title="При 3 и более поражениях подряд в сессии виджет мягко подскажет сделать паузу. Только по реальным результатам боёв сессии."> Предупреждение о серии поражений (3+ подряд)</label>
    <label class="w-set-check"><input type="checkbox" id="wSetAutoCompact" ${w2.autoCompact ? 'checked' : ''} title="Пока игра запущена, виджет сам становится компактным; после выхода из игры возвращается обычный размер. Если вы сами сменили размер во время игры, ваш выбор уважается до следующего запуска игры. Нужен включённый автодетект игры."> Компактный размер при запущенной игре</label>
    ${w2.autoCompactActive ? '<div class="hint" style="margin-top:4px">Игра запущена — сейчас виджет компактный автоматически. Ручная смена размера отменит это до следующего запуска игры.</div>' : ''}
    <label class="w-set-check"><input type="checkbox" id="wSetSnap" ${w2.snapEdges ? 'checked' : ''} title="После отпускания плашка прилипает к краям и углам экрана."> Прилипать к краям экрана после отпускания</label>
    <label class="w-set-check"><input type="checkbox" id="wSetGoal" ${w2.goalShow ? 'checked' : ''} title="Полоса прогресса дневной цели на плашке. Цель задаётся на вкладке «Сессия»; нет цели — ничего не показывается."> Показывать прогресс дневной цели</label>
    <label class="w-set-check"><input type="checkbox" id="wSetSpark" ${w2.sparkline ? 'checked' : ''} title="Маленькая линия винрейта сессии по боям: точка с первого боя, линия со второго."> Показывать тренд винрейта сессии</label></div>
    <h3 class="w-set-lab">Виды для листания (кнопка видов в шапке и горячая клавиша ${escHtml(w2.viewHotkeyLabel)})</h3>
    <div>${W_ALL_VIEWS.map(([id, label]) => {
      const eff =
        w2.viewsEnabled[id] && (id === 'session' ? showSes : id === 'tanks' ? showTank : true);
      const effCount = W_ALL_VIEWS.filter(
        ([i2]) =>
          w2.viewsEnabled[i2] && (i2 === 'session' ? showSes : i2 === 'tanks' ? showTank : true),
      ).length;
      const last = eff && effCount <= 1;
      return `<label class="w-set-check"><input type="checkbox" id="wViewEn-${id}" data-wview-en="${id}" ${eff ? 'checked' : ''}${last ? ' aria-disabled="true" aria-describedby="wViewLastHint"' : ''}> ${label}</label>`;
    }).join(
      '',
    )}<div class="hint" id="wViewLastHint">Последний включённый вид нельзя выключить: сначала включите другой вид.</div></div>
    <div class="hint" style="margin-top:4px">Горячая клавиша смены вида меняется в настройках приложения (вкладка виджета), там же честно показывается конфликт с другой комбинацией. Правый клик по плашке — меню: вид, копировать статистику, сброс сессии.</div>
    <h3 class="w-set-lab" id="wLab-wSetThWr">Пороги цветов — винрейт % (от высшего порога к низшему)</h3>
    <div class="w-set-row" id="wSetThWr" role="group" aria-labelledby="wLab-wSetThWr">${[0, 1, 2, 3].map((i) => `<input class="w-set-num" type="text" inputmode="decimal" pattern="[0-9]*([.,][0-9]+)?" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done" autocomplete="off" aria-label="Порог винрейта: ${['фиолетовый', 'синий', 'зелёный', 'белый'][i]}" id="wThWinrate-${i}" maxlength="16" data-th="winrate" data-i="${i}" value="${w2.thresholds.winrate[i]}" title="Винрейт: порог ${['фиолетовый', 'синий', 'зелёный', 'белый'][i]}">`).join('')}</div>
    <h3 class="w-set-lab" id="wLab-wSetThDmg">Пороги цветов — ср. урон (от высшего порога к низшему)</h3>
    <div class="w-set-row" id="wSetThDmg" role="group" aria-labelledby="wLab-wSetThDmg">${[0, 1, 2, 3].map((i) => `<input class="w-set-num" type="text" inputmode="numeric" pattern="[0-9]*" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done" autocomplete="off" aria-label="Порог среднего урона: ${['фиолетовый', 'синий', 'зелёный', 'белый'][i]}" id="wThDamage-${i}" maxlength="16" data-th="damage" data-i="${i}" value="${w2.thresholds.damage[i]}" title="Ср. урон: порог ${['фиолетовый', 'синий', 'зелёный', 'белый'][i]}">`).join('')}</div>
    <h3 class="w-set-lab">Конструктор строк — перетаскивайте, ⫯ = разделитель</h3><div class="hint" style="margin-top:2px">Строки показываются в видах «Основной», «Сессия», «Карьера» и «Сессия по танкам» — включённая строка видна на плашке и в превью выше, без данных честное «—». Вид «Минимум» показывает винрейт и урон из конструктора: выключенные строки убирают эти цифры. В видах «До боя» и «После боя» набор цифр фиксированный. Включение строки само переключит превью туда, где она видна. При включённом tilt-free строки винрейта и серии скрыты даже в универсальных видах — в этом и смысл tilt-free.</div>
    <div class="w-rows" id="wSetRows">${w2.rows
      .map((r, ri, rarr) => {
        const d = W2_ROW_DEFS.find((x) => x.id === r.id) || { label: r.id, icon: '•' };
        return `<div class="w-row" draggable="true" data-row="${r.id}" title="Показывается в видах: Основной, Сессия, Карьера, Сессия по танкам${r.id === 'winrate' || r.id === 'damage' ? ', Минимум' : ''}"><span class="w-row-ic" aria-hidden="true">${d.icon}</span><span class="w-row-lb">${escHtml(d.label)}</span><button aria-pressed="${!!r.sep}" data-sep="${r.id}" class="${r.sep ? 'on' : ''}" title="Разделитель после строки" aria-label="Разделитель после строки ${escHtml(d.label)}">⫯</button><button data-up="${r.id}" aria-disabled="${ri === 0}" title="Выше" aria-label="Выше: ${escHtml(d.label)}">↑</button><button data-down="${r.id}" aria-disabled="${ri === rarr.length - 1}" title="Ниже" aria-label="Ниже: ${escHtml(d.label)}">↓</button><input type="checkbox" id="wRowOn-${r.id}" data-rowon="${r.id}" ${r.on ? 'checked' : ''} title="Показывать строку" aria-label="Показывать строку ${escHtml(d.label)}"></div>` /* 2.2.7 (п.8) */;
      })
      .join('')}</div>
    <h3 class="w-set-lab" id="wLab-wSetGrid">Позиция — прилипание к 9 точкам экрана</h3>
    <div class="w-grid9" id="wSetGrid" role="group" aria-labelledby="wLab-wSetGrid">${[0, 1, 2, 3, 4, 5, 6, 7, 8].map((c) => `<button aria-pressed="${w2.gridCell === c}" data-cell="${c}" class="${w2.gridCell === c ? 'on' : ''}" title="Позиция ${['↖', '↑', '↗', '←', '•', '→', '↙', '↓', '↘'][c]}" aria-label="Позиция виджета ${['слева сверху', 'сверху', 'справа сверху', 'слева', 'по центру', 'справа', 'слева снизу', 'снизу', 'справа снизу'][c]}">${['↖', '↑', '↗', '←', '•', '→', '↙', '↓', '↘'][c]}</button>`).join('')}</div>
    <div class="w-set-row" style="margin-top:6px"><button class="w-btn-txt" id="wSetDock">${w2.docked ? 'Развернуть плашку' : 'Свернуть в полоску'}</button></div>
    ${w2.displays && w2.displays.length > 1 ? `<h3 class="w-set-lab" id="wLab-wSetDisplays">Монитор</h3><div class="w-set-row" id="wSetDisplays" role="group" aria-labelledby="wLab-wSetDisplays">${w2.displays.map((d) => `<button aria-pressed="${String(w2.display) === String(d.id)}" data-display="${d.id}" class="${String(w2.display) === String(d.id) ? 'on' : ''}">${escHtml(d.label)}${d.bounds ? ' · ' + d.bounds.width + '×' + d.bounds.height : ''}${d.scaleFactor ? ' · ' + Math.round(d.scaleFactor * 100) + '%' : ''}${d.primary || d.isPrimary ? ' · основной' : ''}${d.bounds ? ' · x=' + d.bounds.x + ', y=' + d.bounds.y : ''}</button>`).join('')}</div>` : ''}
    <h3 class="w-set-lab">Приложение</h3>
    <div><label class="w-set-check"><input type="checkbox" id="wSetAutostart" ${w2.autostart ? 'checked' : ''}> Запускать с Windows (свёрнуто в трей)</label>
    ${w2.autostartState === 'on-visible' ? '<div class="hint" style="margin-top:4px">Запись автозапуска в Windows без --hidden (ручная правка или старая версия): при входе приложение стартует видимым окном, а не свёрнуто в трей. Переключите галочку, чтобы переписать запись со свёрнутым стартом.</div>' : ''} /* DH0846D16-ZO08 */
    ${w2.autostartState === 'disabled-in-windows' ? '<div class="hint" style="margin-top:4px">Автозапуск отключён в Windows (Параметры → Приложения → Автозагрузка), поэтому галочка снята, хотя в приложении он был включён. Включите там или поставьте галочку здесь — приложение само обратно не включает.</div>' : ''}
    ${w2.autostartState === 'portable-missing' ? '<div class="hint" style="margin-top:4px">Файл portable-версии не найден по прежнему пути, поэтому автозапуск не записан (мёртвый путь в Windows не создаём). Запустите приложение из актуального файла и поставьте галочку ещё раз.</div>' : ''}
    ${w2.autostartState === 'write-failed' ? '<div class="hint" style="margin-top:4px">Не удалось изменить автозапуск в Windows: после записи состояние не совпало. Галочка показывает реальное состояние — попробуйте ещё раз.</div>' : ''}
    ${w2.autostartState === 'path-invalid' ? '<div class="hint" style="margin-top:4px">Путь приложения недоступен для автозапуска (нужен локальный диск), поэтому запись не создана.</div>' : ''}
    ${w2.autostartState === 'unknown' ? '<div class="hint" style="margin-top:4px">Состояние автозапуска не удалось прочитать, поэтому галочка не утверждает, что он включён. Попробуйте переключить её или перезапустить приложение.</div>' : ''}
    ${w2.autostartDesired && !w2.autostart ? '<div style="margin-top:4px"><button type="button" class="w-btn-txt" id="wSetAutostartOffDesired">Отменить желание автозапуска</button><div class="hint">В приложении автозапуск включён, но в Windows сейчас не действует. Отмена уберёт желание, чтобы приложение не пыталось включить его снова.</div></div>' : ''}
    <label class="w-set-check"><input type="checkbox" id="wSetProt" ${w2.prot ? 'checked' : ''}> Скрыть виджет и попап после боя из захвата экрана (для стримов)</label></div>
    <h3 class="w-set-lab" id="wLab-wSetCloseBeh">Закрытие окна (X)</h3>
    <div class="w-set-row" id="wSetCloseBeh" role="group" aria-labelledby="wLab-wSetCloseBeh">${[
      ['tray', 'В трей'],
      ['exit', 'Выход'],
      ['ask', 'Спрашивать'],
    ]
      .map(
        ([k, l]) =>
          `<button aria-pressed="${w2.closeBeh === k}" data-closebeh="${k}" class="${w2.closeBeh === k ? 'on' : ''}">${l}</button>`,
      )
      .join('')}</div>
    <label class="w-set-check"><input type="checkbox" id="wSetMinimizeToTray" ${w2.minimizeToTray ? 'checked' : ''} title="Сворачивание главного окна прячет его в трей; вернуть — кликом по значку в трее или повторным запуском приложения (например, закреплённым значком). По умолчанию выключено."> Сворачивать главное окно в трей</label>
    <div class="hint" style="margin-top:6px">Поверх игры виджет виден только в безрамочном режиме Blitz (настройки игры → режим окна → «Без рамки»).</div>
    <h3 class="w-set-lab" id="wLab-wSetAccents">Цвет акцента виджета</h3>
    <div class="w-set-row" id="wSetAccents" role="group" aria-labelledby="wLab-wSetAccents">${ACCENTS.map(
      ([k, l]) => {
        const chip =
          {
            orange: '#ff7a1a',
            blue: '#4da3ff',
            green: '#2fbf71',
            purple: '#a78bfa',
            red: '#f87171',
          }[k] || '#8a97a5';
        const on = k === wAccent;
        return `<button data-accent="${k}" class="${on ? 'on' : ''}" aria-pressed="${on}" style="--chip:${chip}"><span class="w-chip-dot"></span>${on ? '<span class="w-chip-check">✓</span>' : ''}${l}</button>`;
      },
    ).join('')}</div>
    <h3 class="w-set-lab" id="wLab-wSetBgs">Фон плашки</h3>
    <div class="w-set-row" id="wSetBgs" role="group" aria-labelledby="wLab-wSetBgs">${BGS.map(([k, l]) => `<button aria-pressed="${k === wBg}" data-bg="${k}" class="${k === wBg ? 'on' : ''}">${l}</button>`).join('')}</div>
    <h3 class="w-set-lab" id="wLab-wSetPalettes">Палитра плашки</h3>
    <div class="w-set-row" id="wSetPalettes" role="group" aria-labelledby="wLab-wSetPalettes">${[
      ['', 'Как было'],
      ['premium', 'Премиум тёмная'],
      ['military', 'Военная'],
      ['neon', 'Неон'],
      ['light', 'Светлая'],
      ['emerald', 'Изумрудная'],
      ['ice', 'Ледяная'],
      ['custom', 'Своя палитра'],
    ]
      .map(
        ([k, l]) =>
          `<button aria-pressed="${k === ((S.settings && S.settings.widgetPalette) || '')}" data-wpalette-set="${k}" class="${k === ((S.settings && S.settings.widgetPalette) || '') ? 'on' : ''}" title="Палитра плашки виджета${k === 'light' || (k === 'custom' && wCustomLight) ? ' (светлая палитра с фоном «С картинкой танка» не применяется — картинка тёмная)' : ''}">${l}</button>`,
      )
      .join('')}</div>
    ${wBg === 'tank' && wPalLight ? '<div class="hint" role="status">Светлая палитра с фоном-картинкой танка не применяется: картинка тёмная. Выберите тёмный фон плашки или тёмную палитру — выбранные цвета сохранены и вернутся.</div>' : ''}
    <h3 class="w-set-lab" id="wLab-wSetCustomPalette">Своя палитра плашки (фон / текст / акцент)</h3>
    <div class="w-set-row" id="wSetCustomPalette" role="group" aria-labelledby="wLab-wSetCustomPalette">${(() => {
      const cp =
        (typeof window !== 'undefined' && window.__wCustomPaletteDraft) ||
        S.settings?.widgetCustomPalette ||
        {}; // П25CL-PN04 черновик тройки
      const hex = (v, d) =>
        typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v.trim())
          ? v.trim()
          : typeof v === 'string' && /^#[0-9a-f]{3}$/i.test(v.trim())
            ? '#' +
              v
                .trim()
                .slice(1)
                .toLowerCase()
                .split('')
                .map((c) => c + c)
                .join('') /* DH2026D16-ZII04 */
            : d; /* DH2026D16-ZII04 */
      return [
        ['bg', 'Фон', hex(cp.bg, '#101827')],
        ['text', 'Текст', hex(cp.text, '#eef3fa')],
        ['accent', 'Акцент', hex(cp.accent, '#f7c948')],
      ]
        .map(
          ([k, l, v]) =>
            `<label class="w-set-check">${l} <input type="color" data-custom-palette="${k}" value="${v}" aria-label="Своя палитра: ${l.toLowerCase()}"></label>`,
        )
        .join('');
    })()}</div>
    <div class="hint" id="wCustomPaletteMsg" role="status" aria-live="polite">Своя палитра применяется сразу; если цвета подогнаны до контраста 4,5:1, в полях и в настройках остаются применённые цвета.</div>
    <div style="margin-top:10px"><button class="w-btn-txt" id="wSetResetPos" title="Вернуть виджет в правый верхний угол экрана, масштаб 100%, выключить сквозной режим и блокировку">⟲ Сбросить позицию и размер</button></div>
    <h3 class="w-set-lab">Сброс</h3>
    <div><button class="w-btn-txt" id="wSetResetWidget" title="Вернуть все настройки виджета к значениям по умолчанию: вид, строки, размер, прозрачность, акцент, позиция. Аккаунт, сессия и лицензия не тронуты.">Сбросить настройки виджета</button></div>
    <div class="hint" style="margin-top:4px">Только виджет: вид, строки и раскладка, размер, прозрачность фона и цифр, акцент, позиция, виды для листания, автовид и пульс вернутся к значениям по умолчанию, мои наборы настроек будут удалены. Аккаунт, сессия, лицензия, ключ и остальные настройки приложения не тронуты. Перед сбросом приложение спросит подтверждение.</div>
    <div class="hint w-note" style="margin-top:6px">Виджет перетаскивается за любую область плашки (цифры, строки, ручку; кроме полей, меню и панели настроек), позиция запоминается.</div>
  </div>`;
}
