// yaml-key230.cjs — фаза 38 (дедуп-B): общий декодер ключа YAML
// для sign-latest-yml и verify-release-channel. ПDH0529D16-VV07:
// ключ в кавычках/escape-форме ("version", "vers\u0069on", 'version')
// — тот же ключ YAML, что plain: дубли и allowlist считаются по
// нормализованному имени, как видит парсер клиента.
'use strict';

function decodeYamlKey(token) {
  const t = String(token || '');
  if (t.startsWith("'")) return t.slice(1, -1).replace(/''/g, "'");
  if (!t.startsWith('"')) return t;
  const body = t.slice(1, -1);
  let out = '';
  for (let i = 0; i < body.length; i++) {
    if (body[i] !== '\\') {
      out += body[i];
      continue;
    }
    const e = body[++i];
    if (e === 'u') {
      out += String.fromCharCode(parseInt(body.slice(i + 1, i + 5), 16) || 0);
      i += 4;
    } else if (e === 'U') {
      const cpU = parseInt(body.slice(i + 1, i + 9), 16) || 0;
      out +=
        cpU <= 0x10ffff && !(cpU >= 0xd800 && cpU <= 0xdfff)
          ? String.fromCodePoint(cpU)
          : '\uFFFD'; /* П23EC232 */
      i += 8;
    } else if (e === 'x') {
      out += String.fromCharCode(parseInt(body.slice(i + 1, i + 3), 16) || 0);
      i += 2;
    } else out += { n: '\n', t: '\t', r: '\r', 0: '\0' }[e] ?? e ?? '';
  }
  return out;
}

// P3 QC 22 Dec 2026 15:17 CET: строгий разбор даты канала для
// автономных sign/verify (скрипты копируются с этим соседом, фаза
// 38; канон в упакованном приложении — ota-monotonic232.js, паритет
// вердиктов держит ota-monotonic232.test.cjs). Несуществующая дата
// (30 февраля, 31 апреля, час 24:00) — null поименно по компонентам
// год/месяц/день/час/минута/секунда/смещение, без сдвига вперёд.
function strictChannelDateMs(raw) {
  if (typeof raw !== 'string') return null;
  const m =
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(\.\d{1,3})?(Z|[+-]\d{2}:?\d{2})$/.exec(raw);
  if (!m) return null;
  const [year, month, day, hour, minute, second] = m.slice(1, 7).map(Number);
  const fracMs = m[7] ? Number(m[7].slice(1).padEnd(3, '0')) : 0;
  let offsetMs = 0;
  if (m[8] !== 'Z') {
    const digits = m[8].slice(1).replace(':', '');
    const offHour = Number(digits.slice(0, 2));
    const offMinute = Number(digits.slice(2, 4));
    if (offHour > 23 || offMinute > 59) return null;
    offsetMs = (m[8][0] === '-' ? -1 : 1) * (offHour * 60 + offMinute) * 60000;
  }
  const probe = new Date(0);
  probe.setUTCFullYear(year, month - 1, day);
  probe.setUTCHours(hour, minute, second, fracMs);
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day ||
    probe.getUTCHours() !== hour ||
    probe.getUTCMinutes() !== minute ||
    probe.getUTCSeconds() !== second
  ) {
    return null;
  }
  return probe.getTime() - offsetMs;
}

module.exports = { decodeYamlKey, strictChannelDateMs };
