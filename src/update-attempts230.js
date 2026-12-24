// update-attempts230.js — постоянный журнал попыток обновления 2.3.0.
// Переживает закрытие приложения и работу NSIS: этапы загрузки,
// запуска установщика, результата NSIS, первого запуска и integrity.
const fs = require('node:fs');
const path = require('node:path');
const Core = require('./update-attempts-core230.js');
const { parseInstallerMarker } = Core; // П25BY-OA01: readMarker зовёт парсер голым именем
const { createJournal } = require('./update-journal230.js');
// Проводка main: record/classify/marker без раздувания main.js.
function createRecorder(deps) {
  const d = deps && typeof deps === 'object' ? deps : {};
  const journal = d.journal;
  const note = typeof d.note === 'function' ? d.note : () => {};
  const log = typeof d.log === 'function' ? d.log : () => {};
  function record(event, startNew) {
    try {
      const context = typeof d.getContext === 'function' ? d.getContext() || {} : {};
      const src = Object.assign({}, context, event || {});
      const active = journal.activeAttempt();
      // П27FF-VX04: record с чужой toVersion не мутирует активную
      // попытку — прежняя закрывается version-changed в ensure и
      // начинается новая, как при явном старте.
      const srcTo = typeof src.toVersion === 'string' ? src.toVersion.split('+')[0] : null;
      const activeTo =
        active && typeof active.toVersion === 'string' ? active.toVersion.split('+')[0] : null;
      if (active && !startNew && srcTo && activeTo && srcTo !== activeTo)
        return journal.ensure(src);
      if (active && !startNew) return journal.record(active.attemptId, src);
      if (startNew || src.start === true) return journal.ensure(src);
      return null;
    } catch (e) {
      note(e);
      return null;
    }
  }
  function readMarker(attempt) {
    if (!attempt?.attemptId || !d.installDir) return null;
    const fileName = Core.markerFileName(attempt.attemptId);
    if (!fileName) return null;
    // П25CD-OR03: маркер backup по построению NSIS — снимок
    // installer-started до swap, он никогда не обновляется.
    // Промежуточные фазы из backup/staging текущим доказательством
    // не считаются: без маркера папки установки честный итог —
    // unknown, а не terminal partial по устаревшему снимку.
    // Терминальные фазы (completed/failed/cancelled) из backup/
    // staging — доказательство, выбирается самая поздняя фаза.
    const dirs = [d.installDir, d.installDir + '.blitz-backup', d.installDir + '.blitz-staging'];
    const phaseRank = {
      'installer-started': 1,
      'staging-ready': 2,
      swapped: 3,
      completed: 4,
      failed: 4,
      cancelled: 4,
    };
    let best = null;
    const terminalPhases = new Set(); // П25CS-QG03
    const terminalExitCodes = new Set(); // П27FF-VX09
    for (let i = 0; i < dirs.length; i++) {
      try {
        // П24AT-LH04: marker капнут как журнал (1 МиБ): раздутый файл
        // не грузится целиком в память на старте классификации.
        const markerPath = path.join(dirs[i], fileName);
        if (fs.statSync(markerPath).size > 1024 * 1024) continue;
        const marker = parseInstallerMarker(fs.readFileSync(markerPath, 'utf8'), {
          attemptId: attempt.attemptId,
          toVersion: attempt.toVersion,
        });
        if (!marker) continue;
        if (i > 0 && !(phaseRank[marker.phase] >= 4)) continue;
        if (phaseRank[marker.phase] >= 4) {
          terminalPhases.add(marker.phase);
          // П27FF-VX09: та же терминальная фаза с разным exitCode —
          // тот же спор доказательств, что разные фазы.
          terminalExitCodes.add(marker.phase + ':' + String(marker.exitCode));
        }
        if (!best || (phaseRank[marker.phase] || 0) > (phaseRank[best.phase] || 0)) best = marker;
      } catch (e) {
        if (e?.code !== 'ENOENT') note(e);
      }
    }
    // П25CS-QG03: разные терминальные фазы — спор доказательств,
    // честный null (unknown), не победа порядка каталогов.
    if (terminalPhases.size > 1) return null;
    if (terminalExitCodes.size > 1) return null; // П27FF-VX09
    return best;
  }
  // DH1719-LP06: marker результата после терминальной классификации
  // удаляется из папки установки, staging и backup — итог уже в
  // журнале, файлы не копятся годами. Сбой удаления запуск не роняет.
  // П27HL-YI10: marker — единственное доказательство итога, пока
  // журнал не записан: при saveError (будущая схема, ENOSPC) marker
  // не удаляется, после перезапуска итог восстановим.
  function journalSaved() {
    try {
      return !(journal && typeof journal.saveError === 'function' && journal.saveError());
    } catch (e) {
      note(e);
      return false;
    }
  }
  function removeMarkers(attempt) {
    if (!attempt?.attemptId || !d.installDir) return;
    if (!journalSaved()) return;
    const fileName = Core.markerFileName(attempt.attemptId);
    if (!fileName) return;
    for (const dir of [
      d.installDir,
      d.installDir + '.blitz-backup',
      d.installDir + '.blitz-staging',
    ]) {
      // П23MT234 (QC 00:59): сирота .tmp рядом с маркером убирается
      // вместе с ним в тех же трёх папках.
      for (const name of [fileName, fileName + '.tmp']) {
        try {
          fs.unlinkSync(path.join(dir, name));
        } catch (e) {
          if (e?.code !== 'ENOENT') note(e);
        }
      }
    }
  }
  function classify(integrityResult, manifestMissing) {
    try {
      // П24AZ-MA03: классифицируется попытка, ожидавшая первый запуск
      // (установщик запущен / приложение закрылось), а не последняя по
      // позиции: новая попытка checking не помечается unknown чужим
      // запуском, а старая не остаётся сиротой in-progress навсегда.
      // П24BK-NH02: при нескольких ожидающих классифицируется свежая.
      const awaiting = (journal.attempts() || [])
        .slice()
        .reverse()
        .find(
          (a) =>
            a &&
            !['completed', 'failed', 'cancelled', 'partial'].includes(a.outcome) &&
            ([
              'installer-launched',
              'app-quit',
              'installer-result',
              'first-launch',
              'integrity',
            ].includes(a.phase) ||
              // П25BY-OA02: попытка, похороненная ранней классификацией
              // в unknown до integrity, ждала первый запуск — поздняя
              // полная проверка обязана её доклассифицировать.
              (a.phase === 'unknown' &&
                a.outcome === 'unknown' &&
                Array.isArray(a.events) &&
                a.events.some((e) => e && ['first-launch', 'integrity'].includes(e.phase)))),
        );
      const last = awaiting || journal.lastAttempt();
      if (!last) return last;
      if (['completed', 'failed', 'cancelled', 'partial'].includes(last.outcome)) {
        removeMarkers(last); // DH1719-LP06: остаток прошлого запуска
        return last;
      }
      // П24BK-NH01: попытка не ждала первый запуск (checking/downloading/
      // verifying) — чужой запуск её не классифицирует в unknown.
      if (!awaiting) return last;
      const integrity = integrityResult
        ? {
            ok: integrityResult.ok === true,
            badCount: Array.isArray(integrityResult.bad) ? integrityResult.bad.length : null,
            missingCount: Array.isArray(integrityResult.bad)
              ? integrityResult.bad.filter((b) => b && b.reason === 'missing').length
              : null,
            // П25CW-QS05: extra-only не теряется между проверкой и
            // классификацией; проблемы подписи/свежести — issueCount.
            extraCount: Array.isArray(integrityResult.extra) ? integrityResult.extra.length : null,
            extraNames: Array.isArray(integrityResult.extra)
              ? integrityResult.extra.slice(0, 5)
              : [],
            issueCount:
              (Array.isArray(integrityResult.issues) ? integrityResult.issues.length : 0) +
              (integrityResult.signature && integrityResult.signature.ok === true ? 0 : 1),
            versionMismatch: integrityResult.versionMismatch || null,
            manifestMissing: manifestMissing === true,
          }
        : manifestMissing
          ? { ok: null, badCount: null, missingCount: null, manifestMissing: true }
          : null;
      const classified = journal.classifyFirstLaunch(last.attemptId, {
        currentVersion: d.currentVersion,
        marker: readMarker(last),
        integrity,
      });
      log(
        'update attempt classified: ' +
          last.fromVersion +
          ' -> ' +
          last.toVersion +
          ' outcome=' +
          classified?.outcome +
          ' installerPhase=' +
          (classified?.installerPhase || 'none'),
      );
      if (
        classified &&
        ['completed', 'failed', 'cancelled', 'partial'].includes(classified.outcome)
      )
        removeMarkers(last); // DH1719-LP06
      if (typeof d.onClassified === 'function') d.onClassified(classified);
      return classified;
    } catch (e) {
      note(e);
      return null;
    }
  }
  return { record, classify, readMarker };
}

module.exports = Object.freeze({
  PHASES: Core.PHASES,
  MODES: Core.MODES,
  OUTCOMES: Core.OUTCOMES,
  MARKER_PHASES: Core.MARKER_PHASES,
  PHASE_LABELS: Core.PHASE_LABELS,
  createJournal,
  createRecorder,
  markerFileName: Core.markerFileName,
  parseInstallerMarker: Core.parseInstallerMarker,
  publicAttempt: Core.publicAttempt,
  summaryText: Core.summaryText,
  viewModel: Core.viewModel,
}); // DH0206D17-ZLY07
