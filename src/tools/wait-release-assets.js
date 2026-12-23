// wait-release-assets.js — ожидание ассетов GitHub Release (2.2.8, пакет П0).
//
// Гонка релиза 2.2.7: публикация pre-release запускала Windows smoke и
// Size limit до загрузки ассетов, прогоны падали за ~11 с красным шумом
// (smoke #25/#26, Size limit #10), хотя дым после ассетов был зелёным.
// Этот скрипт вызывают поименно workflow зеркала релиза
// windows-smoke-test.yml (--allow-prerelease) и size-limit.yml
// (строгий дефолт); в дереве приложения этих workflow нет, вызов —
// только из зеркала. Скрипт ждёт, пока в релизе появятся
// Setup exe + blockmap + Portable exe + repair zip (state=uploaded, size>0), и только
// потом workflow идёт дальше. Сами проверки дыма не ослабляются: битый
// установщик по-прежнему красный, просто не из-за гонки публикации.
//
// Использование:
//   node src/tools/wait-release-assets.js --version 2.2.8
//   node src/tools/wait-release-assets.js --tag v2.2.8
//   node src/tools/wait-release-assets.js            (последний релиз)
// Опции: --timeout-sec N (по умолчанию 900), --interval-sec N (15),
//        --repo owner/name (по умолчанию Atomscar/blitz-stats-releases),
//        --allow-prerelease (только этап smoke, см. ниже).
//
// Фаза 57 фронт O (deadlock smoke/prerelease): build-release создаёт
// stable-релиз как prerelease=true, smoke идёт ДО publish/promote,
// а promote (prerelease=false) — только ПОСЛЕ зелёного smoke. Без
// явного флага ожидание требовало prerelease=false для stable и
// smoke никогда не мог стартовать (smoke #61/#62/#63). Флаг разрешает
// ровно это состояние и только вызывающему, который его явно передал
// (windows-smoke-test.yml); дефолт строгий, size-limit и прочие
// вызовы не ослаблены. Draft не засчитывается и с флагом: ассеты
// draft снаружи не скачиваются.
// GH_TOKEN/GITHUB_TOKEN из окружения, если есть, уходит в API (лимиты).

const DEFAULT_REPO = 'Atomscar/blitz-stats-releases';
const DEFAULT_TIMEOUT_SEC = 900;
const DEFAULT_INTERVAL_SEC = 15;

function expectedAssetNames(version) {
  const v = String(version || '').replace(/^v/, '');
  return [
    'BlitzStats-Setup-' + v + '.exe',
    'BlitzStats-Setup-' + v + '.exe.blockmap',
    // П25CW-QS04: Portable требует verify-release-channel до
    // переключения канала — ожидание покрывает и его (гонка 404).
    'BlitzStats-Portable-' + v + '.exe',
    'BlitzStats-Repair-' + v + '.zip',
  ];
}

// assets — массив ассетов релиза из GitHub API [{name, size, state}].
// Возвращает имена ожидаемых ассетов, которых ещё нет/не догрузились.
// HE18-230: 1-байтный ассет — не релиз: установщик ~90 МБ, repair zip
// и blockmap тоже не бывают в 1 байт. Минимумы с запасом ниже реальных.
function minAssetSize(name) {
  if (String(name).endsWith('.exe.blockmap')) return 100;
  if (String(name).endsWith('.exe')) return 50000001; /* DH2026D16-ZIG04 пол канала >50 МБ */
  if (String(name).endsWith('.zip')) return 1000;
  return 1;
}
function missingAssets(assets, expected) {
  const byName = new Map();
  (Array.isArray(assets) ? assets : []).forEach((a) => {
    if (a?.name) byName.set(a.name, a);
  });
  return (expected || []).filter((name) => {
    const a = byName.get(name);
    return a?.state !== 'uploaded' || !(Number(a.size) >= minAssetSize(name));
  });
}
const SEMVER_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(alpha|beta|rc)\.(0|[1-9]\d*))?$/;
// П29PT29-PT09: кап установщика 65535 на компоненты и prerelease-номер,
// как make-latest/sign/verify: недостижимая версия — сразу ошибка,
// а не ожидание ассетов до таймаута.
function isValidVersion(v) {
  const m = SEMVER_RE.exec(String(v || ''));
  return !!m && [m[1], m[2], m[3], m[5] || '0'].every((n) => Number(n) <= 65535);
}
const REPO_SLUG_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
function isValidRepo(repo) {
  // ПИНСТ230: сначала общий slug owner/name, затем строгий owner.
  // HE16-230: '../evil' — owner '..' не существует; токен в такой путь не уйдёт.
  const slug = String(repo || '');
  if (!REPO_SLUG_RE.test(slug)) return false;
  const m = /^([A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)\/([A-Za-z0-9_.-]+)$/.exec(slug);
  return !!m && m[2] !== '.' && m[2] !== '..';
}

function parseArgs(argv) {
  const out = {
    version: '',
    tag: '',
    repo: DEFAULT_REPO,
    timeoutSec: DEFAULT_TIMEOUT_SEC,
    intervalSec: DEFAULT_INTERVAL_SEC,
    allowPrerelease: false,
    unknownArgs: [],
  };
  const args = Array.isArray(argv) ? argv : [];
  // HE14/HE15/HE17-230: флаг без значения, дубль флага и мусорный/
  // переполненный timeout — ошибка, а не latest-режим/тихий clamp.
  // 'Infinity' осознанно = максимум CI (CW22: конечный timeout).
  const parseSec = (raw, max, flag) => {
    if (raw === 'Infinity') return max;
    if (!/^(0|[1-9]\d*)$/.test(raw) || Number(raw) < 1 || Number(raw) > max) {
      throw new Error(flag + ' должен быть целым 1..' + max + ', получено: ' + raw);
    }
    return Number(raw);
  };
  const seen = new Set();
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    const next = () => {
      const v = args[++i];
      if (v === undefined || v === '' || String(v).startsWith('--')) {
        throw new Error('аргумент ' + a + ' без значения');
      }
      return String(v);
    };
    if (
      [
        '--version',
        '--tag',
        '--repo',
        '--timeout-sec',
        '--interval-sec',
        '--allow-prerelease',
      ].includes(a)
    ) {
      if (seen.has(a)) throw new Error('аргумент повторяется: ' + a);
      seen.add(a);
    }
    if (a === '--allow-prerelease') out.allowPrerelease = true;
    else if (a === '--version') out.version = next().replace(/^v/, '');
    else if (a === '--tag') out.tag = next();
    else if (a === '--repo') out.repo = next();
    else if (a === '--timeout-sec') out.timeoutSec = parseSec(next(), 86400, a);
    else if (a === '--interval-sec') out.intervalSec = parseSec(next(), 3600, a);
    else out.unknownArgs.push(a);
  }
  // ПКАНАЛ230/HE16: repo slug валидируется до API-вызова с токеном.
  if (!isValidRepo(out.repo)) {
    throw new Error('repo должен быть owner/name, получено: ' + out.repo);
  }
  if (out.version && !isValidVersion(out.version)) {
    throw new Error('version должна быть строгим semver, получено: ' + out.version);
  }
  if (!out.tag && out.version) out.tag = 'v' + out.version;
  if (!out.version && out.tag) out.version = out.tag.replace(/^v/, '');
  if (out.version && !isValidVersion(out.version)) {
    throw new Error('tag должен быть vX.Y.Z[-prerelease], получено: ' + out.tag);
  }
  if (out.tag && out.version && out.tag !== 'v' + out.version) {
    throw new Error('tag и version не совпадают: ' + out.tag + ' vs ' + out.version);
  }
  if (out.intervalSec > out.timeoutSec) out.intervalSec = out.timeoutSec;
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
  const timeoutSec =
    Number.isFinite(opts.timeoutSec) && opts.timeoutSec > 0
      ? Math.min(86400, opts.timeoutSec)
      : DEFAULT_TIMEOUT_SEC;
  const intervalSec =
    Number.isFinite(opts.intervalSec) && opts.intervalSec > 0
      ? Math.min(3600, opts.intervalSec)
      : DEFAULT_INTERVAL_SEC;
  opts = Object.assign({}, opts, { timeoutSec, intervalSec });
  const deadline = nowFn() + timeoutSec * 1000;
  const maxAttempts = Math.ceil(timeoutSec / intervalSec) + 2;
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
    if (release && release.draft === true) {
      // CW22-230: draft-релиз с ассетами — не готовый: smoke без токена
      // ассеты draft не скачает, успех здесь был ложным.
      log('[wait-assets] релиз ' + (release.tag_name || opts.tag) + ' ещё draft — жду публикации');
    } else if (release) {
      const version = opts.version || String(release.tag_name || '').replace(/^v/, '');
      // HE18/HE19-230: чужой тег и не-semver тег (nightly в latest) —
      // не успех, ждём свой релиз до таймаута.
      if ((opts.tag && release.tag_name !== opts.tag) || !isValidVersion(version)) {
        log(
          '[wait-assets] релиз ' +
            (release.tag_name || '(без тега)') +
            ' не соответствует ожидаемому ' +
            (opts.tag || 'semver') +
            ' — жду',
        );
        if (attempt >= maxAttempts || nowFn() + opts.intervalSec * 1000 > deadline) {
          return {
            ok: false,
            tag: opts.tag,
            version: opts.version,
            attempts: attempt,
            message:
              'Релиз ' +
              (release.tag_name || '(без тега)') +
              ' не тот, что ожидался (' +
              (opts.tag || 'последний semver') +
              ') — ассеты не засчитаны.',
          };
        }
        await sleepFn(opts.intervalSec * 1000);
        continue;
      }
      // П27FF-VX08: состояние prerelease обязано совпадать с версией:
      // stable с prerelease=true GitHub последним stable не считает,
      // beta с prerelease=false висит как последний релиз. Ассеты есть,
      // состояние ещё не то — ждём, как draft.
      // Фаза 57 фронт O: единственное исключение — явный
      // --allow-prerelease на этапе smoke: stable-релиз до promote
      // законно prerelease=true, иначе deadlock (promote после smoke).
      // Обратное послабление (beta с prerelease=false) флаг НЕ даёт.
      const wantPrerelease = version.includes('-');
      const prereleaseAllowed =
        opts.allowPrerelease === true && release.prerelease === true && !wantPrerelease;
      if ((release.prerelease === true) !== wantPrerelease && !prereleaseAllowed) {
        log(
          '[wait-assets] релиз ' +
            (release.tag_name || opts.tag) +
            ' prerelease=' +
            String(release.prerelease === true) +
            ', а версия ' +
            version +
            ' требует prerelease=' +
            String(wantPrerelease) +
            ' — жду',
        );
        if (attempt >= maxAttempts || nowFn() + opts.intervalSec * 1000 > deadline) {
          return {
            ok: false,
            tag: opts.tag,
            version: opts.version,
            attempts: attempt,
            message:
              'Релиз ' +
              (release.tag_name || opts.tag) +
              ' в неверном состоянии prerelease для версии ' +
              version +
              ' — ассеты не засчитаны.',
          };
        }
        await sleepFn(opts.intervalSec * 1000);
        continue;
      }
      const expected = expectedAssetNames(version);
      const missing = missingAssets(release.assets, expected);
      if (!missing.length) {
        log(
          '[wait-assets] OK: релиз ' +
            (release.tag_name || opts.tag) +
            ', все ассеты на месте (' +
            expected.join(', ') +
            '), попыток: ' +
            attempt +
            (prereleaseAllowed
              ? ' (prerelease разрешён флагом --allow-prerelease, этап smoke)'
              : ''),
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
    if (attempt >= maxAttempts || nowFn() + opts.intervalSec * 1000 > deadline) {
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
          'проверьте, что build-release загрузил Setup exe, blockmap, Portable exe и repair zip, ' +
          'и перезапустите workflow вручную.',
      };
    }
    await sleepFn(opts.intervalSec * 1000);
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.unknownArgs.length) {
    throw new Error('неизвестные аргументы: ' + opts.unknownArgs.join(' '));
  }
  const res = await waitForAssets(opts);
  if (!res.ok) {
    console.error('::error::' + res.message);
    process.exit(1);
  }
}

if (require.main === module) {
  main().catch((e) => {
    console.error('::error::wait-release-assets: ' + String(e?.message || e));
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
