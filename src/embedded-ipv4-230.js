'use strict';
// П28MH28 (MH09): вложенный IPv4 в IPv6-формах — единый разбор для
// лицензии (hwid-license isPlaceholder) и триала (trial-client-core
// postTrial): приватный адрес не становится публичным сервером от
// того, что спрятан в 6to4/NAT64/translated/Teredo/ISATAP-обёртку.
// Возвращает все вложенные IPv4 строкой вида '127.0.0.1'; судит их
// вызывающий своим privateV4-предикатом (словари приватности у
// лицензии и триала исторически чуть разные, формы — общие).
function expandIpv6(host) {
  let h = String(host || '').toLowerCase();
  // Вложенный dotted-IPv4 в хвосте (::ffff:127.0.0.1) — две hex-группы.
  const dotted = /(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (dotted) {
    const o = dotted.slice(1).map(Number);
    if (o.some((n) => n > 255)) return null;
    const hi = ((o[0] << 8) | o[1]).toString(16);
    const lo = ((o[2] << 8) | o[3]).toString(16);
    h = h.slice(0, dotted.index) + hi + ':' + lo;
  }
  if (!h.includes(':')) return null;
  const halves = h.split('::');
  if (halves.length > 2) return null;
  const parse = (s) =>
    s === '' ? [] : s.split(':').map((g) => (/^[0-9a-f]{1,4}$/.test(g) ? parseInt(g, 16) : NaN));
  const head = parse(halves[0]);
  const tail = halves.length === 2 ? parse(halves[1]) : [];
  if ([...head, ...tail].some((n) => !Number.isFinite(n))) return null;
  if (halves.length === 1) return head.length === 8 ? head : null;
  if (head.length + tail.length > 7) return null;
  return [...head, ...Array(8 - head.length - tail.length).fill(0), ...tail];
}
function embeddedIpv4s(host) {
  const g = expandIpv6(host);
  if (!g) return [];
  const v4 = (hi, lo) => [hi >> 8, hi & 255, lo >> 8, lo & 255].join('.');
  const out = [];
  const zeros = (n) => g.slice(0, n).every((x) => x === 0);
  // IPv4-mapped ::ffff:a.b.c.d и IPv4-compatible ::a.b.c.d.
  if (zeros(5) && g[5] === 0xffff) out.push(v4(g[6], g[7]));
  else if (zeros(6) && (g[6] || g[7])) out.push(v4(g[6], g[7]));
  // IPv4-translated ::ffff:0:a.b.c.d (SIIT).
  if (zeros(4) && g[4] === 0xffff && g[5] === 0) out.push(v4(g[6], g[7]));
  // NAT64 well-known 64:ff9b::/96: вложенный IPv4 — последние 32 бита.
  if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0))
    out.push(v4(g[6], g[7]));
  // 6to4 2002::/16: IPv4 релея — биты 16..48.
  if (g[0] === 0x2002) out.push(v4(g[1], g[2]));
  // Teredo 2001:0000::/32: серверный IPv4 — биты 32..64, клиентский
  // IPv4 в последних 32 битах XOR-нут с 0xffffffff.
  if (g[0] === 0x2001 && g[1] === 0) {
    out.push(v4(g[2], g[3]));
    out.push(v4(g[6] ^ 0xffff, g[7] ^ 0xffff));
  }
  // ISATAP: идентификатор интерфейса 0000:5efe:a.b.c.d в последних 64.
  if (g[4] === 0 && g[5] === 0x5efe) out.push(v4(g[6], g[7]));
  return out;
}
function specialIpv6(host) {
  const g = expandIpv6(host);
  if (!g) return false;
  const [a, b, c, d] = g;
  return (
    g.every((x) => x === 0) ||
    (g.slice(0, 7).every((x) => x === 0) && g[7] === 1) ||
    (a === 0x0100 && b === 0 && c === 0 && d === 0) ||
    (a === 0x2001 && b === 0x0db8) ||
    (a === 0x2001 && b === 0x0002) ||
    (a === 0x2001 && b >= 0x0020 && b <= 0x002f) ||
    (a === 0x2001 && b >= 0x0010 && b <= 0x001f) ||
    (a === 0x3fff && (b & 0xf000) === 0) ||
    a === 0x5f00 ||
    (a & 0xfe00) === 0xfc00 ||
    (a & 0xffc0) === 0xfe80 ||
    (a & 0xffc0) === 0xfec0 ||
    (a & 0xff00) === 0xff00 ||
    (a === 0x0064 && b === 0xff9b && c === 0x0001)
  );
} /* ПDH0009D17-ZKX01 специальные IPv6 одним местом для всех гейтов exe */
module.exports = { embeddedIpv4s, specialIpv6 };
