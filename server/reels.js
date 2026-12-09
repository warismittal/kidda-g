// Reels: a vertical, full-screen video/photo feed with likes, comments, views and share-to-chat.
module.exports = (ctx) => {
  const { app, db, auth, publicUser, getUser } = ctx;

  const view = (r, me) => ({
    id: r.id,
    user: publicUser(getUser.get(r.user_id)),
    mediaUrl: r.media_url,
    mediaType: r.media_type,
    caption: r.caption,
    views: r.views,
    createdAt: r.created_at,
    likes: db.prepare('SELECT COUNT(*) n FROM reel_likes WHERE reel_id = ?').get(r.id).n,
    liked: !!db.prepare('SELECT 1 FROM reel_likes WHERE reel_id = ? AND user_id = ?').get(r.id, me),
    comments: db.prepare('SELECT COUNT(*) n FROM reel_comments WHERE reel_id = ?').get(r.id).n,
  });

  app.get('/api/reels', auth, (req, res) => {
    const cursor = Number(req.query.cursor) || Number.MAX_SAFE_INTEGER;
    const userId = Number(req.query.user) || null;
    const rows = db
      .prepare(`SELECT * FROM reels WHERE id < ? ${userId ? 'AND user_id = ?' : ''} ORDER BY id DESC LIMIT 8`)
      .all(...(userId ? [cursor, userId] : [cursor]));
    res.json({ items: rows.map((r) => view(r, req.user.id)), next: rows.length === 8 ? rows.at(-1).id : null });
  });

  app.get('/api/reels/:id', auth, (req, res) => {
    const r = db.prepare('SELECT * FROM reels WHERE id = ?').get(Number(req.params.id));
    if (!r) return res.status(404).json({ error: 'Reel not found' });
    res.json(view(r, req.user.id));
  });

  app.post('/api/reels', auth, (req, res) => {
    const { mediaUrl, mediaType, caption = '' } = req.body || {};
    if (!/^\/uploads\/[a-f0-9]+(\.[a-z0-9]+)?$/.test(mediaUrl || '')) return res.status(400).json({ error: 'Upload a video or photo first' });
    const type = mediaType === 'image' ? 'image' : 'video';
    const { lastInsertRowid } = db.prepare('INSERT INTO reels (user_id, media_url, media_type, caption, created_at) VALUES (?,?,?,?,?)')
      .run(req.user.id, mediaUrl, type, String(caption).slice(0, 300), Date.now());
    res.json(view(db.prepare('SELECT * FROM reels WHERE id = ?').get(lastInsertRowid), req.user.id));
  });

  app.delete('/api/reels/:id', auth, (req, res) => {
    db.prepare('DELETE FROM reels WHERE id = ? AND user_id = ?').run(Number(req.params.id), req.user.id);
    res.json({ ok: true });
  });

  app.post('/api/reels/:id/like', auth, (req, res) => {
    const id = Number(req.params.id);
    if (!db.prepare('SELECT 1 FROM reels WHERE id = ?').get(id)) return res.status(404).json({ error: 'Reel not found' });
    const had = db.prepare('DELETE FROM reel_likes WHERE reel_id = ? AND user_id = ?').run(id, req.user.id).changes;
    if (!had) db.prepare('INSERT INTO reel_likes (reel_id, user_id) VALUES (?,?)').run(id, req.user.id);
    res.json({ liked: !had, likes: db.prepare('SELECT COUNT(*) n FROM reel_likes WHERE reel_id = ?').get(id).n });
  });

  app.post('/api/reels/:id/view', auth, (req, res) => {
    db.prepare('UPDATE reels SET views = views + 1 WHERE id = ?').run(Number(req.params.id));
    res.json({ ok: true });
  });

  app.get('/api/reels/:id/comments', auth, (req, res) => {
    const rows = db.prepare('SELECT c.*, u.name, u.photo FROM reel_comments c JOIN users u ON u.id = c.user_id WHERE reel_id = ? ORDER BY c.id ASC LIMIT 200').all(Number(req.params.id));
    res.json(rows.map((c) => ({ id: c.id, body: c.body, createdAt: c.created_at, user: { id: c.user_id, name: c.name, photo: c.photo } })));
  });

  app.post('/api/reels/:id/comments', auth, (req, res) => {
    const body = String(req.body?.body || '').trim().slice(0, 500);
    const id = Number(req.params.id);
    if (!body) return res.status(400).json({ error: 'Empty comment' });
    if (!db.prepare('SELECT 1 FROM reels WHERE id = ?').get(id)) return res.status(404).json({ error: 'Reel not found' });
    const { lastInsertRowid } = db.prepare('INSERT INTO reel_comments (reel_id, user_id, body, created_at) VALUES (?,?,?,?)').run(id, req.user.id, body, Date.now());
    res.json({ id: Number(lastInsertRowid), body, createdAt: Date.now(), user: { id: req.user.id, name: req.user.name, photo: req.user.photo } });
  });
};
