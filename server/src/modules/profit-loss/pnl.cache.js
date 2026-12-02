// The P&L's records, loaded once a minute per workspace (pnl.service.js). Anything that changes what
// the P&L shows (an invoice linked, a cost added, the settings saved) forgets the workspace's copy.
const CACHE_MS = 60 * 1000;
const cache = new Map();
const forget = (key) => cache.delete(key);
module.exports = { cache, forget, CACHE_MS };
