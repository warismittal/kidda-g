// View-once ("one time") media: photos, videos and voice notes that each recipient can open exactly once.
// Files live in private-uploads/ (never served statically). Opening issues a short-lived token URL;
// once every recipient has opened the message, the file is deleted from the server.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const TOKEN_TTL = 5 * 60 * 1000;

module.exports = (ctx) => {
  const { app, db, auth, io, getMessage, PRIVATE_DIR } = ctx;
  const tokens = new Map(); // token -> { file, messageId, userId, expires }

  setInterval(() => {
    const now = Date.now();
    for (const [t, v] of tokens) if (v.expires < now) tokens.delete(t);
  }, 60 * 1000).unref();

  const fileOf = (m) => path.join(PRIVATE_DIR, path.basename(m.media_url || ''));

  function maybeDelete(m) {
    const recipients = db.prepare('SELECT user_id FROM members WHERE conversation_id = ? AND user_id != ?').all(m.conversation_id, m.sender_id).map((r) => r.user_id);
    const opened = new Set(db.prepare('SELECT user_id FROM view_once_opens WHERE message_id = ?').all(m.id).map((r) => r.user_id));
    if (recipients.every((id) => opened.has(id))) {
      // keep the file just long enough for the last viewer's token, then remove it for good
      setTimeout(() => {
        fs.unlink(fileOf(m), () => {});
        db.prepare('UPDATE messages SET media_url = NULL WHERE id = ?').run(m.id);
      }, TOKEN_TTL).unref();
    }
  }

  app.post('/api/messages/:id/open', auth, (req, res) => {
    const m = db.prepare('SELECT * FROM messages WHERE id = ?').get(Number(req.params.id));
    if (!m || !m.view_once || !db.prepare('SELECT 1 FROM members WHERE conversation_id = ? AND user_id = ?').get(m.conversation_id, req.user.id)) {
      return res.status(404).json({ error: 'Message not found' });
    }
    if (m.sender_id === req.user.id) return res.status(403).json({ error: "For privacy, you can't open view-once media you sent" });
    if (m.deleted || !m.media_url) return res.status(410).json({ error: 'This media is no longer available' });
    const already = db.prepare('SELECT 1 FROM view_once_opens WHERE message_id = ? AND user_id = ?').get(m.id, req.user.id);
    if (already) return res.status(410).json({ error: 'You already opened this view-once message' });

    db.prepare('INSERT INTO view_once_opens (message_id, user_id, opened_at) VALUES (?,?,?)').run(m.id, req.user.id, Date.now());
    const token = crypto.randomBytes(24).toString('hex');
    tokens.set(token, { file: fileOf(m), messageId: m.id, userId: req.user.id, expires: Date.now() + TOKEN_TTL });
    io.to(`conv:${m.conversation_id}`).emit('message:updated', getMessage(m.id));
    maybeDelete(m);
    res.json({ url: `/api/once/${token}`, token, type: m.type, body: m.body, duration: m.duration, expiresIn: TOKEN_TTL });
  });

  // Token URL works in <img>/<video>/<audio> (supports range requests) until it expires or the viewer closes it.
  app.get('/api/once/:token', (req, res) => {
    const t = tokens.get(req.params.token);
    if (!t || t.expires < Date.now()) return res.status(410).send('Expired');
    res.set({ 'Cache-Control': 'no-store, private', 'Content-Disposition': 'inline', 'X-Content-Type-Options': 'nosniff' });
    res.sendFile(t.file, (err) => { if (err && !res.headersSent) res.status(410).send('Gone'); });
  });

  app.delete('/api/once/:token', auth, (req, res) => {
    const t = tokens.get(req.params.token);
    if (t && t.userId === req.user.id) tokens.delete(req.params.token);
    res.json({ ok: true });
  });
};
