// Политика разрешений Electron (фаза 23, фронт F; находка №1204).
// Deny-by-default на каждой сессии: без обработчиков Electron одобряет
// запросы разрешений сам, а check-путь без обработчика возвращает granted.
// Единственное нужное приложению разрешение — clipboard-sanitized-write
// локального рендерера (копирование ника/карточки, navigator.clipboard);
// удалённому origin (окно входа Wargaming, партиция persist:wg-auth) оно
// не выдаётся. Уведомления идут из main-процесса (Electron Notification),
// камера/микрофон/геолокация приложению не нужны. Чистый модуль без
// require('electron'): сессии передаются снаружи, тестируется в Node.

const ALLOWED_PERMISSIONS = ['clipboard-sanitized-write'];
// Все партиции приложения: окно входа WG (удалённая страница) и
// electron-updater (своя сессия, не default). Будущие сессии закрывает
// хук session-created в installPermissionPolicyOnAll.
// П29PK29-PK10: сессия входа эфемерная ('wg-auth' без persist:),
// legacy persist-партиция в списке только для deny+чистки старых кук.
const KNOWN_PARTITIONS = ['wg-auth', 'persist:wg-auth', 'electron-updater'];
const installed = new WeakSet();
let dialogInFlight = false; // DH1619-KH02
let dialogLastAt = 0;
let dialogSuppressed = 0;

// DH1619-KH04: локальный рендерер — точный каталог renderer приложения
// (модуль лежит рядом с ним в src-build/asar), а не любой file://.
// file с чужим хостом и произвольные локальные файлы вне приложения — отказ.
const path = require('node:path');
const APP_RENDERER_DIR = path.join(__dirname, 'renderer').replace(/\\/g, '/').toLowerCase();
function isLocalOrigin(originOrUrl) {
  if (typeof originOrUrl !== 'string') return false;
  let u;
  try {
    u = new URL(originOrUrl);
  } catch (_e) {
    return false;
  }
  if (u.protocol !== 'file:' || (u.hostname && u.hostname !== 'localhost')) return false;
  let p;
  try {
    p = decodeURIComponent(u.pathname || '');
  } catch (_e) {
    return false;
  }
  // П28MS28-MS06: ADS-двоеточие, NUL/управляющие и хвостовые точка/пробел
  // сегмента (Windows их срезает) — не локальный renderer, отказ.
  // biome-ignore lint/suspicious/noControlCharactersInRegex: управляющие символы запрещены намеренно
  if (/[\u0000-\u001f\u007f]/.test(p)) return false;
  const rawSegs = p.replace(/\\/g, '/').split('/');
  const badSeg = (seg, i) =>
    (seg.includes(':') && !(i <= 1 && /^[a-zA-Z]:$/.test(seg))) ||
    (seg !== '.' && seg !== '..' && /[. ]$/.test(seg));
  if (rawSegs.some(badSeg)) return false;
  p = p.replace(/\\/g, '/').toLowerCase();
  // DH1714-LO01: сегменты нормализуются ПОСЛЕ декодирования: закодированный
  // %2e%2e%2f становится ../ и выход за каталог renderer отклоняется.
  const normalizeSegs = (v) => {
    const out = [];
    for (const seg of v.split('/')) {
      if (!seg || seg === '.') continue;
      if (seg === '..') {
        if (!out.length) return null;
        out.pop();
        continue;
      }
      out.push(seg);
    }
    return (v.startsWith('/') ? '/' : '') + out.join('/');
  };
  const root = normalizeSegs(APP_RENDERER_DIR.replace(/^\//, ''));
  const norm = normalizeSegs(p.replace(/^\/(?=[a-z]:\/)/, ''));
  const abs = normalizeSegs(p);
  const rootAbs = normalizeSegs(APP_RENDERER_DIR);
  return (
    (!!norm && !!root && (norm === root || norm.startsWith(root + '/'))) ||
    (!!abs && !!rootAbs && (abs === rootAbs || abs.startsWith(rootAbs + '/')))
  );
}

// П29PK29-PK02: CSP 'self' на file:// не ограничивает каталог —
// подресурсы локальных окон режет webRequest-guard в main по этому
// чистому предикату: только файлы внутри каталога приложения
// (appDir = __dirname main, в asar — app.asar), traversal/ADS/чужие
// хосты/кодированные выходы — отказ, как isLocalOrigin выше.
function isAppFileUrl(url, appDir) {
  if (typeof url !== 'string' || typeof appDir !== 'string' || !appDir) return false;
  let u;
  try {
    u = new URL(url);
  } catch (_e) {
    return false;
  }
  if (u.protocol !== 'file:' || (u.hostname && u.hostname !== 'localhost')) return false;
  let p;
  try {
    p = decodeURIComponent(u.pathname || '');
  } catch (_e) {
    return false;
  }
  // biome-ignore lint/suspicious/noControlCharactersInRegex: управляющие символы запрещены намеренно
  if (/[\u0000-\u001f\u007f]/.test(p)) return false;
  const norm = (v) => {
    const out = [];
    for (const seg of String(v).replace(/\\/g, '/').split('/')) {
      if (!seg || seg === '.') continue;
      if (seg === '..') {
        if (!out.length) return null;
        out.pop();
        continue;
      }
      if (seg.includes(':') && !/^[a-zA-Z]:$/.test(seg)) return null;
      if (/[. ]$/.test(seg) && !/^[a-zA-Z]:$/.test(seg)) return null;
      out.push(seg.toLowerCase());
    }
    return out.join('/');
  };
  const root = norm(appDir.replace(/^\/(?=[a-zA-Z]:\/)/, ''));
  const target = norm(p.replace(/^\/(?=[a-zA-Z]:\/)/, ''));
  return !!root && !!target && (target === root || target.startsWith(root + '/'));
}

// Фаза 51 фронт B (buyer #40): кнопка сторожа «Обновить окно»
// (btnReloadAppWatch230, а также btnReloadApp ошибки загрузки) делает
// location.reload() собственного file:// renderer, а guardNavigation в
// main блокировал ЛЮБУЮ навигацию локальных окон — кнопка была dead.
// Разрешена только перезагрузка того же файла главного фрейма: тот же
// путь внутри каталога renderer приложения (isLocalOrigin обоих URL),
// тот же query (?mode=full/widget/... не переключается навигацией),
// hash может отличаться (reload после pushState #tab=..., skip-link).
// Внешние URL, другой локальный файл, чужой каталог, wg-auth — отказ:
// их по-прежнему режет guardNavigation/windowOpenHandler.
function isSelfReloadNavigation(kind, targetUrl, currentUrl) {
  if (kind === 'wg-auth' || typeof targetUrl !== 'string' || typeof currentUrl !== 'string')
    return false;
  if (!isLocalOrigin(targetUrl) || !isLocalOrigin(currentUrl)) return false;
  let t;
  let c;
  try {
    t = new URL(targetUrl);
    c = new URL(currentUrl);
  } catch (_e) {
    return false;
  }
  if (t.username || t.password || c.username || c.password) return false;
  if (t.search !== c.search) return false;
  const normPath = (u) => {
    let p;
    try {
      p = decodeURIComponent(u.pathname || '');
    } catch (_e) {
      return null;
    }
    p = p.replace(/\\/g, '/');
    // Windows-путь (/C:/...) — регистронезависимая ФС; POSIX — точный.
    return /^\/[a-zA-Z]:\//.test(p) ? p.toLowerCase() : p;
  };
  const tp = normPath(t);
  const cp = normPath(c);
  return !!tp && tp === cp;
}

function isPermissionAllowed(permission, originOrUrl) {
  return permission === 'clipboard-sanitized-write' && isLocalOrigin(originOrUrl);
}

function installPermissionPolicy(ses) {
  if (!ses || typeof ses !== 'object' || installed.has(ses)) return false;
  /* DH1926D16-ZHM04 единая прокси-политика на каждой сессии приложения,
     включая wg-auth и будущие session-created, не только default/updater. */
  // П23PX234 (QC 23:24): сбой прокси — неуспешная установка поименно:
  // нет метода, синхронный бросок или отклонённый промис не метят
  // сессию установленной, повторный вызов доустанавливает.
  let proxyOk = true;
  try {
    if (typeof ses.setProxy !== 'function') {
      proxyOk = false;
    } else {
      const pr230 = ses.setProxy({ mode: 'system' });
      if (pr230 && typeof pr230.catch === 'function')
        pr230.catch((_e) => {
          installed.delete(ses);
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
        });
    }
  } catch (_e) {
    proxyOk = false;
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
  }
  // П29PK29-PK07: частичная установка не успех — ставим что есть
  // (deny лучше, чем ничего), но installed не метим и возвращаем
  // false: повторный вызов доустановит недостающие обработчики.
  let ok = proxyOk;
  // DH1009D16-ZAR04: fail-closed при бросающих зависимостях — ошибка
  // проверки = отказ, бросающий setter не прерывает остальные обработчики.
  const installOne = (name, handler) => {
    if (typeof ses[name] !== 'function') {
      ok = false;
      return;
    }
    try {
      ses[name](handler);
    } catch (_e) {
      ok = false;
    }
  };
  installOne('setPermissionRequestHandler', (wc, permission, callback, details) => {
    let allowed = false;
    try {
      // ZDP01: подфрейм не наследует URL главного окна — fallback на
      // wc.getURL только для главного фрейма.
      const url =
        (details && (details.requestingUrl || details.securityOrigin)) ||
        (details && details.isMainFrame === false
          ? null
          : wc && typeof wc.getURL === 'function'
            ? wc.getURL()
            : null);
      allowed = isPermissionAllowed(permission, url);
    } catch (_e) {
      allowed = false;
    }
    try {
      callback(allowed);
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed)
        globalThis.__blitzNoteSwallowed(_e); /* callback Electron не роняет main */
    }
  });
  installOne('setPermissionCheckHandler', (wc, permission, requestingOrigin, details) => {
    try {
      // ZDP01: requestingOrigin раньше URL окна; подфрейм без
      // requestingUrl судится по своему origin, не по главному окну.
      return isPermissionAllowed(
        permission,
        details?.requestingUrl ||
          requestingOrigin ||
          (details && details.isMainFrame === false
            ? null
            : wc && typeof wc.getURL === 'function'
              ? wc.getURL()
              : null),
      );
    } catch (_e) {
      return false;
    }
  });
  // Устройства (usb/hid/serial) и захват экрана — отдельные обработчики
  // Electron, permission-пара их не закрывает целиком.
  installOne('setDevicePermissionHandler', () => false);
  installOne('setDisplayMediaRequestHandler', (_request, callback) => {
    try {
      callback(null);
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed)
        globalThis.__blitzNoteSwallowed(_e); /* отказ уже выдан */
    }
  });
  if (ok) installed.add(ses);
  return ok;
}

function installPermissionPolicyOnAll(deps) {
  const { app, session } = deps || {};
  let count = 0;
  if (app && typeof app.on === 'function' && !app.__blitzPermissionHook) {
    // ZDP02: флаг только после успешной регистрации; бросок app.on не
    // залипает хук и не прерывает установку на известные сессии.
    try {
      app.on('session-created', (ses) => {
        try {
          installPermissionPolicy(ses);
        } catch (_e) {
          if (globalThis.__blitzNoteSwallowed)
            globalThis.__blitzNoteSwallowed(_e); /* deny-хук не роняет создание сессии */
        }
      });
      app.__blitzPermissionHook = true;
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed)
        globalThis.__blitzNoteSwallowed(_e); /* повторный вызов доустановит хук */
    }
  }
  if (session) {
    // DH1009D16-ZAR04: сбой одной сессии не останавливает остальные.
    try {
      if (installPermissionPolicy(session.defaultSession)) count += 1;
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed)
        globalThis.__blitzNoteSwallowed(_e); /* честный count ниже */
    }
    if (typeof session.fromPartition === 'function') {
      for (const name of KNOWN_PARTITIONS) {
        try {
          if (installPermissionPolicy(session.fromPartition(name))) count += 1;
        } catch (_e) {
          if (globalThis.__blitzNoteSwallowed)
            globalThis.__blitzNoteSwallowed(_e); /* следующая партиция */
        }
      }
    }
  }
  return count;
}

// Фронт L фазы 23: дословно из main.js hardenWebContents (main не
// растёт сверх ratchet). DH2049-G4: внешняя ссылка из WG-окна не
// умирает молча: разрешённая навигация входа открывается в том же
// окне, остальное — честный диалог с хостом (соцвход/восстановление
// пароля пользователь видит и может открыть адрес вручную в
// браузере). Локальные окна новые окна не открывают вообще.
function windowOpenHandler(wc, kind, args, deps) {
  const d = deps || {};
  const note = typeof d.note === 'function' ? d.note : () => {};
  const url = args?.url;
  try {
    if (
      kind === 'wg-auth' &&
      typeof d.isAllowedAuthNavigation === 'function' &&
      d.isAllowedAuthNavigation(url, d.authPort || 0)
    ) {
      wc.loadURL(url).catch((e) => {
        note(e);
      });
    } else if (kind === 'wg-auth' && d.dialog) {
      // DH1619-KH02: один диалог за серию — in-flight guard + cooldown 30 с,
      // спам window.open из страницы входа не плодит стопку модальных окон.
      const nowDlg = Date.now();
      if (dialogInFlight || (nowDlg - dialogLastAt >= 0 && nowDlg - dialogLastAt < 30000)) {
        // П29RW29-RW04 sweep
        dialogSuppressed += 1;
        return { action: 'deny' };
      }
      dialogInFlight = true;
      dialogLastAt = nowDlg;
      const suppressed = dialogSuppressed;
      dialogSuppressed = 0;
      let shown;
      try {
        let host = '';
        try {
          host = new URL(String(url)).host;
        } catch (e) {
          note(e);
        }
        // П28JU-KF04: диалог на языке интерфейса через trU из main, как
        // остальные нативные диалоги; без trU — русский fallback 1:1.
        const trU =
          typeof d.trU === 'function'
            ? (k, fb) => {
                const v = d.trU(k);
                return typeof v === 'string' && v && v !== k ? v : fb;
              }
            : (_k, fb) => fb;
        const dlgOpts = {
          type: 'info',
          title: trU('dialog.extLinkTitle', 'Внешняя ссылка'),
          message: trU(
            'dialog.extLinkMsg',
            'Blitz Stats не открывает внешние страницы из окна входа.',
          ),
          detail: host
            ? trU(
                'dialog.extLinkDetailHost',
                'Ссылка вела на {host}. Если это соцвход или восстановление пароля, откройте сайт Wargaming в обычном браузере и завершите действие там, затем вернитесь к входу здесь.',
              ).replace('{host}', host)
            : trU(
                'dialog.extLinkDetailBlocked',
                'Ссылка заблокирована. Завершите действие на сайте Wargaming в обычном браузере, затем вернитесь к входу здесь.',
              ),
          buttons: [trU('common.ok', 'Понятно')],
        };
        if (suppressed)
          dlgOpts.detail +=
            ' ' +
            trU('dialog.extLinkSuppressed', '(Ещё {count} таких ссылок подавлено.)').replace(
              '{count}',
              String(suppressed),
            );
        shown =
          typeof d.messageBoxGuard === 'function'
            ? d.messageBoxGuard(() =>
                d.dialog.showMessageBox(
                  d.parentWindow && !d.parentWindow.isDestroyed?.() ? d.parentWindow : null,
                  dlgOpts,
                ),
              )
            : d.dialog.showMessageBox(d.parentWindow, dlgOpts);
      } catch (e) {
        // DH0824D16-ZL02: синхронный бросок построения/показа диалога
        // (trU, уничтоженное родительское окно) не залипает in-flight:
        // guard сброшен, счётчик подавленных возвращён, следующая
        // внешняя ссылка после cooldown снова покажет диалог.
        dialogInFlight = false;
        dialogSuppressed += suppressed;
        note(e);
        return { action: 'deny' };
      }
      Promise.resolve(shown)
        .catch((e) => {
          note(e);
        })
        .finally(() => {
          dialogInFlight = false;
        });
    }
  } catch (e) {
    note(e);
  }
  return { action: 'deny' };
}

// П29PK29-PK08: байтовый бюджет крупных IPC-payload: лимит байт/мин на
// ключ (окно+канал) и кап одновременных вызовов. Размер оценивается по
// длинам строк без сериализации мегабайт; release — в finally вызывающего.
function createByteBudget(limitBytes, maxInFlight) {
  const hits = new Map();
  const inFlight = new Map();
  return {
    acquire(key, args, now) {
      let bytes = 0;
      const stack = [args];
      let nodes = 0;
      while (stack.length && bytes <= limitBytes && nodes < 10000) {
        const v = stack.pop();
        nodes++;
        if (typeof v === 'string') bytes += v.length * 2;
        else if (v && typeof v === 'object')
          for (const k of Object.keys(v)) {
            // DH1804D16-ZGG02: ключи объектов весят как значения —
            // мегабайтный ключ не проходит бюджет бесплатно до
            // валидатора; индексы массивов payload не задаёт.
            if (!Array.isArray(v)) bytes += k.length * 2;
            stack.push(v[k]);
          }
      }
      // П29RW29-RW05: хвост за капом узлов не бесплатен — непосчитанный
      // остаток трактуется как превышение, иначе большая строка за
      // 10001 нулём обходила бюджет (LIFO считает хвост первым).
      if (stack.length && bytes <= limitBytes) bytes = limitBytes + 1;
      const recent = (hits.get(key) || []).filter((t) => now - t[0] >= 0 && now - t[0] < 60000);
      const sum = recent.reduce((s, t) => s + t[1], 0);
      if (sum + bytes > limitBytes) {
        hits.set(key, recent);
        return { ok: false, reason: 'bytes' };
      }
      if ((inFlight.get(key) || 0) >= maxInFlight) return { ok: false, reason: 'inflight' };
      recent.push([now, bytes]);
      hits.set(key, recent);
      inFlight.set(key, (inFlight.get(key) || 0) + 1);
      let released = false;
      return {
        ok: true,
        release() {
          if (released) return;
          released = true;
          inFlight.set(key, Math.max(0, (inFlight.get(key) || 1) - 1));
        },
      };
    },
  };
}

// П29PK29-PK09: ручные отчёты/feedback — один в полёте + cooldown.
function createFeedbackGate(cooldownMs) {
  let inFlight = false;
  let lastAt = -Infinity;
  return {
    tryAcquire(now) {
      if (inFlight) return 'Предыдущий отчёт ещё отправляется — подождите.';
      if (now - lastAt >= 0 && now - lastAt < cooldownMs)
        // П29RW29-RW04 откат часов не блокирует
        return 'Отчёты отправляются не чаще раза в 10 секунд — подождите немного.';
      inFlight = true;
      lastAt = now;
      return null;
    },
    release() {
      inFlight = false;
    },
  };
}

module.exports = {
  ALLOWED_PERMISSIONS,
  KNOWN_PARTITIONS,
  isPermissionAllowed,
  isLocalOrigin /* DH1926D16-ZHM03 точный каталог renderer для IPC */,
  isAppFileUrl,
  isSelfReloadNavigation, // фаза 51 фронт B: reload своего renderer не dead
  installPermissionPolicy,
  installPermissionPolicyOnAll,
  windowOpenHandler,
  createByteBudget,
  createFeedbackGate,
};
