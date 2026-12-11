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

const SNAPSHOT_FIELDS = 'nickname,statistics.all.battles,statistics.all.wins,statistics.all.losses,statistics.all.damage_dealt,statistics.all.damage_received,statistics.all.survived_battles,statistics.all.shots,statistics.all.hits,statistics.all.xp,statistics.all.frags,statistics.all.spotted,statistics.rating.battles,statistics.rating.wins,statistics.rating.damage_dealt';

function apiHost(region) {
  return region === 'na' ? 'api.wotblitz.com' : region === 'asia' ? 'api.wotblitz.asia' : 'api.wotblitz.eu';
}

// ---------- Блок career (2.1.10.18: просмотр без ключа) ----------
// Файл снимков содержит не только снимки по дням (для периодов), но и
// блок career — полную карьеру на дату снимка (обычные + рейтинговые
// + турниры + рекорды за бой). Сайт без ключа API показывает статистику
// именно из него: Wargaming API без ключа не отвечает вообще, а файл
// снимков публичный и читается по raw.githubusercontent.com.
//
// Что откуда берётся (ничего не выдумывается):
//   - обычные бои, победы, урон, выжившие, попадания/выстрелы, опыт,
//     фраги, полученный урон, засвет, поражения — из statistics.all;
//   - рейтинговые бои/победы/урон — из statistics.rating;
//     Rated is a high-water mark: max of API, previous file and the 08.12.2026 baseline, so a season reset cannot drop the total.
//   - турниры (2 969 у основного аккаунта) и рекорды за бой (макс. урон
//     7 160, макс. фраги 7, макс. опыт 2 821) API НЕ отдаёт вообще —
//     они засеяны вручную по официальным скриншотам от 08.12.2026 и
//     просто переносятся из прошлого файла при каждом обновлении;
//     в коде их нет, и скрипт их никогда не перезаписывает.
//   - проценты и средние (винрейт, ср. урон, выживаемость, точность,
//     опыт, фраги, коэффициенты) — пересчитываются из счётчиков тем же
//     округлением, что и buildCareer() на сайте, поэтому цифры совпадают.
function numOrNull(x) { const n = Number(x); return (typeof n === 'number' && isFinite(n) && n >= 0) ? n : null; }
// Rated: high-water mark - max of API, previous file and 08.12.2026 baseline.
function ratedBaseline(id) { return String(id) === '596244581' ? { battles: 6893, wins: 4200, damageDealt: 12000713 } : { battles: 0, wins: 0, damageDealt: 0 }; }

function buildCareerBlock(all, rating, prevCareer, dateStr, accountId) {
  if (!all || typeof all !== 'object') return null;
  const b = numOrNull(all.battles);
  const w = numOrNull(all.wins);
  const dmg = numOrNull(all.damage_dealt);
  if (b == null || w == null || dmg == null || w > b) return null;
      const r = (rating && typeof rating === 'object') ? rating : {};
    const rb = Math.max(numOrNull(r.battles) || 0, numOrNull(prevCareer && prevCareer.ratedBattles) || 0, ratedBaseline(accountId).battles);
    const rw = Math.max(numOrNull(r.wins) || 0, numOrNull(prevCareer && prevCareer.ratedWins) || 0, ratedBaseline(accountId).wins);
    const rdmg = Math.max(numOrNull(r.damage_dealt) || 0, numOrNull(prevCareer && prevCareer.ratedDamageDealt) || 0, ratedBaseline(accountId).damageDealt);
  const prev = (prevCareer && typeof prevCareer === 'object') ? prevCareer : {};
  const tournament = numOrNull(prev.tournamentBattles) || 0;
  const survived = numOrNull(all.survived_battles);
  const deaths = (survived != null) ? Math.max(0, b - survived) : null;
  const frags = numOrNull(all.frags);
  const dmgRecv = numOrNull(all.damage_received);
  const hits = numOrNull(all.hits);
  const shots = numOrNull(all.shots);
  const xp = numOrNull(all.xp);
  const spotted = numOrNull(all.spotted);
  return {
    date: dateStr,
    source: 'wargaming api',
    totalBattles: b + rb + tournament,
    regularBattles: b,
    wins: w,
    losses: numOrNull(all.losses),
    winrate: b ? +(100 * w / b).toFixed(2) : null,
    avgDamage: b ? Math.round(dmg / b) : null,
    damageDealt: dmg,
    damageReceived: dmgRecv,
    damageRatio: (dmgRecv ? +(dmg / dmgRecv).toFixed(2) : null),
    survival: (survived != null && b) ? +(100 * survived / b).toFixed(2) : null,
    survived: survived,
    hitRate: (shots ? +(100 * (hits || 0) / shots).toFixed(2) : null),
    hits: hits,
    shots: shots,
    avgXp: (xp != null && b) ? Math.round(xp / b) : null,
    xp: xp,
    avgSpotted: (spotted != null && b) ? +(spotted / b).toFixed(2) : null,
    spotted: spotted,
    frags: frags,
    fragsPerBattle: (frags != null && b) ? +(frags / b).toFixed(2) : null,
    deaths: deaths,
    destructionRatio: (frags != null && deaths) ? +(frags / deaths).toFixed(2) : null,
    ratedBattles: rb,
    ratedWins: rw,
    ratedWinrate: rb ? +(100 * rw / rb).toFixed(2) : null,
    ratedAvgDamage: (rb && rdmg) ? Math.round(rdmg / rb) : null,
    ratedDamageDealt: rdmg,
    tournamentBattles: tournament,
    recordDamage: numOrNull(prev.recordDamage),
    recordFrags: numOrNull(prev.recordFrags),
    recordXp: numOrNull(prev.recordXp)
  };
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
    let prevCareer = null;
    try {
      const rawPrev = JSON.parse(fslib.readFileSync(filePath, 'utf8'));
      file = ServerSnapshots.normalizeServerFile(rawPrev);
      // 2.1.10.18: блок career из прошлого файла — normalizeServerFile
      // его отбрасывает (там только снимки по дням), а нам нужны
      // рекорды за бой и турниры, которые API не отдаёт: переносим их
      // в новый блок career, остальное пересчитывается из свежего API.
      prevCareer = (rawPrev && rawPrev.career) || null;
    } catch (e) { file = null; prevCareer = null; }
    const snapshots = file ? file.snapshots : {};
    snapshots[dateStr] = entry;
    const pruned = ServerSnapshots.pruneSnapshots(snapshots, ServerSnapshots.KEEP_DAYS, dateStr);
    const career = buildCareerBlock(all, rec.statistics && rec.statistics.rating, prevCareer, dateStr, id);
    const out = {
      format: 1,
      account_id: id,
      region: region,
      nickname: rec.nickname || (file && file.nickname) || null,
      updated_at: new Date().toISOString(),
      snapshots: pruned
    };
    if (career) out.career = career;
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

module.exports = { run: run, apiHost: apiHost, SNAPSHOT_FIELDS: SNAPSHOT_FIELDS, buildCareerBlock: buildCareerBlock };
