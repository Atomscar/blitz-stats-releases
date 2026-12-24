'use strict';
/* ПAE234 (QC 07:14 24 Dec 2026): четыре вызова icacls через nsExec
 * шли без /TIMEOUT — зависший icacls на сетевом диске или битых
 * правах вешал установку и тихое самообновление без срока, а
 * сторожа класса не было. Ремонт полным проходом: каждый nsExec в
 * обоих сценариях — внешний /TIMEOUT либо поименно доказанное
 * внутреннее ожидание Wait-Job -Timeout со Stop-Job; каждый внешний
 * вызов приложения и сборочных инструментов поименно в инвентаре с
 * доказательством границы, новый вызов без таймаута краснит тест. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const ROOT = path.join(__dirname, '..', '..');
const SRC = path.join(__dirname, '..');

// --- Сторож сценариев установщика ---
function nsiViolations(text, label) {
  const bad = [];
  text.split('\n').forEach((line, i) => {
    const t = line.trim();
    if (t.startsWith(';') || !t.includes('nsExec::')) return;
    const external = /\/TIMEOUT=([1-9]\d*)/.test(t);
    const internal = /Wait-Job\s+\$\$j\s+-Timeout\s+[1-9]\d*/.test(t) && t.includes('Stop-Job');
    if (!external && !internal) bad.push(`${label}:${i + 1}: ${t.slice(0, 120)}`);
  });
  return bad;
}

test('ПAE234 nsExec: каждый вызов в обоих сценариях ограничен таймаутом', () => {
  for (const name of ['installer.nsi', 'portable.nsi']) {
    const text = fs.readFileSync(path.join(ROOT, name), 'utf8');
    assert.deepEqual(nsiViolations(text, name), [], name + ': nsExec без таймаута');
    const calls = text
      .split('\n')
      .filter((l) => !l.trim().startsWith(';') && l.includes('nsExec::'));
    assert.ok(calls.length > 0, name + ': вызовы nsExec найдены поименно');
  }
  const installer = fs.readFileSync(path.join(ROOT, 'installer.nsi'), 'utf8');
  // Четыре отремонтированных icacls поименно: три по одной папке и
  // рекурсивный сброс прав возвращённых файлов по всему дереву.
  assert.equal(
    (installer.match(/nsExec::ExecToStack \/TIMEOUT=30000 '[^']*icacls\.exe/g) || []).length,
    3,
    'три icacls укрепления папки с /TIMEOUT=30000',
  );
  assert.match(
    installer,
    /nsExec::ExecToStack \/TIMEOUT=120000 '[^']*icacls\.exe" "\$INSTDIR\\\*" \/reset \/T/,
    'рекурсивный icacls reset /T с /TIMEOUT=120000',
  );
});

test('ПAE234 nsExec мутация: новый вызов без таймаута краснеет поименно', () => {
  const bad = '  nsExec::ExecToStack \'"$WINDIR\\System32\\icacls.exe" "$3" /reset /T /Q\'';
  assert.equal(nsiViolations(bad, 'mut').length, 1, 'без таймаута — нарушение');
  const ext = '  nsExec::ExecToStack /TIMEOUT=5000 \'"$WINDIR\\System32\\icacls.exe" "$3" /Q\'';
  assert.deepEqual(nsiViolations(ext, 'mut'), [], 'внешний /TIMEOUT — чисто');
  const zero = "  nsExec::ExecToStack /TIMEOUT=0 'x.exe'";
  assert.equal(nsiViolations(zero, 'mut').length, 1, 'нулевой таймаут — нарушение');
  const job =
    '  nsExec::ExecToStack \'powershell -Command "$$j=Start-Job {}; if (Wait-Job $$j -Timeout 4) { exit 0 } else { Stop-Job $$j -Force; exit 20 }"\'';
  assert.deepEqual(nsiViolations(job, 'mut'), [], 'внутреннее ожидание со Stop-Job — чисто');
  const jobNoStop =
    '  nsExec::ExecToStack \'powershell -Command "$$j=Start-Job {}; Wait-Job $$j -Timeout 4"\'';
  assert.equal(nsiViolations(jobNoStop, 'mut').length, 1, 'Wait-Job без Stop-Job — нарушение');
});

test('ПAE234 Exec/ExecWait: ожидание только жизни приложения в portable', () => {
  const installer = fs.readFileSync(path.join(ROOT, 'installer.nsi'), 'utf8');
  const portable = fs.readFileSync(path.join(ROOT, 'portable.nsi'), 'utf8');
  const execWait = (text) => text.split('\n').filter((l) => /^\s*ExecWait\s/.test(l));
  assert.deepEqual(execWait(installer), [], 'installer.nsi: ExecWait нет');
  const waits = execWait(portable);
  // Поименное исключение: portable ждёт выхода самого приложения,
  // чтобы убрать распаковку; таймаут убивал бы приложение покупателя.
  assert.equal(waits.length, 1, 'portable.nsi: ровно один ExecWait');
  assert.match(waits[0], /Blitz Stats\.exe/, 'ExecWait ждёт приложение, не команду');
  // Exec без ожидания — только запуск проводника или приложения.
  for (const [name, text] of [
    ['installer.nsi', installer],
    ['portable.nsi', portable],
  ]) {
    for (const line of text.split('\n')) {
      if (!/^\s*Exec\s/.test(line)) continue;
      assert.match(
        line,
        /explorer\.exe|APPNAME\}\.exe|Blitz Stats\.exe/,
        name + ': Exec только запуск приложения: ' + line.trim().slice(0, 100),
      );
    }
  }
});

// --- Сторож внешних вызовов приложения и сборочных инструментов ---
const CALL_RE =
  /(?<![\w$.])(?:spawn|execFile|execFileSync|spawnSync)\s*\(|deps\.spawn\s*\(|require\('node:child_process'\)\.execFileSync\s*\(/;
function jsCallSites(text) {
  const sites = [];
  text.split('\n').forEach((line, i) => {
    const t = line.trim();
    if (t.startsWith('//') || t.startsWith('*')) return;
    if (CALL_RE.test(line)) sites.push(i);
  });
  return sites;
}
function jsViolations(text, label) {
  const lines = text.split('\n');
  const bad = [];
  for (const i of jsCallSites(text)) {
    const window = lines.slice(i, i + 70).join('\n');
    const bounded =
      /timeout\s*:\s*[1-9]\d*/.test(window) ||
      (window.includes('setTimeout(') && /\.kill\(/.test(window));
    if (!bounded) bad.push(`${label}:${i + 1}: ${lines[i].trim().slice(0, 120)}`);
  }
  return bad;
}

// Инвентарь поименно: новый внешний вызов меняет счёт и краснит тест,
// пока его граница не названа и инвентарь не обновлён осознанно.
const INVENTORY = {
  'game-detect.js': 1, // tasklist, timeout: 10000
  'sac230.js': 1, // reg.exe, timeout: 5000 + сторожевой таймер
  'main-core3-230.js': 1, // runCmdLogged: таймер убивает ребёнка
  'ota-launch231.js': 1, // PowerShell-лаунчер: таймер + kill
  // reg query timeout:3000; помощник UAC таймер 180 с + kill;
  // refresh PowerShell 15 с + kill; установщик OTA — ожидание spawn
  // 10 с + kill неподтверждённого (сам установщик живёт дольше);
  // перепись GUI-ресурсов 15 с + kill.
  'main.js': 5,
  'tools/make-latest-yml.js': 1, // app-builder blockmap, timeout: 600000
  'tools/pack-asar.js': 1, // minify-stage, timeout: 600000
};

test('ПAE234 приложение: все внешние вызовы поименно в инвентаре и ограничены', () => {
  const files = [
    ...fs
      .readdirSync(SRC)
      .filter((f) => f.endsWith('.js'))
      .map((f) => f),
    ...fs
      .readdirSync(path.join(SRC, 'tools'))
      .filter((f) => f.endsWith('.js') && !f.endsWith('.test.js'))
      .map((f) => 'tools/' + f),
  ];
  for (const rel of files) {
    const text = fs.readFileSync(path.join(SRC, rel), 'utf8');
    const sites = jsCallSites(text);
    const expected = INVENTORY[rel] || 0;
    assert.equal(
      sites.length,
      expected,
      `${rel}: внешних вызовов ${sites.length}, в инвентаре ${expected} — новый вызов требует названного таймаута`,
    );
    assert.deepEqual(jsViolations(text, rel), [], rel + ': вызов без границы');
  }
});

test('ПAE234 приложение мутация: spawn без таймера краснеет, с границей чист', () => {
  const bad = "const child = spawn('powershell.exe', ['-Command', 'x']);\nchild.on('exit', done);";
  assert.equal(jsViolations(bad, 'mut').length, 1, 'spawn без таймаута — нарушение');
  const opt = "execFile('tasklist.exe', [], { timeout: 5000 }, cb);";
  assert.deepEqual(jsViolations(opt, 'mut'), [], 'timeout в опциях — чисто');
  const timer =
    "const child = spawn('powershell.exe', []);\nconst to = setTimeout(() => { child.kill(); fin(''); }, 15000);";
  assert.deepEqual(jsViolations(timer, 'mut'), [], 'таймер с kill — чисто');
  const timerNoKill =
    "const child = spawn('powershell.exe', []);\nconst to = setTimeout(() => fin(''), 15000);";
  assert.equal(
    jsViolations(timerNoKill, 'mut').length,
    1,
    'таймер без kill ребёнка не ограничивает — нарушение',
  );
});
