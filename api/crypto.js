// Veřejné kurzy kryptoměn v CZK (CoinGecko) pro stránku Kryptoměny.
// Nic o uživateli sem nechodí: jen seznam zkratek měn a délka grafu.
const IDS = {
  BTC: 'bitcoin', ETH: 'ethereum', SOL: 'solana', LTC: 'litecoin', ADA: 'cardano', XRP: 'ripple',
  DOGE: 'dogecoin', DOT: 'polkadot', USDT: 'tether', USDC: 'usd-coin', BNB: 'binancecoin', TRX: 'tron',
  LINK: 'chainlink', AVAX: 'avalanche-2', POL: 'polygon-ecosystem-token', XLM: 'stellar', ATOM: 'cosmos',
  SHIB: 'shiba-inu', BCH: 'bitcoin-cash', TON: 'the-open-network',
};
const DAYS = { 1: 120, 7: 600, 30: 1800, 365: 3600 }; // délka grafu -> jak dlouho držet v cache (s)
const API = 'https://api.coingecko.com/api/v3';

async function get(url) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), 8000);
  try {
    const r = await fetch(url, { signal: ac.signal, headers: { accept: 'application/json' } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
  } finally { clearTimeout(t); }
}

// zmenší počet bodů grafu (max ~240), poslední bod vždy zůstane
function thin(p, max = 240) {
  if (!Array.isArray(p) || p.length <= max) return p || [];
  const step = p.length / max, out = [];
  for (let i = 0; i < max; i++) out.push(p[Math.floor(i * step)]);
  out.push(p[p.length - 1]);
  return out;
}

module.exports = async (req, res) => {
  const q = req.query || {};
  const syms = [...new Set(String(q.s || '').toUpperCase().split(',').filter((s) => IDS[s]))].slice(0, 10);
  const days = DAYS[q.days] ? String(q.days) : '30';
  if (!syms.length) return res.status(400).json({ error: 'symbols' });
  try {
    const ids = syms.map((s) => IDS[s]);
    const [simple, ...charts] = await Promise.all([
      get(`${API}/simple/price?ids=${ids.join(',')}&vs_currencies=czk&include_24hr_change=true`),
      ...ids.map((id) => get(`${API}/coins/${id}/market_chart?vs_currency=czk&days=${days}`).catch(() => null)),
    ]);
    const prices = {}, series = {};
    syms.forEach((s, i) => {
      const p = simple[IDS[s]];
      if (p && typeof p.czk === 'number') prices[s] = { p: p.czk, ch: typeof p.czk_24h_change === 'number' ? p.czk_24h_change : null };
      const c = charts[i];
      if (c && Array.isArray(c.prices)) series[s] = thin(c.prices.filter((x) => Array.isArray(x) && x.length === 2 && isFinite(x[0]) && isFinite(x[1])));
    });
    if (!Object.keys(prices).length) throw new Error('empty');
    res.setHeader('Cache-Control', `s-maxage=${DAYS[days]}, stale-while-revalidate=${DAYS[days] * 4}`);
    return res.status(200).json({ at: new Date().toISOString(), days: +days, prices, series });
  } catch (e) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(502).json({ error: 'prices' });
  }
};
