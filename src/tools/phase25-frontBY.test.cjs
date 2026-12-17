// Фаза 25, фронт BY: unit ремонта DH2006 OA/OB/OC (19 дефектов, P1=6).
// Свежий store с дефолтами без переключателей (урок 2.2.6); входы —
// отличные от proof-фикстур, seeded-мутанты обязаны краснеть детекторами.
'use strict';
const test = require('./neighbour-test230.cjs').forTree('blitz-stats-web'); // фаза32 H
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const SRC = path.join(__dirname, '..');
const WEB = path.join(SRC, '..', '..', 'blitz-stats-web');
const read = (p) => fs.readFileSync(p, 'utf8');
const mainSrc = read(path.join(SRC, 'main.js'));
const exeIndex = read(path.join(SRC, 'renderer', 'index.html'));
const webIndex = test.readNeighbour(path.join(WEB, 'index.html'));
const webBlitz = test.readNeighbour(path.join(WEB, 'web-blitz.js'));

function extractFn(src, name) {
  const i = src.indexOf('function ' + name + '(');
  assert.ok(i >= 0, 'не найдена функция ' + name);
  let depth = 0;
  for (let k = src.indexOf('{', i); k < src.length; k++) {
    if (src[k] === '{') depth++;
    else if (src[k] === '}' && --depth === 0) return src.slice(i, k + 1);
  }
  throw new Error('незакрытая функция ' + name);
}
function evalIn(code, ctx) {
  const c = vm.createContext(Object.assign({ console }, ctx || {}));
  vm.runInContext(code, c);
  return c;
}
function inlineParses(html) {
  return [
    ...html.matchAll(/<script(?![^>]*\bsrc=)(?![^>]*type="application)[^>]*>([\s\S]*?)<\/script>/g),
  ]
    .map((m) => m[1])
    .filter((s) => s.trim())
    .every((s) => {
      try {
        new vm.Script(s);
        return true;
      } catch {
        return false;
      }
    });
}

test('свежий store: дефолты целы, виды включены, автовид выкл', () => {
  const MC = require(path.join(SRC, 'main-core230.js'));
  const fresh = MC.migrateStore({ schemaVersion: 1, settings: {} });
  assert.strictEqual(fresh.settings.language, 'ru');
  const Core = require(path.join(SRC, 'widget-extras-core230.js'));
  assert.strictEqual(Core.enabledWidgetViews(fresh.settings).length, 7);
  const Rel = require(path.join(SRC, 'widget-reliability.js'));
  assert.strictEqual(Rel.autoSwitchAllowed(fresh.settings), false);
  assert.strictEqual(Rel.effectiveWidgetView('tanks', 'post', fresh.settings), 'tanks');
});

test('inline exe+web парсится; seeded комментарий, съевший скобку, виден', () => {
  assert.strictEqual(inlineParses(exeIndex), true);
  assert.strictEqual(inlineParses(webIndex), true);
  assert.strictEqual(
    inlineParses('<script>function f(){ if (x) { g(); // комм } }; }</script>'),
    false,
  );
});

// ---------- OA ----------
function tmpRecorder() {
  const Updates = require(path.join(SRC, 'update-attempts230.js'));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'by-oa-'));
  const installDir = path.join(dir, 'install');
  fs.mkdirSync(installDir);
  const journal = Updates.createJournal({ filePath: path.join(dir, 'update-attempts.json') });
  const notes = [];
  const recorder = Updates.createRecorder({
    journal,
    currentVersion: '2.3.0',
    installDir,
    log: () => {},
    note: (e) => notes.push(String(e && e.message ? e.message : e)),
    getContext: () => ({
      fromVersion: '2.2.8',
      toVersion: '2.3.0',
      channel: 'stable',
      mode: 'full',
      signatureOk: true, // Ф31: подпись доказана
    }),
  });
  return { Updates, installDir, journal, recorder, notes };
}
const integrityOk = {
  ok: true,
  bad: [],
  extra: [],
  issues: [],
  signature: { ok: true },
  versionMismatch: null,
}; // Ф31: форма recorder

test('OA01 маркер установщика читается, completed достижим', () => {
  const { Updates, installDir, journal, recorder, notes } = tmpRecorder();
  const a = journal.start({
    fromVersion: '2.2.8',
    toVersion: '2.3.0',
    phase: 'app-quit',
    signatureOk: true,
  }) /* Ф31: подпись */;
  fs.writeFileSync(
    path.join(installDir, Updates.markerFileName(a.attemptId)),
    JSON.stringify({
      schemaVersion: 1,
      attemptId: a.attemptId,
      toVersion: '2.3.0',
      phase: 'completed',
      exitCode: 0,
    }),
  );
  const marker = recorder.readMarker(journal.lastAttempt());
  assert.ok(marker && marker.phase === 'completed');
  assert.ok(!notes.some((n) => /is not defined/.test(n)));
  assert.strictEqual(recorder.classify(integrityOk, false).outcome, 'completed');
});

test('OA02 ранний classify без целостности не хоронит попытку', () => {
  const { Updates, installDir, journal, recorder } = tmpRecorder();
  const a = journal.start({
    fromVersion: '2.2.8',
    toVersion: '2.3.0',
    phase: 'app-quit',
    signatureOk: true,
  }) /* Ф31: подпись */;
  fs.writeFileSync(
    path.join(installDir, Updates.markerFileName(a.attemptId)),
    JSON.stringify({
      schemaVersion: 1,
      attemptId: a.attemptId,
      toVersion: '2.3.0',
      phase: 'completed',
      exitCode: 0,
    }),
  );
  const early = recorder.classify(null, false);
  assert.notStrictEqual(early.outcome, 'unknown');
  assert.strictEqual(recorder.classify(integrityOk, false).outcome, 'completed');
  // seeded: детектор захоронения в unknown краснеет на мутанте
  const buried = (r) => r && r.outcome === 'unknown' && r.phase === 'unknown';
  assert.strictEqual(buried({ outcome: 'unknown', phase: 'unknown' }), true);
  assert.strictEqual(buried(early), false);
});

test('OA03/04/05 гейты проверки, очереди и ремонтной переустановки в main', () => {
  assert.ok(/updateInstallInFlight \|\| installLaunched\) && internal !== true/.test(mainSrc));
  assert.ok(/checkForUpdates\(true, true\)/.test(mainSrc));
  assert.ok(/updateCheckQueuedManual/.test(mainSrc));
  assert.ok(/Уже идёт другая установка — ремонтный установщик не запускался/.test(mainSrc));
  assert.ok(/alreadyLaunched/.test(mainSrc));
  // seeded: мутант без гейта детектор не пропускает
  const gateOk = (s) => /install-in-flight/.test(s) && /updateCheckQueuedManual/.test(s);
  assert.strictEqual(gateOk(mainSrc), true);
  assert.strictEqual(gateOk('async function checkForUpdates(manual) { return run(); }'), false);
});

// ---------- OB ----------
test('OB08 deltaView на новых известных значениях не падает', () => {
  const Pm = require(path.join(SRC, 'pm228-session230.js'));
  const d = Pm.deltaView(
    { battles: 40, wins: 25, damage: 76000 },
    { battles: 10, wins: 5, damage: 15000 },
  );
  assert.strictEqual(d.battles, 30);
  assert.strictEqual(d.wins, 20);
  assert.ok(Math.abs(d.winrate - 66.6667) < 0.001);
  assert.ok(Pm.sanitizeImportedDailyGoals({ targetBattles: 12, targetWinrate: 58 }));
});

test('OB01/07 web: капы по точному частному и выстрелы сегодня', () => {
  const webDynamics = (career, snapshots, dailyBase, dailyOk) =>
    evalIn(extractFn(webBlitz, 'computeDynamics'), {
      store: {
        career,
        account: { account_id: 3 },
        dailyBase: dailyBase || null,
        customPeriod: null,
        serverSnapshots: null,
      },
      allSnapshots: () => snapshots,
      gameDay: () => '2026-12-14',
      gameDayShift: (d, n) =>
        new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10),
      dailyBaseValid: () => !!dailyOk,
      honestRatio2Web: evalIn(extractFn(webBlitz, 'honestRatio2Web'), {}).honestRatio2Web,
      honestPctWeb: evalIn(extractFn(webBlitz, 'honestPctWeb'), {}).honestPctWeb,
    }).computeDynamics(); // Ф31: помощники честных долей
  // неделя: 500 боёв, урон 10000200 => 20000,4/бой выше капа: null
  const dyn = webDynamics(
    {
      regularBattles: 1500,
      wins: 900,
      damageDealt: 10000200,
      xp: 5000200,
      frags: 3502,
      survived: 700,
      shots: 30000,
      hits: 24000,
    },
    {
      '2026-12-07': {
        battles: 1000,
        wins: 600,
        damage: 0,
        xp: 0,
        frags: 0,
        survived: 450,
        shots: 20000,
        hits: 16000,
        accountId: 3,
      },
    },
  );
  assert.strictEqual(dyn.week.battles, 500);
  assert.strictEqual(dyn.week.avgDamage, null);
  assert.strictEqual(dyn.week.avgXp, null);
  assert.strictEqual(dyn.week.fragsPerBattle, null);
  // сегодня: 3000000 выстрелов на 500 боёв — точность null
  const dynToday = webDynamics(
    {
      regularBattles: 500,
      wins: 300,
      damageDealt: 900000,
      xp: 350000,
      frags: 520,
      survived: 230,
      shots: 3000000,
      hits: 1500000,
    },
    {},
    {
      date: '2026-12-14',
      battles: 0,
      wins: 0,
      damage: 0,
      xp: 0,
      frags: 0,
      survived: 0,
      shots: 0,
      hits: 0,
    },
    true,
  );
  assert.strictEqual(dynToday.today.accuracy, null);
});

test('OB02 коэффициент урона: гейты боёв и капов exe', () => {
  const buildCareer = require(path.join(SRC, 'main-core2-230.js')).buildCareer;
  const mk = (all) =>
    buildCareer(111, { nickname: 'T', statistics: { all, rating: { battles: 0, wins: 0 } } });
  assert.strictEqual(
    mk({ battles: 0, wins: 0, damage_dealt: 500, damage_received: 50 }).damageRatio,
    null,
  );
  assert.strictEqual(
    mk({ battles: 2, wins: 1, damage_dealt: 50000, damage_received: 5000 }).damageRatio,
    10, // Ф31: кап урона боя 50000
  );
  const ok = mk({ battles: 100, wins: 55, damage_dealt: 180000, damage_received: 120000 });
  assert.strictEqual(ok.damageRatio, 1.5);
});

test('OB04 края процента: a12 pct2 и obs-overlay', () => {
  const A12 = require(path.join(SRC, 'section-a12-core.js'));
  assert.strictEqual(A12.pct2(9999, 10000), 99.99);
  assert.strictEqual(A12.pct2(1, 20000), 0.01);
  assert.strictEqual(A12.pct2(5000, 10000), 50);
  const Obs = require(path.join(SRC, 'obs-overlay.js'));
  const st = Obs.sanitizeObsState({ session: { battles: 10000, wins: 9999, damage: 15000000 } });
  assert.ok(st && JSON.stringify(st).includes('99.99'));
});

test('OB05 пилюли: доменные гарды в обоих деревьях, seeded != null ловится', () => {
  const pillOk = (s) =>
    /Number\.isFinite\(r\.winrate\) && r\.winrate >= 0 && r\.winrate <= 100/.test(s) ||
    /Number\.isFinite\(row\.winrate\) && row\.winrate >= 0 && row\.winrate <= 100/.test(s);
  assert.strictEqual(pillOk(exeIndex), true);
  assert.strictEqual(pillOk(webIndex), true);
  assert.strictEqual(pillOk('r.winrate != null ? pill : ""'), false);
});

test('OB06 exe период: средний опыт и фраги из снимков', () => {
  const Ps = require(path.join(SRC, 'ps228.js'));
  const snaps = [
    {
      date: '2026-12-07',
      regularBattles: 1000,
      wins: 600,
      damageDealt: 1700000,
      xp: 800000,
      frags: 1050,
      survived: 450,
      shots: 5000,
      hits: 4200,
      kind: 'start',
      accountId: 7,
    },
  ];
  const cur = {
    accountId: 7,
    regularBattles: 1100,
    wins: 665,
    damageDealt: 1880000,
    xp: 895000,
    frags: 1160,
    survived: 500,
    shots: 5500,
    hits: 4620,
  };
  const per = Ps.periodDelta(snaps, cur, 7, '2026-12-14');
  assert.ok(per && per.hasData);
  assert.strictEqual(per.battles, 100);
  assert.strictEqual(per.avgXp, 950);
  assert.strictEqual(per.fragsPerBattle, 1.1);
  // битые фраги в снимке: поле null, снимок не сносится целиком
  const cleaned = Ps.cleanEntry({
    date: '2026-12-07',
    battles: 10,
    wins: 6,
    damage: 17000,
    frags: 999,
  });
  assert.ok(cleaned);
  assert.strictEqual(cleaned.frags, null);
});

// ---------- OC ----------
test('OC01 диалог сброса из виджета называет потерю истории сессии', () => {
  assert.ok(!mainSrc.includes('История боёв аккаунта не удаляется'));
  assert.ok(mainSrc.includes('история боёв')); // Ф31: подпись потери
});

test('OC02 подпись плашки видит содержимое строк и showSes', () => {
  const seg = (exeIndex.match(/const w2TanksSig =[^;]+;/) || [''])[0];
  assert.ok(
    /winrate/.test(seg) && /avgDamage/.test(seg) && /name/.test(seg) && /mastery/.test(seg),
  );
  const strip = (exeIndex.match(/const stripSig =[^;]+;/) || [''])[0];
  assert.ok(/showSes/.test(strip));
  // seeded: старая подпись только по числу строк детектор не пропускает
  const old = "const w2TanksSig = rows.length + ':' + total.battles;";
  assert.strictEqual(/winrate/.test(old), false);
});

test('OC03 выключенный вид не эффективен: объект, список, legacy', () => {
  const Rel = require(path.join(SRC, 'widget-reliability.js'));
  assert.notStrictEqual(
    Rel.effectiveWidgetView('tanks', null, { widgetViewsEnabled: { tanks: false } }),
    'tanks',
  );
  assert.notStrictEqual(
    Rel.effectiveWidgetView('main', 'post', {
      widgetAutoPhase: true,
      widgetViewsEnabled: ['main', 'session'],
    }),
    'post',
  );
  assert.notStrictEqual(
    Rel.effectiveWidgetView('session', null, { widgetShowSession: 'false' }),
    'session',
  );
  assert.strictEqual(Rel.effectiveWidgetView('tanks', null, {}), 'tanks');
  assert.ok(/enabledWidgetViews\(store\.settings\)\.includes\(v\)/.test(mainSrc));
});

test('OC04 зеркало нормы видов exe равно ядру на трудных формах', () => {
  const W_ALL_VIEWS = [['main'], ['session'], ['career'], ['mini'], ['tanks'], ['pre'], ['post']];
  const mk = (settings) =>
    evalIn(
      extractFn(exeIndex, 'wViewValueOn') +
        '\n' +
        extractFn(exeIndex, 'wLegacyOff') +
        '\n' +
        extractFn(exeIndex, 'wViewsEnabledNorm'),
      { S: { settings }, W_ALL_VIEWS },
    ).wViewsEnabledNorm();
  assert.strictEqual(mk({ widgetViewsEnabled: { tanks: 'false' } }).tanks, false);
  assert.strictEqual(mk({ widgetViewsEnabled: { ' TANKS ': false } }).tanks, false);
  assert.strictEqual(mk({ widgetViewsEnabled: true }).tanks, true);
  // Map/Set строим внутри vm-realm: instanceof через границу realm не работает
  const mkExpr = (expr) =>
    evalIn(
      extractFn(exeIndex, 'wViewValueOn') +
        '\n' +
        extractFn(exeIndex, 'wLegacyOff') +
        '\n' +
        extractFn(exeIndex, 'wViewsEnabledNorm') +
        '\nS = { settings: { widgetViewsEnabled: ' +
        expr +
        ' } }; globalThis.__out = wViewsEnabledNorm();',
      { S: { settings: {} }, W_ALL_VIEWS },
    ).__out;
  assert.strictEqual(mkExpr("new Map([['Post', false]])").post, false);
  assert.strictEqual(mkExpr("new Set(['main', 'mini'])").tanks, false);
  assert.strictEqual(mk({ widgetShowTank: 'false' }).tanks, false);
  assert.strictEqual(mk({ widgetViewsEnabled: false }).main, true);
});

test('OC05/06 таблица 1:1, подпись расхождения, идентичность снимка', () => {
  assert.ok(!exeIndex.includes('rows.slice(0, 50)'));
  assert.ok(exeIndex.includes('<tr class="total"><td><b>Всего</b></td>'));
  assert.ok(exeIndex.includes('таблица показывает все строки')); // Ф31: комментарий класса
  const seg = exeIndex.slice(
    exeIndex.indexOf('function sessionHtml'),
    exeIndex.indexOf('function sessionHtml') + 9000,
  );
  assert.ok(seg.includes('sessionSync'));
  assert.ok(/sessionTanksState =[^;]*accountId/.test(mainSrc));
  assert.ok(/region: account\.region/.test(mainSrc));
});
