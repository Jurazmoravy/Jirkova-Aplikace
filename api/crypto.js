// Veřejné kurzy kryptoměn v CZK (CoinGecko) pro stránku Kryptoměny.
// Nic o uživateli sem nechodí: jen seznam zkratek měn a délka grafu.
const IDS = {
  BTC: 'bitcoin', ETH: 'ethereum', SOL: 'solana', LTC: 'litecoin', ADA: 'cardano', XRP: 'ripple',
  DOGE: 'dogecoin', DOT: 'polkadot', USDT: 'tether', USDC: 'usd-coin', BNB: 'binancecoin', TRX: 'tron',
  LINK: 'chainlink', AVAX: 'avalanche-2', POL: 'polygon-ecosystem-token', XLM: 'stellar', ATOM: 'cosmos',
  SHIB: 'shiba-inu', BCH: 'bitcoin-cash', TON: 'the-open-network',
};
const DAYS = { 1: 120, 7: 600, 30: 1800, 365: 3600, max: 21600 }; // délka grafu -> jak dlouho držet v cache (s)
// Celá historie (CoinGecko zdarma dává jen poslední rok): cena v EUR z burzy Kraken × kurz EUR/CZK z ČNB
const KRAKEN = { BTC: 'XBTEUR', ETH: 'ETHEUR', SOL: 'SOLEUR', LTC: 'LTCEUR', ADA: 'ADAEUR', XRP: 'XRPEUR', DOGE: 'XDGEUR',
  DOT: 'DOTEUR', USDT: 'USDTEUR', USDC: 'USDCEUR', LINK: 'LINKEUR', AVAX: 'AVAXEUR', XLM: 'XLMEUR', ATOM: 'ATOMEUR',
  BCH: 'BCHEUR', TRX: 'TRXEUR', POL: 'POLEUR', SHIB: 'SHIBEUR', TON: 'TONEUR' };
const CNB = 'https://www.cnb.cz/cs/financni-trhy/devizovy-trh/kurzy-devizoveho-trhu/kurzy-devizoveho-trhu/prumerne_mena.txt?mena=EUR';
const API = 'https://api.coingecko.com/api/v3';

async function get(url, text) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), 8000);
  try {
    const r = await fetch(url, { signal: ac.signal, headers: { accept: 'application/json' } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return text ? await r.text() : await r.json();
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

// měsíční průměry EUR/CZK z ČNB -> funkce čas -> kurz
async function eurCzk() {
  const m = {}; let on = false;
  try {
    for (const line of (await get(CNB, true)).split(/\r?\n/)) {
      if (/^rok\|/.test(line)) { if (on) break; on = true; continue; }
      if (!on) continue;
      if (!line.trim()) break;
      const f = line.split('|'), y = +f[0], q = parseFloat(f[1]) || 1;
      for (let i = 2; i < f.length; i++) { const v = parseFloat(String(f[i]).replace(',', '.')); if (v > 0) m[y * 12 + i - 2] = v / q; }
    }
  } catch (e) { /* bez ČNB použijeme přibližný kurz */ }
  const keys = Object.keys(m).map(Number).sort((a, b) => a - b);
  return (t) => {
    if (!keys.length) return 25;
    const d = new Date(t); let k = d.getUTCFullYear() * 12 + d.getUTCMonth();
    if (k < keys[0]) return m[keys[0]];
    for (let i = 0; i < 36 && !m[k]; i++) k--;
    return m[k] || m[keys[keys.length - 1]];
  };
}
const KINT = { 1: 15, 7: 60, 30: 240, 365: 1440, max: 21600 }; // Kraken: minuty na jednu svíčku
async function history(sym, rate, days = 'max') {
  const pair = KRAKEN[sym]; if (!pair) return null;
  const j = await get(`https://api.kraken.com/0/public/OHLC?pair=${pair}&interval=${KINT[days]}`);
  if (!j || (j.error && j.error.length) || !j.result) return null;
  const k = Object.keys(j.result).find((x) => x !== 'last');
  const from = days === 'max' ? 0 : Date.now() - days * 864e5;
  return (j.result[k] || []).map((c) => [c[0] * 1000, parseFloat(c[4]) * rate(c[0] * 1000)]).filter((x) => x[0] >= from && isFinite(x[1]) && x[1] > 0);
}
// náhradní aktuální cena z Krakenu (když CoinGecko odmítne): poslední cena a změna za 24 h
async function krakenPrice(sym, rate) {
  const h = await history(sym, rate, 7);
  if (!h || h.length < 2) return null;
  const last = h[h.length - 1], day = h.reduce((b, x) => (Math.abs(x[0] - (last[0] - 864e5)) < Math.abs(b[0] - (last[0] - 864e5)) ? x : b), h[0]);
  return { p: last[1], ch: (last[1] / day[1] - 1) * 100 };
}

module.exports = async (req, res) => {
  const q = req.query || {};
  const syms = [...new Set(String(q.s || '').toUpperCase().split(',').filter((s) => IDS[s]))].slice(0, 10);
  const days = DAYS[q.days] ? String(q.days) : '30', max = days === 'max';
  // cena v konkrétních okamžicích minulosti (pro ocenění připsaných kryptoměn) – přichází jen měna a časy, žádné částky
  if (q.hist) {
    const sym = String(q.hist).toUpperCase(), pair = KRAKEN[sym];
    const ts = [...new Set(String(q.t || '').split(',').map(Number).filter((t) => Number.isInteger(t) && t > 1.2e12 && t < Date.now()))].slice(0, 60);
    if (!pair || !ts.length) return res.status(400).json({ error: 'hist' });
    const rate = await eurCzk(), out = {};
    for (const t of ts) { // postupně, ať Kraken neodmítne příliš mnoho dotazů naráz
      try {
        const j = await get(`https://api.kraken.com/0/public/Trades?pair=${pair}&since=${t}000000&count=1`);
        const k = j && j.result && Object.keys(j.result).find((x) => x !== 'last'), tr = k && j.result[k][0];
        if (tr && Math.abs(tr[2] * 1000 - t) < 3 * 864e5) out[t] = parseFloat(tr[0]) * rate(t);
      } catch (e) { /* tenhle čas zkusí aplikace příště znovu */ }
    }
    res.setHeader('Cache-Control', Object.keys(out).length === ts.length ? 's-maxage=31536000, immutable' : 'no-store');
    return res.status(200).json({ hist: out });
  }
  if (!syms.length) return res.status(400).json({ error: 'symbols' });
  try {
    const ids = syms.map((s) => IDS[s]);
    // hlavní zdroj CoinGecko (přímo v Kč); když odmítne nebo nemá data, použije se Kraken × kurz ČNB
    const [simple, ...charts] = await Promise.all([
      get(`${API}/simple/price?ids=${ids.join(',')}&vs_currencies=czk&include_24hr_change=true`).catch(() => null),
      ...ids.map((id) => (max ? null : get(`${API}/coins/${id}/market_chart?vs_currency=czk&days=${days}`).catch(() => null))),
    ]);
    let rate = null, backup = false;
    const getRate = async () => rate || (rate = await eurCzk());
    const prices = {}, series = {};
    await Promise.all(syms.map(async (s, i) => {
      const p = simple && simple[IDS[s]];
      if (p && typeof p.czk === 'number') prices[s] = { p: p.czk, ch: typeof p.czk_24h_change === 'number' ? p.czk_24h_change : null };
      else { const kp = await krakenPrice(s, await getRate()).catch(() => null); if (kp) { prices[s] = kp; backup = true; } }
      let pts = charts[i] && Array.isArray(charts[i].prices) ? charts[i].prices : null;
      if (!pts) { pts = await history(s, await getRate(), max ? 'max' : +days).catch(() => null); if (pts && !max) backup = true; }
      if (pts) series[s] = thin(pts.filter((x) => Array.isArray(x) && x.length === 2 && isFinite(x[0]) && isFinite(x[1])));
    }));
    if (!Object.keys(prices).length) throw new Error('empty');
    const ttl = backup ? 60 : DAYS[days];
    res.setHeader('Cache-Control', `s-maxage=${ttl}, stale-while-revalidate=${ttl * 4}`);
    return res.status(200).json({ at: new Date().toISOString(), days: max ? 'max' : +days, prices, series });
  } catch (e) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(502).json({ error: 'prices' });
  }
};
