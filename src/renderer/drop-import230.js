'use strict';
// drop-import230.js — ПРЕП230: drag-and-drop реплеев (файлы и папки) в окно
// приложения. Вынесено дословно из inline renderer/index.html 21 Dec 2026:
// тест аудита разметки (html-taint) красный по росту inlineBytes после
// ремонта локализации перетаскивания (П21DROP), потолок только вниз —
// код ужат выносом в модуль, а не подъёмом потолка. Грузится обычным
// script-тегом сразу после основного inline-скрипта, порядок и глобалы
// (tr, load, updateMsg, noteSwallowedError, IS_WIDGET) те же.
// ПРЕП230: drag-and-drop реплеев (файлы и папки) в окно приложения.
(function () {
  if (window.__replayDrop230) return;
  window.__replayDrop230 = true;
  var trDrop = function (k, ru, vars) {
    var s = tr(k, ru);
    if (vars)
      Object.keys(vars).forEach(function (n) {
        s = s.split('{' + n + '}').join(String(vars[n]));
      });
    return s;
  }; // П21DROP
  var hasFilesR = function (e) {
    return !!(
      e.dataTransfer &&
      e.dataTransfer.types &&
      Array.from(e.dataTransfer.types).includes('Files')
    );
  };
  // DH1449-IS04: drop ссылки вне редактируемых полей — guard как в web
  // (GK05) плюс видимое сообщение, а не молчаливая блокировка навигации.
  var dropLinkOutside = function (e) {
    if (!e.dataTransfer || !e.dataTransfer.types) return false;
    var t = Array.from(e.dataTransfer.types);
    if (!t.includes('text/uri-list')) return false;
    var el = e.target;
    return !(el && el.closest && el.closest('input,textarea,[contenteditable]'));
  }; // П29QT29-QT05 text/html без uri-list — выделенный текст, не ссылка
  window.addEventListener('dragover', function (e) {
    if (dropLinkOutside(e)) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'none';
    } else if (hasFilesR(e)) e.preventDefault();
  }); // П29QT29-QT08 курсор отказа /* П23R-BA07: drag текста в поля жив */
  var __fileDragDepthZAH = 0;
  window.addEventListener('dragenter', function (e) {
    if (hasFilesR(e) && !(typeof IS_WIDGET !== 'undefined' && IS_WIDGET)) {
      __fileDragDepthZAH++;
      document.body.classList.add('file-drop-target');
    }
  });
  window.addEventListener('dragleave', function () {
    if (--__fileDragDepthZAH <= 0) {
      __fileDragDepthZAH = 0;
      document.body.classList.remove('file-drop-target');
    }
  });
  window.addEventListener('drop', function () {
    __fileDragDepthZAH = 0;
    document.body.classList.remove('file-drop-target');
  }); /* DH0949D16-ZAH07 подсветка принимающего окна, снимается на dragleave/drop */
  window.addEventListener('drop', function (e) {
    if (!hasFilesR(e) && dropLinkOutside(e)) {
      e.preventDefault();
      updateMsg = trDrop(
        'drop.linkExe',
        'Ссылка сюда не импортируется — перетащите файл реплея .wotbreplay или пакет данных .json.',
      );
      load();
    }
  });
  // П23S-BD09/BD03: прогресс импорта и результат argv/open-file импорта.
  if (window.blitz && window.blitz.onImportReplaysProgress)
    window.blitz.onImportReplaysProgress(function (pr) {
      if (!pr) return;
      var text = trDrop(
        'drop.replayProgress',
        'Импорт реплеев: обработано {done}{of}, добавлено {added}{cancelled}.',
        {
          done: pr.processed || 0,
          of: pr.total ? trDrop('drop.ofTotal', ' из {total}', { total: pr.total }) : '',
          added: pr.added || 0,
          cancelled: pr.cancelled ? trDrop('drop.cancelledSuffix', ' (отменён)') : '',
        },
      );
      var el = document.getElementById('replayImportMsg');
      if (el) el.textContent = text;
      updateMsg = text;
    });
  if (window.blitz && window.blitz.onReplayImportResult)
    window.blitz.onReplayImportResult(function (r) {
      updateMsg =
        r && r.ok !== false
          ? trDrop(
              'drop.replayResult',
              'Импорт реплея: добавлено {added}, уже были {skipped}, не удалось {failed}{ignored}.',
              {
                added: r.added || 0,
                skipped: r.skipped || 0,
                failed: r.failed || 0,
                ignored: r.ignored
                  ? trDrop('drop.ignoredSuffix', ', пропущено: {n}', { n: r.ignored })
                  : '',
              },
            )
          : trDrop('drop.replayFailed', 'Импорт реплея не удался') +
            (r && r.message ? ': ' + r.message : '.');
      load();
    });
  window.addEventListener('drop', async function (e) {
    if (!hasFilesR(e)) return;
    e.preventDefault();
    // DH1534-JE04: один импорт за раз — повторный drop во время импорта
    // честно отклоняется, а не запускает параллельный импорт.
    // П23AV-EB06: в виджете/настройках виджета drop не импортирует молча
    // и не перерисовывает панель с несохранённым вводом.
    if (
      (typeof IS_WIDGET !== 'undefined' && IS_WIDGET) ||
      (typeof IS_WIDGET_SETTINGS !== 'undefined' && IS_WIDGET_SETTINGS)
    ) {
      /* П25BX-NY05: не тишина — видимая плашка без перерисовки панели */ var __wdm =
        document.getElementById('widgetDropMsg');
      if (!__wdm) {
        __wdm = document.createElement('div');
        __wdm.id = 'widgetDropMsg';
        __wdm.setAttribute('role', 'status');
        __wdm.style.cssText =
          'position:fixed;left:8px;right:8px;bottom:8px;z-index:1200;background:#1c2634;color:#e8edf3;border:1px solid #2a3648;border-radius:8px;padding:8px 10px;font-size:12px';
        document.body.appendChild(__wdm);
      }
      __wdm.textContent = trDrop(
        'drop.widgetMsg',
        'Файл сюда не импортируется — бросьте его в главное окно Blitz Stats.',
      );
      __wdm.style.display = 'block';
      clearTimeout(window.__widgetDropMsgT);
      window.__widgetDropMsgT = setTimeout(function () {
        __wdm.style.display = 'none';
      }, 5000);
      if (typeof announceLive === 'function') announceLive(__wdm.textContent);
      return;
    }
    if (window.__dropBusy) {
      updateMsg = trDrop(
        'drop.busy',
        'Импорт уже идёт — дождитесь его окончания и бросьте файлы ещё раз.',
      );
      load();
      return;
    }
    // П27EV-VN09: несохранённый ввод парольных полей (не маска из точек)
    // захватывается до импорта и возвращается после перерисовки, а не
    // стирается молча load() (снимок формы пароли не хранит).
    var pwCapEV = {};
    document.querySelectorAll('input[type="password"][id]').forEach(function (el) {
      if (el.value && !/^\u2022+$/.test(el.value.trim())) pwCapEV[el.id] = el.value;
    });
    window.__dropBusy = true;
    // П24AV (QC 24 Dec 2026 09:24): уже применённое переживает отказ —
    // пакеты поименно и лицензия в routedMsg, счётчики завершённых пачек
    // реплеев в dropAgg; общий catch дописывает их, а не стирает итог.
    var routedMsg = '';
    var dropAgg = null;
    var dropBatchesDone = 0;
    var dropFailedBatches = 0;
    var dropFailedBatchPaths = 0;
    var dropFirstBatchErr = '';
    var dropVirtualMsg = '';
    var replaySummaryOf = (agg) => {
      return (
        trDrop(
          'drop.droppedSummary',
          'Перетащено реплеев: добавлено {added}, уже были {skipped}, в карантине {quarantined}, не удалось {failed}{ignored}{deep}.',
          {
            added: agg.added,
            skipped: agg.skipped,
            quarantined: agg.quarantined,
            failed: agg.failed,
            ignored: agg.ignored
              ? trDrop('drop.ignoredNonReplay', ', пропущено не реплеев: {n}', { n: agg.ignored })
              : '',
            deep: agg.truncatedDirs
              ? trDrop('drop.deepDirs', ', слишком глубоких папок пропущено: {n}', {
                  n: agg.truncatedDirs,
                })
              : '',
          },
        ) + (agg.message ? ' ' + agg.message : '')
      );
    };
    var batchFailNoteOf = () => {
      return dropFailedBatches
        ? trDrop(
            'drop.replayBatchesFailed',
            ' Не обработано пачек реплеев: {batches} (путей в них: {paths}), первая ошибка: {msg}. Остальные пачки обработаны отдельно, уже добавленные бои сохранены.',
            {
              batches: dropFailedBatches,
              paths: dropFailedBatchPaths,
              msg: dropFirstBatchErr,
            },
          )
        : '';
    };
    try {
      var files = e.dataTransfer && e.dataTransfer.files ? Array.from(e.dataTransfer.files) : [];
      var paths = files
        .map(function (f) {
          return window.blitz && window.blitz.pathForFile ? window.blitz.pathForFile(f) : '';
        })
        .filter(function (x) {
          return String(x).trim().length > 0;
        }); /* ПDH0144D16-TD04 путь не trim-ится: хвостовой пробел имени значим под long-path */
      // П23AV-EB04: маршрутизация по расширению, как web: JSON-пакет —
      // importStats с подтверждением, .blitz-license — importLicense.
      // DH1534-JE03: виртуальные файлы без пути на диске учитываются
      // поименно в итоге и рядом с JSON/лицензией, а не теряются молча.
      var cleanDropNameUL = function (n) {
        return (
          Array.from(
            String(n == null ? trDrop('drop.fileFallback', 'файл') : n).replace(
              // biome-ignore lint/suspicious/noControlCharactersInRegex: управляющие/bidi символы в имени файла вырезаются намеренно
              /[\u0000-\u001F\u007F-\u009F\u061C\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF\u00AD]/g,
              ' ',
            ),
          )
            .slice(0, 128)
            .join('') || trDrop('drop.fileFallback', 'файл')
        );
      }; // П30UL01 имя файла в подтверждении/итоге без bidi/управляющих/невидимок
      var virtualFilesAll = files.filter(function (f) {
        return !(
          window.blitz &&
          window.blitz.pathForFile &&
          String(window.blitz.pathForFile(f) || '').trim()
        );
      });
      var virtualMsgOf = function (virtualFiles) {
        return virtualFiles.length
          ? trDrop(
              'drop.virtual',
              ' Пропущено без пути на диске: {n} ({names}{more}) — сохраните их на диск и перетащите снова.',
              {
                n: virtualFiles.length,
                names: virtualFiles
                  .slice(0, 3)
                  .map(function (f) {
                    return cleanDropNameUL(f.name);
                  })
                  .join(', '),
                more:
                  virtualFiles.length > 3
                    ? trDrop('drop.moreSuffix', ' и ещё {n}', { n: virtualFiles.length - 3 })
                    : '',
              },
            )
          : '';
      };
      var jsonFiles = files.filter(function (f) {
        return /\.json[. ]*$/i.test(f.name || '');
      }); /* DH0949D16-ZAH03 хвостовые [. ] не прячут .json, как лицензию */
      /* ПDH0144D16-TD09: переименованный пакет (.txt/без расширения) — по содержимому после того же peek-подтверждения ниже */
      var __candTD = files
        .filter(function (f) {
          return (
            !/\.(json|blitz-license|wotbreplay)[. ]*$/i.test(f.name || '') &&
            f.size <= 32 * 1024 * 1024
          );
        })
        .slice(0, 10); // ПDH0826D16-ZH05 хвостовые [. ] не прячут расширение
      var __sniffBudgetWD = 64 * 1024 * 1024; // П23DI234 объявление не в комментарии
      for (var __cfTD of __candTD) {
        try {
          var __probeWD = (await readImportFileText(__cfTD.slice(0, 262144)))
            .replace(/^\uFEFF/, '')
            .trimStart();
          if (!__probeWD.startsWith('{') || __cfTD.size > __sniffBudgetWD) continue;
          __sniffBudgetWD -= __cfTD.size;
          var __headTD = window.P1Features.parseJsonBom(await readImportFileText(__cfTD));
          if (
            __headTD &&
            typeof __headTD === 'object' &&
            (__headTD.exportedAt ||
              __headTD.account ||
              __headTD.settingsBackup ||
              __headTD.sessionBattles ||
              __headTD.topTanks ||
              __headTD.battleHistory)
          )
            jsonFiles.push(__cfTD);
        } catch (__eTD) {
          noteSwallowedError(__eTD); /* не пакет — честно уйдёт в реплеи/пропуск как раньше */
        }
      } // ПDH0609D16-WD01 голова 256 КБ + суммарный бюджет sniff 64 МБ
      // П23DI234: пакеты импортируются по содержимому без пути —
      // в «пропущено без пути» остаются только лицензия и реплеи.
      var virtualFiles = virtualFilesAll.filter(function (f) {
        return jsonFiles.indexOf(f) === -1;
      });
      dropVirtualMsg = virtualMsgOf(virtualFiles); // П24AV: и в итоге отказа
      var licPaths = paths.filter(function (p) {
        return /\.blitz-license[. ]*$/i.test(p);
      }); // ПDH0826D16-ZH05 лицензия с хвостом [. ] маршрутизируется, как main importLicenseFromPath
      paths = paths.filter(function (p) {
        return !/\.(json|blitz-license)[. ]*$/i.test(p);
      }); /* ПDH0144D16-TD09 */
      paths = paths.filter(function (p) {
        return !jsonFiles.some(function (f) {
          return window.blitz && window.blitz.pathForFile && window.blitz.pathForFile(f) === p;
        });
      });
      if (jsonFiles.length) {
        var peekImportDetail = '';
        var peekTexts = new Map();
        var peekLines = [];
        var peekTotal = 0;
        for (var peekFile of jsonFiles.slice(0, 10)) {
          var peekName = cleanDropNameUL(peekFile.name);
          if (peekFile.size > 32 * 1024 * 1024) {
            peekLines.push(
              trDrop(
                'drop.tooBigSkip',
                '{name} — файл слишком большой (больше 32 МБ), он будет пропущен',
                { name: peekName },
              ),
            );
            continue;
          }
          if (peekTotal + peekFile.size > 64 * 1024 * 1024) {
            peekLines.push(
              trDrop(
                'drop.totalLimitSkip',
                '{name} — пропущен по суммарному лимиту брошенных файлов 64 МБ',
                { name: peekName },
              ),
            );
            continue;
          }
          peekTotal += peekFile.size;
          try {
            var peekText = await readImportFileText(peekFile);
            peekTexts.set(peekFile, peekText);
            var headImport = window.P1Features.parseJsonBom(peekText);
            var accImport =
              headImport &&
              (headImport.account ||
                (headImport.settingsBackup && headImport.settingsBackup.account));
            var dateImportHB =
              headImport &&
              typeof headImport.exportedAt === 'string' &&
              fmtDateOnly(headImport.exportedAt) !== '—'
                ? fmtDateOnly(headImport.exportedAt)
                : null;
            peekLines.push(
              peekName +
                (dateImportHB
                  ? trDrop('drop.exported', ', экспортирован {date}', { date: dateImportHB })
                  : trDrop('drop.noDate', ', дата экспорта не указана')) +
                (accImport && accImport.nickname
                  ? trDrop('drop.account', ', аккаунт {name}', {
                      name: Array.from(cleanDropNameUL(accImport.nickname))
                        .slice(0, 64)
                        .join('') /* кап ника по кодовым точкам, не UTF-16 */,
                    }) +
                    (accImport.region
                      ? ' (' +
                        Array.from(cleanDropNameUL(accImport.region))
                          .slice(0, 8)
                          .join('')
                          .toUpperCase() +
                        ')'
                      : '')
                  : ''),
            );
          } catch {
            peekLines.push(
              peekName +
                trDrop(
                  'drop.peekFail',
                  ' (не удалось прочитать дату и аккаунт — импорт проверит файл)',
                ),
            );
          }
        }
        peekImportDetail =
          (peekLines.length > 1
            ? trDrop(
                'drop.orderNote',
                'Файлы будут импортированы по порядку, каждый заменяет данные предыдущего; итог определит последний успешно применённый файл, а не самый новый:\n',
              )
            : trDrop('drop.fileLabel', 'Файл: ')) +
          peekLines.join(';\n') +
          (jsonFiles.length > 10
            ? trDrop('drop.overLimitSkip', ';\nпропущено сверх лимита 10 файлов: {n}', {
                n: jsonFiles.length - 10,
              })
            : '') +
          '.';
        if (licPaths.length || paths.length)
          peekImportDetail += trDrop(
            'drop.alsoFiles',
            '\n\nВ том же наборе есть ещё файлы (лицензия/реплеи): они обрабатываются отдельно, отмена импорта JSON их не отменяет.',
          ); /* DH0949D16-ZAH06 */
        if (await askDestructive('import-stats', null, peekImportDetail)) {
          var totalSize = 0; // DH1449-IS05: суммарный кап 64 МБ, как в web
          for (var jf of jsonFiles.slice(0, 10)) {
            try {
              /* ПDH0144D16-TD02: ошибка одного файла не прерывает лицензию и реплеи пакета */
              if (jf.size > 32 * 1024 * 1024) {
                routedMsg += trDrop(
                  'drop.tooBig',
                  ' {name}: файл слишком большой (больше 32 МБ).',
                  { name: cleanDropNameUL(jf.name) },
                );
                continue;
              }
              if (totalSize + jf.size > 64 * 1024 * 1024) {
                routedMsg += trDrop(
                  'drop.totalLimit',
                  ' {name}: пропущен — суммарный лимит брошенных файлов 64 МБ.',
                  { name: cleanDropNameUL(jf.name) },
                );
                continue;
              }
              totalSize += jf.size;
              var jr = await window.blitz.importStats(
                peekTexts.has(jf) ? peekTexts.get(jf) : await readImportFileText(jf),
              );
              routedMsg +=
                jr && jr.ok
                  ? trDrop('drop.importedFile', ' {name}: импортирован.', {
                      name: cleanDropNameUL(jf.name),
                    })
                  : trDrop('drop.rejectedFile', ' {name}: импорт отклонён: {msg}.', {
                      name: cleanDropNameUL(jf.name),
                      msg: (jr && jr.message) || trDrop('drop.unknownError', 'неизвестная ошибка'),
                    });
            } catch (jfErr) {
              routedMsg += trDrop(
                'drop.readFail',
                ' {name}: не удалось прочитать файл ({msg}) — остальные файлы пакета продолжаются.',
                { name: cleanDropNameUL(jf.name), msg: (jfErr && jfErr.message) || jfErr },
              );
            }
          }
          if (jsonFiles.length > 10)
            routedMsg += trDrop('drop.overLimitNote', ' Пропущено сверх лимита 10 файлов: {n}.', {
              n: jsonFiles.length - 10,
            });
        } else
          routedMsg +=
            licPaths.length || paths.length
              ? trDrop(
                  'drop.jsonCancelled',
                  ' Импорт JSON отменён; лицензия и реплеи из того же набора обрабатываются отдельно и отменой JSON не отменяются.',
                )
              : trDrop(
                  'drop.jsonCancelledAlone',
                  ' Импорт JSON отменён, данные не изменены.',
                ); /* DH0949D16-ZAH06 честный состав набора */
      }
      for (var lp of licPaths.slice(0, 1)) {
        // П24AV: сбой лицензии назван поименно и не отменяет реплеи
        // набора и не прячет уже применённый пакет, как обещано в
        // подтверждении отдельной обработки.
        try {
          if (
            window.confirm(
              trDrop(
                'drop.licenseConfirm',
                'Импортировать лицензию из брошенного файла?\n\nТекущая лицензия на этом ПК будет заменена резервной копией из файла. Сохранённый ключ перестанет храниться, доступ — только до срока офлайн-токена копии.',
              ),
            )
          ) {
            // П28JQ KB02
            var lr = await window.blitz.importLicense(lp);
            routedMsg += trDrop('drop.licenseResult', ' Лицензия: {msg}', {
              msg:
                lr && lr.ok
                  ? lr.message ||
                    trDrop('drop.licenseRestored', 'восстановлена из резервной копии.')
                  : trDrop('drop.licenseRejected', 'импорт отклонён: {msg}.', {
                      msg: (lr && lr.message) || trDrop('drop.unknownError', 'неизвестная ошибка'),
                    }),
            }); // П28JQ KB02
          } else routedMsg += trDrop('drop.licenseCancelled', ' Импорт лицензии отменён.');
        } catch (licErr) {
          noteSwallowedError(licErr);
          routedMsg += trDrop('drop.licenseResult', ' Лицензия: {msg}', {
            msg: trDrop('drop.licenseRejected', 'импорт отклонён: {msg}.', {
              msg: licErr?.message || licErr,
            }),
          });
        }
      }
      if (licPaths.length > 1)
        routedMsg += trDrop(
          'drop.licenseExtra',
          ' Пропущено лицензий сверх одной: {n} — применена только первая, остальные не трогались.',
          { n: licPaths.length - 1 },
        ); // П23BS-GC03
      if (!paths.length && routedMsg) {
        updateMsg = (routedMsg + dropVirtualMsg).trim();
        load();
        return;
      } // DH1534-JE03
      // П23S-BD12: виртуальный файл (из архиватора/браузера) пути на диске не имеет — честная причина, не тишина.
      if (!paths.length) {
        updateMsg = files.length
          ? trDrop(
              'drop.noPath',
              'Файл не имеет пути на диске (перетащен из архива или браузера) — сохраните его на диск и перетащите снова.',
            )
          : trDrop('drop.noReplays', 'Перетащено: нет файлов реплеев .wotbreplay.');
        load();
        return;
      }
      // П23S-BD05: пути шлём пачками под IPC-бюджет (один огромный
      // пакет раньше отклонялся целиком и молча), итоги суммируем.
      var agg = {
        added: 0,
        skipped: 0,
        quarantined: 0,
        failed: 0,
        ignored: 0,
        truncatedDirs: 0,
        message: '',
      };
      dropAgg = agg; // П24AV: счётчики видны и общему отказу
      for (var i = 0; i < paths.length; i += 200) {
        // П24AV: сбой одной пачки не прячет предыдущие и не отменяет
        // следующие — упавшая пачка названа в итоге поименно числом.
        var batchPaths = paths.slice(i, i + 200);
        var r;
        try {
          r = await window.blitz.importReplaysPaths(batchPaths);
        } catch (batchErr) {
          noteSwallowedError(batchErr);
          dropFailedBatches++;
          dropFailedBatchPaths += batchPaths.length;
          if (!dropFirstBatchErr) dropFirstBatchErr = String(batchErr?.message || batchErr);
          continue;
        }
        dropBatchesDone++;
        if (r) {
          agg.added += r.added || 0;
          agg.skipped += r.skipped || 0;
          agg.quarantined += r.quarantined || 0;
          agg.failed += r.failed || 0;
          agg.ignored += r.ignored || 0;
          agg.truncatedDirs += r.truncatedDirs || 0;
          if (r.message) agg.message = r.message;
          if (r.cancelled) {
            agg.message = trDrop(
              'drop.importCancelledSaved',
              'Импорт отменён — уже импортированные бои сохранены.',
            );
            break;
          }
        }
      }
      updateMsg = replaySummaryOf(agg) + batchFailNoteOf() + routedMsg + dropVirtualMsg; // П23AV-EB04 + DH1534-JE03 + П24AV
      load();
    } catch (err) {
      // П23S-BD05: отказ импорта виден пользователю, а не только в логе.
      // П24AV: итог отказа дописывает уже применённое — счётчики
      // завершённых пачек, упавшие пачки, пакеты поименно и лицензию
      // из routedMsg, пропущенные без пути; фраза нейтральная, отказ
      // мог случиться не в реплеях.
      noteSwallowedError(err);
      updateMsg =
        trDrop('drop.dropFailed', 'Импорт перетащенных файлов не удался: {msg}', {
          msg: (err && err.message) || err,
        }) +
        (dropAgg && dropBatchesDone ? ' ' + replaySummaryOf(dropAgg) : '') +
        batchFailNoteOf() +
        routedMsg +
        dropVirtualMsg;
      load();
    } finally {
      window.__dropBusy = false;
      if (Object.keys(pwCapEV).length) {
        try {
          await load();
        } catch (e2) {
          noteSwallowedError(e2);
        }
        Object.keys(pwCapEV).forEach(function (id) {
          var el = document.getElementById(id);
          if (el && !el.value) el.value = pwCapEV[id];
        });
      }
    } // DH1534-JE04 + П27EV-VN09
  });
})();
