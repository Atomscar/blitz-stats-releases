// integrity.js — целостность файлов приложения + целевое восстановление (2.2.7, пакет 6в).
// Чистый модуль без Electron: fs/crypto/zlib/http и инжектируемый fetchRange, поэтому
// тестируется в обычном node (tools/integrity.test.cjs). В main.js — только обвязка:
// таймеры, IPC, отчёты ассистенту, перезапуск.
//
// Что покрывает манифест (приказ пользователя: «все файлы до одного»): КАЖДЫЙ файл
// каталога установки (exe, dll, pak, locales/**, resources/**, icon.ico,
// refresh-taskbar-icon.ps1 и т.д.); КАЖДЫЙ файл внутри resources/app.asar по отдельности
// (путь вида resources/app.asar/main.js), чтобы повреждённый diagnostics.js назывался
// поименно, а не «app.asar не сошёлся»; сам resources/app.asar как файл (ловит порчу
// заголовка/паддинга, которую пофайловая проверка записей не видит). Единственные файлы
// установки вне манифеста — сам манифест и его подпись (их подлинность даёт
// Ed25519-подпись: правка любого из них роняет проверку) и Uninstall.exe (его пишет NSIS
// уже при установке, хэш до установки не существует в принципе). Кэш, store/настройки,
// логи и пользовательские файлы живут в userData, а не в каталоге установки, и в
// манифест не входят — ложных тревог нет.
//
// Подпись: тот же Ed25519-механизм канала обновлений (приватный ключ — только секрет CI
// BLITZ_CHANNEL_SIGNING_KEY, публичный вшит в main.js). Встроенный в код хэш манифеста НЕ
// выбран: манифест генерируется после финальной упаковки (минификация, fuses в exe), а
// код, куда встраивать хэш, сам лежит в asar и хэшируется манифестом — круговая
// зависимость. Ed25519 круга не создаёт и заодно позволяет чинить файлы по манифесту,
// которому можно верить.
//
// Честно о границах: это защита от поломок, битых обновлений и случайной порчи, а не от
// владельца ПК (он может заменить и приложение, и манифест, и публичный ключ в exe).

// В Electron обычный fs перехватывает пути *.asar (читает архив как
// каталог): хэширование самого app.asar и его записей по срезам через
// него невозможно. original-fs — настоящий fs без перехвата; в обычном
// node его нет, там работает node:fs.
let fs;
try {
  fs = require('original-fs');
} catch (_e) {
  fs = require('node:fs');
}
const path = require('node:path');
const crypto = require('node:crypto');

// Распил порций 1+4+5+6 (2.3.0): фундамент — integrity-core2.js, проверка установки —
// integrity-core5.js, манифест/staged-ремонт — integrity-core6.js, отчёт — integrity-core7.js, всё дословно; API прежний.
const Core2 = require('./integrity-core2.js');
const { ASAR_REL, ASAR_PREFIX, isAsarEntryPath, isSafeRelPath, isInsideDir } = Core2;
const { lstatSafe, sha256Buffer, sha256FileRange, parseAsarHeader, flattenAsarHeader } = Core2;
const { readAsarIndex, writeAsar, foldRelPath } = Core2;
const Core5 = require('./integrity-core5.js');
const { MANIFEST_REL, MANIFEST_SIG_REL, MANIFEST_EXEMPT, KEY_FILES } = Core5;
const { checkManifestFreshness, verifyInstall, integrityDetail } = Core5;
// ---------- Манифест: сборка, подпись, валидация ----------
function walkInstallDir(appDir) {
  const out = [];
  const walk = (dir, prefix) => {
    let names;
    try {
      names = fs.readdirSync(dir).sort();
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      // DH0106D17-ZLN15: недоступный каталог — видимый маркер extra,
      // а не молчаливая пустота.
      out.push((prefix ? prefix + '/' : '') + '.blitz-unreadable-dir');
      return;
    }
    for (const name of names) {
      const full = path.join(dir, name);
      const rel = prefix ? prefix + '/' + name : name;
      let st;
      try {
        st = fs.lstatSync(full);
      } catch (_e) {
        out.push(rel + '.blitz-unreadable'); /* DH0106D17-ZLN15 */
        continue;
      }
      if (st.isDirectory() && !st.isSymbolicLink()) walk(full, rel);
      // (junction на Windows lstat может показать и каталогом, и
      // симлинком одновременно — за ним не ходим никогда.)
      // Симлинки/junction и прочее не-файлы тоже перечисляются (не
      // следуя за ними): extra-скан обязан называть их лишними, а не
      // делать невидимыми. В поставке их быть не должно.
      else out.push(rel);
    }
  };
  walk(appDir, '');
  return out;
}
// Собирает ВСЕ поставляемые файлы: каталог установки целиком плюс
// каждая упакованная запись asar. extraFiles — файлы, которые NSIS
// докладывает в каталог установки не из win-unpacked
// ([{src: абсолютный путь, dest: 'icon.ico'}]).
async function collectShippedFiles(appDir, extraFiles) {
  // FD19: отсутствующий каталог установки — ошибка сборки, а не
  // пустой манифест «всё цело» из нуля файлов.
  let appStat = null;
  try {
    appStat = fs.lstatSync(appDir);
  } catch {
    appStat = null;
  }
  if (!appStat || !appStat.isDirectory() || appStat.isSymbolicLink())
    throw new Error('манифест: каталог установки не найден: ' + appDir);
  const entries = [];
  const seen = new Set();
  const seenFold = new Set();
  const addFile = async (rel, fullPath, isExtra) => {
    // HI15-230: extra dest, уже виденный walk'ом, — коллизия поставки,
    // а не тихая подмена содержимого манифеста другим файлом.
    if (seen.has(rel)) {
      if (isExtra) throw new Error('манифест: extra-файл дублирует поставленный путь ' + rel);
      return;
    }
    // IO28-230: extra dest в exempt-путь — коллизия поставки, не
    // тихий пропуск (сборка думала бы, что файл доложен).
    if (MANIFEST_EXEMPT.indexOf(rel) !== -1) {
      if (isExtra) throw new Error('манифест: extra-файл дублирует exempt-путь ' + rel);
      return;
    }
    if (isExtra && MANIFEST_EXEMPT.some((e) => foldRelPath(e) === foldRelPath(rel)))
      throw new Error('манифест: extra-файл дублирует exempt-путь ' + rel);
    if (seenFold.has(foldRelPath(rel)))
      throw new Error('манифест: дублирующийся путь поставки (регистр) ' + rel);
    if (!isSafeRelPath(rel)) throw new Error('манифест: небезопасный путь поставки ' + rel);
    const lst = fs.lstatSync(fullPath);
    if (lst.isSymbolicLink() || !lst.isFile()) {
      // Симлинк/junction в поставке хэшировался бы по цели и уехал бы
      // пользователям как обычный файл: сборка падает честно.
      throw new Error('манифест: в поставке не обычный файл (симлинк?): ' + rel);
    }
    seen.add(rel);
    seenFold.add(foldRelPath(rel));
    const st = lst;
    entries.push({
      path: rel,
      size: st.size,
      sha256: await sha256FileRange(fullPath),
      source: { type: 'file', fullPath },
    });
  };
  const exemptTop = MANIFEST_EXEMPT.filter((e) =>
    e.startsWith('.blitz-'),
  ); /* DH2026D16-ZIG03 маркеры установщика не поставляются */
  const scanDirs = (dir, prefix) => {
    /* DH2026D16-ZIG02 пустой каталог в поставке — отказ генератора */
    const names = fs.readdirSync(dir);
    if (prefix && names.length === 0)
      throw new Error('манифест: пустой каталог в поставке: ' + prefix);
    for (const name of names) {
      if (!prefix && exemptTop.includes(name)) continue;
      const full = path.join(dir, name);
      const st = fs.lstatSync(full);
      if (st.isDirectory() && !st.isSymbolicLink())
        scanDirs(full, prefix ? prefix + '/' + name : name);
    }
  };
  scanDirs(appDir, '');
  for (const rel of walkInstallDir(appDir)) {
    if (exemptTop.some((e) => rel === e || rel.startsWith(e + '/'))) continue; /* DH2026D16-ZIG03 */
    await addFile(rel, path.join(appDir, rel));
  }
  for (const extra of extraFiles || []) {
    await addFile(extra.dest, extra.src, true);
  }
  const asarPath = path.join(appDir, ASAR_REL);
  if (fs.existsSync(asarPath)) {
    const index = await readAsarIndex(asarPath);
    for (const e of index.entries) {
      if (e.unpacked) {
        // ПAP-230: unpacked-запись обязана существовать файлом в
        // app.asar.unpacked и попасть в манифест: отсутствующий
        // native-модуль не должен давать зелёную проверку.
        const rel = 'resources/app.asar.unpacked/' + e.path;
        // EQ13: размер сверяется с заголовком asar всегда, даже если
        // walk уже видел файл: seen не отменяет контроль расхождения.
        const full = path.join(appDir, rel);
        const st = lstatSafe(full);
        if (!st?.isFile() || st.isSymbolicLink() || st.size !== e.size) {
          throw new Error('манифест: unpacked-файл отсутствует или изменён: ' + rel);
        }
        if (!seen.has(rel)) await addFile(rel, full);
        continue;
      }
      const rel = ASAR_PREFIX + e.path;
      if (seen.has(rel)) continue;
      if (seenFold.has(foldRelPath(rel)))
        throw new Error('манифест: дублирующийся путь поставки (регистр) ' + rel);
      seen.add(rel);
      seenFold.add(foldRelPath(rel));
      entries.push({
        path: rel,
        size: e.size,
        sha256: await sha256FileRange(asarPath, index.dataStart + e.offset, e.size),
        source: { type: 'asar', asarPath, entry: e, dataStart: index.dataStart },
      });
    }
  }
  // DH0106D17-ZLN03: поставка без ключевых файлов — не манифест.
  const havePaths = new Set(entries.map((e) => e.path));
  const missingKey = KEY_FILES.filter((p) => !havePaths.has(p));
  if (missingKey.length)
    throw new Error('манифест: в поставке нет ключевых файлов: ' + missingKey.join(', '));
  entries.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return entries;
}
// Распил порция 5 (2.3.0): манифест/staged-ремонт — в integrity-core6.js дословно, API прежний.
const Core6 = require('./integrity-core6.js');
const { buildManifest, serializeManifest, parseManifest, signManifest } = Core6;
const { verifyManifestSignature, scanStagedRepairPlan, verifyStagedRepairPlan } = Core6;
const { applyStagedPlan } = Core6;
const Core4 = require('./integrity-core4.js');
const { crc32, writeRepairZip, parseZipCentralDirectory, parseZipEntries } = Core4;
const { defaultFetchRange, downloadRepairFiles, applyRepair, verifyStagedAsar } = Core4;
const { isLockedClassPath, recoverRepairJournal } = Core4;
function psQuote(s) {
  return "'" + String(s).replace(/'/g, "''") + "'";
}
// PowerShell-помощник применения при перезапуске: ждёт выхода
// приложения, повторно сверяет SHA-256 staged-файлов (TOCTOU между
// подготовкой и UAC), отказывает симлинкам/junction (ReparsePoint),
// копирует через временный файл в том же каталоге + Move-Item
// (атомарная замена на том же томе), держит бэкапы и журнал до конца
// и откатывает уже заменённые при ошибке, проверяет хэш после
// замены, чистит staging и запускает приложение обратно без
// повышения (через explorer.exe).
function buildSwapScript(plan, opts) {
  const o = opts || {};
  const pid = Number(o.pid);
  // HI25-230: заданный, но невалидный pid ('banana', 1.5, -5, true) —
  // скрипт честно отказывается копировать поверх, возможно, живого
  // приложения (exit 1 до любого Copy-Item), staging сохраняется.
  // pid отсутствует/0 — прежняя семантика «ждать некого» (юнит-тесты).
  const pidProvided = o.pid !== undefined && o.pid !== null && o.pid !== '' && o.pid !== 0;
  // KA28-230: pid — реальный Windows PID, не 1e21 в скрипт.
  const pidValid =
    (typeof o.pid === 'number' || typeof o.pid === 'string') &&
    Number.isInteger(pid) &&
    pid > 0 &&
    pid <= 4194304;
  // ПРЕМОНТ230: рекурсивное удаление staging в повышенном скрипте —
  // только если все staged-файлы реально лежат внутри этого stagingDir
  // (произвольный C:\Users\...\Documents не удаляется).
  // ПBM03/BM04: доверие staging считается по разрешённым сегментам:
  // '..' не прячется за префиксом, корень диска не staging, а каждый
  // from обязан быть ровно staging/apply/<rel>.
  const winResolve = (p) => {
    const parts = String(p || '')
      .replace(/\//g, '\\')
      .split('\\')
      .filter((seg) => seg !== '');
    const out = [];
    for (const seg of parts) {
      if (seg === '.') continue;
      if (seg === '..') {
        if (out.length > 1) out.pop();
        else return null;
        continue;
      }
      out.push(seg.toLowerCase());
    }
    return out;
  };
  const stagingParts = o.stagingDir ? winResolve(o.stagingDir) : null;
  // Рекурсивное удаление в UAC — только настоящий repair-staging
  // (userData/repair-staging, main repairStagingDir): произвольный
  // глубокий каталог (C:\Users\...\Documents с apply внутри) и
  // C:\repair-staging у корня диска доверенными не являются.
  // KA28-230: относительный staging/from рекурсивно не удаляем —
  // только абсолютный Windows-путь (диск или UNC).
  const isAbsWin = (v) =>
    /^[a-zA-Z]:[\\/]/.test(String(v || '')) || /^\\\\[^\\]+\\[^\\]+/.test(String(v || ''));
  const stagingTrusted =
    isAbsWin(o.stagingDir) &&
    !!stagingParts &&
    stagingParts.length >= 3 &&
    stagingParts[stagingParts.length - 1] === 'repair-staging' &&
    ((plan && plan.files) || []).length > 0 &&
    ((plan && plan.files) || []).every((f) => {
      if (!f || !isSafeRelPath(f.rel) || !isAbsWin(f.from)) return false;
      const fromParts = winResolve(f.from);
      const want = stagingParts.concat(['apply'], f.rel.toLowerCase().split('/'));
      return (
        !!fromParts &&
        fromParts.length === want.length &&
        fromParts.every((seg, i) => seg === want[i])
      );
    });
  const lines = ['$ErrorActionPreference = "Stop"'];
  if (pidProvided && !pidValid) {
    lines.push('# repair: invalid pidToWait, refusing to copy over a possibly running app');
    lines.push('exit 1');
  }
  if (pidValid) {
    lines.push('$pidToWait = ' + pid);
    lines.push(
      'for ($i = 0; $i -lt 120; $i++) { if (-not (Get-Process -Id $pidToWait -ErrorAction SilentlyContinue)) { break }; Start-Sleep -Milliseconds 500 }',
    );
    // Приложение так и не вышло за 60 с: НЕ копируем поверх работающего
    // exe (микс версий + смерть на первом залоченном файле). Staging и
    // план остаются — при следующем запуске кнопка применения вернётся.
    lines.push('if (Get-Process -Id $pidToWait -ErrorAction SilentlyContinue) { exit 1 }');
  }
  // pid=0/мусор: ждать некого (0 — System-процесс, он не выйдет
  // никогда); блока ожидания в скрипте просто нет.
  lines.push('$done = @()');
  lines.push('try {');
  // HI22-230: tmp/bak известны при генерации — журнал пишется полными
  // записями {rel,to,backup,existed}, recoverRepairJournal откатывает
  // оборванный swap по ним, а не гадает по одним rel.
  const swapNames = new Map();
  for (const f of (plan && plan.files) || []) {
    if (f && typeof f.to === 'string') {
      swapNames.set(f, {
        tmp: f.to + '.blitz-repair-tmp-' + crypto.randomBytes(8).toString('hex'),
        bak: f.to + '.blitz-repair-bak-' + crypto.randomBytes(8).toString('hex'),
      });
    }
  }
  if (stagingTrusted) {
    const records = ((plan && plan.files) || [])
      .map(
        (f) =>
          '@{ rel = ' +
          psQuote(f.rel || '') +
          '; to = ' +
          psQuote(f.to || '') +
          '; backup = ' +
          psQuote(swapNames.get(f) ? swapNames.get(f).bak : '') +
          '; existed = [bool](Test-Path -LiteralPath ' +
          psQuote(f.to || '') +
          ') }',
      )
      .join(', ');
    lines.push(
      "  @{ state = 'applying'; files = @(" +
        records +
        ') } | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath ' +
        psQuote(path.join(o.stagingDir, 'repair-journal.json')) +
        ' -ErrorAction SilentlyContinue',
    );
  }
  for (const f of (plan && plan.files) || []) {
    // ПBM05: rel+sha256 обязательны — повышенный скрипт не копирует
    // произвольный файл без границы цели и хэша.
    if (
      !f ||
      !isSafeRelPath(f.rel) ||
      !/^[0-9a-f]{64}$/i.test(String(f.sha256 || '')) ||
      typeof f.from !== 'string' ||
      !f.from ||
      typeof f.to !== 'string' ||
      !f.to
    ) {
      throw new Error('repair: план без rel/sha256: ' + ((f && f.rel) || (f && f.from) || '?'));
    }
    // ПРЕМОНТ230: цель обязана оканчиваться rel из плана (windows-пути
    // проверяются строково, скрипт строится и на Linux в тестах).
    {
      const toNorm = String(f.to || '')
        .replace(/\\/g, '/')
        .toLowerCase();
      if (!toNorm.endsWith('/' + f.rel.toLowerCase())) {
        throw new Error('repair: цель вне каталога установки: ' + f.rel);
      }
    }
    // Непредсказуемые tmp/bak: симлинк по известному имени повышенный
    // скрипт не перезапишет (те же имена, что в журнале выше).
    const names = swapNames.get(f) || {
      tmp: f.to + '.blitz-repair-tmp-' + crypto.randomBytes(8).toString('hex'),
      bak: f.to + '.blitz-repair-bak-' + crypto.randomBytes(8).toString('hex'),
    };
    const tmp = names.tmp;
    const bak = names.bak;
    lines.push(
      '  New-Item -ItemType Directory -Force -LiteralPath ' +
        psQuote(path.dirname(f.to)) +
        ' | Out-Null', // EQ11: [ ] в пути — не wildcard
    );
    lines.push(
      '  $srcItem = Get-Item -Force -LiteralPath ' +
        psQuote(f.from) +
        '; if ($srcItem.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw ' +
        psQuote('staged-файл — симлинк/junction: ' + (f.rel || f.from)) +
        ' }',
    );
    lines.push(
      '  $dstItem = Get-Item -Force -LiteralPath ' +
        psQuote(f.to) +
        ' -ErrorAction SilentlyContinue; if ($dstItem -and ($dstItem.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw ' +
        psQuote('цель замены — симлинк/junction: ' + (f.rel || f.to)) +
        ' }',
    );
    // ПИНТЕГ-E2E230: родительские junction внутри каталога установки
    // уводят повышенную запись наружу при чистой самой цели.
    const relParts = f.rel.split('/');
    if (relParts.length > 1) {
      const sep = String(f.to).includes('\\') ? '\\' : '/';
      const rootSegs = String(f.to).split(/[\\/]/).slice(0, -relParts.length);
      const parents = relParts
        .slice(0, -1)
        .map((_seg, i) => rootSegs.concat(relParts.slice(0, i + 1)).join(sep));
      lines.push(
        '  foreach ($par in @(' +
          parents.map(psQuote).join(', ') +
          ')) { $parItem = Get-Item -Force -LiteralPath $par -ErrorAction SilentlyContinue; ' +
          'if ($parItem -and ($parItem.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw ' +
          psQuote('путь цели через симлинк/junction: ' + f.rel) +
          ' } }',
      );
    }
    if (f.sha256) {
      lines.push(
        '  if ((Get-FileHash -Algorithm SHA256 -LiteralPath ' +
          psQuote(f.from) +
          ').Hash -ne ' +
          psQuote(f.sha256) +
          ') { throw ' +
          psQuote('staged-файл изменён после подготовки: ' + (f.rel || f.from)) +
          ' }',
      );
    }
    lines.push(
      '  Copy-Item -Force -LiteralPath ' + psQuote(f.from) + ' -Destination ' + psQuote(tmp),
    );
    if (f.sha256) {
      lines.push(
        '  if ((Get-FileHash -Algorithm SHA256 -LiteralPath ' +
          psQuote(tmp) +
          ').Hash -ne ' +
          psQuote(f.sha256) +
          ') { throw ' +
          psQuote('копия staged-файла не совпала с хэшем: ' + (f.rel || f.to)) +
          ' }',
      );
    }
    lines.push('  $existed = Test-Path -LiteralPath ' + psQuote(f.to));
    lines.push(
      '  if ($existed) { Copy-Item -Force -LiteralPath ' +
        psQuote(f.to) +
        ' -Destination ' +
        psQuote(bak) +
        ' }',
    );
    lines.push(
      '  Move-Item -Force -LiteralPath ' + psQuote(tmp) + ' -Destination ' + psQuote(f.to),
    );
    lines.push(
      '  $done += @{ To = ' + psQuote(f.to) + '; Bak = ' + psQuote(bak) + '; Existed = $existed }',
    );
    if (f.sha256) {
      lines.push(
        '  if ((Get-FileHash -Algorithm SHA256 -LiteralPath ' +
          psQuote(f.to) +
          ').Hash -ne ' +
          psQuote(f.sha256) +
          ') { throw ' +
          psQuote('файл не сошёлся с хэшем после замены: ' + (f.rel || f.to)) +
          ' }',
      );
    }
  }
  lines.push(
    '  foreach ($d in $done) { Remove-Item -Force -LiteralPath $d.Bak -ErrorAction SilentlyContinue }',
  );
  if (stagingTrusted) {
    lines.push(
      '  Remove-Item -Recurse -Force -LiteralPath ' +
        psQuote(o.stagingDir) +
        ' -ErrorAction SilentlyContinue',
    );
  }
  lines.push('} catch {');
  // Откат уже заменённых из бэкапов; staging не чистим (план
  // восстановится при запуске, применение можно повторить).
  lines.push('  if ($done.Count -gt 1) { [array]::Reverse($done) }');
  lines.push(
    '  foreach ($d in $done) { try { if ($d.Existed) { Move-Item -Force -LiteralPath $d.Bak -Destination $d.To } else { Remove-Item -Force -LiteralPath $d.To -ErrorAction SilentlyContinue } } catch { <# откат best-effort: исходная ошибка важнее #> } }',
  );
  if (stagingTrusted) {
    lines.push(
      '  try { Set-Content -LiteralPath ' +
        psQuote(path.join(o.stagingDir, 'repair-result.txt')) +
        ' -Value $_.Exception.Message } catch { <# запись результата best-effort #> }',
    );
  }
  lines.push('} finally {');
  if (o.exePath) {
    lines.push('  Start-Process explorer.exe -ArgumentList ' + psQuote(o.exePath));
  }
  lines.push('}');
  return lines.join('\r\n') + '\r\n';
}
// Распил порция 6 (2.3.0): текст отчёта о ремонте — в integrity-core7.js дословно, API прежний.
const Core7 = require('./integrity-core7.js');
const { repairReportText } = Core7;

module.exports = {
  MANIFEST_REL,
  MANIFEST_SIG_REL,
  ASAR_REL,
  ASAR_PREFIX,
  // Копии на каждое чтение: мутация снаружи не трогает verifyInstall.
  get MANIFEST_EXEMPT() {
    return MANIFEST_EXEMPT.slice();
  },
  get KEY_FILES() {
    return KEY_FILES.slice();
  },
  isSafeRelPath,
  isAsarEntryPath,
  isLockedClassPath,
  sha256Buffer,
  sha256FileRange,
  parseAsarHeader,
  flattenAsarHeader,
  readAsarIndex,
  writeAsar,
  walkInstallDir,
  collectShippedFiles,
  buildManifest,
  serializeManifest,
  parseManifest,
  signManifest,
  verifyManifestSignature,
  checkManifestFreshness,
  isInsideDir,
  verifyInstall,
  integrityDetail,
  crc32,
  writeRepairZip,
  parseZipCentralDirectory,
  parseZipEntries,
  defaultFetchRange,
  downloadRepairFiles,
  applyRepair,
  verifyStagedAsar,
  scanStagedRepairPlan,
  verifyStagedRepairPlan,
  applyStagedPlan,
  recoverRepairJournal,
  buildSwapScript,
  repairReportText,
};
