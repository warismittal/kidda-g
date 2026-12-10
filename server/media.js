// GIFs, stickers and live location.
const fs = require('fs');
const path = require('path');

const IMG = path.join(__dirname, '..', 'public', 'img');
const PACKS = [
  { id: 'duck', name: 'Duck with roses', match: /^duck/ },
  { id: 'hug', name: 'Cat hugs', match: /^hug/ },
  { id: 'squad', name: 'The squad', match: /^squad/ },
];
// Built-in animated GIFs (animated WebP) with search tags
const GIF_TAGS = {
  'duck-bounce': 'happy excited yay bounce duck', 'duck-hearts': 'love heart crush romantic duck flowers',
  'gm': 'good morning gm hello hi', 'hug-squeeze': 'hug cuddle love miss cats', 'kidda-wave': 'kidda hi hello hey wave',
  'lol-shake': 'lol lmao funny laugh haha cats', 'omw': 'omw on my way coming late', 'squad-nod': 'squad cool vibe yes nod friends',
};

const clean = (v) => { v = String(v || '').trim(); return v && !/^(none|null|undefined|n\/?a|-|x|0|false)$/i.test(v) ? v : ''; };
const GIPHY = clean(process.env.GIPHY_API_KEY);
const TENOR = clean(process.env.TENOR_API_KEY);

module.exports = (ctx) => {
  const { app, db, auth, io, hooks, getMessage } = ctx;

  /* ---------- stickers ---------- */
  app.get('/api/stickers', auth, (req, res) => {
    const files = fs.readdirSync(path.join(IMG, 'stickers')).filter((f) => f.endsWith('.webp')).sort();
    const packs = PACKS.map((p) => ({ id: p.id, name: p.name, items: files.filter((f) => p.match.test(f)).map((f) => `/img/stickers/${f}`) }));
    const mine = db.prepare('SELECT id, url FROM user_stickers WHERE user_id = ? ORDER BY id DESC LIMIT 60').all(req.user.id);
    res.json({ packs, mine });
  });
  app.post('/api/stickers', auth, (req, res) => {
    const url = String(req.body?.url || '');
    if (!/^\/uploads\/[a-f0-9]+\.(png|webp)$/.test(url)) return res.status(400).json({ error: 'Upload a PNG or WebP sticker first' });
    const { lastInsertRowid } = db.prepare('INSERT INTO user_stickers (user_id, url, created_at) VALUES (?,?,?)').run(req.user.id, url, Date.now());
    res.json({ id: Number(lastInsertRowid), url });
  });
  app.delete('/api/stickers/:id', auth, (req, res) => {
    db.prepare('DELETE FROM user_stickers WHERE id = ? AND user_id = ?').run(Number(req.params.id), req.user.id);
    res.json({ ok: true });
  });

  /* ---------- GIFs: GIPHY or Tenor if a key is set, built-in pack otherwise ---------- */
  const builtin = (q) => Object.entries(GIF_TAGS)
    .filter(([name, tags]) => !q || tags.includes(q.toLowerCase()) || name.includes(q.toLowerCase()))
    .map(([name]) => ({ id: name, url: `/img/gifs/${name}.webp`, preview: `/img/gifs/${name}.webp`, title: name.replace(/-/g, ' ') }));

  app.get('/api/gifs', auth, async (req, res) => {
    const q = String(req.query.q || '').trim().slice(0, 50);
    const local = builtin(q);
    try {
      if (GIPHY) {
        const url = q
          ? `https://api.giphy.com/v1/gifs/search?api_key=${GIPHY}&q=${encodeURIComponent(q)}&limit=24&rating=pg-13`
          : `https://api.giphy.com/v1/gifs/trending?api_key=${GIPHY}&limit=24&rating=pg-13`;
        const j = await (await fetch(url, { signal: AbortSignal.timeout(6000) })).json();
        const items = (j.data || []).map((g) => ({
          id: g.id, title: g.title,
          url: g.images?.fixed_height?.webp || g.images?.fixed_height?.url,
          preview: g.images?.fixed_width_small?.url || g.images?.fixed_height_small?.url,
        })).filter((g) => g.url);
        return res.json({ provider: 'giphy', items, builtin: local });
      }
      if (TENOR) {
        const base = 'https://tenor.googleapis.com/v2';
        const url = `${base}/${q ? 'search' : 'featured'}?key=${TENOR}&client_key=kidda-g&limit=24&contentfilter=medium&media_filter=gif,tinygif${q ? `&q=${encodeURIComponent(q)}` : ''}`;
        const j = await (await fetch(url, { signal: AbortSignal.timeout(6000) })).json();
        const items = (j.results || []).map((g) => ({ id: g.id, title: g.content_description, url: g.media_formats?.gif?.url, preview: g.media_formats?.tinygif?.url })).filter((g) => g.url);
        return res.json({ provider: 'tenor', items, builtin: local });
      }
    } catch (e) {
      console.error('GIF search failed:', e.message);
    }
    res.json({ provider: 'builtin', items: [], builtin: local });
  });

  /* ---------- live location ---------- */
  const expire = setInterval(() => {
    const now = Date.now();
    const ended = db.prepare("SELECT id, conversation_id FROM messages WHERE type = 'location' AND live_until IS NOT NULL AND live_until < ? AND live_until > ?").all(now, now - 70000);
    for (const m of ended) io.to(`conv:${m.conversation_id}`).emit('message:updated', getMessage(m.id));
  }, 60000);
  expire.unref();

  hooks.onConnect.push((socket) => {
    const uid = socket.user.id;
    socket.on('location:update', ({ messageId, lat, lng } = {}) => {
      const m = db.prepare("SELECT * FROM messages WHERE id = ? AND sender_id = ? AND type = 'location'").get(Number(messageId), uid);
      lat = Number(lat); lng = Number(lng);
      if (!m || !m.live_until || m.live_until < Date.now() || !(Math.abs(lat) <= 90 && Math.abs(lng) <= 180)) return;
      db.prepare('UPDATE messages SET lat = ?, lng = ? WHERE id = ?').run(lat, lng, m.id);
      io.to(`conv:${m.conversation_id}`).emit('message:updated', getMessage(m.id));
    });
    // 📸 screenshot attempts → tell the other side (rate-limited)
    let lastShot = 0;
    socket.on('screenshot', ({ kind, conversationId, ownerId } = {}) => {
      if (Date.now() - lastShot < 8000) return;
      lastShot = Date.now();
      const me = socket.user;
      if (kind === 'status') {
        const owner = Number(ownerId);
        if (owner && owner !== me.id) io.to(`user:${owner}`).emit('screenshot', { name: me.name, kind });
        return;
      }
      const convId = Number(conversationId);
      if (!convId || !db.prepare('SELECT 1 FROM members WHERE conversation_id = ? AND user_id = ?').get(convId, me.id)) return;
      const msg = ctx.insertMessage({ conversationId: convId, type: 'system', body: `📸 ${me.name} may have taken a screenshot${kind === 'view-once' ? ' of view-once media' : ''}` });
      io.to(`conv:${convId}`).emit('message:new', msg);
      socket.to(`conv:${convId}`).emit('screenshot', { name: me.name, kind });
    });
    socket.on('location:stop', ({ messageId } = {}) => {
      const m = db.prepare("SELECT * FROM messages WHERE id = ? AND sender_id = ? AND type = 'location'").get(Number(messageId), uid);
      if (!m || !m.live_until) return;
      db.prepare('UPDATE messages SET live_until = ? WHERE id = ?').run(Date.now() - 1, m.id);
      io.to(`conv:${m.conversation_id}`).emit('message:updated', getMessage(m.id));
    });
  });
};
