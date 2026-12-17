// cli-args230.cjs — фаза 38 (дедуп-B): общий разбор --flag value
// для инструментов tools/ (defect-ledger, sbom, buyer-audit-etalons,
// code-quality-ratchet). Семантика прежних копий: первое вхождение
// флага, значение — следующий токен как есть, нет флага — null.
'use strict';

function argValue(argv, name) {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : null;
}

module.exports = { argValue };
