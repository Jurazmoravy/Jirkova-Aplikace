// Jedna celodenní událost pro kalendář v iPhonu (soubor .ics).
// Aplikace sem pošle název, datum a případně poznámku; iPhone pak nabídne „Přidat do kalendáře“.
// Nic se neukládá. Text se čistí, aby nešlo do souboru propašovat další řádky.
const clean = (s, max) => String(s || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max);
const esc = s => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,');
// Řádky delší než 75 bajtů se podle normy lámou (pokračování začíná mezerou).
function fold(line) {
  const out = []; let cur = '', len = 0;
  for (const ch of line) {
    const b = Buffer.byteLength(ch);
    if (len + b > (out.length ? 74 : 75)) { out.push(cur); cur = ''; len = 0; }
    cur += ch; len += b;
  }
  out.push(cur);
  return out.join('\r\n ');
}
const ymd = d => d.toISOString().slice(0, 10).replace(/-/g, '');

module.exports = (req, res) => {
  const q = req.query || {};
  const t = clean(q.t, 120), n = clean(q.n, 300), d = String(q.d || '');
  const a = Math.max(0, Math.min(60, parseInt(q.a, 10) || 0));
  const hr = Math.max(0, Math.min(23, isNaN(parseInt(q.h, 10)) ? 9 : parseInt(q.h, 10)));
  const day = /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(d + 'T00:00:00Z') : null;
  if (!t || !day || isNaN(day)) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(400).send('Chybí název nebo datum.');
  }
  const next = new Date(day.getTime() + 864e5);
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const uid = require('crypto').randomBytes(12).toString('hex') + '@jirkovaaplikace';
  const alarm = trig => ['BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + esc(t), 'TRIGGER:' + trig, 'END:VALARM'];
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Jiriho zivot//CS', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'BEGIN:VEVENT', 'UID:' + uid, 'DTSTAMP:' + stamp,
    'DTSTART;VALUE=DATE:' + ymd(day), 'DTEND;VALUE=DATE:' + ymd(next),
    'SUMMARY:' + esc(t), ...(n ? ['DESCRIPTION:' + esc(n)] : []), 'TRANSP:TRANSPARENT',
    // r=m: opakuje se každý měsíc v poslední den
    ...(q.r === 'm' ? ['RRULE:FREQ=MONTHLY;BYMONTHDAY=-1'] : []),
    // připomínka v danou hodinu (výchozí 9:00) daný počet dní předem a v ten den
    ...(a ? alarm(`-P${a - 1}DT${24 - hr}H`) : []), ...alarm(`PT${hr}H`),
    'END:VEVENT', 'END:VCALENDAR',
  ];
  res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
  res.setHeader('Content-Disposition', 'inline; filename="udalost.ics"');
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).send(lines.map(fold).join('\r\n') + '\r\n');
};
