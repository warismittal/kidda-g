require('./env');
const path = require('path');
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');
const express = require('express');
const multer = require('multer');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { Server } = require('socket.io');
const db = require('./db');

const PORT = process.env.PORT || 3000;
const DEMO_AUTO_MATCH = process.env.DEMO_AUTO_MATCH !== '0';
const JWT_SECRET = process.env.JWT_SECRET || 'kiddag-dev-secret-change-me';
const { UPLOAD_DIR, PRIVATE_DIR, DATA_DIR } = require('./paths');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
fs.mkdirSync(PRIVATE_DIR, { recursive: true });

const app = express();
const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 1e6 });

app.set('trust proxy', 1); // behind Render / Railway / Fly proxies (https, real client IP)
app.use(express.json({ limit: '1mb' }));
app.get('/healthz', (_req, res) => res.json({ ok: true }));
// Always re-check html/js/css so new versions show up on a normal refresh.
app.use(express.static(path.join(__dirname, '..', 'public'), {
  setHeaders: (res, file) => {
    if (/\.(html|js|css|json|webmanifest)$/.test(file)) res.setHeader('Cache-Control', 'no-cache');
    else res.setHeader('Cache-Control', 'public, max-age=86400');
  },
}));
app.use('/uploads', express.static(UPLOAD_DIR, { maxAge: '7d' }));

/* ------------------------------------------------------------------ helpers */

const online = new Map(); // userId -> Set(socketId)
const bots = new Set(); // bot user ids (always online)
const isOnline = (id) => bots.has(id) || (online.has(id) && online.get(id).size > 0);

const sign = (user) => jwt.sign({ id: user.id }, JWT_SECRET, { expiresIn: '30d' });

function publicUser(u, { full = false } = {}) {
  if (!u) return null;
  const out = {
    id: u.id,
    name: u.name,
    age: u.age,
    gender: u.gender,
    bio: u.bio,
    city: u.city,
    photo: u.photo,
    interests: safeJSON(u.interests, []),
    username: u.username,
    voiceIntro: u.voice_intro || null,
    about: u.about,
    isBot: !!u.is_bot,
    online: isOnline(u.id),
    lastSeen: u.last_seen,
  };
  if (full) Object.assign(out, { email: u.email, phone: u.phone, interestedIn: u.interested_in, lang: u.lang || 'en' });
  return out;
}

function normPhone(p) {
  if (!p) return null;
  const digits = String(p).replace(/[^\d+]/g, '');
  const clean = digits.startsWith('+') ? '+' + digits.slice(1).replace(/\+/g, '') : digits.replace(/\+/g, '');
  const n = clean.replace('+', '').length;
  return n >= 8 && n <= 15 ? clean : null;
}
function normUsername(u) {
  const v = String(u || '').trim().toLowerCase().replace(/^@/, '');
  return /^[a-z0-9_.]{3,20}$/.test(v) ? v : null;
}
function uniqueUsername(name) {
  const base = (String(name).toLowerCase().replace(/[^a-z0-9]/g, '') || 'user').slice(0, 14);
  for (let i = 0; i < 50; i++) {
    const u = base + (i ? Math.floor(Math.random() * 9000 + 100) : '');
    if (u.length >= 3 && !db.prepare('SELECT 1 FROM users WHERE username = ?').get(u)) return u;
  }
  return base + Date.now().toString(36);
}

function safeJSON(s, fallback) {
  try { return JSON.parse(s); } catch { return fallback; }
}

const getUser = db.prepare('SELECT * FROM users WHERE id = ?');
const isMember = db.prepare('SELECT * FROM members WHERE conversation_id = ? AND user_id = ?');
const membersOf = db.prepare(`
  SELECT m.user_id, m.role, m.last_delivered_id, m.last_read_id, u.*
  FROM members m JOIN users u ON u.id = m.user_id WHERE m.conversation_id = ?`);

function auth(req, res, next) {
  const token = (req.headers.authorization || '').replace(/^Bearer /, '');
  try {
    const { id } = jwt.verify(token, JWT_SECRET);
    const user = getUser.get(id);
    if (!user) throw new Error('no user');
    req.user = user;
    next();
  } catch {
    res.status(401).json({ error: 'Unauthorized' });
  }
}

function reactionsFor(ids) {
  if (!ids.length) return {};
  const rows = db.prepare(
    `SELECT message_id, user_id, emoji FROM reactions WHERE message_id IN (${ids.map(() => '?').join(',')})`
  ).all(...ids);
  const map = {};
  for (const r of rows) (map[r.message_id] ||= []).push({ userId: r.user_id, emoji: r.emoji });
  return map;
}

const msgSelect = `
  SELECT m.*, u.name AS sender_name, u.photo AS sender_photo,
         r.id AS r_id, r.type AS r_type, r.body AS r_body, r.deleted AS r_deleted, ru.name AS r_sender
  FROM messages m
  LEFT JOIN users u ON u.id = m.sender_id
  LEFT JOIN messages r ON r.id = m.reply_to
  LEFT JOIN users ru ON ru.id = r.sender_id`;

const opensOf = db.prepare('SELECT user_id FROM view_once_opens WHERE message_id = ?');
function viewMessages(rows) {
  const reacts = reactionsFor(rows.map((r) => r.id));
  return rows.map((m) => (m.view_once ? {
    // View-once: the media URL and caption are never sent in listings — only via /api/messages/:id/open
    id: m.id, conversationId: m.conversation_id, senderId: m.sender_id, senderName: m.sender_name, senderPhoto: m.sender_photo,
    type: m.type, body: '', mediaUrl: null, mediaName: null, duration: m.duration, deleted: !!m.deleted, createdAt: m.created_at,
    reactions: reacts[m.id] || [], replyTo: null, viewOnce: true, openedBy: opensOf.all(m.id).map((o) => o.user_id),
  } : {
    id: m.id,
    conversationId: m.conversation_id,
    senderId: m.sender_id,
    senderName: m.sender_name,
    senderPhoto: m.sender_photo,
    type: m.type,
    body: m.deleted ? '' : m.body,
    mediaUrl: m.deleted ? null : m.media_url,
    mediaName: m.media_name,
    duration: m.duration,
    deleted: !!m.deleted,
    createdAt: m.created_at,
    transcript: m.deleted ? null : m.transcript || null,
    location: m.type === 'location' && !m.deleted ? { lat: m.lat, lng: m.lng, liveUntil: m.live_until || null } : null,
    reactions: reacts[m.id] || [],
    replyTo: m.r_id
      ? { id: m.r_id, type: m.r_type, body: m.r_deleted ? 'This message was deleted' : m.r_body, senderName: m.r_sender }
      : null,
  }));
}

const getMessage = (id) => viewMessages([db.prepare(`${msgSelect} WHERE m.id = ?`).get(id)])[0];

function insertMessage({ conversationId, senderId = null, type = 'text', body = '', mediaUrl = null, mediaName = null, duration = null, replyTo = null, viewOnce = false, lat = null, lng = null, liveUntil = null, transcript = null }) {
  const { lastInsertRowid } = db
    .prepare(`INSERT INTO messages (conversation_id, sender_id, type, body, media_url, media_name, duration, reply_to, created_at, view_once, lat, lng, live_until, transcript)
              VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(conversationId, senderId, type, body, mediaUrl, mediaName, duration, replyTo, Date.now(), viewOnce ? 1 : 0, lat, lng, liveUntil, transcript);
  const id = Number(lastInsertRowid);
  if (senderId) {
    db.prepare('UPDATE members SET last_read_id = ?, last_delivered_id = ? WHERE conversation_id = ? AND user_id = ?')
      .run(id, id, conversationId, senderId);
  }
  return getMessage(id);
}

function conversationView(convId, meId) {
  const c = db.prepare('SELECT * FROM conversations WHERE id = ?').get(convId);
  if (!c) return null;
  const mem = membersOf.all(convId);
  const me = mem.find((m) => m.user_id === meId);
  if (!me) return null;
  const last = db.prepare(`${msgSelect} WHERE m.conversation_id = ? ORDER BY m.id DESC LIMIT 1`).get(convId);
  const unread = db
    .prepare('SELECT COUNT(*) n FROM messages WHERE conversation_id = ? AND id > ? AND (sender_id IS NULL OR sender_id != ?) AND type != ?')
    .get(convId, me.last_read_id, meId, 'system').n;
  const members = mem.map((m) => ({ ...publicUser(m), role: m.role }));
  const receipts = {};
  for (const m of mem) receipts[m.user_id] = { delivered: m.last_delivered_id, read: m.last_read_id };
  const other = c.type === 'direct' ? members.find((m) => m.id !== meId) : null;
  return {
    id: c.id,
    type: c.type,
    name: c.type === 'direct' ? other?.name : c.name,
    description: c.description,
    avatar: c.type === 'direct' ? other?.photo : c.avatar,
    otherUserId: other?.id || null,
    createdBy: c.created_by,
    createdAt: c.created_at,
    myRole: me.role,
    communityId: c.community_id,
    communityName: c.community_id ? db.prepare('SELECT name FROM communities WHERE id = ?').get(c.community_id)?.name : null,
    announce: !!c.announce,
    isBot: !!other?.isBot,
    members,
    receipts,
    unread,
    lastMessage: last ? viewMessages([last])[0] : null,
  };
}

const directBetween = db.prepare(`
  SELECT c.id FROM conversations c
  JOIN members a ON a.conversation_id = c.id AND a.user_id = ?
  JOIN members b ON b.conversation_id = c.id AND b.user_id = ?
  WHERE c.type = 'direct'`);

function joinRoom(userId, convId) {
  io.in(`user:${userId}`).socketsJoin(`conv:${convId}`);
}
function leaveRoom(userId, convId) {
  io.in(`user:${userId}`).socketsLeave(`conv:${convId}`);
}
function pushConversation(convId, event = 'conversation:update') {
  for (const m of membersOf.all(convId)) io.to(`user:${m.user_id}`).emit(event, conversationView(convId, m.user_id));
}

const createDirect = db.transaction((a, b) => {
  const existing = directBetween.get(a, b);
  if (existing) return { id: existing.id, created: false };
  const { lastInsertRowid } = db.prepare("INSERT INTO conversations (type, created_by, created_at) VALUES ('direct', ?, ?)").run(a, Date.now());
  const id = Number(lastInsertRowid);
  const add = db.prepare('INSERT INTO members (conversation_id, user_id) VALUES (?, ?)');
  add.run(id, a);
  add.run(id, b);
  return { id, created: true };
});

/* ---------------------------------------------------------------- auth routes */

app.post('/api/auth/register', (req, res) => {
  const { email, password, name, age, gender, interestedIn } = req.body || {};
  if (!email || !password || !name) return res.status(400).json({ error: 'Name, email and password are required' });
  const phone = normPhone(req.body.phone);
  if (req.body.phone && !phone) return res.status(400).json({ error: 'Enter a valid phone number' });
  let username = normUsername(req.body.username);
  if (req.body.username && !username) return res.status(400).json({ error: 'Username: 3–20 letters, numbers, _ or .' });
  if (username && db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) return res.status(409).json({ error: 'That username is taken' });
  if (phone && db.prepare('SELECT 1 FROM users WHERE phone = ?').get(phone)) return res.status(409).json({ error: 'That phone number is already registered' });
  username ||= uniqueUsername(name);
  if (password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' });
  if (age && (age < 18 || age > 100)) return res.status(400).json({ error: 'You must be 18 or older' });
  try {
    const { lastInsertRowid } = db
      .prepare('INSERT INTO users (email, password_hash, name, age, gender, interested_in, last_seen, username, phone) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(email.toLowerCase().trim(), bcrypt.hashSync(password, 10), name.trim(), age || null, gender || 'other', interestedIn || 'everyone', Date.now(), username, phone);
    const user = getUser.get(lastInsertRowid);
    res.json({ token: sign(user), user: publicUser(user, { full: true }) });
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) return res.status(409).json({ error: 'An account with that email already exists' });
    throw e;
  }
});

app.post('/api/auth/login', (req, res) => {
  const { password } = req.body || {};
  const id = String(req.body?.identifier || req.body?.email || '').trim();
  const user = db
    .prepare('SELECT * FROM users WHERE is_bot = 0 AND (email = ? OR username = ? OR (phone IS NOT NULL AND phone = ?))')
    .get(id.toLowerCase(), normUsername(id.replace(/^@/, '')) || '\u0000', normPhone(id) || '\u0000');
  if (!user || !bcrypt.compareSync(password || '', user.password_hash)) return res.status(401).json({ error: 'Invalid email or password' });
  res.json({ token: sign(user), user: publicUser(user, { full: true }) });
});

app.get('/api/me', auth, (req, res) => res.json(publicUser(req.user, { full: true })));

app.put('/api/me', auth, (req, res) => {
  const u = req.user;
  const b = req.body || {};
  if (b.username !== undefined && b.username !== u.username) {
    const un = normUsername(b.username);
    if (!un) return res.status(400).json({ error: 'Username: 3–20 letters, numbers, _ or .' });
    if (db.prepare('SELECT 1 FROM users WHERE username = ? AND id != ?').get(un, u.id)) return res.status(409).json({ error: 'That username is taken' });
    db.prepare('UPDATE users SET username = ? WHERE id = ?').run(un, u.id);
  }
  if (b.phone !== undefined && (b.phone || null) !== u.phone) {
    const ph = b.phone ? normPhone(b.phone) : null;
    if (b.phone && !ph) return res.status(400).json({ error: 'Enter a valid phone number' });
    if (ph && db.prepare('SELECT 1 FROM users WHERE phone = ? AND id != ?').get(ph, u.id)) return res.status(409).json({ error: 'That phone number is already in use' });
    db.prepare('UPDATE users SET phone = ? WHERE id = ?').run(ph, u.id);
  }
  if (b.lang !== undefined && /^[a-z]{2,3}(-[A-Za-z]{2,4})?$/.test(b.lang)) db.prepare('UPDATE users SET lang = ? WHERE id = ?').run(b.lang, u.id);
  if (b.voiceIntro !== undefined) {
    if (b.voiceIntro && !/^\/uploads\/[a-f0-9]+(\.[a-z0-9]+)?$/.test(b.voiceIntro)) return res.status(400).json({ error: 'Bad voice intro' });
    db.prepare('UPDATE users SET voice_intro = ? WHERE id = ?').run(b.voiceIntro || null, u.id);
  }
  if (b.about !== undefined) db.prepare('UPDATE users SET about = ? WHERE id = ?').run(String(b.about).slice(0, 140), u.id);
  const interests = Array.isArray(b.interests) ? b.interests.slice(0, 12).map((s) => String(s).slice(0, 24)) : safeJSON(u.interests, []);
  db.prepare('UPDATE users SET name=?, age=?, gender=?, interested_in=?, bio=?, city=?, interests=?, photo=? WHERE id=?').run(
    (b.name ?? u.name).trim() || u.name,
    b.age ?? u.age,
    b.gender ?? u.gender,
    b.interestedIn ?? u.interested_in,
    String(b.bio ?? u.bio).slice(0, 500),
    String(b.city ?? u.city).slice(0, 60),
    JSON.stringify(interests),
    b.photo !== undefined ? b.photo : u.photo,
    u.id
  );
  const updated = getUser.get(u.id);
  // let everyone who shares a chat with this user see the new name/photo
  const convs = db.prepare('SELECT conversation_id FROM members WHERE user_id = ?').all(u.id);
  for (const c of convs) pushConversation(c.conversation_id);
  res.json(publicUser(updated, { full: true }));
});

/* ------------------------------------------------------------------- uploads */

const upload = multer({
  storage: multer.diskStorage({
    destination: (req, _file, cb) => cb(null, req.query.private === '1' ? PRIVATE_DIR : UPLOAD_DIR),
    filename: (_req, file, cb) => {
      const ext = (path.extname(file.originalname) || mimeExt(file.mimetype)).toLowerCase().replace(/[^.a-z0-9]/g, '');
      cb(null, crypto.randomBytes(12).toString('hex') + ext);
    },
  }),
  limits: { fileSize: 25 * 1024 * 1024 },
});
function mimeExt(m = '') {
  if (m.includes('webm')) return '.webm';
  if (m.includes('ogg')) return '.ogg';
  if (m.includes('mp4')) return '.m4a';
  if (m.includes('mpeg')) return '.mp3';
  if (m.includes('png')) return '.png';
  if (m.includes('jpeg')) return '.jpg';
  return '';
}

app.post('/api/upload', auth, upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file' });
  const dir = req.query.private === '1' ? 'private' : 'uploads';
  res.json({ url: `/${dir}/${req.file.filename}`, name: req.file.originalname, size: req.file.size, mime: req.file.mimetype });
});

/* --------------------------------------------------------- discover & matches */

app.get('/api/discover', auth, (req, res) => {
  const me = req.user;
  const rows = db
    .prepare(
      `SELECT u.*, (SELECT dir FROM swipes s WHERE s.swiper_id = u.id AND s.target_id = ?) AS their_swipe
       FROM users u
       WHERE u.id != ? AND u.is_bot = 0
         AND u.id NOT IN (SELECT target_id FROM swipes WHERE swiper_id = ?)
         AND (? = 'everyone' OR u.gender = ?)
         AND (u.interested_in = 'everyone' OR u.interested_in = ?)
       ORDER BY (their_swipe = 'super') DESC, RANDOM()
       LIMIT 40`
    )
    .all(me.id, me.id, me.id, me.interested_in, me.interested_in, me.gender);
  const mine = new Set(safeJSON(me.interests, []).map((s) => s.toLowerCase()));
  res.json(
    rows.map((u) => {
      const p = publicUser(u);
      p.sharedInterests = p.interests.filter((i) => mine.has(i.toLowerCase()));
      p.superLikedYou = u.their_swipe === 'super';
      return p;
    })
  );
});

app.post('/api/swipe', auth, (req, res) => {
  const me = req.user;
  const { targetId, dir } = req.body || {};
  if (!['like', 'pass', 'super'].includes(dir)) return res.status(400).json({ error: 'Bad swipe' });
  const target = getUser.get(targetId);
  if (!target || target.id === me.id) return res.status(404).json({ error: 'User not found' });

  db.prepare('INSERT OR REPLACE INTO swipes (swiper_id, target_id, dir, created_at) VALUES (?,?,?,?)').run(me.id, target.id, dir, Date.now());
  if (dir === 'pass') return res.json({ match: false });

  // Demo profiles (@kiddag.dev) that aren't logged in like you back, so matching can be tried solo.
  if (DEMO_AUTO_MATCH && target.email.endsWith('@kiddag.dev') && !isOnline(target.id)) {
    db.prepare("INSERT OR IGNORE INTO swipes (swiper_id, target_id, dir, created_at) VALUES (?,?,'like',?)").run(target.id, me.id, Date.now());
  }
  const back = db.prepare("SELECT dir FROM swipes WHERE swiper_id = ? AND target_id = ? AND dir IN ('like','super')").get(target.id, me.id);
  if (!back) {
    if (dir === 'super') io.to(`user:${target.id}`).emit('superlike', { from: publicUser(me) });
    return res.json({ match: false });
  }

  const { id: convId, created } = createDirect(me.id, target.id);
  if (created) insertMessage({ conversationId: convId, type: 'system', body: `You matched! Say hi to each other 👋` });
  for (const uid of [me.id, target.id]) {
    joinRoom(uid, convId);
    const other = uid === me.id ? target : me;
    io.to(`user:${uid}`).emit('match', { user: publicUser(getUser.get(other.id)), conversation: conversationView(convId, uid) });
  }
  res.json({ match: true, conversationId: convId, user: publicUser(target) });
});

app.get('/api/matches', auth, (req, res) => {
  const rows = db
    .prepare(
      `SELECT u.*, c.id AS conv_id FROM conversations c
       JOIN members me ON me.conversation_id = c.id AND me.user_id = ?
       JOIN members o ON o.conversation_id = c.id AND o.user_id != ?
       JOIN users u ON u.id = o.user_id AND u.is_bot = 0
       WHERE c.type = 'direct' ORDER BY c.created_at DESC`
    )
    .all(req.user.id, req.user.id);
  res.json(rows.map((u) => ({ ...publicUser(u), conversationId: u.conv_id })));
});

app.delete('/api/matches/:userId', auth, (req, res) => {
  const other = Number(req.params.userId);
  const conv = directBetween.get(req.user.id, other);
  db.prepare("INSERT OR REPLACE INTO swipes (swiper_id, target_id, dir, created_at) VALUES (?,?,'pass',?)").run(req.user.id, other, Date.now());
  if (conv) {
    db.prepare('DELETE FROM conversations WHERE id = ?').run(conv.id);
    for (const uid of [req.user.id, other]) {
      io.to(`user:${uid}`).emit('conversation:removed', { conversationId: conv.id });
      leaveRoom(uid, conv.id);
    }
  }
  res.json({ ok: true });
});

app.get('/api/users/:id(\\d+)', auth, (req, res) => {
  const u = getUser.get(Number(req.params.id));
  if (!u) return res.status(404).json({ error: 'Not found' });
  res.json(publicUser(u));
});

/* ------------------------------------------------------------- conversations */

app.get('/api/conversations', auth, (req, res) => {
  for (const h of hooks.beforeConversations) h(req.user.id);
  const ids = db.prepare('SELECT conversation_id FROM members WHERE user_id = ?').all(req.user.id);
  const list = ids.map((r) => conversationView(r.conversation_id, req.user.id)).filter(Boolean);
  list.sort((a, b) => (b.lastMessage?.id || 0) - (a.lastMessage?.id || 0));
  res.json(list);
});

app.get('/api/conversations/:id/messages', auth, (req, res) => {
  const convId = Number(req.params.id);
  if (!isMember.get(convId, req.user.id)) return res.status(403).json({ error: 'Not a member' });
  const before = Number(req.query.before) || Number.MAX_SAFE_INTEGER;
  const rows = db.prepare(`${msgSelect} WHERE m.conversation_id = ? AND m.id < ? ORDER BY m.id DESC LIMIT 50`).all(convId, before);
  res.json(viewMessages(rows.reverse()));
});

app.post('/api/groups', auth, (req, res) => {
  const me = req.user;
  const { name, description = '', memberIds = [], avatar = null } = req.body || {};
  if (!name || !String(name).trim()) return res.status(400).json({ error: 'Group name is required' });
  const valid = [...new Set(memberIds.map(Number))].filter((id) => id !== me.id && directBetween.get(me.id, id));
  if (!valid.length) return res.status(400).json({ error: 'Add at least one of your matches' });

  const convId = db.transaction(() => {
    const { lastInsertRowid } = db
      .prepare("INSERT INTO conversations (type, name, description, avatar, created_by, created_at) VALUES ('group',?,?,?,?,?)")
      .run(String(name).trim().slice(0, 60), String(description).slice(0, 300), avatar, me.id, Date.now());
    const id = Number(lastInsertRowid);
    db.prepare("INSERT INTO members (conversation_id, user_id, role) VALUES (?, ?, 'admin')").run(id, me.id);
    const add = db.prepare('INSERT INTO members (conversation_id, user_id) VALUES (?, ?)');
    for (const uid of valid) add.run(id, uid);
    return id;
  })();

  insertMessage({ conversationId: convId, type: 'system', body: `${me.name} created the group "${String(name).trim()}"` });
  for (const uid of [me.id, ...valid]) joinRoom(uid, convId);
  pushConversation(convId, 'conversation:new');
  res.json(conversationView(convId, me.id));
});

function requireGroupAdmin(req, res) {
  const convId = Number(req.params.id);
  const c = db.prepare("SELECT * FROM conversations WHERE id = ? AND type = 'group'").get(convId);
  const m = c && isMember.get(convId, req.user.id);
  if (!c || !m) return res.status(404).json({ error: 'Group not found' }), null;
  if (m.role !== 'admin') return res.status(403).json({ error: 'Only admins can do that' }), null;
  return c;
}

app.put('/api/groups/:id', auth, (req, res) => {
  const c = requireGroupAdmin(req, res);
  if (!c) return;
  const { name = c.name, description = c.description, avatar = c.avatar } = req.body || {};
  db.prepare('UPDATE conversations SET name=?, description=?, avatar=? WHERE id=?').run(String(name).slice(0, 60), String(description).slice(0, 300), avatar, c.id);
  if (name !== c.name) {
    const msg = insertMessage({ conversationId: c.id, type: 'system', body: `${req.user.name} renamed the group to "${name}"` });
    io.to(`conv:${c.id}`).emit('message:new', msg);
  }
  pushConversation(c.id);
  res.json({ ok: true });
});

app.post('/api/groups/:id/members', auth, (req, res) => {
  const c = requireGroupAdmin(req, res);
  if (!c) return;
  const ids = [...new Set((req.body?.userIds || []).map(Number))].filter((id) => directBetween.get(req.user.id, id) && !isMember.get(c.id, id));
  const maxId = db.prepare('SELECT COALESCE(MAX(id),0) m FROM messages WHERE conversation_id = ?').get(c.id).m;
  for (const uid of ids) {
    db.prepare('INSERT INTO members (conversation_id, user_id, last_read_id, last_delivered_id) VALUES (?,?,?,?)').run(c.id, uid, maxId, maxId);
    joinRoom(uid, c.id);
    const msg = insertMessage({ conversationId: c.id, type: 'system', body: `${req.user.name} added ${getUser.get(uid).name}` });
    io.to(`conv:${c.id}`).emit('message:new', msg);
    io.to(`user:${uid}`).emit('conversation:new', conversationView(c.id, uid));
  }
  pushConversation(c.id);
  res.json({ added: ids.length });
});

app.delete('/api/groups/:id/members/:userId', auth, (req, res) => {
  const convId = Number(req.params.id);
  const target = Number(req.params.userId);
  const leaving = target === req.user.id;
  const c = leaving ? db.prepare("SELECT * FROM conversations WHERE id = ? AND type='group'").get(convId) : requireGroupAdmin(req, res);
  if (!c) return leaving ? res.status(404).json({ error: 'Group not found' }) : undefined;
  if (!isMember.get(convId, target)) return res.status(404).json({ error: 'Not a member' });

  db.prepare('DELETE FROM members WHERE conversation_id = ? AND user_id = ?').run(convId, target);
  io.to(`user:${target}`).emit('conversation:removed', { conversationId: convId });
  leaveRoom(target, convId);

  const remaining = membersOf.all(convId);
  if (!remaining.length) {
    db.prepare('DELETE FROM conversations WHERE id = ?').run(convId);
    return res.json({ ok: true });
  }
  if (!remaining.some((m) => m.role === 'admin')) {
    db.prepare("UPDATE members SET role='admin' WHERE conversation_id = ? AND user_id = ?").run(convId, remaining[0].user_id);
  }
  const body = leaving ? `${req.user.name} left` : `${req.user.name} removed ${getUser.get(target).name}`;
  io.to(`conv:${convId}`).emit('message:new', insertMessage({ conversationId: convId, type: 'system', body }));
  pushConversation(convId);
  res.json({ ok: true });
});

app.post('/api/groups/:id/admins/:userId', auth, (req, res) => {
  const c = requireGroupAdmin(req, res);
  if (!c) return;
  db.prepare("UPDATE members SET role='admin' WHERE conversation_id = ? AND user_id = ?").run(c.id, Number(req.params.userId));
  pushConversation(c.id);
  res.json({ ok: true });
});

/* ------------------------------------------------- feature modules */

const hooks = { onMessage: [], beforeConversations: [], onConnect: [] };
const ctx = {
  app, io, db, auth, hooks, bots, online, isOnline, publicUser, getUser, isMember, membersOf, insertMessage,
  conversationView, pushConversation, joinRoom, leaveRoom, createDirect, directBetween, safeJSON, normPhone, normUsername,
  getMessage, PRIVATE_DIR,
};
require('./ai')(ctx);
require('./contacts')(ctx);
require('./status')(ctx);
require('./reels')(ctx);
require('./communities')(ctx);
require('./translate')(ctx);
require('./once')(ctx);
require('./media')(ctx);

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(err.status || 500).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'File too large (max 25 MB)' : 'Server error' });
});

/* ------------------------------------------------------------------ realtime */

io.use((socket, next) => {
  try {
    const { id } = jwt.verify(socket.handshake.auth?.token, JWT_SECRET);
    const user = getUser.get(id);
    if (!user) return next(new Error('unauthorized'));
    socket.user = user;
    next();
  } catch {
    next(new Error('unauthorized'));
  }
});

const calls = new Map(); // callId -> { from, to, conversationId, kind, startedAt, acceptedAt }

function finishCall(callId, reason) {
  const call = calls.get(callId);
  if (!call) return;
  calls.delete(callId);
  const label = call.kind === 'video' ? 'Video call' : 'Voice call';
  let body;
  if (call.acceptedAt) {
    const secs = Math.round((Date.now() - call.acceptedAt) / 1000);
    body = `${label} · ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
  } else body = reason === 'rejected' ? `${label} · declined` : `Missed ${label.toLowerCase()}`;
  const msg = insertMessage({ conversationId: call.conversationId, senderId: call.from, type: 'call', body });
  io.to(`conv:${call.conversationId}`).emit('message:new', msg);
  for (const uid of [call.from, call.to]) io.to(`user:${uid}`).emit('call:ended', { callId, reason });
}

function memberRooms(userId) {
  return db.prepare('SELECT conversation_id FROM members WHERE user_id = ?').all(userId).map((r) => `conv:${r.conversation_id}`);
}

io.on('connection', (socket) => {
  const me = socket.user;
  const uid = me.id;
  if (!online.has(uid)) online.set(uid, new Set());
  const firstSocket = online.get(uid).size === 0;
  online.get(uid).add(socket.id);

  socket.join(`user:${uid}`);
  for (const h of hooks.onConnect) h(socket);
  const rooms = memberRooms(uid);
  rooms.forEach((r) => socket.join(r));
  if (firstSocket && rooms.length) socket.to(rooms).emit('presence', { userId: uid, online: true });

  // everything sent while we were away is now delivered
  for (const r of rooms) {
    const convId = Number(r.split(':')[1]);
    const max = db.prepare('SELECT COALESCE(MAX(id),0) m FROM messages WHERE conversation_id = ?').get(convId).m;
    const changed = db.prepare('UPDATE members SET last_delivered_id = ? WHERE conversation_id = ? AND user_id = ? AND last_delivered_id < ?').run(max, convId, uid, max).changes;
    if (changed) socket.to(r).emit('receipt', { conversationId: convId, userId: uid, delivered: max });
  }

  socket.on('message:send', (p = {}, ack = () => {}) => {
    const convId = Number(p.conversationId);
    if (!isMember.get(convId, uid)) return ack({ error: 'Not a member' });
    const conv = db.prepare('SELECT * FROM conversations WHERE id = ?').get(convId);
    if (conv.announce && isMember.get(convId, uid).role !== 'admin') return ack({ error: 'Only admins can post announcements' });
    const type = ['text', 'image', 'video', 'audio', 'file', 'reel', 'sticker', 'gif', 'location'].includes(p.type) ? p.type : 'text';
    const body = String(p.body || '').slice(0, 4000);
    const viewOnce = !!p.viewOnce && ['image', 'video', 'audio'].includes(type);
    if (type === 'text' && !body.trim()) return ack({ error: 'Empty message' });
    let lat = null, lng = null, liveUntil = null;
    if (type === 'location') {
      lat = Number(p.lat); lng = Number(p.lng);
      if (!(Math.abs(lat) <= 90 && Math.abs(lng) <= 180)) return ack({ error: 'Bad location' });
      const mins = [15, 60, 480].includes(Number(p.liveMinutes)) ? Number(p.liveMinutes) : 0;
      if (mins) liveUntil = Date.now() + mins * 60000;
    } else if (type !== 'text') {
      const UP = /^\/uploads\/[a-f0-9]+(\.[a-z0-9]+)?$/;
      const ok = {
        sticker: /^\/img\/stickers\/[a-z0-9-]+\.webp$/.test(p.mediaUrl) || UP.test(p.mediaUrl),
        gif: /^\/img\/gifs\/[a-z0-9-]+\.webp$/.test(p.mediaUrl) || UP.test(p.mediaUrl) || /^https:\/\/(media\d*\.giphy\.com|i\.giphy\.com|media\.tenor\.com)\/[^\s"'<>]+$/.test(p.mediaUrl || ''),
      }[type] ?? (viewOnce ? /^\/private\/[a-f0-9]+(\.[a-z0-9]+)?$/ : UP).test(p.mediaUrl || '');
      if (!ok) return ack({ error: 'Bad media' });
    }
    const replyTo = p.replyTo && db.prepare('SELECT id FROM messages WHERE id = ? AND conversation_id = ?').get(p.replyTo, convId) ? p.replyTo : null;
    const msg = insertMessage({
      conversationId: convId, senderId: uid, type, body,
      mediaUrl: p.mediaUrl || null, mediaName: p.mediaName ? String(p.mediaName).slice(0, 120) : null,
      duration: Number(p.duration) || null, replyTo: viewOnce ? null : replyTo, viewOnce,
      lat, lng, liveUntil, transcript: type === 'audio' && p.transcript ? String(p.transcript).slice(0, 4000) : null,
    });
    io.to(`conv:${convId}`).emit('message:new', { ...msg, tempId: p.tempId });
    ack({ ok: true, message: msg });
    for (const h of hooks.onMessage) h(msg, conv, me);
  });

  const updatePointer = (field) => ({ conversationId, messageId }) => {
    const convId = Number(conversationId);
    const id = Number(messageId);
    const m = isMember.get(convId, uid);
    if (!m || !id) return;
    const sets = field === 'read' ? 'last_read_id = MAX(last_read_id, ?), last_delivered_id = MAX(last_delivered_id, ?)' : 'last_delivered_id = MAX(last_delivered_id, ?)';
    const args = field === 'read' ? [id, id] : [id];
    db.prepare(`UPDATE members SET ${sets} WHERE conversation_id = ? AND user_id = ?`).run(...args, convId, uid);
    const now = isMember.get(convId, uid);
    io.to(`conv:${convId}`).emit('receipt', { conversationId: convId, userId: uid, delivered: now.last_delivered_id, read: now.last_read_id });
  };
  socket.on('message:delivered', updatePointer('delivered'));
  socket.on('message:read', updatePointer('read'));

  socket.on('typing', ({ conversationId, isTyping, kind = 'typing' } = {}) => {
    const convId = Number(conversationId);
    if (!isMember.get(convId, uid)) return;
    socket.to(`conv:${convId}`).emit('typing', { conversationId: convId, userId: uid, name: me.name, isTyping: !!isTyping, kind });
  });

  socket.on('message:delete', ({ messageId } = {}) => {
    const m = db.prepare('SELECT * FROM messages WHERE id = ? AND sender_id = ?').get(messageId, uid);
    if (!m) return;
    db.prepare("UPDATE messages SET deleted = 1, body = '', media_url = NULL WHERE id = ?").run(m.id);
    if (m.view_once && m.media_url) fs.unlink(path.join(PRIVATE_DIR, path.basename(m.media_url)), () => {});
    io.to(`conv:${m.conversation_id}`).emit('message:updated', getMessage(m.id));
  });

  socket.on('message:react', ({ messageId, emoji } = {}) => {
    const m = db.prepare('SELECT * FROM messages WHERE id = ?').get(messageId);
    if (!m || !isMember.get(m.conversation_id, uid)) return;
    const existing = db.prepare('SELECT emoji FROM reactions WHERE message_id = ? AND user_id = ?').get(m.id, uid);
    if (existing && existing.emoji === emoji) db.prepare('DELETE FROM reactions WHERE message_id = ? AND user_id = ?').run(m.id, uid);
    else db.prepare('INSERT OR REPLACE INTO reactions (message_id, user_id, emoji) VALUES (?,?,?)').run(m.id, uid, String(emoji).slice(0, 8));
    io.to(`conv:${m.conversation_id}`).emit('message:updated', getMessage(m.id));
  });

  /* ---- WebRTC call signalling (1:1 calls inside direct chats) ---- */
  socket.on('call:invite', ({ conversationId, kind } = {}, ack = () => {}) => {
    const convId = Number(conversationId);
    const conv = db.prepare("SELECT * FROM conversations WHERE id = ? AND type = 'direct'").get(convId);
    if (!conv || !isMember.get(convId, uid)) return ack({ error: 'Calls work in 1:1 chats' });
    const other = membersOf.all(convId).find((m) => m.user_id !== uid);
    if (other.is_bot) return ack({ error: "Kidda AI can't take calls — try sending a voice note instead 🎙" });
    if (!isOnline(other.user_id)) {
      calls.set('x', { from: uid, to: other.user_id, conversationId: convId, kind });
      finishCall('x', 'offline');
      return ack({ error: `${other.name} is offline` });
    }
    const callId = crypto.randomUUID();
    calls.set(callId, { from: uid, to: other.user_id, conversationId: convId, kind: kind === 'video' ? 'video' : 'audio', startedAt: Date.now() });
    io.to(`user:${other.user_id}`).emit('call:incoming', { callId, conversationId: convId, kind, from: publicUser(me) });
    setTimeout(() => calls.get(callId) && !calls.get(callId).acceptedAt && finishCall(callId, 'missed'), 35000);
    ack({ callId, to: publicUser(getUser.get(other.user_id)) });
  });

  socket.on('call:accept', ({ callId } = {}) => {
    const call = calls.get(callId);
    if (!call || call.to !== uid) return;
    call.acceptedAt = Date.now();
    io.to(`user:${call.from}`).emit('call:accepted', { callId });
    socket.to(`user:${uid}`).emit('call:ended', { callId, reason: 'answered-elsewhere' });
  });

  socket.on('call:reject', ({ callId } = {}) => {
    const call = calls.get(callId);
    if (call && call.to === uid) finishCall(callId, 'rejected');
  });

  socket.on('call:end', ({ callId } = {}) => {
    const call = calls.get(callId);
    if (call && (call.from === uid || call.to === uid)) finishCall(callId, 'ended');
  });

  socket.on('call:signal', ({ callId, data } = {}) => {
    const call = calls.get(callId);
    if (!call || (call.from !== uid && call.to !== uid)) return;
    const to = call.from === uid ? call.to : call.from;
    io.to(`user:${to}`).emit('call:signal', { callId, data });
  });

  socket.on('disconnect', () => {
    const set = online.get(uid);
    set?.delete(socket.id);
    if (set && set.size === 0) {
      online.delete(uid);
      const now = Date.now();
      db.prepare('UPDATE users SET last_seen = ? WHERE id = ?').run(now, uid);
      const rs = memberRooms(uid);
      if (rs.length) io.to(rs).emit('presence', { userId: uid, online: false, lastSeen: now });
      for (const [id, c] of calls) if (c.from === uid || c.to === uid) finishCall(id, 'ended');
    }
  });
});

// First boot on a fresh server: load the demo data so the app isn't empty (set SEED_ON_EMPTY=0 to skip).
if (process.env.SEED_ON_EMPTY !== '0' && db.prepare('SELECT COUNT(*) n FROM users WHERE COALESCE(is_bot, 0) = 0').get().n === 0) {
  console.log('Empty database — loading demo data…');
  require('./seed');
}
if (process.env.NODE_ENV === 'production' && !process.env.JWT_SECRET) console.warn('⚠️  JWT_SECRET is not set — using the insecure dev default. Set it in your host settings.');
server.listen(PORT, () => {
  console.log(`👋 Kidda-G running at http://localhost:${PORT} (data in ${DATA_DIR})`);
  require('./keepalive')();
});
