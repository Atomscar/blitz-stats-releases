// biome-ignore-all format: уплотнённый модуль, тесты сверяют проводку дословно.
'use strict';
// pbk-repair230: ПБК2/3/4/6-230 (ремонт 13 Dec 2026). Доказуемое
// локально — чистыми функциями и порядком в файлах; packaged/Windows
// поведение честно не имитируется (purge проверяется статически:
// стоит до первого чтения хука и только при app.isPackaged).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const Sac = require('../sac230.js');
const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');

test('ПБК3: reg.exe — абсолютный System32, не голое имя из PATH/CWD', async () => {
  assert.equal(Sac.regExePath('C:\\Windows'), 'C:\\Windows\\System32\\reg.exe');
  // П22SYS232: настоящий корень не на C: — только форма X:\\Windows и
  // папка не записываема пользователем (EACCES = настоящая система).
  const denied = { accessSync: () => { const e = new Error('denied'); e.code = 'EACCES'; throw e; } };
  assert.equal(Sac.regExePath('D:\\Windows', denied), 'D:\\Windows\\System32\\reg.exe');
  assert.equal(Sac.regExePath('D:\\WinNT', denied), 'C:\\Windows\\System32\\reg.exe');
  assert.equal(Sac.regExePath('E:\\evil', denied), 'C:\\Windows\\System32\\reg.exe');
  // Мусорный/относительный корень не уводит путь из System32.
  assert.match(Sac.regExePath('relative\\evil'), /^[A-Za-z]:\\.*\\System32\\reg\.exe$/);
  let seenFile = null;
  const r = await Sac.readSacState({
    platform: 'win32',
    systemRoot: 'C:\\Windows',
    execFile: (f, _args, _opts, cb) => {
      seenFile = f;
      cb(null, '    VerifiedAndReputablePolicyState    REG_DWORD    0x0\r\n');
    },
  });
  assert.equal(seenFile, 'C:\\Windows\\System32\\reg.exe');
  assert.equal(r.state, 'off');
});

test('ПБК2: packaged purge BLITZ_* (фаза23-C: и BLITZ_PERF/BLITZ_SHOTS) стоит до первого чтения хука', () => {
  const purgeIdx = main.indexOf(
    "k.startsWith('BLITZ_') && (BLITZ_E2E_MODE || k !== 'BLITZ_ENABLE_SANDBOX')",
  );
  assert.ok(purgeIdx > 0, 'purge найден в main.js');
  // Ф31+Ф57-P: прямых чтений process.env.BLITZ_TEST_* нет, кроме одного
  // захвата BLITZ_TEST_WIDGET_EMPTY точным '1' до purge (allowlist smoke
  // установленного exe, как BLITZ_E2E); остальные хуки — только через
  // testOverride после purge, в packaged undefined.
  const directReads = [...main.matchAll(/process\.env\.(BLITZ_TEST_[A-Z_]+)/g)].map((m) => m[1]);
  assert.deepEqual(directReads, ['BLITZ_TEST_WIDGET_EMPTY'], 'прямое чтение только allowlist-хука');
  assert.ok(
    main.includes(
      "const WIDGET_EMPTY_HOOK = process.env.BLITZ_TEST_WIDGET_EMPTY === '1' ? '1' : undefined;",
    ),
    'захват только точным 1, значение дальше не используется как адрес/путь',
  );
  assert.ok(main.indexOf('function testOverride') > purgeIdx, 'testOverride после purge');
  const purgeLine = main.slice(main.lastIndexOf('\n', purgeIdx) + 1, main.indexOf('\n', purgeIdx));
  assert.match(purgeLine, /isPackaged/, 'purge только в упакованной сборке'); // Ф31: первая вычистка через __appQO до compile cache (QO29)
  assert.match(purgeLine, /delete process\.env\[k\]/, 'purge удаляет, а не маскирует');
  // Хуки живут только в main.js: другой прод-модуль purge не обходит
  // чтением env при загрузке раньше main (main грузится первым).
  const prodJs = fs.readdirSync(root).filter((f) => f.endsWith('.js') && f !== 'main.js');
  for (const f of prodJs) {
    const src = fs.readFileSync(path.join(root, f), 'utf8');
    assert.ok(!/process\.env\.BLITZ_TEST_/.test(src), f + ' не читает BLITZ_TEST_*');
  }
});

test('ПБК6: clockSkew/lastServerTime — в core, wrapper реэкспортит, клиент передаёт', () => {
  const core = fs.readFileSync(path.join(root, 'trial-state-machine-core.js'), 'utf8');
  const wrapper = fs.readFileSync(path.join(root, 'trial-state-machine.js'), 'utf8');
  const client = fs.readFileSync(path.join(root, 'trial-client.js'), 'utf8');
  assert.match(core, /const clockSkew = lastServerTime !== null && rawNow < lastServerTime/);
  assert.match(wrapper, /require\('\.\/trial-state-machine-core\.js'\)/);
  assert.match(client, /lastServerTime: stored\.lastServerTime/);
  const sm = require('../trial-state-machine.js');
  const ev = sm.evaluateTrial({
    now: 1000,
    token: null,
    lastSuccessfulCheckAt: null,
    lastServerTime: null,
    serverAnswer: null,
  });
  assert.equal(typeof ev.state, 'string');
});

test('ПБК4: Uninstall зовёт un.CheckAppRunning, тело — tasklist/Get-Process', () => {
  const nsi = fs.readFileSync(path.join(root, '..', 'installer.nsi'), 'utf8');
  const uninst = nsi.slice(nsi.indexOf('Section "Uninstall"'));
  assert.match(uninst, /Call un\.CheckAppRunning/);
  assert.match(uninst, /MB_RETRYCANCEL[\s\S]{0,200}Abort/);
  const fnStart = nsi.indexOf('Function un.CheckAppRunning');
  assert.ok(fnStart > 0, 'un.CheckAppRunning определена');
  const fnBody = nsi.slice(fnStart, nsi.indexOf('FunctionEnd', fnStart));
  assert.match(fnBody, /tasklist\.exe/);
  assert.match(fnBody, /Get-Process/);
});
