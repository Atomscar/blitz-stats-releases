// obs-overlay.js — 2.3.0 П4: п.21 алерты рекордов/серий, п.44 OBS-оверлей
// loopback-сервером (127.0.0.1 + токен + Host-allowlist от DNS-rebinding,
// GET only, CORS нет, состояние — белый список без ключей/чужих ников),
// п.49 карточка боя SVG 1200x630. Нет данных — null и «—», не 0.
// ПОБС230: strictNum (только конечное number), невозможное (wins>battles,
// winrate>100, отрицательное, знак не целое 0..4) — null, не кламп/показ.
// Ничья — «Ничья»; серия: ключ с длиной, неизвестный бой рвёт её.
'use strict';

const http = require('node:http');
const crypto = require('node:crypto');

function strictNum(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}
// Отрицательное/дробный счётчик — невозможное, честный null.
function nonNeg(v) {
  const n = strictNum(v);
  return n == null || n < 0 ? null : n;
}
function countOrNull(v) {
  const n = strictNum(v);
  return n == null || n < 0 || !Number.isInteger(n) ? null : n;
}
function isObj(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}
function cleanText(v, max) {
  if (typeof v !== 'string') return '';
  let out = '';
  for (const ch of v) {
    const code = ch.codePointAt(0);
    // Bidi/zero-width (подделка ника на стриме), XML-невалидные
    // U+FFFE/U+FFFF и одиночные суррогаты вырезаем.
    if (
      /[\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff\ufffe\uffff\ud800-\udfff]/.test(
        ch,
      )
    )
      continue;
    out += code < 32 || (code >= 127 && code <= 159) ? ' ' : ch;
  }
  // Режем по кодовым точкам, не по UTF-16 единицам: slice мог разрезать
  // суррогатную пару эмодзи в нике пополам.
  return [...out.replace(/\s+/g, ' ').trim()].slice(0, max || 80).join('');
}
function escXml(s) {
  return cleanText(s == null ? '' : String(s), 200)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}
function fmtInt(n) {
  const v = nonNeg(n);
  if (v == null) return '—';
  return String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

// ---------- п.21: алерты (только за последний бой: рекорд урона/фрагов,
// серия от 3, веха every-10, бой от +50% к карьерному среднему) ----------
function streamAlerts(results, opts) {
  const o = opts || {};
  const rows = (Array.isArray(results) ? results : []).filter(isObj).map((r) => ({
    win:
      r.win === true || r.result === 'win'
        ? true
        : r.win === false || r.result === 'loss'
          ? false
          : null,
    damage: nonNeg(r.damage),
    frags: countOrNull(r.frags),
    tank: cleanText(r.tankName || r.tank || '', 40),
  }));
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
      key: 'record-damage@' + rows.length,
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
      key: 'record-frags@' + rows.length,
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
      key: 'winstreak@' + (rows.length - streak) + ':' + streak,
      type: 'winstreak',
      priority: 70,
      title: 'Серия побед: ' + streak + ' подряд!',
      text: last.tank ? 'Последний бой — ' + last.tank : 'Форма держится',
      value: streak,
    });
  }
  const careerAvg = nonNeg(o.careerAvgDamage);
  if (
    last.damage != null &&
    careerAvg != null &&
    careerAvg > 0 &&
    last.damage >= careerAvg * 1.5 &&
    !alerts.some((a) => a.type === 'record')
  ) {
    alerts.push({
      key: 'big-battle@' + rows.length,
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
      key: 'milestone@' + rows.length,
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

// ---------- п.49: карточка боя (отсутствующее — null/«—», не ноль) ----------
function battleCardData(battle, opts) {
  const b = isObj(battle) ? battle : null;
  if (!b) return { empty: true };
  const o = opts || {};
  const draw = b.result === 'draw';
  const win =
    b.win === true || b.result === 'win'
      ? true
      : b.win === false || b.result === 'loss'
        ? false
        : null;
  const masteryRaw = countOrNull(b.mastery);
  const data = {
    empty: false,
    nickname: cleanText(o.nickname || '', 40),
    result: win === true ? 'Победа' : win === false ? 'Поражение' : draw ? 'Ничья' : 'Бой',
    win,
    draw,
    tank: cleanText(b.tankName || b.tank || '', 40) || null,
    map: cleanText(b.map || '', 40) || null,
    mode: cleanText(b.mode || b.roomType || '', 40) || null,
    damage: nonNeg(b.damage),
    frags: countOrNull(b.frags),
    assisted: nonNeg(b.assisted),
    blocked: nonNeg(b.blocked),
    xp: nonNeg(b.xp),
    credits: nonNeg(b.credits),
    survived: typeof b.survived === 'boolean' ? b.survived : null,
    // Знак — только целое 0..4 (2.5 печатал «undefined» в SVG).
    mastery: masteryRaw != null && masteryRaw <= 4 ? masteryRaw : null,
    generatedAt: isoOrNull(o.generatedAt) || new Date().toISOString(),
  };
  if (
    data.damage == null &&
    data.frags == null &&
    data.xp == null &&
    !data.tank &&
    win == null &&
    !draw
  ) {
    return { empty: true };
  }
  return data;
}

const CARD_W = 1200;
const CARD_H = 630;
function renderBattleCardSvg(data) {
  const d = isObj(data) ? data : { empty: true };
  const font = "'Segoe UI', Arial, sans-serif";
  const accent = d.win === true ? '#3fce62' : d.win === false ? '#ff8585' : '#ff7a1a';
  const head =
    '<svg xmlns="http://www.w3.org/2000/svg" width="' +
    CARD_W +
    '" height="' +
    CARD_H +
    '" viewBox="0 0 ' +
    CARD_W +
    ' ' +
    CARD_H +
    '">' +
    '<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">' +
    '<stop offset="0" stop-color="#1c2836"/><stop offset="1" stop-color="#0d141f"/></linearGradient></defs>' +
    '<rect width="' +
    CARD_W +
    '" height="' +
    CARD_H +
    '" fill="url(#bg)"/>' +
    '<rect x="0" y="0" width="' +
    CARD_W +
    '" height="8" fill="' +
    accent +
    '"/>' +
    '<text x="64" y="104" font-family="' +
    font +
    '" font-size="46" font-weight="700" fill="#f5f8fc">Blitz Stats</text>' +
    '<text x="66" y="146" font-family="' +
    font +
    '" font-size="26" fill="#9aa7b5">Карточка боя' +
    (d.nickname ? ' · ' + escXml(d.nickname) : '') +
    '</text>';
  if (d.empty) {
    return (
      head +
      '<text x="64" y="330" font-family="' +
      font +
      '" font-size="40" font-weight="700" fill="#e8edf3">Боя пока нет</text>' +
      '<text x="64" y="382" font-family="' +
      font +
      '" font-size="26" fill="#9aa7b5">Сыграйте бой или импортируйте реплей — карточка соберётся из реальных цифр.</text>' +
      '</svg>'
    );
  }
  const sub = [d.tank, d.map, d.mode].filter(Boolean).join(' · ');
  const stats = [
    ['Урон', fmtInt(d.damage)],
    ['Фраги', fmtInt(d.frags)],
    ['Ассист', fmtInt(d.assisted)],
    ['Блок', fmtInt(d.blocked)],
  ];
  let blocks = '';
  stats.forEach((st, i) => {
    const x = 64 + i * 272;
    blocks +=
      '<rect x="' +
      x +
      '" y="252" width="248" height="148" rx="16" fill="#16202e" stroke="#2b3a4d"/>' +
      '<text x="' +
      (x + 24) +
      '" y="306" font-family="' +
      font +
      '" font-size="24" fill="#9aa7b5">' +
      escXml(st[0]) +
      '</text>' +
      '<text x="' +
      (x + 24) +
      '" y="370" font-family="' +
      font +
      '" font-size="54" font-weight="700" fill="#f5f8fc">' +
      escXml(st[1]) +
      '</text>';
  });
  const extra = [];
  if (nonNeg(d.xp) != null) extra.push('Опыт: ' + fmtInt(d.xp));
  if (nonNeg(d.credits) != null) extra.push('Кредиты: ' + fmtInt(d.credits));
  if (d.survived != null) extra.push(d.survived ? 'Выжил' : 'Погиб в бою');
  if (Number.isInteger(d.mastery) && d.mastery >= 1 && d.mastery <= 4) {
    extra.push('Знак классности: ' + ['—', 'III', 'II', 'I', 'Мастер'][d.mastery]);
  }
  return (
    head +
    '<text x="64" y="208" font-family="' +
    font +
    '" font-size="40" font-weight="700" fill="' +
    accent +
    '">' +
    escXml(d.result || 'Бой') +
    (sub ? ' · ' + escXml(sub) : '') +
    '</text>' +
    blocks +
    (extra.length
      ? '<text x="64" y="472" font-family="' +
        font +
        '" font-size="28" fill="#e8edf3">' +
        escXml(extra.join(' · ')) +
        '</text>'
      : '') +
    '<text x="64" y="566" font-family="' +
    font +
    '" font-size="22" fill="#6b7a8c">Сформировано из данных боя · Blitz Stats</text>' +
    '</svg>'
  );
}

// ---------- п.44: loopback-сервер оверлея ----------
function generateToken() {
  return crypto.randomBytes(24).toString('hex');
}
function tokenOk(given, expected) {
  if (typeof given !== 'string' || typeof expected !== 'string') return false;
  if (!given || !expected || given.length !== expected.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected));
  } catch (e) {
    return false;
  }
}
// Host-allowlist против DNS-rebinding: чужой сайт, отрезолвившийся в
// 127.0.0.1, придёт с чужим Host и получит отказ, даже зная порт.
function hostAllowed(hostHeader) {
  if (typeof hostHeader !== 'string' || !hostHeader) return false;
  const host = hostHeader.trim().toLowerCase();
  const m = /^(127\.0\.0\.1|localhost|\[::1\])(?::(\d{1,5}))?$/.exec(host);
  if (!m) return false;
  if (m[2] == null) return true;
  const port = Number(m[2]);
  return port >= 1 && port <= 65535;
}

// Белый список состояния: цифры сессии/последнего боя и алерты.
function isoOrNull(v) {
  return typeof v === 'string' && Number.isFinite(Date.parse(v)) ? new Date(v).toISOString() : null;
}
function sanitizeObsState(input) {
  const s = isObj(input) ? input : {};
  const ses = isObj(s.session) ? s.session : {};
  const last = isObj(s.lastBattle) ? s.lastBattle : null;
  const battles = countOrNull(ses.battles);
  let wins = countOrNull(ses.wins);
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
  const avgRaw = nonNeg(ses.avgDamage);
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
          win: typeof last.win === 'boolean' ? last.win : null,
          result:
            last.result === 'win' || last.result === 'loss' || last.result === 'draw'
              ? last.result
              : null,
          tank: cleanText(last.tankName || last.tank || '', 40) || null,
          damage: nonNeg(last.damage),
          frags: countOrNull(last.frags),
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
    '</style></head><body><div id="box"><div id="nick">Blitz Stats</div>',
    '<div id="stats">—</div><div id="alert"></div></div>',
    '<script>',
    'var token=new URLSearchParams(location.search).get("token")||"";',
    // Object.create(null): ключ constructor/toString не считается
    // уже показанным через наследование прототипа.
    'var seen=Object.create(null);var seenKeys=[];var queue=[];var showing=false;',
    'function showNext(){if(showing)return;var a=queue.shift();if(!a)return;',
    'showing=true;var el=document.getElementById("alert");el.innerHTML="";',
    'el.appendChild(document.createTextNode(a.title));',
    'var sm=document.createElement("small");sm.textContent=a.text;el.appendChild(sm);',
    'el.style.display="block";',
    'setTimeout(function(){el.style.display="none";showing=false;showNext()},8000);}',
    'function fmt(n){return n==null?"—":String(Math.round(n))}',
    'function tick(){fetch("state.json?token="+encodeURIComponent(token),{cache:"no-store"})',
    '.then(function(r){if(r.status&&r.status>=400)throw new Error("state");return r.json()})',
    '.then(function(s){if(s&&s.error)throw new Error("state");',
    'document.getElementById("nick").textContent=s.nickname||"Blitz Stats";',
    'var ses=s.session||{};',
    'document.getElementById("stats").textContent=fmt(ses.battles)+" боёв · "+',
    '(ses.winrate==null?"—":ses.winrate.toFixed(2).replace(".",",")+"%")+" · ср. урон "+fmt(ses.avgDamage);',
    // Очередь: несколько свежих алертов показываются по одному по 8 с,
    // таймер первого не прячет второй раньше времени. seen с капом.
    '(s.alerts||[]).forEach(function(x){if(x.key&&!seen[x.key]){',
    'seen[x.key]=1;seenKeys.push(x.key);',
    'if(seenKeys.length>200){delete seen[seenKeys.shift()]}',
    'queue.push(x);}});showNext();',
    '}).catch(function(){',
    'document.getElementById("stats").textContent="— данные недоступны";});}',
    'tick();setInterval(tick,2000);',
    '</script></body></html>',
  ].join('');
}

// createObsOverlay({getState, token, port}); наружу — sanitizeObsState.
function createObsOverlay(opts) {
  const o = opts || {};
  const getState = typeof o.getState === 'function' ? o.getState : () => ({});
  const token = typeof o.token === 'string' && o.token.length >= 16 ? o.token : generateToken();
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
    if (!hostAllowed(req.headers.host)) {
      return send(403, 'text/plain; charset=utf-8', 'host not allowed');
    }
    let url;
    try {
      url = new URL(req.url || '/', 'http://127.0.0.1');
    } catch (e) {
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
      } catch (e) {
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
        } catch (e) {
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
  tokenOk,
  hostAllowed,
  sanitizeObsState,
  renderObsHtml,
  createObsOverlay,
  CARD_W,
  CARD_H,
  strictNum,
};
