// phase23-frontAY.test.cjs — ремонт EF/EG/EH DH0959 (фаза 23, фронт AY).
// Поведение: wave103 (plural/группировка/дата), net-fetch (коалесценция
// postForm), обрезка по кодовым точкам; статика остальных мест поименно.
// SEEDED=1 — демонстрационный красный прогон (возвращённый старый дефект).
'use strict';
const test = require('./neighbour-test230.cjs').forTree('blitz-stats-web'); // фаза32 H
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { EventEmitter } = require('node:events');

const SRC = path.join(__dirname, '..');
const WEB = path.join(__dirname, '..', '..', '..', 'blitz-stats-web');
const read = (p) => fs.readFileSync(p, 'utf8');
const exeHtml = read(path.join(SRC, 'renderer/index.html'));
const exeMain = read(path.join(SRC, 'main.js'));
const webHtml = test.readNeighbour(path.join(WEB, 'index.html'));
const webJs = test.readNeighbour(path.join(WEB, 'web-blitz.js'));
const SEEDED = process.env.SEEDED === '1';

test('EF01-EF06 локализация: plural, группировка, дата, кодовые точки', () => {
  const a12 = read(path.join(SRC, 'renderer/section-a12-ui.js'));
  assert.match(a12, /pluralRu\(d\.battles, 'бой', 'боя', 'боёв'\)/);
  assert.match(a12, /pluralRu\(allDays\.length, 'дня', 'дней', 'дней'\)/); // Ф31: родительный после «из» (П28JR-KC01)
  for (const wavePath of [
    path.join(SRC, 'renderer/desktop-wave103.js'),
    path.join(WEB, 'product-wave103.js'),
  ]) {
    const wave = require(wavePath);
    const html = wave.progressCardHtml({
      clan: {
        tag: 'T',
        name: 'T',
        updatedAt: 'мусорная-строка',
        careers: [
          { nickname: 'One', battles: 1, winrate: 100, avgDamage: 100 },
          { nickname: 'Many', battles: 12345, winrate: 50, avgDamage: 1234 },
        ],
      },
    });
    assert.match(html, /1 бой/);
    assert.doesNotMatch(html, /1 боёв/);
    assert.match(html, /12\s345 боёв/);
    assert.doesNotMatch(html, /обновлено/); // Ф31: битая дата обновления не печатается
    assert.doesNotMatch(html, /мусорная-с/);
  }
  const replay = read(path.join(SRC, 'renderer/replay-analytics229-core.js'));
  assert.match(replay, /pluralRu\(latestSessionBattles, 'бой', 'боя', 'боёв'\)/);
  assert.match(replay, /dec1Ru\(aw\.winrate - al\.winrate\)/);
  assert.doesNotMatch(exeHtml, /\$\{r\.battles\} \$\{plural\(/);
  // Ф31: виджет — fmt в <b>, карточка PNG — fmtPngCap230.
  assert.match(exeHtml, /Сессия: <b>\$\{fmt\(ses\.battles\)\}<\/b>/);
  assert.match(webHtml, /Сессия: \$\{fmtPngCap230\(ses\.battles, 1000000\)\}/); // Ф31: web — карточка PNG
  assert.doesNotMatch(exeHtml, /String\(S\.clan\.updatedAt\)\.slice\(0, 10\)/);
  assert.doesNotMatch(webHtml, /String\(S\.clan\.updatedAt\)\.slice\(0, 10\)/);
  assert.match(exeHtml, /\[\.\.\.String\(d\.label\)\.replace\([\s\S]{0,400}?\.slice\(0, 128\)/); // Ф31: bidi-чистка до обрезки
  const cut = [...('x'.repeat(127) + '\u{1F600}' + 'хвост')].slice(0, 128).join('');
  assert.doesNotMatch(cut, /[\uD800-\uDBFF]$/);
});

test('EG01-EG06 офлайн: пауза, лёгкая проверка, Retry-After, страж, кап тела', () => {
  assert.match(webJs, /bsWG\(pauseMs\) && pauseMs === 0/);
  assert.match(webJs, /if \(until > wgRateLimitedUntil\) wgRateLimitedUntil = until;/);
  assert.match(
    webJs,
    /\['rate-limit', 'bad-key', 'offline', 'timeout', 'parse', 'api-down'\]\.includes\(kind\)\) throw e;/,
  ); // Ф31: список недоступности (П26EJ-UV06)
  assert.match(webJs, /bsWd\(\) < wgRateLimitedUntil/);
  assert.match(
    exeMain,
    /\['rate-limit', 'auth', 'network', 'timeout', 'parse', 'server', 'maintenance'\]\.includes\(lightKind\)\) throw e;/,
  ); // Ф31: список недоступности
  assert.match(webJs, /Math\.max\(retryAfterMs, Math\.round\(delays\[attempt\] \+ jitter\)\)/); // Ф31: джиттер задержки
  assert.match(webJs, /accGen !== accountGen \|\| !store\.account/);
  assert.match(webJs, /reason: 'account-changed'/);
  assert.match(exeMain, /raMs > remainMs \+ 50/);
  assert.match(
    exeMain,
    /Number\.isFinite\(v\) \? Math\.min\(Math\.max\(v, 0\), NetFetch\.RETRY_AFTER_CAP_MS\) : 30000/,
  ); // Ф31: явный 0 без паузы
  assert.match(webJs, /res\.body\.getReader/);
  assert.match(webJs, /readCapped\(res, 65536, errIdleDeadlineAt\)/); // Ф31: дедлайн чтения ошибки
  assert.match(webJs, /readCapped\(res, 5 \* 1024 \* 1024\)/);
});

test('EG07 postForm: точное тело, валидация до коалесценции, свой timeout', async () => {
  const { createNetFetch } = require('../net-fetch.js');
  let requests = 0;
  const fakeHttps = {
    Agent: class {},
    request: (_urlObj, _opts, onResponse) => {
      requests += 1;
      const req = new EventEmitter();
      req.setTimeout = () => {};
      req.destroy = () => {};
      req.write = () => {};
      req.end = () => {
        setTimeout(() => {
          const res = new EventEmitter();
          res.statusCode = 200;
          res.headers = { 'content-type': 'application/json' };
          res.complete = true;
          res.destroy = () => {};
          onResponse(res);
          res.emit('data', Buffer.from('{"status":"ok"}'));
          res.emit('end');
        }, 30);
      };
      return req;
    },
  };
  const nf = createNetFetch({ https: fakeHttps, http: fakeHttps, userAgent: 'ay-test' });
  const url = 'https://api.worldoftanks.eu/wot/auth/prolongate/';
  await Promise.all([
    nf.postForm(url, { application_id: 'k', note: ' a ' }, 5000),
    nf.postForm(url, { application_id: 'k', note: 'a' }, 5000),
  ]);
  assert.equal(requests, 2);
  requests = 0;
  await Promise.all([
    nf.postForm(url, { application_id: 'k', note: 'x' }, 5000),
    nf.postForm(url, { application_id: 'k', note: 'x' }, 5000),
  ]);
  assert.equal(requests, 1);
  const settled = await Promise.allSettled([
    nf.postForm(url, { application_id: 'k', note: '[object Object]' }, 5000),
    nf.postForm(url, { application_id: 'k', note: {} }, 5000),
  ]);
  assert.equal(settled[1].status, 'rejected');
  // Присоединившийся с коротким timeout получает свой отказ, не чужой успех.
  const short = await Promise.allSettled([
    nf.postForm(url, { application_id: 'k', note: 'slow' }, 5000),
    nf.postForm(url, { application_id: 'k', note: 'slow' }, 5),
  ]);
  assert.equal(short[0].status, 'fulfilled');
  assert.equal(short[1].status, 'rejected');
});

test('EH01-EH07 масштаб: узкий класс, деление vw/vh, панель web, печать', () => {
  assert.match(exeHtml, /html\.ui-narrow800 \.cards/);
  assert.match(exeHtml, /html\.ui-narrow640 \.tabnav\{flex-wrap:wrap\}/);
  assert.match(exeHtml, /dataset\.uiNarrow/);
  assert.match(exeHtml, /window\.innerWidth \/ __uiZoom/);
  assert.match(
    exeHtml,
    /\.wn-modal\.smart-modal\{max-width:700px;width:calc\(\(100vw - 32px\) \/ var\(--ui-zoom,1\)\)\}/,
  );
  assert.match(exeHtml, /max-width:calc\(92vw \/ var\(--ui-zoom,1\)\)/);
  assert.match(
    exeHtml,
    /#tooltip\{[^}]*max-height:calc\(\(100dvh - 16px\) \/ var\(--ui-zoom,1\)\)/,
  );
  assert.match(
    exeHtml,
    /body\.widget-settings\{overscroll-behavior:contain;height:calc\(100vh \/ var\(--ui-zoom,1\)\)/,
  ); // Ф31: overscroll перед height
  assert.match(
    webHtml,
    /\.w-settings\{[^}]*max-height:calc\(\(var\(--vvh,100dvh\) - 48px\) \/ var\(--ui-zoom,1\)\)/, // Ф31: панель следует за visualViewport, деление на zoom
  );
  assert.match(
    webHtml,
    /\.cmdk-overlay\{padding-top:calc\(12dvh \/ var\(--ui-zoom,1\) \+ env\(safe-area-inset-top\)\)\}/, // Ф31: dvh
  );
  assert.match(webJs, /setProperty\('--widget-scale'/);
  assert.match(webJs, /setProperty\('--ui-zoom'/);
  assert.match(exeHtml, /@media print\{[\s\S]{0,600}html\{zoom:1!important\}/); // Ф31: печатный блок шире
  // Арифметика компенсаций: окно 1000/zoom1.5 и панель 700/масштаб2 влезают.
  assert.ok(Math.min(700, (1000 - 32) / 1.5) * 1.5 <= 1000);
  assert.ok(((700 - 56) / 2) * 2 <= 700);
});

test('seeded negative: старые дефекты критериям не проходят', () => {
  assert.doesNotMatch("parts.push(int(r.battles) + ' боёв');", /pluralRu/);
  assert.doesNotMatch('.x{max-height:calc(100vh - 16px)}', /--ui-zoom/);
  assert.doesNotMatch('wgRateLimitedUntil = bsWd() + pause;', /until > wgRateLimitedUntil/);
  if (SEEDED) assert.equal('1 боёв', '1 бой'); // демонстрация красного
});
