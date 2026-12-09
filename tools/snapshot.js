// tools/snapshot.js — ежедневный снимок статистики Blitz Stats.
//
// Запускается из GitHub Actions (раз в сутки + вручную) в репозитории
// Atomscar/blitz-stats-releases. Для каждого аккаунта из
// snapshots/accounts.json опрашивает Wargaming API (account/info) и
// пишет снимок за сегодня в snapshots/<account_id>.json — один снимок
// на день, история минимум 90 дней (храним 120).
//
// Ключ Wargaming (application_id) берётся ТОЛЬКО из переменной окружения
// WG_APPLICATION_ID (секрет GitHub Actions). Ключ никогда не пишется
// в логи, в файлы и в URL логов — в лог идут только account_id,
// никнейм и счётчики. Без секрета скрипт завершается с ошибкой и
// ничего не пишет.
//
// Использование:
//   WG_APPLICATION_ID=<ключ> node tools/snapshot.js
//   WG_APPLICATION_ID=<ключ> node tools/snapshot.js --date 2026-12-10
//
// Файлы снимков публичные (только открытая статистика), поэтому их
// читают сайт и приложение без ключа:
//   https://raw.githubusercontent.com/Atomscar/blitz-stats-releases/main/snapshots/<account_id>.json
'use strict';

const fs = require('fs');
const path = require('path');
const ServerSnapshots = require('./server-snapshots.js');

const SNAPSHOT_FIELDS = 'nickname,statistics.all.battles,statistics.all.wins,statistics.all.damage_dealt,statistics.all.survived_battles,statistics.all.shots,statistics.all.hits,statistics.all.xp,statistics.all.frags';

function apiHost(region) {
  return region === 'na' ? 'api.wotblitz.com' : region === 'asia' ? 'api.wotblitz.asia' : 'api.wotblitz.eu';
}

function todayUtc() { return new Date().toISOString().slice(0, 10); }

// Чистый запуск без побочных эффектов, кроме записи файлов и логов.
// opts: { env, fetchImpl, fs, rootDir, dateStr, log } — fetchImpl и fs
// подменяются в тестах; в боевом запуске — глобальные.
async function run(opts) {
  const o = opts || {};
  const env = o.env || process.env;
  const fetchImpl = o.fetchImpl || fetch;
  const fslib = o.fs || fs;
  const rootDir = o.rootDir || path.join(__dirname, '..');
  const dateStr = o.dateStr || todayUtc();
  const log = o.log || ((m) => { console.log(m); });

  const key = (env.WG_APPLICATION_ID || '').trim();
  if (!key) {
    log('ERROR: WG_APPLICATION_ID is not set — add it as a repository secret (Settings → Secrets → Actions) in Atomscar/blitz-stats-releases. Nothing was written.');
    return { ok: false, error: 'missing-secret' };
  }

  const accountsPath = path.join(rootDir, 'snapshots', 'accounts.json');
  let accounts;
  try {
    accounts = JSON.parse(fslib.readFileSync(accountsPath, 'utf8')).accounts;
  } catch (e) {
    log('ERROR: cannot read snapshots/accounts.json: ' + e.message);
    return { ok: false, error: 'no-accounts' };
  }
  if (!Array.isArray(accounts) || !accounts.length) {
    log('ERROR: snapshots/accounts.json has no accounts.');
    return { ok: false, error: 'no-accounts' };
  }

  const results = [];
  for (const acc of accounts) {
    const id = acc && acc.account_id;
    const region = (acc && acc.region) || 'eu';
    if (id == null) { log('ERROR: account without account_id in accounts.json, skipped.'); results.push({ ok: false }); continue; }
    const url = 'https://' + apiHost(region) + '/wotb/account/info/?application_id=' + encodeURIComponent(key) +
      '&account_id=' + encodeURIComponent(String(id)) + '&fields=' + SNAPSHOT_FIELDS;
    let body;
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 15000);
      try {
        const res = await fetchImpl(url, { signal: ctrl.signal, headers: { 'User-Agent': 'BlitzStats-snapshot/1.0' } });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        body = await res.json();
      } finally { clearTimeout(t); }
    } catch (e) {
      // URL с ключом никогда не логируем.
      log('ERROR: account ' + id + ': WG request failed: ' + e.message);
      results.push({ accountId: id, ok: false });
      continue;
    }
    if (!body || body.status !== 'ok' || !body.data || !body.data[id]) {
      const code = body && body.error ? (body.error.code + ' ' + (body.error.message || '')) : 'empty response';
      log('ERROR: account ' + id + ': WG API error: ' + code);
      results.push({ accountId: id, ok: false });
      continue;
    }
    const rec = body.data[id];
    const all = rec && rec.statistics && rec.statistics.all;
    const entry = ServerSnapshots.buildEntry(all, id);
    if (!entry) {
      log('ERROR: account ' + id + ': WG returned no statistics.all.');
      results.push({ accountId: id, ok: false });
      continue;
    }
    const filePath = path.join(rootDir, 'snapshots', String(id) + '.json');
    let file = null;
    try { file = ServerSnapshots.normalizeServerFile(JSON.parse(fslib.readFileSync(filePath, 'utf8'))); } catch (e) { file = null; }
    const snapshots = file ? file.snapshots : {};
    snapshots[dateStr] = entry;
    const pruned = ServerSnapshots.pruneSnapshots(snapshots, ServerSnapshots.KEEP_DAYS, dateStr);
    const out = {
      format: 1,
      account_id: id,
      region: region,
      nickname: rec.nickname || (file && file.nickname) || null,
      updated_at: new Date().toISOString(),
      snapshots: pruned
    };
    fslib.mkdirSync(path.dirname(filePath), { recursive: true });
    fslib.writeFileSync(filePath, JSON.stringify(out, null, 2) + '\n', 'utf8');
    log('OK: account ' + id + ' (' + (out.nickname || '?') + '): battles=' + entry.battles + ' wins=' + entry.wins +
      ' — snapshot ' + dateStr + ' saved (' + Object.keys(pruned).length + ' days kept).');
    results.push({ accountId: id, ok: true });
  }
  const failed = results.filter((r) => !r.ok).length;
  return { ok: failed === 0, results: results };
}

if (require.main === module) {
  run({}).then((r) => { process.exit(r.ok ? 0 : 1); }).catch((e) => { console.log('ERROR: ' + e.message); process.exit(1); });
}

module.exports = { run: run, apiHost: apiHost, SNAPSHOT_FIELDS: SNAPSHOT_FIELDS };
