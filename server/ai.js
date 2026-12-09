// Kidda AI — a chatbot that lives in every user's chat list, plus icebreaker / bio helpers.
// Uses Anthropic if ANTHROPIC_API_KEY is set, else any OpenAI-compatible API (OPENAI_API_KEY + OPENAI_BASE_URL),
// else a small offline fallback so the feature still works in a demo.
const crypto = require('crypto');
const bcrypt = require('bcryptjs');

const BOT_EMAIL = 'ai@kiddag.bot';

module.exports = (ctx) => {
  const { app, db, auth, hooks, bots, io, insertMessage, createDirect, joinRoom, getUser, safeJSON } = ctx;

  let bot = db.prepare('SELECT * FROM users WHERE email = ?').get(BOT_EMAIL);
  if (!bot) {
    const { lastInsertRowid } = db
      .prepare(`INSERT INTO users (email, password_hash, name, username, bio, about, is_bot, gender, interested_in)
                VALUES (?, ?, 'Kidda AI', 'kiddaai', ?, ?, 1, 'other', 'everyone')`)
      .run(BOT_EMAIL, bcrypt.hashSync(crypto.randomBytes(24).toString('hex'), 4),
        'Your dating & conversation coach. Ask me for icebreakers, date ideas, bio tips or how to reply.',
        '✨ Always here to help');
    bot = getUser.get(lastInsertRowid);
  }
  bots.add(bot.id);

  // Ignore empty/placeholder values ("none", "null", "-") so a dummy key never hides a real one.
  const clean = (v) => { v = String(v || '').trim(); return v && !/^(none|null|undefined|n\/?a|-|x|0|false)$/i.test(v) ? v : ''; };
  const KEYS = { openai: clean(process.env.OPENAI_API_KEY), anthropic: clean(process.env.ANTHROPIC_API_KEY) };
  // Try every configured provider in order; if one fails, the next is used, then the offline helper.
  const providers = [KEYS.openai && 'openai', KEYS.anthropic && 'anthropic'].filter(Boolean);
  const provider = providers[0] || 'offline';
  const mask = (k) => (k ? `${k.slice(0, 4)}…${k.slice(-4)}` : '');
  console.log(`✨ Kidda AI provider: ${provider}${providers.length ? ` (${providers.map((p) => `${p} key ${mask(KEYS[p])}`).join(', ')}; model ${process.env.AI_MODEL || 'default'}${KEYS.openai ? `; base ${process.env.OPENAI_BASE_URL || 'api.openai.com'}` : ''})` : ' — add OPENAI_API_KEY or ANTHROPIC_API_KEY for real answers'}`);

  /* ---------- make sure every user has a chat with the bot ---------- */
  function ensureChat(userId) {
    const u = getUser.get(userId);
    if (!u || u.is_bot) return;
    const { id, created } = createDirect(userId, bot.id);
    if (created) {
      insertMessage({
        conversationId: id, senderId: bot.id, type: 'text',
        body: `Hey ${u.name}! I'm Kidda AI ✨\n\nI can help you:\n• write a bio that gets matches\n• come up with icebreakers\n• plan a first date\n• figure out how to reply to someone\n\nWhat's on your mind?`,
      });
      joinRoom(userId, id);
    }
  }
  hooks.beforeConversations.push(ensureChat);

  /* ---------- LLM call ---------- */
  async function complete(system, messages, maxTokens = 600) {
    let lastErr = null;
    for (const p of providers) {
      try {
        const out = await callProvider(p, system, messages, maxTokens);
        if (out) return out;
        lastErr = new Error(`${p} returned an empty reply`);
      } catch (e) {
        lastErr = e;
        console.error(`AI provider failed (${p}): ${e.message}`);
      }
    }
    if (lastErr) throw lastErr;
    return null;
  }

  async function callProvider(which, system, messages, maxTokens) {
    if (which === 'anthropic') {
      const r = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-api-key': KEYS.anthropic, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({ model: (KEYS.openai ? process.env.ANTHROPIC_MODEL : process.env.AI_MODEL) || 'claude-haiku-5-5', max_tokens: maxTokens, system, messages }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error?.message || `Anthropic error ${r.status}`);
      return j.content.filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
    }
    if (which === 'openai') {
      const base = (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');
      // Gemini "thinking" models spend output tokens on reasoning first: ask for low effort and give more room.
      const thinking = /googleapis|gemini/i.test(base + (process.env.AI_MODEL || ''));
      const call = (extra) => fetch(`${base}/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${KEYS.openai}` },
        body: JSON.stringify({
          model: process.env.AI_MODEL || 'gpt-4o-mini',
          max_tokens: thinking ? Math.max(2048, maxTokens * 4) : maxTokens,
          messages: [{ role: 'system', content: system }, ...messages],
          ...extra,
        }),
      });
      let r = await call(thinking ? { reasoning_effort: 'low' } : {});
      if (!r.ok && thinking && r.status === 400) r = await call({}); // model doesn't accept reasoning_effort
      const j = await r.json();
      if (!r.ok) throw new Error(j.error?.message || j[0]?.error?.message || `AI error ${r.status}`);
      return (j.choices?.[0]?.message?.content || '').trim();
    }
    return null;
  }

  function profileLine(u) {
    const i = safeJSON(u.interests, []);
    return `${u.name}${u.age ? `, ${u.age}` : ''}${u.city ? `, ${u.city}` : ''}. Bio: "${u.bio || '(empty)'}". Interests: ${i.join(', ') || '(none)'}.`;
  }

  const SYSTEM = (u) => `You are Kidda AI, the friendly built-in assistant of "Kidda-G", a dating app with WhatsApp-style chat.
You help the user with: icebreakers and openers, how to reply to a match, profile bio writing, first-date ideas, dating confidence, and how to use the app (Discover swipes, Chats, Status, Reels, Communities, Contacts, voice notes, calls, message translation 🌐, read-aloud speaker 🔊 and view-once ① photos/videos/voice notes).
Style: warm, playful, concise — this is a chat bubble, so keep replies under ~120 words, use short lines or simple "•" bullets, no markdown headings or bold.
Be respectful and inclusive. Encourage consent, honesty and safety (meet in public places, tell a friend, never send money to matches). Don't help deceive or manipulate anyone.
The user's profile: ${profileLine(u)}`;

  /* ---------- offline fallback brain ---------- */
  function offline(text, u) {
    const t = text.toLowerCase();
    const interests = safeJSON(u.interests, []);
    const pick = (a) => a[Math.floor(Math.random() * a.length)];
    if (/\b(hi|hey|hello|yo|namaste)\b/.test(t) && t.length < 20) return `Hey ${u.name}! 👋 Want icebreakers, bio help or a first-date idea?`;
    if (/bio|profile/.test(t)) return `Here's a bio draft:\n\n"${interests.length ? `${interests.slice(0, 2).join(' + ')} enthusiast` : 'Curious human'}${u.city ? ` in ${u.city}` : ''}. Looking for someone who can keep up with my playlist and my bad puns. Bonus points if you know a good chai spot ☕"\n\nTip: end with a question or a hook people can reply to.`;
    if (/ice ?breaker|opener|first message|start (a )?conversation|what (should|do) i (say|text)/.test(t)) return `Try one of these:\n• "Okay, settle this: mountains or beaches?"\n• "Your profile says ${interests[0] || 'you love adventures'} — what got you into it?"\n• "Two truths and a lie, go 😄"\n\nOpeners that ask about something specific in their profile get way more replies.`;
    if (/date|plan|where (should|to) (we )?go|meet/.test(t)) return `First-date ideas:\n• ${pick(['A coffee walk in a park', 'Street food crawl', 'Board-game café'])}\n• ${pick(['Sunset at a viewpoint', 'A small gallery or museum', 'Live music at a café'])}\n• ${pick(['Bowling or arcade', 'Cooking class', 'Bookstore + dessert'])}\n\nKeep it public, low-pressure and ~90 minutes. Tell a friend where you're going 💛`;
    if (/reply|respond|ghost|left on read|no reply/.test(t)) return `If they've gone quiet, one light follow-up is fine — e.g. "Still thinking about that chai debate 😄 how's your week going?" If there's no reply after that, let it go; the right person will match your energy.`;
    if (/nervous|anxious|scared|confiden/.test(t)) return `Totally normal! Remember they matched with you too. Prepare 2–3 questions you're curious about, listen more than you plan, and treat it as meeting a new friend. You've got this 💪`;
    return pick([
      `Good question! I'm running in offline mode right now (no AI key set), so I'm a bit limited — try asking me for "icebreakers", "bio help", "date ideas" or "how to reply".`,
      `I'd love to help with that! In offline mode I'm best at icebreakers, bios, date ideas and reply tips. Ask your developer to add an API key for smarter answers ✨`,
    ]);
  }

  /* ---------- reply when a user messages the bot ---------- */
  const busy = new Map(); // convId -> promise chain
  hooks.onMessage.push((msg, conv) => {
    if (conv.type !== 'direct' || msg.senderId === bot.id) return;
    if (!db.prepare('SELECT 1 FROM members WHERE conversation_id = ? AND user_id = ?').get(conv.id, bot.id)) return;
    const prev = busy.get(conv.id) || Promise.resolve();
    const next = prev.then(() => respond(conv.id, msg)).catch((e) => console.error('AI error', e));
    busy.set(conv.id, next);
  });

  async function respond(convId, msg) {
    const room = `conv:${convId}`;
    db.prepare('UPDATE members SET last_read_id = ?, last_delivered_id = ? WHERE conversation_id = ? AND user_id = ?').run(msg.id, msg.id, convId, bot.id);
    io.to(room).emit('receipt', { conversationId: convId, userId: bot.id, delivered: msg.id, read: msg.id });
    io.to(room).emit('typing', { conversationId: convId, userId: bot.id, name: bot.name, isTyping: true, kind: 'typing' });

    const user = getUser.get(msg.senderId);
    let reply;
    const spoken = msg.type === 'audio' && msg.transcript;
    if (msg.type !== 'text' && !spoken) {
      reply = {
        audio: "I couldn't catch that voice note 🎧 — try again with transcripts on, or type it out?",
        sticker: 'Haha love the sticker 😄 What can I help you with?',
        gif: 'That GIF is a whole mood 😂 What’s up?',
        location: 'Got your location pin 📍 Tip: share live location with a friend when you meet a match for the first time!',
      }[msg.type] || "Nice! I can only read text for now, but tell me what you'd like help with 🙂";
    } else {
      const history = db
        .prepare("SELECT sender_id, body FROM messages WHERE conversation_id = ? AND type = 'text' AND deleted = 0 ORDER BY id DESC LIMIT 20")
        .all(convId).reverse();
      const messages = [];
      for (const h of history) {
        const role = h.sender_id === bot.id ? 'assistant' : 'user';
        if (messages.length && messages.at(-1).role === role) messages.at(-1).content += `\n${h.body}`;
        else messages.push({ role, content: h.body });
      }
      while (messages.length && messages[0].role !== 'user') messages.shift();
      try {
        if (spoken) {
          if (messages.at(-1)?.role === 'user') messages.at(-1).content += `\n${msg.transcript}`;
          else messages.push({ role: 'user', content: msg.transcript });
        }
        reply = (await complete(SYSTEM(user), messages)) || offline(spoken || msg.body, user);
      } catch (e) {
        console.error('AI provider failed:', e.message);
        reply = offline(spoken || msg.body, user);
      }
      if (provider === 'offline') await new Promise((r) => setTimeout(r, 700 + Math.random() * 700));
    }
    const out = insertMessage({ conversationId: convId, senderId: bot.id, type: 'text', body: reply.slice(0, 4000) });
    io.to(room).emit('typing', { conversationId: convId, userId: bot.id, name: bot.name, isTyping: false });
    io.to(room).emit('message:new', out);
  }

  /* ---------- icebreakers for a chat ---------- */
  app.post('/api/ai/icebreakers', auth, async (req, res) => {
    const me = req.user;
    const convId = Number(req.body?.conversationId);
    const other = db
      .prepare('SELECT u.* FROM members m JOIN users u ON u.id = m.user_id WHERE m.conversation_id = ? AND m.user_id != ? LIMIT 1')
      .get(convId, me.id);
    if (!other || !db.prepare('SELECT 1 FROM members WHERE conversation_id = ? AND user_id = ?').get(convId, me.id)) return res.status(404).json({ error: 'Chat not found' });

    const recent = db
      .prepare("SELECT m.sender_id, m.body FROM messages m WHERE m.conversation_id = ? AND m.type = 'text' AND m.deleted = 0 ORDER BY m.id DESC LIMIT 10")
      .all(convId).reverse()
      .map((m) => `${m.sender_id === me.id ? me.name : other.name}: ${m.body}`).join('\n');

    const fallback = () => {
      const mine = new Set(safeJSON(me.interests, []).map((s) => s.toLowerCase()));
      const theirs = safeJSON(other.interests, []);
      const shared = theirs.find((i) => mine.has(i.toLowerCase()));
      return [
        shared ? `We both love ${shared.toLowerCase()} — what's your favourite thing about it?` : `Your profile says ${theirs[0] || 'a lot of good things'} — tell me more!`,
        `Quick one: ${['mountains or beaches', 'chai or coffee', 'sunrise or sunset', 'books or movies'][Math.floor(Math.random() * 4)]}? 😄`,
        `What's the best thing that happened to you this week${other.city ? ` in ${other.city}` : ''}?`,
      ];
    };

    let suggestions;
    try {
      const text = await complete(
        `You write short, natural, flirty-but-respectful chat messages for a dating app. Reply ONLY with a JSON array of 3 strings, each under 25 words, no numbering.`,
        [{ role: 'user', content: `I am ${profileLine(me)}\nI'm chatting with ${profileLine(other)}\n${recent ? `Recent messages:\n${recent}\n\nSuggest 3 good next messages from me.` : 'Suggest 3 opening messages from me that reference their profile.'}` }],
        300
      );
      if (text) suggestions = JSON.parse(text.slice(text.indexOf('['), text.lastIndexOf(']') + 1));
    } catch (e) {
      console.error('icebreakers failed:', e.message);
    }
    if (!Array.isArray(suggestions) || !suggestions.length) suggestions = fallback();
    res.json({ suggestions: suggestions.slice(0, 3).map(String), provider });
  });

  /* ---------- bio writer ---------- */
  app.post('/api/ai/bio', auth, async (req, res) => {
    const draft = { ...req.user, ...(req.body || {}), interests: JSON.stringify(req.body?.interests || safeJSON(req.user.interests, [])) };
    let bio = null;
    try {
      bio = await complete('You write dating-app bios. Reply with ONLY the bio text: 1–3 sentences, max 300 characters, warm, specific, ends with a hook people can reply to. No hashtags, no quotes.',
        [{ role: 'user', content: `Write a bio for: ${profileLine(draft)}` }], 200);
    } catch (e) { console.error('bio failed:', e.message); }
    if (!bio) {
      const i = safeJSON(draft.interests, []);
      bio = `${i.slice(0, 2).join(' & ') || 'Good conversations'} on weekdays, ${i[2] || 'spontaneous plans'} on weekends${draft.city ? ` around ${draft.city}` : ''}. Tell me your most controversial food opinion 🍕`;
    }
    res.json({ bio: bio.replace(/^"|"$/g, '').slice(0, 500), provider });
  });

  app.get('/api/ai/info', auth, (_req, res) => res.json({ provider, botId: bot.id }));

  ctx.botId = bot.id;
  ctx.ai = { complete, provider };
};
