// ПTRUFFLE7-230: rimraf@2-совместимый шим (callback + sync) поверх fs.rm.
// Единственный потребитель в дереве — temp@0.9.4 (electron-winstaller):
// rimraf(dirPath, callback) с буквальным путём временного каталога.
// Glob-магия не поддерживается намеренно: паттерн вместо пути — ошибка.
const fs = require('node:fs');

const GLOB_MAGIC = /[*?[\]{}!]/;

function assertLiteral(p) {
  if (typeof p !== 'string' || p.length === 0) {
    throw new TypeError('rimraf-compat: путь должен быть непустой строкой');
  }
  if (GLOB_MAGIC.test(p)) {
    throw new Error('rimraf-compat: glob-паттерны не поддерживаются, нужен буквальный путь: ' + p);
  }
}

function rimraf(p, options, callback) {
  let cb = callback;
  if (typeof options === 'function') cb = options;
  try {
    assertLiteral(p);
  } catch (e) {
    if (cb) {
      process.nextTick(cb, e);
      return undefined;
    }
    return Promise.reject(e);
  }
  const done = fs.promises.rm(p, { recursive: true, force: true });
  if (cb) {
    done.then(
      () => cb(null),
      (e) => cb(e),
    );
    return undefined;
  }
  return done;
}

rimraf.sync = function rimrafSync(p) {
  assertLiteral(p);
  fs.rmSync(p, { recursive: true, force: true });
};

module.exports = rimraf;
