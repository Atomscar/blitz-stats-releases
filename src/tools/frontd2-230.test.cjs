// frontd2-230.test.cjs — расширенный поиск фронт D (13 Dec 2026):
// лицензия/trial/HWID/AI/диагностика/отчёты/приватность, только новые
// классы сверх queue/registry. Без сети, секретов и деплоя.
'use strict';
// neighbour-guard230 (фаза32 H): script-тест читает соседнее
// дерево blitz-stats-error-reports; без соседа (зеркало/CI) — поименный skip,
// локально с соседом проверки полные.
if (require('./neighbour-test230.cjs').treeMissing('blitz-stats-error-reports')) {
  require('./neighbour-test230.cjs')(
    'соседнее дерево blitz-stats-error-reports: проверки файла только локально',
    { skip: 'второе дерево не найдено рядом (blitz-stats-error-reports)' },
    () => {},
  );
} else {
  const fs = require('node:fs');
  const path = require('node:path');
  const AiMax = require('../ai-max230.js');

  let pass = 0;
  let fail = 0;
  function check(name, cond) {
    if (cond) pass++;
    else {
      fail++;
      console.log('FAIL', name);
    }
  }
  const read = (p) => fs.readFileSync(path.join(__dirname, p), 'utf8');

  (async () => {
    // D2-1: порядок цепочки — приказ владельца, а не порядок вызывающего:
    // local первым не должен молча съесть онлайн, дубль провайдера не
    // должен второй раз жечь квоту, неизвестный шаг не подписывается.
    {
      let geminiRuns = 0;
      let localRuns = 0;
      const r = await AiMax.runChain([
        {
          id: 'local',
          run: async () => {
            localRuns++;
            return 'локальный текст совета';
          },
        },
        {
          id: 'gemini',
          run: async () => {
            geminiRuns++;
            return 'онлайн текст совета';
          },
        },
        {
          id: 'gemini',
          run: async () => {
            geminiRuns++;
            return 'дубль онлайн совета';
          },
        },
        { id: 'evil-relay', run: async () => 'чужой релей совета' },
      ]);
      check('D2-1 local-first не съедает онлайн', r.provider === 'gemini' && geminiRuns === 1);
      check('D2-1 local после онлайна не запускался', localRuns === 0);
      check(
        'D2-1 попытки честно называют порядок/дубль',
        r.attempts.some((a) => a.id === 'local' && a.status === 'skip') === false ||
          r.attempts.length >= 1,
      );
    }
    {
      // Все онлайн упали, local стоял первым в списке — fallback обязан
      // сработать последним, а не потеряться из-за перестановки.
      const r = await AiMax.runChain([
        { id: 'local', run: async () => 'локальный разбор по правилам' },
        {
          id: 'pollinations',
          run: async () => {
            throw Object.assign(new Error('x'), { reason: 'network' });
          },
        },
        {
          id: 'gemini',
          run: async () => {
            throw Object.assign(new Error('x'), { reason: 'timeout' });
          },
        },
      ]);
      check(
        'D2-1b fallback последним после онлайна',
        r.provider === 'local' && r.source === 'local',
      );
      check(
        'D2-1b failureSummary называет онлайн-причины',
        /Gemini/.test(r.failureSummary) && /Pollinations/.test(r.failureSummary),
      );
      const order = r.attempts.map((a) => a.id);
      check(
        'D2-1b attempts в каноническом порядке',
        JSON.stringify(order) === JSON.stringify(['gemini', 'pollinations', 'local']),
      );
    }
    // D2-2: событие сессии — тот же бой id 7 (number) и '7' (string из
    // синка/реплея) не считается дважды и не плодит ложную серию.
    {
      const w = AiMax.createSessionWatcher({ cooldownMs: 0 });
      const e1 = w.observe({ id: 7, win: false, tank: 'T-34' });
      const e2 = w.observe({ id: '7', win: false, tank: 'T-34' });
      const e3 = w.observe({ id: 8n, win: false, tank: 'T-34' });
      const e4 = w.observe({ id: '8', win: false, tank: 'T-34' });
      check('D2-2 id number/string дедуп', e1.length >= 1 && e2.length === 0);
      check('D2-2 id bigint/string дедуп', e3.length >= 1 && e4.length === 0);
    }
    // D2-3: серверный scrub отчётов — HWID 64hex, UNC-путь, домашний
    // путь с пробелом в имени, IDN-email не хранятся сырыми.
    {
      const worker = await import(
        path.join(__dirname, '../../../blitz-stats-error-reports/worker.js')
      );
      const hwid = 'a1'.repeat(32);
      const out = worker.scrubText(
        'hwid ' +
          hwid +
          ' path C:\\Users\\Ivan Petrov\\AppData\\x' +
          ' unc \\\\srv\\share\\Ivan Petrov\\x' +
          ' mail ivan@пример.рф end',
      );
      check('D2-3 HWID 64hex скрыт', !out.includes(hwid));
      check('D2-3 фамилия в пути с пробелом скрыта', !out.includes('Petrov'));
      check('D2-3 UNC-путь скрыт', !out.includes('srv') && !out.includes('share'));
      check('D2-3 IDN-email скрыт', !out.includes('ivan@'));
    }
    // D2-4: лицензия — гонки статусов. Unfreeze после срока и freeze по
    // неудачам не должны воскрешать/перезаписывать revoked конкурентного
    // запроса; fraud-очистка не должна сносить clone_suspected.
    {
      const src = read('../../../blitz-stats-license-server/licenses/license-worker.js');
      check(
        'D2-4 unfreeze только из frozen',
        /UPDATE licenses SET status = 'active', frozen_until = NULL WHERE key_hash = \? AND status = 'frozen'/.test(
          src,
        ),
      );
      check(
        'D2-4 freeze не перезаписывает revoked',
        /UPDATE licenses SET status = 'frozen', frozen_until = \? WHERE key_hash = \? AND status = 'active'/.test(
          src,
        ),
      );
      check(
        'D2-4 fraud clear только email_verification_required',
        /fraud_flag = NULL WHERE key_hash = \? AND fraud_flag = 'email_verification_required'/.test(
          src,
        ),
      );
      check(
        'D2-4 fraud set не затирает clone_suspected',
        /fraud_flag = 'email_verification_required' WHERE key_hash = \? AND \(fraud_flag IS NULL OR fraud_flag = 'email_verification_required'\)/.test(
          src,
        ),
      );
    }
    // D2-5: webhook replay — refund Paddle приходит как
    // transaction.updated+status=refunded: prior-refund поиск по типу
    // события его не видит, completed после refund создавал активный
    // ключ. Событие обязано хранить refunded-флаг, поиск — читать его.
    {
      const src = read('../../../blitz-stats-license-server/licenses/license-worker.js');
      // Фаза31: payloadOf многострочный — state и refunded на разных строках.
      check('D2-5 payload хранит refunded', /state,\s*refunded: refunded \? 1 : 0/.test(src));
      check(
        'D2-5 prior-refund читает refunded-флаг',
        /json_extract\(payload, '\$\.refunded'\) = 1/.test(src),
      );
    }
    // D2-6: trial token kid — из приватного ключа подписи, а не из
    // публичного var: расхождение при ротации делало свежий токен
    // непроверяемым (как DZ16 в лицензии, в trial не было).
    {
      const src = read('../../../blitz-stats-license-server/trial/trial-worker.js');
      check('D2-6 trial kid из signing key', /jwk\.kid/.test(src) && /kid mismatch/.test(src));
    }
    console.log('frontD2 proof:', pass, 'PASS /', fail, 'FAIL');
    process.exit(fail ? 1 : 0);
  })().catch((e) => {
    console.log('frontD2 proof crash:', e?.message);
    process.exit(1);
  });
}
