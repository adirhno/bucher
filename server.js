require('dotenv').config();
const express = require('express');
const crypto = require('crypto');
const { MongoClient } = require('mongodb');
const { handle } = require('./flow');
const whatsapp = require('./whatsapp');

// PHONE_NUMBER_ID is optional: the bot replies from the number that received the message
const required = ['MONGODB_URI', 'WHATSAPP_TOKEN', 'VERIFY_TOKEN', 'ADMIN_KEY'];
const missing = required.filter(k => !process.env[k]);
if (missing.length) {
  console.error('Missing environment variables: ' + missing.join(', ') + ' (see .env.example)');
  process.exit(1);
}

const { VERIFY_TOKEN, APP_SECRET, ADMIN_KEY } = process.env;
const PORT = process.env.PORT || 3000;
const app = express();
app.set('trust proxy', 1);
// keep the raw body so we can check Meta's signature
app.use(express.json({ limit: '1mb', verify: (req, res, buf) => (req.rawBody = buf) }));
app.use(express.urlencoded({ extended: false }));

const client = new MongoClient(process.env.MONGODB_URI);
let db;

// ---------- webhook ----------
app.get('/health', (req, res) => res.send('ok'));

// Meta calls this once to verify your webhook URL
app.get('/webhook', (req, res) => {
  if (req.query['hub.mode'] === 'subscribe' && req.query['hub.verify_token'] === VERIFY_TOKEN) {
    return res.status(200).send(req.query['hub.challenge']);
  }
  res.sendStatus(403);
});

function validSignature(req) {
  const sig = req.get('x-hub-signature-256') || '';
  const expected = 'sha256=' + crypto.createHmac('sha256', APP_SECRET).update(req.rawBody || '').digest('hex');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function normalize(m) {
  if (m.type === 'text') return { kind: 'text', text: m.text.body };
  if (m.type === 'interactive') {
    const r = m.interactive.button_reply || m.interactive.list_reply;
    if (r) return { kind: 'reply', id: r.id, text: r.title };
  }
  return { kind: 'other' };
}

// every incoming WhatsApp message arrives here
app.post('/webhook', async (req, res) => {
  console.log('webhook POST received:', JSON.stringify(req.body).slice(0, 600));
  if (APP_SECRET && !validSignature(req)) {
    console.error('Rejected: bad signature (check APP_SECRET)');
    return res.sendStatus(401);
  }
  res.sendStatus(200); // answer Meta right away, then process
  try {
    for (const entry of req.body.entry || []) {
      for (const change of entry.changes || []) {
        const v = change.value || {};
        // reply from the same number the customer wrote to
        const phoneId = (v.metadata && v.metadata.phone_number_id) || process.env.PHONE_NUMBER_ID;
        const wa = whatsapp.forPhone(phoneId);
        const names = {};
        (v.contacts || []).forEach(c => (names[c.wa_id] = c.profile && c.profile.name));
        for (const m of v.messages || []) {
          // Meta may deliver the same message twice: ignore duplicates
          try {
            await db.collection('seen').insertOne({ _id: m.id, createdAt: new Date() });
          } catch (e) {
            continue;
          }
          console.log('message from', m.from, 'via', phoneId, JSON.stringify(normalize(m)));
          try {
            await handle({ db, phone: m.from, profileName: names[m.from], input: normalize(m), wa });
          } catch (e) {
            console.error('handle error', e);
          }
        }
      }
    }
  } catch (e) {
    console.error('webhook error', e);
  }
});

// ---------- admin page: /admin/orders?key=YOUR_ADMIN_KEY ----------
const esc = s =>
  String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const auth = (req, res, next) => (req.query.key === ADMIN_KEY ? next() : res.status(401).send('Unauthorized'));

app.get('/admin/orders', auth, async (req, res) => {
  const orders = await db.collection('orders').find().sort({ createdAt: -1 }).limit(100).toArray();
  const requests = await db.collection('requests').find().sort({ createdAt: -1 }).limit(50).toArray();
  const key = encodeURIComponent(req.query.key);
  const orderRows = orders
    .map(
      o => `<tr class="${esc(o.status)}">
  <td>#${o.n}</td>
  <td>${esc(new Date(o.createdAt).toLocaleString('he-IL'))}</td>
  <td>${esc(o.customerName)}<br><small>${esc(o.phone)}</small></td>
  <td>${o.items.map(i => esc(i.product + (i.selections.length ? ' (' + i.selections.join(', ') + ')' : '') + ' – ' + i.qty)).join('<br>')}</td>
  <td>${esc(o.method)}${o.address ? '<br>' + esc(o.address) : ''}<br>${esc(o.when)}</td>
  <td>${o.status === 'new'
        ? `<form method="post" action="/admin/orders/${o.n}/done?key=${key}"><button>סמן כבוצע</button></form>`
        : 'בוצע'}</td>
</tr>`
    )
    .join('');
  const reqRows = requests
    .map(
      r => `<tr><td>${esc(new Date(r.createdAt).toLocaleString('he-IL'))}</td><td>${esc(r.name)}</td><td>${esc(r.phone)}</td></tr>`
    )
    .join('');
  res.send(`<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>הזמנות</title>
<style>body{font-family:system-ui,Arial;margin:16px}table{border-collapse:collapse;width:100%;margin-bottom:32px}
td,th{border:1px solid #ccc;padding:8px;text-align:right;vertical-align:top}th{background:#f3f3f3}
tr.new{background:#fff8e1}small{color:#666}</style></head><body>
<h2>הזמנות</h2>
<table><tr><th>מס׳</th><th>זמן</th><th>לקוח</th><th>פריטים</th><th>איסוף/משלוח</th><th></th></tr>${orderRows}</table>
<h2>פניות "דברו איתי"</h2>
<table><tr><th>זמן</th><th>שם</th><th>טלפון</th></tr>${reqRows}</table>
</body></html>`);
});

app.post('/admin/orders/:n/done', auth, async (req, res) => {
  await db.collection('orders').updateOne({ n: Number(req.params.n) }, { $set: { status: 'done' } });
  res.redirect('/admin/orders?key=' + encodeURIComponent(req.query.key));
});

(async () => {
  await client.connect();
  db = client.db(process.env.DB_NAME || 'butcher');
  await db.collection('seen').createIndex({ createdAt: 1 }, { expireAfterSeconds: 86400 });
  app.listen(PORT, () => console.log('Running on port ' + PORT));
})().catch(e => {
  console.error(e);
  process.exit(1);
});