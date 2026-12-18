// pe-version230.cjs — фаза 38 (дедуп-B): общий PE/version-resource
// для build-makensis, make-beta-yml и verify-release-channel.
// Инструмент сборки/канала, в поставку не едет (tools/ вне build.files).
// Семантика вызывающих сохранена поименно: strictPe — гейт MZ+PE-
// сигнатуры (build/verify), без него — прежняя мягкая форма make-beta;
// matchMode 'zero' — ровно X.Y.Z или X.Y.Z.0 (NSIS-гейт build),
// 'numericSuffix' — X.Y.Z.<число> (канал verify/beta).
'use strict';
const fs = require('node:fs');

// DH2024-B8: PE-проверка: MZ + PE-сигнатура по e_lfanew. Свежий мусор
// >1 МБ (не exe) артефактом не считается.
function isPeExecutable(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 0x40) return false;
  if (buf[0] !== 0x4d || buf[1] !== 0x5a) return false; // MZ
  const peOff = buf.readUInt32LE(0x3c);
  if (peOff < 0x40 || peOff + 4 > buf.length) return false;
  return (
    buf[peOff] === 0x50 && buf[peOff + 1] === 0x45 && buf[peOff + 2] === 0 && buf[peOff + 3] === 0
  );
}

// DH1519-JD06: версия читается именно из version-resource
// (StringFileInfo FileVersion/ProductVersion), а не
// подстрокой где угодно в файле ('12.3.0' в оверлее — не версия).
// DH1146D16-ZCC10: все языковые записи RT_VERSION, не последняя.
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

function peVersionInfo(buf, opts) {
  const strictPe = opts?.strictPe !== false;
  if (strictPe) {
    if (!isPeExecutable(buf)) return null;
  } else if (!Buffer.isBuffer(buf) || buf.length < 0x40 || buf[0] !== 0x4d || buf[1] !== 0x5a) {
    return null;
  }
  try {
    const peOff = buf.readUInt32LE(0x3c);
    if (!strictPe && (peOff < 0x40 || peOff + 24 > buf.length)) return null;
    const numSections = buf.readUInt16LE(peOff + 6);
    const optSize = buf.readUInt16LE(peOff + 20);
    const opt = peOff + 24;
    const magic = buf.readUInt16LE(opt);
    const dataDir = opt + (magic === 0x20b ? 112 : 96);
    const rsrcRva = buf.readUInt32LE(dataDir + 2 * 8);
    const rsrcSize = buf.readUInt32LE(dataDir + 2 * 8 + 4);
    if (!rsrcRva || !rsrcSize) return null;
    const sections = [];
    for (let i = 0; i < numSections; i++) {
      const s = opt + optSize + i * 40;
      sections.push({
        vsize: buf.readUInt32LE(s + 8),
        vaddr: buf.readUInt32LE(s + 12),
        rawSize: buf.readUInt32LE(s + 16),
        rawPtr: buf.readUInt32LE(s + 20),
      });
    }
    const rvaToOff = (rva) => {
      for (const s of sections) {
        const span = Math.max(s.vsize, s.rawSize);
        if (rva >= s.vaddr && rva < s.vaddr + span) return s.rawPtr + (rva - s.vaddr);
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
      if (type.name !== 16 || !(type.off & 0x80000000)) continue; // RT_VERSION
      for (const name of entries(rsrcOff + (type.off & 0x7fffffff))) {
        if (!(name.off & 0x80000000)) continue;
        for (const lang of entries(rsrcOff + (name.off & 0x7fffffff))) {
          if (lang.off & 0x80000000) continue;
          const de = rsrcOff + lang.off;
          const dataRva = buf.readUInt32LE(de);
          const size = buf.readUInt32LE(de + 4);
          const off = rvaToOff(dataRva);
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
        let p = at + keyBuf.length;
        while (p % 4 !== 0) p++;
        let end = p;
        while (end + 1 < versionData.length && versionData.readUInt16LE(end) !== 0) end += 2;
        out[key] = versionData.subarray(p, end).toString('utf16le').trim();
      }
      if (!Object.keys(out).length) return null;
      parsed.push(out);
    }
    return parsed;
  } catch {
    return null;
  }
}

function peEntriesContainVersion(entries, version, matchMode) {
  if (!entries?.length) return false;
  const want = String(version);
  const matchWant =
    matchMode === 'zero'
      ? (v, w) => v === w || v === w + '.0'
      : (v, w) =>
          v === w ||
          (typeof v === 'string' && v.startsWith(w + '.') && /^\d+$/.test(v.slice(w.length + 1)));
  /* DH1146D16-ZCC03 prerelease: ProductVersion несёт полную версию
     (beta.1 и beta.2 различимы), FileVersion может нести ядро/ядро.N
     или полную; запись только с ядром FileVersion beta не доказывает. */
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
  /* ПDH0529D16-VV10: каждая языковая запись обязана нести версию и ни
     одно присутствующее значение не расходится с ожидаемым. */
  return entries.every(
    (info) =>
      [info.FileVersion, info.ProductVersion].some((v) => typeof v === 'string') &&
      [info.FileVersion, info.ProductVersion].every((v) => v === undefined || matchWant(v, want)),
  );
}

function peBufferContainsVersion(buf, version, opts) {
  return peEntriesContainVersion(peVersionInfo(buf, opts), version, opts?.matchMode);
}

function peFileContainsVersion(file, version, opts) {
  return peBufferContainsVersion(fs.readFileSync(file), version, opts);
}

module.exports = {
  hasVersionInfoKey,
  isPeExecutable,
  peVersionInfo,
  peEntriesContainVersion,
  peBufferContainsVersion,
  peFileContainsVersion,
};
