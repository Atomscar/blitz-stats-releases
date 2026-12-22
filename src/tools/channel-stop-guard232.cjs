'use strict';
/* channel-stop-guard232.cjs — QC 22 Dec 2026 11:39 CET, P2:
 * аварийная остановка канала не была привязана к версии из запроса:
 * workflow channel-stop.yml содержимое channel-stop-request.txt не
 * читал, останавливал любую текущую версию и запускался по правке
 * самого файла workflow — устаревший запрос 2.3.1 при канале 2.3.2
 * остановил бы раздачу 2.3.2 без нового приказа владельца.
 *
 * Страж читает запрос поименно (version, reason, status) и сверяет
 * версию запроса с текущей версией latest.yml:
 *  - status: executed — запрос уже исполнен, канал не трогаем (выход 0,
 *    поименный no-op; workflow обязан пропустить шаги остановки);
 *  - версия запроса != версии канала — поименный отказ, выход 1;
 *  - нет версии или причины в запросе — поименный отказ, выход 1;
 *  - совпадение — остановка разрешена, выход 0.
 * Legacy-форма «stop rollout X.Y.Z, ...» читается как version+reason,
 * чтобы старый запрос не стал молчаливым пропуском.
 *
 * QC 22 Dec 2026 12:33 CET, P3 (остаток класса): дубли полей запроса
 * страж не отклонял, а брал первое вхождение — запрос текущей версии
 * со статусами «executed», затем «pending» давал тихий пропуск
 * остановки при зелёном workflow: дописанный свежий статус без удаления
 * старого молча отменял аварийную остановку. Теперь дубль любого из
 * полей version/reason/status — поименный отказ, неоднозначный запрос
 * не решается первым полем. */
const fs = require('node:fs');

function parseStopRequest(text) {
  const src = String(text || '');
  const fields = (name) => {
    const out = [];
    const re = new RegExp('^' + name + ':\\s*(.+)$', 'gm');
    let m = re.exec(src);
    while (m) {
      out.push(m[1].trim());
      m = re.exec(src);
    }
    return out;
  };
  const versions = fields('version');
  const reasons = fields('reason');
  const statuses = fields('status');
  const duplicates = [];
  if (versions.length > 1) duplicates.push('version');
  if (reasons.length > 1) duplicates.push('reason');
  if (statuses.length > 1) duplicates.push('status');
  let version = versions[0] || '';
  let reason = reasons[0] || '';
  const status = (statuses[0] || '').toLowerCase();
  if (!version) {
    const legacy = src.match(/stop rollout\s+(\d+\.\d+\.\d+)/i);
    if (legacy) {
      version = legacy[1];
      if (!reason) reason = src.trim().split('\n')[0].trim();
    }
  }
  return { version, reason, status, duplicates };
}

function channelVersion(latestYmlText) {
  const m = String(latestYmlText || '').match(/^version:\s*(\S+)\s*$/m);
  return m ? m[1] : '';
}

/* Возвращает {action: 'stop'|'noop'|'refuse', message} — чисто, без IO. */
function decideStop(requestText, latestYmlText) {
  const req = parseStopRequest(requestText);
  const current = channelVersion(latestYmlText);
  if (!current) {
    return {
      action: 'refuse',
      message: 'channel-stop: в latest.yml нет версии канала — остановка запрещена',
    };
  }
  if (req.duplicates.length) {
    return {
      action: 'refuse',
      message:
        'channel-stop: в запросе остановки дублируются поля ' +
        req.duplicates.join(', ') +
        ' — неоднозначный запрос отклонён поименно, остановка запрещена, канал ' +
        current +
        ' не тронут; оставь по одной строке каждого поля',
    };
  }
  if (!req.version) {
    return {
      action: 'refuse',
      message:
        'channel-stop: в channel-stop-request.txt нет версии (version:) — остановка запрещена, канал ' +
        current +
        ' не тронут',
    };
  }
  if (!req.reason) {
    return {
      action: 'refuse',
      message:
        'channel-stop: в запросе остановки ' +
        req.version +
        ' нет причины (reason:) — остановка запрещена, канал ' +
        current +
        ' не тронут',
    };
  }
  if (req.status === 'executed') {
    return {
      action: 'noop',
      message:
        'channel-stop: запрос остановки ' +
        req.version +
        ' уже исполнен (status: executed) — канал ' +
        current +
        ' не трогаем',
    };
  }
  if (req.version !== current) {
    return {
      action: 'refuse',
      message:
        'channel-stop: запрос остановки версии ' +
        req.version +
        ' не совпадает с текущей версией канала ' +
        current +
        ' — отказ, раздача ' +
        current +
        ' не остановлена',
    };
  }
  return {
    action: 'stop',
    message:
      'channel-stop: запрос остановки ' +
      req.version +
      ' совпадает с каналом, причина: ' +
      req.reason,
  };
}

function main(argv) {
  const requestPath = argv[2] || 'channel-stop-request.txt';
  const latestPath = argv[3] || 'latest.yml';
  let requestText = '';
  try {
    requestText = fs.readFileSync(requestPath, 'utf8');
  } catch {
    console.error(
      '::error::channel-stop: нет файла запроса ' +
        requestPath +
        ' — остановка без поименного запроса запрещена',
    );
    return 1;
  }
  let latestText = '';
  try {
    latestText = fs.readFileSync(latestPath, 'utf8');
  } catch {
    console.error('::error::channel-stop: нет ' + latestPath + ' — остановка запрещена');
    return 1;
  }
  const decision = decideStop(requestText, latestText);
  if (decision.action === 'refuse') {
    console.error('::error::' + decision.message);
    return 1;
  }
  console.log(decision.message);
  /* Машинный выход для workflow: stop=true только при настоящем стопе. */
  if (process.env.GITHUB_OUTPUT) {
    fs.appendFileSync(
      process.env.GITHUB_OUTPUT,
      'stop=' + (decision.action === 'stop' ? 'true' : 'false') + '\n',
    );
  }
  return 0;
}

if (require.main === module) {
  process.exit(main(process.argv));
}

module.exports = { parseStopRequest, channelVersion, decideStop };
