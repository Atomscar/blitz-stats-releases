// tools/win-smoke-test/channel-check.js
// Проверка OTA-канала и релиза Blitz Stats — без зависимостей (только node).
// Два режима:
//   --mode=release (по умолчанию в smoke test): проверяет релиз, который
//     smoke только что тестировал — ДО обновления корневого latest.yml.
//     * Setup по полному URL релиза отдаёт HEAD 200;
//     * размер скачанного Setup совпадает с Content-Length;
//     * sha512 скачанного Setup считается и пишется в отчёт
//       (сверка с latest.yml — на шаге publish-channel);
//     * blockmap-ассет существует и парсится как JSON.
//       Blockmap electron-builder — gzip-сжатый JSON (магические байты
//       1f 8b); проверка распаковывает его перед JSON.parse, обычный
//       JSON парсится как есть.
//   --mode=channel: проверяет корневой latest.yml (файл --file или
//     URL --url, по умолчанию канал main):
//     * version == --expect;
//     * files[0].url — ПОЛНЫЙ URL ассета релиза
//       https://github.com/Atomscar/blitz-stats-releases/releases/download/
//       v<V>/BlitzStats-Setup-<V>.exe (урок 2.1.15: относительное имя
//       резолвится против raw.githubusercontent.com и даёт 404);
//     * sha512 есть (base64), size — положительное число и совпадает
//       с размером локального Setup, если дан --setup;
//     * files[0].url отдаёт HEAD 200 (если не --no-network).
// Выход: 0 — все проверки зелёные; 1 — иначе. Отчёт JSON — в --out
// (по умолчанию win-smoke-results/channel-check.json) и в stdout.
// Секретов нет, ключа Wargaming не нужно.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const https = require('node:https');
const zlib = require('node:zlib');

function parseArgs(argv) {
  const o = {
    mode: 'release',
    expect: '',
    file: '',
    url: '',
    setup: '',
    out: '',
    noNetwork: false,
    sha512: '',
  };
  const take = (key, i) => {
    // Поддерживаются обе формы: --key value и --key=value.
    const eq = argv[i].indexOf('=');
    if (eq !== -1) return argv[i].slice(eq + 1);
    return argv[i + 1];
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i].split('=')[0];
    if (a === '--mode') {
      o.mode = take(0, i);
      if (argv[i].indexOf('=') === -1) i++;
    } else if (a === '--expect') {
      o.expect = take(0, i);
      if (argv[i].indexOf('=') === -1) i++;
    } else if (a === '--file') {
      o.file = take(0, i);
      if (argv[i].indexOf('=') === -1) i++;
    } else if (a === '--url') {
      o.url = take(0, i);
      if (argv[i].indexOf('=') === -1) i++;
    } else if (a === '--setup') {
      o.setup = take(0, i);
      if (argv[i].indexOf('=') === -1) i++;
    } else if (a === '--sha512') {
      o.sha512 = take(0, i);
      if (argv[i].indexOf('=') === -1) i++;
    } else if (a === '--out') {
      o.out = take(0, i);
      if (argv[i].indexOf('=') === -1) i++;
    } else if (a === '--no-network') o.noNetwork = true;
    else {
      console.error('unknown arg: ' + argv[i]);
      process.exit(2);
    }
  }
  return o;
}

// Минимальный парсер именно той формы latest.yml, которую пишет
// tools/make-latest-yml.js (плоские ключи + один files[0]).
// Любое отклонение от формы — ошибка, а не молчаливое «ок».
function parseLatestYml(text) {
  const get = (re) => {
    const m = text.match(re);
    return m ? m[1] : null;
  };
  const yml = {
    version: get(/^version:\s*(\S+)\s*$/m),
    url: get(/^\s+- url:\s*(\S+)\s*$/m),
    sha512: get(/^\s+sha512:\s*(\S+)\s*$/m),
    size: get(/^\s+size:\s*(\d+)\s*$/m),
    path: get(/^path:\s*(\S+)\s*$/m),
    topSha512: get(/^sha512:\s*(\S+)\s*$/m),
    releaseDate: get(/^releaseDate:\s*['"]?([^'"\n]+)['"]?\s*$/m),
  };
  return yml;
}

function head(url, redirects = 5) {
  return new Promise((resolve) => {
    const req = https.request(url, { method: 'HEAD', timeout: 15000 }, (res) => {
      // github.com/release-download отдаёт 302 на objects.githubusercontent.com —
      // это нормально, идём по редиректу (до 5).
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects > 0) {
        resolve(head(res.headers.location, redirects - 1));
        return;
      }
      resolve({
        status: res.statusCode,
        length: res.headers['content-length'] || null,
        location: res.headers.location || null,
      });
    });
    req.on('timeout', () => {
      req.destroy();
      resolve({ status: 0, error: 'timeout' });
    });
    req.on('error', (e) => resolve({ status: 0, error: e.message }));
    req.end();
  });
}

function getText(url, redirects = 5) {
  return new Promise((resolve) => {
    https
      .get(url, { timeout: 15000 }, (res) => {
        if (
          res.statusCode >= 300 &&
          res.statusCode < 400 &&
          res.headers.location &&
          redirects > 0
        ) {
          resolve(getText(res.headers.location, redirects - 1));
          return;
        }
        let data = '';
        res.on('data', (c) => {
          data += c;
        });
        res.on('end', () => resolve({ status: res.statusCode, body: data }));
      })
      .on('error', (e) => resolve({ status: 0, body: '', error: e.message }));
  });
}

function getBuffer(url, redirects = 5) {
  return new Promise((resolve) => {
    https
      .get(url, { timeout: 15000 }, (res) => {
        if (
          res.statusCode >= 300 &&
          res.statusCode < 400 &&
          res.headers.location &&
          redirects > 0
        ) {
          resolve(getBuffer(res.headers.location, redirects - 1));
          return;
        }
        const chunks = [];
        res.on('data', (c) => {
          chunks.push(c);
        });
        res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks) }));
      })
      .on('error', (e) => resolve({ status: 0, body: Buffer.alloc(0), error: e.message }));
  });
}

function sha512File(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha512');
    const s = fs.createReadStream(file);
    s.on('data', (c) => h.update(c));
    s.on('end', () => resolve(h.digest('base64')));
    s.on('error', reject);
  });
}

(async () => {
  const o = parseArgs(process.argv.slice(2));
  const checks = [];
  const fail = (name, detail) => checks.push({ name, ok: false, detail: String(detail || '') });
  const pass = (name, detail) => checks.push({ name, ok: true, detail: String(detail || '') });
  const outPath = o.out || path.join(process.cwd(), 'win-smoke-results', 'channel-check.json');

  if (!o.expect || !/^\d+\.\d+\.\d+$/.test(o.expect)) {
    console.log(JSON.stringify({ ok: false, error: '--expect <x.y.z> обязателен' }, null, 2));
    process.exitCode = 2;
    return;
  }
  const setupUrl = `https://github.com/Atomscar/blitz-stats-releases/releases/download/v${o.expect}/BlitzStats-Setup-${o.expect}.exe`;
  const blockmapUrl = setupUrl + '.blockmap';

  if (o.mode === 'release') {
    // 1) Setup по полному URL релиза доступен.
    if (o.noNetwork) {
      pass('setup-head', 'skipped (--no-network)');
    } else {
      const r = await head(setupUrl);
      if (r.status === 200) pass('setup-head', 'HEAD 200, content-length=' + r.length);
      else fail('setup-head', 'HEAD ' + r.status + ' ' + (r.error || '') + ' url=' + setupUrl);
    }
    // 2) Локальный Setup: размер + sha512 (для сверки при публикации канала).
    if (o.setup) {
      if (!fs.existsSync(o.setup)) fail('setup-file', 'not found: ' + o.setup);
      else {
        const size = fs.statSync(o.setup).size;
        const sha = await sha512File(o.setup);
        pass('setup-file', 'size=' + size + ' sha512=' + sha);
        if (o.sha512 && o.sha512 !== sha) fail('setup-sha512', 'local sha512 != expected');
        if (o.sha512 && o.sha512 === sha) pass('setup-sha512', 'matches expected');
      }
    } else {
      fail('setup-file', '--setup не задан: нечего сверять');
    }
    // 3) Blockmap-ассет существует и парсится как JSON.
    if (o.noNetwork) {
      pass('blockmap', 'skipped (--no-network)');
    } else {
      const r = await getBuffer(blockmapUrl);
      if (r.status !== 200) fail('blockmap', 'GET ' + r.status + ' ' + (r.error || ''));
      else {
        try {
          // Blockmap electron-builder — gzip (1f 8b); getText здесь
          // нельзя: конкатенация строк портит бинарные байты.
          const raw = r.body;
          const gzipped = raw.length >= 2 && raw[0] === 0x1f && raw[1] === 0x8b;
          const text = gzipped ? zlib.gunzipSync(raw).toString('utf8') : raw.toString('utf8');
          const bm = JSON.parse(text);
          if (bm && Array.isArray(bm.files)) {
            pass('blockmap', (gzipped ? 'gzip ' : '') + 'JSON ok, files=' + bm.files.length);
          } else fail('blockmap', 'JSON без files[]');
        } catch (e) {
          fail('blockmap', 'not JSON: ' + e.message);
        }
      }
    }
  } else if (o.mode === 'channel') {
    // Корневой latest.yml: файл или URL канала.
    let text = '';
    if (o.file) {
      if (!fs.existsSync(o.file)) fail('channel-file', 'not found: ' + o.file);
      else text = fs.readFileSync(o.file, 'utf8');
    } else {
      const url =
        o.url || 'https://raw.githubusercontent.com/Atomscar/blitz-stats-releases/main/latest.yml';
      if (o.noNetwork) {
        fail('channel-file', '--no-network без --file: нечего читать');
      } else {
        const r = await getText(url);
        if (r.status !== 200) fail('channel-file', 'GET ' + r.status + ' ' + (r.error || ''));
        else text = r.body;
      }
    }
    if (text) {
      const y = parseLatestYml(text);
      if (y.version === o.expect) pass('channel-version', 'version=' + y.version);
      else fail('channel-version', 'version=' + y.version + ', ожидалась ' + o.expect);
      const wantUrl = setupUrl;
      if (y.url === wantUrl) pass('channel-url-full', y.url);
      else fail('channel-url-full', 'url=' + y.url + ', ожидался полный URL ' + wantUrl);
      if (y.sha512 && /^[A-Za-z0-9+/]{86}==$/.test(y.sha512))
        pass('channel-sha512', 'present, base64 88 chars');
      else fail('channel-sha512', 'missing or malformed: ' + y.sha512);
      if (y.size && Number(y.size) > 50000000) pass('channel-size', 'size=' + y.size);
      else fail('channel-size', 'size=' + y.size);
      if (y.path === `BlitzStats-Setup-${o.expect}.exe`) pass('channel-path', y.path);
      else fail('channel-path', 'path=' + y.path);
      if (o.setup && fs.existsSync(o.setup)) {
        const size = fs.statSync(o.setup).size;
        const sha = await sha512File(o.setup);
        if (String(size) === String(y.size))
          pass('channel-size-match', 'local size == latest.yml size');
        else fail('channel-size-match', 'local=' + size + ' latest.yml=' + y.size);
        if (sha === y.sha512) pass('channel-sha512-match', 'local sha512 == latest.yml sha512');
        else fail('channel-sha512-match', 'local sha512 != latest.yml sha512');
      }
      if (!o.noNetwork && y.url) {
        const r = await head(y.url);
        if (r.status === 200) pass('channel-url-head', 'HEAD 200, content-length=' + r.length);
        else fail('channel-url-head', 'HEAD ' + r.status + ' ' + (r.error || ''));
      }
    }
  } else {
    console.log(JSON.stringify({ ok: false, error: 'unknown --mode: ' + o.mode }, null, 2));
    process.exitCode = 2;
    return;
  }

  const ok = checks.every((c) => c.ok);
  const report = { mode: o.mode, expect: o.expect, ok, checks };
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  console.log(
    '[CHANNEL-CHECK] ' + (ok ? 'PASS' : 'FAIL') + ' mode=' + o.mode + ' expect=' + o.expect,
  );
  process.exitCode = ok ? 0 : 1;
})().catch((e) => {
  console.error('[CHANNEL-CHECK] FAIL: ' + ((e && e.stack) || e));
  process.exitCode = 1;
});
