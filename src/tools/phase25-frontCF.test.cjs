// Фаза 25, фронт CF: ремонт DH2114 OV/OW/OX (20 дефектов, P1=3).
// Свежий store с дефолтами без переключателей (урок 2.2.6); входы
// отличны от proof-фикстур. Parse-гейт inline обязателен.
'use strict';
const test = require('./neighbour-test230.cjs'); // фаза32 H: соседнее дерево
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const SRC = path.join(__dirname, '..');
const WEB = path.join(SRC, '..', '..', 'blitz-stats-web');
const read = (p) => fs.readFileSync(p, 'utf8');

function inlineParses(html) {
  const scripts = [
    ...html.matchAll(/<script(?![^>]*\bsrc=)(?![^>]*type="application)[^>]*>([\s\S]*?)<\/script>/g),
  ]
    .map((m) => m[1])
    .filter((s) => s.trim());
  return (
    scripts.length > 0 &&
    scripts.every((s) => {
      try {
        new vm.Script(s);
        return true;
      } catch {
        return false;
      }
    })
  );
}

test('свежий store: дефолты без переключателей, согласие выключено', () => {
  const MC = require(path.join(SRC, 'main-core230.js'));
  const fresh = MC.migrateStore({ schemaVersion: 1, settings: {} });
  assert.strictEqual(fresh.settings.discordEnabled, false);
  assert.strictEqual(fresh.settings.aiEnabled, false);
  assert.strictEqual(fresh.settings.ollama, false);
  assert.strictEqual(fresh.settings.errorReporting, false);
  assert.strictEqual(fresh.settings.confetti, true);
  assert.strictEqual(MC.defaultWidgetRows().filter((r) => r.on).length, 3);
});

test('parse-гейт inline exe+web+companion, seeded грабли видны', () => {
  assert.strictEqual(inlineParses(read(path.join(SRC, 'renderer', 'index.html'))), true);
  assert.strictEqual(inlineParses(read(path.join(WEB, 'index.html'))), true);
  assert.strictEqual(inlineParses(read(path.join(WEB, 'companion.html'))), true);
  assert.strictEqual(
    inlineParses('<script>function f(){ if (x) { g(); // к } }; }</script>'),
    false,
  );
});

test('OW02 миграция v0: строки из галочек, упавшая не помечена новой', () => {
  const MC = require(path.join(SRC, 'main-core230.js'));
  const mig = MC.migrateStore({
    schemaVersion: 0,
    settings: { widgetStats: { damage: false, survival: true } },
    period: 'мусор',
  });
  assert.strictEqual(mig.settings.widgetRows.find((r) => r.id === 'damage').on, false);
  assert.strictEqual(mig.settings.widgetRows.find((r) => r.id === 'survival').on, true);
  assert.strictEqual(mig.period, 'all');
  assert.strictEqual(mig.schemaVersion, 1);
  const broken = { schemaVersion: 0, settings: {} };
  Object.defineProperty(broken, 'career', {
    enumerable: true,
    get() {
      throw new Error('битый геттер');
    },
  });
  assert.strictEqual(MC.migrateStore(broken).schemaVersion, 0);
});

test('OV03 TTS: ZWJ и combining без одиноких суррогатов и сверх лимита', () => {
  const Speech = require(path.join(SRC, 'renderer', 'speech.js'));
  const lone = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;
  for (const text of ['👩‍🚀'.repeat(80), 'е\u0301'.repeat(200), '🏳️‍🌈'.repeat(50)]) {
    const chunks = Speech.chunkForSpeech(text, 120);
    assert.ok(chunks.length > 1);
    assert.ok(chunks.every((c) => c.length <= 120 && !lone.test(c)));
  }
});

test('OV04 claim: откат без доставки, цел после видимого залпа', async () => {
  const Celebrate = require(path.join(SRC, 'celebrate.js'));
  const storeA = {};
  Celebrate.fireCelebration(
    { celebrated: storeA, confettiFn: () => Promise.reject(new Error('нет доставки')) },
    'master',
    'tank:7',
    'Танк',
  );
  await new Promise((r) => setTimeout(r, 500));
  assert.strictEqual(Object.keys(storeA).length, 0);
  const storeB = {};
  let n = 0;
  Celebrate.fireCelebration(
    {
      celebrated: storeB,
      confettiFn: () => {
        n++;
        return n === 1
          ? new Promise((_, rej) => setTimeout(() => rej(new Error('поздний отказ')), 400))
          : Promise.resolve();
      },
    },
    'master',
    'tank:8',
    'Танк',
  );
  await new Promise((r) => setTimeout(r, 800));
  assert.strictEqual(Object.keys(storeB).length, 1);
});

test('OV05 notifier: свой icon проходит, огромный/чужой отброшен', () => {
  const { createNotifier } = require(path.join(SRC, 'section-a4.js'));
  let got = null;
  class Fake {
    constructor(o) {
      got = o;
    }
    on() {}
    show() {}
  }
  const notify = createNotifier({ Notification: Fake, onClick: () => {} });
  notify({ title: 'Тест', icon: 'C:\\app\\assets\\icon.png' });
  assert.strictEqual(got.icon, undefined); // Ф31: чужой путь не доверяется
  notify({ title: 'Тест', icon: 'C:\\secret\\' + 'a'.repeat(5000) + '.png' });
  assert.strictEqual(got.icon, undefined);
  notify({ title: 'Тест', icon: 'https://example.invalid/icon.png.exe' });
  assert.strictEqual(got.icon, undefined);
});

test('OX06 импорт: consent цел, обычное предпочтение применяется', () => {
  const pm = require(path.join(SRC, 'pm228-core.js'));
  const r = pm.sanitizeImportedSettings(
    {
      ollama: true,
      aiProvider: 'openrouter',
      discordClientId: '999',
      replayDir: 'D:\\x',
      confetti: false,
    },
    { ollama: false, aiProvider: 'deepseek', discordClientId: '', replayDir: '', confetti: true },
  );
  assert.strictEqual(r.settings.ollama, false);
  assert.strictEqual(r.settings.aiProvider, 'deepseek');
  assert.strictEqual(r.settings.discordClientId, '');
  assert.strictEqual(r.settings.replayDir, '');
  assert.strictEqual(r.settings.confetti, false);
});

test('OW04/OW05 настройки: custom+mode круг, чужой регион не применяется', () => {
  const a4 = require(path.join(SRC, 'section-a4-core3.js'));
  const store = {
    account: { account_id: 555, nickname: 'Unit', region: 'na' },
    settings: { region: 'na' },
    period: 'custom',
    periodMigrated221: true,
    customPeriod: { from: '2026-11-02', to: '2026-11-20' },
    mode: 'rated',
    goals: [],
  };
  const doc = a4.buildSettingsBackup(store, '2.3.0');
  assert.deepStrictEqual(doc.customPeriod, { from: '2026-11-02', to: '2026-11-20' });
  assert.strictEqual(doc.mode, 'rated');
  const applied = a4.applySettingsBackup(
    { account: { account_id: 555, nickname: 'Unit', region: 'na' }, settings: {}, goals: [] },
    a4.parseSettingsBackup(JSON.stringify(doc)),
  );
  assert.strictEqual(applied.store.period, 'custom');
  assert.deepStrictEqual(applied.store.customPeriod, { from: '2026-11-02', to: '2026-11-20' });
  assert.strictEqual(applied.store.mode, 'rated');
  const foreign = JSON.parse(JSON.stringify(doc));
  foreign.account.region = 'eu';
  foreign.goals = [{ id: 'g9', metric: 'winrate', target: 55, title: 'Цель' }];
  const blocked = a4.applySettingsBackup(
    { account: { account_id: 555, nickname: 'Unit', region: 'na' }, settings: {}, goals: [] },
    a4.parseSettingsBackup(JSON.stringify(foreign)),
  );
  assert.strictEqual(blocked.store.goals.length, 0);
});

test('OX01/OX02 scrub exe: голые формы скрыты, проза цела', () => {
  const scrub = require(path.join(SRC, 'diagnostics-scrub230.js'));
  const v = 'UNITvalue9876543210zyxw';
  for (const form of [
    'npm_' + v,
    'pypi-' + v,
    '987654321:AA' + v,
    'https://hooks.slack.com/services/T111/B222/' + v,
    '-----begin private key-----\n' + v + '\n-----end private key-----',
    'AIza' + v + '1234',
  ]) {
    assert.ok(!scrub.scrubText('ошибка ' + form).includes(v), form.slice(0, 24));
  }
  assert.strictEqual(scrub.scrubText('обычная проза про бои'), 'обычная проза про бои');
});
