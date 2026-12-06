// Finanční zprávy z ověřených českých zdrojů (RSS).
// Stáhne kanály, ponechá jen zprávy o kryptoměnách, akciích a ekonomice a vrátí je seřazené od nejnovější.
// Výsledek si na 10 minut podrží síť Vercelu, takže zdroje nezatěžujeme.
const SOURCES = [
  { n: 'iROZHLAS', u: 'https://www.irozhlas.cz/rss/irozhlas/section/ekonomika' },
  { n: 'ČT24', u: 'https://ct24.ceskatelevize.cz/rss/rubrika/ekonomika-17' },
  { n: 'iDNES.cz', u: 'https://servis.idnes.cz/rss.aspx?c=ekonomikah' },
  { n: 'Aktuálně.cz', u: 'https://zpravy.aktualne.cz/rss/ekonomika/' },
  { n: 'E15', u: 'https://www.e15.cz/rss' },
  { n: 'Měšec.cz', u: 'https://www.mesec.cz/rss/clanky/' },
  { n: 'Seznam Zprávy', u: 'https://www.seznamzpravy.cz/rss' },
  { n: 'Novinky.cz', u: 'https://www.novinky.cz/rss' },
  { n: 'Forbes', u: 'https://forbes.cz/feed/' },
];

// Hledá se v textu bez diakritiky a malými písmeny.
const CATS = {
  krypto: /\b(krypto\w*|bitcoin\w*|btc|ether\w*|blockchain\w*|stablecoin\w*|altcoin\w*|binance|coinbase|tether|solan[ay]|dogecoin\w*)\b/,
  akcie: /\b(akcie|akcii|akciemi|akciim|akciov\w*|akcionar\w*|burz\w*|nasdaq|s&p ?500|dow jones|dax|nikkei|ftse|wall street\w*|dividend\w*|ipo|etf\w*|investor\w*|kapitalov\w* trh\w*|trzni (hodnot|kapitalizac)\w*|kurz(u|y)? akci\w*|hospodarsk\w* vysledk\w*)\b/,
  ekonomika: /\b(inflac\w*|urok\w*|urokov\w*|sazb\w*|cnb|centraln\w* bank\w*|fed|ecb|hdp|recese?|recesi|(rust|pokles|zpomaleni|oziveni) (ekonomik|hospodarstv)\w*|nezamestnan\w*|statni rozpo\w*|rozpoct\w*|dluhopis\w*|statni dluh\w*|schod\w* rozpo\w*|deficit\w*|kurz(u)? (koruny|eura|dolaru)|koruna (posilil|oslabil)\w*|cla|clo|celni\w*|hypotek\w*|ropy|ropa|cen\w* energi\w*|mzd\w*|mezd)\b/,
};

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', bdquo: '„', ldquo: '“', rdquo: '”', sbquo: '‚', lsquo: '‘', rsquo: '’', laquo: '«', raquo: '»', euro: '€' };
const decode = (s) => String(s || '')
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
  .replace(/&([a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? m);
const clean = (s) => decode(decode(s)).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const fold = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const tag = (block, name) => { const m = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i')); return m ? m[1] : ''; };

function parse(xml, src) {
  const blocks = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) || xml.match(/<entry[\s>][\s\S]*?<\/entry>/gi) || [];
  return blocks.map((b) => {
    let link = clean(tag(b, 'link'));
    if (!link) { const m = b.match(/<link[^>]*href="([^"]+)"/i); link = m ? decode(m[1]) : ''; }
    const t = clean(tag(b, 'title'));
    const x = clean(tag(b, 'description') || tag(b, 'summary'));
    const d = new Date(clean(tag(b, 'pubDate') || tag(b, 'dc:date') || tag(b, 'updated') || tag(b, 'published')));
    const text = fold(`${t} ${x}`);
    const c = Object.keys(CATS).filter((k) => CATS[k].test(text));
    return { t, l: link, s: src, d: isNaN(d) ? null : d.toISOString(), c, x: x.length > 220 ? x.slice(0, 217).replace(/\s\S*$/, '') + '…' : x };
  }).filter((i) => i.t && /^https:\/\//.test(i.l) && i.c.length);
}

async function load(src) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 6000);
  try {
    const r = await fetch(src.u, { signal: ctl.signal, headers: { 'User-Agent': 'Mozilla/5.0 (compatible; RSS reader)', Accept: 'application/rss+xml, application/xml, text/xml' } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return parse(await r.text(), src.n);
  } finally { clearTimeout(timer); }
}

// --- Důležitost: kolik redakcí píše o stejném tématu + síla tématu + čerstvost ---
const STOP = new Set('jsou byla bylo bude podle proti kvuli jeho jeji jejich ktery ktera ktere ktery mezi tento tato toto take jako jeste uz pres pred nebo nove nova novy roku letos tisic milion miliard procent korun dolaru'.split(' '));
const words = (t) => new Set(fold(t).split(/[^a-z0-9]+/).filter((w) => w.length > 3 && !STOP.has(w)).map((w) => w.slice(0, 5)));
const similar = (a, b) => { let n = 0; for (const w of a) if (b.has(w)) n++; return n >= 2 && n / Math.min(a.size, b.size) >= 0.4; };
const HOT = /\b(cnb|fed|ecb|urokov\w* sazb\w*|sazb\w*|inflac\w*|hdp|recese?|recesi|krach\w*|propad\w*|prudce|rekord\w*|bitcoin\w*|rozpoct\w*|schod\w*|cla|clo|celni\w*|dan\w*|zdraz\w*|zlevn\w*|hypotek\w*|burz\w*|wall street|krypto\w*|kurz\w*)\b/g;
const HALF_LIFE_H = 8; // za 8 hodin klesne skóre na polovinu -> zprávy se průběžně střídají

function rank(all) {
  const now = Date.now();
  const sorted = all.slice().sort((a, b) => (Date.parse(b.d) || 0) - (Date.parse(a.d) || 0));
  const groups = [];
  for (const i of sorted) {
    const w = words(i.t);
    const g = groups.find((g) => similar(g.w, w));
    if (g) { if (!g.src.has(i.s)) g.src.add(i.s); g.n++; } else groups.push({ i, w, src: new Set([i.s]), n: 1 });
  }
  return groups.map((g) => {
    const age = Math.max(0, (now - (Date.parse(g.i.d) || now - 864e5)) / 36e5);
    const hot = Math.min(3, (fold(g.i.t).match(HOT) || []).length);
    const score = (1 + 1.5 * (g.src.size - 1) + 0.6 * hot + 0.3 * g.i.c.length) * Math.pow(0.5, age / HALF_LIFE_H);
    return Object.assign({}, g.i, { k: g.src.size, o: [...g.src].filter((s) => s !== g.i.s).slice(0, 4), p: Math.round(score * 1000) / 1000 });
  }).sort((a, b) => b.p - a.p);
}

module.exports = async (req, res) => {
  const results = await Promise.allSettled(SOURCES.map(load));
  const cutoff = Date.now() - 3 * 864e5;
  const items = rank(results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
    .filter((i) => !i.d || Date.parse(i.d) > cutoff)).slice(0, 60);
  const sources = SOURCES.map((s, i) => ({ n: s.n, ok: results[i].status === 'fulfilled' }));
  if (!sources.some((s) => s.ok)) { res.setHeader('Cache-Control', 'no-store'); return res.status(502).json({ error: 'sources', sources }); }
  res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=900');
  return res.status(200).json({ at: new Date().toISOString(), items, sources });
};
