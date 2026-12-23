// build-averages-pb.cjs — ПCA1-230: averages.pb генерируется из объединённой
// blitzkit-averages.json (742 танка: BlitzKit expected + estimated-медианы),
// а не копируется из upstream (713, estimated отсутствовали в главной
// пути). Формат — тот же protobuf, что читает P1Features.decodeAveragesPb:
// top{1: entry{1:id, 2:{1:mu, 2:sigma, 5:estimated}}, 3:time(sec)}.
// mu/sigma — AllStats: 1 battles, 3 damage_dealt, 5 dropped_capture_points,
// 6 frags, 8 hits, 12 shots, 13 spotted, 14 survived_battles, 16 wins, 17 xp.
// Значения — float64 (wire type 1); декодер принимает и float32 upstream.
// Запуск: node tools/build-averages-pb.cjs [json] [out.pb]
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const jsonPath = process.argv[2] || path.join(root, 'blitzkit-averages.json');
const outPath = process.argv[3] || path.join(root, 'assets', 'averages.pb');
const doc = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
function varint(n) {
  // ПDF3-230: отрицательное/нецелое — ошибка сразу, не infinite loop
  // (BigInt(-1) >>= 7n навсегда остаётся -1).
  if (!Number.isSafeInteger(n) || n < 0) throw new Error('averages: плохой varint ' + n);
  const out = [];
  let v = BigInt(n);
  do {
    let b = Number(v & 127n);
    v >>= 7n;
    if (v) b |= 128;
    out.push(b);
  } while (v);
  return Buffer.from(out);
}
const tag = (fn, wt) => varint(fn * 8 + wt);
function f64(fn, v) {
  const b = Buffer.alloc(8);
  b.writeDoubleLE(v, 0);
  return Buffer.concat([tag(fn, 1), b]);
}
const bytes = (fn, buf) => Buffer.concat([tag(fn, 2), varint(buf.length), buf]);
const MU = { b: 1, d: 3, c: 5, f: 6, h: 8, t: 12, s: 13, v: 14, w: 16, x: 17 };
function stats(obj, map) {
  return Buffer.concat(
    Object.keys(map).map((k) => {
      const v = obj ? obj[k] : null;
      if (typeof v !== 'number' || !Number.isFinite(v) || v < 0)
        throw new Error('averages: плохое значение ' + k + '=' + v);
      return f64(map[k], v);
    }),
  );
}
// ПDF3-230: строгая валидация входа. id — каноническое положительное
// целое без дублей численно ('01' и '1' — не два танка id=1); ключи
// mu/sg — ровно известные (schema drift = ошибка, не тихий drop);
// sigma > 0; wins<=battles, hits<=shots, survived<=battles;
// estimated — только boolean; time — не из будущего.
if (
  !doc ||
  typeof doc !== 'object' ||
  !doc.data ||
  typeof doc.data !== 'object' ||
  Array.isArray(doc.data)
)
  throw new Error('averages: нет объекта data');
const seenIds = new Set();
for (const id of Object.keys(doc.data)) {
  if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id)))
    throw new Error('averages: неканонический id танка ' + JSON.stringify(id));
  if (seenIds.has(Number(id))) throw new Error('averages: дубль id ' + id);
  seenIds.add(Number(id));
  const e = doc.data[id];
  if (!e || typeof e !== 'object') throw new Error('averages: запись ' + id + ' не объект');
  for (const k of Object.keys(e))
    if (!['mu', 'sg', 'estimated'].includes(k))
      throw new Error('averages: неизвестный ключ ' + k + ' у танка ' + id);
  if (e.estimated !== undefined && typeof e.estimated !== 'boolean')
    throw new Error('averages: estimated не boolean у танка ' + id);
  for (const [obj, allowed, label] of [
    [e.mu, Object.keys(MU), 'mu'],
    [e.sg, ['d', 'w'], 'sg'],
  ]) {
    if (!obj || typeof obj !== 'object')
      throw new Error('averages: нет ' + label + ' у танка ' + id);
    for (const k of Object.keys(obj))
      if (!allowed.includes(k))
        throw new Error('averages: неизвестный стат ' + label + '.' + k + ' у танка ' + id);
    for (const k of allowed)
      if (!(k in obj)) throw new Error('averages: нет ' + label + '.' + k + ' у танка ' + id);
  }
  if (!(e.sg.d > 0) || !(e.sg.w > 0))
    throw new Error('averages: sigma должна быть > 0 у танка ' + id);
  if (e.mu.w > e.mu.b) throw new Error('averages: wins>battles у танка ' + id);
  if (e.mu.h > e.mu.t) throw new Error('averages: hits>shots у танка ' + id);
  if (e.mu.v > e.mu.b) throw new Error('averages: survived>battles у танка ' + id);
}
const ids = Object.keys(doc.data).sort((a, b) => Number(a) - Number(b));
if (ids.length !== 742) throw new Error('averages: ожидалось 742 танка, получено ' + ids.length);
const parts = ids.map((id) => {
  const e = doc.data[id];
  const valParts = [bytes(1, stats(e.mu, MU)), bytes(2, stats(e.sg, { d: 3, w: 16 }))];
  if (e.estimated === true) valParts.push(Buffer.concat([tag(5, 0), varint(1)]));
  const entry = Buffer.concat([tag(1, 0), varint(Number(id)), bytes(2, Buffer.concat(valParts))]);
  return bytes(1, entry);
});
// П23WN234 (QC 18:24): в pb едет дата ИСТОЧНИКА (sourceTime), не
// дата сборки комплекта — подпись эталонов не врёт о свежести.
const timeSec = Math.floor(new Date(doc.sourceTime || doc.time).getTime() / 1000);
if (!Number.isFinite(timeSec) || timeSec <= 0) throw new Error('averages: плохое time ' + doc.time);
if (timeSec > Math.floor(Date.now() / 1000) + 3600)
  throw new Error('averages: time из будущего ' + doc.time);
parts.push(Buffer.concat([tag(3, 0), varint(timeSec)]));
const buf = Buffer.concat(parts);
// ПDF3-230: round-trip decode verify — сгенерированный .pb декодируется
// обратно и сверяется с входом (id, mu/sg, estimated, time) до записи.
function decodeAverages(bufIn) {
  // Универсальный protobuf-парсер полей: varint / float64 / bytes.
  function parse(b) {
    let o = 0;
    const rv = () => {
      let sh = 0n,
        val = 0n;
      for (;;) {
        if (o >= b.length) throw new Error('averages decode: обрыв varint');
        const byte = b[o++];
        val |= BigInt(byte & 127) << sh;
        if (!(byte & 128)) return Number(val);
        sh += 7n;
        if (sh > 63n) throw new Error('averages decode: varint слишком длинный');
      }
    };
    const fields = [];
    while (o < b.length) {
      const t = rv(),
        fn = Math.floor(t / 8),
        wt = t % 8;
      if (wt === 0) fields.push([fn, rv()]);
      else if (wt === 1) {
        fields.push([fn, b.readDoubleLE(o)]);
        o += 8;
      } else if (wt === 2) {
        const len = rv();
        fields.push([fn, b.subarray(o, o + len)]);
        o += len;
      } else throw new Error('averages decode: wire type ' + wt);
    }
    if (o !== b.length) throw new Error('averages decode: выход за границу');
    return fields;
  }
  const invMu = {};
  for (const [k, fn] of Object.entries(MU)) invMu[fn] = k;
  const statsOf = (b, inv) => {
    const out = {};
    for (const [fn, v] of parse(b)) {
      if (!inv[fn] || typeof v !== 'number')
        throw new Error('averages decode: неожиданное поле stats ' + fn);
      out[inv[fn]] = v;
    }
    return out;
  };
  const entries = new Map();
  let time = null;
  for (const [fn, v] of parse(bufIn)) {
    if (fn === 3) {
      time = v;
      continue;
    }
    if (fn !== 1) throw new Error('averages decode: поле верхнего уровня ' + fn);
    let id = null,
      mu = null,
      sg = null,
      estimated = false;
    for (const [f1, v1] of parse(v)) {
      if (f1 === 1) id = v1;
      else if (f1 === 2) {
        for (const [f2, v2] of parse(v1)) {
          if (f2 === 1) mu = statsOf(v2, invMu);
          else if (f2 === 2) sg = statsOf(v2, { 3: 'd', 16: 'w' });
          else if (f2 === 5) estimated = v2 === 1;
          else throw new Error('averages decode: поле value ' + f2);
        }
      } else throw new Error('averages decode: поле entry ' + f1);
    }
    if (id == null || !mu || !sg) throw new Error('averages decode: неполная запись');
    entries.set(id, { id, mu, sg, estimated });
  }
  return { entries, time };
}
{
  const decoded = decodeAverages(buf);
  if (decoded.entries.size !== ids.length || decoded.time !== timeSec)
    throw new Error('averages: round-trip decode не сошёлся (count/time)');
  for (const id of ids) {
    const e = doc.data[id],
      d = decoded.entries.get(Number(id));
    if (!d || d.estimated !== (e.estimated === true))
      throw new Error('averages: round-trip estimated танка ' + id);
    for (const k of Object.keys(MU))
      if (d.mu[k] !== e.mu[k]) throw new Error('averages: round-trip mu.' + k + ' танка ' + id);
    for (const k of ['d', 'w'])
      if (d.sg[k] !== e.sg[k]) throw new Error('averages: round-trip sg.' + k + ' танка ' + id);
  }
}
// ПDF3-230: атомарная запись tmp+rename, не writeFileSync в целевой файл.
const tmpOut = outPath + '.tmp.' + process.pid;
fs.writeFileSync(tmpOut, buf);
fs.renameSync(tmpOut, outPath);
const est = ids.filter((id) => doc.data[id].estimated === true).length;
console.log(
  'averages.pb: ' +
    ids.length +
    ' танков (' +
    est +
    ' estimated), ' +
    buf.length +
    ' Б -> ' +
    outPath,
);
