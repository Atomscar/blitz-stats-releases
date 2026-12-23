// product-a-wave.test.cjs — ПРОДУКТ A (2.3.0): ПКЛ1, ПКОН2, ПКОН3,
// ПКОН4, DEL-H2, MAXC5. Свежий store/дефолты: чистые функции на
// пустых входах + текстовый аудит wiring; цветов не вводим, дельта %,
// секреты не попадают в модели/экран, невозможное — «—».
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor } = require('./ratchet-cap230.cjs'); // фаза32: капы из baseline
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const https = require('node:https');
const { execFileSync } = require('node:child_process');
const os = require('node:os');

const SRC = path.join(__dirname, '..');
const M = require('../renderer/desktop-wave103.js');
const WinEnv = require('../win-env230.js');
const read = (rel) => fs.readFileSync(path.join(SRC, rel), 'utf8');
const index = read('renderer/index.html') + read('renderer/lab-html230.js');
const main = read('main.js');
const pkg = JSON.parse(read('package.json'));
const domSources =
  index + read('renderer/diag-license230.js') + read('renderer/desktop-wave103.js');
const count = (re) => (domSources.match(re) || []).length;

test('ПКЛ1: дашборд клана локально, кандидаты светофором, карточка', () => {
  const dash = M.clanDashboardModel(
    {
      tag: 'ABC',
      name: 'Тест',
      members: [1, 2, 3],
      averages: { winrate: 55.25, avgDamage: 1500 },
      careers: [
        { nickname: 'Сильный', battles: 6000, winrate: 56, avgDamage: 1500 },
        { nickname: 'Средний', battles: 2000, winrate: 51, avgDamage: 1100 },
        { nickname: 'Слабый', battles: 100, winrate: 45, avgDamage: 700 },
        { nickname: 'БезДанных' },
      ],
    },
    [{ nickname: 'Кандидат', battles: 7000, winrate: 57, avgDamage: 1600 }, { nickname: 'Пустой' }],
  );
  assert.equal(dash.card.tag, 'ABC');
  assert.deepEqual(dash.counts, { green: 1, yellow: 1, red: 1, gray: 1 });
  assert.equal(dash.candidates[0].light, 'green');
  assert.equal(dash.candidates[1].light, 'gray');
  // пороги совпадают с product-aggregates230 (один светофор везде)
  const PA = require('../product-aggregates230.js');
  for (const p of [
    { battles: 6000, winrate: 56, avgDamage: 1500 },
    { battles: 10, winrate: 40 },
    {},
  ]) {
    assert.equal(M.clanCandidateLight(p).light, PA.clanCandidateLight(p).light);
  }
  const html = M.progressCardHtml({
    clan: { tag: 'ABC', careers: dash.members.map((m) => ({ ...m, winrate: m.winratePct })) },
    candidates: [{ nickname: '<b>X</b>', battles: 7000, winrate: 57, avgDamage: 1600 }],
  });
  assert.match(html, /Клановый дашборд \(локально\)/);
  assert.match(html, /зелёный — 5 000\+ боёв, винрейт 55%\++, урон 1 200\+/);
  assert.match(html, /max-height:calc\(240px/); // Ф31: zoom
  assert.doesNotMatch(html, /<b>X<\/b>/); // ник экранирован
  assert.match(M.progressCardHtml({}), /Состав клана не загружен/);
  assert.doesNotMatch(M.progressCardHtml({}), /—%/);
  assert.match(index, /candidates:\(S\.watchlistView&&S\.watchlistView\.entries\)/);
});

test('ПКОН2: скрим по своим боям, клан из API в экране, drag&drop на месте', () => {
  const s = M.scrimSummary([
    { win: true, damage: 1000 },
    { win: true, damage: 2000 },
    { result: 'loss', damage: 500 },
    { result: 'win', damage: 1500 },
    { result: 'junk' },
  ]);
  assert.deepEqual([s.battles, s.wins, s.losses, s.winratePct, s.avgDamage], [4, 3, 1, 75, 1250]);
  assert.equal(s.recent, 'В В П В');
  assert.deepEqual(M.scrimSummary([]).winratePct, null);
  assert.match(index, /fetchClanStats/);
  assert.match(index, /перетащите файлы\/папку реплеев/);
  assert.match(index, /battleCardPng/); // карточка боя существует
});

test('ПКОН3: конфигуратор пресеты, live-схема брони SVG, ранги/сравнение 8', () => {
  assert.deepEqual(M.buildPreset('damage').mods, ['rammer', 'calibrated', 'provision']);
  assert.deepEqual(M.buildPreset('clear').mods, []);
  assert.equal(M.buildPreset('junk'), null);
  const svg = M.armorSchemeHtml({ angleDeg: 60, hullFront: 100, hullSide: 50 });
  assert.match(svg, /<svg/);
  assert.match(svg, /Лоб 100→200/);
  assert.match(svg, /Борт 50→100/);
  assert.match(svg, /Корма —→—/);
  assert.match(index, /data-lab-preset/);
  assert.match(index, /inLabArmorSide/);
  assert.match(index, /armorSchemeBox/);
  assert.match(index, /oninput=updArmorScheme/);
  assert.match(index, /Рассчитать сборку и ранги/);
  assert.match(index, /Сравнение до 8 танков/);
});

test('ПКОН4: калькуляторы контейнеров/розыгрыша/подписки, турнирный экран из API', () => {
  assert.match(index, /Калькулятор контейнеров/);
  assert.match(index, /Калькулятор розыгрыша/);
  assert.match(index, /Калькулятор подписки/);
  assert.match(index, /btnDrawCalc/);
  const d = M.drawCalc({ tries: 10, chancePct: 10, pricePerTry: 5 });
  assert.deepEqual([d.expected, d.probAtLeastOnePct, d.totalCost], [1, 65.13, 50]);
  // реальные команды API: battles/wins без rating — посев по боям
  const b = M.tournamentBracket([
    { name: 'A', battles: 10, wins: 6 },
    { name: 'B', battles: 4, wins: 1 },
    { name: 'C', battles: 8, wins: 8 },
  ]);
  assert.equal(b.teams[0].name, 'A');
  assert.equal(b.teams[0].winratePct, 60);
  assert.equal(b.pairs[0][1].name, 'B');
  const html = M.progressCardHtml({ tournamentTeams: [{ name: 'A', battles: 10, wins: 6 }] });
  assert.match(html, /Турниры \(свои команды из API\)/);
  assert.match(html, /btnTournamentsProgress/);
  assert.doesNotMatch(M.progressCardHtml({ tournamentButton: false }), /btnTournamentsProgress/);
  // баг-фикс: источник команд — wgAccuracy.tournaments.teams, не пустой v230
  assert.match(
    index,
    /S\.wgAccuracy&&S\.wgAccuracy\.tournaments&&S\.wgAccuracy\.tournaments\.teams/,
  );
  assert.doesNotMatch(index, /v230\.tournamentTeams/);
  assert.match(index, /btnTournamentsProgress/);
});

test('DEL-H2: один контроль функции на экран (аудит id по экранам)', () => {
  // каждый id контрола встречается ровно один раз в DOM-шаблоне
  for (const id of [
    'btnSaveKey',
    'btnCheckKey',
    'btnSaveKeyLogin',
    'btnCheckKeyLogin',
    'btnSearchClan',
    'btnSearchClanMain',
    'btnClanP1Exe',
    'btnLicStrip',
    'btnLicActivate',
    'btnTournamentsProgress',
    'btnDrawCalc',
  ]) {
    assert.equal(count(new RegExp('id=["\']' + id + '["\']', 'g')), 1, id);
  }
  // подписи честно различают разные функции, а не дублируют одну
  assert.match(index, />Сохранить ключ</);
  assert.match(index, />Проверить без сохранения</);
  assert.match(index, />Найти клан</);
  assert.match(index, />Загрузить клан \(/); // Ф31: регион в подписи
  assert.match(index, /'Открыть лицензию'/);
  const audit = M.duplicateControlAudit([
    { name: 'вход', functions: ['save-key', 'check-key-without-save', 'find-clan', 'trial'] },
    { name: 'главная', functions: ['find-clan', 'open-license'] },
    { name: 'настройки-ключи', functions: ['save-key', 'check-key-without-save'] },
    { name: 'настройки-лицензия', functions: ['activate-license'] },
    { name: 'прогресс', functions: ['load-clan', 'load-tournaments'] },
  ]);
  assert.equal(audit.ok, true);
});

test('MAXC5: единая proxy-политика, cert-экран без секретов, диагностика поимённо', () => {
  assert.match(main, /setProxy\(\{ mode: 'system' \}\)/);
  assert.match(main, /certificateErrorModel/);
  assert.match(main, /store\.lastApiError = \{ at:/);
  assert.match(main, /callback\(false\)/);
  assert.doesNotMatch(main, /certificate-error[\s\S]{0,400}callback\(true\)/);
  const cm = WinEnv.certificateErrorModel({
    url: 'https://api.example/x?application_id=SECRETKEY123',
    error: 'ERR_CERT_AUTHORITY_INVALID',
  });
  assert.equal(cm.accept, false);
  assert.equal(cm.host, 'api.example');
  assert.doesNotMatch(cm.message, /SECRETKEY123|application_id/);
  assert.deepEqual(
    WinEnv.pacProxyDecision(
      'function FindProxyForURL(u,h){return "PROXY proxy.corp:8080";}',
      'https://a.b/',
    ),
    { kind: 'proxy', host: 'a.b', proxyHost: 'proxy.corp', proxyPort: 8080 },
  );
  assert.equal(WinEnv.pacProxyDecision('return "DIRECT"', 'https://a.b/').kind, 'direct');
  assert.equal(WinEnv.pacProxyDecision('мусор', 'https://a.b/').kind, 'unknown');
  const diag = WinEnv.proxyDiagnostics({
    renderer: { ok: true },
    main: { ok: false },
    updater: {},
  });
  assert.deepEqual(diag.failed, ['main']);
  assert.deepEqual(diag.unknown, ['updater']);
  assert.match(diag.detail, /главный процесс/);
  assert.match(diag.policy, /netSession/);
});

test('MAXC5 mitm-стенд: PAC+прокси работает, свой CA без доверия отклоняется поимённо', async () => {
  const origin = http.createServer((_req, res) => res.end('origin-ok'));
  await new Promise((r) => origin.listen(0, '127.0.0.1', r));
  const originPort = origin.address().port;
  let proxied = 0;
  const proxy = http.createServer((req, res) => {
    proxied++;
    const u = new URL(req.url);
    http.get({ host: u.hostname, port: u.port, path: u.pathname }, (up) => {
      let body = '';
      up.on('data', (c) => (body += c));
      up.on('end', () => res.end(body));
    });
  });
  await new Promise((r) => proxy.listen(0, '127.0.0.1', r));
  const proxyPort = proxy.address().port;
  try {
    const pac = 'function FindProxyForURL(u,h){return "PROXY 127.0.0.1:' + proxyPort + '";}';
    const decision = WinEnv.pacProxyDecision(pac, 'http://127.0.0.1:' + originPort + '/');
    assert.equal(decision.kind, 'proxy');
    const body = await new Promise((resolve, reject) => {
      http
        .get(
          {
            host: decision.proxyHost,
            port: decision.proxyPort,
            path: 'http://127.0.0.1:' + originPort + '/',
          },
          (res) => {
            let b = '';
            res.on('data', (c) => (b += c));
            res.on('end', () => resolve(b));
          },
        )
        .on('error', reject);
    });
    assert.equal(body, 'origin-ok');
    assert.equal(proxied, 1);
    // самоподписанный CA стенда: недоверенный сертификат отклоняется
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bs-mitm-'));
    try {
      execFileSync(
        'openssl',
        [
          'req',
          '-x509',
          '-newkey',
          'rsa:2048',
          '-nodes',
          '-keyout',
          path.join(dir, 'key.pem'),
          '-out',
          path.join(dir, 'cert.pem'),
          '-days',
          '1',
          '-subj',
          '/CN=127.0.0.1',
        ],
        { stdio: 'ignore' },
      );
      const tlsServer = https.createServer(
        {
          key: fs.readFileSync(path.join(dir, 'key.pem')),
          cert: fs.readFileSync(path.join(dir, 'cert.pem')),
        },
        (_req, res) => res.end('tls-ok'),
      );
      await new Promise((r) => tlsServer.listen(0, '127.0.0.1', r));
      const tlsPort = tlsServer.address().port;
      try {
        const err = await new Promise((resolve) => {
          https
            .get(
              { host: '127.0.0.1', port: tlsPort, path: '/?application_id=SECRETKEY123' },
              (_res) => resolve(null),
            )
            .on('error', resolve);
        });
        assert.ok(err, 'недоверенный CA обязан отклоняться');
        const model = WinEnv.certificateErrorModel({
          url: 'https://127.0.0.1:' + tlsPort + '/?application_id=SECRETKEY123',
          error: err.code || 'ERR_CERT_AUTHORITY_INVALID',
        });
        assert.equal(model.accept, false);
        assert.doesNotMatch(model.message, /SECRETKEY123/);
        const diag = WinEnv.proxyDiagnostics({
          renderer: { ok: true },
          main: { ok: false, detail: model.message },
          updater: { ok: true },
        });
        assert.deepEqual(diag.failed, ['main']);
      } finally {
        tlsServer.close();
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  } finally {
    proxy.close();
    origin.close();
  }
});

test('гигиена: build.files, модули ≤600, main не вырос, без пустых catch', () => {
  assert.ok(
    pkg.build.files.includes('renderer/desktop-wave103.js') ||
      pkg.build.files.includes('renderer/**/*'),
    'renderer/desktop-wave103.js покрыт build.files (фаза31: glob renderer/**/*)',
  );
  assert.ok(pkg.build.files.includes('win-env230.js'));
  for (const rel of ['renderer/desktop-wave103.js', 'win-env230.js']) {
    const src = read(rel);
    assert.ok(src.split('\n').length - 1 <= capFor(rel, 600), rel + ' сверх cap'); // фаза32
    assert.doesNotMatch(src, /catch\s*(\([^)]*\))?\s*\{\s*\}/, rel);
  }
  assert.ok(main.split('\n').length - 1 <= capFor('main.js'), 'main не вырос');
  assert.match(M.progressCardHtml({ sessionBattles: [{ win: true }] }), /винрейт 100%/);
});
