'use strict';
// system-root232.js — доверенный корень Windows (ремонт P2 контроля
// качества 22 Dec 2026 05:20 CET: системный PowerShell/reg.exe/
// ie4uinit/tasklist строились из непроверенной переменной окружения
// SystemRoot, план запуска принимал любую папку с вложенной System32).
//
// Правило: окружению верим только в форме настоящего корня Windows
// «X:\Windows» (допустим суффикс двойной загрузки «Windows.0») и
// только если папка не записываема текущим пользователем: настоящая
// папка Windows обычному (не повышенному) процессу запись запрещает,
// а подложенная чужая папка на диске данных записываема владельцем.
// Всё остальное — честный fallback C:\Windows: системная программа
// либо настоящая, либо запуск честно падает и цепочка fallback
// установщика идёт дальше, подделка не исполняется.
//
// Честная граница: повышенный процесс записывает и настоящую папку
// Windows, поэтому при реальном корне не на C: и повышенном запуске
// корень отклонится в пользу C:\Windows. Приложение и запасной запуск
// установщика работают без повышения, там проверка точна.

const fs = require('node:fs');
const path = require('node:path');

const FALLBACK_SYSTEM_ROOT = 'C:\\Windows';
const SYSTEM_ROOT_RE = /^([A-Za-z]:\\Windows(?:\.\d+)?)\\?$/i;
const POWERSHELL_REL = 'System32\\WindowsPowerShell\\v1.0\\powershell.exe';
const POWERSHELL_EXE_RE =
  /^([A-Za-z]:\\Windows(?:\.\d+)?)\\System32\\WindowsPowerShell\\v1\.0\\powershell\.exe$/i;

function trustedSystemRoot(value, deps) {
  if (typeof value !== 'string') return FALLBACK_SYSTEM_ROOT;
  const m = SYSTEM_ROOT_RE.exec(value.trim());
  if (!m) return FALLBACK_SYSTEM_ROOT;
  const root = m[1];
  const accessSync = deps?.accessSync || fs.accessSync;
  try {
    accessSync(root, fs.constants.W_OK);
    // Записываема текущим пользователем — подложенная папка, не система.
    return FALLBACK_SYSTEM_ROOT;
  } catch (e) {
    // EACCES/EPERM: папка есть и запись запрещена — настоящий корень.
    // Прочее (нет папки и т.п.): доверять нечему — fallback.
    return e && (e.code === 'EACCES' || e.code === 'EPERM') ? root : FALLBACK_SYSTEM_ROOT;
  }
}

function system32Dir(value, deps) {
  return path.win32.join(trustedSystemRoot(value, deps), 'System32');
}

function systemExePath(value, rel, deps) {
  return path.win32.join(trustedSystemRoot(value, deps), 'System32', rel);
}

// План запуска установщика: только настоящий системный PowerShell.
// Чужая папка с вложенной System32 (диск E:, профиль пользователя)
// отклоняется формой пути и проверкой корня поименно.
function isTrustedPowerShellExe(exePath, deps) {
  if (typeof exePath !== 'string') return false;
  const m = POWERSHELL_EXE_RE.exec(exePath.trim());
  if (!m) return false;
  return trustedSystemRoot(m[1], deps).toLowerCase() === m[1].toLowerCase();
}

module.exports = {
  FALLBACK_SYSTEM_ROOT,
  POWERSHELL_REL,
  trustedSystemRoot,
  system32Dir,
  systemExePath,
  isTrustedPowerShellExe,
};
