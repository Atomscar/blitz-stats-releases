// scrub-prefix-keys230.test.cjs — KX-230: camelCase-префиксные секрет-ключи
// (mySessionId/userAuth/xCookieValue/myBearer, класс KT15 из чисел) во всех
// скрабберах exe вне чисел/статистики. Легитимные author/tokenCount/hotkey
// остаются живыми (allowlist). Синтетика, известные значения.
// Запуск: node --test tools/scrub-prefix-keys230.test.cjs
'use strict';
const test = require('./neighbour-test230.cjs'); // фаза32 H: соседнее дерево
const assert = require('node:assert/strict');

const TEXT =
  'mySessionId=SYN1 userAuth=SYN2 xCookieValue=SYN3 myBearer=SYN4 author=ALIVE1 tokenCount=ALIVE2 hotkey=ALIVE3';
const JSONT = JSON.stringify({
  mySessionId: 'SYN1',
  userAuth: 'SYN2',
  xCookieValue: 'SYN3',
  myBearer: 'SYN4',
  author: 'ALIVE1',
  tokenCount: 'ALIVE2',
  hotkey: 'ALIVE3',
});
const URLT =
  'https://x.test/p?mySessionId=SYN1&userAuth=SYN2&xCookieValue=SYN3&myBearer=SYN4&author=ALIVE1&tokenCount=ALIVE2&hotkey=ALIVE3';
const OBJ = {
  mySessionId: 'SYN1',
  userAuth: 'SYN2',
  xCookieValue: 'SYN3',
  myBearer: 'SYN4',
  author: 'ALIVE1',
  tokenCount: 'ALIVE2',
  hotkey: 'ALIVE3',
};

function clean(name, out, alive = true) {
  const s = typeof out === 'string' ? out : JSON.stringify(out);
  assert.ok(s && !/SYN[1-4]/.test(s), name + ' leak: ' + s);
  if (alive) {
    assert.ok(s.includes('ALIVE1'), name + ' author cut: ' + s);
    assert.ok(s.includes('ALIVE2'), name + ' tokenCount cut: ' + s);
    assert.ok(s.includes('ALIVE3'), name + ' hotkey cut: ' + s);
  }
}

test('KX exe text scrubbers: prefixed keys cut, allowlist alive', () => {
  clean('advice-facts', require('../advice-facts230.js').redactSecrets(TEXT));
  clean('advice-facts json', require('../advice-facts230.js').redactSecrets(JSONT));
  clean('advice-facts url', require('../advice-facts230.js').redactSecrets(URLT));
  clean('ai-max', require('../ai-max-core230.js').scrubText(TEXT, 10000));
  clean('ai-max json', require('../ai-max-core230.js').scrubText(JSONT, 10000));
  const mon = require('../ai-monitoring-core230.js');
  clean('ai-mon', mon.scrubSecretsText(TEXT));
  clean('ai-mon json', mon.scrubSecretsText(JSONT));
  clean('diag-sections', require('../diag-sections-core230.js').clean(TEXT, 10000));
  clean('diag-sections json', require('../diag-sections-core230.js').clean(JSONT, 10000));
  clean('diag-sections url', require('../diag-sections-core230.js').clean(URLT, 10000));
  const diag = require('../diagnostics-core2.js');
  clean('diag-core2', diag.scrubText(TEXT));
  clean('diag-core2 json', diag.scrubText(JSONT));
  clean('diag-core2 object', diag.scrubObject(OBJ));
  clean('discord', require('../discord-activity.js').scrubSecretText(TEXT));
  clean('discord json', require('../discord-activity.js').scrubSecretText(JSONT));
  clean('replay-source', require('../replay-source-core230.js').scrubSecretText(TEXT));
  clean('replay-source json', require('../replay-source-core230.js').scrubSecretText(JSONT));
  clean('self-check-helpers', require('../self-check-helpers-core230.js').scrubTrendMessage(TEXT));
  clean('screenshot', require('../screenshot230.js').scrubScreenshotText(TEXT));
  clean('screenshot json', require('../screenshot230.js').scrubScreenshotText(JSONT));
  clean('wiring-diag', require('../wiring-diag230.js').scrubErrorText(new Error(TEXT)));
  const a4 = require('../section-a4-core3.js');
  clean('section-a4 text', a4.stripSecrets(TEXT));
  clean('section-a4 json', a4.stripSecrets(JSONT));
  clean('section-a4 url', a4.stripSecrets(URLT));
  clean('section-a4 object', a4.stripSecrets(OBJ));
  clean(
    'section-a4 xml',
    a4.stripSecrets(
      '<mySessionId>SYN1</mySessionId><userAuth>SYN2</userAuth><xCookieValue>SYN3</xCookieValue><myBearer>SYN4</myBearer><author>ALIVE1</author><tokenCount>ALIVE2</tokenCount><hotkey>ALIVE3</hotkey>',
    ),
  );
});

test('KX exe bundle/state keys: prefixed secret, allowlist alive', () => {
  const p1 = require('../renderer/p1-features-core5.js');
  for (const k of ['mySessionId', 'userAuth', 'xCookieValue', 'myBearer'])
    assert.equal(p1.isBundleSecretKey(k, 'x'), true, k);
  for (const k of ['author', 'tokenCount', 'hotkey'])
    assert.equal(p1.isBundleSecretKey(k, 'x'), false, k);
  clean('p1 cleanBundleString', p1.cleanBundleString(TEXT));
  clean('p1 cleanBundleString json', p1.cleanBundleString(JSONT));
  clean(
    'p1 cleanBundleString xml',
    p1.cleanBundleString(
      '<myBearer>SYN4</myBearer><author>ALIVE1</author><tokenCount>ALIVE2</tokenCount><hotkey>ALIVE3</hotkey>',
    ),
  );
  const slice = require('../state-slice230.js');
  const out = slice.sliceStateForWindow(
    {
      session: { battles: 3, ...OBJ },
      sessionBattles: [{ tank: 'IS-7' }],
      settings: { widgetHotkey: 'F9', widgetFoo: OBJ },
    },
    'widget',
  );
  clean('state-slice widget', out);
  assert.ok(JSON.stringify(out).includes('IS-7'), 'sessionBattles alive');
});

test('KX exe internal scrubbers via public paths', async () => {
  const auto = require('../automation.js');
  clean(
    'automation dataStatusText',
    auto.dataStatusText({ incident: { title: TEXT, nextStep: TEXT } }),
  );
  const coach = require('../coach230.js');
  clean('coach label', coach.significanceVerdicts([{ label: TEXT, p: 0.01 }]));
  const health = require('../health230.js');
  const plan = health.planMigration({ schemaVersion: 1 }, 2, [
    {
      from: 1,
      to: 2,
      apply() {
        throw new Error(TEXT);
      },
    },
  ]);
  clean('health migration', plan.reason);
  const integrity = require('../integrity-core7.js');
  clean('integrity report', integrity.repairReportText({ error: TEXT }));
  const obs = require('../obs-overlay.js');
  clean(
    'obs alerts',
    obs.sanitizeObsState({ alerts: [{ type: 'x', title: TEXT, text: TEXT }] }),
    false,
  );
  const stability = require('../stability.js');
  clean(
    'stability crash marker',
    stability.normalizeCrashMarker({ crashes: [{ at: 1, reason: TEXT }] }),
    false,
  );
  const widget = require('../widget-reliability.js');
  clean(
    'widget click reason',
    widget.noteClickEvent({}, { kind: 'lost', buttonId: 'x', reason: TEXT, at: 1 }),
    false, // lastReason капится 80 символами — allowlist за капом
  );
  const pt = require('../renderer/pt228.js');
  for (const id of ['mySessionId', 'userAuth', 'xCookieValue', 'myBearer'])
    assert.equal(pt.shouldPreserveField({ id, tag: 'INPUT', type: 'text' }), false, id);
  assert.equal(pt.shouldPreserveField({ id: 'hotkey', tag: 'INPUT', type: 'text' }), true);
  const p6 = require('../renderer/section-p6.js');
  const menu = p6.medalsModel(
    [{ id: 'a', name: 'x', image: URLT.replace('https://x.test/p', 'https://x.test/i.png') }],
    {},
  );
  clean('section-p6 image query', menu);
  const perf = require('../renderer/perf230-core.js');
  clean(
    'perf vital url',
    perf.normalizeVital({
      name: 'LCP',
      value: 100,
      attribution: { url: 'https://x.test/mySessionId=SYN1/userAuth=SYN2/author=ALIVE1' },
    }),
    false,
  );
  const net = require('../net-fetch-helpers.js');
  const gate = net.sanitizeGateError(new Error(TEXT));
  assert.ok(!/SYN[1-4]/.test(gate.message), 'net gate leak');
  const sysnet = require('../system-net-core230.js');
  assert.ok(!/SYN[1-4]/.test(sysnet.sanitizeNetError(new Error(TEXT)).message), 'sysnet leak');
  const mon = require('../ai-monitoring-core230.js');
  assert.ok(
    mon.findSecretLeaks({ nested: { mySessionId: { v: 'SYN1' }, myBearer: { v: 'SYN4' } } })
      .length > 0,
    'findSecretLeaks prefixed nested',
  );
  assert.equal(
    mon.findSecretLeaks({ author: 'ALIVE1', sessionBattles: 'ALIVE9', hotkey: 'ALIVE3' }).length,
    0,
    'findSecretLeaks allowlist/sessionBattles alive',
  );
});

test('KX exe game-detect log scrub', async () => {
  const game = require('../game-detect.js');
  const logs = [];
  const w = game.createGameWatcher({
    pollMs: 2000,
    log: (m) => logs.push(String(m)),
    listProcesses: async () => ({ ok: false, error: TEXT }),
  });
  w.start();
  await new Promise((r) => setTimeout(r, 10));
  w.stop();
  clean('game-detect log', logs.join('\n'));
});

test('KX exe diagnostics-core3 detector: allowlist alive, prefixed secret rejected', () => {
  const { ReportQueue } = require('../diagnostics-core3.js');
  const alive = {
    author: 'ALIVE1',
    authorName: 'ALIVE1',
    authors: 'ALIVE1',
    tokenCount: 42,
    token_count: 42,
    hotkey: 'ALIVE3',
    hotkeys: 'ALIVE3',
    keyboard: 'ALIVE4',
    keybind: 'ALIVE5',
    keybinds: 'ALIVE5',
    monkey: 'ALIVE6',
  };
  const rep = (counters, message = 'boom') => ({
    kind: 'error',
    app: 'x',
    version: '2.3.0',
    platform: 'win',
    arch: 'x64',
    installId: 'a'.repeat(64),
    sentAt: 1,
    diagnostics: [],
    counters,
    error: { name: 'E', message },
    logTail: [],
  });
  const q = new ReportQueue({});
  assert.equal(q.enqueue(rep({}, JSON.stringify(alive))), true, 'allowlist object rejected'); // Ф31: counters — объект чисел
  const saved = JSON.stringify(q.items);
  for (const v of ['ALIVE1', 'ALIVE3', 'ALIVE4', 'ALIVE5', 'ALIVE6', 'tokenCount'])
    assert.ok(saved.includes(v), 'allowlist value lost: ' + v);
  // Настоящие секреты детектор по-прежнему отклоняет — по одному и вместе,
  // в том числе спрятанные под allowlist-ключом.
  for (const bad of [
    OBJ,
    { mySessionId: 'SYN1' },
    { userAuth: 'SYN2' },
    { xCookieValue: 'SYN3' },
    { myBearer: 'SYN4' },
    { author: { myBearer: 'SYN4' } },
    { tokenCount: { userAuth: 'SYN2' } },
    { hotkey: { mySessionId: 'SYN1' } },
  ])
    assert.equal(
      new ReportQueue({}).enqueue(rep({}, JSON.stringify(bad))),
      false,
      JSON.stringify(bad),
    );
  // Формы TEXT/JSON/URL/XML в сообщении: allowlist жив, секрет отклоняет.
  const aliveForms = [
    'author=ALIVE1 tokenCount=ALIVE2 hotkey=ALIVE3 keyboard=ALIVE4 keybind=ALIVE5 monkey=ALIVE6',
    JSON.stringify(alive),
    'https://x.test/p?author=ALIVE1&tokenCount=ALIVE2&hotkey=ALIVE3',
    '<author>ALIVE1</author><tokenCount>ALIVE2</tokenCount><hotkey>ALIVE3</hotkey>',
  ];
  for (const s of aliveForms)
    assert.equal(new ReportQueue({}).enqueue(rep({}, s)), true, 'alive form rejected: ' + s);
  for (const s of [TEXT, JSONT, URLT])
    assert.equal(new ReportQueue({}).enqueue(rep({}, s)), false, 'secret form accepted: ' + s);
  assert.equal(
    new ReportQueue({}).enqueue(rep({}, '<myBearer>SYN4</myBearer><author>ALIVE1</author>')),
    false,
    'secret xml accepted',
  );
});

test('KX exe diag-core2 xml: prefixed secret cut, allowlist alive', () => {
  const diag = require('../diagnostics-core2.js');
  clean(
    'diag-core2 xml',
    diag.scrubText(
      '<mySessionId>SYN1</mySessionId><userAuth>SYN2</userAuth><xCookieValue>SYN3</xCookieValue><myBearer>SYN4</myBearer><author>ALIVE1</author><tokenCount>ALIVE2</tokenCount><hotkey>ALIVE3</hotkey><keyboard>ALIVE4</keyboard><keybind>ALIVE5</keybind><monkey>ALIVE6</monkey>',
    ),
  );
});

test('KX exe xml self-closing/nested: secret cut, allowlist alive', () => {
  // Self-closing с любым атрибутом-значением и вложенный XML внутри
  // секретного тега не воскрешают секрет; allowlist жив и в self-closing.
  const sec = ['mySessionId', 'userAuth', 'xCookieValue', 'myBearer'];
  const alive = ['author', 'tokenCount', 'hotkey', 'keyboard', 'keybind', 'monkey'];
  const xml =
    sec
      .map(
        (n, i) =>
          `<${n}>SYN${i + 1}</${n}><${n} value="SYN${i + 1}"/><${n} v='SYN${i + 1}'/>` +
          `<${n} data-x="SYN${i + 1}" /><${n}><inner>SYN${i + 1}</inner></${n}>` +
          `<${n} value="SYN${i + 1}">txt</${n}>`,
      )
      .join('') +
    alive.map((n, i) => `<${n}>ALIVE${i + 1}</${n}><${n} value="ALIVE${i + 1}"/>`).join('');
  const check = (name, out) => {
    clean(name, out);
    for (const v of ['ALIVE4', 'ALIVE5', 'ALIVE6'])
      assert.ok(String(out).includes(v), name + ' allowlist cut ' + v + ': ' + out);
  };
  check('diag-core2 xml forms', require('../diagnostics-core2.js').scrubText(xml));
  check('p1 xml forms', require('../renderer/p1-features-core5.js').cleanBundleString(xml));
  check('section-a4 xml forms', require('../section-a4-core3.js').stripSecrets(xml));
});

test('KX29-230 exe cleanBundleString: generic *Pass, compass/passage живы, differential web/exe 0', (t) => {
  // Зеркало web KX29-230: те же известные значения + differential на
  // расширенном наборе (секретные и живые ключи × 8 форм) — 0 расхождений.
  const path = require('node:path');
  const fs = require('node:fs');
  const exe = require('../renderer/p1-features-core5.js');
  // H-230: differential требует дерево web рядом; в mirror/CI его нет —
  // exe-значения ниже проверяются всегда, differential честно skip.
  const webPath = path.join(__dirname, '..', '..', '..', 'blitz-stats-web', 'p1-features-core5.js');
  const web = fs.existsSync(webPath) ? require(webPath) : null;
  assert.equal(exe.cleanBundleString('myPass=SYNVAL'), 'myPass=[redacted]');
  assert.equal(exe.cleanBundleString('bypass=SYNVAL'), 'bypass=[redacted]');
  assert.equal(exe.cleanBundleString('compass=ALIVE passage=ALIVE'), 'compass=ALIVE passage=ALIVE');
  assert.equal(
    exe.cleanBundleString('the passage north by compass point'),
    'the passage north by compass point',
  );
  const forms = (k, v) => [
    k + '=' + v,
    k + ': ' + v,
    k + ';' + v,
    k + ' ' + v,
    '<' + k + '>' + v + '</' + k + '>',
    '<' + k + ' value="' + v + '"/>',
    '"' + k + '":"' + v + '"',
    'https://x.test/p?' + k + '=' + v + '&mode=widget',
  ];
  let diff = 0;
  for (const k of ['myPass', 'bypass', 'dbPass', 'userPass', 'user_pass', 'pass']) {
    assert.equal(exe.isBundleSecretKey(k, 'x'), true, k);
    for (const form of forms(k, 'SYNVAL')) {
      const out = exe.cleanBundleString(form);
      if (web && out !== web.cleanBundleString(form)) diff++;
      assert.ok(!out.includes('SYNVAL'), k + ' leak in ' + form + ' -> ' + out);
      assert.ok(out.includes('[redacted]'), k + ' no redacted in ' + form + ' -> ' + out);
    }
  }
  for (const k of ['compass', 'author', 'tokenCount', 'hotkey', 'passage']) {
    assert.equal(exe.isBundleSecretKey(k, 'x'), false, k);
    for (const form of forms(k, 'ALIVE')) {
      const out = exe.cleanBundleString(form);
      if (web && out !== web.cleanBundleString(form)) diff++;
      assert.ok(out.includes('ALIVE'), k + ' cut in ' + form + ' -> ' + out);
    }
  }
  if (!web) {
    t.skip('второе дерево не найдено рядом (blitz-stats-web) — differential только локально');
    return;
  }
  assert.equal(diff, 0, 'differential web/exe cleanBundleString');
});

test('П21DIAG-ID01 exe diag scrub: настоящие поля хранилища и ключ id:регион скрыты, статистика цела', () => {
  const { scrubText, scrubObject } = require('../diagnostics-scrub230.js');
  const obj = scrubObject(
    {
      recentNicks: ['SecretNick'],
      recentNicknames: ['SecretNick'],
      accountScopedOwnerId: 596244581,
      snapshotsByAccount: {
        '596244581:eu': { battles: 39071, winrate: 61.95 },
        596244581: { battles: 1 },
      },
      battles: 39071,
      avgDamage: 1841,
    },
    [],
  );
  const s = JSON.stringify(obj);
  assert.ok(!s.includes('SecretNick') && !s.includes('596244581'), 'object leak: ' + s);
  assert.ok(s.includes('39071') && s.includes('61.95') && s.includes('1841'), 'stats cut: ' + s);
  const t = scrubText(
    'recentNicks=[SecretNick] accountScopedOwnerId=596244581 snapshotsByAccount={"596244581:eu":{battles:39071}} battles=39071',
    [],
  );
  assert.ok(!t.includes('SecretNick') && !t.includes('596244581'), 'text leak: ' + t);
  assert.ok(t.includes('battles=39071'), 'text stats cut: ' + t);
  assert.equal(
    require('../renderer/p1-features-core5.js').isBundleSecretKey('accountScopedOwnerId', 'x'),
    true,
  );
});
