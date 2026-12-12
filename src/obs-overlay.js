// obs-overlay.js — 2.3.0 пакет П4 (стрим/шаринг): п.21 алерты рекордов
// и серий для стрима, п.44 OBS-оверлей локальным loopback-сервером
// приложения (только 127.0.0.1 + токен + Host-allowlist), п.49 карточка
// боя картинкой (SVG 1200x630, main рендерит в PNG тем же путём, что
// карточку сессии) из данных реплея/последнего боя.
// Безопасность сервера: слушает только loopback, GET only, токен в
// query (?token=) или заголовке x-obs-token, Host только
// 127.0.0.1/localhost/[::1] (защита от DNS-rebinding), CORS не отдаём,
// состояние — белый список полей (ключи/токены/ник чужих игроков в
// оверлей не попадают по построению). Нет данных — null и «—», не 0.
'use strict';

const http = require('node:http');
const crypto = require('node:crypto');

function num(v) {
  if (v == null || v === '' || typeof v === 'boolean') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
function isObj(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}
function cleanText(v, max) {
  if (typeof v !== 'string') return '';
  let out = '';
  for (const ch of v) {
    const code = ch.codePointAt(0);
    out += code < 32 || code === 127 ? ' ' : ch;
  }
  return out
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max || 80);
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
  const v = num(n);
  if (v == null) return '—';
  return String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

// ---------- п.21: алерты рекордов и серий ----------
// results — бои сессии по возрастанию времени ({win|result, damage,
// frags, tank|tankName, ts|at}). Алерт только за последний бой: рекорд
// урона/фрагов сессии, серия побед от 3, веха боёв (каждые 10),
// «мастерский» бой по урону против карьерного среднего (от +50%).
// Ключ эпизода стабилен: повторный показ того же эпизода дедуплицирует
// вызывающий код по seenKeys (как coach229.shouldNotify).
function streamAlerts(results, opts) {
  const o = opts || {};
  const rows = (Array.isArray(results) ? results : [])
    .filter(isObj)
    .map((r) => ({
      win:
        r.win === true || r.result === 'win'
          ? true
          : r.win === false || r.result === 'loss'
            ? false
            : null,
      damage: num(r.damage),
      frags: num(r.frags),
      tank: cleanText(r.tankName || r.tank || '', 40),
    }))
    .filter((r) => r.win != null || r.damage != null);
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
      key: 'winstreak@' + (rows.length - streak),
      type: 'winstreak',
      priority: 70,
      title: 'Серия побед: ' + streak + ' подряд!',
      text: last.tank ? 'Последний бой — ' + last.tank : 'Форма держится',
      value: streak,
    });
  }
  const careerAvg = num(o.careerAvgDamage);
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

// ---------- п.49: карточка боя ----------
// battle — запись реплея или последнего боя: {result|win, tankName|tank,
// map, mode, damage, frags, assisted, blocked, xp, credits, survived}.
// Отсутствующее поле — null в данных и «—» на картинке, не ноль.
function battleCardData(battle, opts) {
  const b = isObj(battle) ? battle : null;
  if (!b) return { empty: true };
  const o = opts || {};
  const win =
    b.win === true || b.result === 'win'
      ? true
      : b.win === false || b.result === 'loss'
        ? false
        : b.result === 'draw'
          ? null
          : null;
  const data = {
    empty: false,
    nickname: cleanText(o.nickname || '', 40),
    result: win === true ? 'Победа' : win === false ? 'Поражение' : 'Бой',
    win,
    tank: cleanText(b.tankName || b.tank || '', 40) || null,
    map: cleanText(b.map || '', 40) || null,
    mode: cleanText(b.mode || b.roomType || '', 40) || null,
    damage: num(b.damage),
    frags: num(b.frags),
    assisted: num(b.assisted),
    blocked: num(b.blocked),
    xp: num(b.xp),
    credits: num(b.credits),
    survived: typeof b.survived === 'boolean' ? b.survived : null,
    mastery: num(b.mastery),
    generatedAt: o.generatedAt || new Date().toISOString(),
  };
  if (data.damage == null && data.frags == null && data.xp == null && !data.tank && win == null) {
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
  if (d.xp != null) extra.push('Опыт: ' + fmtInt(d.xp));
  if (d.credits != null) extra.push('Кредиты: ' + fmtInt(d.credits));
  if (d.survived != null) extra.push(d.survived ? 'Выжил' : 'Погиб в бою');
  if (d.mastery != null && d.mastery > 0) {
    extra.push('Знак классности: ' + ['—', 'III', 'II', 'I', 'Мастер'][Math.min(4, d.mastery)]);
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
  return /^(127\.0\.0\.1|localhost|\[::1\])(:\d{1,5})?$/.test(host);
}

// Белый список состояния оверлея: только цифры сессии/последнего боя и
// алерты. Никаких ключей, токенов, путей, чужих ников из составов.
function sanitizeObsState(input) {
  const s = isObj(input) ? input : {};
  const ses = isObj(s.session) ? s.session : {};
  const last = isObj(s.lastBattle) ? s.lastBattle : null;
  const battles = num(ses.battles);
  const wins = num(ses.wins);
  return {
    nickname: cleanText(s.nickname || '', 40) || null,
    session: {
      battles,
      wins,
      winrate:
        num(ses.winrate) != null
          ? Math.round(num(ses.winrate) * 100) / 100
          : battles && wins != null
            ? Math.round((10000 * wins) / battles) / 100
            : null,
      avgDamage: num(ses.avgDamage) == null ? null : Math.round(num(ses.avgDamage)),
      startedAt: typeof ses.startedAt === 'string' ? ses.startedAt.slice(0, 40) : null,
    },
    lastBattle: last
      ? {
          win: typeof last.win === 'boolean' ? last.win : null,
          tank: cleanText(last.tankName || last.tank || '', 40) || null,
          damage: num(last.damage),
          frags: num(last.frags),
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
    updatedAt: new Date().toISOString(),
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
    'var seen={};',
    'function fmt(n){return n==null?"—":String(Math.round(n))}',
    'function tick(){fetch("state.json?token="+encodeURIComponent(token),{cache:"no-store"})',
    '.then(function(r){return r.json()}).then(function(s){',
    'document.getElementById("nick").textContent=s.nickname||"Blitz Stats";',
    'var ses=s.session||{};',
    'document.getElementById("stats").textContent=fmt(ses.battles)+" боёв · "+',
    '(ses.winrate==null?"—":ses.winrate.toFixed(2).replace(".",",")+"%")+" · ср. урон "+fmt(ses.avgDamage);',
    'var a=(s.alerts||[]).filter(function(x){return x.key&&!seen[x.key]})[0];',
    'if(a){seen[a.key]=1;var el=document.getElementById("alert");',
    'el.innerHTML="";el.appendChild(document.createTextNode(a.title));',
    'var sm=document.createElement("small");sm.textContent=a.text;el.appendChild(sm);',
    'el.style.display="block";setTimeout(function(){el.style.display="none"},8000);}',
    '}).catch(function(){});}',
    'tick();setInterval(tick,2000);',
    '</script></body></html>',
  ].join('');
}

// createObsOverlay({getState, token, port}) -> {start, stop, status, url}
// getState() возвращает сырое состояние; наружу уходит только
// sanitizeObsState. Порт 0 — свободный (ОС выберет), URL строится по факту.
function createObsOverlay(opts) {
  const o = opts || {};
  const getState = typeof o.getState === 'function' ? o.getState : () => ({});
  const token = typeof o.token === 'string' && o.token.length >= 16 ? o.token : generateToken();
  const wantPort = Number.isInteger(o.port) && o.port >= 0 && o.port <= 65535 ? o.port : 0;
  let server = null;
  let boundPort = null;
  let lastError = null;

  function handler(req, res) {
    const send = (code, type, body) => {
      res.writeHead(code, {
        'Content-Type': type,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy':
          "default-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'",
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
        state = sanitizeObsState(getState());
      } catch (e) {
        state = sanitizeObsState({});
      }
      const body =
        url.pathname === '/alerts.json'
          ? { alerts: state.alerts, updatedAt: state.updatedAt }
          : state;
      return send(200, 'application/json; charset=utf-8', JSON.stringify(body));
    }
    return send(404, 'text/plain; charset=utf-8', 'not found');
  }

  return {
    token,
    start() {
      if (server) return Promise.resolve(this.status());
      return new Promise((resolve) => {
        server = http.createServer(handler);
        server.on('error', (e) => {
          lastError = String((e && e.message) || e);
          server = null;
          boundPort = null;
          resolve(this.status());
        });
        // Только loopback: снаружи оверлей не виден даже в локальной сети.
        server.listen(wantPort, '127.0.0.1', () => {
          const addr = server.address();
          boundPort = addr && typeof addr === 'object' ? addr.port : null;
          lastError = null;
          resolve(this.status());
        });
      });
    },
    stop() {
      if (!server) return Promise.resolve(this.status());
      const s = server;
      server = null;
      boundPort = null;
      return new Promise((resolve) => {
        try {
          s.close(() => resolve(this.status()));
          if (typeof s.closeAllConnections === 'function') s.closeAllConnections();
        } catch (e) {
          resolve(this.status());
        }
      });
    },
    status() {
      return {
        running: !!server && boundPort != null,
        port: boundPort,
        url: boundPort ? 'http://127.0.0.1:' + boundPort + '/?token=' + token : null,
        error: lastError,
      };
    },
  };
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
};
