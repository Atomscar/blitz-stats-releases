// obs-overlay.js — 2.3.0 П4: п.21 алерты рекордов/серий, п.44 OBS-оверлей
// loopback-сервером (127.0.0.1 + токен + Host-allowlist от DNS-rebinding,
// GET only, CORS нет, состояние — белый список без ключей/чужих ников),
// п.49 карточка боя SVG 1200x630. Нет данных — null и «—», не 0.
// ПОБС230: strictNum (только конечное number), невозможное (wins>battles,
// winrate>100, отрицательное, знак не целое 0..4) — null, не кламп/показ.
// Ничья — «Ничья»; серия: ключ с длиной, неизвестный бой рвёт её.

const http = require('node:http');
const crypto = require('node:crypto');

const {
  strictNum,
  isObj,
  cleanText,
  fmtInt,
  capped,
  cappedCount,
  isoOrNull,
  battleCardData,
  renderBattleCardSvg,
  CARD_W,
  CARD_H,
} = require('./obs-card.js');
// серия от 3, веха every-10, бой от +50% к карьерному среднему) ----------
function streamAlerts(results, opts) {
  const o = opts || {};
  const rows = (Array.isArray(results) ? results : []).filter(isObj).map((r) => ({
    // Конфликт win/result — результат неизвестен, не победа по умолчанию.
    win:
      (r.win === true && r.result === 'loss') || (r.win === false && r.result === 'win')
        ? null
        : r.win === true || r.result === 'win'
          ? true
          : r.win === false || r.result === 'loss'
            ? false
            : null,
    damage: capped(r.damage, 50000),
    frags: cappedCount(r.frags, 20),
    tank: cleanText(r.tankName || r.tank || '', 40),
    at: r.at != null ? String(r.at) : r.id != null ? String(r.id) : '',
  }));
  // AF11: ключ алерта несёт идентичность сессии/аккаунта (opts.sessionKey
  // из wiring) или отпечаток самих боёв: та же страница OBS не глушит
  // рекорд новой сессии с тем же номером боя.
  const scopeRaw =
    typeof o.sessionKey === 'string' && o.sessionKey
      ? o.sessionKey
      : rows.map((r) => [r.win, r.damage, r.frags, r.tank, r.at].join(':')).join('|');
  let scopeHash = 0x811c9dc5;
  for (let i = 0; i < scopeRaw.length; i++) {
    scopeHash ^= scopeRaw.charCodeAt(i);
    scopeHash = Math.imul(scopeHash, 0x01000193) >>> 0;
  }
  const scope = scopeHash.toString(16);
  // Неизвестный результат не выкидываем: рвёт серию, считается в вехе.
  if (!rows.length) return [];
  const last = rows[rows.length - 1];
  const prev = rows.slice(0, -1);
  const alerts = [];
  const prevMaxDmg = prev.reduce(
    (m, r) => (r.damage != null && (m == null || r.damage > m) ? r.damage : m),
    null,
  );
  if (last.damage != null && prevMaxDmg != null && prevMaxDmg > 0 && last.damage > prevMaxDmg) {
    alerts.push({
      key: 'record-damage@' + scope + ':' + rows.length,
      type: 'record',
      priority: 90,
      title: 'Рекорд сессии по урону!',
      text:
        fmtInt(last.damage) +
        (last.tank ? ' на ' + last.tank : '') +
        ' (прежний максимум ' +
        fmtInt(prevMaxDmg) +
        ')',
      value: Math.round(last.damage),
    });
  }
  const prevMaxFrags = prev.reduce(
    (m, r) => (r.frags != null && (m == null || r.frags > m) ? r.frags : m),
    null,
  );
  if (last.frags != null && prevMaxFrags != null && last.frags > prevMaxFrags && last.frags >= 3) {
    alerts.push({
      key: 'record-frags@' + scope + ':' + rows.length,
      type: 'record',
      priority: 85,
      title: 'Рекорд сессии по фрагам!',
      text: Math.round(last.frags) + (last.tank ? ' на ' + last.tank : ''),
      value: Math.round(last.frags),
    });
  }
  let streak = 0;
  for (let i = rows.length - 1; i >= 0 && rows[i].win === true; i--) streak++;
  if (streak >= 3) {
    alerts.push({
      // Длина в ключе: рост 3->4 — новый алерт, дедуп его не съедает.
      key: 'winstreak@' + scope + ':' + (rows.length - streak) + ':' + streak,
      type: 'winstreak',
      priority: 70,
      title: 'Серия побед: ' + streak + ' подряд!',
      text: last.tank ? 'Последний бой — ' + last.tank : 'Форма держится',
      value: streak,
    });
  }
  const careerAvg = capped(o.careerAvgDamage, 30000);
  if (
    last.damage != null &&
    careerAvg != null &&
    careerAvg > 0 &&
    last.damage >= careerAvg * 1.5 &&
    !alerts.some((a) => a.type === 'record')
  ) {
    alerts.push({
      key: 'big-battle@' + scope + ':' + rows.length,
      type: 'big-battle',
      priority: 60,
      title: 'Сильный бой!',
      text:
        fmtInt(last.damage) +
        ' урона — на ' +
        Math.round((last.damage / careerAvg - 1) * 100) +
        '% выше среднего по карьере',
      value: Math.round(last.damage),
    });
  }
  if (rows.length % 10 === 0) {
    const wins = rows.filter((r) => r.win === true).length;
    const known = rows.filter((r) => r.win != null).length;
    alerts.push({
      key: 'milestone@' + scope + ':' + rows.length,
      type: 'milestone',
      priority: 40,
      title: 'Сессия: ' + rows.length + ' боёв',
      text: known ? 'Винрейт ' + Math.round((100 * wins) / known) + '%' : 'Винрейт пока неизвестен',
      value: rows.length,
    });
  }
  return alerts.sort((a, b) => b.priority - a.priority);
}

// Новые алерты поверх уже показанных (seenKeys — массив ключей).
function freshAlerts(alerts, seenKeys) {
  const seen = new Set(Array.isArray(seenKeys) ? seenKeys : []);
  return (Array.isArray(alerts) ? alerts : []).filter((a) => a && a.key && !seen.has(a.key));
}

// ---------- п.44: loopback-сервер оверлея ----------
function generateToken() {
  return crypto.randomBytes(24).toString('hex');
}
// AF09: токен — минимум 32 символа с реальной энтропией; 'aaaa…'
// раньше принимался и жил вечно без ротации.
function isStrongToken(v) {
  if (typeof v !== 'string' || v.length < 32 || v.length > 256) return false;
  if (!/^[A-Za-z0-9_-]+$/.test(v)) return false;
  return new Set(v).size >= 10;
}
function tokenOk(given, expected) {
  if (typeof given !== 'string' || typeof expected !== 'string') return false;
  if (!given || !expected || given.length !== expected.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected));
  } catch (_e) {
    return false;
  }
}
// Host-allowlist против DNS-rebinding: чужой сайт, отрезолвившийся в
// 127.0.0.1, придёт с чужим Host и получит отказ, даже зная порт.
function hostAllowed(hostHeader, expectedPort) {
  if (typeof hostHeader !== 'string' || !hostHeader) return false;
  const host = hostHeader.trim().toLowerCase();
  const m = /^(127\.0\.0\.1|localhost|\[::1\])(?::(\d{1,5}))?$/.exec(host);
  if (!m) return false;
  if (m[2] == null) return true;
  const port = Number(m[2]);
  // AF15: привилегированные/чужие порты в Host — не наш оверлей; когда
  // сервер знает свой порт, Host обязан совпадать с ним точно.
  if (port < 1024 || port > 65535) return false;
  if (expectedPort != null && port !== expectedPort) return false;
  return true;
}

// Белый список состояния: цифры сессии/последнего боя и алерты.
function sanitizeObsState(input) {
  const s = isObj(input) ? input : {};
  const ses = isObj(s.session) ? s.session : {};
  const last = isObj(s.lastBattle) ? s.lastBattle : null;
  const battles = cappedCount(ses.battles, 100000);
  let wins = cappedCount(ses.wins, 100000);
  // wins > battles — невозможная пара: победы и винрейт честно null,
  // стрим не показывает 15 побед в 10 боях и winrate 150%.
  const inconsistent = battles != null && wins != null && wins > battles;
  if (inconsistent) wins = null;
  let winrate = null;
  if (!inconsistent) {
    if (battles != null && battles > 0 && wins != null) {
      // Пересчёт из счётчиков главнее присланного процента.
      winrate = Math.round((10000 * wins) / battles) / 100;
    } else if (battles !== 0) {
      const given = strictNum(ses.winrate);
      winrate = given != null && given >= 0 && given <= 100 ? Math.round(given * 100) / 100 : null;
    }
  }
  const avgRaw = capped(ses.avgDamage, 30000);
  return {
    nickname: cleanText(s.nickname || '', 40) || null,
    session: {
      battles,
      wins,
      winrate,
      avgDamage: avgRaw == null ? null : Math.round(avgRaw),
      startedAt: isoOrNull(ses.startedAt), // только реальная дата
    },
    lastBattle: last
      ? {
          win:
            (last.win === true && last.result === 'loss') ||
            (last.win === false && last.result === 'win')
              ? null
              : typeof last.win === 'boolean'
                ? last.win
                : null,
          result:
            (last.win === true && last.result === 'loss') ||
            (last.win === false && last.result === 'win')
              ? null
              : last.result === 'win' || last.result === 'loss' || last.result === 'draw'
                ? last.result
                : null,
          tank: cleanText(last.tankName || last.tank || '', 40) || null,
          damage: capped(last.damage, 50000),
          frags: cappedCount(last.frags, 20),
        }
      : null,
    alerts: (Array.isArray(s.alerts) ? s.alerts : [])
      .filter(isObj)
      .slice(0, 5)
      .map((a) => ({
        key: cleanText(a.key || '', 80),
        type: cleanText(a.type || '', 30),
        title: cleanText(a.title || '', 90),
        text: cleanText(a.text || '', 140),
      })),
    // Возраст — от источника; сериализация не делает старое «свежим».
    updatedAt: isoOrNull(s.updatedAt) || new Date().toISOString(),
    stale: s.stale === true,
  };
}

function renderObsHtml() {
  // Прозрачная страница для OBS Browser Source: поллит state.json с тем
  // же токеном, что в URL страницы; алерт показывает 8 секунд.
  return [
    '<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8">',
    '<title>Blitz Stats — OBS</title><style>',
    'html,body{margin:0;background:transparent;font-family:"Segoe UI",Arial,sans-serif;color:#f5f8fc}',
    '#box{display:inline-block;background:rgba(13,20,31,.72);border-radius:14px;padding:14px 18px}',
    '#nick{font-size:20px;font-weight:700;color:#f7c948}',
    '#stats{font-size:30px;font-weight:700;margin-top:4px}',
    '#alert{display:none;margin-top:10px;background:rgba(255,122,26,.92);color:#14100c;',
    'border-radius:12px;padding:10px 14px;font-size:24px;font-weight:700}',
    '#alert small{display:block;font-size:18px;font-weight:600}',
    '#stale{display:none;margin-top:6px;font-size:16px;color:#ffb347;font-weight:700}',
    '</style></head><body><div id="box"><div id="nick">Blitz Stats</div>',
    '<div id="stats">—</div><div id="stale"></div><div id="alert"></div></div>',
    '<script>',
    'var token=new URLSearchParams(location.search).get("token")||"";',
    // Object.create(null): ключ constructor/toString не считается
    // уже показанным через наследование прототипа.
    'var seen=Object.create(null);var seenKeys=[];var queue=[];var showing=false;',
    'var inFlight=false;',
    // AF11: очередь алертов с капом и сроком годности — старые не
    // показываются минутами позже как свежие.
    'function showNext(){if(showing)return;var a=queue.shift();',
    'while(a&&Date.now()-a.at>30000)a=queue.shift();if(!a)return;',
    'showing=true;var el=document.getElementById("alert");el.innerHTML="";',
    'el.appendChild(document.createTextNode(a.title));',
    'var sm=document.createElement("small");sm.textContent=a.text;el.appendChild(sm);',
    'el.style.display="block";',
    'setTimeout(function(){el.style.display="none";showing=false;showNext()},8000);}',
    'function fmt(n){return n==null||!isFinite(n)||Math.abs(n)>1e12?"—":String(Math.round(n))}',
    // AF14: один запрос за раз + AbortController-таймаут: висящие fetch
    // не накладываются, ответы не приходят вне очереди.
    'function tick(){if(inFlight)return;inFlight=true;',
    'var ctl=typeof AbortController!=="undefined"?new AbortController():null;',
    'var abortTimer=ctl?setTimeout(function(){ctl.abort()},5000):null;',
    'fetch("state.json?token="+encodeURIComponent(token),{cache:"no-store",signal:ctl?ctl.signal:undefined})',
    '.then(function(r){if(r.status&&r.status>=400)throw new Error("state");return r.json()})',
    '.then(function(s){if(s&&s.error)throw new Error("state");',
    'document.getElementById("nick").textContent=s.nickname||"Blitz Stats";',
    'var ses=s.session||{};',
    'document.getElementById("stats").textContent=fmt(ses.battles)+" боёв · "+',
    '(ses.winrate==null?"—":ses.winrate.toFixed(2).replace(".",",")+"%")+" · ср. урон "+fmt(ses.avgDamage);',
    // AF10: устаревшие данные помечены, а не выглядят свежими.
    'var staleEl=document.getElementById("stale");',
    'var upd=s.updatedAt?Date.parse(s.updatedAt):NaN;',
    'var isStale=s.stale===true||!isFinite(upd)||Date.now()-upd>600000;',
    'staleEl.style.display=isStale?"block":"none";',
    'staleEl.textContent=isStale?("данные устарели"+(isFinite(upd)?" · обновлено "+new Date(upd).toLocaleTimeString():"")):"";',
    // Очередь: несколько свежих алертов показываются по одному по 8 с,
    // таймер первого не прячет второй раньше времени. seen с капом.
    '(s.alerts||[]).forEach(function(x){if(x.key&&!seen[x.key]){',
    'seen[x.key]=1;seenKeys.push(x.key);',
    'if(seenKeys.length>200){delete seen[seenKeys.shift()]}',
    'x.at=Date.now();queue.push(x);',
    'if(queue.length>5){queue.splice(0,queue.length-5)}}});showNext();',
    '}).catch(function(){',
    'document.getElementById("stats").textContent="— данные недоступны";',
    'var staleEl=document.getElementById("stale");staleEl.style.display="block";',
    'staleEl.textContent="данные устарели";',
    '}).then(function(){inFlight=false;if(abortTimer)clearTimeout(abortTimer)});}',
    'tick();setInterval(tick,2000);',
    '</script></body></html>',
  ].join('');
}

// createObsOverlay({getState, token, port}); наружу — sanitizeObsState.
function createObsOverlay(opts) {
  const o = opts || {};
  const getState = typeof o.getState === 'function' ? o.getState : () => ({});
  // AF09: явно заданный слабый токен — отказ запуска, а не тихая замена
  // (URL в OBS расходился бы с настройками). Токен не задан — генерируем.
  const tokenProvided = o.token !== undefined && o.token !== null && o.token !== '';
  const token = tokenProvided ? String(o.token) : generateToken();
  const tokenWeak = tokenProvided && !isStrongToken(token);
  const wantPort = Number.isInteger(o.port) && o.port >= 0 && o.port <= 65535 ? o.port : 0;
  let server = null;
  let boundPort = null;
  let lastError = null;
  let startPromise = null;

  function handler(req, res) {
    const send = (code, type, body) => {
      res.writeHead(code, {
        'Content-Type': type,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy':
          "default-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; " +
          "frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
      });
      res.end(body);
    };
    if (req.method !== 'GET') return send(405, 'text/plain; charset=utf-8', 'method not allowed');
    if (!hostAllowed(req.headers.host, boundPort)) {
      return send(403, 'text/plain; charset=utf-8', 'host not allowed');
    }
    let url;
    try {
      url = new URL(req.url || '/', 'http://127.0.0.1');
    } catch (_e) {
      return send(400, 'text/plain; charset=utf-8', 'bad request');
    }
    const given = url.searchParams.get('token') || req.headers['x-obs-token'] || '';
    if (!tokenOk(String(given), token)) {
      return send(403, 'text/plain; charset=utf-8', 'token required');
    }
    if (url.pathname === '/' || url.pathname === '/index.html') {
      return send(200, 'text/html; charset=utf-8', renderObsHtml());
    }
    if (url.pathname === '/state.json' || url.pathname === '/alerts.json') {
      let state;
      try {
        const raw = getState();
        if (!isObj(raw)) throw new Error('state is not an object');
        state = sanitizeObsState(raw);
      } catch (_e) {
        // Честная ошибка, не свежие нули с updatedAt=now.
        return send(
          503,
          'application/json; charset=utf-8',
          JSON.stringify({ error: 'state-unavailable', stale: true, updatedAt: null }),
        );
      }
      const body =
        url.pathname === '/alerts.json'
          ? { alerts: state.alerts, updatedAt: state.updatedAt }
          : state;
      return send(200, 'application/json; charset=utf-8', JSON.stringify(body));
    }
    return send(404, 'text/plain; charset=utf-8', 'not found');
  }

  const api = {
    token,
    start() {
      if (tokenWeak) {
        lastError = 'weak-token';
        return Promise.resolve(api.status());
      }
      if (server && boundPort != null) return Promise.resolve(api.status());
      // Второй start() во время первого — тот же промис/URL.
      if (startPromise) return startPromise;
      startPromise = new Promise((resolve) => {
        server = http.createServer(handler);
        server.on('error', (e) => {
          lastError = String((e && e.message) || e);
          server = null;
          boundPort = null;
          startPromise = null;
          resolve(api.status());
        });
        // Только loopback: снаружи оверлей не виден даже в локальной сети.
        server.listen(wantPort, '127.0.0.1', () => {
          const addr = server.address();
          boundPort = addr && typeof addr === 'object' ? addr.port : null;
          lastError = null;
          startPromise = null;
          resolve(api.status());
        });
      });
      return startPromise;
    },
    async stop() {
      if (startPromise) await startPromise;
      if (!server) return api.status();
      const srv = server;
      server = null;
      boundPort = null;
      return new Promise((resolve) => {
        try {
          srv.close(() => resolve(api.status()));
          if (typeof srv.closeAllConnections === 'function') srv.closeAllConnections();
        } catch (_e) {
          resolve(api.status());
        }
      });
    },
    status() {
      return {
        running: !!server && boundPort != null,
        port: boundPort,
        // Токен кодируется: спецсимволы (& # пробел) переживают round-trip.
        url: boundPort
          ? 'http://127.0.0.1:' + boundPort + '/?token=' + encodeURIComponent(token)
          : null,
        error: lastError,
      };
    },
  };
  return api;
}

module.exports = {
  streamAlerts,
  freshAlerts,
  battleCardData,
  renderBattleCardSvg,
  generateToken,
  isStrongToken,
  tokenOk,
  hostAllowed,
  sanitizeObsState,
  renderObsHtml,
  createObsOverlay,
  CARD_W,
  CARD_H,
  strictNum,
};
