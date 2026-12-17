// integrity-core3.js — применение ремонта (распил порция 2 integrity.js,
// 2.3.0): блок дословно; API прежний (===), verifyStagedAsar — прямым require из core5 (Ф39-B).
let fs;
try {
  fs = require('original-fs');
} catch (_e) {
  fs = require('node:fs');
}
const path = require('node:path');
const Core2 = require('./integrity-core2.js');
const { ASAR_REL, ASAR_PREFIX, isSafeRelPath, isInsideDir } = Core2;
const { lstatSafe, hasSymlinkComponent, repairTmpPath, writeTmpExclusiveSync } = Core2;
const { copyTmpExclusiveSync, makeBackupSync, isRepairBackupPath, pathEndsWithRel } = Core2;
const { sha256Buffer, sha256FileRange, readAsarIndex, writeAsar } = Core2;
const { verifyStagedAsar } = require('./integrity-core5.js'); // Ф39-B: напрямую из core5, не лениво через родителя (цикл)
const { validateRepairPlan } = require('./integrity-core7.js');

// ---------- Применение ремонта ----------
// Файлы вне asar, которые не заблокированы работающим процессом,
// заменяются сразу атомарно (временный файл в том же каталоге +
// rename). exe/dll и всё внутри asar заменить на ходу нельзя:
//   - записи asar: пересобирается новый app.asar в staging (старые
//     записи копируются срезом, битые — из докачанных), целиком
//     сверяется с манифестом и применяется при перезапуске;
//   - exe/dll: staging + применение при перезапуске.
// Каталог установки обычно Program Files (нужны права администратора),
// поэтому применение при перезапуске делает повышенный помощник
// (buildSwapScript, UAC один раз). Настройки/данные (userData) ремонт
// не трогает никогда.
function isLockedClassPath(rel) {
  return /\.(exe|dll)$/i.test(rel);
}
// Журнал транзакции ремонта: пишется ДО первой замены, бэкапы
// оригиналов лежат рядом с журналом/целью. Обрыв посреди ремонта
// (крэш, питание) оставляет state='applying' + бэкапы — следующий
// запуск откатывает по журналу (recoverRepairJournal), а не гадает.
function writeJournal(journalPath, journal) {
  fs.mkdirSync(path.dirname(journalPath), { recursive: true });
  const tmp = repairTmpPath(journalPath);
  try {
    writeTmpExclusiveSync(tmp, JSON.stringify(journal, null, 2));
    fs.renameSync(tmp, journalPath);
  } catch (e) {
    // KG16: ошибка rename не оставляет tmp-сироту.
    try {
      fs.rmSync(tmp, { force: true });
    } catch (_e2) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e2);
    }
    throw e;
  }
}
// trusted=true — журнал только что создан этим процессом (applyRepair/
// applyStagedPlan). Журнал с диска (recoverRepairJournal) недоверенный:
// ПРЕМОНТ230 — записи без безопасного rel, совпадающего с хвостом to,
// игнорируются; произвольный файл по {to, existed:false} не удаляется
// (удаление «не существовавшего» — только trusted-откат), backup обязан
// лежать рядом с целью (*.blitz-repair-bak) или внутри каталога журнала.
function rollbackJournalFiles(files, opts) {
  const trusted = !!(opts && opts.trusted);
  const journalDir = opts && opts.journalDir ? path.resolve(opts.journalDir) : null;
  const restored = [];
  for (const f of (files || []).slice().reverse()) {
    try {
      if (!f || typeof f !== 'object' || typeof f.to !== 'string') continue;
      if (!trusted) {
        if (!pathEndsWithRel(f.to, f.rel)) continue;
        if (opts && opts.appDir && !isInsideDir(opts.appDir, f.to)) continue;
        // ПBM01+: junction родителя внутри appDir уводит восстановление/
        // удаление наружу при формально верном appDir — как в BM06.
        if (
          opts &&
          opts.appDir &&
          hasSymlinkComponent(opts.appDir, path.dirname(path.resolve(f.to)))
        )
          continue;
        if (f.backup) {
          const bakOk =
            isRepairBackupPath(f.backup, f.to) || (journalDir && isInsideDir(journalDir, f.backup));
          if (!bakOk) continue;
          // KG17: backup через junction родителя внутри journalDir — наружу.
          if (
            journalDir &&
            isInsideDir(journalDir, f.backup) &&
            hasSymlinkComponent(journalDir, path.dirname(path.resolve(f.backup)))
          )
            continue;
        }
      }
      // ПИНТЕГ-E2E230: wasSymlink-журналов больше не создаётся (цель-
      // симлинк отклоняется до мутаций), ветка восстановления ссылки
      // из журнала удалена как мёртвая и опасная.
      if (f.backup && fs.existsSync(f.backup)) {
        const bakSt = lstatSafe(f.backup);
        if (!bakSt || !bakSt.isFile() || bakSt.isSymbolicLink()) continue;
        fs.mkdirSync(path.dirname(f.to), { recursive: true });
        const tmp = repairTmpPath(f.to);
        copyTmpExclusiveSync(f.backup, tmp);
        fs.renameSync(tmp, f.to);
      } else if (
        !f.existed &&
        (trusted || (opts && opts.appDir && isInsideDir(opts.appDir, f.to)))
      ) {
        // ПBM02: созданный ремонтом файл откатывается удалением в
        // границах appDir; симлинк/каталог по этому пути не трогаем.
        const st = lstatSafe(f.to);
        if (st && (st.isSymbolicLink() || st.isDirectory())) continue;
        fs.rmSync(f.to, { force: true });
      } else {
        continue;
      }
      restored.push(f.to);
    } catch (_e) {
      /* откат best-effort по каждому файлу, остальные всё равно пробуем */ if (
        globalThis.__blitzNoteSwallowed
      )
        globalThis.__blitzNoteSwallowed(_e);
    }
  }
  return restored;
}
function recoverRepairJournal(journalPath, opts) {
  let journal;
  try {
    journal = JSON.parse(fs.readFileSync(journalPath, 'utf8'));
  } catch (e) {
    // DH0106D17-ZLN20: битый журнал отличим от отсутствующего.
    if (e && e.code === 'ENOENT') return { recovered: false, state: 'none' };
    return { recovered: false, state: 'corrupt', reason: 'journal-unreadable' };
  }
  if (
    !journal ||
    typeof journal !== 'object' ||
    Array.isArray(journal) ||
    !['applying', 'committed', 'rolled-back', 'staged', 'plan-failed'].includes(journal.state)
  ) {
    return { recovered: false, state: 'corrupt', reason: 'journal-shape' }; /* DH0106D17-ZLN20 */
  }
  if (journal.state !== 'applying') {
    return { recovered: false, state: journal.state };
  }
  // ПAP-230: битый журнал (files не массив) и отсутствующий бэкап
  // существовавшего файла — откат не состоялся: журнал остаётся
  // applying, recovered=false, а не ложный rolled-back.
  if (!Array.isArray(journal.files) || !journal.files.length) {
    // KX06: пустой applying — не доказательство отката, а битый журнал.
    return { recovered: false, state: 'applying', restored: [] };
  }
  // ПBM01: без appDir журнал с диска не доверяем вообще — иначе
  // подброшенный журнал перезаписывает произвольный файл бэкапом.
  if (!opts || !opts.appDir) {
    return { recovered: false, state: 'applying', restored: [], reason: 'no-app-dir' };
  }
  const journalDir = path.dirname(path.resolve(journalPath));
  // HI22-230: журнал старого swap-скрипта — files=['a.txt', ...] только
  // с rel. Нормализуем: цель appDir/rel, бэкап ищем рядом с целью
  // (plain или единственный *-bak-<16hex>); бэкапа нет — замена ещё не
  // начиналась/уже завершена, цель не трогаем (noop); несколько
  // кандидатов — неоднозначно, честный отказ.
  const files = [];
  let ambiguous = 0;
  for (const entry of journal.files) {
    if (typeof entry !== 'string') {
      // KG27: noop доверяем только нормализованным строковым записям выше.
      files.push(entry && typeof entry === 'object' ? { ...entry, noop: undefined } : entry);
      continue;
    }
    if (!isSafeRelPath(entry)) {
      files.push({ rel: entry, to: null, existed: 'invalid' });
      continue;
    }
    const to = path.join(opts.appDir, entry);
    const dir = path.dirname(to);
    const base = path.basename(to);
    let candidates = [];
    try {
      candidates = fs
        .readdirSync(dir)
        .filter(
          (name) =>
            name === base + '.blitz-repair-bak' ||
            (name.startsWith(base + '.blitz-repair-bak-') &&
              /^[0-9a-f]{16}$/.test(name.slice(base.length + 18))),
        )
        .map((name) => path.join(dir, name))
        .filter((cand) => {
          const st = lstatSafe(cand);
          return st && st.isFile() && !st.isSymbolicLink();
        });
    } catch (e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      candidates = [];
    }
    if (candidates.length > 1) {
      ambiguous += 1;
      files.push({ rel: entry, to, existed: 'invalid' });
    } else if (candidates.length === 1) {
      files.push({ rel: entry, to, backup: candidates[0], existed: true });
    } else {
      files.push({ rel: entry, to, backup: null, existed: true, noop: true });
    }
  }
  const incomplete = files.filter((f) => {
    if (!f || typeof f !== 'object' || typeof f.to !== 'string') return true;
    if (!pathEndsWithRel(f.to, f.rel)) return true;
    if (!isInsideDir(opts.appDir, f.to)) return true;
    // HI23-230: existed обязан быть boolean; 'false' строкой — битый
    // журнал, а не ложный rolled-back без единого действия.
    if (f.existed !== true && f.existed !== false) return true;
    if (f.noop === true) return false;
    if (f.existed === false) return false;
    if (!f.backup || typeof f.backup !== 'string') return true;
    const bakOk = isRepairBackupPath(f.backup, f.to) || isInsideDir(journalDir, f.backup);
    if (!bakOk) return true;
    if (
      isInsideDir(journalDir, f.backup) &&
      hasSymlinkComponent(journalDir, path.dirname(path.resolve(f.backup)))
    )
      return true; // KG17
    const bakSt = lstatSafe(f.backup);
    return !bakSt || !bakSt.isFile() || bakSt.isSymbolicLink();
  });
  if (incomplete.length || ambiguous) {
    return {
      recovered: false,
      state: 'applying',
      restored: [],
      incomplete: incomplete.length + ambiguous,
    };
  }
  const restored = rollbackJournalFiles(files, {
    journalDir,
    appDir: opts && opts.appDir,
  });
  const expectedRestores = files.filter(
    (f) => f.noop !== true && ((f.existed === true && f.backup) || f.existed === false),
  ).length;
  if (restored.length < expectedRestores) {
    return { recovered: false, state: 'applying', restored };
  }
  journal.state = 'rolled-back';
  journal.recoveredAt = new Date().toISOString();
  try {
    writeJournal(journalPath, journal);
  } catch (_e) {
    /* журнал мог лежать в уже очищенном staging */ if (globalThis.__blitzNoteSwallowed)
      globalThis.__blitzNoteSwallowed(_e);
  }
  return { recovered: true, state: 'rolled-back', restored };
}
async function applyRepair(opts) {
  const o = opts || {};
  const appDir = o.appDir;
  const stagingDir = o.stagingDir;
  const manifest = o.manifest || { files: {} };
  const paths = Array.from(new Set(Array.isArray(o.paths) ? o.paths : []));
  // DH0106D17-ZLN49: ремонт без путей — не успех с committed-журналом.
  if (!paths.length) throw new Error('repair: нет путей для ремонта');
  const applied = [];
  const staged = []; // [{from, to, rel, sha256, size}] для помощника
  const skipped = []; // уже целые: ремонт трогает только битые
  // KG15: запись в staging через junction родителя уходит наружу — отказ.
  const assertStagingSafe = (target) => {
    if (hasSymlinkComponent(stagingDir, path.dirname(path.resolve(target))))
      throw new Error('repair: staging-путь проходит через симлинк/junction: ' + target);
  };
  // 1) Предвалидация всех путей/staging/целей до мутаций —
  // integrity-core7.js validateRepairPlan (распил ради ≤600 строк).
  const { asarPaths, outsidePaths } = await validateRepairPlan(paths, manifest, stagingDir, appDir);
  // 2) Только битые: целый файл на месте не переписываем и не стейджим.
  const outsideTodo = [];
  for (const rel of outsidePaths) {
    const to = path.join(appDir, rel);
    const st = lstatSafe(to);
    const want = manifest.files[rel];
    if (
      !o.forceStage &&
      st &&
      st.isFile() &&
      !st.isSymbolicLink() &&
      st.size === want.size &&
      (await sha256FileRange(to)) === want.sha256
    ) {
      skipped.push(rel);
    } else {
      outsideTodo.push(rel);
    }
  }
  let asarTodo = asarPaths.slice();
  let containerTodo = paths.indexOf(ASAR_REL) !== -1;
  if (containerTodo && !asarPaths.length) {
    const to = path.join(appDir, ASAR_REL);
    const st = lstatSafe(to);
    const want = manifest.files[ASAR_REL];
    if (
      st &&
      st.isFile() &&
      !st.isSymbolicLink() &&
      st.size === want.size &&
      (await sha256FileRange(to)) === want.sha256
    ) {
      containerTodo = false;
      skipped.push(ASAR_REL);
    }
  }
  if (asarTodo.length && !containerTodo) {
    // Все заявленные записи уже целы внутри текущего asar — пересборка
    // контейнера не нужна.
    try {
      const idx = await readAsarIndex(path.join(appDir, ASAR_REL));
      const allGood = [];
      for (const rel of asarTodo) {
        const inner = rel.slice(ASAR_PREFIX.length);
        const entry = idx.entries.find((e) => e.path === inner);
        const want = manifest.files[rel];
        if (
          entry &&
          !entry.unpacked &&
          entry.size === want.size &&
          (await sha256FileRange(
            path.join(appDir, ASAR_REL),
            idx.dataStart + entry.offset,
            entry.size,
          )) === want.sha256
        ) {
          allGood.push(rel);
        }
      }
      if (allGood.length === asarTodo.length) {
        skipped.push(...asarTodo);
        asarTodo = [];
      }
    } catch (_e) {
      /* asar не читается — пересборка ниже честно упадёт/починит */ if (
        globalThis.__blitzNoteSwallowed
      )
        globalThis.__blitzNoteSwallowed(_e);
    }
  }
  // 3) Пересборка asar — только в staging, установка ещё не тронута.
  if (asarTodo.length || containerTodo) {
    const asarPath = path.join(appDir, ASAR_REL);
    // ПИНТЕГ-E2E230: app.asar удалён/заголовок бит — пересборка только
    // из докачанных записей; полноту докажет verifyStagedAsar ниже
    // (не все записи докачаны — честный отказ, установка не тронута).
    // Unpacked-объявления из ничего не восстановить — тогда отказ.
    let index = null;
    try {
      index = await readAsarIndex(asarPath);
    } catch (e) {
      const hasUnpacked = Object.keys(manifest.files).some((rel) =>
        rel.startsWith('resources/app.asar.unpacked/'),
      );
      if (hasUnpacked) throw e;
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    }
    const substitutions = new Map();
    for (const rel of asarTodo) {
      const inner = rel.slice(ASAR_PREFIX.length);
      const data = fs.readFileSync(path.join(stagingDir, rel));
      if (sha256Buffer(data) !== manifest.files[rel].sha256) {
        throw new Error('repair: staging-файл ' + rel + ' не совпал с манифестом');
      }
      substitutions.set(inner, data);
    }
    const entries = (index ? index.entries : []).map((e) => {
      if (substitutions.has(e.path)) {
        // KX05: unpacked живёт в app.asar.unpacked/ — подмена записью asar
        // сделала бы native packed и не починила реальный файл: честный отказ.
        if (e.unpacked)
          throw new Error('repair: unpacked-запись чинится через app.asar.unpacked/: ' + e.path);
        const data = substitutions.get(e.path);
        return { path: e.path, size: data.length, data, executable: e.executable };
      }
      return {
        path: e.path,
        size: e.size,
        unpacked: e.unpacked,
        executable: e.executable,
        sourcePath: asarPath,
        sourceOffset: index.dataStart + e.offset,
      };
    });
    // Пропавшие записи (кейс diagnostics.js): их нет в текущем asar,
    // добавляем из докачанных.
    for (const [inner, data] of substitutions) {
      if (!index || !index.entries.some((e) => e.path === inner)) {
        entries.push({ path: inner, size: data.length, data });
      }
    }
    const stagedAsar = path.join(stagingDir, 'apply', ASAR_REL);
    assertStagingSafe(stagedAsar); // KG15
    fs.mkdirSync(path.dirname(stagedAsar), { recursive: true });
    await writeAsar(stagedAsar, entries, { headerTemplate: index ? index.header : undefined });
    // Пересобранный asar целиком сверяется с манифестом до применения:
    // каждая запись — по хэшу, лишних/пропавших быть не должно.
    const verifyRoot = path.join(stagingDir, 'apply');
    const asarCheck = await verifyStagedAsar(verifyRoot, manifest);
    if (!asarCheck.ok) {
      throw new Error(
        'repair: пересобранный app.asar не сошёлся с манифестом (' +
          asarCheck.bad.map((b) => b.path).join(', ') +
          ')',
      );
    }
    staged.push({
      from: stagedAsar,
      to: asarPath,
      rel: ASAR_REL,
      sha256: await sha256FileRange(stagedAsar),
      size: fs.statSync(stagedAsar).size,
    });
  }
  // 4) Транзакция немедленных замен: журнал + бэкапы до первой
  // мутации, атомарная замена tmp+rename, проверка хэша после каждой,
  // откат всех уже применённых при любой ошибке после начала.
  const journalPath = path.join(stagingDir, 'repair-journal.json');
  const journal = {
    version: manifest.version || '',
    state: 'applying',
    startedAt: new Date().toISOString(),
    files: [],
  };
  const renamedFiles = [];
  const immediate = outsideTodo.filter((rel) => !isLockedClassPath(rel) && !o.forceStage);
  try {
    for (const rel of immediate) {
      const to = path.join(appDir, rel);
      if (hasSymlinkComponent(appDir, path.dirname(to))) {
        throw new Error('repair: путь установки проходит через симлинк/junction: ' + rel);
      }
      const st = lstatSafe(to);
      const backup = path.join(stagingDir, 'backup', rel);
      const record = { rel, to, backup: null, existed: !!st };
      if (st && st.isFile() && !st.isSymbolicLink()) {
        assertStagingSafe(backup); // KG15
        fs.mkdirSync(path.dirname(backup), { recursive: true });
        makeBackupSync(to, backup);
        record.backup = backup;
      }
      journal.files.push(record);
    }
    if (journal.files.length) {
      assertStagingSafe(journalPath);
      writeJournal(journalPath, journal);
    } // KG15
    for (const rel of outsideTodo) {
      const from = path.join(stagingDir, rel);
      const to = path.join(appDir, rel);
      const want = manifest.files[rel];
      const stageIt = () => {
        const stagedFile = path.join(stagingDir, 'apply', rel);
        assertStagingSafe(stagedFile); // KG15
        fs.mkdirSync(path.dirname(stagedFile), { recursive: true });
        const tmp = repairTmpPath(stagedFile);
        copyTmpExclusiveSync(from, tmp);
        fs.renameSync(tmp, stagedFile);
        staged.push({ from: stagedFile, to, rel, sha256: want.sha256, size: want.size });
      };
      if (isLockedClassPath(rel) || o.forceStage) {
        stageIt();
        continue;
      }
      let renamed = false;
      try {
        const data = fs.readFileSync(from);
        if (sha256Buffer(data) !== want.sha256) {
          throw new Error('repair: staging-файл ' + rel + ' не совпал с манифестом');
        }
        fs.mkdirSync(path.dirname(to), { recursive: true });
        const tmp = repairTmpPath(to);
        writeTmpExclusiveSync(tmp, data);
        fs.renameSync(tmp, to);
        renamed = true;
        renamedFiles.push(rel);
      } catch (e) {
        if (renamed) throw e;
        // Заблокирован / нет прав (Program Files) — staging + перезапуск.
        stageIt();
        continue;
      }
      // Проверка после ремонта: применённый файл обязан сходиться.
      if ((await sha256FileRange(to)) !== want.sha256) {
        throw new Error('repair: файл ' + rel + ' не сошёлся с манифестом после замены');
      }
      applied.push(rel);
    }
    // Повторная сверка staged-файлов: в план попадают только те, чей
    // хэш на диске равен манифесту (asar — свой пересобранный хэш).
    for (const f of staged) {
      const st = lstatSafe(f.from);
      if (!st || st.isSymbolicLink() || st.size !== f.size) {
        throw new Error('repair: staged-файл повреждён: ' + f.rel);
      }
      if ((await sha256FileRange(f.from)) !== f.sha256) {
        throw new Error('repair: staged-файл не совпал с хэшем плана: ' + f.rel);
      }
    }
  } catch (e) {
    rollbackJournalFiles(
      journal.files.filter((f) => renamedFiles.includes(f.rel)),
      {
        trusted: true,
      },
    );
    journal.state = 'rolled-back';
    journal.error = String((e && e.message) || e);
    try {
      writeJournal(journalPath, journal);
    } catch (_e2) {
      /* staging мог быть недоступен — исходная ошибка важнее */ if (
        globalThis.__blitzNoteSwallowed
      )
        globalThis.__blitzNoteSwallowed(_e2);
    }
    throw e;
  }
  const plan = {
    version: manifest.version || '',
    createdAt: new Date().toISOString(),
    files: staged,
    appliedNow: applied,
  };
  // ПMC4-230: финализация после успешных немедленных замен не
  // оставляет журнал applying: иначе следующий recover откатывает
  // уже проверенный ремонт. Сбой записи плана — журнал plan-failed
  // (не applying) и честный throw; сбой очистки старого плана при
  // пустом staged — best-effort, журнал committed решает.
  let planCleanupFailed = false;
  try {
    if (staged.length) {
      fs.mkdirSync(stagingDir, { recursive: true });
      const planPath = path.join(stagingDir, 'repair-plan.json');
      assertStagingSafe(planPath); // KG15
      const planTmp = repairTmpPath(planPath);
      writeTmpExclusiveSync(planTmp, JSON.stringify(plan, null, 2));
      fs.renameSync(planTmp, planPath);
    } else {
      // Staged не осталось — старый план не должен воскресать при старте.
      try {
        fs.rmSync(path.join(stagingDir, 'repair-plan.json'), { force: true });
      } catch (_e) {
        planCleanupFailed = true;
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      }
    }
  } catch (e) {
    journal.state = 'plan-failed';
    journal.applied = applied.slice();
    journal.staged = staged.map((f) => f.rel);
    journal.skipped = skipped.slice();
    journal.error = String((e && e.message) || e);
    try {
      assertStagingSafe(journalPath);
      writeJournal(journalPath, journal);
    } catch (_e2) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e2);
    }
    throw e;
  }
  journal.state = staged.length ? 'staged' : 'committed';
  journal.applied = applied.slice();
  journal.staged = staged.map((f) => f.rel);
  journal.skipped = skipped.slice();
  if (planCleanupFailed) journal.planCleanupFailed = true;
  // KG39: финальный журнал не записался — не ложный успех ремонта.
  assertStagingSafe(journalPath);
  writeJournal(journalPath, journal);
  // KG38: backup immediate живёт до коммита staged-части.
  if (!staged.length) {
    for (const f of journal.files) {
      if (!f.backup) continue;
      try {
        fs.rmSync(f.backup, { force: true });
      } catch (_e) {
        // ПMC4-230: уборка бэкапа после committed — best-effort.
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      }
    }
  }
  return { applied, staged, skipped, plan, journalPath, planCleanupFailed };
}

module.exports = {
  isLockedClassPath,
  writeJournal,
  rollbackJournalFiles,
  recoverRepairJournal,
  applyRepair,
};
