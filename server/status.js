// Status (24-hour stories), visible to everyone you share a 1:1 chat with.
const DAY = 24 * 60 * 60 * 1000;

module.exports = (ctx) => {
  const { app, db, auth, io, publicUser, getUser, createDirect, insertMessage, joinRoom } = ctx;

  const contactIds = (uid) => db.prepare(`
    SELECT DISTINCT o.user_id id FROM conversations c
    JOIN members m ON m.conversation_id = c.id AND m.user_id = ?
    JOIN members o ON o.conversation_id = c.id AND o.user_id != ?
    JOIN users u ON u.id = o.user_id AND u.is_bot = 0
    WHERE c.type = 'direct'`).all(uid, uid).map((r) => r.id);

  const view = (s, me) => ({
    id: s.id, userId: s.user_id, type: s.type, body: s.body, mediaUrl: s.media_url, bg: s.bg, createdAt: s.created_at, expiresAt: s.expires_at,
    viewed: !!db.prepare('SELECT 1 FROM status_views WHERE status_id = ? AND viewer_id = ?').get(s.id, me),
    viewCount: s.user_id === me ? db.prepare('SELECT COUNT(*) n FROM status_views WHERE status_id = ?').get(s.id).n : undefined,
  });

  const purge = () => db.prepare('DELETE FROM statuses WHERE expires_at < ?').run(Date.now());
  setInterval(purge, 10 * 60 * 1000).unref();

  app.get('/api/status', auth, (req, res) => {
    purge();
    const me = req.user.id;
    const live = db.prepare('SELECT * FROM statuses WHERE user_id = ? AND expires_at > ? ORDER BY created_at ASC');
    const now = Date.now();
    const mine = live.all(me, now).map((s) => view(s, me));
    const updates = contactIds(me)
      .map((id) => ({ user: publicUser(getUser.get(id)), items: live.all(id, now).map((s) => view(s, me)) }))
      .filter((g) => g.items.length)
      .map((g) => ({ ...g, allViewed: g.items.every((i) => i.viewed), latest: g.items.at(-1).createdAt }))
      .sort((a, b) => a.allViewed - b.allViewed || b.latest - a.latest);
    res.json({ mine: { user: publicUser(req.user), items: mine }, updates });
  });

  app.post('/api/status', auth, (req, res) => {
    const b = req.body || {};
    const type = ['text', 'image', 'video', 'voice'].includes(b.type) ? b.type : null;
    if (!type) return res.status(400).json({ error: 'Bad status type' });
    if (type === 'text' && !String(b.body || '').trim()) return res.status(400).json({ error: 'Write something first' });
    if (type !== 'text' && !/^\/uploads\/[a-f0-9]+(\.[a-z0-9]+)?$/.test(b.mediaUrl || '')) return res.status(400).json({ error: 'Bad media' });
    const now = Date.now();
    const { lastInsertRowid } = db
      .prepare('INSERT INTO statuses (user_id, type, body, media_url, bg, created_at, expires_at) VALUES (?,?,?,?,?,?,?)')
      .run(req.user.id, type, String(b.body || '').slice(0, 700), type === 'text' ? null : b.mediaUrl, String(b.bg || '').slice(0, 120) || null, now, now + DAY);
    for (const id of [req.user.id, ...contactIds(req.user.id)]) io.to(`user:${id}`).emit('status:new', { userId: req.user.id, statusId: Number(lastInsertRowid) });
    res.json(view(db.prepare('SELECT * FROM statuses WHERE id = ?').get(lastInsertRowid), req.user.id));
  });

  app.post('/api/status/:id/view', auth, (req, res) => {
    const s = db.prepare('SELECT * FROM statuses WHERE id = ?').get(Number(req.params.id));
    if (!s) return res.status(404).json({ error: 'Status expired' });
    if (s.user_id !== req.user.id) {
      const r = db.prepare('INSERT OR IGNORE INTO status_views (status_id, viewer_id, viewed_at) VALUES (?,?,?)').run(s.id, req.user.id, Date.now());
      if (r.changes) io.to(`user:${s.user_id}`).emit('status:viewed', { statusId: s.id, viewer: publicUser(req.user) });
    }
    res.json({ ok: true });
  });

  app.get('/api/status/:id/viewers', auth, (req, res) => {
    const s = db.prepare('SELECT * FROM statuses WHERE id = ? AND user_id = ?').get(Number(req.params.id), req.user.id);
    if (!s) return res.status(404).json({ error: 'Not found' });
    const rows = db.prepare('SELECT u.*, v.viewed_at FROM status_views v JOIN users u ON u.id = v.viewer_id WHERE v.status_id = ? ORDER BY v.viewed_at DESC').all(s.id);
    res.json(rows.map((u) => ({ ...publicUser(u), viewedAt: u.viewed_at })));
  });

  app.delete('/api/status/:id', auth, (req, res) => {
    db.prepare('DELETE FROM statuses WHERE id = ? AND user_id = ?').run(Number(req.params.id), req.user.id);
    for (const id of [req.user.id, ...contactIds(req.user.id)]) io.to(`user:${id}`).emit('status:new', { userId: req.user.id });
    res.json({ ok: true });
  });

  // Reply to a status → lands in your 1:1 chat with its owner, quoting the status.
  app.post('/api/status/:id/reply', auth, (req, res) => {
    const s = db.prepare('SELECT * FROM statuses WHERE id = ?').get(Number(req.params.id));
    const body = String(req.body?.body || '').trim().slice(0, 2000);
    if (!s || !body) return res.status(400).json({ error: 'Nothing to send' });
    if (s.user_id === req.user.id) return res.status(400).json({ error: "You can't reply to your own status" });
    const { id: convId, created } = createDirect(req.user.id, s.user_id);
    if (created) { joinRoom(req.user.id, convId); joinRoom(s.user_id, convId); }
    const snippet = s.type === 'text' ? s.body.slice(0, 80) : s.type === 'video' ? '🎥 Video' : s.type === 'voice' ? '🎤 Voice status' : '📷 Photo';
    const msg = insertMessage({
      conversationId: convId, senderId: req.user.id, type: 'text', body,
      mediaName: `status|${snippet}`, mediaUrl: s.type === 'image' ? s.media_url : null,
    });
    io.to(`conv:${convId}`).emit('message:new', msg);
    res.json({ ok: true, conversationId: convId });
  });
};
