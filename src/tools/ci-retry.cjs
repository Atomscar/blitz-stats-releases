// ci-retry.cjs — С7 (2.3.0): ретраи ТОЛЬКО сетевых шагов установки
// в CI (npm ci/install, pip install). Ассерты/тесты не ретраятся
// никогда: команда вне allowlist = отказ до запуска. Повтор — только
// если вывод похож на сетевой сбой (таймаут/DNS/reset/429/5xx шлюза);
// обычная ошибка установки (битый lockfile, нет пакета) не повторяется
// и не маскируется. Замена nick-fields/retry без внешнего action:
// нечего пинить по SHA и нечему ломаться от чужого релиза.
// Запуск: node tools/ci-retry.cjs [--cwd <каталог>] [--attempts 3] -- <команда...>
'use strict';
const { spawnSync } = require('node:child_process');

const NETWORK_RE =
  /ETIMEDOUT|ECONNRESET|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|EPIPE|socket hang up|network|fetch failed|registry.*(429|500|502|503|504)|HTTP (429|500|502|503|504)|status code (429|500|502|503|504)|Connection (reset|timed out|refused)|Read timed out|Name or service not known|Temporary failure in name resolution/i;

// Разрешены только установочные команды: первый аргумент после
// менеджера — ci/install/add(нет: add меняет lockfile, не в CI).
function isInstallCommand(argv) {
  if (!Array.isArray(argv) || argv.length < 2) return false;
  const bin = String(argv[0]).replace(/\\/g, '/').split('/').pop().toLowerCase();
  const sub = String(argv[1]).toLowerCase();
  if ((bin === 'npm' || bin === 'npm.cmd') && (sub === 'ci' || sub === 'install' || sub === 'i'))
    return true;
  if ((bin === 'pip' || bin === 'pip3' || bin === 'pip.exe') && sub === 'install') return true;
  if (bin === 'python' || bin === 'python3' || bin === 'py')
    return (
      argv[1] === '-m' &&
      String(argv[2] || '').toLowerCase() === 'pip' &&
      String(argv[3] || '').toLowerCase() === 'install'
    );
  return false;
}

function shouldRetry(output, attempt, maxAttempts) {
  if (attempt >= maxAttempts) return false;
  return NETWORK_RE.test(String(output || ''));
}

function parseArgs(argv) {
  const out = { cwd: null, attempts: 3, command: [] };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--') {
      out.command = argv.slice(i + 1);
      break;
    }
    if (argv[i] === '--cwd') out.cwd = argv[++i] || null;
    else if (argv[i] === '--attempts')
      out.attempts = Math.max(1, Math.min(5, Number(argv[++i]) || 3));
    else throw new Error('ci-retry: неизвестный аргумент ' + argv[i]);
  }
  return out;
}

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

// runner инжектится в тестах; в проде — spawnSync с захватом вывода,
// вывод печатается как есть (лог CI не прячем).
function runWithRetry(opts, runner) {
  if (!isInstallCommand(opts.command))
    return { code: 2, attempts: 0, reason: 'не установочная команда — ретрай запрещён (С7)' };
  const run =
    runner ||
    ((cmd) => {
      // Фаза 44 фронт B: без timeout зависший npm ci съедал весь
      // job timeout buyer-audit (cancelled без названного шага).
      // Попытка ограничена; ETIMEDOUT честно попадает в сетевой
      // ретрай, внешний step timeout остаётся последней границей.
      const timeoutMs =
        Number(opts.timeoutMs) || Number(process.env.BLITZ_CI_RETRY_TIMEOUT_MS) || 240000;
      const r = spawnSync(cmd[0], cmd.slice(1), {
        cwd: opts.cwd || undefined,
        encoding: 'utf8',
        shell: process.platform === 'win32',
        maxBuffer: 64 * 1024 * 1024,
        timeout: timeoutMs,
      });
      const timedOut = r.error && r.error.code === 'ETIMEDOUT';
      const output =
        String(r.stdout || '') +
        String(r.stderr || '') +
        (timedOut ? '\nETIMEDOUT ci-retry attempt timeout ' + timeoutMs + 'ms' : '');
      process.stdout.write(output);
      return { code: r.status == null ? 1 : r.status, output };
    });
  for (let attempt = 1; attempt <= opts.attempts; attempt++) {
    const res = run(opts.command, attempt);
    if (res.code === 0) return { code: 0, attempts: attempt, reason: 'ok' };
    if (!shouldRetry(res.output, attempt, opts.attempts))
      return { code: res.code, attempts: attempt, reason: 'ошибка не сетевая — без повтора' };
    console.log(
      '::warning::ci-retry: сетевой сбой установки, попытка ' +
        attempt +
        '/' +
        opts.attempts +
        ' — повтор через ' +
        attempt * 10 +
        ' c',
    );
    (opts.sleep || sleepSync)(attempt * 10000);
  }
  return { code: 1, attempts: opts.attempts, reason: 'исчерпаны попытки' };
}

if (require.main === module) {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error('::error::' + e.message);
    process.exit(2);
  }
  const res = runWithRetry(opts);
  if (res.code !== 0)
    console.error('::error::ci-retry: ' + res.reason + ' (попыток: ' + res.attempts + ')');
  process.exit(res.code);
}

module.exports = { isInstallCommand, shouldRetry, parseArgs, runWithRetry, NETWORK_RE };
