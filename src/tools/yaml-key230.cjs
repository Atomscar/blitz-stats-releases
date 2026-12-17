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
      out += String.fromCodePoint(parseInt(body.slice(i + 1, i + 9), 16) || 0);
      i += 8;
    } else if (e === 'x') {
      out += String.fromCharCode(parseInt(body.slice(i + 1, i + 3), 16) || 0);
      i += 2;
    } else out += { n: '\n', t: '\t', r: '\r', 0: '\0' }[e] ?? e ?? '';
  }
  return out;
}

module.exports = { decodeYamlKey };
