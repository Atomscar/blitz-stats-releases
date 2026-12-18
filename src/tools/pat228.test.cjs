// pat228.test.cjs — ПАТ 2.2.8: atomic-write и ротация логов.
// Регрессии находок глубокого анализа 12 Dec 2026 09:06 (8 багов):
// частичный writeSync, fallback без потери tmp, синхронные ретраи без
// блокировки main, stale tmp всех писателей, огромная строка лога,
// UTF-8 на границе trim, keep=0, trim только хвоста файла.
// Фаза 1 — свежий каталог (свежий store/лог), фаза 2 — существующий
// профиль (старый store, большой лог). Краш-точки записи симулируются
// инжектом fs с отказами на каждой операции.
// Запуск: node --test tools/pat228.test.cjs
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const AtomicWrite = require('../atomic-write.js');
const LogRotate = require('../log-rotate.js');

function tmpdir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-pat228-'));
}
function cleanup(d) {
  fs.rmSync(d, { recursive: true, force: true });
}
function err(code) {
  const e = new Error(code);
  e.code = code;
  return e;
}
const validJsonObject = (raw) => {
  try {
    const p = JSON.parse(raw);
    return !!p && typeof p === 'object' && !Array.isArray(p);
  } catch (_e) {
    return false;
  }
};

// ---------- atomic-write ----------

test('ПАТ-1 свежий store: частичный writeSync (7 байт/вызов, кириллица) дописывается целиком', () => {
  const d = tmpdir();
  try {
    const p = path.join(d, 'store.json');
    const data = JSON.stringify({ ник: 'Игрок_'.repeat(500), v: 1 });
    const shortFs = Object.create(fs);
    shortFs.writeSync = (fd, buf) => fs.writeSync(fd, buf.subarray(0, 7));
    const r = AtomicWrite.writeAtomicSync(shortFs, p, data);
    assert.equal(r.atomic, true);
    assert.equal(fs.readFileSync(p, 'utf8'), data, 'store целый, не обрезанный');
    assert.deepEqual(fs.readdirSync(d), ['store.json']);
  } finally {
    cleanup(d);
  }
});

test('ПАТ-1 краш-точка: writeSync вернул 0 — ошибка, старый store цел, неполный tmp убран', () => {
  const d = tmpdir();
  try {
    const p = path.join(d, 'store.json');
    fs.writeFileSync(p, '{"old":true}');
    const zeroFs = Object.create(fs);
    zeroFs.writeSync = () => 0;
    assert.throws(() => AtomicWrite.writeAtomicSync(zeroFs, p, '{"new":true}'), /writeSync/);
    assert.equal(fs.readFileSync(p, 'utf8'), '{"old":true}', 'прежний store не потерян');
    assert.deepEqual(fs.readdirSync(d), ['store.json'], 'неполный tmp не принят за целый');
  } finally {
    cleanup(d);
  }
});

test('ПАТ-2 fallback успешен: tmp удалён только после прямой записи, данные новые', () => {
  const d = tmpdir();
  try {
    const p = path.join(d, 'store.json');
    fs.writeFileSync(p, 'OLD');
    const busyFs = Object.create(fs);
    busyFs.renameSync = () => {
      throw err('EPERM');
    };
    let notified = null;
    const r = AtomicWrite.writeAtomicSync(busyFs, p, 'NEW', {
      retries: 1,
      onFallback: (e) => {
        notified = e.code;
      },
    });
    assert.equal(r.atomic, false);
    assert.equal(notified, 'EPERM');
    assert.equal(fs.readFileSync(p, 'utf8'), 'NEW');
    assert.deepEqual(fs.readdirSync(d), ['store.json'], 'tmp убран после успеха fallback');
  } finally {
    cleanup(d);
  }
});

test('ПАТ-2 краш-точка fallback: прямая запись упала — tmp с целыми данными жив, восстановление при старте', () => {
  const d = tmpdir();
  try {
    const p = path.join(d, 'store.json');
    fs.writeFileSync(p, '{"old":1}');
    const badFs = Object.create(fs);
    badFs.renameSync = () => {
      throw err('EPERM');
    };
    // IB11-230: fallback пишет через fd — отказ инжектится в open цели.
    badFs.openSync = (fp, ...rest) => {
      if (fp === p) throw err('EACCES');
      return fs.openSync(fp, ...rest);
    };
    assert.throws(
      () => AtomicWrite.writeAtomicSync(badFs, p, '{"new":2}', { retries: 0 }),
      /EACCES/,
    );
    assert.equal(fs.readFileSync(p, 'utf8'), '{"old":1}', 'старый store цел');
    const tmps = fs.readdirSync(d).filter((n) => n.startsWith('store.json.tmp-'));
    assert.equal(tmps.length, 1, 'tmp с новыми данными сохранён');
    assert.equal(fs.readFileSync(path.join(d, tmps[0]), 'utf8'), '{"new":2}');
    // Целый целевой файл восстановление НЕ перезатирает.
    assert.equal(AtomicWrite.recoverStaleTmpSync(fs, p, validJsonObject), false);
    assert.equal(fs.readFileSync(p, 'utf8'), '{"old":1}');
    // Целевой файл потерян/бит (краш питания) — tmp становится store.
    fs.writeFileSync(p, '{"new":2');
    assert.equal(AtomicWrite.recoverStaleTmpSync(fs, p, validJsonObject), true);
    assert.equal(fs.readFileSync(p, 'utf8'), '{"new":2}');
    assert.deepEqual(fs.readdirSync(d), ['store.json'], 'tmp переехал в store, мусора нет');
  } finally {
    cleanup(d);
  }
});

test('ПАТ-3 синхронные ретраи rename не блокируют main (2 EPERM, дефолтные настройки)', () => {
  const d = tmpdir();
  const realAtomicsWait = Atomics.wait;
  try {
    const p = path.join(d, 'store.json');
    let n = 0;
    const flakyFs = Object.create(fs);
    flakyFs.renameSync = (a, b) => {
      n += 1;
      if (n <= 2) throw err('EPERM');
      return fs.renameSync(a, b);
    };
    // Ф56R: wall-clock всей записи меряет не сон, а fsync и планировщик
    // раннера — unit #81 дал мин. из 3 = 130 мс при нулевом сне в коде
    // (порог был 120, старый сон ~150). Меряем через швы, детерминированно
    // и строже прежнего порога: каждое запрошенное ожидание ретрая
    // поименно равно 0, а Atomics.wait (механизм старого сна) не вызван
    // ни разу и ни на какую длительность. Возврат сна любым из двух путей
    // краснит тест всегда, а не по нагрузке CI.
    const waits = [];
    const atomicsWaits = [];
    Atomics.wait = (...args) => {
      atomicsWaits.push(args[3]);
      return 'timed-out';
    };
    let r;
    try {
      r = AtomicWrite.writeAtomicSync(flakyFs, p, 'DATA', {
        onSyncRetryWait: (ms) => waits.push(ms),
      });
    } finally {
      Atomics.wait = realAtomicsWait;
    }
    assert.equal(r.atomic, true);
    assert.equal(r.attempts, 3);
    assert.deepEqual(waits, [0, 0], 'оба ретрая поименно без паузы (было ~150 мс сна)');
    assert.deepEqual(atomicsWaits, [], 'Atomics.wait в синхронном пути не вызывался');
    assert.equal(fs.readFileSync(p, 'utf8'), 'DATA');
  } finally {
    Atomics.wait = realAtomicsWait;
    cleanup(d);
  }
});

test('ПАТ-3 async-ретраи ждут через setTimeout: event loop жив во время ожидания', async () => {
  const d = tmpdir();
  try {
    const p = path.join(d, 'store.json');
    let n = 0;
    const flaky = Object.create(fs.promises);
    flaky.rename = async (a, b) => {
      n += 1;
      if (n <= 2) throw err('EBUSY');
      return fs.promises.rename(a, b);
    };
    let ticked = false;
    const timer = setTimeout(() => {
      ticked = true;
    }, 5);
    const r = await AtomicWrite.writeAtomicAsync(flaky, p, 'DATA', { retryDelayMs: 30 });
    clearTimeout(timer);
    assert.equal(r.atomic, true);
    assert.equal(ticked, true, 'тик event loop прошёл во время ретраев — UI не заморожен');
    assert.equal(fs.readFileSync(p, 'utf8'), 'DATA');
  } finally {
    cleanup(d);
  }
});

test('ПАТ-1 async: частичный handle.write дописывается целиком', async () => {
  const d = tmpdir();
  try {
    const p = path.join(d, 'store.json');
    const data = JSON.stringify({ x: 'я'.repeat(3000) });
    const partial = Object.create(fs.promises);
    partial.open = async (...args) => {
      const h = await fs.promises.open(...args);
      return {
        write: (buf) => h.write(buf.subarray(0, Math.max(1, Math.ceil(buf.length / 3)))),
        sync: () => h.sync(),
        close: () => h.close(),
      };
    };
    const r = await AtomicWrite.writeAtomicAsync(partial, p, data);
    assert.equal(r.atomic, true);
    assert.equal(fs.readFileSync(p, 'utf8'), data);
  } finally {
    cleanup(d);
  }
});

test('ПАТ-2 async fallback упал — tmp с новыми данными сохранён', async () => {
  const d = tmpdir();
  try {
    const p = path.join(d, 'store.json');
    fs.writeFileSync(p, 'OLD');
    const bad = Object.create(fs.promises);
    bad.rename = async () => {
      throw err('EPERM');
    };
    // IB11-230: fallback пишет через handle — отказ в open цели.
    bad.open = async (fp, ...rest) => {
      if (fp === p) throw err('EACCES');
      return fs.promises.open(fp, ...rest);
    };
    await assert.rejects(
      AtomicWrite.writeAtomicAsync(bad, p, 'NEW-DATA', { retries: 0 }),
      /EACCES/,
    );
    assert.equal(fs.readFileSync(p, 'utf8'), 'OLD');
    const tmps = fs.readdirSync(d).filter((n) => n.startsWith('store.json.tmp-'));
    assert.equal(tmps.length, 1);
    assert.equal(fs.readFileSync(path.join(d, tmps[0]), 'utf8'), 'NEW-DATA');
  } finally {
    cleanup(d);
  }
});

test('ПАТ-4 стартовая чистка: tmp всех писателей userData, чужие файлы целы; onlyOwn — точечно', () => {
  const d = tmpdir();
  try {
    const p = path.join(d, 'store.json');
    for (const name of [
      'store.json',
      'store.json.tmp-111-1',
      'store.json.bak.tmp-111-2',
      'reports-queue.json.tmp-111-3',
      'diagnostics.json.tmp-111-4',
      'license-export.json.tmp-111-5',
      'other.txt',
      'notes.tmp-backup',
      'x.tmp-abc-def',
    ]) {
      fs.writeFileSync(path.join(d, name), 'x');
    }
    const removed = AtomicWrite.pruneStaleTmpSync(fs, p);
    assert.equal(removed, 5, 'все наши tmp убраны, включая диагностику/лицензию');
    assert.deepEqual(fs.readdirSync(d).sort(), [
      'notes.tmp-backup',
      'other.txt',
      'store.json',
      'x.tmp-abc-def',
    ]);
    // onlyOwn: экспорт в папку пользователя — только tmp своего файла.
    fs.writeFileSync(path.join(d, 'license.blitz-license.tmp-222-1'), 'x');
    fs.writeFileSync(path.join(d, 'reports-queue.json.tmp-222-2'), 'x');
    const own = AtomicWrite.pruneStaleTmpSync(fs, path.join(d, 'license.blitz-license'), {
      onlyOwn: true,
    });
    assert.equal(own, 1);
    assert.ok(fs.existsSync(path.join(d, 'reports-queue.json.tmp-222-2')), 'чужой tmp не тронут');
  } finally {
    cleanup(d);
  }
});

test('ПАТ-7 карантин keep=0 удаляет все corrupt-*', () => {
  const d = tmpdir();
  try {
    const p = path.join(d, 'store.json');
    fs.writeFileSync(p, '{}');
    fs.writeFileSync(p + '.corrupt-2026-12-01', 'x');
    fs.writeFileSync(p + '.corrupt-2026-12-02', 'x');
    assert.equal(AtomicWrite.pruneQuarantineSync(fs, p, { keep: 0 }), 2);
    assert.deepEqual(fs.readdirSync(d), ['store.json']);
  } finally {
    cleanup(d);
  }
});

// ---------- log-rotate ----------

test('ПАТ-5 свежий лог: огромная кириллическая строка ограничена, маркер честный, UTF-8 цел', () => {
  const d = tmpdir();
  try {
    const p = path.join(d, 'error.log');
    const line = 'я'.repeat(600 * 1024); // 1,2 МБ в байтах
    const r = LogRotate.appendLogRotated(p, line, 200 * 1024, 100 * 1024);
    assert.equal(r.ok, true);
    assert.ok(r.truncatedBytes > 0, 'обрезка строки честно возвращена');
    const raw = fs.readFileSync(p);
    assert.ok(raw.length <= 100 * 1024 + 1, 'размер после append ' + raw.length);
    const text = raw.toString('utf8');
    assert.ok(Buffer.from(text, 'utf8').equals(raw), 'UTF-8 не сломан на границе cap');
    const m = text.match(/строка обрезана, ещё (\d+) байт/);
    assert.ok(m, 'маркер обрезки на месте');
    const headBytes = Buffer.byteLength(text.slice(0, text.indexOf(' …[')), 'utf8');
    assert.equal(
      headBytes + Number(m[1]),
      Buffer.byteLength(line, 'utf8'),
      'число в маркере точное',
    );
    assert.equal(Number(m[1]), r.truncatedBytes);
  } finally {
    cleanup(d);
  }
});

test('ПАТ-5 существующий лог чуть ниже порога + длинная строка: размер после append не выше порога', () => {
  const d = tmpdir();
  try {
    const p = path.join(d, 'error.log');
    fs.writeFileSync(p, 'старая строка\n'.repeat(7000)); // 182000 байт, ниже порога 200 КБ
    const before = fs.statSync(p).size;
    assert.ok(before < 200 * 1024, 'исходный размер ' + before);
    const line = 'a'.repeat(50000) + 'КОНЕЦ';
    const r = LogRotate.appendLogRotated(p, line, 200 * 1024, 100 * 1024);
    assert.equal(r.ok, true);
    assert.equal(r.trimmed, true, 'пост-ротация сработала');
    assert.ok(fs.statSync(p).size <= 200 * 1024, 'лог не вырос сверх порога');
    assert.ok(
      fs.readFileSync(p, 'utf8').endsWith('КОНЕЦ\n'),
      'свежая строка сохранена целиком в хвосте',
    );
  } finally {
    cleanup(d);
  }
});

test('ПАТ-6 trim без \\n: UTF-8 цел при любой чётности хвоста', () => {
  const d = tmpdir();
  try {
    for (const keep of [100001, 99999, 100000]) {
      const p = path.join(d, 'error-' + keep + '.log');
      fs.writeFileSync(p, 'я'.repeat(300 * 1024));
      assert.equal(LogRotate.trimLogFile(p, 200 * 1024, keep), true);
      const raw = fs.readFileSync(p);
      assert.ok(raw.length <= keep, 'хвост ' + raw.length + ' <= ' + keep);
      assert.ok(
        Buffer.from(raw.toString('utf8'), 'utf8').equals(raw),
        'keep=' + keep + ': UTF-8 валиден',
      );
      assert.ok(!raw.toString('utf8').includes('�'), 'нет replacement-символов');
    }
  } finally {
    cleanup(d);
  }
});

test('ПАТ-8 trim большого лога: хвост целый по строкам, tmp не остаётся', () => {
  const d = tmpdir();
  try {
    const p = path.join(d, 'updater.log');
    const lines = [];
    for (let i = 0; i < 100000; i++) lines.push('line-' + i + ' ' + 'x'.repeat(40));
    fs.writeFileSync(p, lines.join('\n') + '\n'); // ~5 МБ
    assert.equal(LogRotate.trimLogFile(p, 500 * 1024, 250 * 1024), true);
    const raw = fs.readFileSync(p);
    assert.ok(raw.length <= 250 * 1024);
    const text = raw.toString('utf8');
    assert.match(text, /^line-\d+ /, 'начало — целая строка');
    assert.ok(text.includes('line-99999 '), 'самый свежий хвост сохранён');
    assert.deepEqual(fs.readdirSync(d), ['updater.log'], 'атомарный trim не оставил tmp');
    // Повторный trim ниже порога — честный false, файл не тронут.
    assert.equal(LogRotate.trimLogFile(p, 500 * 1024, 250 * 1024), false);
    assert.equal(fs.statSync(p).size, raw.length);
  } finally {
    cleanup(d);
  }
});

test('ПАТ-7 дампы: keep=0 удаляет все, keep=1 хранит самый новый даже старый, keep<0 — дефолт', () => {
  const d = tmpdir();
  try {
    const now = Date.now();
    const mk = (dir, agesDays) => {
      fs.mkdirSync(dir, { recursive: true });
      agesDays.forEach((age, i) => {
        const f = path.join(dir, 'crash-' + i + '.dmp');
        fs.writeFileSync(f, 'dump');
        const t = new Date(now - age * 864e5);
        fs.utimesSync(f, t, t);
      });
      fs.writeFileSync(path.join(dir, 'settings.dat'), 'keep');
    };
    const d0 = path.join(d, 'keep0');
    mk(d0, [0, 1, 40]);
    const r0 = LogRotate.pruneCrashDumps(d0, { keep: 0, nowMs: now });
    assert.equal(r0.kept, 0, 'keep=0 — ни одного дампа');
    assert.equal(r0.removed.length, 3);
    assert.ok(fs.existsSync(path.join(d0, 'settings.dat')), 'чужой файл цел');

    const d1 = path.join(d, 'keep1');
    mk(d1, [40, 45, 50]);
    const r1 = LogRotate.pruneCrashDumps(d1, { keep: 1, nowMs: now });
    assert.equal(r1.kept, 1, 'keep=1 — самый новый хранится даже старше 30 дней');
    assert.ok(fs.existsSync(path.join(d1, 'crash-0.dmp')));

    const dNeg = path.join(d, 'keepneg');
    mk(dNeg, [0, 1, 2]);
    const rNeg = LogRotate.pruneCrashDumps(dNeg, { keep: -1, nowMs: now });
    assert.equal(rNeg.kept, 3, 'отрицательный keep — дефолт 5, а не «удалить всё»');
  } finally {
    cleanup(d);
  }
});
