// Общий стаб window.blitz для Playwright-проверок рендерера приложения.
// Состояние — как у настоящего getState() (main.js), минимально правдоподобное.
'use strict';
// Состояние как у настоящего getState() (main.js), минимально правдоподобное:
// аккаунт из MEMORY.md, топ танков — ИС-7 (id 1, локальный big.webp есть).
function stubState() {
  const row = { tankId: 1, name: 'ИС-7', tier: 10, nation: 'ussr', type: 'heavyTank', battles: 100, wins: 65, winrate: 0.65, avgDamage: 2100, mastery: 4, image: 'https://api.blitzkit.app/tanks/1/icons/big.webp' };
  return {
    version: '2.2.6', schemaVersion: 1,
    account: { account_id: 596244581, nickname: 'KoJlu6pu_B_qpoKyce_', region: 'eu' },
    career: { battles: 29209, wins: 18095, winrate: 0.6195, avgDamage: 1841, accuracy: 0.8386, survival: 0.4505, damage: 53797000, xp: 20000000, frags: 30000, regularBattles: 29209, damageDealt: 53797000, ratedBattles: 6893 },
    session: { battles: 12, wins: 8, winrate: 0.6667, damage: 22000, avgDamage: 1833, frags: 15, xp: 9000, startedAt: new Date().toISOString() },
    sessionBattles: [],
    battleHistory: [], lastBattle: null,
    dailyGoals: { targetBattles: 0, targetWinrate: 0 },
    dailyProgress: { date: new Date().toISOString().slice(0, 10), battles: 5, wins: 3, winrate: 60, damage: 9000, avgDamage: 1800, targetBattles: 0, targetWinrate: 0, battlesPct: null, winrateMet: null },
    trend: null, recentPerf: null, quests: null, progress: null, farm: null, clan: null,
    encyclo: null, replay: null, customPeriod: null, wgAuth: null, whatsNew: null,
    watchlistView: null, aiCoach: null, lestaNote: null, platoonWins: null, // duo/medalsFull — ниже, без дублей ключей
    aiSettings: { provider: 'pollinations', hasKey: false, enabled: true, hasGeminiKey: false, ollama: false, betaChannel: false },
    hasGeminiKey: false, ollama: false, betaChannel: false, recentN: 100, recentNicks: [],
    reportUrl: '', slogan: '', streamerUrl: '', trialClient: null,
    widgetOpacity: 0.92, widgetSize: 'medium', achMeta: null, achSections: null,
    topTanks: [row], topTanksError: null, topTanksAttempted: true,
    vehicles: { rows: [row], total: 1, count: 1 }, vehiclesError: null,
    achievements: null, percentiles: null, averagesMeta: null,
    settings: {
      nickname: 'KoJlu6pu_B_qpoKyce_', region: 'eu', hasApiKey: true, keyStorage: 'plaintext',
      hasAiKey: false, keyDecryptFailed: false, hasGeminiKey: false, ollama: false, betaChannel: false,
      aiEnabled: true, aiProvider: 'pollinations',
      theme: 'battle', refreshIntervalMs: 5000, refreshIntervalLabel: '5 сек',
      accent: 'orange', uiStyle: 'classic', colorScheme: 'dark', colorblind: false,
      bgFxVariant: 'off', animatedBg: false, widgetSize: 'medium', widgetOpacity: 0.92,
      widgetStatsOpacity: 1, widgetStats: { winrate: true, damage: true, battles: true, survival: false },
      widgetFontSize: 'medium', widgetAccent: '', widgetBg: 'dark', widgetShowSession: true,
      widgetShowTank: false, notifyAfterBattle: true, battlePopups: true,
      discordEnabled: false, discordClientId: '', widgetHotkey: 'CommandOrControl+Shift+B',
      autoDetectGame: true, autoSessionOnGameLaunch: true, speechEnabled: false, speechRate: 1,
      confetti: true, soundTheme: 'off', widgetScale: 1, widgetLocked: false, widgetRows: null,
      widgetIcons: false, widgetTiltFree: false, widgetOnboarded: true, widgetAutoPhase: false,
      widgetDisplay: '', widgetContentProtection: false, widgetDocked: false, autostart: false,
      closeBehavior: 'tray', crashReporting: false, crashReportingConfigured: false, widgetDisplays: [],
    },
    mode: 'regular', period: 'all', widgetView: 'main', muted: false,
    lastFetchAt: Date.now(), lastUpdateCheckAt: null, lastUpdateCheckMessage: '',
    goals: [], updateAvailable: null, updateChecked: true, portable: false,
    updateDownloaded: false, updateStep: 'idle', updateStepDetail: '',
    license: { status: 'trial', pro: false, trialActive: true, trialDaysLeft: 3, key: null },
    activationMsg: null, tracking: null, trackingColumns: ['battles', 'winrate', 'wins', 'damage'],
    sessionTanks: null, sessionTanksError: null, historyChart: null, dynamics: null,
    lastApiError: null, refreshRetryAt: null, refreshRetryAttempt: 0, lastRefreshCycleMs: 0,
    lastGoodDataAt: Date.now(), offline: false, lastError: null,
    updateCheck: { state: 'idle', detail: '', checkedAt: null }, updateDownloadAttempt: 0,
    snapshotGap: null, autoRefreshPausedUntil: null, lastBattleTime: null,
    lastRefreshSkipped: false, storeSaveError: null, updateInstallFailed: false,
    lastUpdaterError: null, updaterLogPath: '', errorLogPath: '',
    aiAnalysis: null, aiAnalysisError: null, aiSessionAnalysis: null, aiSessionError: null,
    aiAccountAnalysis: null, aiAccountError: null, duo: null, clanStats: null,
    medalsFull: null, watchlist: [],
  };
}

function stubProfile(id) {
  return { tankId: id, hasData: true, name: 'ИС-7', tier: 10, nation: 'ussr', type: 'heavyTank',
    image: 'https://api.blitzkit.app/tanks/1/icons/big.webp',
    hp: 2500, speed: 59, damage: 490, penetration: 250, dpm: 2450, fireRate: 5, reload: 12,
    depression: 6, elevation: 15, aimTime: 2.9, dispersion: 0.38, viewRange: 400,
    enginePower: 1050, weight: 68000,
    armorHull: { front: 150, sides: 100, rear: 60 }, armorTurret: { front: 250, sides: 150, rear: 100 } };
}

const STUB_SCRIPT = `
window.__blitzStubState = ${JSON.stringify(stubState())};
window.blitz = new Proxy({
  getState: async () => JSON.parse(JSON.stringify(window.__blitzStubState)),
  getTankProfile: async (id) => (${stubProfile.toString()})(id),
  refresh: async () => ({ ok: true }),
}, {
  get(t, k) {
    if (k in t) return t[k];
    if (typeof k === 'string' && k.startsWith('on')) return () => {};
    return async () => ({ ok: true });
  }
});
`;


module.exports = { stubState, stubProfile, STUB_SCRIPT };
