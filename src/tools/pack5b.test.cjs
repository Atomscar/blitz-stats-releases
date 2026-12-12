// pack5b.test.cjs — пакет 5б «Упаковка, дубли, hardening, XSS, санитизация» (2.2.7).
// Запуск: node --test tools/pack5b.test.cjs
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { createRequire } = require('node:module');

const requireHere = createRequire(__filename);
const ROOT = path.join(__dirname, '..');
const SelfCheck = requireHere('../self-check.js');
const Quests = requireHere('../quests.js');
const Farm = requireHere('../farm.js');
const Trend = requireHere('../trend.js');
const { checkPackCompleteness } = requireHere('./pack-completeness.js');

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

// ---------- 1. Упаковка ----------
test('упаковка: каждый локальный require покрыт build.files, дублей нет', () => {
  const res = checkPackCompleteness(ROOT, null);
  assert.equal(res.ok, true, res.errors.join('; '));
  assert.ok(res.checkedRequires >= 30, 'проверено require: ' + res.checkedRequires);
});

test('упаковка: проверка ПАДАЕТ при непокрытом require и мёртвом паттерне', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pack5b-'));
  try {
    fs.writeFileSync(path.join(dir, 'main.js'), "require('./diagnostics.js');\n");
    fs.writeFileSync(path.join(dir, 'diagnostics.js'), 'module.exports = {};\n');
    fs.writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({
        version: '0.0.0',
        build: { files: ['main.js', 'sentry-init.js'] },
      }),
    );
    const res = checkPackCompleteness(dir, null);
    assert.equal(res.ok, false);
    assert.ok(
      res.errors.some((e) => e.includes('diagnostics.js')),
      res.errors.join('; '),
    );
    assert.ok(
      res.errors.some((e) => e.includes('sentry-init.js')),
      res.errors.join('; '),
    );
    // дубль корень↔renderer тоже падает
    fs.mkdirSync(path.join(dir, 'renderer'));
    fs.writeFileSync(path.join(dir, 'renderer', 'diagnostics.js'), 'module.exports = {};\n');
    const res2 = checkPackCompleteness(dir, null);
    assert.ok(
      res2.errors.some((e) => e.includes('дубль')),
      res2.errors.join('; '),
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('упаковка: pack-asar читает package.json своего дерева, не корневой', () => {
  const src = read('tools/pack-asar.js');
  assert.ok(src.includes("path.join(ROOT, 'package.json')"), 'источник истины — дерево приложения');
  assert.ok(src.includes('checkPackCompleteness'), 'pack-asar запускает проверку полноты');
});

// ---------- 2. Дубли и бренды ----------
test('дубли: корневых p1/game/speech/tank-specs нет, main грузит renderer-копии', () => {
  for (const f of ['p1-features.js', 'game-features.js', 'speech.js', 'tank-specs.js']) {
    assert.equal(fs.existsSync(path.join(ROOT, f)), false, f + ' в корне не должно быть');
    assert.equal(fs.existsSync(path.join(ROOT, 'renderer', f)), true, 'renderer/' + f);
  }
  const main = read('main.js');
  assert.ok(main.includes("require('./renderer/game-features.js')"));
  assert.ok(main.includes("require('./renderer/tank-specs.js')"));
  const pkg = JSON.parse(read('package.json'));
  for (const f of ['p1-features.js', 'game-features.js', 'speech.js', 'tank-specs.js']) {
    assert.ok(!pkg.build.files.includes(f), f + ' не пакуется из корня');
  }
});

test('бренды: BlitzKit в UI-строках нет; Wargaming — только ключ/вход/юридический подвал', () => {
  const uiFiles = [
    'renderer/index.html',
    'renderer/p1-features.js',
    'renderer/game-features.js',
    'renderer/premium-look.js',
    'main.js',
    'farm.js',
    'diagnostics.js',
  ];
  for (const f of uiFiles) {
    const lines = read(f).split('\n');
    lines.forEach((line, i) => {
      const code = line.replace(/\/\/.*$/, '');
      if (/BlitzKit/.test(code) && /'[^']*BlitzKit|"[^"]*BlitzKit|`[^`]*BlitzKit/.test(code)) {
        assert.fail(f + ':' + (i + 1) + ' бренд BlitzKit в строке: ' + line.trim().slice(0, 120));
      }
    });
  }
  // NO_DATA-строки game-features (уходят в UI из main) — без брендов.
  const gf = requireHere('../renderer/game-features.js');
  for (const v of Object.values(gf.NO_DATA)) {
    assert.ok(!/Wargaming|BlitzKit/.test(v), v);
  }
});

// ---------- 3. Hardening + CSP ----------
test('hardening: ни одного sandbox:false, hardenWebContents на каждое окно', () => {
  const main = read('main.js');
  const code = main
    .split('\n')
    .filter((l) => !l.trim().startsWith('//'))
    .join('\n');
  assert.ok(!/sandbox:\s*false/.test(code), 'sandbox:false запрещён');
  const windows = (code.match(/new BrowserWindow\(/g) || []).length;
  const hardened = (code.match(/hardenWebContents\([a-zA-Z]+\.webContents/g) || []).length;
  // Скрытое окно карточки сессии (data: URL, без preload) — единственное
  // без hardenWebContents; остальные окна обязаны быть hardening.
  assert.ok(hardened >= windows - 1, 'окон ' + windows + ', hardened ' + hardened);
  assert.ok(main.includes("hardenWebContents(widgetSettingsWin.webContents, 'local')"));
});

test('CSP: meta во всех html окон, без внешних источников', () => {
  for (const f of ['renderer/index.html', 'renderer/toast.html']) {
    // splash.html удалён: окно нигде не создавалось
    const html = read(f);
    const m = html.match(/Content-Security-Policy" content="([^"]+)"/);
    assert.ok(m, f + ': нет CSP');
    assert.ok(m[1].includes("default-src 'self'"), f);
    assert.ok(m[1].includes("object-src 'none'"), f);
    assert.ok(m[1].includes("connect-src 'none'"), f);
    assert.ok(!/https?:/.test(m[1]), f + ': внешних источников в CSP нет');
  }
});

// ---------- 4. XSS ----------
test('XSS: escHtml экранирует кавычки; вредоносный ник/ошибка — текстом', () => {
  const html = read('renderer/index.html');
  const escLine = html.match(/const escHtml = .*;/)[0];
  const clanFn = html.match(/function clanMembersHtml\(members\)\{[\s\S]*?\n\}/)[0];
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(
    escLine + '\n' + clanFn + '\nthis.__clan = clanMembersHtml; this.__esc = escHtml;',
    ctx,
  );
  const evil = '"><img src=x onerror=alert(1)>';
  const out = ctx.__clan([{ nickname: evil, role: evil, account_id: 1 }]);
  assert.ok(!out.includes('<img'), 'разметка ника не должна попасть в DOM: ' + out);
  assert.ok(out.includes('&lt;img'), 'ник виден текстом');
  assert.ok(!out.includes('onerror=alert(1)>'), 'onerror не исполняется');
  assert.equal(ctx.__esc(evil), '&quot;&gt;&lt;img src=x onerror=alert(1)&gt;');
  assert.equal(ctx.__esc("a'b"), 'a&#39;b');
});

test('XSS-гейт: интерполяции nickname/message/provider/role только через escHtml', () => {
  const html = read('renderer/index.html');
  const bad = [];
  html.split('\n').forEach((line, i) => {
    const re = /\$\{([^{}]*)\}/g;
    let m;
    while ((m = re.exec(line)) !== null) {
      const e = m[1];
      if (
        /(nickname|\.message|provider|\.role|lastApiError|updateMsg|activationMsg\.text|releaseNotes)/.test(
          e,
        ) &&
        !/escHtml|esc\(|toLocale/.test(e) &&
        !/===|!==/.test(e)
      ) {
        bad.push(i + 1 + ': ${' + e.slice(0, 80) + '}');
      }
    }
    if (/innerHTML\s*=.*\+\s*\(?(r|mr)\.message/.test(line) && !line.includes('escHtml')) {
      bad.push(i + 1 + ': innerHTML + message без escHtml');
    }
  });
  assert.deepEqual(bad, []);
});

// ---------- 5. Санитизация производных представлений ----------
test('санитизация: history chart отбрасывает невозможные дни', () => {
  const out = SelfCheck.sanitizeHistoryChart({
    days: [
      { date: '2026-12-10', battles: 10, wins: 20, winrate: 200, avgDamage: 1000 },
      { date: '2026-12-11', battles: 10, wins: 6, winrate: 999, avgDamage: -5 },
      { date: '2026-12-12', battles: 8, wins: 5, winrate: 1, avgDamage: 1900 },
      { date: 'x', battles: NaN, wins: 1, avgDamage: 1 },
    ],
    snapshots: 4,
  });
  assert.equal(out.days.length, 1);
  assert.equal(out.days[0].winrate, 62.5);
  assert.equal(out.hasData, true);
});

test('санитизация: quests/farm/trend не показывают невозможное', () => {
  const q = SelfCheck.sanitizeQuests([
    { id: 'a', target: 100, progress: -50, done: true, unlockedAt: '2026-01-01' },
    { id: 'b', target: 10, progress: 15, done: false },
    { id: 'c', target: NaN, progress: Infinity, done: true },
  ]);
  assert.equal(q[0].progress, 0);
  // 2.2.8 (П4б): полученное достижение санитизация не отзывает даже
  // при упавшем/битом прогрессе, дата получения сохраняется.
  assert.equal(q[0].done, true);
  assert.equal(q[0].unlockedAt, '2026-01-01');
  assert.equal(q[1].done, true);
  assert.equal(q[2].progress, 0);

  const f = SelfCheck.sanitizeFarm({
    topByXp: [
      { tankId: 1, battles: 100, xpPerBattle: -10, avgDamage: 100, winrate: 50 },
      { tankId: 2, battles: 100, xpPerBattle: 900, avgDamage: -1, winrate: 250 },
    ],
  });
  assert.equal(f.topByXp.length, 1);
  assert.equal(f.topByXp[0].tankId, 2);
  assert.equal(f.topByXp[0].avgDamage, null);
  assert.equal(f.topByXp[0].winrate, null);

  const tr = SelfCheck.sanitizeTrend({
    status: 'ok',
    battles: 40,
    winrateFrom: 55,
    winrateTo: 250,
    winrateDeltaPp: 195,
    avgDamageDelta: 10,
    text: '▲ +195%',
  });
  assert.equal(tr.status, 'insufficient');
  // Пакет 6е: половины обязаны сходиться с итогом; Δ=3 п.п. на
  // 100+100 внутри интервала Ньюкомба–Уилсона — стрелки нет.
  const tr2 = SelfCheck.sanitizeTrend({
    status: 'ok',
    battles: 200,
    firstBattles: 100,
    firstWins: 55,
    secondBattles: 100,
    secondWins: 58,
    winrateFrom: 55,
    winrateTo: 58,
    winrateDeltaPp: 999,
    avgDamageDelta: 10,
    text: 'мусор',
  });
  assert.equal(tr2.winrateDeltaPp, 3);
  assert.equal(tr2.arrow, '►');
  assert.ok(tr2.text.includes('+3%'));
});

test('санитизация источников: quests/farm/trend клампят сырые входы', () => {
  const quests = Quests.evaluateQuests(
    {
      career: { totalBattles: -100, wins: -5, survival: 250, hitRate: 300, recordDamage: -1 },
      topTanks: [{ battles: -500 }],
      sessionBattles: [{ win: true, damage: -100 }],
      maxBattleDamage: -10,
    },
    {},
  );
  for (const q of quests) {
    assert.ok(q.progress >= 0 && Number.isFinite(q.progress), q.id + ' progress=' + q.progress);
    assert.equal(q.done, false, q.id);
  }
  const farm = Farm.rankFarmTanks(
    [{ tank_id: 1, battles: 100, xp: -5000, wins: 250, damage_dealt: -100 }],
    20,
  );
  // ПКФ229: отрицательный xp — не данные, строка не ранжируется как 0.
  assert.equal(farm.length, 0);
  const deltas = Trend.snapshotDeltas([
    { date: '2026-12-10', regularBattles: 100, wins: 50, damageDealt: 100000 },
    { date: '2026-12-11', regularBattles: 110, wins: 90, damageDealt: 50000 },
  ]);
  assert.equal(deltas[0].wins, 0); // несогласованные победы неизвестны, не clamp
  assert.equal(deltas[0].winsKnown, false);
  assert.equal(deltas[0].damage, 0);
});
