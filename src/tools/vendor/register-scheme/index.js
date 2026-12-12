'use strict';
// No-op stub (see package.json): returns false, exactly like discord-rpc's
// own fallback when register-scheme is unavailable. In Electron the real
// module is never required (app.setAsDefaultProtocolClient is used).
module.exports = function registerScheme() {
  return false;
};
