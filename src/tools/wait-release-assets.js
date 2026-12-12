// wait-release-assets.js — ожидание ассетов GitHub Release (2.2.8, пакет П0).
//
// Гонка релиза 2.2.7: публикация pre-release запускала Windows smoke и
// Size limit до загрузки ассетов, прогоны падали за ~11 с красным шумом
// (smoke #25/#26, Size limit #10), хотя дым после ассетов был зелёным.
// Этот скрипт — первый шаг обоих workflow: ждёт, пока в релизе появятся
// Setup exe + blockmap + repair zip (state=uploaded, size>0), и только
// потом workflow идёт дальше. Сами проверки дыма не ослабляются: битый
// установщик по-прежнему красный, просто не из-за гонки публикации.
//
// Использование:
//   node src/tools/wait-release-assets.js --version 2.2.8
//   node src/tools/wait-release-assets.js --tag v2.2.8
//   node src/tools/wait-release-assets.js            (последний релиз)
// Опции: --timeout-sec N (по умолчанию 900), --interval-sec N (15),
//        --repo owner/name (по умолчанию Atomscar/blitz-stats-releases).
// GH_TOKEN/GITHUB_TOKEN из окружения, если есть, уходит в API (лимиты).

const DEFAULT_REPO = 'Atomscar/blitz-stats-releases';
const DEFAULT_TIMEOUT_SEC = 900;
const DEFAULT_INTERVAL_SEC = 15;

function expectedAssetNames(version) {
  const v = String(version || '').replace(/^v/, '');
  return [
    'BlitzStats-Setup-' + v + '.exe',
    'BlitzStats-Setup-' + v + '.exe.blockmap',
    'BlitzStats-Repair-' + v + '.zip',
  ];
}

// assets — массив ассетов релиза из GitHub API [{name, size, state}].
// Возвращает имена ожидаемых ассетов, которых ещё нет/не догрузились.
function missingAssets(assets, expected) {
  const byName = new Map();
  (Array.isArray(assets) ? assets : []).forEach((a) => {
    if (a && a.name) byName.set(a.name, a);
  });
  return (expected || []).filter((name) => {
    const a = byName.get(name);
    return !a || a.state !== 'uploaded' || !(Number(a.size) > 0);
  });
}

function parseArgs(argv) {
  const out = {
    version: '',
    tag: '',
    repo: DEFAULT_REPO,
    timeoutSec: DEFAULT_TIMEOUT_SEC,
    intervalSec: DEFAULT_INTERVAL_SEC,
  };
  const args = Array.isArray(argv) ? argv : [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    const next = () => String(args[++i] || '');
    if (a === '--version') out.version = next().replace(/^v/, '');
    else if (a === '--tag') out.tag = next();
    else if (a === '--repo') out.repo = next() || DEFAULT_REPO;
    else if (a === '--timeout-sec')
      out.timeoutSec = Math.max(1, Number(next()) || DEFAULT_TIMEOUT_SEC);
    else if (a === '--interval-sec') {
      out.intervalSec = Math.max(1, Number(next()) || DEFAULT_INTERVAL_SEC);
    }
  }
  // ПКАНАЛ230: repo slug валидируется до API-вызова с токеном —
  // токен не уйдёт в произвольный путь api.github.com.
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(out.repo)) {
    throw new Error('repo должен быть owner/name, получено: ' + out.repo);
  }
  if (out.version && !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(out.version)) {
    throw new Error('version должна быть semver, получено: ' + out.version);
  }
  if (!out.tag && out.version) out.tag = 'v' + out.version;
  if (!out.version && out.tag) out.version = out.tag.replace(/^v/, '');
  return out;
}

async function fetchRelease(opts, fetchFn) {
  const base = 'https://api.github.com/repos/' + opts.repo + '/releases';
  const url = opts.tag ? base + '/tags/' + encodeURIComponent(opts.tag) : base + '/latest';
  const headers = { accept: 'application/vnd.github+json', 'user-agent': 'blitz-stats-ci' };
  const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN || '';
  if (token) headers.authorization = 'Bearer ' + token;
  const res = await fetchFn(url, {
    headers: headers,
    signal:
      typeof AbortSignal !== 'undefined' && AbortSignal.timeout
        ? AbortSignal.timeout(30000)
        : undefined,
  });
  if (res.status === 404) return null; // релиз ещё не создан — ждём дальше
  if (!res.ok) throw new Error('GitHub API ' + res.status + ' для ' + url);
  return res.json();
}

// deps для тестов: fetchFn, sleepFn, log, nowFn.
async function waitForAssets(opts, deps) {
  deps = deps || {};
  const fetchFn = deps.fetchFn || fetch;
  const sleepFn = deps.sleepFn || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const log = deps.log || console.log;
  const nowFn = deps.nowFn || Date.now;
  const deadline = nowFn() + opts.timeoutSec * 1000;
  let attempt = 0;
  for (;;) {
    attempt += 1;
    let release = null;
    let fetchError = null;
    try {
      release = await fetchRelease(opts, fetchFn);
    } catch (e) {
      fetchError = e; // сетевой сбой API — не красный дым, ждём и повторяем
    }
    if (release) {
      const version = opts.version || String(release.tag_name || '').replace(/^v/, '');
      const expected = expectedAssetNames(version);
      const missing = missingAssets(release.assets, expected);
      if (!missing.length) {
        log(
          '[wait-assets] OK: релиз ' +
            (release.tag_name || opts.tag) +
            ', все ассеты на месте (' +
            expected.join(', ') +
            '), попыток: ' +
            attempt,
        );
        return { ok: true, tag: release.tag_name || opts.tag, version: version, attempts: attempt };
      }
      log(
        '[wait-assets] релиз ' +
          (release.tag_name || opts.tag) +
          ' ещё без ассетов: нет ' +
          missing.join(', ') +
          ' — жду ' +
          opts.intervalSec +
          ' с (попытка ' +
          attempt +
          ')',
      );
    } else {
      log(
        '[wait-assets] релиз ' +
          (opts.tag || '(последний)') +
          ' пока недоступен' +
          (fetchError ? ' (' + fetchError.message + ')' : '') +
          ' — жду ' +
          opts.intervalSec +
          ' с (попытка ' +
          attempt +
          ')',
      );
    }
    if (nowFn() + opts.intervalSec * 1000 > deadline) {
      return {
        ok: false,
        tag: opts.tag,
        version: opts.version,
        attempts: attempt,
        message:
          'Ассеты релиза ' +
          (opts.tag || '(последний)') +
          ' не появились за ' +
          opts.timeoutSec +
          ' с. Это не битый установщик, а незавершённая публикация: ' +
          'проверьте, что build-release загрузил Setup exe, blockmap и repair zip, ' +
          'и перезапустите workflow вручную.',
      };
    }
    await sleepFn(opts.intervalSec * 1000);
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const res = await waitForAssets(opts);
  if (!res.ok) {
    console.error('::error::' + res.message);
    process.exit(1);
  }
}

if (require.main === module) {
  main().catch((e) => {
    console.error('::error::wait-release-assets: ' + String((e && e.message) || e));
    process.exit(1);
  });
}

module.exports = {
  DEFAULT_REPO: DEFAULT_REPO,
  expectedAssetNames: expectedAssetNames,
  missingAssets: missingAssets,
  parseArgs: parseArgs,
  waitForAssets: waitForAssets,
};
