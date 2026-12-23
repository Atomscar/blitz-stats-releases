// win-env230.js — MAXC1/3–11-230: честные политики Windows-окружения.
// Чистые функции без Electron: диагностика/тесты получают вердикт и
// текст, а живая проверка на Windows остаётся отдельным остатком и
// здесь не имитируется. Ничего не отключает и не обходит защиту.
const NO_DATA = '—';
const fin = (v) => typeof v === 'number' && Number.isFinite(v);
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
// MAXC1/ПSKILL1: SAC и SmartScreen — разные ветки. У SAC нет кнопки
// «Выполнить в любом случае» и per-app исключения; MSIX пока не
// опубликован, поэтому обещать установку из Store нельзя.
function installBlockGuide(input) {
  const i = obj(input);
  if (i.sacState === 1 || i.sacState === 'on') {
    return {
      kind: 'sac',
      canRunAnyway: false,
      detail:
        'Smart App Control включён: Windows блокирует неподписанный установщик, ' +
        'кнопки «Выполнить в любом случае» и исключения для одного приложения нет.',
      action:
        'Версии из Microsoft Store (MSIX) пока нет — не опубликована. Не отключайте ' +
        'Smart App Control ради установщика: обратно он включается только ' +
        'переустановкой Windows (Windows 11, включая 24H2 Home/Pro). Уже установленная ' +
        'копия продолжает работать; блокируется новая установка/обновление установщиком.',
    };
  }
  if (i.sacState === 2 || i.sacState === 'evaluation') {
    return {
      kind: 'sac-evaluation',
      canRunAnyway: null,
      detail: 'Smart App Control в режиме оценки: Windows ещё решает, включать ли его.',
      action:
        'Ничего отключать не нужно; если SAC включится, неподписанный установщик может быть заблокирован.',
    };
  }
  if (i.smartScreen === true) {
    return {
      kind: 'smartscreen',
      canRunAnyway: true,
      detail: 'SmartScreen предупреждает о неизвестном издателе — это не Smart App Control.',
      action:
        'Если файл взят из официального релиза Blitz Stats: «Подробнее» → «Выполнить в любом случае».',
    };
  }
  return {
    kind: 'unknown',
    canRunAnyway: null,
    detail: 'Причина блокировки не прочитана — проверка не выполнена.',
    action: 'Пришлите точный текст окна Windows и отчёт из диагностики; защиту не отключайте.',
  };
}
// MAXC3: репутация — процесс релиза, а не обещание в приложении.
const REPUTATION_POLICY = Object.freeze({
  evInstantReputation: false,
  note:
    'EV-сертификат с марта 2024 мгновенной SmartScreen-репутации не даёт: ' +
    'репутация копится загрузками. Хэш каждого релизного Setup и каждого ' +
    'релизного Portable отправляется в Microsoft Security Intelligence как ' +
    'Software developer до переключения канала отдельными заявками: репутация ' +
    'Setup переносимый файл не покрывает. Submission ID Setup и submission ID ' +
    'Portable записываются в чеклист поименно; подпись не покупается без ' +
    'решения владельца.',
  submissionIds: Object.freeze({ setup: null, portable: null }),
  submissionId: null,
}); /* П23BP234 QC 14:04 */
function clampBoundsToWorkArea(bounds, workArea) {
  const rawB = obj(bounds);
  const rawWa = obj(workArea);
  const b = {
    x: rawB.x,
    y: rawB.y,
    width: fin(rawB.width) ? rawB.width : rawB.w,
    height: fin(rawB.height) ? rawB.height : rawB.h,
  }; /* DH2146D16-ZJE02 */
  const wa = {
    x: rawWa.x,
    y: rawWa.y,
    width: fin(rawWa.width) ? rawWa.width : rawWa.w,
    height: fin(rawWa.height) ? rawWa.height : rawWa.h,
  };
  if (![b.x, b.y, b.width, b.height, wa.x, wa.y, wa.width, wa.height].every(fin)) return null;
  if (b.width <= 0 || b.height <= 0 || wa.width <= 0 || wa.height <= 0) return null;
  // MAX-COV MC5-230: дробная workArea — размер floor, окно не выходит
  // за границу на долю DIP; целая workArea не меняется.
  const width = Math.min(Math.round(b.width), Math.floor(wa.width));
  const height = Math.min(Math.round(b.height), Math.floor(wa.height));
  if (width <= 0 || height <= 0) return null;
  return {
    x: Math.max(wa.x, Math.min(Math.round(b.x), wa.x + wa.width - width)),
    y: Math.max(wa.y, Math.min(Math.round(b.y), wa.y + wa.height - height)),
    width,
    height,
  };
}
// MAXC4: скрытое создание на целевом дисплее, setBounds после показа,
// сверка getBounds ±2 DIP. DIP-размер не зависит от scaleFactor primary.
function twoPassBoundsPlan(input) {
  const i = obj(input);
  const target = clampBoundsToWorkArea(i.bounds, i.workArea);
  if (!target) return { ok: false, reason: 'нет валидных bounds/workArea целевого дисплея' };
  if (fin(i.scaleFactor) && i.scaleFactor > 0 && i.scaleFactor < 0.25)
    return { ok: false, reason: 'scaleFactor вне разумного диапазона' };
  const sf = fin(i.scaleFactor) && i.scaleFactor > 0 ? Math.min(i.scaleFactor, 4) : 1;
  return {
    ok: true,
    createHidden: true,
    target,
    physical: {
      width: Math.max(1, Math.round(target.width * sf)),
      height: Math.max(1, Math.round(target.height * sf)),
    },
    steps: [
      'create-hidden-on-target-display',
      'show-inactive',
      'setBounds(target)',
      'verify-getBounds±2',
    ],
    toleranceDip: 2,
  };
}
function boundsWithinTolerance(actual, target, tolerance) {
  const a = obj(actual);
  const t = obj(target);
  const tol = fin(tolerance) && tolerance >= 0 ? tolerance : 2;
  return ['x', 'y', 'width', 'height'].every(
    (k) => fin(a[k]) && fin(t[k]) && Math.abs(a[k] - t[k]) <= tol,
  );
}
// MAXC9: RDP/display churn — clamp на живой дисплей с сохранением
// размера; maximized восстанавливается только на своём дисплее.
function displayChurnPlan(input) {
  const i = obj(input);
  const displays = Array.isArray(i.displays) ? i.displays.filter((d) => d?.workArea) : [];
  if (!displays.length)
    return { ok: false, reason: 'нет живых дисплеев — окно не двигаем вслепую' };
  const b = obj(i.bounds);
  // MAX-COV MC6-230: «на дисплее» — пересечение ≥50% площади окна, не
  // одна точка угла; подпись не врёт про сохранённый размер при ужатии.
  const area =
    fin(b.width) && fin(b.height) && b.width > 0 && b.height > 0 ? b.width * b.height : 0;
  let inside = null;
  let bestOverlap = 0;
  let bestDisplay = null;
  if (area > 0 && fin(b.x) && fin(b.y)) {
    for (const d of displays) {
      const wa = d.workArea;
      const ox = Math.max(0, Math.min(b.x + b.width, wa.x + wa.width) - Math.max(b.x, wa.x));
      const oy = Math.max(0, Math.min(b.y + b.height, wa.y + wa.height) - Math.max(b.y, wa.y));
      if (ox * oy > bestOverlap) {
        bestOverlap = ox * oy;
        bestDisplay = d;
        inside = ox * oy >= area / 2 ? d : null;
      }
    }
  }
  const partial = !inside && bestOverlap > 0 ? bestDisplay : null;
  const chosen = inside || partial || displays.find((d) => d.primary) || displays[0];
  const target = clampBoundsToWorkArea(b, chosen.workArea);
  if (!target) return { ok: false, reason: 'нет валидных bounds окна' };
  const shrunk = target.width < b.width || target.height < b.height;
  return {
    ok: true,
    moved: !inside || target.x !== b.x || target.y !== b.y,
    displayId: chosen.id == null ? null : chosen.id,
    target,
    restoreMaximized: !!i.wasMaximized && !!inside && !shrunk,
    note: inside
      ? shrunk
        ? 'Окно на живом дисплее; ужато под рабочую область.'
        : 'Окно на живом дисплее; размер сохранён.'
      : partial
        ? shrunk
          ? 'Окно частично вне рабочей области живого дисплея; возвращено в неё и ужато под рабочую область.'
          : 'Окно частично вне рабочей области живого дисплея; возвращено в неё с сохранением размера.'
        : shrunk
          ? 'Свой дисплей исчез (RDP/отключение): окно честно перенесено на ' +
            (chosen.primary ? 'основной' : 'доступный') +
            ' дисплей и ужато под его рабочую область.'
          : 'Свой дисплей исчез (RDP/отключение): окно честно перенесено на ' +
            (chosen.primary ? 'основной' : 'доступный') +
            ' дисплей с сохранением размера.',
  };
}
// MAXC5: три сетевых пути поимённо; сертификат не принимается вслепую.
function proxyPathsVerdict(input) {
  const i = obj(input);
  const paths = ['renderer', 'main', 'updater'].map((name) => ({
    name,
    state: i[name] === true ? 'ok' : i[name] === false ? 'fail' : 'unknown',
  }));
  const failed = paths.filter((p) => p.state === 'fail').map((p) => p.name);
  const unknown = paths.filter((p) => p.state === 'unknown').map((p) => p.name);
  return {
    policy:
      "session.setProxy({mode:'system'}) на defaultSession и partition 'electron-updater'; заданный прокси fail-closed без прямого обхода",
    certificateError: 'reject (callback(false)), честный экран/лог с хостом',
    nodeExtraCaCerts:
      'При fuse NodeOptions=off NODE_EXTRA_CA_CERTS не гарантируется: корпоративный CA ' +
      'должен быть в системном хранилище Windows, иначе путь честно называется упавшим.',
    paths,
    failed,
    unknown,
    ok: failed.length === 0 && unknown.length === 0,
    detail: failed.length
      ? 'Не работает сетевой путь: ' + failed.join(', ') + ' (проверьте системный прокси/PAC и CA).'
      : unknown.length
        ? 'Не проверен сетевой путь: ' + unknown.join(', ') + '.'
        : 'Renderer, main и updater работают через системный прокси.',
  };
}
// MAXC6: read-back манифеста и бюджет пути; живой глубокий профиль — smoke.
function longPathCheck(input) {
  const i = obj(input);
  // MAX-COV MC7-230: XML-комментарии манифеста не дают false positive.
  const manifest =
    typeof i.manifestText === 'string' ? i.manifestText.replace(/<[!]--[\s\S]*?-->/g, '') : '';
  const profile = typeof i.profilePath === 'string' ? i.profilePath : '';
  const budget = fin(i.budget) && i.budget > 0 ? i.budget : 240;
  return {
    nsisLongPathAware: /ManifestLongPathAware\s+true/i.test(manifest),
    appLongPathAware: /<longPathAware>\s*true\s*<\/longPathAware>/i.test(manifest),
    profileLength: profile.length,
    deepProfile: profile.length > 200,
    withinBudget: profile.length > 0 && profile.length <= budget,
    budget,
    note:
      'Длинный профиль (>200 символов) проверяется живым smoke: установка, OTA-копирование, ' +
      'ярлыки и деинсталл. Локально доказуемы только манифест read-back и бюджет пути.',
  };
}
// MAXC7: собственный попап — основной канал; toast при DND не доставка.
function dndDeliveryVerdict(input) {
  const i = obj(input);
  const popupShown = i.popupShown === true;
  return {
    primary: 'own-popup-alwaysOnTop',
    toastIsDelivery: false,
    delivered: popupShown,
    detail: popupShown
      ? 'Постбоевой попап показан поверх игры; системное уведомление — только дубль.'
      : 'Попап не показан: системное уведомление при «Не беспокоить» доставкой не считается.',
    action:
      'Если нужны именно системные уведомления: Параметры Windows → Система → Уведомления → ' +
      'приоритетные уведомления для Blitz Stats. Попап приложения от DND не зависит.',
  };
}
// MAXC8: OneDrive placeholder / Controlled Folder Access — понятная ошибка.
function cloudFileErrorVerdict(input) {
  const i = obj(input);
  const text =
    (typeof i.code === 'string' ? i.code : '') +
    ' ' +
    (typeof i.message === 'string' ? i.message : '');
  if (i.placeholder === true || /cloud|onedrive|placeholder|0x8007016a|ERROR_CLOUD/i.test(text)) {
    return {
      kind: 'onedrive-placeholder',
      detail: 'Файл в облаке OneDrive и сейчас недоступен офлайн (placeholder без сети).',
      action:
        'Подключите интернет или в OneDrive выберите «Всегда хранить на этом устройстве», затем повторите.',
      retryable: true,
    };
  }
  if (
    i.cfa === true ||
    /controlled folder|ransomware protection|0x80070005|EPERM|EACCES/i.test(text)
  ) {
    return {
      kind: 'controlled-folder-access',
      detail: 'Запись могла заблокировать защита Windows Controlled Folder Access.',
      action:
        'Параметры Windows → Конфиденциальность и безопасность → Безопасность Windows → ' +
        'Защита от вирусов и угроз → Управляемый доступ к папкам → разрешить Blitz Stats, ' +
        'или экспортируйте в другую папку. Защиту целиком не отключайте.',
      retryable: true,
    };
  }
  return {
    kind: 'unknown',
    detail: 'Причина ошибки файла не распознана — проверка не выполнена.',
    action: 'Повторите; если повторяется, пришлите отчёт из диагностики.',
    retryable: false,
  };
}
// MAXC10: Win10 22H2 — EOL/ESU, не «как Win11»; трей не единственный выход.
function osPolicy(input) {
  const i = obj(input);
  const build = fin(i.build) ? i.build : null;
  const isWin11 = build != null && build >= 22000;
  const isWin10 = build != null && build >= 10240 && build < 22000;
  return {
    os: isWin11 ? 'windows-11' : isWin10 ? 'windows-10' : 'unknown',
    supported: isWin11 ? true : isWin10 ? 'legacy' : null,
    detail: isWin11
      ? 'Windows 11 — основная поддерживаемая система.'
      : isWin10
        ? // MAX-COV MC8-230: 22H2 — только сборка 19045; старые сборки
          // Windows 10 не подписываются финальной версией.
          build === 19045
          ? 'Windows 10 22H2: поддержка Microsoft завершена 14 октября 2025, ESU — до 2027. ' +
            'Blitz Stats может работать, но функции Windows 11 (SAC/MSIX) недоступны.'
          : 'Windows 10 (сборка ' +
            build +
            '): поддержка этой сборки завершена, финальный EOL Windows 10 — 14 октября 2025, ESU — до 2027. ' +
            'Blitz Stats может работать, но функции Windows 11 (SAC/MSIX) недоступны.'
        : 'Версия Windows не прочитана — требования не подтверждены.',
    textSizeNote:
      'Размер текста Windows 150/225% проверяется скриншотами buyer-аудита; локально ' +
      'гарантируется только прокрутка панелей (max-height) и отсутствие обрезки подписей.',
    trayNote:
      'Иконка в трее может скрыться за стрелкой ^: выход и виджет доступны также из окна ' +
      'приложения, трей — не единственный выход.',
  };
}
// MAXC11 (условный): Rich Presence есть — чеклист перебора, не живой клиент.
function discordRpcPlan(input) {
  const i = obj(input);
  if (i.enabled !== true) {
    return { active: false, note: 'Discord Rich Presence выключен — чеклист не применяется.' };
  }
  const candidates = [];
  for (let n = 0; n <= 9; n += 1) candidates.push('discord-ipc-' + n);
  return {
    active: true,
    candidates,
    rules: [
      'перебор discord-ipc-0..9, первый ответивший handshake — выбранный клиент',
      'Stable и Canary одновременно: не уходить в чужой клиент молча, выбранный называть в диагностике',
      'elevated/non-elevated mismatch: честная ошибка, не бесконечный reconnect',
      'Activity Privacy выключена: presence не показывается, это не ошибка приложения',
      'reconnect с backoff, очистка presence при выходе (clearActivity до destroy)',
    ],
    liveCheck: 'Живой Discord-клиент на Windows — остаток, локально не доказывается.',
  };
}
// ПEXTAI5: кольца выпуска; канал последним, откат только испытанный.
function releaseRingsPlan(input) {
  const i = obj(input);
  const rings = ['ring0-owner-pc', 'staging', 'percent-100'];
  const done = Array.isArray(i.done) ? i.done.filter((r) => rings.includes(r)) : [];
  const next = rings.find((r) => !done.includes(r)) || null;
  return {
    rings,
    done,
    next,
    channelLast: true,
    stopCriteria: [
      'красный buyer-аудит упакованного exe',
      'провал аттестации/SBOM или подписи канала',
      'дефект установки/OTA/секретов/лицензии/цифр на кольце',
    ],
    rollback:
      i.rollbackTested === true
        ? 'испытан'
        : NO_DATA + ' (откат не испытан — кольцо дальше не открывается)',
    canSwitchChannel: next === null && i.attestationOk === true && i.rollbackTested === true,
  };
}
// MAXC5: PAC-ответ разбирается честно (DIRECT/PROXY host:port),
// мусор не превращается в прокси. Секреты из PAC не вытаскиваем:
// возвращаем только тип и host:port прокси, без URL/путей/запросов.
function pacProxyDecision(pacText, url) {
  const text = typeof pacText === 'string' ? pacText.slice(0, 65536) : '';
  let host = '';
  try {
    host = new URL(String(url || '')).hostname;
  } catch {
    host = '';
  }
  if (!text || !host) return { kind: 'unknown', detail: 'Нет PAC или адреса — путь не проверен.' };
  // MAX-COV MC9-230: комментарии не побеждают настоящий return; список
  // fallback «PROXY host:port; DIRECT» и IPv6-прокси распознаются.
  const code = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:"'])\/\/[^\n]*/g, '$1');
  const answers = [...code.matchAll(/return\s+["']([^"']+)["']/g)].map((x) =>
    x[1].split(';')[0].trim(),
  );
  // Условный PAC статически не вычисляется: первый return может быть
  // не для этого хоста. Разные ответы при условии — честно unknown.
  const conditional = /\bif\s*\(|\belse\b|\bswitch\s*\(|\?[^:;]+:/.test(code);
  if (conditional && new Set(answers.map((a) => a.toUpperCase())).size > 1)
    return {
      kind: 'unknown',
      host,
      detail: 'PAC условный — путь для этого хоста статически не проверен.',
    };
  const answer = answers.length ? answers[0] : '';
  if (/^DIRECT$/i.test(answer)) return { kind: 'direct', host };
  const px = answer.match(
    /^(?:PROXY|HTTPS|SOCKS5?)\s+(?:\[([0-9a-f:]+)\]|([a-z0-9.-]+)):(\d{1,5})$/i,
  );
  if (px && +px[3] >= 1 && +px[3] <= 65535)
    return { kind: 'proxy', host, proxyHost: (px[1] || px[2]).toLowerCase(), proxyPort: +px[3] };
  return {
    kind: 'unknown',
    host,
    detail: 'PAC-ответ не распознан — честно «не проверен», не DIRECT.',
  };
}
// MAXC5: ошибка сертификата — отказ и честный экран: только хост и
// код ошибки, без URL с параметрами (там могут быть ключи), без
// предложения «принять всё равно».
function certificateErrorModel(input) {
  const i = obj(input);
  let host = '';
  try {
    host = new URL(String(i.url || '')).hostname;
  } catch {
    host = '';
  }
  const code = typeof i.error === 'string' && /^[A-Z0-9_:-]{1,64}$/i.test(i.error) ? i.error : null;
  return {
    accept: false,
    host: host || null,
    code,
    message:
      'Соединение отклонено: сертификат ' +
      (host || 'сервера') +
      ' не прошёл проверку' +
      (code ? ' (' + code + ')' : '') +
      '. Если в сети корпоративный прокси со своим CA — установите CA в системное хранилище Windows; приложение сертификат вслепую не принимает.',
  };
}
// MAXC5: диагностика трёх путей по отдельности по результатам проб;
// каждая проба — {ok:true|false|null, detail}. Упавший называется.
function scrubProxyDetail(v) {
  if (typeof v !== 'string') return null;
  return v
    .slice(0, 1024)
    .replace(/(\b[a-z][a-z0-9+.-]*:\/\/)[^\s/]*@/gi, '$1[скрыто]@')
    .replace(
      /(?<![A-Za-z0-9_-])(?!(?:author|token[_-]?count|hotkeys?|keyboard|keybinds?|monkey|hockey|donkey|turkey)["']?\s*(?:[:=]|\s))([A-Za-z0-9_-]{0,64}(?:token|secret|password|passwd|api[-_]?key|access[-_]?key|private[-_]?key|credential|auth|hwid|session|cookie|bearer|jwt|key)[A-Za-z0-9_-]{0,64})(["']?\s*(?:[:=]|\bis\b)\s*)("[^"]*"|'[^']*'|[^\s"',;&}]+)/gi,
      '$1$2[скрыто]',
    )
    .replace(/\b(bearer|basic)\s+\S+/gi, '$1 [скрыто]')
    .slice(0, 200);
}
function proxyDiagnostics(probes) {
  const i = obj(probes);
  const names = {
    renderer: 'интерфейс (renderer)',
    main: 'главный процесс (main)',
    updater: 'обновления (updater)',
  };
  const paths = Object.keys(names).map((name) => {
    const pr = obj(i[name]);
    return {
      name,
      label: names[name],
      state: pr.ok === true ? 'ok' : pr.ok === false ? 'fail' : 'unknown',
      detail: scrubProxyDetail(pr.detail),
    };
  });
  const failed = paths.filter((x) => x.state === 'fail');
  const unknown = paths.filter((x) => x.state === 'unknown');
  return {
    paths,
    failed: failed.map((x) => x.name),
    unknown: unknown.map((x) => x.name),
    ok: failed.length === 0 && unknown.length === 0,
    policy:
      "session.setProxy({mode:'system'}) на defaultSession (renderer, main Electron net) и на partition-сессии 'electron-updater' (netSession electron-updater 6.8.11 — НЕ defaultSession, A15): все три пути системным прокси/PAC и Windows CA; заданный прокси обязателен (fail-closed, прямого обхода нет)",
    detail: failed.length
      ? 'Не работает: ' +
        failed.map((x) => x.label).join(', ') +
        '. Проверьте системный прокси/PAC и CA в хранилище Windows.'
      : unknown.length
        ? 'Не проверено: ' + unknown.map((x) => x.label).join(', ') + '.'
        : 'Все три пути (renderer, main, updater) работают через системную сетевую политику.',
  };
}
// MAXC5: секция диагностики по пробе resolveProxy (без сетевого
// запроса и без хоста прокси в отчёте — только вид решения).
function proxySection(probes) {
  const diag = proxyDiagnostics(probes);
  const decision = obj(probes).decision;
  const kind =
    decision === 'proxy'
      ? 'системный прокси/PAC задан'
      : decision === 'direct'
        ? 'прямое соединение (DIRECT)'
        : decision === 'error'
          ? 'resolveProxy упал'
          : 'решение прокси неизвестно';
  return {
    status: diag.failed.length ? 'warn' : null,
    detail: 'Прокси (проба resolveProxy, без запроса в сеть): ' + kind + '. ' + diag.detail,
    action: diag.failed.length
      ? 'Проверьте системный прокси/PAC и CA в хранилище Windows; упавший путь назван в detail.'
      : '',
    failed: diag.failed,
    unknown: diag.unknown,
  };
}
// MAXC5/ПRUN8: вписать секции прокси/contentTracing в существующие
// проверки диагностики (internet/memory), без новых id схемы.
function applyNetDiagSections(checks, proxyState, tracingState, tracingSection, stateOf) {
  const list = Array.isArray(checks) ? checks : [];
  const findCheck = (id) =>
    list.find((x) => {
      try {
        return !!x && typeof x === 'object' && x.id === id;
      } catch (_e) {
        return false;
      }
    });
  const c = proxyState && findCheck('internet');
  if (c) {
    const sec = proxySection(proxyState);
    c.detail = [scrubProxyDetail(c.detail), sec.detail].filter(Boolean).join(' ');
    if (sec.status === 'warn' && c.status === 'ok') {
      c.status = 'warn';
      try {
        c.state = typeof stateOf === 'function' ? stateOf('warn') : 'warn';
      } catch (_e) {
        c.state = 'warn';
      }
      c.action = sec.action;
    }
  }
  const m = tracingState && findCheck('memory');
  if (m && typeof tracingSection === 'function') {
    let traceDetail = null;
    try {
      const ts = tracingSection(tracingState);
      traceDetail = ts && typeof ts === 'object' ? scrubProxyDetail(ts.detail) : null;
    } catch (_e) {
      traceDetail = null;
    }
    m.detail = [scrubProxyDetail(m.detail), traceDetail].filter(Boolean).join(' ');
  }
  return list;
}
// B15-230: сборка Windows из os.release() («10.0.19045» -> 19045);
// мусор/не-Windows — null, подпись не выдумывается.
function parseOsBuild(release) {
  const m = /^10\.0\.(\d{4,6})(?:\.\d+)?$/.exec(String(release || '').trim());
  return m ? Number(m[1]) : null;
}
// B15-230: честная подпись Win10/Win11 в существующей проверке
// smart-app-control, без нового id и без блока: статус не ухудшается,
// Win10 не запрещается — только называется ограничение (EOL/ESU).
function applyOsDiagSection(checks, osState) {
  const list = Array.isArray(checks) ? checks : [];
  const s = obj(osState);
  if (s.platform !== 'win32') return list;
  const c = list.find((x) => {
    try {
      return !!x && typeof x === 'object' && x.id === 'smart-app-control';
    } catch (_e) {
      return false;
    }
  });
  if (!c) return list;
  const build = fin(s.build) ? s.build : parseOsBuild(s.release);
  const pol = osPolicy({ build });
  c.detail = [c.detail, pol.detail].filter(Boolean).join(' ');
  return list;
}
module.exports = {
  NO_DATA,
  installBlockGuide,
  REPUTATION_POLICY,
  clampBoundsToWorkArea,
  twoPassBoundsPlan,
  boundsWithinTolerance,
  displayChurnPlan,
  proxyPathsVerdict,
  pacProxyDecision,
  certificateErrorModel,
  proxyDiagnostics,
  proxySection,
  applyNetDiagSections,
  longPathCheck,
  dndDeliveryVerdict,
  cloudFileErrorVerdict,
  osPolicy,
  parseOsBuild,
  applyOsDiagSection,
  discordRpcPlan,
  releaseRingsPlan,
};
