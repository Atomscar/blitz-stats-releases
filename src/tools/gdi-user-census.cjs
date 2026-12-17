// gdi-user-census.cjs — methods36-D M25b: перепись GDI/USER объектов
// процессов через GetGuiResources (user32). Electron getAppMetrics
// этих счётчиков не даёт, а лимит Windows — 10000 на процесс:
// утечка хендлов окон/кистей видна только здесь. Только Windows;
// на других платформах честный {supported:false}.
'use strict';
const { execFile } = require('node:child_process');

const GUI_LIMIT = 10000;

function buildCensusScript(pids) {
  const list = (Array.isArray(pids) ? pids : [])
    .filter((p) => Number.isInteger(p) && p > 0)
    .join(',');
  return [
    'Add-Type -Namespace BlitzStats -Name GuiRes -MemberDefinition \'[DllImport("user32.dll")] public static extern uint GetGuiResources(IntPtr hProcess, uint uiFlags); [DllImport("kernel32.dll")] public static extern IntPtr OpenProcess(uint dwDesiredAccess, bool bInheritHandle, int dwProcessId); [DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr hObject);\'',
    `$pids = @(${list})`,
    'foreach ($pidValue in $pids) {',
    '  $h = [BlitzStats.GuiRes]::OpenProcess(0x0400, $false, $pidValue)',
    '  if ($h -eq [IntPtr]::Zero) { Write-Output "$pidValue,-1,-1"; continue }',
    '  $gdi = [BlitzStats.GuiRes]::GetGuiResources($h, 0)',
    '  $user = [BlitzStats.GuiRes]::GetGuiResources($h, 1)',
    '  [void][BlitzStats.GuiRes]::CloseHandle($h)',
    '  Write-Output "$pidValue,$gdi,$user"',
    '}',
  ].join('\n');
}

function parseCensusOutput(text) {
  const rows = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    const m = /^(\d+),(-?\d+),(-?\d+)$/.exec(line.trim());
    if (!m) continue;
    const gdiObjects = Number(m[2]);
    const userObjects = Number(m[3]);
    rows.push({
      pid: Number(m[1]),
      gdiObjects: gdiObjects >= 0 ? gdiObjects : null,
      userObjects: userObjects >= 0 ? userObjects : null,
      nearLimit: gdiObjects >= GUI_LIMIT * 0.8 || userObjects >= GUI_LIMIT * 0.8,
    });
  }
  return rows;
}

function census(pids, opts) {
  const platform = (opts && opts.platform) || process.platform;
  if (platform !== 'win32') return Promise.resolve({ supported: false, rows: [] });
  const script = buildCensusScript(pids);
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', script],
      { timeout: 15000, windowsHide: true },
      (err, stdout) => {
        if (err && !stdout)
          resolve({ supported: true, rows: [], error: String(err.message || err) });
        else resolve({ supported: true, rows: parseCensusOutput(stdout) });
      },
    );
  });
}

if (require.main === module) {
  const pids = process.argv
    .slice(2)
    .map(Number)
    .filter((p) => p > 0);
  census(pids.length ? pids : [process.pid]).then((r) => {
    console.log(JSON.stringify(r, null, 2));
    process.exit(r.rows.some((row) => row.nearLimit) ? 1 : 0);
  });
}

module.exports = { buildCensusScript, parseCensusOutput, census, GUI_LIMIT };
