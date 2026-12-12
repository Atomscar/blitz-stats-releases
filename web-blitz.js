// web-blitz.js — веб-вход общей логики Blitz Stats.
// Единый источник правды — shared/blitz-core.js (тот же модуль, что у
// приложения); этот файл только реэкспортирует его для веб-сборки и
// supply-chain проверок (jscpd/madge/knip в supply-chain.yml).
'use strict';
module.exports = require('./shared/blitz-core.js');
