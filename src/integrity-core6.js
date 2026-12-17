// integrity-core6.js — манифест + staged-ремонт (распил порция 5 integrity.js, 2.3.0): дословно, API прежний (===).
let fs;
try {
  fs = require('original-fs');
} catch (_e) {
  fs = require('node:fs');
}
const path = require('node:path');
const Core2 = require('./integrity-core2.js');
const Core4 = require('./integrity-core4.js');
const { ASAR_REL, isSafeRelPath, isInsideDir, lstatSafe, hasSymlinkComponent } = Core2;
const { repairTmpPath, copyTmpExclusiveSync, makeBackupSync, pathEndsWithRel } = Core2;
const { sha256Buffer, sha256FileSync, foldRelPath, hasDuplicateJsonKeys } = Core2;
const { verifyStagedAsar, writeJournal, rollbackJournalFiles, recoverRepairJournal } = Core4;
const { checkManifestFreshness, KEY_FILES } = require('./integrity-core5.js'); /* DH0106D17-ZLN03 */
const { signManifest, verifyManifestSignature } = require('./integrity-core7.js'); // группа E: лимит строк
function buildManifest(version, shippedEntries, generatedAt, opts) {
  const o = opts || {};
  // CT35-230: манифест сам отклоняет небезопасные/дублирующиеся пути.
  if (!Array.isArray(shippedEntries) || !shippedEntries.length)
    throw new Error('манифест с пустым списком файлов');
  const files = Object.create(null);
  const seenFold = new Set();
  for (const e of shippedEntries) {
    // JU32-230: path/size/sha256 снимаются один раз: flip-getter не
    // подменяет проверенное значение хранимым.
    const ePath = e && e.path;
    const eSize = e && e.size;
    const eSha = e && e.sha256;
    if (!e || !isSafeRelPath(ePath)) throw new Error('манифест: небезопасный путь ' + ePath);
    if (seenFold.has(foldRelPath(ePath))) throw new Error('манифест: дублирующийся путь ' + ePath);
    seenFold.add(foldRelPath(ePath));
    if (!Number.isSafeInteger(eSize) || eSize < 0) throw new Error('манифест: размер ' + ePath); // ПDH1226D16-ZCN03 размер вне safe-integer — не точный факт
    if (typeof eSha !== 'string' || !/^[0-9a-f]{64}$/.test(eSha))
      throw new Error('манифест: sha256 ' + ePath);
    files[ePath] = { size: eSize, sha256: eSha };
  }
  // DH0106D17-ZLN03: частичный манифест не подписывается.
  const missingKey230 = KEY_FILES.filter((p) => !Object.hasOwn(files, p));
  if (missingKey230.length)
    throw new Error('манифест: нет ключевых файлов поставки: ' + missingKey230.join(', '));
  const manifest = {
    app: 'blitz-stats',
    kind: 'integrity-manifest',
    version: String(version || ''),
    // KA32-230: Date нормализуется в ISO-строку, не объект в манифесте.
    generatedAt:
      generatedAt instanceof Date
        ? generatedAt.toISOString()
        : generatedAt || new Date().toISOString(),
    files,
  };
  // Необязательные TUF-поля (формат не ломают: старые клиенты их
  // игнорируют, подпись покрывает их как часть байтов). sequence —
  // монотонный номер манифеста, expiresAt — срок, после которого
  // манифест нельзя принимать как свежий. По умолчанию НЕ ставятся:
  // срок у манифеста конкретной версии превратил бы старую, но целую
  // установку в вечно красную.
  // EQ09: невалидные sequence/expiresAt не исчезают молча.
  const oSequence = o.sequence;
  const oExpiresAt = o.expiresAt;
  if (oSequence != null) {
    if (!Number.isSafeInteger(oSequence) || oSequence < 0) throw new Error('манифест: sequence'); // ПDH1226D16-ZCN03
    manifest.sequence = oSequence;
  }
  if (oExpiresAt)
    manifest.expiresAt = oExpiresAt instanceof Date ? oExpiresAt.toISOString() : String(oExpiresAt);
  // EQ09: построенный манифест обязан проходить собственный
  // parseManifest (version/generatedAt/expiresAt) уже при сборке.
  parseManifest(serializeManifest(manifest));
  return manifest;
}
function serializeManifest(manifest) {
  return Buffer.from(JSON.stringify(manifest, null, 2) + '\n', 'utf8');
}
function parseManifest(bytes) {
  if (bytes == null) throw new Error('не манифест целостности Blitz Stats');
  let m;
  const text = Buffer.from(bytes).toString('utf8');
  // KA23-230: дубли ключей — не last-wins, лишние поля — не манифест.
  if (hasDuplicateJsonKeys(text)) throw new Error('манифест: дублирующиеся ключи');
  try {
    m = JSON.parse(text);
  } catch (e) {
    throw new Error('манифест целостности не JSON (' + (e?.message || 'ошибка разбора') + ')');
  }
  if (!m || m.app !== 'blitz-stats' || m.kind !== 'integrity-manifest') {
    throw new Error('не манифест целостности Blitz Stats');
  }
  for (const k of Object.keys(m)) {
    if (!['app', 'kind', 'version', 'generatedAt', 'files', 'sequence', 'expiresAt'].includes(k))
      throw new Error('манифест: лишнее поле ' + k);
  }
  if (
    typeof m.version !== 'string' ||
    !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/.test(
      m.version,
    )
  ) {
    // EQ09: semver prerelease
    throw new Error('манифест без версии');
  }
  if (!m.files || typeof m.files !== 'object' || Array.isArray(m.files)) {
    throw new Error('манифест без списка файлов');
  }
  if (!Object.keys(m.files).length) {
    // Пустой манифест с валидной подписью дал бы «всё цело» при
    // непроверенной установке: это не манифест, а дыра.
    throw new Error('манифест с пустым списком файлов');
  }
  if (m.sequence != null && (!Number.isSafeInteger(m.sequence) || m.sequence < 0)) {
    // ПDH1226D16-ZCN03
    throw new Error('манифест: sequence');
  }
  for (const field of ['generatedAt', 'expiresAt']) {
    if (m[field] == null) continue;
    // ПDK4-230 (DK15): дата манифеста — только ISO-строка; число 123
    // через String()+Date.parse раньше проходило как год 123.
    if (typeof m[field] !== 'string') throw new Error('манифест: ' + field);
    // CT36-230: несуществующая дата (2026-02-31) не откатывается Date.
    const v = m[field];
    // IO32-230: строгий ISO целиком — пробел вместо T и хвост-мусор
    // не проходят.
    const dm =
      /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2}))?$/.exec(
        v,
      );
    let valid = !!dm && !Number.isNaN(Date.parse(v));
    if (dm) {
      const y = +dm[1];
      const mo = +dm[2];
      const day = +dm[3];
      const leap = y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
      const dim = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
      valid =
        valid &&
        mo >= 1 &&
        mo <= 12 &&
        day >= 1 &&
        day <= dim[mo - 1] &&
        (dm[4] == null || (+dm[4] <= 23 && +dm[5] <= 59 && (dm[6] == null || +dm[6] <= 59))) &&
        !(
          dm[7] &&
          dm[7] !== 'Z' &&
          (+dm[7].slice(-2) > 59 ||
            +dm[7].slice(1, 3) * 60 + +dm[7].slice(-2) > (dm[7][0] === '+' ? 840 : 720))
        ); // П28KY28-LB класс: время манифеста только с зоной -12:00..+14:00
    }
    if (!valid) throw new Error('манифест: ' + field);
  }
  if (m.generatedAt && m.expiresAt && Date.parse(m.expiresAt) <= Date.parse(m.generatedAt)) {
    throw new Error('манифест: expiresAt не позже generatedAt');
  }
  const seenFold = new Set();
  for (const rel of Object.keys(m.files)) {
    // ПBM09: A.js/a.js в манифесте — коллизия на Windows FS.
    if (seenFold.has(foldRelPath(rel))) throw new Error('манифест: дублирующийся путь ' + rel);
    seenFold.add(foldRelPath(rel));
    const f = m.files[rel] || {};
    for (const k of Object.keys(f)) {
      if (k !== 'size' && k !== 'sha256') throw new Error('манифест: лишнее поле файла ' + rel);
    }
    if (!isSafeRelPath(rel)) throw new Error('манифест: небезопасный путь ' + rel);
    if (!Number.isSafeInteger(f.size) || f.size < 0) throw new Error('манифест: размер ' + rel); // ПDH1226D16-ZCN03
    if (!/^[0-9a-f]{64}$/.test(String(f.sha256 || ''))) {
      throw new Error('манифест: sha256 ' + rel);
    }
  }
  // DH0106D17-ZLN03: частичный манифест — не манифест; полнота после путей/форм.
  const missingKeyParse230 = KEY_FILES.filter((p) => !Object.hasOwn(m.files, p));
  if (missingKeyParse230.length)
    throw new Error('манифест: нет ключевых файлов поставки: ' + missingKeyParse230.join(', '));
  return m;
}
// Скан подготовленного ремонта при старте: план/staged в userData переживают
// перезапуск/отказ UAC, состояние в памяти — нет; без скана ремонт сиротел.
// ready — план текущей версии, staged на месте (кнопку вернуть, попытку не
// сжигать); stale — чужая версия, чистить; broken — битый/пуст, чистить;
// none — плана нет.
function scanStagedRepairPlan(stagingDir, appVersion) {
  if (typeof stagingDir !== 'string' || !stagingDir)
    return { state: 'broken', reason: 'не задан каталог staging' };
  const planPath = path.join(stagingDir, 'repair-plan.json');
  if (!fs.existsSync(planPath)) return { state: 'none' };
  // KL15-230: план-симлинк наружу staging — не ready.
  const planSt = lstatSafe(planPath);
  if (!planSt || !planSt.isFile() || planSt.isSymbolicLink())
    return { state: 'broken', reason: 'план восстановления — симлинк' };
  let plan;
  try {
    plan = JSON.parse(fs.readFileSync(planPath, 'utf8'));
  } catch (_e) {
    return { state: 'broken', reason: 'план восстановления не читается' };
  }
  if (!plan || !Array.isArray(plan.files) || !plan.files.length) {
    return { state: 'broken', reason: 'план восстановления пуст' };
  }
  // HI24-230: пустая версия плана/приложения — не ready (''==='' раньше
  // пропускало любой план), чужая непустая версия — stale.
  if (
    typeof plan.version !== 'string' ||
    !plan.version ||
    typeof appVersion !== 'string' ||
    !appVersion
  ) {
    return { state: 'broken', plan, reason: 'план восстановления без версии' };
  }
  if (plan.version !== appVersion) {
    return { state: 'stale', plan };
  }
  const applyRoot = path.resolve(stagingDir, 'apply');
  const seenScanRel = new Set();
  for (const f of plan.files) {
    const st = f && typeof f.from === 'string' ? lstatSafe(f.from) : null;
    if (!f || typeof f.to !== 'string' || !st || !st.isFile() || st.isSymbolicLink()) {
      return { state: 'broken', plan, reason: 'нет подготовленного файла восстановления' };
    }
    // HI24-230: ready только в границах staging/apply/<rel> и цели,
    // оканчивающейся <rel> (произвольный from/to — не готовый ремонт).
    if (
      !isSafeRelPath(f.rel) ||
      seenScanRel.has(foldRelPath(f.rel)) || // KL14: fold-дубль a.txt/A.txt
      path.resolve(f.from) !== path.join(applyRoot, f.rel) ||
      !pathEndsWithRel(f.to, f.rel) ||
      hasSymlinkComponent(applyRoot, path.dirname(path.resolve(f.from)))
    ) {
      return { state: 'broken', plan, reason: 'план восстановления вне границ staging' };
    }
    seenScanRel.add(foldRelPath(f.rel));
    // ПBM07: ready — только если staged реально совпал с планом по
    // размеру и хэшу, а не просто существует.
    if (
      !isSafeRelPath(f.rel) ||
      !Number.isSafeInteger(f.size) || // ПDH1226D16-ZCN03 sweep staged-план
      f.size < 0 ||
      st.size !== f.size ||
      !/^[0-9a-f]{64}$/.test(String(f.sha256 || '')) ||
      sha256FileSync(f.from) !== f.sha256
    ) {
      return { state: 'broken', plan, reason: 'подготовленный файл изменён после подготовки' };
    }
  }
  return { state: 'ready', plan };
}
// ПМ п.7: реверификация staged-ремонта ПЕРЕД UAC: план не подписан, доверяем
// манифесту — подпись, границы from/to, хэши staged (asar — по записям).
async function verifyStagedRepairPlan(stagingDir, opts) {
  const o = opts || {};
  // JU21-230: без appDir цель не сверяется с cwd процесса: план с
  // to=<cwd>/a.txt не становится «готовым» от места запуска.
  if (typeof stagingDir !== 'string' || !stagingDir)
    return { ok: false, state: 'broken', reason: 'не задан каталог staging' };
  if (typeof o.appDir !== 'string' || !o.appDir)
    return { ok: false, state: 'broken', reason: 'не задан каталог установки' };
  const scan = scanStagedRepairPlan(stagingDir, o.appVersion);
  if (scan.state !== 'ready')
    return { ok: false, state: scan.state, reason: scan.reason || 'план не готов' };
  const sig = verifyManifestSignature(o.manifestBytes, o.signatureB64, o.publicKeyPem);
  if (!sig.ok)
    return {
      ok: false,
      state: 'broken',
      reason: 'подпись манифеста не сходится (' + sig.reason + ')',
    };
  // KL01-230: объект манифеста сверяется с ПОДПИСАННЫМИ байтами:
  // подпись other.txt не легализует объект с a.txt перед UAC.
  let signedManifest;
  try {
    signedManifest = parseManifest(o.manifestBytes);
  } catch (_e) {
    return { ok: false, state: 'broken', reason: 'подписанный манифест не читается' };
  }
  const manifest = o.manifest || signedManifest;
  const sameManifest =
    manifest &&
    typeof manifest === 'object' &&
    String(manifest.version || '') === String(signedManifest.version || '') &&
    (manifest.sequence ?? null) === (signedManifest.sequence ?? null) &&
    (manifest.expiresAt ?? null) === (signedManifest.expiresAt ?? null) &&
    (manifest.generatedAt ?? null) === (signedManifest.generatedAt ?? null) && // DH1404D16-ZDV02 свежесть связана с подписанными байтами
    manifest.files &&
    typeof manifest.files === 'object' &&
    Object.keys(manifest.files).length === Object.keys(signedManifest.files).length &&
    Object.entries(signedManifest.files).every(([rel, f]) => {
      const g = manifest.files[rel];
      return g && g.size === f.size && g.sha256 === f.sha256;
    });
  if (!sameManifest)
    return { ok: false, state: 'broken', reason: 'манифест не совпал с подписанными байтами' };
  const freshness = checkManifestFreshness(signedManifest, o); // DH1404D16-ZDV02 свежесть по подписанному манифесту, не по объекту вызывающего
  if (!freshness.ok) {
    return {
      ok: false,
      state: 'broken',
      reason: 'манифест не свеж: ' + freshness.issues.join(', '),
    };
  }
  const applyRoot = path.resolve(stagingDir, 'apply');
  const appDir = path.resolve(o.appDir);
  const seenRel = new Set();
  const seenTo = new Set();
  for (const f of scan.plan.files) {
    if (seenRel.has(foldRelPath(f.rel))) {
      return { ok: false, state: 'broken', reason: 'план с дублирующимся файлом: ' + f.rel };
    }
    seenRel.add(foldRelPath(f.rel));
    const toKey =
      process.platform === 'win32' ? path.resolve(f.to).toLowerCase() : path.resolve(f.to);
    if (seenTo.has(toKey)) {
      return { ok: false, state: 'broken', reason: 'план с дублирующейся целью: ' + f.rel };
    }
    seenTo.add(toKey);
    // JU22-230: from — ровно staging/apply/<rel>, не любой файл внутри.
    const wantFrom = path.join(applyRoot, ...f.rel.split('/'));
    const sameFrom =
      process.platform === 'win32'
        ? path.resolve(f.from).toLowerCase() === wantFrom.toLowerCase()
        : path.resolve(f.from) === wantFrom;
    if (!sameFrom)
      return { ok: false, state: 'broken', reason: 'staged-файл не по адресу плана: ' + f.rel };
    if (!isSafeRelPath(f.rel) || !/^[0-9a-f]{64}$/.test(String(f.sha256 || ''))) {
      return {
        ok: false,
        state: 'broken',
        reason: 'план без rel/sha256 — ремонт надо подготовить заново',
      };
    }
    if (!isInsideDir(applyRoot, f.from))
      return { ok: false, state: 'broken', reason: 'staged-файл вне staging: ' + f.rel };
    if (hasSymlinkComponent(applyRoot, f.from)) {
      return { ok: false, state: 'broken', reason: 'staged-путь через симлинк: ' + f.rel };
    }
    // ПИНТЕГ-E2E230: проверяем и саму цель, не только родителя.
    if (hasSymlinkComponent(appDir, path.join(appDir, f.rel))) {
      return {
        ok: false,
        state: 'broken',
        reason: 'цель — симлинк/junction или через него: ' + f.rel,
      };
    }
    const wantTo = path.join(appDir, f.rel);
    const sameTo =
      process.platform === 'win32'
        ? path.resolve(f.to).toLowerCase() === wantTo.toLowerCase()
        : path.resolve(f.to) === wantTo;
    if (!sameTo)
      return { ok: false, state: 'broken', reason: 'цель вне каталога установки: ' + f.rel };
    let data;
    try {
      data = fs.readFileSync(f.from);
    } catch (_e) {
      return { ok: false, state: 'broken', reason: 'staged-файл не читается: ' + f.rel };
    }
    if (data.length !== f.size || sha256Buffer(data) !== f.sha256) {
      return {
        ok: false,
        state: 'broken',
        reason: 'staged-файл изменён после подготовки: ' + f.rel,
      };
    }
    if (f.rel !== ASAR_REL) {
      // KA25-230: манифест без files — broken, не throw.
      const want =
        manifest.files && typeof manifest.files === 'object' ? manifest.files[f.rel] : null;
      if (!want || want.sha256 !== f.sha256 || want.size !== f.size) {
        return {
          ok: false,
          state: 'broken',
          reason: 'staged-файл не совпал с манифестом: ' + f.rel,
        };
      }
    }
  }
  if (scan.plan.files.some((f) => f.rel === ASAR_REL)) {
    const asarCheck = await verifyStagedAsar(applyRoot, manifest);
    if (!asarCheck.ok)
      return {
        ok: false,
        state: 'broken',
        reason: 'пересобранный app.asar не сошёлся с манифестом',
      };
  }
  return { ok: true, state: 'ready', plan: scan.plan };
}
// Применение staged-плана (тот же код, что повышенный помощник на Windows).
// Транзакция: предвалидация staged до первой замены, журнал + бэкапы,
// атомарная замена tmp+rename, проверка хэша после, откат при ошибке.
function applyStagedPlan(plan, opts) {
  const o = opts || {};
  const files = (plan && plan.files) || [];
  // JU22-230: дубли rel/to отклоняются в предвалидации, до первой
  // замены: второй файл плана не перезаписывает первый молча.
  const seenPlanRel = new Set();
  const seenPlanTo = new Set();
  for (const f of files) {
    // ПРЕМОНТ230: границы плана — rel безопасен, sha256 обязателен,
    // from лежит в staging/apply/<rel>, to оканчивается <rel>
    // (при opts.appDir — ровно appDir/<rel>). Произвольная копия
    // from->to без хэша и границ запрещена.
    if (!f || !isSafeRelPath(f.rel) || !/^[0-9a-f]{64}$/.test(String(f.sha256 || ''))) {
      throw new Error('repair: план без rel/sha256: ' + ((f && f.rel) || (f && f.from) || '?'));
    }
    if (seenPlanRel.has(foldRelPath(f.rel)))
      throw new Error('repair: план с дублирующимся файлом: ' + f.rel);
    seenPlanRel.add(foldRelPath(f.rel));
    if (typeof f.to !== 'string' || !f.to) throw new Error('repair: план без цели: ' + f.rel);
    const planToKey =
      process.platform === 'win32' ? path.resolve(f.to).toLowerCase() : path.resolve(f.to);
    if (seenPlanTo.has(planToKey)) throw new Error('repair: план с дублирующейся целью: ' + f.rel);
    seenPlanTo.add(planToKey);
    // JU22-230: при stagingDir from — ровно staging/apply/<rel>,
    // не любой файл внутри apply/.
    let fromOk;
    if (o.stagingDir) {
      const wantFrom = path.join(path.resolve(o.stagingDir), 'apply', ...f.rel.split('/'));
      fromOk =
        typeof f.from === 'string' &&
        (process.platform === 'win32'
          ? path.resolve(f.from).toLowerCase() === wantFrom.toLowerCase()
          : path.resolve(f.from) === wantFrom);
    } else {
      // Без stagingDir план уже прошёл verifyStagedRepairPlan (там
      // from точный); здесь прежняя граница «внутри apply/» —
      // синтетический план отката ПИНТЕГ кладёт from плоско в apply/.
      fromOk = typeof f.from === 'string' && path.resolve(f.from).split(path.sep).includes('apply');
    }
    if (!fromOk) throw new Error('repair: staged-файл вне staging/apply: ' + f.rel);
    if (!pathEndsWithRel(f.to, f.rel)) {
      throw new Error('repair: цель вне каталога установки: ' + f.rel);
    }
    if (o.appDir && path.resolve(f.to) !== path.join(path.resolve(o.appDir), ...f.rel.split('/'))) {
      throw new Error('repair: цель вне каталога установки: ' + f.rel);
    }
    const st = lstatSafe(f.from);
    if (!st || !st.isFile() || st.isSymbolicLink()) {
      throw new Error('repair: staged-файл отсутствует или симлинк: ' + (f.rel || f.from));
    }
    if (sha256Buffer(fs.readFileSync(f.from)) !== f.sha256) {
      throw new Error('repair: staged-файл изменён после подготовки: ' + (f.rel || f.from));
    }
    const destSt = lstatSafe(f.to);
    if (destSt && destSt.isSymbolicLink()) {
      throw new Error('repair: цель замены — симлинк/junction: ' + (f.rel || f.to));
    }
    // ПBM06: junction родителя цели/источника уводит запись наружу
    // при формально верном appDir — проверяем всю цепочку.
    const relParts = f.rel.split('/');
    let appRoot = o.appDir ? path.resolve(o.appDir) : path.resolve(f.to);
    if (!o.appDir) for (let i = 0; i < relParts.length; i++) appRoot = path.dirname(appRoot);
    if (hasSymlinkComponent(appRoot, path.dirname(path.resolve(f.to)))) {
      throw new Error('repair: цель через симлинк/junction: ' + f.rel);
    }
    const applyRoot = o.stagingDir
      ? path.join(path.resolve(o.stagingDir), 'apply')
      : path.resolve(f.from).split(path.sep).slice(0, -relParts.length).join(path.sep) || path.sep;
    if (hasSymlinkComponent(applyRoot, path.dirname(path.resolve(f.from)))) {
      throw new Error('repair: staged-путь через симлинк: ' + f.rel);
    }
  }
  if (!files.length) return [];
  let journalPath = o.journalPath;
  if (!journalPath) {
    const parts = path.resolve(files[0].from).split(path.sep);
    const applyAt = parts.lastIndexOf('apply');
    journalPath =
      applyAt > 0
        ? path.join(parts.slice(0, applyAt).join(path.sep) || path.sep, 'repair-journal.json')
        : path.join(path.dirname(files[0].from), 'repair-journal.json');
  }
  // Прошлый ремонт оборвался посреди применения — сначала откат по
  // его журналу, потом новый план поверх известного состояния.
  const prevRecover = recoverRepairJournal(journalPath, {
    appDir:
      o.appDir ||
      (() => {
        let root = path.resolve(files[0].to);
        for (let i = 0; i < files[0].rel.split('/').length; i++) root = path.dirname(root);
        return root;
      })(),
  });
  // KX01: прошлый applying не откатился полностью — состояние установки
  // неизвестно, новый план поверх не применяем и журнал не затираем.
  if (prevRecover.state === 'applying' && !prevRecover.recovered) {
    throw new Error('repair: предыдущий ремонт не откатился полностью, новый план отклонён');
  }
  const journal = {
    version: (plan && plan.version) || '',
    state: 'applying',
    startedAt: new Date().toISOString(),
    files: files.map((f) => {
      const st = lstatSafe(f.to);
      return {
        rel: f.rel || '',
        to: f.to,
        backup: st && st.isFile() ? f.to + '.blitz-repair-bak' : null,
        existed: !!st,
      };
    }),
  };
  const done = [];
  try {
    for (const rec of journal.files) {
      if (rec.backup) makeBackupSync(rec.to, rec.backup);
    }
    writeJournal(journalPath, journal);
    for (const f of files) {
      fs.mkdirSync(path.dirname(f.to), { recursive: true });
      const tmp = repairTmpPath(f.to);
      copyTmpExclusiveSync(f.from, tmp);
      if (sha256Buffer(fs.readFileSync(tmp)) !== f.sha256) {
        fs.rmSync(tmp, { force: true });
        throw new Error('repair: копия staged-файла не совпала с хэшем: ' + (f.rel || f.to));
      }
      fs.renameSync(tmp, f.to);
      done.push(f.to);
      if (sha256Buffer(fs.readFileSync(f.to)) !== f.sha256) {
        throw new Error('repair: файл не сошёлся с хэшем после замены: ' + (f.rel || f.to));
      }
    }
  } catch (e) {
    rollbackJournalFiles(
      journal.files.filter((rec) => done.includes(rec.to)),
      { trusted: true },
    );
    // KL16-230: бэкапы недоделанных файлов после отката не остаются.
    for (const rec of journal.files) {
      if (!rec.backup) continue;
      try {
        fs.rmSync(rec.backup, { force: true });
      } catch (_e3) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e3);
      }
    }
    journal.state = 'rolled-back';
    journal.error = String((e && e.message) || e);
    try {
      writeJournal(journalPath, journal);
    } catch (_e2) {
      /* исходная ошибка важнее журнала */ if (globalThis.__blitzNoteSwallowed)
        globalThis.__blitzNoteSwallowed(_e2);
    }
    throw e;
  }
  // KX02: сначала journal committed, потом удаление бэкапов; ошибка записи
  // журнала — ошибка ремонта (бэкапы целы, откат возможен), не тихий успех.
  journal.state = 'committed';
  journal.applied = done.slice();
  writeJournal(journalPath, journal);
  for (const rec of journal.files) {
    if (!rec.backup) continue;
    try {
      fs.rmSync(rec.backup, { force: true });
    } catch (_e) {
      /* журнал уже committed: остаток бэкапа безвреден */ if (globalThis.__blitzNoteSwallowed)
        globalThis.__blitzNoteSwallowed(_e);
    }
  }
  return done;
}

module.exports = { buildManifest, serializeManifest, parseManifest, signManifest };
module.exports.verifyManifestSignature = verifyManifestSignature;
module.exports.scanStagedRepairPlan = scanStagedRepairPlan;
module.exports.verifyStagedRepairPlan = verifyStagedRepairPlan;
module.exports.applyStagedPlan = applyStagedPlan;
