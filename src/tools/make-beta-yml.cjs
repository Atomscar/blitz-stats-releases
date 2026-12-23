// Генерация beta.yml из latest.yml релиза (п.64). Бета-версия обязана
// быть prerelease (x.y.z-beta.N): иначе beta-канал раздаст stable и
// sticky-логика клиента потеряет смысл. Подпись — sign-latest-yml.js
// тем же секретом, что latest.yml. Канал в прод переключает только
// workflow beta-channel.yml вручную владельцем/релизом.
//
// CW01/CW21-230: beta поддерживается end-to-end (установщик принимает
// prerelease, VIProductVersion — из числового ядра; make-latest/sign/
// verify принимают semver с prerelease). Здесь: строгий semver без
// leading-zero, дубли ключей latest.yml запрещены, url/path обязаны
// указывать на stable-ассет той же версии, beta обязана быть новее
// stable, releaseDate обновляется (beta.yml подписывается как канал).
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const SEMVER_RE =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:alpha|beta|rc)\.(0|[1-9]\d*)))?$/;
function parseSemver(v) {
  const m = SEMVER_RE.exec(String(v || ''));
  if (!m) return null;
  const core = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (core.some((n) => n > 65535)) return null;
  if (m[5] != null && Number(m[5]) > 65535) return null; // ПDH0246D16-TX02 кап prerelease установщика
  return { core, pre: m[4] ? m[4].split('.') : null, raw: String(v) };
}
function compareSemver(a, b) {
  for (let i = 0; i < 3; i++) if (a.core[i] !== b.core[i]) return a.core[i] - b.core[i];
  if (!a.pre && !b.pre) return 0;
  if (!a.pre) return 1;
  if (!b.pre) return -1;
  for (let i = 0; i < Math.max(a.pre.length, b.pre.length); i++) {
    if (a.pre[i] === undefined) return -1;
    if (b.pre[i] === undefined) return 1;
    const an = /^\d+$/.test(a.pre[i]);
    const bn = /^\d+$/.test(b.pre[i]);
    if (an && bn && Number(a.pre[i]) !== Number(b.pre[i]))
      return Number(a.pre[i]) - Number(b.pre[i]);
    if (an !== bn) return an ? -1 : 1;
    if (a.pre[i] !== b.pre[i]) return a.pre[i] < b.pre[i] ? -1 : 1;
  }
  return 0;
}

/* DH1146D16-ZCC02 версия внутри PE: все языковые записи RT_VERSION,
   ProductVersion несёт полную beta-версию, FileVersion — ядро/полную. */
// Ф56P: ключ ресурса — VS_VERSION_INFO (Electron/Chromium и resedit
// electron-builder 26 пишут именно так) или VS_VERSIONINFO (прежняя
// форма); обе — честные формы одного VS_VERSIONINFO-ресурса. Ключ
// обязан стоять на своём месте структуры (offset 6, после
// wLength/wValueLength/wType): подстрока где угодно не доказательство,
// прежний includes('VS_VERSIONINFO') реальный Electron exe отвергал.
function hasVersionInfoKey(versionData) {
  if (!Buffer.isBuffer(versionData) || versionData.length < 6) return false;
  const keyAt6 = (key) => {
    const kb = Buffer.from(key + '\0', 'utf16le');
    return versionData.length >= 6 + kb.length && versionData.subarray(6, 6 + kb.length).equals(kb);
  };
  return keyAt6('VS_VERSION_INFO') || keyAt6('VS_VERSIONINFO');
}

function peVersionInfoZCC(buf) {
  try {
    if (!Buffer.isBuffer(buf) || buf.length < 0x40 || buf[0] !== 0x4d || buf[1] !== 0x5a)
      return null;
    const peOff = buf.readUInt32LE(0x3c);
    if (peOff < 0x40 || peOff + 24 > buf.length) return null;
    const numSections = buf.readUInt16LE(peOff + 6);
    const optSize = buf.readUInt16LE(peOff + 20);
    const opt = peOff + 24;
    const magic = buf.readUInt16LE(opt);
    const dataDir = opt + (magic === 0x20b ? 112 : 96);
    const rsrcRva = buf.readUInt32LE(dataDir + 16);
    const rsrcSize = buf.readUInt32LE(dataDir + 20);
    if (!rsrcRva || !rsrcSize) return null;
    const sections = [];
    for (let i = 0; i < numSections; i++) {
      const so = opt + optSize + i * 40;
      sections.push({
        vsize: buf.readUInt32LE(so + 8),
        vaddr: buf.readUInt32LE(so + 12),
        rawSize: buf.readUInt32LE(so + 16),
        rawPtr: buf.readUInt32LE(so + 20),
      });
    }
    const rvaToOff = (rva) => {
      for (const sec of sections) {
        const span = Math.max(sec.vsize, sec.rawSize);
        if (rva >= sec.vaddr && rva < sec.vaddr + span) return sec.rawPtr + (rva - sec.vaddr);
      }
      return null;
    };
    const rsrcOff = rvaToOff(rsrcRva);
    if (rsrcOff == null) return null;
    const entries = (dirOff) => {
      const named = buf.readUInt16LE(dirOff + 12);
      const ids = buf.readUInt16LE(dirOff + 14);
      const out = [];
      for (let i = 0; i < named + ids; i++) {
        const e = dirOff + 16 + i * 8;
        out.push({ name: buf.readUInt32LE(e), off: buf.readUInt32LE(e + 4) });
      }
      return out;
    };
    const versionEntries = [];
    for (const type of entries(rsrcOff)) {
      if (type.name !== 16 || !(type.off & 0x80000000)) continue;
      for (const name of entries(rsrcOff + (type.off & 0x7fffffff))) {
        if (!(name.off & 0x80000000)) continue;
        for (const lang of entries(rsrcOff + (name.off & 0x7fffffff))) {
          if (lang.off & 0x80000000) continue;
          const de = rsrcOff + lang.off;
          const off = rvaToOff(buf.readUInt32LE(de));
          const size = buf.readUInt32LE(de + 4);
          if (off != null && size > 0 && off + size <= buf.length)
            versionEntries.push(buf.subarray(off, off + size));
        }
      }
    }
    if (!versionEntries.length) return null;
    const parsed = [];
    for (const versionData of versionEntries) {
      if (!hasVersionInfoKey(versionData)) return null;
      const out = {};
      for (const key of ['FileVersion', 'ProductVersion']) {
        const keyBuf = Buffer.from(key + '\0', 'utf16le');
        const at = versionData.indexOf(keyBuf);
        if (at < 0) continue;
        let pp = at + keyBuf.length;
        while (pp % 4 !== 0) pp++;
        let end = pp;
        while (end + 1 < versionData.length && versionData.readUInt16LE(end) !== 0) end += 2;
        out[key] = versionData.subarray(pp, end).toString('utf16le').trim();
      }
      if (!Object.keys(out).length) return null;
      parsed.push(out);
    }
    return parsed;
  } catch {
    return null;
  }
}
function peContainsVersionZCC(buf, version) {
  const entries = peVersionInfoZCC(buf);
  if (!entries?.length) return false;
  const want = String(version);
  const matchWant = (v, w) =>
    v === w ||
    (typeof v === 'string' && v.startsWith(w + '.') && /^\d+$/.test(v.slice(w.length + 1)));
  if (want.includes('-')) {
    const core = want.split('-')[0];
    return entries.every(
      (info) =>
        matchWant(info.ProductVersion, want) &&
        (info.FileVersion === undefined ||
          matchWant(info.FileVersion, want) ||
          matchWant(info.FileVersion, core)),
    );
  }
  return entries.every(
    (info) =>
      [info.FileVersion, info.ProductVersion].some((v) => typeof v === 'string') &&
      [info.FileVersion, info.ProductVersion].every((v) => v === undefined || matchWant(v, want)),
  );
}

function makeBetaYml(latestText, betaVersion, nowIso, betaMeta) {
  const beta = parseSemver(betaVersion);
  // П26DU-TD05: форма строго x.y.z-beta.N без ведущих нулей, как
  // обещает текст ошибки и принимает установщик; foo/alpha/rc и
  // beta без номера канал не получают.
  if (beta.pre?.length !== 2 || beta.pre[0] !== 'beta' || !/^(0|[1-9]\d*)$/.test(beta.pre[1])) {
    throw new Error(
      'бета-версия должна быть prerelease вида 2.2.8-beta.1 (строгий semver, без leading-zero), получено: ' +
        betaVersion,
    );
  }
  // CW21-230: дубли ключей верхнего уровня схлопываются до первого
  // вхождения (генератор чинит вход), beta.yml дублей не несёт.
  const seenTop = new Set();
  const text = String(latestText || '')
    .split(/\r?\n/)
    .filter((line) => {
      const m =
        /^(?:(?:!!?[^\s]+|&[^\s]+)\s+){0,2}['"]?(version|files|path|sha512|releaseDate|stagingPercentage)['"]?\s*:/.exec(
          line,
        ); // ПDH0246D16-TX01 формы ключа
      if (!m) return true;
      if (seenTop.has(m[1])) return false;
      seenTop.add(m[1]);
      return true;
    })
    .join('\n');
  // П23RN234: бета наследует заметки источника; источник без
  // releaseNotes бета-канал заметок не получит — падение, не пустота.
  if (!/^releaseNotes:\s*"(?:[^"\\]|\\.)+"\s*$/m.test(text))
    throw new Error('в latest.yml нет releaseNotes — beta.yml заметок не получит');
  const stableVersion = (text.match(/^version:\s*(\S+)\s*$/m) || [])[1];
  const stable = parseSemver(stableVersion);
  if (!stable || stable.pre) throw new Error('в latest.yml нет stable semver version:');
  if (compareSemver(beta, stable) <= 0) {
    throw new Error('бета ' + betaVersion + ' не новее stable ' + stableVersion);
  }
  const stableAsset = 'BlitzStats-Setup-' + stableVersion + '.exe';
  const betaAsset = 'BlitzStats-Setup-' + betaVersion + '.exe';
  const stableUrl =
    'https://github.com/Atomscar/blitz-stats-releases/releases/download/v' +
    stableVersion +
    '/' +
    stableAsset;
  const betaUrl =
    'https://github.com/Atomscar/blitz-stats-releases/releases/download/v' +
    betaVersion +
    '/' +
    betaAsset;
  if (!text.includes('url: ' + stableUrl)) {
    throw new Error('в latest.yml нет files[].url stable-ассета ' + stableUrl);
  }
  // LH17: ровно один files[] entry и только stable-ассет; второй entry
  // с чужим URL/битым sha512 не уезжает в beta.yml молча.
  const urlEntries = [...text.matchAll(/^\s+-\s+url:\s*(\S+)\s*$/gm)].map((m) => m[1]);
  if (urlEntries.length !== 1 || urlEntries[0] !== stableUrl) {
    throw new Error(
      'в latest.yml files[] обязан быть ровно один stable-ассет: ' + urlEntries.join(', '),
    );
  }
  const shaEntries = [...text.matchAll(/^\s*sha512:\s*(\S+)\s*$/gm)].map((m) => m[1]);
  if (
    shaEntries.length < 1 ||
    shaEntries.length > 2 ||
    shaEntries.some((sha) => !/^[A-Za-z0-9+/]{85}[AQgw]==$/.test(sha)) || // П26DQ-SS03 канонический sha512, как клиент
    new Set(shaEntries).size !== 1
  ) {
    throw new Error('в latest.yml sha512 обязан быть строгим и совпадающим в files[] и сверху');
  }
  for (const m of text.matchAll(/^\s+size:\s*(\S+)\s*$/gm)) {
    if (!/^\d+$/.test(m[1]) || !(Number(m[1]) > 0) || !Number.isSafeInteger(Number(m[1]))) {
      throw new Error('в latest.yml files[].size обязан быть положительным целым: ' + m[1]);
    }
  }
  if (!new RegExp('^path:\\s*' + stableAsset.replace(/\./g, '\\.') + '\\s*$', 'm').test(text)) {
    throw new Error('в latest.yml path не равен ' + stableAsset);
  }
  // LH18: nowIso — строгий ISO, инъекция строк в YAML запрещена.
  if (
    nowIso != null &&
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:?\d{2})$ // П23BD234 дробь как у подписи/.test(nowIso)
  ) {
    throw new Error('releaseDate должен быть ISO-датой, получено: ' + nowIso);
  }
  const releaseDate = nowIso || new Date().toISOString();
  // ПDH0246D16-TX10: несуществующий день/время не перекатывается Date.parse.
  const rdM =
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(Z|[+-]\d{2}:?\d{2})$/.exec(
      releaseDate,
    );
  const rdProbe = rdM ? new Date(Date.UTC(2000, +rdM[2] - 1, +rdM[3])) : null;
  if (rdProbe) rdProbe.setUTCFullYear(+rdM[1]);
  const rdCalOk =
    rdProbe &&
    rdProbe.getUTCFullYear() === +rdM[1] &&
    rdProbe.getUTCMonth() === +rdM[2] - 1 &&
    rdProbe.getUTCDate() === +rdM[3];
  const rdTimeOk = rdM && +rdM[4] <= 23 && +rdM[5] <= 59 && +rdM[6] <= 59;
  if (!rdCalOk || !rdTimeOk || !Number.isFinite(Date.parse(releaseDate))) {
    throw new Error('releaseDate не существующая дата: ' + releaseDate);
  }
  // П23BD234 (QC 21:49): дата дальше суток в будущем неподписываема
  // (подпись/верификатор режут) — отказ на генерации поименно.
  if (Date.parse(releaseDate) > Date.now() + 24 * 60 * 60 * 1000) {
    throw new Error('releaseDate дальше суток в будущем, подписать нельзя: ' + releaseDate);
  }
  // П26DU-TD04: stagingPercentage stable в beta не наследуется:
  // поэтапный rollout stable не становится rollout beta.
  // П27FF-VX01: sha512/size/blockMapSize stable в beta не наследуются
  // никогда: либо собственные значения beta-установщика (betaMeta),
  // либо поля вырезаются и подписать/опубликовать такой канал нельзя
  // (fail-closed), а не beta с чужим хэшем stable.
  const meta = betaMeta && typeof betaMeta === 'object' ? betaMeta : null;
  if (meta) {
    if (!/^[A-Za-z0-9+/]{85}[AQgw]==$/.test(String(meta.sha512 || '')))
      throw new Error('betaMeta.sha512 обязан быть каноническим sha512 beta-установщика');
    if (!Number.isSafeInteger(meta.size) || meta.size <= 50_000_000 || meta.size > 2_000_000_000)
      throw new Error(
        'betaMeta.size обязан быть размером beta-установщика 50 МБ..2 ГБ',
      ); /* DH1146D16-ZCC08 */
    if (
      meta.blockMapSize != null &&
      (!Number.isSafeInteger(meta.blockMapSize) ||
        meta.blockMapSize <= 0 ||
        meta.blockMapSize > 16 * 1024 * 1024)
    )
      throw new Error('betaMeta.blockMapSize обязан быть целым 1..16 МБ'); /* DH1146D16-ZCC08 */
  }
  let out = text
    .replace(/^(?:(?:!!?[^\s]+|&[^\s]+)\s+){0,2}['"]?stagingPercentage['"]?\s*:.*\r?\n?/gm, '') // ПDH0246D16-TX01 тег/кавычки/якорь не наследуются
    .replace(/^version:.*$/m, 'version: ' + betaVersion)
    .replace('url: ' + stableUrl, 'url: ' + betaUrl)
    .replace(/^path:.*$/m, 'path: ' + betaAsset);
  if (meta) {
    out = out
      .replace(/^(\s*sha512:)\s*\S+\s*$/gm, '$1 ' + meta.sha512)
      .replace(/^(\s+size:)\s*\S+\s*$/gm, '$1 ' + meta.size);
    out =
      meta.blockMapSize != null
        ? out.replace(/^(\s+blockMapSize:)\s*\S+\s*$/gm, '$1 ' + meta.blockMapSize)
        : out.replace(/^\s+blockMapSize:.*\r?\n?/gm, '');
    if (!/^\s+size:/m.test(out))
      out = out.replace(/^(\s+sha512:.*)$/m, '$1\n    size: ' + meta.size);
    if (!/^sha512:/m.test(out)) out = out.replace(/^(path:.*)$/m, '$1\nsha512: ' + meta.sha512);
  } else {
    out = out
      .replace(/^\s*sha512:.*\r?\n?/gm, '')
      .replace(/^\s+size:.*\r?\n?/gm, '')
      .replace(/^\s+blockMapSize:.*\r?\n?/gm, '');
  }
  // ПDH0246D16-TX01: flow/escape-форма staging в beta не уезжает (fail-closed).
  if (
    /(?:^|[{,]\s*)['"]?stagingPercentag(?:e|\\u0065|\\x65)['"]?\s*:/im.test(
      out.replace(/^\s*-\s+.*$/gm, ''),
    )
  )
    throw new Error('в latest.yml stagingPercentage в flow/escape-форме — beta не собирается');
  if (/^releaseDate:/m.test(out)) {
    out = out.replace(/^releaseDate:.*$/m, "releaseDate: '" + releaseDate + "'");
  } else {
    out = out.replace(/\s*$/, '\n') + "releaseDate: '" + releaseDate + "'\n";
  }
  return out;
}
if (require.main === module) {
  const args = process.argv.slice(2);
  if (args.length < 2 || args.length > 3 || args.some((a) => a.startsWith('--'))) {
    console.error(
      'Использование: node make-beta-yml.cjs <latest.yml> <x.y.z-beta.N> [BlitzStats-Setup-<beta>.exe]',
    );
    process.exit(2);
  }
  const [src, version, betaExe] = args;
  // П27FF-VX01: без beta-установщика канал не собирается вовсе —
  // sha512/size/blockMapSize берутся от финальных байтов beta.
  if (!betaExe) {
    console.error('Нужен путь к beta-установщику: без него beta.yml нёс бы sha512 stable.');
    process.exit(2);
  }
  // П28KA28-KL02: CLI сверяет, что файл — именно beta-установщик
  // заданной версии (имя, размер, PE как make-latest-yml): чужой
  // файл не получает beta.yml со своим sha512/size.
  const betaAssetName = 'BlitzStats-Setup-' + version + '.exe';
  if (path.basename(betaExe) !== betaAssetName) {
    console.error(
      'ERROR: beta-установщик обязан называться ' + betaAssetName + ', получено: ' + betaExe,
    );
    process.exit(1);
  }
  const crypto = require('node:crypto');
  const exeBytes = fs.readFileSync(betaExe);
  if (!(exeBytes.length > 50_000_000)) {
    console.error(
      'ERROR: beta-установщик подозрительно мал: ' +
        exeBytes.length +
        ' байт (ожидалось >50 МБ): ' +
        betaExe,
    );
    process.exit(1);
  }
  {
    const peOff = exeBytes.length >= 0x40 ? exeBytes.readUInt32LE(0x3c) : 0;
    const isPe =
      exeBytes[0] === 0x4d && // M
      exeBytes[1] === 0x5a && // Z
      peOff > 0 &&
      peOff + 24 <= exeBytes.length &&
      exeBytes.toString('latin1', peOff, peOff + 4) === 'PE\0\0' &&
      [0x014c, 0x8664].includes(exeBytes.readUInt16LE(peOff + 4));
    let sectionsOk = false;
    if (isPe) {
      const nSections = exeBytes.readUInt16LE(peOff + 6);
      const optSize = exeBytes.readUInt16LE(peOff + 20);
      const secOff = peOff + 24 + optSize;
      if (
        nSections >= 1 &&
        nSections <= 96 &&
        optSize >= 112 &&
        secOff + nSections * 40 <= exeBytes.length
      ) {
        sectionsOk = true;
        let rawTotal = 0;
        for (let i = 0; i < nSections; i++) {
          const rawSize = exeBytes.readUInt32LE(secOff + i * 40 + 16);
          const rawPtr = exeBytes.readUInt32LE(secOff + i * 40 + 20);
          if (rawSize > 0 && (rawPtr === 0 || rawPtr + rawSize > exeBytes.length))
            sectionsOk = false;
          rawTotal += rawSize;
        }
        if (!(rawTotal > 0)) sectionsOk = false;
      }
    }
    if (!isPe || !sectionsOk) {
      console.error('ERROR: beta-установщик не настоящий PE (MZ/PE/секции): ' + betaExe);
      process.exit(1);
    }
  }
  if (!peContainsVersionZCC(exeBytes, version)) {
    /* DH1146D16-ZCC02 */
    console.error(
      'ERROR: version-resource beta-установщика не несёт полную версию ' + version + ': ' + betaExe,
    );
    process.exit(1);
  }
  const blockmapPath = betaExe + '.blockmap';
  const betaMeta = {
    sha512: crypto.createHash('sha512').update(exeBytes).digest('base64'),
    size: exeBytes.length,
    blockMapSize: fs.existsSync(blockmapPath) ? fs.statSync(blockmapPath).size : null,
  };
  const out = makeBetaYml(fs.readFileSync(src, 'utf8'), version, null, betaMeta);
  const dst = path.join(path.dirname(src), 'beta.yml');
  // П28KA28-KL06 класс: непредсказуемый tmp + O_EXCL, подложенный
  // симлинк не уводит запись канала в чужой файл.
  const tmp = dst + `.tmp-${process.pid}-${crypto.randomBytes(8).toString('hex')}`;
  fs.writeFileSync(tmp, out, { flag: 'wx' });
  fs.renameSync(tmp, dst);
  console.log('beta.yml создан:', dst, 'версия', version);
}
module.exports = {
  makeBetaYml: makeBetaYml,
  parseSemver,
  compareSemver,
  peContainsVersionZCC,
}; /* DH1146D16-ZCC02 */
