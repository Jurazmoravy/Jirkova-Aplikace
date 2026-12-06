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

module.exports = async (req, res) => {
  const results = await Promise.allSettled(SOURCES.map(load));
  const seen = new Set();
  const week = Date.now() - 7 * 864e5;
  const items = results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
    .filter((i) => !i.d || Date.parse(i.d) > week)
    .sort((a, b) => (Date.parse(b.d) || 0) - (Date.parse(a.d) || 0))
    .filter((i) => { const k = fold(i.t).replace(/\W+/g, ''); if (seen.has(k)) return false; seen.add(k); return true; })
    .slice(0, 60);
  const sources = SOURCES.map((s, i) => ({ n: s.n, ok: results[i].status === 'fulfilled' }));
  if (!sources.some((s) => s.ok)) { res.setHeader('Cache-Control', 'no-store'); return res.status(502).json({ error: 'sources', sources }); }
  res.setHeader('Cache-Control', 's-maxage=600, stale-while-revalidate=3600');
  return res.status(200).json({ at: new Date().toISOString(), items, sources });
};
