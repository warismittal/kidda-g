// Communities: a container of groups with an admin-only announcements channel (WhatsApp-style).
module.exports = (ctx) => {
  const { app, db, auth, io, getUser, insertMessage, conversationView, pushConversation, joinRoom, leaveRoom } = ctx;

  const getCommunity = db.prepare('SELECT * FROM communities WHERE id = ?');
  const memberOf = db.prepare('SELECT * FROM community_members WHERE community_id = ? AND user_id = ?');
  const inConv = db.prepare('SELECT * FROM members WHERE conversation_id = ? AND user_id = ?');

  function view(c, uid) {
    const me = memberOf.get(c.id, uid);
    const groups = db.prepare('SELECT * FROM conversations WHERE community_id = ? ORDER BY announce DESC, created_at ASC').all(c.id).map((g) => ({
      id: g.id,
      name: g.name,
      description: g.description,
      announce: !!g.announce,
      memberCount: db.prepare('SELECT COUNT(*) n FROM members WHERE conversation_id = ?').get(g.id).n,
      joined: !!inConv.get(g.id, uid),
    }));
    return {
      id: c.id, name: c.name, description: c.description, avatar: c.avatar, createdBy: c.created_by,
      announceConvId: c.announce_conv_id,
      memberCount: db.prepare('SELECT COUNT(*) n FROM community_members WHERE community_id = ?').get(c.id).n,
      myRole: me?.role || null,
      groups,
    };
  }

  const notify = (communityId) => {
    for (const m of db.prepare('SELECT user_id FROM community_members WHERE community_id = ?').all(communityId)) io.to(`user:${m.user_id}`).emit('community:update', { id: communityId });
  };

  function addToConv(convId, uid, role = 'member') {
    if (inConv.get(convId, uid)) return false;
    const maxId = db.prepare('SELECT COALESCE(MAX(id),0) m FROM messages WHERE conversation_id = ?').get(convId).m;
    db.prepare('INSERT INTO members (conversation_id, user_id, role, last_read_id, last_delivered_id) VALUES (?,?,?,?,?)').run(convId, uid, role, maxId, maxId);
    joinRoom(uid, convId);
    return true;
  }

  function createGroup(communityId, name, description, creator, announce = false) {
    const { lastInsertRowid } = db
      .prepare("INSERT INTO conversations (type, name, description, created_by, created_at, community_id, announce) VALUES ('group',?,?,?,?,?,?)")
      .run(String(name).slice(0, 60), String(description || '').slice(0, 300), creator, Date.now(), communityId, announce ? 1 : 0);
    const id = Number(lastInsertRowid);
    db.prepare("INSERT INTO members (conversation_id, user_id, role) VALUES (?, ?, 'admin')").run(id, creator);
    insertMessage({ conversationId: id, type: 'system', body: announce ? 'Only community admins can send messages here' : `${getUser.get(creator).name} created the group "${name}"` });
    joinRoom(creator, id);
    return id;
  }

  app.get('/api/communities', auth, (req, res) => {
    const uid = req.user.id;
    const all = db.prepare('SELECT c.*, (SELECT COUNT(*) FROM community_members m WHERE m.community_id = c.id) n FROM communities c ORDER BY n DESC, c.created_at DESC').all();
    const mine = all.filter((c) => memberOf.get(c.id, uid)).map((c) => view(c, uid));
    const explore = all.filter((c) => !memberOf.get(c.id, uid)).slice(0, 30).map((c) => view(c, uid));
    res.json({ mine, explore });
  });

  app.get('/api/communities/:id', auth, (req, res) => {
    const c = getCommunity.get(Number(req.params.id));
    if (!c) return res.status(404).json({ error: 'Community not found' });
    res.json(view(c, req.user.id));
  });

  app.post('/api/communities', auth, (req, res) => {
    const { name, description = '', avatar = null } = req.body || {};
    if (!name || !String(name).trim()) return res.status(400).json({ error: 'Community name is required' });
    const me = req.user.id;
    const id = db.transaction(() => {
      const { lastInsertRowid } = db.prepare('INSERT INTO communities (name, description, avatar, created_by, created_at) VALUES (?,?,?,?,?)')
        .run(String(name).trim().slice(0, 60), String(description).slice(0, 400), avatar, me, Date.now());
      const cid = Number(lastInsertRowid);
      db.prepare("INSERT INTO community_members (community_id, user_id, role) VALUES (?, ?, 'admin')").run(cid, me);
      const ann = createGroup(cid, `📢 ${String(name).trim()}`, 'Announcements from the community admins', me, true);
      db.prepare('UPDATE communities SET announce_conv_id = ? WHERE id = ?').run(ann, cid);
      createGroup(cid, 'General', 'Chat about anything', me);
      return cid;
    })();
    for (const g of db.prepare('SELECT id FROM conversations WHERE community_id = ?').all(id)) pushConversation(g.id, 'conversation:new');
    res.json(view(getCommunity.get(id), me));
  });

  app.put('/api/communities/:id', auth, (req, res) => {
    const c = getCommunity.get(Number(req.params.id));
    if (!c || memberOf.get(c.id, req.user.id)?.role !== 'admin') return res.status(403).json({ error: 'Only admins can edit the community' });
    const { name = c.name, description = c.description, avatar = c.avatar } = req.body || {};
    db.prepare('UPDATE communities SET name = ?, description = ?, avatar = ? WHERE id = ?').run(String(name).slice(0, 60), String(description).slice(0, 400), avatar, c.id);
    notify(c.id);
    res.json(view(getCommunity.get(c.id), req.user.id));
  });

  app.post('/api/communities/:id/join', auth, (req, res) => {
    const c = getCommunity.get(Number(req.params.id));
    if (!c) return res.status(404).json({ error: 'Community not found' });
    const uid = req.user.id;
    db.prepare('INSERT OR IGNORE INTO community_members (community_id, user_id, joined_at) VALUES (?,?,?)').run(c.id, uid, Date.now());
    if (c.announce_conv_id && addToConv(c.announce_conv_id, uid)) io.to(`user:${uid}`).emit('conversation:new', conversationView(c.announce_conv_id, uid));
    notify(c.id);
    res.json(view(c, uid));
  });

  app.post('/api/communities/:id/leave', auth, (req, res) => {
    const c = getCommunity.get(Number(req.params.id));
    const uid = req.user.id;
    if (!c || !memberOf.get(c.id, uid)) return res.status(404).json({ error: 'Not a member' });
    const convs = db.prepare('SELECT id FROM conversations WHERE community_id = ?').all(c.id);
    db.transaction(() => {
      db.prepare('DELETE FROM community_members WHERE community_id = ? AND user_id = ?').run(c.id, uid);
      for (const g of convs) db.prepare('DELETE FROM members WHERE conversation_id = ? AND user_id = ?').run(g.id, uid);
      const left = db.prepare('SELECT * FROM community_members WHERE community_id = ? ORDER BY joined_at').all(c.id);
      if (left.length && !left.some((m) => m.role === 'admin')) {
        db.prepare("UPDATE community_members SET role = 'admin' WHERE community_id = ? AND user_id = ?").run(c.id, left[0].user_id);
        if (c.announce_conv_id) db.prepare("UPDATE members SET role = 'admin' WHERE conversation_id = ? AND user_id = ?").run(c.announce_conv_id, left[0].user_id);
      }
    })();
    for (const g of convs) {
      io.to(`user:${uid}`).emit('conversation:removed', { conversationId: g.id, silent: true });
      leaveRoom(uid, g.id);
      pushConversation(g.id);
    }
    notify(c.id);
    res.json({ ok: true });
  });

  app.post('/api/communities/:id/groups', auth, (req, res) => {
    const c = getCommunity.get(Number(req.params.id));
    if (!c || memberOf.get(c.id, req.user.id)?.role !== 'admin') return res.status(403).json({ error: 'Only admins can add groups' });
    const { name, description = '' } = req.body || {};
    if (!name || !String(name).trim()) return res.status(400).json({ error: 'Group name is required' });
    const gid = createGroup(c.id, String(name).trim(), description, req.user.id);
    pushConversation(gid, 'conversation:new');
    notify(c.id);
    res.json(view(c, req.user.id));
  });

  app.post('/api/communities/:id/groups/:gid/join', auth, (req, res) => {
    const c = getCommunity.get(Number(req.params.id));
    const gid = Number(req.params.gid);
    const g = db.prepare('SELECT * FROM conversations WHERE id = ? AND community_id = ?').get(gid, c?.id);
    if (!c || !g) return res.status(404).json({ error: 'Group not found' });
    if (!memberOf.get(c.id, req.user.id)) return res.status(403).json({ error: 'Join the community first' });
    if (addToConv(gid, req.user.id)) {
      io.to(`conv:${gid}`).emit('message:new', insertMessage({ conversationId: gid, type: 'system', body: `${req.user.name} joined` }));
      pushConversation(gid);
      io.to(`user:${req.user.id}`).emit('conversation:new', conversationView(gid, req.user.id));
    }
    notify(c.id);
    res.json(conversationView(gid, req.user.id));
  });
};
