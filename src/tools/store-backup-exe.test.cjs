// store-backup-exe.test.cjs (П25CR-QE03 в unit-гейте) — поток 3, п.53/54 (.exe): тест на повреждение данных.
// Проверяет ту же логику загрузки/сохранения store.json, что в main.js
// (восстановление из store.json.bak + карантин .corrupt-<дата> + ротация
// .bak только из валидного файла). main.js напрямую не require'ится
// (это Electron-приложение) — тестируется алгоритм один в один.
// Запуск из src/: node --test tools/store-backup-exe.test.cjs (код 0 = всё зелёное)

const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function tmpdir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-store-test-'));
}

const AtomicWrite = require('../atomic-write.js');

// Точная копия логики загрузки из main.js (2.2.7 пакет 5а: проверка
// типа JSON + атомарная перезапись из .bak).
function exeLoad(storePath, defaults) {
  let store = JSON.parse(JSON.stringify(defaults));
  let storeRestoredFromBak = false;
  try {
    const raw = fs.readFileSync(storePath, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
      throw new Error('store.json: not an object');
    store = Object.assign(store, parsed);
  } catch (_e) {
    try {
      const bak = JSON.parse(fs.readFileSync(storePath + '.bak', 'utf8'));
      if (bak && typeof bak === 'object' && !Array.isArray(bak)) {
        store = Object.assign(store, bak);
        storeRestoredFromBak = true;
        try {
          fs.renameSync(
            storePath,
            storePath + '.corrupt-' + new Date().toISOString().replace(/[:.]/g, '-'),
          );
        } catch (_e2) {
          void _e2; // best-effort, основная операция уже выполнена
        }
        try {
          AtomicWrite.writeAtomicSync(fs, storePath, JSON.stringify(store, null, 2));
        } catch (_e2) {
          void _e2; // best-effort, основная операция уже выполнена
        }
      }
    } catch (_e2) {
      void _e2; // нет живой копии
    }
  }
  return { store, storeRestoredFromBak };
}
// Точная копия ротации .bak из writeStoreFileSync() в main.js
// (2.2.7 пакет 5а: .bak пишется атомарно, до замены основного файла).
function exeRotateBak(storePath) {
  try {
    if (fs.existsSync(storePath)) {
      const cur = fs.readFileSync(storePath, 'utf8');
      JSON.parse(cur);
      AtomicWrite.writeAtomicSync(fs, storePath + '.bak', cur);
    }
  } catch (_e) {
    void _e; // бэкап никогда не роняет сохранение
  }
}

const DEF = { settings: { nickname: '' }, career: null };
let n = 0;
function t(name, fn) {
  fn();
  n++;
  console.log('ok ' + n + ' - ' + name);
}

t('valid store loads, no restore', () => {
  const d = tmpdir();
  const p = path.join(d, 'store.json');
  fs.writeFileSync(p, JSON.stringify({ settings: { nickname: 'A' } }));
  const r = exeLoad(p, DEF);
  assert.strictEqual(r.storeRestoredFromBak, false);
  assert.strictEqual(r.store.settings.nickname, 'A');
  fs.rmSync(d, { recursive: true, force: true });
});

t('corrupt store restores from .bak + quarantine + rewrite', () => {
  const d = tmpdir();
  const p = path.join(d, 'store.json');
  fs.writeFileSync(p, '{"settings": BROKEN');
  fs.writeFileSync(
    p + '.bak',
    JSON.stringify({ settings: { nickname: 'B' }, career: { wins: 3 } }),
  );
  const r = exeLoad(p, DEF);
  assert.strictEqual(r.storeRestoredFromBak, true);
  assert.strictEqual(r.store.settings.nickname, 'B');
  assert.strictEqual(r.store.career.wins, 3);
  const files = fs.readdirSync(d);
  assert.ok(
    files.some((f) => f.startsWith('store.json.corrupt-')),
    'quarantine file exists: ' + files,
  );
  assert.strictEqual(JSON.parse(fs.readFileSync(p, 'utf8')).settings.nickname, 'B');
  fs.rmSync(d, { recursive: true, force: true });
});

t('both corrupt -> defaults, no crash', () => {
  const d = tmpdir();
  const p = path.join(d, 'store.json');
  fs.writeFileSync(p, '###');
  fs.writeFileSync(p + '.bak', '???');
  const r = exeLoad(p, DEF);
  assert.strictEqual(r.storeRestoredFromBak, false);
  assert.strictEqual(r.store.settings.nickname, '');
  fs.rmSync(d, { recursive: true, force: true });
});

t('first run: no files -> defaults', () => {
  const d = tmpdir();
  const p = path.join(d, 'store.json');
  const r = exeLoad(p, DEF);
  assert.strictEqual(r.storeRestoredFromBak, false);
  fs.rmSync(d, { recursive: true, force: true });
});

t('rotation writes .bak; corrupt current never overwrites good .bak', () => {
  const d = tmpdir();
  const p = path.join(d, 'store.json');
  fs.writeFileSync(p, JSON.stringify({ settings: { nickname: 'C' } }));
  exeRotateBak(p);
  assert.strictEqual(JSON.parse(fs.readFileSync(p + '.bak', 'utf8')).settings.nickname, 'C');
  fs.writeFileSync(p, '{"settings": BROKEN');
  exeRotateBak(p); // битый текущий — .bak не тронут
  assert.strictEqual(JSON.parse(fs.readFileSync(p + '.bak', 'utf8')).settings.nickname, 'C');
  fs.rmSync(d, { recursive: true, force: true });
});

t('full cycle: save good, corrupt, restore', () => {
  const d = tmpdir();
  const p = path.join(d, 'store.json');
  fs.writeFileSync(
    p,
    JSON.stringify({ settings: { nickname: 'D' }, snapshots: [{ date: '2026-12-10' }] }),
  );
  exeRotateBak(p);
  fs.writeFileSync(p, '{"settings": {"nickname": "D", broken...');
  const r = exeLoad(p, DEF);
  assert.strictEqual(r.storeRestoredFromBak, true);
  assert.strictEqual(r.store.settings.nickname, 'D');
  assert.strictEqual(r.store.snapshots[0].date, '2026-12-10');
  fs.rmSync(d, { recursive: true, force: true });
});

t('valid JSON but not an object (array/string) -> restore from .bak', () => {
  for (const bad of ['[1,2,3]', '"hello"', '42', 'null']) {
    const d = tmpdir();
    const p = path.join(d, 'store.json');
    fs.writeFileSync(p, bad);
    fs.writeFileSync(p + '.bak', JSON.stringify({ settings: { nickname: 'E' } }));
    const r = exeLoad(p, DEF);
    assert.strictEqual(r.storeRestoredFromBak, true, 'bad=' + bad);
    assert.strictEqual(r.store.settings.nickname, 'E');
    fs.rmSync(d, { recursive: true, force: true });
  }
});

t('quarantine prune at startup: keep 3, drop >30d; stale tmp dropped', () => {
  const d = tmpdir();
  const p = path.join(d, 'store.json');
  fs.writeFileSync(p, '{}');
  for (let i = 0; i < 5; i++) fs.writeFileSync(p + '.corrupt-2026-12-0' + i, 'x');
  fs.writeFileSync(p + '.tmp-999-1', 'partial');
  AtomicWrite.pruneQuarantineSync(fs, p);
  AtomicWrite.pruneStaleTmpSync(fs, p);
  const files = fs.readdirSync(d);
  assert.strictEqual(files.filter((f) => f.includes('.corrupt-')).length, 3);
  assert.ok(!files.some((f) => f.includes('.tmp-')), 'stale tmp removed');
  fs.rmSync(d, { recursive: true, force: true });
});

console.log('store-backup-exe.test: ' + n + ' checks passed');
