// Blitz Stats 2.2.8, пакет П6: проводка main-процесса (№119–123,
// 132, 134). Логика — в renderer/section-p6.js; здесь только доступ к
// store/сети/Electron через deps, чтобы main.js не рос.

function createP6(deps) {
  const d = deps;
  let lastCompareModel = null;
  let compareSeq = 0;

  async function enrichCompare(r, key) {
    // ПП6-КАРТА230: новый запрос сразу сбрасывает прошлую модель — упавшее
    // обогащение не печатает карточку предыдущего соперника как текущую.
    const seq = ++compareSeq;
    lastCompareModel = null;
    try {
      const store = d.getStore();
      const meCareer = Object.assign({}, store.career || {});
      const wn = d.computeWn8View(null);
      meCareer.wn8 = wn?.overall ? wn.overall.wn8 : null;
      const oppCareer = Object.assign({}, r.player.career || {});
      let oppTanks = [];
      try {
        const map = await d.fetchTankStats(
          { account_id: r.player.account_id, region: r.player.region },
          key,
        );
        const names = d.tankNameMap();
        oppTanks = Object.keys(map || {}).map((id) => {
          const t = map[id];
          return {
            tankId: Number(id),
            name: names[id] || 'Танк ' + id,
            battles: t.battles || 0,
            wins: t.wins || 0,
            damage: t.damage || 0,
            damageTotal: t.damage || 0,
            spotted: t.spotted != null ? t.spotted : null,
            frags: t.frags != null ? t.frags : null,
            droppedCapture: t.droppedCapture != null ? t.droppedCapture : null,
          };
        });
        const avg = d.getAverages();
        if (avg?.tanks) oppCareer.wn8 = d.P1Features.wn8Overall(oppTanks, avg).wn8;
      } catch (e) {
        d.log('[p6-compare] танки соперника недоступны: ' + e?.message);
      }
      r.compare = d.SectionP6.compareModel(
        meCareer,
        oppCareer,
        store.account?.nickname,
        r.player.nickname,
      );
      r.topMe = d.SectionP6.topTanksModel(store.topTanks || [], 5);
      r.topOpp = d.SectionP6.topTanksModel(oppTanks, 5);
      if (seq === compareSeq) lastCompareModel = r.compare || null;
    } catch (e) {
      if (seq === compareSeq) lastCompareModel = null;
      d.log('[p6-compare] обогащение не удалось: ' + e?.message);
    }
    return r;
  }

  function p6State(coreStats) {
    try {
      const store = d.getStore();
      const hist = d.historyChartData();
      const medals = store.medalsFull?.collection ? store.medalsFull.collection : null;
      return {
        calendar: d.SectionP6.calendarModel(hist.days || [], d.gameDayStr(), 84),
        recap: d.SectionP6.recapModel({
          nickname: store.account?.nickname,
          career: coreStats.career,
          topTanks: coreStats.topTanks || store.topTanks || [],
          medals: medals,
          battleHistory: store.battleHistory || [],
        }),
        economy: d.SectionP6.economyModel(store.ocrEconomy || []),
        medals: medals,
      };
    } catch (e) {
      d.log('[p6] state failed: ' + (e?.message || e));
      return null;
    }
  }

  async function askGatewayCoach(prompt) {
    try {
      const r = await d.postJson(
        d.gatewayUrl(),
        {
          hwidHash: await d.diagInstallId(),
          snapshotHash: d.sha256Hex(prompt),
          modelHint: 'quality',
          // ПСЕРВ230: system-промпт задаёт AI-шлюз, клиент шлёт только user.
          messages: [{ role: 'user', content: prompt }],
        },
        { 'Content-Type': 'application/json' },
        30000,
      );
      const body = JSON.parse(r.body || '{}');
      if (r.status !== 200 || !body || !body.advice) return null;
      const v = d.SectionP6.validateRussianAdvice(body.advice);
      return v.ok ? v.text : null;
    } catch (e) {
      d.log('[p6-ai] шлюз недоступен: ' + e?.message);
      return null;
    }
  }

  function attachContextMenu(win) {
    win.webContents.on('context-menu', (_e, params) => {
      try {
        const items = d.SectionP6.contextMenuModel(params, !d.app.isPackaged);
        const template = items.map((it) => ({
          label: it.label,
          click: async () => {
            try {
              await runMenuItem(win, params, it.id);
            } catch (err) {
              d.log('[p6-menu] ' + it.id + ' failed: ' + err?.message);
            }
          },
        }));
        d.Menu.buildFromTemplate(template).popup({ window: win });
      } catch (err) {
        d.log('[p6-menu] build failed: ' + err?.message);
      }
    });
  }

  async function runMenuItem(win, params, id) {
    const store = d.getStore();
    if (id === 'copy-selection') d.clipboard.writeText(String(params.selectionText || ''));
    else if (id === 'cut') win.webContents.cut();
    else if (id === 'paste') win.webContents.paste();
    else if (id === 'select-all') win.webContents.selectAll();
    else if (id === 'inspect') win.webContents.inspectElement(params.x, params.y);
    else if (id === 'copy-image' || id === 'save-image') {
      // ПП6-КАРТА230: битый % в file:// имени не умирает молча в логе —
      // тот же честный диалог, что и для нелокальной картинки.
      let img = null;
      if (params.srcURL?.startsWith('file://')) {
        try {
          let pathname = decodeURIComponent(new URL(params.srcURL).pathname);
          // Windows: /C:/... -> C:/...
          if (/^\/[a-zA-Z]:\//.test(pathname)) pathname = pathname.slice(1);
          img = d.nativeImage.createFromPath(pathname);
        } catch (e) {
          d.log('[p6-menu] copy-image path: ' + e?.message);
          img = null;
        }
      }
      if (!img || img.isEmpty()) {
        await d.dialog.showMessageBox(win, {
          type: 'info',
          title: 'Blitz Stats',
          message: 'Картинку не удалось прочитать — это не локальный файл приложения.',
        });
        return;
      }
      if (id === 'copy-image') d.clipboard.writeImage(img);
      else {
        const r = await d.dialog.showSaveDialog(win, {
          title: 'Сохранить картинку',
          defaultPath: 'blitz-stats-image.png',
          filters: [{ name: 'PNG', extensions: ['png'] }],
        });
        if (!r.canceled && r.filePath) d.fs.writeFileSync(r.filePath, img.toPNG());
      }
    } else if (id === 'copy-page-stats') {
      const c = store.career || {};
      d.clipboard.writeText(
        [
          store.account?.nickname,
          c.winrate != null ? c.winrate + '% побед' : null,
          c.avgDamage != null ? c.avgDamage + ' ср. урона' : null,
          c.regularBattles != null ? c.regularBattles + ' боёв' : null,
        ]
          .filter(Boolean)
          .join(' · '),
      );
    }
  }

  function registerIpc() {
    d.ipcMain.handle('p6-card-png', async (_e, opts) => {
      const kind = opts && opts.kind === 'compare' ? 'compare' : 'recap';
      const mode = opts && opts.mode === 'save' ? 'save' : 'copy';
      let svg = null;
      if (kind === 'compare') {
        if (!lastCompareModel) {
          return { ok: false, reason: 'empty', message: 'Сначала сравните игроков.' };
        }
        svg = d.SectionP6.compareSvg(lastCompareModel);
      } else {
        const store = d.getStore();
        const st = p6State({ career: store.career, topTanks: store.topTanks || [] });
        if (!st || st.recap.empty) {
          return { ok: false, reason: 'empty', message: 'Пока нет статистики для карточки.' };
        }
        svg = d.SectionP6.recapSvg(st.recap);
      }
      try {
        const img = await d.renderSvgImage(svg, 800, 450);
        if (mode === 'save') {
          const win = d.BrowserWindow.getFocusedWindow() || d.getMainWin();
          const r = await d.dialog.showSaveDialog(win, {
            title: 'Сохранить карточку',
            defaultPath: 'blitz-stats-' + kind + '.png',
            filters: [{ name: 'PNG', extensions: ['png'] }],
          });
          if (r.canceled || !r.filePath) return { ok: false, reason: 'cancelled' };
          d.fs.writeFileSync(r.filePath, img.toPNG());
          return { ok: true, mode: mode, path: r.filePath };
        }
        if (typeof d.clipboard.writeImage === 'function') d.clipboard.writeImage(img);
        else {
          await d.clipboard.write([
            new d.ClipboardItem({ 'image/png': new Blob([img.toPNG()], { type: 'image/png' }) }),
          ]);
        }
        return { ok: true, mode: mode, width: 800, height: 450 };
      } catch (err) {
        return {
          ok: false,
          message: 'Не удалось сделать карточку: ' + (err?.message ? err.message : 'ошибка'),
        };
      }
    });
    d.ipcMain.handle('ocr-economy-add', (_e, input) => {
      if (!d.isPlainObj(input))
        return { ok: false, reason: 'bad-data', message: 'Нет данных боя.' };
      const text = typeof input.text === 'string' ? input.text.slice(0, 4000) : '';
      const parsed = text ? d.SectionA.parseBattleResultText(text) : {};
      // ПП6-КАРТА230: честный парсинг — «12,5» это 12.5 (не 125), «1e3» и
      // «-500» не превращаются в 13/+500 вырезанием символов, а отклоняются.
      // Пробелы-разделители тысяч («30 000») допустимы.
      const numOrUndef = (v) => {
        if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? v : undefined;
        if (typeof v !== 'string') return undefined;
        const raw = v.trim().replace(/[\s\u00a0\u202f]/g, '');
        if (!/^\d+(?:[.,]\d+)?$/.test(raw)) return undefined;
        const n = Number(raw.replace(',', '.'));
        return Number.isFinite(n) && n >= 0 ? n : undefined;
      };
      const v = d.SectionP6.validateEconomyEntry(
        {
          text: text,
          tank: input.tank,
          credits: numOrUndef(input.credits),
          xp: numOrUndef(input.xp),
          durationMin: numOrUndef(input.durationMin),
        },
        parsed,
      );
      if (!v.ok) return v;
      const store = d.getStore();
      if (!Array.isArray(store.ocrEconomy)) store.ocrEconomy = [];
      store.ocrEconomy = store.ocrEconomy.concat([v.entry]).slice(-500);
      d.saveStore();
      d.broadcast();
      return { ok: true, entry: v.entry, economy: d.SectionP6.economyModel(store.ocrEconomy) };
    });
  }

  return {
    enrichCompare: enrichCompare,
    p6State: p6State,
    askGatewayCoach: askGatewayCoach,
    attachContextMenu: attachContextMenu,
    registerIpc: registerIpc,
  };
}

module.exports = { createP6: createP6 };
