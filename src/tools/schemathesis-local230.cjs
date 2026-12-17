'use strict';
// schemathesis-local230.cjs — ПDAST9: Schemathesis локально и бесплатно.
// Поднимает три Worker'а в Miniflare (workerd + локальная D1, фейковые
// секреты, outbound AI перехватывается моком 402 — внешние сети и прод
// не трогаются) и гоняет schemathesis по openapi.json каждого дерева.
// Нет бинаря schemathesis нужной версии = FAIL с действием (SKIP не
// зелёный). Воспроизводимая среда: Python 3.12, hash-пин всех пакетов,
// venv в .tools (НЕ /tmp: tmpfs мал, venv не влезал — QC красный по
// среде при локально зелёном):
//   python3.12 -m venv .tools/schemathesis-venv
//   .tools/schemathesis-venv/bin/pip install --require-hashes -r .github/schemathesis-requirements.txt
// Бинарь: SCHEMATHESIS_BIN, .tools/schemathesis-venv, PATH. Seed фиксирован.
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');

const PINNED_VERSION = '4.35.3';
const SEED = '230230';

const WORKSPACE = path.resolve(__dirname, '..', '..', '..');
const TARGETS = [
  { tree: 'blitz-stats-license-server', port: 18787 },
  { tree: 'blitz-stats-ai-gateway', port: 18788 },
  { tree: 'blitz-stats-error-reports', port: 18789 },
];
const text = (value) => ({ type: 'text', value });
const ADMIN = 'proof-admin-token-0123456789abcdef';
const SALT = 'proof-hash-salt-0123456789abcdef';

function loadMiniflare() {
  const p = path.join(WORKSPACE, 'blitz-stats-ai-gateway', 'node_modules', 'miniflare');
  if (!fs.existsSync(p)) throw new Error('miniflare не найден: ' + p + ' (npm ci в ai-gateway)');
  return require(p).Miniflare;
}

async function make(Miniflare, name, port, scriptFile, schemaFiles, extraEnv, dev) {
  const pair = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
  const priv = JSON.stringify(await crypto.subtle.exportKey('jwk', pair.privateKey));
  const pub = JSON.stringify(await crypto.subtle.exportKey('jwk', pair.publicKey));
  const mf = new Miniflare({
    host: '127.0.0.1',
    port,
    workers: [
      {
        ...(dev ? { dev } : {}),
        config: {
          name,
          compatibilityDate: '2026-12-10',
          manifest: {
            mainModule: 'index.js',
            modules: { 'index.js': { type: 'esm', contents: fs.readFileSync(scriptFile, 'utf8') } },
          },
          env: {
            DB: { type: 'd1', name: name + '-db' },
            ADMIN_TOKEN: text(ADMIN),
            HASH_SALT: text(SALT),
            IP_HASH_SALT: text(SALT),
            ED25519_PRIVATE_KEY_JWK: text(priv),
            ED25519_PUBLIC_KEY_JWK: text(pub),
            CREEM_WEBHOOK_SECRET: text('proof-creem-secret-0123456789'),
            PADDLE_WEBHOOK_SECRET: text('proof-paddle-secret-0123456789'),
            ...(extraEnv || {}),
          },
        },
      },
    ],
  });
  await mf.ready;
  const db = await mf.getD1Database('DB');
  for (const sf of schemaFiles) {
    const sql = fs.readFileSync(sf, 'utf8').replace(/--.*$/gm, '');
    const stmts = sql
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean);
    if (stmts.length) await db.batch(stmts.map((s) => db.prepare(s)));
  }
  return mf;
}

function proxy(port, routePort) {
  const srv = http.createServer((req, res) => {
    const headers = { ...req.headers, 'cf-connecting-ip': '203.0.113.7' };
    delete headers.host;
    const up = http.request(
      { host: '127.0.0.1', port: routePort(req.url), path: req.url, method: req.method, headers },
      (ur) => {
        res.writeHead(ur.statusCode, ur.headers);
        ur.pipe(res);
      },
    );
    up.on('error', (e) => {
      res.writeHead(502, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: false, reason: 'proxy_error', error: e.message }));
    });
    req.pipe(up);
  });
  return new Promise((resolve) => srv.listen(port, '127.0.0.1', () => resolve(srv)));
}

async function startHarness() {
  const Miniflare = loadMiniflare();
  const at = (...parts) => path.join(WORKSPACE, ...parts);
  const workers = [];
  workers.push(
    await make(
      Miniflare,
      'lic-schema',
      18791,
      at('blitz-stats-license-server', 'licenses', 'license-worker.js'),
      [at('blitz-stats-license-server', 'licenses', 'schema.sql')],
    ),
  );
  workers.push(
    await make(
      Miniflare,
      'trial-schema',
      18792,
      at('blitz-stats-license-server', 'trial', 'trial-worker.js'),
      [at('blitz-stats-license-server', 'trial', 'schema.sql')],
    ),
  );
  workers.push(
    await make(
      Miniflare,
      'ai-schema',
      18788,
      at('blitz-stats-ai-gateway', 'dist', 'worker.js'),
      [
        at('blitz-stats-ai-gateway', 'migrations', '0001_init.sql'),
        at('blitz-stats-ai-gateway', 'migrations', '0002_daily_indexes.sql'),
      ],
      { AI: { type: 'ai' } },
      {
        outboundService: {
          type: 'fetcher',
          handler: async () => Response.json({ error: 'local_mock_no_external' }, { status: 402 }),
        },
      },
    ),
  );
  workers.push(
    await make(
      Miniflare,
      'err-schema',
      18789,
      at('blitz-stats-error-reports', 'worker.js'),
      [at('blitz-stats-error-reports', 'schema.sql')],
      { AE: { type: 'analytics-engine-dataset', name: 'rum' } },
    ),
  );
  const srv = await proxy(18787, (u) => (u.startsWith('/trial') ? 18792 : 18791));
  return {
    async dispose() {
      srv.close();
      for (const mf of workers) await mf.dispose();
    },
  };
}

function findSchemathesis() {
  const repoRoot = path.resolve(__dirname, '..', '..');
  const candidates = [
    process.env.SCHEMATHESIS_BIN,
    path.join(repoRoot, '.tools', 'schemathesis-venv', 'bin', 'schemathesis'),
    path.join(repoRoot, '.tools', 'schemathesis-venv', 'Scripts', 'schemathesis.exe'),
    'schemathesis',
  ].filter(Boolean);
  for (const c of candidates) {
    // SCHEMATHESIS_BIN исполняется как есть — только бинарь schemathesis*.
    if (!/^schemathesis(\.exe)?$/.test(path.basename(c))) continue;
    if (c.includes('/') && !fs.existsSync(c)) continue;
    // Чужая версия = не та среда: QC/локально обязаны совпадать.
    const v = spawnSync(c, ['--version'], { encoding: 'utf8', timeout: 30000 });
    const out = String(v.stdout || '') + String(v.stderr || '');
    if (v.status !== 0 || !out.includes(PINNED_VERSION)) continue;
    return c;
  }
  return null;
}

function runOne(bin, target) {
  return new Promise((resolve) => {
    const cwd = path.join(WORKSPACE, target.tree);
    // bin проверен в findSchemathesis (имя schemathesis*).
    const args = [
      'run',
      '--url',
      'http://127.0.0.1:' + target.port,
      '--phases',
      'examples,coverage,fuzzing',
      '--max-examples',
      '30',
      '--seed',
      SEED,
      'openapi.json',
    ];
    const child = spawn(bin, args, { cwd, stdio: 'inherit' }); // nosemgrep: blitz-no-shell-open-unchecked
    child.on('error', (e) => resolve({ target, ok: false, error: e.message }));
    child.on('close', (code) => resolve({ target, ok: code === 0, code }));
  });
}

async function main() {
  const bin = findSchemathesis();
  if (!bin) {
    console.error(
      'FAIL schemathesis ' +
        PINNED_VERSION +
        ' не найден (SKIP не зелёный): python3.12 -m venv .tools/schemathesis-venv && .tools/schemathesis-venv/bin/pip install --require-hashes -r .github/schemathesis-requirements.txt',
    );
    process.exit(1);
  }
  const harness = await startHarness();
  let failed = 0;
  try {
    for (const target of TARGETS) {
      console.log('[schemathesis] ' + target.tree + ' http://127.0.0.1:' + target.port);
      const r = await runOne(bin, target);
      console.log(
        '[schemathesis] ' + target.tree + ': ' + (r.ok ? 'PASS' : 'FAIL ' + (r.code ?? r.error)),
      );
      if (!r.ok) failed++;
    }
  } finally {
    await harness.dispose();
  }
  console.log('[schemathesis] итог: ' + (TARGETS.length - failed) + '/' + TARGETS.length + ' PASS');
  process.exit(failed ? 1 : 0);
}

if (require.main === module) {
  main().catch((e) => {
    console.error('FAIL schemathesis-local230: ' + String(e?.message || e));
    process.exit(1);
  });
}

module.exports = { TARGETS, findSchemathesis, WORKSPACE, PINNED_VERSION, SEED };
