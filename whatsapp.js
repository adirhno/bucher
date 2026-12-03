// Thin wrapper around the WhatsApp Cloud API "messages" endpoint.
// Limits (WhatsApp): reply buttons max 3, title max 20 chars.
// List: max 10 rows total, row title max 24 chars, button label max 20 chars.
const VERSION = process.env.GRAPH_VERSION || 'v21.0';

const trunc = (s, n) => (String(s).length > n ? String(s).slice(0, n - 1) + '…' : String(s));

async function api(to, body) {
  const url = `https://graph.facebook.com/${VERSION}/${process.env.PHONE_NUMBER_ID}/messages`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ messaging_product: 'whatsapp', to, ...body })
  });
  if (!res.ok) console.error('WhatsApp send error', res.status, await res.text());
}

const sendText = (to, text) => api(to, { type: 'text', text: { body: text } });

// buttons: [{id, title}] (max 3)
const sendButtons = (to, text, buttons) =>
  api(to, {
    type: 'interactive',
    interactive: {
      type: 'button',
      body: { text: trunc(text, 1024) },
      action: {
        buttons: buttons.slice(0, 3).map(b => ({
          type: 'reply',
          reply: { id: b.id, title: trunc(b.title, 20) }
        }))
      }
    }
  });

// rows: [{id, title, description?}] (max 10)
const sendList = (to, text, buttonLabel, rows, sectionTitle = 'אפשרויות') =>
  api(to, {
    type: 'interactive',
    interactive: {
      type: 'list',
      body: { text: trunc(text, 1024) },
      action: {
        button: trunc(buttonLabel, 20),
        sections: [
          {
            title: trunc(sectionTitle, 24),
            rows: rows.slice(0, 10).map(r => ({
              id: r.id,
              title: trunc(r.title, 24),
              ...(r.description ? { description: trunc(r.description, 72) } : {})
            }))
          }
        ]
      }
    }
  });

module.exports = { sendText, sendButtons, sendList };
