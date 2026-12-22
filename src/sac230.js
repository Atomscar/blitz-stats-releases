// sac230.js — ПSKILL1-230 (2.3.0): Smart App Control (SAC) в диагностике.
//
// Факты (useful-finds №822): у SAC нет per-app исключения, unsigned и
// self-signed установщик на чистом Win11 с включённым SAC блокируется,
// блокировка видна в Event Viewer (CodeIntegrity 3077/3089). Честный
// путь без платной подписи — MSIX через Microsoft Store (Store
// переподписывает пакет бесплатно) параллельно NSIS; платный сертификат
// только за согласием владельца. Здесь только детект и конкретный
// текст для пользователя, ничего не отключается и не обходится.
//
// Источник состояния: HKLM\SYSTEM\CurrentControlSet\Control\CI\Policy,
// VerifiedAndReputablePolicyState (DWORD): 0 = выключен, 1 = включён
// (enforcement), 2 = оценка (evaluation). Значение читается через
// reg.exe инъекцией execFile — в тестах подменяется, на не-Windows и
// при любой ошибке чтения состояние честно unknown, а не «выключен».

const SAC_REG_KEY = 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\CI\\Policy';
const SAC_REG_VALUE = 'VerifiedAndReputablePolicyState';
const { trustedSystemRoot } = require('./system-root232.js'); // П22SYS232

// ПБК3-230: reg.exe только по абсолютному пути System32 (как
// SYSTEM32_DIR в main-core230): голое имя ищется через PATH/CWD —
// подложенный reg.exe рядом с exe/в PATH исполнился бы вместо
// системного. win32.join — путь Windows и в Linux-тестах.
function regExePath(systemRoot, deps) {
  // П22SYS232: корень только доверенный (форма X:\\Windows и не
  // записываем пользователем), чужая папка с System32 не проходит.
  const root = trustedSystemRoot(
    typeof systemRoot === 'string' ? systemRoot : process.env.SystemRoot,
    deps,
  );
  return require('node:path').win32.join(root, 'System32', 'reg.exe');
}

// Чистый разбор вывода `reg query ... /v VerifiedAndReputablePolicyState`.
// Возвращает 0|1|2|null (null = не прочитано/непонятно, не «выключен»).
function parseSacRegOutput(text) {
  if (typeof text !== 'string') return null;
  // IY30-230: строгая строка целиком и ровно одна: префикс
  // XVerified..., суффикс 0x1junk и две строки значения не spoof-ят.
  const lines = text.split(/\r?\n/);
  const mentioning = lines.filter((l) => l.includes(SAC_REG_VALUE));
  if (mentioning.length !== 1) return null;
  const m = /^\s*VerifiedAndReputablePolicyState\s+REG_DWORD\s+0x([0-9a-fA-F]+)\s*$/.exec(
    mentioning[0],
  );
  if (!m) return null;
  const n = Number.parseInt(m[1], 16);
  return n === 0 || n === 1 || n === 2 ? n : null;
}

// Вердикт диагностики по состоянию SAC. status — legacy провода
// (ok|warn|fail|skip), detail/action — конкретный текст, без обещаний
// «отключите защиту» как основного пути: SAC после выключения обратно
// включается только переустановкой Windows, об этом честно предупреждаем.
function sacVerdict(state, platform) {
  // IY31-230: платформа нормализуется; пустая строка — unknown,
  // а не молчаливый Windows-вердикт. undefined/null — прежний вызов.
  const plat = typeof platform === 'string' ? platform.trim().toLowerCase() : platform;
  if (platform != null && plat !== 'win32') {
    return {
      status: 'skip',
      state: 'unknown',
      detail: 'Smart App Control проверяется только на Windows.',
      action: '',
    };
  }
  if (state === 0) {
    return {
      status: 'ok',
      state: 'off',
      detail: 'Smart App Control выключен: установщик Blitz Stats не блокируется им.',
      action: '',
    };
  }
  if (state === 2) {
    return {
      status: 'warn',
      state: 'evaluation',
      detail:
        'Smart App Control в режиме оценки: Windows ещё решает, включать ли его. ' +
        'Если включится, неподписанный установщик может быть заблокирован.',
      action:
        'Ничего отключать не нужно. Версии из Microsoft Store (MSIX) пока нет — ' +
        'не опубликована; когда выйдет, она будет подписана Microsoft и SAC её пропустит.',
    };
  }
  if (state === 1) {
    return {
      status: 'warn',
      state: 'on',
      detail:
        'Smart App Control включён: Windows блокирует неподписанные программы, ' +
        'исключения для одного приложения у него нет. Уже установленная копия ' +
        'работает, но новая установка/обновление установщиком может быть заблокирована ' +
        '(в журнале событий это CodeIntegrity 3077/3089).',
      action:
        'Версии из Microsoft Store (MSIX) пока нет — не опубликована, поэтому ' +
        'новой установки при включённом SAC сейчас не будет. Не отключайте ' +
        'Smart App Control ради установщика: обратно он включается только ' +
        'переустановкой Windows.',
    };
  }
  return {
    status: 'skip',
    state: 'unknown',
    detail: 'Состояние Smart App Control прочитать не удалось — проверка не выполнена.',
    action:
      'Если установщик блокируется с сообщением Smart App Control — версии из ' +
      'Microsoft Store (MSIX) пока нет (не опубликована); пришлите отчёт из диагностики.',
  };
}

// Чтение состояния. deps: {platform, execFile(file,args,cb)} — инъекция
// для тестов; по умолчанию node:child_process.execFile и reg.exe.
// Никогда не бросает: любая ошибка = unknown (skip), не ok.
function readSacState(deps) {
  // IY32-230: никогда не бросает и всегда завершается — бросающие
  // геттеры deps/stdout и молчащий execFile дают unknown, не зависание.
  return new Promise((resolve) => {
    let done = false;
    let timer = null;
    const finish = (v) => {
      if (!done) {
        done = true;
        if (timer) clearTimeout(timer);
        resolve(v);
      }
    };
    let platform = 'unknown';
    try {
      const d = deps || {};
      const rawPlatform = d.platform;
      platform = rawPlatform == null ? process.platform : rawPlatform;
      const plat = typeof platform === 'string' ? platform.trim().toLowerCase() : platform;
      if (plat !== 'win32') return finish(sacVerdict(null, platform));
      const execFile =
        typeof d.execFile === 'function' ? d.execFile : require('node:child_process').execFile;
      // KZ14: таймер БЕЗ unref — молчащий execFile обязан довести
      // promise до unknown, а не дать процессу выйти раньше.
      timer = setTimeout(() => finish(sacVerdict(null, platform)), 6000);
      // biome-ignore format: nosemgrep обязан быть на строке вызова semgrep
      const returned = execFile( // nosemgrep: blitz-no-shell-open-unchecked -- System32 reg.exe, ключ/значение фиксированы, без shell
        regExePath(d.systemRoot),
        ['query', SAC_REG_KEY, '/v', SAC_REG_VALUE],
        { timeout: 5000, windowsHide: true },
        (err, stdout) => {
          try {
            if (err) return finish(sacVerdict(null, platform));
            const text = stdout == null ? '' : String(stdout);
            return finish(sacVerdict(parseSacRegOutput(text), platform));
          } catch (_e) {
            return finish(sacVerdict(null, platform));
          }
        },
      );
      // KZ13: promisified execFile возвращает Promise и callback не
      // зовёт: rejection — unknown сразу, без unhandled rejection;
      // resolve с stdout — разбираем так же, как callback-форму.
      if (returned && typeof returned.then === 'function') {
        returned.then(
          (out) => {
            try {
              const text =
                out && typeof out === 'object' && 'stdout' in out
                  ? String(out.stdout == null ? '' : out.stdout)
                  : String(out == null ? '' : out);
              finish(sacVerdict(parseSacRegOutput(text), platform));
            } catch (_e) {
              finish(sacVerdict(null, platform));
            }
          },
          () => finish(sacVerdict(null, platform)),
        );
      }
    } catch (_e) {
      finish(sacVerdict(null, platform));
    }
  });
}

module.exports = {
  SAC_REG_KEY,
  SAC_REG_VALUE,
  parseSacRegOutput,
  sacVerdict,
  readSacState,
  regExePath,
};
