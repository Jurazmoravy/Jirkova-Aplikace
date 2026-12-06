// Obnova zapomenutého PINu přes e-mailový kód.
// Potřebuje ve Vercelu proměnné RESEND_API_KEY a OWNER_EMAIL (volitelně RESET_SECRET, MAIL_FROM).
// Server si nic neukládá: kód je podepsaný v tokenu, který platí 10 minut.
const crypto = require('crypto');

const sign = (key, s) => crypto.createHmac('sha256', key).update(s).digest('base64url');
const mask = (e) => { const [u, d] = String(e).split('@'); return d ? u.slice(0, 1) + '•••@' + d : 'tvůj e-mail'; };

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'method' });

  const KEY = process.env.RESEND_API_KEY;
  const TO = process.env.OWNER_EMAIL;
  const SECRET = process.env.RESET_SECRET || KEY;
  if (!KEY || !TO) return res.status(503).json({ error: 'not_configured' });

  let b = req.body;
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch { b = {}; } }
  b = b || {};

  if (b.action === 'send') {
    const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
    const exp = Date.now() + 10 * 60 * 1000;
    const nonce = crypto.randomBytes(9).toString('base64url');
    const token = `${exp}.${nonce}.${sign(SECRET, `${exp}.${nonce}.${code}`)}`;

    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: process.env.MAIL_FROM || 'Jiřího život <onboarding@resend.dev>',
        to: [TO], // vždy jen na adresu majitele, nikdy na adresu z požadavku
        subject: `Kód pro obnovení PINu: ${code}`,
        text: `Tvůj kód pro obnovení PINu v aplikaci Jiřího život:\n\n${code}\n\nPlatí 10 minut.\nPokud jsi o kód nežádal, nic nedělej. PIN zůstává beze změny.`,
      }),
    }).catch(() => null);

    if (!r || !r.ok) return res.status(502).json({ error: 'mail' });
    return res.status(200).json({ token, to: mask(TO) });
  }

  if (b.action === 'verify') {
    const [exp, nonce, sig] = String(b.token || '').split('.');
    const code = String(b.code || '');
    if (!exp || !nonce || !sig || !/^\d{6}$/.test(code)) return res.status(400).json({ error: 'bad' });
    if (Date.now() > Number(exp)) return res.status(400).json({ error: 'expired' });
    const want = Buffer.from(sign(SECRET, `${exp}.${nonce}.${code}`));
    const got = Buffer.from(sig);
    const ok = want.length === got.length && crypto.timingSafeEqual(want, got);
    return ok ? res.status(200).json({ ok: true }) : res.status(400).json({ error: 'wrong' });
  }

  return res.status(400).json({ error: 'action' });
};
