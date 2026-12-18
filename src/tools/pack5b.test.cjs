// pack5b.test.cjs — пакет 5б «Упаковка, дубли, hardening, XSS, санитизация» (2.2.7).
// Запуск: node --test tools/pack5b.test.cjs
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor } = require('./ratchet-cap230.cjs'); // фаза32: капы из baseline
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');

const requireHere = createRequire(__filename);
const ROOT = path.join(__dirname, '..');
const SelfCheck = requireHere('../self-check.js');
const Quests = requireHere('../quests.js');
const Farm = requireHere('../farm.js');
const Trend = requireHere('../trend.js');
const { checkPackCompleteness, coveredByFiles, moduleSpecs } =
  requireHere('./pack-completeness.js');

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
  const pkg = JSON.parse(read('package.json'));
  // Реальная упаковка, а не форма записи: main давно грузит эти модули
  // через lazyRequire (прокси, require при первом обращении), поэтому
  // проверяем достижимость именно этим путём + покрытие build.files
  // тем же матчером, что и pack-completeness (glob renderer/**/* и
  // '!'-исключения с порядком), + строку в asar-ordering. Спецификатор
  // сверяем через moduleSpecs (маскирует комментарии/строки): упоминание
  // в комментарии достижимостью не считается.
  const specs = moduleSpecs(path.join(ROOT, 'main.js'));
  const ordering = read(pkg.build.asar.ordering)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  for (const f of ['game-features.js', 'tank-specs.js']) {
    const rel = 'renderer/' + f;
    assert.ok(
      main.includes("lazyRequire('./" + rel + "')"),
      'main грузит ' + rel + ' через lazyRequire',
    );
    assert.ok(specs.includes('./' + rel), 'pack-completeness видит спецификатор ./' + rel);
    assert.equal(
      coveredByFiles(rel, pkg.build.files),
      true,
      rel + ' покрыт build.files (иначе Cannot find module в установщике)',
    );
    assert.ok(ordering.includes(rel), rel + ' есть в ' + pkg.build.asar.ordering);
    // Матчер не ослаблен: без паттерна и с поздним исключением — не покрыт.
    assert.equal(coveredByFiles(rel, ['main.js']), false, rel + ' без паттерна не покрыт');
    assert.equal(
      coveredByFiles(rel, ['renderer/**/*', '!' + rel]),
      false,
      rel + ' с !-исключением после glob не покрыт',
    );
  }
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
  // Ф31: окно настроек — локальная переменная win, вид local-settings.
  assert.ok(
    main.includes("hardenWebContents(win.webContents, 'local-settings', 'настройки виджета')"),
  );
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
  // Группа E: clanMembersHtml использует numOr0 — harness включает хелпер.
  const numLine = html.match(/function numOr0\(v\)\{.*\}/)[0];
  // Ф31: сигнатура clanMembersHtml(clanName, members, dropped, note).
  const clanFn = html.match(
    /function clanMembersHtml\(clanName, members, dropped, note\)\{[\s\S]*?\n\}/,
  )[0];
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(
    // Ф31: clanMembersHtml зовёт fmt/clanRoleRu — harness даёт заглушки.
    'const fmt = (v) => String(v); const clanRoleRu = (r) => String(r == null ? "" : r);\n' +
      escLine +
      '\n' +
      numLine +
      '\n' +
      clanFn +
      '\nthis.__clan = clanMembersHtml; this.__esc = escHtml;',
    ctx,
  );
  const evil = '"><img src=x onerror=alert(1)>';
  const out = ctx.__clan('Клан', [{ nickname: evil, role: evil, account_id: 1 }], 0, '');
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
    for (m = re.exec(line); m !== null; m = re.exec(line)) {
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
  // Ф31: день с битым winrate/avgDamage спасается пересчётом из счётчиков
  // (winrate 60, avgDamage null); невозможный wins>battles отброшен.
  assert.equal(out.days.length, 2);
  assert.equal(out.days[0].winrate, 60);
  assert.equal(out.days[0].avgDamage, null);
  assert.equal(out.days[1].winrate, 62.5);
  assert.equal(out.hasData, true);
});

test('санитизация: quests/farm/trend не показывают невозможное', () => {
  const q = SelfCheck.sanitizeQuests([
    { id: 'a', target: 100, progress: -50, done: true, unlockedAt: '2026-01-01' },
    { id: 'b', target: 10, progress: 15, done: false },
    { id: 'c', target: NaN, progress: Infinity, done: true },
  ]);
  assert.equal(q[0].progress, null); // Ф31: невозможный прогресс — честный null, не 0
  // 2.2.8 (П4б): полученное достижение санитизация не отзывает даже
  // при упавшем/битом прогрессе, дата получения сохраняется.
  assert.equal(q[0].done, true);
  assert.equal(q[0].unlockedAt, '2026-01-01');
  assert.equal(q[1].done, true);
  assert.equal(q[2].progress, null);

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
    // Ф31: невозможный прогресс — null (не факт), конечный — неотрицателен.
    assert.ok(
      q.progress === null || (q.progress >= 0 && Number.isFinite(q.progress)),
      q.id + ' progress=' + q.progress,
    );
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

test('распил 2.3.0: premium-look-core ≤600, регистрация, реэкспорт ===, порядок загрузки', () => {
  const Core = requireHere('../renderer/premium-look-core.js');
  const PremiumLook = requireHere('../renderer/premium-look.js');
  for (const k of [
    'OKABE',
    'CB',
    'cbColors',
    'colorblindOn',
    'luminance',
    'contrast',
    'cbBand',
    'cbScale',
    'cbWinrate',
    'LUCIDE',
    'lucide',
    'SEMANTIC_CUES',
    'cueKind',
  ])
    assert.equal(PremiumLook[k], Core[k], k);
  assert.deepEqual(Object.keys(PremiumLook), [
    'VERSION',
    'OKABE',
    'CB',
    'cbColors',
    'colorblindOn',
    'luminance',
    'contrast',
    'cbBand',
    'cbScale',
    'cbWinrate',
    'LUCIDE',
    'FEATHER_DERIVED',
    'lucide',
    'SEMANTIC_CUES',
    'cueKind',
    'isSilentSuccess',
    'snapshotVals',
    'flashChanged',
    'withViewTransition',
    'COMMANDS',
    'filterCommands',
  ]);
  for (const f of ['premium-look.js', 'premium-look-core.js']) {
    const src = read('renderer/' + f);
    assert.ok(src.split('\n').length - 1 <= capFor(f, 600), f + ' ≤600 строк');
  }
  const indexHtml = read('renderer/index.html');
  assert.ok(
    indexHtml.indexOf('premium-look-core.js') < indexHtml.indexOf('premium-look.js'),
    'core грузится перед родителем',
  );
  const pkg = JSON.parse(read('package.json'));
  assert.ok(pkg.build.files.includes('renderer/**/*'), 'core покрыт renderer-glob build.files');
  const ordering = read('asar-ordering.txt').split('\n');
  assert.ok(
    ordering.indexOf('renderer/premium-look-core.js') <
      ordering.indexOf('renderer/premium-look.js'),
  );
  const startup = read('startup230.js');
  assert.ok(
    startup.indexOf("'renderer/premium-look-core.js'") <
      startup.indexOf("'renderer/premium-look.js'"),
  );
  const catchBaseline = JSON.parse(read('tools/catch-ratchet-baseline.json'));
  assert.deepEqual(catchBaseline.files['renderer/premium-look-core.js'], {
    commentOnly: 0,
    empty: 0,
    promiseEmpty: 0,
  });
  const ratchet = JSON.parse(read('tools/ratchet-baseline.json'));
  assert.ok(
    !('premium-look.js' in ratchet.grandfatheredRenderer) ||
      ratchet.grandfatheredRenderer['premium-look.js'] > 600,
    'grandfatheredRenderer только для >600: premium-look.js',
  ); // фаза32
  // Браузерный глобал: core+родитель без module, как скрипты index.html.
  const ctx = { console };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(read('renderer/premium-look-core.js'), ctx);
  vm.runInContext(read('renderer/premium-look.js'), ctx);
  assert.equal(ctx.PremiumLook.cbWinrate, ctx.PremiumLookCore.cbWinrate);
  assert.equal(ctx.PremiumLook.cbWinrate(61.95), PremiumLook.cbWinrate(61.95));
  assert.equal(ctx.PremiumLook.isSilentSuccess('Обновлено'), true);
});

test('группа E: flashChanged CK23 vs KU09 — новый безключевой не мигает', () => {
  // Конфликт KU09 (ключ убрали — мигать) vs CK23 (новый элемент — не
  // мигать): тождество элемента без ключа недоказуемо, ложная вспышка
  // хуже пропущенной — выбрана семантика CK23. Изменённое значение
  // того же ключевого элемента по-прежнему мигает.
  const PremiumLook = requireHere('../renderer/premium-look.js');
  const node = (text, id) => ({
    textContent: text,
    id: id || '',
    getAttribute: () => null,
    classList: {
      add() {
        this.added = true;
      },
    },
  });
  const doc = (nodes) => ({ querySelectorAll: () => nodes });
  assert.equal(PremiumLook.flashChanged(doc([node('200')]), [{ k: '#a', t: '100' }]), 0);
  assert.equal(PremiumLook.flashChanged(doc([node('200', 'a')]), [{ k: '#a', t: '100' }]), 1);
  assert.equal(PremiumLook.flashChanged(doc([node('100', 'a')]), [{ k: '#a', t: '100' }]), 0);
});

test('фаза 47 фронт B: каждая цель loadFile покрыта build.files и в KEY_FILES (#36)', () => {
  const { loadFileTargets } = requireHere('./pack-completeness.js');
  const Integrity = requireHere('../integrity.js');
  const pkg = JSON.parse(read('package.json'));
  const targets = loadFileTargets(path.join(ROOT, 'main.js'));
  // Главное окно, виджет и настройки виджета — index; тосты — toast.
  assert.deepEqual(targets.map((t) => t.rel).sort(), [
    'renderer/index.html',
    'renderer/index.html',
    'renderer/index.html',
    'renderer/toast.html',
  ]);
  for (const rel of new Set(targets.map((t) => t.rel))) {
    assert.ok(fs.existsSync(path.join(ROOT, rel)), rel + ' существует');
    assert.ok(coveredByFiles(rel, pkg.build.files), rel + ' покрыт build.files');
    assert.ok(
      Integrity.KEY_FILES.includes('resources/app.asar/' + rel),
      rel + ' в startup integrity KEY_FILES',
    );
  }
  // Seeded: цель есть на диске, но вне build.files — детектор падает
  // поименно; цели нет на диске — падает; dynamic-путь — падает.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pack47-'));
  try {
    fs.mkdirSync(path.join(dir, 'renderer'));
    fs.writeFileSync(path.join(dir, 'renderer', 'index.html'), '<html/>\n');
    fs.writeFileSync(
      path.join(dir, 'main.js'),
      "win.loadFile(path.join(__dirname, 'renderer', 'index.html'));\n",
    );
    fs.writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({ version: '0.0.0', build: { files: ['main.js'] } }),
    );
    let res = checkPackCompleteness(dir, null);
    assert.equal(res.ok, false);
    assert.ok(
      res.errors.some((e) => e.includes('loadFile') && e.includes('renderer/index.html')),
      res.errors.join('; '),
    );
    fs.writeFileSync(
      path.join(dir, 'main.js'),
      "win.loadFile(path.join(__dirname, 'renderer', 'toast.html'));\n",
    );
    fs.writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({ version: '0.0.0', build: { files: ['main.js', 'renderer/**/*'] } }),
    );
    res = checkPackCompleteness(dir, null);
    assert.equal(res.ok, false);
    assert.ok(
      res.errors.some((e) => e.includes('loadFile') && e.includes('toast.html')),
      res.errors.join('; '),
    );
    fs.writeFileSync(path.join(dir, 'main.js'), 'win.loadFile(pagePath);\n');
    res = checkPackCompleteness(dir, null);
    assert.equal(res.ok, false);
    assert.ok(
      res.errors.some((e) => e.includes('loadFile') && e.includes('нестатическим')),
      res.errors.join('; '),
    );
    // Голый литерал вне build.files — та же поименная ошибка.
    fs.writeFileSync(path.join(dir, 'main.js'), "win.loadFile('renderer/index.html');\n");
    fs.writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({ version: '0.0.0', build: { files: ['main.js'] } }),
    );
    res = checkPackCompleteness(dir, null);
    assert.equal(res.ok, false);
    assert.ok(
      res.errors.some((e) => e.includes('loadFile') && e.includes('renderer/index.html')),
      res.errors.join('; '),
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
