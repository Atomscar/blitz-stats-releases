// tools/log-rotate.test.cjs — ротация логов и чистка Crashpad-дампов
// (2.2.7, пакет 6, находка 03:06).
// Запуск: node --test tools/log-rotate.test.cjs
// Проверяет ЖИВОЙ модуль ../log-rotate.js на временных каталогах:
// updater.log/error.log не растут бесконечно, обрезка по границе
// строки и в байтах (кириллица), дампы: последние 5 + 30 дней,
// самый новый не удаляется, чужие файлы не трогаются.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createRequire } = require('node:module');

const requireHere = createRequire(__filename);
const LogRotate = requireHere('../log-rotate.js');

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-logrotate-'));
}
function cleanup(dir) {
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch (_e) {
    void _e; // временный каталог ОС доберёт сама
  }
}

test('updater.log: ротация по образцу error.log — порог 500 КБ, хвост 250 КБ', () => {
  assert.equal(LogRotate.UPDATER_LOG_MAX_BYTES, 500 * 1024);
  assert.equal(LogRotate.UPDATER_LOG_KEEP_BYTES, 250 * 1024);
  assert.equal(LogRotate.ERROR_LOG_MAX_BYTES, 200 * 1024);
  assert.equal(LogRotate.ERROR_LOG_KEEP_BYTES, 100 * 1024);
  const dir = tmpDir();
  try {
    const file = path.join(dir, 'updater.log');
    // Файл больше порога: строки с номерами, чтобы видеть, что
    // остался именно хвост, а не начало.
    const lines = [];
    for (let i = 0; i < 20000; i++) lines.push('line-' + i + ' ' + 'x'.repeat(40));
    fs.writeFileSync(file, lines.join('\n') + '\n');
    assert.ok(fs.statSync(file).size > LogRotate.UPDATER_LOG_MAX_BYTES);
    const r = LogRotate.appendLogRotated(
      file,
      'СВЕЖАЯ-СТРОКА',
      LogRotate.UPDATER_LOG_MAX_BYTES,
      LogRotate.UPDATER_LOG_KEEP_BYTES,
    );
    assert.equal(r.ok, true);
    assert.equal(r.trimmed, true);
    const after = fs.readFileSync(file, 'utf8');
    assert.ok(fs.statSync(file).size <= LogRotate.UPDATER_LOG_KEEP_BYTES + 64);
    assert.ok(after.endsWith('СВЕЖАЯ-СТРОКА\n'), 'новая строка дописана после ротации');
    assert.ok(!after.includes('line-0 '), 'старое начало отрезано');
    assert.ok(after.includes('line-19999 '), 'хвост сохранён');
    assert.match(after, /^line-\d+ /, 'файл начинается с целой строки, не с середины');
  } finally {
    cleanup(dir);
  }
});

test('лог ниже порога не обрезается; отсутствующий файл и каталог создаются', () => {
  const dir = tmpDir();
  try {
    const file = path.join(dir, 'sub', 'error.log');
    const r1 = LogRotate.appendLogRotated(file, 'первая', 200 * 1024, 100 * 1024);
    assert.deepEqual(r1, { ok: true, trimmed: false });
    const r2 = LogRotate.appendLogRotated(file, 'вторая', 200 * 1024, 100 * 1024);
    assert.deepEqual(r2, { ok: true, trimmed: false });
    assert.equal(fs.readFileSync(file, 'utf8'), 'первая\nвторая\n');
  } finally {
    cleanup(dir);
  }
});

test('обрезка в байтах: кириллица не ломается, размер не превышает хвост', () => {
  const dir = tmpDir();
  try {
    const file = path.join(dir, 'error.log');
    const line = 'Ошибка обновления: сервер недоступен, попробуйте позже';
    fs.writeFileSync(file, (line + '\n').repeat(5000));
    const r = LogRotate.appendLogRotated(file, 'итог', 200 * 1024, 100 * 1024);
    assert.equal(r.trimmed, true);
    const raw = fs.readFileSync(file);
    assert.ok(raw.length <= 100 * 1024 + 16, 'байтовый предел хвоста: ' + raw.length);
    const text = raw.toString('utf8');
    assert.ok(!text.includes('�'), 'нет битых UTF-8 символов на границе обрезки');
    assert.ok(text.startsWith(line), 'начало — целая строка');
    assert.ok(text.endsWith('итог\n'));
  } finally {
    cleanup(dir);
  }
});

test('дампы: остаются последние 5, сверх лимита удаляются даже свежие', () => {
  const dir = tmpDir();
  try {
    const reports = path.join(dir, 'Crashpad', 'reports');
    fs.mkdirSync(reports, { recursive: true });
    const now = Date.now();
    for (let i = 0; i < 9; i++) {
      const f = path.join(reports, 'crash-' + i + '.dmp');
      fs.writeFileSync(f, 'dump' + i);
      const t = new Date(now - i * 3600e3); // crash-0 самый новый
      fs.utimesSync(f, t, t);
    }
    // Чужие файлы Crashpad не трогаем.
    fs.writeFileSync(path.join(dir, 'Crashpad', 'settings.dat'), 'keep');
    fs.writeFileSync(path.join(reports, 'notes.txt'), 'keep');
    const r = LogRotate.pruneCrashDumps(path.join(dir, 'Crashpad'), { nowMs: now });
    assert.equal(r.scanned, 9);
    assert.equal(r.removed.length, 4);
    assert.equal(r.kept, 5);
    for (let i = 0; i < 5; i++) {
      assert.ok(fs.existsSync(path.join(reports, 'crash-' + i + '.dmp')), 'crash-' + i);
    }
    for (let i = 5; i < 9; i++) {
      assert.ok(!fs.existsSync(path.join(reports, 'crash-' + i + '.dmp')), 'crash-' + i);
    }
    assert.ok(fs.existsSync(path.join(dir, 'Crashpad', 'settings.dat')));
    assert.ok(fs.existsSync(path.join(reports, 'notes.txt')));
  } finally {
    cleanup(dir);
  }
});

test('дампы: старше 30 дней удаляются, самый новый сохраняется всегда', () => {
  const dir = tmpDir();
  try {
    const reports = path.join(dir, 'reports');
    fs.mkdirSync(reports, { recursive: true });
    const now = Date.now();
    const agesDays = [40, 45, 50]; // все старше срока, приложение не запускали месяц
    agesDays.forEach((age, i) => {
      const f = path.join(reports, 'old-' + i + '.dmp');
      fs.writeFileSync(f, 'dump');
      const t = new Date(now - age * 864e5);
      fs.utimesSync(f, t, t);
    });
    const r = LogRotate.pruneCrashDumps(dir, { nowMs: now });
    assert.equal(r.removed.length, 2);
    assert.ok(fs.existsSync(path.join(reports, 'old-0.dmp')), 'самый новый остался');
    assert.ok(!fs.existsSync(path.join(reports, 'old-1.dmp')));
    assert.ok(!fs.existsSync(path.join(reports, 'old-2.dmp')));
  } finally {
    cleanup(dir);
  }
});

test('дампы: нет каталога / пустой каталог — честный ноль, без исключений', () => {
  const dir = tmpDir();
  try {
    assert.deepEqual(LogRotate.pruneCrashDumps(path.join(dir, 'нет-такого')), {
      scanned: 0,
      removed: [],
      kept: 0,
      failedRemovals: 0,
    });
    assert.deepEqual(LogRotate.pruneCrashDumps(dir), {
      scanned: 0,
      removed: [],
      kept: 0,
      failedRemovals: 0,
    });
    assert.deepEqual(LogRotate.pruneCrashDumps(''), {
      scanned: 0,
      removed: [],
      kept: 0,
      failedRemovals: 0,
    });
  } finally {
    cleanup(dir);
  }
});
