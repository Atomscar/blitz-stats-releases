// Проверка порога плана §1.1 для КРИТИЧНЫХ функций shared/blitz-core.js:
// mastery, periods, session (+ ретраи, флаги, last_battle_time) — 100%
// покрытия statements И branches. Общий порог 80% проверяет сам vitest
// (thresholds в vitest.config.mjs); здесь — поштучно по функциям.
//
// Вход: coverage/coverage-final.json (формат Istanbul, reporter 'json'
// в vitest.config.mjs). Запуск: npm run check:critical (после
// npm run test:coverage — отчёт должен быть свежим).
//
// Документированные исключения (непокрываемо из node-тестов):
//   fetchJsonRetry, строка 1513 — финальный `throw lastErr` после цикла:
//   цикл всегда либо возвращает, либо бросает сам; строка недостижима.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const COVERAGE_JSON = join(__dirname, '..', 'coverage', 'coverage-final.json');
const TARGET_SUFFIX = 'shared/blitz-core.js';

const CRITICAL = {
  mastery: ['masteryFromAchievements', 'masteryMapFromAchievementsEntry', 'fetchTankMasteryMap'],
  periods: ['gameDay', 'gameDayTz', 'periodDelta', 'computePeriodDynamics'],
  session: [
    'sessionNeedsReset',
    'resetSession',
    'captureSessionTanksBase',
    'playedTankIds',
    'computeSessionTanksView',
    'sessionStats',
    'computeDailyProgress',
    'dailyBaseValid',
  ],
  retries: ['classifyFetchError', 'fetchErrorMessage', 'fetchJsonRetry', 'staleDataBanner'],
  flags: ['nationFlagSvg', 'resolveTankNation'],
  lastBattleTime: ['parseLastBattleTime', 'shouldSkipHeavyRefresh', 'refreshDecision'],
};

// fnName -> [номера строк statements, которые разрешено не покрывать]
const STATEMENT_EXCEPTIONS = { fetchJsonRetry: [1513] };

// fnName -> [номера строк branch-локаций, которые разрешено не покрывать]
// (доказательство недостижимости — в комментарии):
//   sessionStats:419 — `(c.regularBattles || 0)` внутри `if (apiBattles > 0)`:
//   apiBattles = max(0, (c.regularBattles||0) - (s.baseBattles||0)) > 0
//   влечёт (c.regularBattles||0) > (s.baseBattles||0) >= 0, то есть
//   левая часть `||` всегда истинна и fallback `0` не вычисляется
//   никогда. Ветка `(c.avgDamage || 0)` на той же строке — достижима
//   и покрыта тестом (нет ни damageDealt, ни avgDamage → damage 0).
const BRANCH_EXCEPTIONS = { sessionStats: [419] };

function main() {
  let data;
  try {
    data = JSON.parse(readFileSync(COVERAGE_JSON, 'utf8'));
  } catch (_e) {
    console.error(
      'check-critical-coverage: нет ' +
        COVERAGE_JSON +
        ' — сначала запустите npm run test:coverage',
    );
    process.exit(2);
  }
  const key = Object.keys(data).find((k) => k.endsWith(TARGET_SUFFIX));
  if (!key) {
    console.error('check-critical-coverage: в отчёте нет файла ' + TARGET_SUFFIX);
    process.exit(2);
  }
  const cov = data[key];
  const fns = Object.entries(cov.fnMap).map(([id, f]) => ({
    id,
    name: f.name,
    loc: f.loc,
    count: cov.f[id],
  }));
  const named = fns.filter((f) => f.name && !f.name.startsWith('anonymous'));

  function innermostNamedFn(line, col) {
    let best = null;
    for (const f of named) {
      const s = f.loc.start,
        e = f.loc.end;
      const afterStart = line > s.line || (line === s.line && col >= s.column);
      const beforeEnd = line < e.line || (line === e.line && col <= e.column);
      if (
        afterStart &&
        beforeEnd &&
        (!best ||
          (f.loc.start.line >= best.loc.start.line && f.loc.start.column >= best.loc.start.column))
      )
        best = f;
    }
    return best;
  }

  let failed = false;
  for (const [group, names] of Object.entries(CRITICAL)) {
    for (const name of names) {
      const fn = named.find((f) => f.name === name);
      if (!fn) {
        console.log(`FAIL ${group}/${name}: функция не найдена в отчёте`);
        failed = true;
        continue;
      }
      const exceptions = new Set(STATEMENT_EXCEPTIONS[name] || []);
      // Строки, где разрешена РОВНО ОДНА непокрытая branch-локация
      // (см. BRANCH_EXCEPTIONS): остальные локации той же строки
      // считаются как обычно.
      const brExceptLines = BRANCH_EXCEPTIONS[name] || [];
      let stmtTotal = 0,
        stmtCovered = 0;
      const missedStmt = [];
      for (const [sid, count] of Object.entries(cov.s)) {
        const st = cov.statementMap[sid];
        const owner = innermostNamedFn(st.start.line, st.start.column);
        if (!owner || owner.name !== name) continue;
        if (exceptions.has(st.start.line)) continue;
        stmtTotal++;
        if (count > 0) stmtCovered++;
        else missedStmt.push(st.start.line);
      }
      let brTotal = 0,
        brCovered = 0;
      const missedBr = [];
      for (const [bid, counts] of Object.entries(cov.b)) {
        const br = cov.branchMap[bid];
        const owner = innermostNamedFn(br.loc.start.line, br.loc.start.column);
        if (!owner || owner.name !== name) continue;
        counts.forEach((n, i) => {
          brTotal++;
          if (n > 0) brCovered++;
          else missedBr.push(br.locations[i].start.line);
        });
      }
      for (const line of brExceptLines) {
        const idx = missedBr.indexOf(line);
        if (idx !== -1) missedBr.splice(idx, 1); // одна доказуемо мёртвая локация
      }
      const ok = fn.count > 0 && missedStmt.length === 0 && missedBr.length === 0;
      if (!ok) failed = true;
      console.log(
        `${ok ? 'ok  ' : 'FAIL'} ${group}/${name}: вызовов=${fn.count}, ` +
          `statements ${stmtCovered}/${stmtTotal}${missedStmt.length ? ' (нет: ' + missedStmt.join(',') + ')' : ''}, ` +
          `branches ${brCovered}/${brTotal}${missedBr.length ? ' (нет: строки ' + [...new Set(missedBr)].join(',') + ')' : ''}`,
      );
    }
  }
  if (failed) {
    console.error('\ncheck-critical-coverage: FAIL — критичные функции покрыты не на 100%');
    process.exit(1);
  }
  console.log(
    '\ncheck-critical-coverage: OK — все критичные функции (mastery, periods, session, retries, flags, last_battle_time) покрыты на 100%',
  );
}

main();
