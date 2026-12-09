// Contacts: find people by username / phone / email and add them — no match required.
module.exports = (ctx) => {
  const { app, db, auth, publicUser, getUser, createDirect, joinRoom, insertMessage, pushConversation, normPhone, normUsername } = ctx;

  const contactRow = (me, u) => {
    const c = db.prepare('SELECT nickname, created_at FROM contacts WHERE owner_id = ? AND contact_id = ?').get(me, u.id);
    const conv = ctx.directBetween.get(me, u.id);
    const matched = db.prepare("SELECT 1 FROM swipes a JOIN swipes b ON a.swiper_id = b.target_id AND a.target_id = b.swiper_id WHERE a.swiper_id = ? AND a.target_id = ? AND a.dir IN ('like','super') AND b.dir IN ('like','super')").get(me, u.id);
    return { ...publicUser(u), nickname: c?.nickname || null, isContact: !!c, isMatch: !!matched, conversationId: conv?.id || null };
  };

  // Everyone you can chat with: saved contacts + people you share a 1:1 chat with (matches)
  app.get('/api/contacts', auth, (req, res) => {
    const me = req.user.id;
    const rows = db.prepare(`
      SELECT DISTINCT u.* FROM users u WHERE u.is_bot = 0 AND u.id != ? AND (
        u.id IN (SELECT contact_id FROM contacts WHERE owner_id = ?)
        OR u.id IN (SELECT o.user_id FROM conversations c
                    JOIN members mm ON mm.conversation_id = c.id AND mm.user_id = ?
                    JOIN members o ON o.conversation_id = c.id AND o.user_id != ?
                    WHERE c.type = 'direct'))
      ORDER BY u.name COLLATE NOCASE`).all(me, me, me, me);
    res.json(rows.map((u) => contactRow(me, u)));
  });

  app.get('/api/users/search', auth, (req, res) => {
    const q = String(req.query.q || '').trim();
    if (q.length < 2) return res.json([]);
    const phone = normPhone(q);
    const uname = q.replace(/^@/, '').toLowerCase();
    const rows = db.prepare(`
      SELECT * FROM users WHERE is_bot = 0 AND id != ? AND (
        username LIKE ? ESCAPE '\\' OR email = ? OR (phone IS NOT NULL AND (phone = ? OR phone LIKE ?)) OR name LIKE ? ESCAPE '\\')
      ORDER BY (username = ?) DESC, name COLLATE NOCASE LIMIT 20`)
      .all(req.user.id, uname.replace(/[%_\\]/g, '\\$&') + '%', q.toLowerCase(), phone || '\u0000', phone ? `%${phone.replace('+', '').slice(-10)}` : '\u0000', q.replace(/[%_\\]/g, '\\$&') + '%', uname);
    res.json(rows.map((u) => contactRow(req.user.id, u)));
  });

  // Public lookup for invite links: /#add/<username>
  app.get('/api/invite/:username', auth, (req, res) => {
    const u = db.prepare('SELECT * FROM users WHERE username = ? AND is_bot = 0').get(normUsername(req.params.username) || '');
    if (!u) return res.status(404).json({ error: 'No user with that invite link' });
    res.json(contactRow(req.user.id, u));
  });

  app.post('/api/contacts', auth, (req, res) => {
    const me = req.user;
    const b = req.body || {};
    let target = b.userId ? getUser.get(Number(b.userId)) : null;
    if (!target && b.identifier) {
      const id = String(b.identifier).trim();
      target = db.prepare('SELECT * FROM users WHERE is_bot = 0 AND (email = ? OR username = ? OR phone = ?)')
        .get(id.toLowerCase(), normUsername(id) || '\u0000', normPhone(id) || '\u0000');
    }
    if (!target || target.is_bot) return res.status(404).json({ error: 'No Kidda-G user found with that username, phone or email' });
    if (target.id === me.id) return res.status(400).json({ error: "That's you 🙂" });

    db.prepare('INSERT OR REPLACE INTO contacts (owner_id, contact_id, nickname, created_at) VALUES (?,?,?,?)')
      .run(me.id, target.id, b.nickname ? String(b.nickname).slice(0, 40) : null, Date.now());
    const { id: convId, created } = createDirect(me.id, target.id);
    if (created) {
      insertMessage({ conversationId: convId, type: 'system', body: `${me.name} added ${target.name} as a contact` });
      joinRoom(me.id, convId);
      joinRoom(target.id, convId);
      pushConversation(convId, 'conversation:new');
    }
    res.json(contactRow(me.id, target));
  });

  app.put('/api/contacts/:id', auth, (req, res) => {
    db.prepare('UPDATE contacts SET nickname = ? WHERE owner_id = ? AND contact_id = ?')
      .run(req.body?.nickname ? String(req.body.nickname).slice(0, 40) : null, req.user.id, Number(req.params.id));
    res.json({ ok: true });
  });

  // QR code (SVG) of your invite link — scan it on another phone to add you.
  app.get('/api/me/qr', auth, async (req, res) => {
    const QR = require('qrcode');
    const origin = String(req.query.origin || `${req.protocol}://${req.get('host')}`).slice(0, 200);
    const svg = await QR.toString(`${origin}/#add/${req.user.username}`, { type: 'svg', margin: 0, color: { dark: '#1a1311', light: '#ffffff' } });
    res.type('image/svg+xml').send(svg);
  });

  app.delete('/api/contacts/:id', auth, (req, res) => {
    db.prepare('DELETE FROM contacts WHERE owner_id = ? AND contact_id = ?').run(req.user.id, Number(req.params.id));
    res.json({ ok: true });
  });
};
