import {
  $, $$, api, uploadFile, token, esc, linkify, avatar, gradientFor, initials,
  clock, dayLabel, listTime, lastSeen, fmtDur, toast, openModal, closeModal, blip,
  guessLang, speak, stopSpeaking, isSpeaking,
} from './ui.js';
import { setupCalls } from './call.js';
import { initStatus } from './status.js';
import { initReels } from './reels.js';
import { initCommunities } from './communities.js';
import { initContacts } from './contacts.js';
import { initExpressions } from './expressions.js';
import { initLocation } from './location.js';
import { initA11y, a11y, announce, openPanel as openA11y } from './a11y.js';
import { initShield } from './shield.js';
import { startRecording, canTranscribe, canRecord, speechLocale } from './recorder.js';

let xp = null;   // emoji / GIF / sticker panel
let loc = null;  // location sharing

const state = {
  me: null,
  socket: null,
  calls: null,
  view: 'discover',
  convs: new Map(),      // id -> conversation
  messages: new Map(),   // convId -> [messages]
  hasMore: new Map(),    // convId -> bool
  activeId: null,
  typing: new Map(),     // convId -> Map(userId -> {name, kind, t})
  matches: [],
  deck: [],
  justSwiped: null,
  replyTo: null,
  search: '',
};

// shared with the feature modules
const ctx = { state, onShow: {}, onHide: {} };

/* ---------- translation & speaker state ---------- */
state.langs = { en: 'English' };
const tr = { cache: new Map(), shown: new Set(), hidden: new Set(), loading: new Set(), failed: new Set(), speakAfter: new Set(), queue: [], running: 0 };
const PREFS_KEY = 'kiddag_chat_prefs';
const prefsAll = () => { try { return JSON.parse(localStorage.getItem(PREFS_KEY)) || {}; } catch { return {}; } };
const chatPrefs = (id) => prefsAll()[id] || {};
function setChatPrefs(id, p) { const all = prefsAll(); all[id] = { ...all[id], ...p }; try { localStorage.setItem(PREFS_KEY, JSON.stringify(all)); } catch {} }
const targetLang = (convId) => chatPrefs(convId).lang || state.me?.lang || 'en';
const translatable = (m) => m && !m.viewOnce && !m.deleted && typeof m.id === 'number' && !!m.body && ['text', 'image', 'video', 'file', 'reel'].includes(m.type);
const VIEWS = ['discover', 'chats', 'status', 'reels', 'communities', 'contacts', 'profile'];

const REACTIONS = ['❤️', '😂', '😍', '🥺', '😮', '😢', '🔥', '👍', '🙏', '🫶', '💀', '🎉', '💯', '😡'];
const isMobile = () => matchMedia('(max-width: 820px)').matches;

/* ================================================================== AUTH */

let authMode = 'login';
function setAuthMode(mode) {
  authMode = mode;
  $('#auth').classList.toggle('register', mode === 'register');
  $$('.tab').forEach((t) => t.classList.toggle('active', t.dataset.mode === mode));
  $('#auth-submit').textContent = mode === 'login' ? 'Log in' : 'Create account';
  $$('.reg-only input').forEach((i) => (i.required = mode === 'register' && ['name', 'age', 'email'].includes(i.name)));
  $('[name=identifier]').required = mode === 'login';
  $('#auth-error').textContent = '';
}
$$('.tab').forEach((t) => (t.onclick = () => setAuthMode(t.dataset.mode)));

$('#auth-form').onsubmit = async (e) => {
  e.preventDefault();
  const f = Object.fromEntries(new FormData(e.target));
  if (f.age) f.age = Number(f.age);
  if (authMode === 'login') delete f.email;
  else delete f.identifier;
  try {
    const { token: t, user } = await api(`/auth/${authMode}`, { method: 'POST', body: f });
    token.set(t);
    start(user, authMode === 'register');
  } catch (err) {
    $('#auth-error').textContent = err.message;
  }
};

$$('[data-demo]').forEach((b) => (b.onclick = async () => {
  try {
    const { token: t, user } = await api('/auth/login', { method: 'POST', body: { identifier: b.dataset.demo, password: 'kidda123' } });
    token.set(t);
    start(user);
  } catch (err) {
    $('#auth-error').textContent = err.status === 401 ? 'Demo users missing — run "npm run seed" first.' : err.message;
  }
}));

function logout() {
  token.clear();
  location.hash = '';
  location.reload();
}

/* ================================================================== BOOT */

async function boot() {
  if (!token.get()) return showAuth();
  try { start(await api('/me')); } catch { token.clear(); showAuth(); }
}
function showAuth() {
  $('#auth').classList.remove('hidden');
  $('#app').classList.add('hidden');
  setAuthMode('login');
}

async function start(me, isNew = false) {
  state.me = me;
  $('#auth').classList.add('hidden');
  $('#app').classList.remove('hidden');
  $('#rail-me').innerHTML = avatar(me, 40);
  connectSocket();
  await Promise.all([loadConversations(), loadMatches(), loadDeck()]);
  Object.assign(ctx, { setView, openChat, loadConversations });
  api('/languages').then((l) => { state.langs = l; }).catch(() => {});
  initStatus(ctx);
  initReels(ctx);
  initCommunities(ctx);
  initContacts(ctx);
  ctx.sendMessage = (payload, convId, onAck) => send(payload, convId || state.activeId, onAck);
  xp = initExpressions(ctx);
  loc = initLocation(ctx);
  initShield(ctx);
  const [view, id] = location.hash.slice(1).split('/');
  setView(isNew ? 'profile' : VIEWS.includes(view) ? view : 'discover');
  if (view === 'chats' && id && state.convs.has(Number(id))) openChat(Number(id));
  if (view === 'add' && id) { setView('contacts'); ctx.handleInvite(id); }
  if (isNew) toast('Welcome to Kidda-G 👋', 'Add a photo and a bio so people can get to know you.');
}

function setView(view) {
  if (view === 'ai') {
    const ai = [...state.convs.values()].find((c) => c.isBot);
    setView('chats');
    if (ai) openChat(ai.id);
    $$('.rail-btn').forEach((b) => b.classList.toggle('active', b.dataset.view === 'ai'));
    return;
  }
  if (state.view !== view) ctx.onHide[state.view]?.();
  state.view = view;
  ctx.onShow[view]?.();
  $$('.view').forEach((v) => v.classList.toggle('active', v.id === `view-${view}`));
  $$('.rail-btn').forEach((b) => { b.classList.toggle('active', b.dataset.view === view); b.dataset.view === view ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'); });
  if (view === 'profile') renderProfile();
  if (view === 'chats' && state.activeId) markRead(state.activeId);
  $('#app').classList.toggle('in-chat', view === 'chats' && !!state.activeId && isMobile());
  history.replaceState(null, '', `#${view}${view === 'chats' && state.activeId ? '/' + state.activeId : ''}`);
}
$$('.rail-btn').forEach((b) => (b.onclick = () => setView(b.dataset.view)));
$$('[data-go]').forEach((b) => (b.onclick = () => setView(b.dataset.go)));

/* ================================================================ SOCKET */

function connectSocket() {
  const s = (state.socket = io({ auth: { token: token.get() } }));
  state.calls = setupCalls(s);

  s.on('connect_error', (e) => { if (e.message === 'unauthorized') logout(); });
  s.on('connect', () => { if (state.convs.size) loadConversations(); });

  s.on('message:new', (m) => {
    const conv = state.convs.get(m.conversationId);
    if (!conv) return loadConversations();
    const list = state.messages.get(m.conversationId);
    if (list) {
      const i = m.tempId ? list.findIndex((x) => x.id === m.tempId) : -1;
      if (i >= 0) list[i] = m;
      else if (!list.some((x) => x.id === m.id)) list.push(m);
    }
    conv.lastMessage = m;
    const mine = m.senderId === state.me.id;
    if (!mine) {
      clearTyping(m.conversationId, m.senderId);
      s.emit('message:delivered', { conversationId: m.conversationId, messageId: m.id });
      if (isActiveAndVisible(m.conversationId)) {
        markRead(m.conversationId);
        if (m.type !== 'system') announce(`${m.senderName || conv.name}: ${preview(m, conv, false)}`);
        if (a11y.readAloudAll && !chatPrefs(m.conversationId).readAloud && translatable(m)) setTimeout(() => speakMessage(m), 150);
        if (chatPrefs(m.conversationId).readAloud && translatable(m)) {
          if (chatPrefs(m.conversationId).autoTranslate) tr.speakAfter.add(m.id);
          else setTimeout(() => speakMessage(m), 150);
        }
      }
      else if (m.type !== 'system') {
        conv.unread = (conv.unread || 0) + 1;
        blip();
        if (state.activeId !== m.conversationId || state.view !== 'chats') {
          toast(conv.type === 'group' ? `${m.senderName} · ${conv.name}` : m.senderName || conv.name, preview(m, conv, false),
            { html: avatar(conv.type === 'group' ? conv : { name: m.senderName, photo: m.senderPhoto }, 34), onClick: () => { setView('chats'); openChat(conv.id); } });
        }
      }
    }
    if (state.activeId === m.conversationId) {
      const el = m.tempId && $(`.msg[data-id="${m.tempId}"]`);
      if (el) replaceMessageEl(m.tempId, m);
      else if (!$(`.msg[data-id="${m.id}"]`)) appendMessage(m, true);
    }
    renderConvList();
  });

  s.on('message:updated', (m) => {
    const list = state.messages.get(m.conversationId);
    if (list) { const i = list.findIndex((x) => x.id === m.id); if (i >= 0) list[i] = m; }
    const conv = state.convs.get(m.conversationId);
    if (conv?.lastMessage?.id === m.id) { conv.lastMessage = m; renderConvList(); }
    if (state.activeId === m.conversationId) replaceMessageEl(m.id, m);
  });

  s.on('receipt', ({ conversationId, userId, delivered, read }) => {
    const conv = state.convs.get(conversationId);
    if (!conv) return;
    const r = (conv.receipts[userId] ||= { delivered: 0, read: 0 });
    if (delivered) r.delivered = Math.max(r.delivered, delivered);
    if (read) r.read = Math.max(r.read, read);
    if (state.activeId === conversationId) refreshTicks();
    renderConvList();
  });

  s.on('typing', ({ conversationId, userId, name, isTyping, kind }) => {
    if (!state.typing.has(conversationId)) state.typing.set(conversationId, new Map());
    const map = state.typing.get(conversationId);
    clearTimeout(map.get(userId)?.t);
    if (isTyping) map.set(userId, { name, kind, t: setTimeout(() => clearTyping(conversationId, userId), 6000) });
    else map.delete(userId);
    renderTyping(conversationId);
  });

  s.on('presence', ({ userId, online, lastSeen: ls }) => {
    for (const c of state.convs.values()) for (const m of c.members) if (m.id === userId) Object.assign(m, { online, lastSeen: ls ?? m.lastSeen });
    for (const m of state.matches) if (m.id === userId) Object.assign(m, { online, lastSeen: ls ?? m.lastSeen });
    renderConvList();
    if (state.activeId) renderChatHeader();
  });

  const upsert = (c) => {
    const prev = state.convs.get(c.id);
    state.convs.set(c.id, c);
    renderConvList();
    if (state.activeId === c.id) { renderChatHeader(); refreshTicks(); }
    if (!prev && c.type === 'group' && c.createdBy !== state.me.id) toast(`Added to ${c.name}`, 'New group chat', { html: avatar(c, 34), onClick: () => { setView('chats'); openChat(c.id); } });
  };
  s.on('conversation:new', upsert);
  s.on('conversation:update', upsert);
  s.on('conversation:removed', ({ conversationId, silent }) => {
    const c = state.convs.get(conversationId);
    state.convs.delete(conversationId);
    state.messages.delete(conversationId);
    if (state.activeId === conversationId) closeChat();
    if (c && !silent) toast(c.type === 'group' ? `You're no longer in ${c.name}` : `Chat with ${c.name} was closed`);
    loadMatches();
    renderConvList();
  });

  s.on('match', ({ user, conversation }) => {
    state.convs.set(conversation.id, conversation);
    state.deck = state.deck.filter((u) => u.id !== user.id);
    loadMatches();
    renderConvList();
    announce(`It's a match with ${user.name}!`, true);
    if (state.justSwiped === user.id) showMatch(user, conversation.id);
    else toast(`New match: ${user.name} 🔥`, 'Say hi!', { html: avatar(user, 34), onClick: () => { setView('chats'); openChat(conversation.id); } });
  });

  s.on('call:incoming', ({ from, kind }) => announce(`Incoming ${kind === 'video' ? 'video' : 'voice'} call from ${from.name}. Use the Accept or Decline buttons at the top.`, true));
  s.on('superlike', ({ from }) => toast(`${from.name} super liked you ⭐`, 'Find them in Discover', { html: avatar(from, 34) }));
}

const isActiveAndVisible = (id) => state.activeId === id && state.view === 'chats' && document.visibilityState === 'visible';
document.addEventListener('visibilitychange', () => { if (state.activeId && isActiveAndVisible(state.activeId)) markRead(state.activeId); });

function clearTyping(convId, userId) {
  const map = state.typing.get(convId);
  if (map?.delete(userId)) renderTyping(convId);
}

/* =============================================================== DISCOVER */

async function loadDeck() {
  state.deck = await api('/discover');
  renderDeck();
}

function cardHTML(u, { preview = false } = {}) {
  const photo = u.photo ? `style="background-image:url('${esc(u.photo)}')"` : `style="background:${gradientFor(u.name)}"`;
  const shared = new Set((u.sharedInterests || []).map((s) => s.toLowerCase()));
  return `
    ${u.superLikedYou ? '<div class="super-badge">★ Super liked you</div>' : ''}
    ${u.voiceIntro ? `<button type="button" class="vi-play" data-vi="${esc(u.voiceIntro)}" aria-label="Play ${esc(u.name || 'their')} voice intro">▶ Voice intro</button>` : ''}
    <div class="stamp like">LIKE</div><div class="stamp nope">NOPE</div><div class="stamp sup">SUPER</div>
    <div class="photo" ${photo}>${u.photo ? '' : esc(initials(u.name))}</div>
    <div class="shade"></div>
    <div class="info">
      <h3>${esc(u.name || 'Your name')}${u.age ? `<span>${u.age}</span>` : ''}</h3>
      ${u.city ? `<div class="city">📍 ${esc(u.city)}</div>` : ''}
      ${u.bio ? `<p class="bio">${esc(u.bio)}</p>` : preview ? '<p class="bio muted">Add a bio…</p>' : ''}
      <div class="chips">${(u.interests || []).map((i) => `<span class="chip ${shared.has(i.toLowerCase()) ? 'shared' : ''}">${esc(i)}</span>`).join('')}</div>
    </div>`;
}

function renderDeck() {
  const deck = $('#deck');
  const top = state.deck.slice(0, 3);
  deck.innerHTML = '';
  top.slice().reverse().forEach((u, i, arr) => {
    const el = document.createElement('div');
    const depth = arr.length - 1 - i;
    el.className = `card${depth === 0 ? ' top' : ''}`;
    if (depth === 0) { el.setAttribute('role', 'group'); el.setAttribute('aria-label', `${u.name}${u.age ? ', ' + u.age : ''}${u.city ? ', ' + u.city : ''}. ${u.bio || ''} Interests: ${(u.interests || []).join(', ')}. Use the Pass, Super like and Like buttons, or arrow keys.`); }
    else el.setAttribute('aria-hidden', 'true');
    el.dataset.id = u.id;
    el.style.transform = `translateY(${depth * 12}px) scale(${1 - depth * 0.04})`;
    el.style.zIndex = 10 - depth;
    el.innerHTML = cardHTML(u);
    deck.append(el);
    if (depth === 0) enableDrag(el, u);
  });
  const empty = !state.deck.length;
  $('#deck-empty').classList.toggle('hidden', !empty);
  $('#deck').classList.toggle('hidden', empty);
  $('.deck-actions').classList.toggle('hidden', empty);
}

function enableDrag(el, user) {
  let sx, sy, dx = 0, dy = 0, dragging = false;
  const stamps = { like: $('.stamp.like', el), nope: $('.stamp.nope', el), sup: $('.stamp.sup', el) };
  el.onpointerdown = (e) => { if (e.target.closest('.vi-play')) return; dragging = true; sx = e.clientX; sy = e.clientY; el.setPointerCapture(e.pointerId); el.classList.add('dragging'); };
  el.onpointermove = (e) => {
    if (!dragging) return;
    dx = e.clientX - sx; dy = e.clientY - sy;
    el.style.transform = `translate(${dx}px, ${dy}px) rotate(${dx / 18}deg)`;
    stamps.like.style.opacity = Math.max(0, Math.min(1, dx / 100));
    stamps.nope.style.opacity = Math.max(0, Math.min(1, -dx / 100));
    stamps.sup.style.opacity = Math.max(0, Math.min(1, (-dy - Math.abs(dx)) / 100));
  };
  el.onpointerup = el.onpointercancel = () => {
    if (!dragging) return;
    dragging = false;
    el.classList.remove('dragging');
    if (dx > 120) swipe(user, 'like');
    else if (dx < -120) swipe(user, 'pass');
    else if (dy < -120) swipe(user, 'super');
    else { el.style.transform = ''; Object.values(stamps).forEach((s) => (s.style.opacity = 0)); }
    dx = dy = 0;
  };
}

async function swipe(user, dir) {
  const el = $(`.card.top[data-id="${user.id}"]`);
  if (!el || el.dataset.gone) return;
  el.dataset.gone = 1;
  const fly = { like: 'translate(140%, -10%) rotate(30deg)', pass: 'translate(-140%, -10%) rotate(-30deg)', super: 'translate(0, -140%)' }[dir];
  $(`.stamp.${dir === 'like' ? 'like' : dir === 'pass' ? 'nope' : 'sup'}`, el).style.opacity = 1;
  el.style.transform = fly;
  el.style.opacity = 0;
  state.justSwiped = user.id;
  announce({ like: `Liked ${user.name}`, pass: `Passed on ${user.name}`, super: `Super liked ${user.name}` }[dir]);
  setTimeout(() => { state.deck = state.deck.filter((u) => u.id !== user.id); renderDeck(); }, 300);
  try {
    await api('/swipe', { method: 'POST', body: { targetId: user.id, dir } });
    if (state.deck.length < 4) api('/discover').then((d) => { const have = new Set(state.deck.map((u) => u.id)); state.deck.push(...d.filter((u) => !have.has(u.id) && u.id !== user.id)); if (!$('#deck .card')) renderDeck(); });
  } catch (e) { toast('Swipe failed', e.message, { error: true }); }
}
const topUser = () => state.deck[0];
$('#btn-like').onclick = () => topUser() && swipe(topUser(), 'like');
$('#btn-pass').onclick = () => topUser() && swipe(topUser(), 'pass');
$('#btn-super').onclick = () => topUser() && swipe(topUser(), 'super');
document.addEventListener('keydown', (e) => {
  if (state.view !== 'discover' || !topUser() || e.target.matches('input, textarea')) return;
  if (e.key === 'ArrowRight') swipe(topUser(), 'like');
  if (e.key === 'ArrowLeft') swipe(topUser(), 'pass');
  if (e.key === 'ArrowUp') swipe(topUser(), 'super');
});

// play voice intros (Discover cards, profile preview, info modal)
let viAudio = null;
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-vi]');
  if (!b) return;
  e.stopPropagation();
  if (viAudio && viAudio.src.endsWith(b.dataset.vi) && !viAudio.paused) { viAudio.pause(); b.textContent = '▶ Voice intro'; return; }
  viAudio?.pause();
  viAudio = new Audio(b.dataset.vi);
  viAudio.play().catch(() => toast('Could not play voice intro'));
  b.textContent = '❚❚ Playing…';
  viAudio.onended = () => (b.textContent = '▶ Voice intro');
}, true);

function showMatch(user, convId) {
  $('#match-text').textContent = `You and ${user.name} liked each other.`;
  $('#match-avatars').innerHTML = avatar(state.me, 110) + avatar(user, 110);
  $('#match-overlay').classList.remove('hidden');
  $('#match-chat').onclick = () => { $('#match-overlay').classList.add('hidden'); setView('chats'); openChat(convId); };
  $('#match-close').onclick = () => $('#match-overlay').classList.add('hidden');
}

/* ============================================================ CHAT LIST */

async function loadConversations() {
  const list = await api('/conversations');
  state.convs = new Map(list.map((c) => [c.id, c]));
  renderConvList();
  if (state.activeId && !state.convs.has(state.activeId)) closeChat();
}
async function loadMatches() {
  state.matches = await api('/matches');
  renderConvList();
}

function preview(m, conv, withName = true) {
  if (!m) return '';
  if (m.deleted) return '🚫 This message was deleted';
  const who = withName && conv.type === 'group' && m.type !== 'system' && m.senderId
    ? (m.senderId === state.me.id ? 'You: ' : `${m.senderName}: `) : '';
  const body = {
    text: m.body,
    image: `📷 ${m.body || 'Photo'}`,
    video: `🎥 ${m.body || 'Video'}`,
    audio: `🎤 Voice message${m.duration ? ` (${fmtDur(m.duration)})` : ''}`,
    file: `📎 ${m.mediaName || 'File'}`,
    call: `📞 ${m.body}`,
    reel: `🎬 Reel${m.body ? ': ' + m.body : ''}`,
    sticker: '⭐ Sticker',
    gif: '🎞 GIF',
    location: m.location?.liveUntil ? '📍 Live location' : '📍 Location',
    system: m.body,
  }[m.type] ?? m.body;
  if (m.viewOnce) return who + `① ${{ image: 'Photo', video: 'Video', audio: 'Voice message' }[m.type] || 'Media'}`;
  return who + (m.mediaName?.startsWith('status|') ? '↩ Status: ' : '') + body;
}

function typingText(convId, conv) {
  const map = state.typing.get(convId);
  if (!map?.size) return '';
  const arr = [...map.values()];
  const verb = arr.some((t) => t.kind === 'recording') ? 'recording audio' : 'typing';
  if (conv.type === 'direct') return `${verb}…`;
  return arr.length === 1 ? `${arr[0].name} is ${verb}…` : `${arr.length} people are ${verb}…`;
}

function tickSVG(m, conv) {
  if (typeof m.id === 'string') return '<svg class="tick" role="img" aria-label="Sending" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><path d="M12 8v4l2.5 2"/></svg>';
  const others = conv.members.filter((u) => u.id !== state.me.id);
  const r = (u) => conv.receipts[u.id] || { delivered: 0, read: 0 };
  const read = others.length && others.every((u) => r(u).read >= m.id);
  const delivered = others.length && others.every((u) => r(u).delivered >= m.id);
  if (read || delivered) return `<svg class="tick ${read ? 'read' : ''}" role="img" aria-label="${read ? 'Read' : 'Delivered'}" viewBox="0 0 24 24"><path d="M2 12.5l4.5 4.5L15 8.5M9 15.5l1.5 1.5L22 7"/></svg>`;
  return '<svg class="tick" role="img" aria-label="Sent" viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
}

function renderConvList() {
  const q = state.search.toLowerCase();
  const convs = [...state.convs.values()]
    .filter((c) => !q || (c.name || '').toLowerCase().includes(q))
    .sort((a, b) => (b.isBot - a.isBot) || (b.lastMessage?.createdAt || b.createdAt) - (a.lastMessage?.createdAt || a.createdAt));

  // "New matches" strip = direct chats where nobody has spoken yet
  const fresh = convs.filter((c) => c.type === 'direct' && !c.isBot && (!c.lastMessage || c.lastMessage.type === 'system'));
  $('#match-strip').innerHTML = q ? '' : fresh.map((c) => {
    const u = c.members.find((m) => m.id === c.otherUserId) || {};
    return `<button class="m" data-open="${c.id}">${avatar(u, 54, { dot: true })}<span>${esc(u.name)}</span></button>`;
  }).join('');

  const rows = convs.filter((c) => q || !fresh.includes(c));
  $('#conv-list').innerHTML = rows.length ? rows.map((c) => {
    const other = c.members.find((m) => m.id === c.otherUserId);
    const m = c.lastMessage;
    const typ = typingText(c.id, c);
    const mine = m && m.senderId === state.me.id && m.type !== 'system' && !m.deleted;
    return `
      <div class="conv ${c.id === state.activeId ? 'active' : ''} ${c.unread ? 'unread' : ''}" data-open="${c.id}">
        ${avatar(c.type === 'direct' ? other || c : c, 50, { dot: c.type === 'direct' })}
        <div class="conv-main">
          ${c.communityName ? `<span class="community-tag">${esc(c.communityName)}</span>` : ''}
          <div class="conv-top"><span class="conv-name">${esc(c.name)}${c.isBot ? '<span class="ai-tag">AI</span><span class="pin">📌</span>' : ''}</span><span class="conv-time">${listTime(m?.createdAt || c.createdAt)}</span></div>
          <div class="conv-bottom">
            <span class="conv-last ${typ ? 'typing' : ''}">${typ ? esc(typ) : `${mine ? tickSVG(m, c) : ''}<span class="lt">${esc(preview(m, c))}</span>`}</span>
            ${c.unread ? `<span class="unread-count">${c.unread}</span>` : ''}
          </div>
        </div>
      </div>`;
  }).join('') : `<div class="list-empty">${q ? 'No chats found.' : state.convs.size ? '' : 'No chats yet.<br/>Match with someone in Discover to start talking.'}</div>`;

  const total = [...state.convs.values()].reduce((n, c) => n + (c.unread || 0), 0);
  $('#chats-badge').textContent = total > 99 ? '99+' : total;
  $('#chats-badge').classList.toggle('hidden', !total);
  document.title = total ? `(${total}) Kidda-G` : 'Kidda-G — meet, match, talk';
}

document.addEventListener('click', (e) => {
  const o = e.target.closest('[data-open]');
  if (o) { setView('chats'); openChat(Number(o.dataset.open)); }
});
$('#conv-search').oninput = (e) => { state.search = e.target.value; renderConvList(); };

/* ============================================================ CHAT PANE */

async function openChat(id) {
  const conv = state.convs.get(id);
  if (!conv) return;
  state.activeId = id;
  cancelReply();
  $('#suggest').classList.add('hidden');
  $('#chat-empty').classList.add('hidden');
  $('#chat-inner').classList.remove('hidden');
  $('#view-chats').classList.add('in-chat');
  $('#app').classList.toggle('in-chat', isMobile());
  history.replaceState(null, '', `#chats/${id}`);
  renderChatHeader();
  syncChatLangBtn();
  stopSpeaking();
  renderTyping(id);
  renderConvList();
  $('#msg-input').value = drafts.get(id) || '';
  syncComposer();
  if (!state.messages.has(id)) {
    $('#messages').innerHTML = '';
    const msgs = await api(`/conversations/${id}/messages`);
    state.messages.set(id, msgs);
    state.hasMore.set(id, msgs.length === 50);
    ctx.resumeLive?.(msgs);
  }
  if (state.activeId !== id) return;
  renderMessages();
  markRead(id);
  if (!isMobile()) $('#msg-input').focus();
}

function closeChat() {
  state.activeId = null;
  $('#chat-inner').classList.add('hidden');
  $('#chat-empty').classList.remove('hidden');
  $('#view-chats').classList.remove('in-chat');
  $('#app').classList.remove('in-chat');
  history.replaceState(null, '', '#chats');
  renderConvList();
}
$('#chat-back').onclick = closeChat;

function markRead(id) {
  const conv = state.convs.get(id);
  const list = state.messages.get(id);
  if (!conv || !list?.length) return;
  const last = [...list].reverse().find((m) => typeof m.id === 'number');
  if (!last) return;
  if (conv.unread || (conv.receipts[state.me.id]?.read || 0) < last.id) {
    state.socket.emit('message:read', { conversationId: id, messageId: last.id });
    conv.receipts[state.me.id] = { delivered: last.id, read: last.id };
  }
  if (conv.unread) { conv.unread = 0; renderConvList(); }
}

function renderChatHeader() {
  const c = state.convs.get(state.activeId);
  if (!c) return;
  const other = c.members.find((m) => m.id === c.otherUserId);
  let sub;
  const typ = typingText(c.id, c);
  if (typ) sub = `<small class="on">${esc(typ)}</small>`;
  else if (c.isBot) sub = '<small class="on">AI assistant · always here to help</small>';
  else if (c.type === 'direct') sub = `<small class="${other?.online ? 'on' : ''}">${esc(other ? lastSeen(other) : '')}</small>`;
  else if (c.communityName) sub = `<small>${esc(c.communityName)} · ${c.members.length} members</small>`;
  else {
    const names = c.members.map((m) => (m.id === state.me.id ? 'You' : m.name));
    const on = c.members.filter((m) => m.online && m.id !== state.me.id).length;
    sub = `<small>${on ? `${on} online · ` : ''}${esc(names.join(', '))}</small>`;
  }
  $('#chat-peer').innerHTML = `${avatar(c.type === 'direct' ? other || c : c, 42, { dot: c.type === 'direct' && !c.isBot })}<div class="t"><b>${esc(c.name)}${c.isBot ? '<span class="ai-tag">AI</span>' : ''}</b>${sub}</div>`;
  const canCall = c.type === 'direct' && !c.isBot;
  $('#btn-voice-call').classList.toggle('hidden', !canCall);
  $('#btn-video-call').classList.toggle('hidden', !canCall);
  $('#btn-icebreak').classList.toggle('hidden', !canCall);
  const locked = c.announce && c.myRole !== 'admin';
  if (locked) $('#composer').classList.add('hidden');
  else if ($('#recorder').classList.contains('hidden')) $('#composer').classList.remove('hidden');
  $('#announce-note').classList.toggle('hidden', !locked);
}

function renderTyping(convId) {
  const c = state.convs.get(convId);
  if (!c) return;
  if (state.activeId === convId) {
    renderChatHeader();
    const t = typingText(convId, c);
    $('#typing-line').innerHTML = t && c.type === 'group' ? `${esc(t)}<span class="dots"><i></i><i></i><i></i></span>` : '';
  }
  renderConvList();
}

/* ---------- message rendering ---------- */

function barsFor(id, n = 34) {
  let seed = typeof id === 'number' ? id * 9301 : 7;
  return Array.from({ length: n }, (_, i) => {
    seed = (seed * 9301 + 49297) % 233280;
    const r = seed / 233280;
    return Math.round(20 + 80 * Math.abs(Math.sin(i / 3 + r * 2)) * (0.5 + r / 2));
  });
}

function onceHTML(m) {
  const kind = { image: 'Photo', video: 'Video', audio: 'Voice message' }[m.type] || 'Media';
  const conv = state.convs.get(m.conversationId);
  if (m.senderId === state.me.id) {
    const others = (conv?.members.length || 2) - 1;
    const n = (m.openedBy || []).length;
    const status = typeof m.id === 'string' ? 'Sending…' : conv?.type === 'group' ? `Opened by ${n} of ${others}` : n ? 'Opened' : 'Not opened yet';
    return `<div class="once-bubble sent ${n && n >= others ? 'opened' : ''}"><span class="once-badge">1</span><div><b>${kind}</b><small>${status}</small></div></div>`;
  }
  const opened = (m.openedBy || []).includes(state.me.id);
  return opened
    ? `<div class="once-bubble opened"><span class="once-badge">1</span><div><b>Opened</b><small>${kind} · view once</small></div></div>`
    : `<div class="once-bubble" data-once-open><span class="once-badge">1</span><div><b>${kind}</b><small>Tap to view once</small></div></div>`;
}

function bodyHTML(m) {
  if (m.deleted) return `<div class="txt">🚫 ${m.senderId === state.me.id ? 'You deleted this message' : 'This message was deleted'}</div>`;
  if (m.viewOnce) return onceHTML(m);
  switch (m.type) {
    case 'video':
      return `<video class="media" src="${esc(m.mediaUrl)}" controls controlslist="nodownload" disablepictureinpicture preload="metadata" playsinline></video>${m.body ? `<div class="txt">${linkify(m.body)}</div>` : ''}`;
    case 'image':
      return `<img class="media" src="${esc(m.mediaUrl)}" alt="Photo from ${esc(m.senderId === state.me.id ? 'you' : m.senderName || 'contact')}${m.body ? ': ' + esc(m.body) : ''}" loading="lazy" data-zoom />${m.body ? `<div class="txt">${linkify(m.body)}</div>` : ''}`;
    case 'audio':
      return `<div class="voice" data-src="${esc(m.mediaUrl)}" data-dur="${m.duration || 0}">
        <button class="play" data-play>▶</button>
        <div class="bars" data-seek>${barsFor(m.id).map((h) => `<i style="height:${h}%"></i>`).join('')}</div>
        <span class="vt">${fmtDur(m.duration || 0)}</span><button class="speed" data-speed>1×</button></div>` + (m.transcript ? `<details class="transcript" ${a11y.showTranscripts ? 'open' : ''}><summary>📝 Transcript</summary><p>${esc(m.transcript)}</p></details>` : '');
    case 'file': {
      if (/\.(mp4|webm|mov)$/i.test(m.mediaName || '')) return `<video class="media" src="${esc(m.mediaUrl)}" controls></video>`;
      return `<a class="file" href="${esc(m.mediaUrl)}" download="${esc(m.mediaName || 'file')}" target="_blank"><span>📄</span><div>${esc(m.mediaName || 'File')}<br/><small class="muted">Tap to download</small></div></a>${m.body ? `<div class="txt">${linkify(m.body)}</div>` : ''}`;
    }
    case 'sticker':
      return `<img class="sticker-msg" src="${esc(m.mediaUrl)}" alt="Sticker" loading="lazy" />`;
    case 'gif':
      return `<img class="gif-msg" src="${esc(m.mediaUrl)}" alt="GIF" loading="lazy" />`;
    case 'location':
      return loc ? loc.bubble(m) : '<div class="txt">📍 Location</div>';
    case 'reel':
      return `<div class="reel-msg" data-reel="${esc((m.mediaName || '').split(':')[1] || '')}"><video src="${esc(m.mediaUrl)}#t=0.5" muted preload="metadata" playsinline></video><small>🎬 Reel</small><span>▶</span></div>${m.body ? `<div class="txt">${linkify(m.body)}</div>` : ''}`;
    case 'call': {
      const missed = /missed|declined/i.test(m.body);
      return `<div class="call-bubble ${missed ? 'missed' : ''}"><span class="ci">${/video/i.test(m.body) ? '🎥' : '📞'}</span><div class="txt">${esc(m.body)}</div></div>`;
    }
    default: {
      const st = m.mediaName?.startsWith('status|')
        ? `<div class="status-quote">${m.mediaUrl ? `<img src="${esc(m.mediaUrl)}" alt="" />` : ''}<div><b>${m.senderId === state.me.id ? 'Replied to their status' : 'Replied to your status'}</b>${esc(m.mediaName.slice(7))}</div></div>` : '';
      return `${st}<div class="txt">${linkify(m.body)}</div>`;
    }
  }
}

function messageHTML(m, prev, conv) {
  let day = '';
  if (!prev || new Date(prev.createdAt).toDateString() !== new Date(m.createdAt).toDateString()) day = `<div class="day">${dayLabel(m.createdAt)}</div>`;
  if (m.type === 'system') return { day, html: `<div class="sys" data-id="${m.id}">${esc(m.body)}</div>` };

  const mine = m.senderId === state.me.id;
  const first = !prev || day || prev.senderId !== m.senderId || prev.type === 'system' || m.createdAt - prev.createdAt > 5 * 60e3;
  const group = conv.type === 'group';
  const reactions = m.reactions || [];
  const counts = {};
  reactions.forEach((r) => (counts[r.emoji] = (counts[r.emoji] || 0) + 1));
  const reactHTML = reactions.length ? `<div class="reacts" data-whoreacted>${Object.keys(counts).slice(0, 3).join('')}${reactions.length > 1 ? `<small>${reactions.length}</small>` : ''}</div>` : '';
  const pending = typeof m.id === 'string';
  const canText = translatable(m);
  const trView = translationView(m, conv);
  const tools = pending || m.deleted ? '' : `<div class="msg-tools">
      <div class="react-pop">${REACTIONS.map((e) => `<button data-react="${e}" title="React ${e}">${e}</button>`).join('')}<button data-react-more title="More reactions">＋</button></div>
      <button data-react-open title="React">😊</button>
      ${m.viewOnce ? '' : '<button data-reply title="Reply">↩</button>'}
      ${canText ? `<button data-translate title="Translate" class="${trView.status === 'shown' ? 'on' : ''}">🌐</button><button data-speak title="Read aloud" class="${isSpeaking(m.id) ? 'on' : ''}">🔊</button>` : ''}
      ${mine ? '<button data-delete title="Delete">🗑</button>' : ''}</div>`;

  const html = `
    <div tabindex="0" aria-label="${esc(`${mine ? 'You' : m.senderName || conv.name}, ${clock(m.createdAt)}: ${preview(m, conv, false)}${reactions.length ? `, ${reactions.length} reaction${reactions.length > 1 ? 's' : ''}` : ''}`)}" class="msg ${mine ? 'mine' : ''} ${isSpeaking(m.id) ? 'speaking' : ''} ${first ? 'first' : 'cont'} ${reactions.length ? 'has-reacts' : ''} ${pending ? 'pending' : ''}" data-id="${m.id}">
      ${group && !mine ? `<div class="av-slot">${first ? avatar({ name: m.senderName, photo: m.senderPhoto }, 30) : ''}</div>` : ''}
      <div class="bubble ${m.deleted ? 'deleted' : ''} ${['sticker', 'gif'].includes(m.type) && !m.deleted ? 'bare' : ''}">
        ${group && !mine && first ? `<div class="who" style="color:${nameColor(m.senderName)}">${esc(m.senderName)}</div>` : ''}
        ${m.replyTo ? `<div class="quote" data-jump="${m.replyTo.id}"><b>${esc(m.replyTo.senderName === state.me.name ? 'You' : m.replyTo.senderName || '')}</b><span>${esc(preview({ ...m.replyTo, deleted: false }, conv, false))}</span></div>` : ''}
        ${bodyHTML(trView.status === 'shown' ? { ...m, body: trView.text } : m)}
        ${trView.status ? `<span class="tr-note" data-tr-toggle>${trView.status === 'loading' ? '🌐 Translating…' : `🌐 Translated to ${esc(state.langs[trView.lang] || trView.lang)} · Show original`}</span>` : ''}
        <span class="meta">${clock(m.createdAt)}${mine && !m.deleted ? tickSVG(m, conv) : ''}</span>
        ${reactHTML}
      </div>
      ${tools}
    </div>`;
  return { day, html };
}
const nameColor = (n = '') => ['#e2456b', '#d9730d', '#0f9d8a', '#2f6fe0', '#9b4ddb', '#b7791f', '#2e9e44'][[...n].reduce((a, c) => a + c.charCodeAt(0), 0) % 7];

/* ---------- translation ---------- */
function translationView(m, conv) {
  if (!translatable(m)) return {};
  const lang = targetLang(conv.id);
  const key = `${m.id}|${lang}`;
  const auto = chatPrefs(conv.id).autoTranslate && m.senderId !== state.me.id && !tr.hidden.has(m.id);
  const want = tr.shown.has(m.id) || auto;
  if (!want || tr.failed.has(key)) return {};
  if (tr.cache.has(key)) {
    const text = tr.cache.get(key);
    if (text.trim() === m.body.trim()) return {}; // already in that language
    return { status: 'shown', text, lang };
  }
  queueTranslation(m, lang);
  return { status: 'loading', lang };
}

function queueTranslation(m, lang) {
  const key = `${m.id}|${lang}`;
  if (tr.loading.has(key)) return;
  tr.loading.add(key);
  tr.queue.push({ m, lang, key });
  pumpTranslations();
}
function pumpTranslations() {
  while (tr.running < 3 && tr.queue.length) {
    const { m, lang, key } = tr.queue.shift();
    tr.running++;
    api('/translate', { method: 'POST', body: { messageId: m.id, target: lang } })
      .then((res) => tr.cache.set(key, res.text))
      .catch((e) => {
        tr.failed.add(key);
        if (!tr.warned) { tr.warned = true; toast("Couldn't translate", e.message, { error: true }); setTimeout(() => (tr.warned = false), 8000); }
      })
      .finally(() => {
        tr.running--;
        tr.loading.delete(key);
        if (state.activeId === m.conversationId) replaceMessageEl(m.id, findMsg(m.conversationId, m.id) || m);
        if (tr.speakAfter.delete(m.id)) speakMessage(findMsg(m.conversationId, m.id) || m);
        pumpTranslations();
      });
  }
}
const findMsg = (convId, id) => state.messages.get(convId)?.find((x) => x.id === id);

function toggleTranslation(m) {
  const conv = state.convs.get(m.conversationId);
  const showing = translationView(m, conv).status;
  if (showing) { tr.shown.delete(m.id); tr.hidden.add(m.id); }
  else { tr.hidden.delete(m.id); tr.shown.add(m.id); tr.failed.delete(`${m.id}|${targetLang(conv.id)}`); }
  replaceMessageEl(m.id, m);
}

/* ---------- speaker (read aloud) ---------- */
function speakMessage(m) {
  if (!m) return;
  if (isSpeaking(m.id)) { stopSpeaking(); return refreshSpeaking(); }
  const conv = state.convs.get(m.conversationId);
  const view = conv ? translationView(m, conv) : {};
  const text = view.status === 'shown' ? view.text : m.body;
  const lang = view.status === 'shown' ? view.lang : guessLang(m.body) || (/[a-z]/i.test(m.body) ? 'en' : state.me.lang || 'en');
  speak(text, lang, { id: m.id, onend: refreshSpeaking });
  refreshSpeaking();
}
function refreshSpeaking() {
  $$('#messages .msg').forEach((el) => {
    const id = Number(el.dataset.id);
    el.classList.toggle('speaking', isSpeaking(id));
    el.querySelector('[data-speak]')?.classList.toggle('on', isSpeaking(id));
  });
}

function renderMessages({ keepScroll = false } = {}) {
  const box = $('#messages');
  const conv = state.convs.get(state.activeId);
  const list = state.messages.get(state.activeId) || [];
  const fromBottom = box.scrollHeight - box.scrollTop;
  let html = state.hasMore.get(state.activeId) ? '<div class="day" data-older>Loading earlier messages…</div>' : '';
  list.forEach((m, i) => { const r = messageHTML(m, list[i - 1], conv); html += r.day + r.html; });
  box.innerHTML = html;
  box.scrollTop = keepScroll ? box.scrollHeight - fromBottom : box.scrollHeight;
}

function appendMessage(m, smooth) {
  const box = $('#messages');
  const list = state.messages.get(state.activeId) || [];
  const idx = list.findIndex((x) => x.id === m.id);
  const prev = list[idx - 1];
  const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 160;
  const r = messageHTML(m, prev, state.convs.get(state.activeId));
  box.insertAdjacentHTML('beforeend', r.day + r.html);
  if (nearBottom || m.senderId === state.me.id) box.scrollTo({ top: box.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
}

function replaceMessageEl(oldId, m) {
  const el = $(`#messages [data-id="${oldId}"]`);
  if (!el) return;
  const list = state.messages.get(state.activeId) || [];
  const idx = list.findIndex((x) => x.id === m.id);
  const { html } = messageHTML(m, list[idx - 1], state.convs.get(state.activeId));
  const playing = currentAudio && el.contains(currentAudio.ui) ? currentAudio : null;
  el.outerHTML = html;
  if (playing) stopAudio();
}

function refreshTicks() {
  const conv = state.convs.get(state.activeId);
  const list = state.messages.get(state.activeId) || [];
  for (const m of list) {
    if (m.senderId !== state.me.id || m.deleted || m.type === 'system') continue;
    const t = $(`#messages .msg[data-id="${m.id}"] .meta .tick`);
    if (t) t.outerHTML = tickSVG(m, conv);
  }
}

// infinite scroll upwards
$('#messages').addEventListener('scroll', async (e) => {
  const id = state.activeId;
  if (e.target.scrollTop > 80 || !state.hasMore.get(id) || state.loadingOlder) return;
  state.loadingOlder = true;
  const list = state.messages.get(id);
  const older = await api(`/conversations/${id}/messages?before=${list.find((m) => typeof m.id === 'number')?.id || 0}`);
  state.hasMore.set(id, older.length === 50);
  list.unshift(...older);
  state.loadingOlder = false;
  if (state.activeId === id) renderMessages({ keepScroll: true });
});

/* ---------- message interactions ---------- */

$('#messages').addEventListener('click', (e) => {
  const msgEl = e.target.closest('.msg');
  const id = msgEl && (Number(msgEl.dataset.id) || msgEl.dataset.id);
  const m = id && state.messages.get(state.activeId)?.find((x) => x.id === id);

  if (e.target.closest('[data-react-more]')) { msgEl.classList.remove('reacting'); return xp.open('react', { anchor: e.target.closest('[data-react-more]'), onReact: (u) => state.socket.emit('message:react', { messageId: id, emoji: u }) }); }
  if (e.target.closest('[data-react-open]')) { $$('.msg.reacting').forEach((x) => x !== msgEl && x.classList.remove('reacting')); return msgEl.classList.toggle('reacting'); }
  if (e.target.closest('[data-react]')) { msgEl.classList.remove('reacting'); return state.socket.emit('message:react', { messageId: id, emoji: e.target.closest('[data-react]').dataset.react }); }
  if (e.target.closest('[data-translate], [data-tr-toggle]')) return toggleTranslation(m);
  if (e.target.closest('[data-speak]')) return speakMessage(m);
  if (e.target.closest('[data-once-open]')) return openOnce(m);
  if (e.target.closest('[data-reply]')) return startReply(m);
  if (e.target.closest('[data-delete]')) { if (confirm('Delete this message for everyone?')) state.socket.emit('message:delete', { messageId: id }); return; }
  if (e.target.closest('[data-reel]')) return ctx.openReel(Number(e.target.closest('[data-reel]').dataset.reel));
  if (e.target.closest('[data-zoom]')) { $('#lightbox-img').src = e.target.src; return $('#lightbox').classList.remove('hidden'); }
  if (e.target.closest('[data-play]')) return toggleAudio(e.target.closest('.voice'));
  if (e.target.closest('[data-speed]')) return cycleSpeed(e.target.closest('.voice'), e.target.closest('[data-speed]'));
  if (e.target.closest('[data-seek]')) return seekAudio(e.target.closest('.voice'), e);
  if (e.target.closest('[data-whoreacted]')) {
    const conv = state.convs.get(state.activeId);
    const names = m.reactions.map((r) => `${r.emoji} ${r.userId === state.me.id ? 'You' : conv.members.find((u) => u.id === r.userId)?.name || ''}`);
    return toast('Reactions', names.join('  ·  '));
  }
  const jump = e.target.closest('[data-jump]');
  if (jump) {
    const t = $(`#messages .msg[data-id="${jump.dataset.jump}"]`);
    if (t) { t.scrollIntoView({ behavior: 'smooth', block: 'center' }); t.classList.add('flash'); setTimeout(() => t.classList.remove('flash'), 1300); }
    return;
  }
  // tap to show tools on touch screens
  $$('.msg.tools-open').forEach((x) => x !== msgEl && x.classList.remove('tools-open'));
  if (msgEl && matchMedia('(hover: none)').matches) msgEl.classList.toggle('tools-open');
});
document.addEventListener('click', (e) => { if (!e.target.closest('.msg-tools')) $$('.msg.reacting').forEach((x) => x.classList.remove('reacting')); });
$('#lightbox').onclick = () => $('#lightbox').classList.add('hidden');

function startReply(m) {
  if (!m) return;
  state.replyTo = m;
  $('#reply-name').textContent = m.senderId === state.me.id ? 'You' : m.senderName;
  $('#reply-text').textContent = preview(m, state.convs.get(state.activeId), false);
  $('#reply-bar').classList.remove('hidden');
  $('#msg-input').focus();
}
function cancelReply() { state.replyTo = null; $('#reply-bar').classList.add('hidden'); }
$('#reply-cancel').onclick = cancelReply;

/* ---------- voice note playback ---------- */

let currentAudio = null;
function stopAudio() {
  if (!currentAudio) return;
  currentAudio.audio.pause();
  const p = currentAudio.ui.querySelector('[data-play]');
  if (p) p.textContent = '▶';
  currentAudio = null;
}
function toggleAudio(ui) {
  if (currentAudio?.ui === ui) {
    const a = currentAudio.audio;
    if (a.paused) { a.play(); ui.querySelector('[data-play]').textContent = '❚❚'; }
    else { a.pause(); ui.querySelector('[data-play]').textContent = '▶'; }
    return;
  }
  stopAudio();
  const audio = new Audio(ui.dataset.src);
  audio.playbackRate = parseFloat(ui.querySelector('[data-speed]').textContent) || 1;
  currentAudio = { audio, ui };
  const bars = [...ui.querySelectorAll('.bars i')];
  const vt = ui.querySelector('.vt');
  audio.ontimeupdate = () => {
    const dur = isFinite(audio.duration) ? audio.duration : Number(ui.dataset.dur) || 1;
    const p = audio.currentTime / dur;
    bars.forEach((b, i) => b.classList.toggle('on', i / bars.length < p));
    vt.textContent = fmtDur(audio.currentTime);
  };
  audio.onended = () => { bars.forEach((b) => b.classList.remove('on')); vt.textContent = fmtDur(Number(ui.dataset.dur)); ui.querySelector('[data-play]').textContent = '▶'; currentAudio = null; };
  audio.play().catch(() => toast('Could not play audio', '', { error: true }));
  ui.querySelector('[data-play]').textContent = '❚❚';
}
function cycleSpeed(ui, btn) {
  const next = { '1×': '1.5×', '1.5×': '2×', '2×': '1×' }[btn.textContent];
  btn.textContent = next;
  if (currentAudio?.ui === ui) currentAudio.audio.playbackRate = parseFloat(next);
}
function seekAudio(ui, e) {
  if (currentAudio?.ui !== ui) toggleAudio(ui);
  const a = currentAudio.audio;
  const rect = ui.querySelector('.bars').getBoundingClientRect();
  const p = (e.clientX - rect.left) / rect.width;
  const set = () => { const d = isFinite(a.duration) ? a.duration : Number(ui.dataset.dur); a.currentTime = p * d; };
  a.readyState >= 1 ? set() : a.addEventListener('loadedmetadata', set, { once: true });
}

/* ---------- composer ---------- */

const drafts = new Map();
const input = $('#msg-input');
let typingTimer = null, isTyping = false;

function syncComposer() {
  $('#composer').classList.toggle('has-text', !!input.value.trim());
  input.style.height = 'auto';
  input.style.height = Math.min(input.scrollHeight, 140) + 'px';
}
function emitTyping(on, kind = 'typing') {
  if (!state.activeId) return;
  if (on !== isTyping || kind === 'recording') state.socket.emit('typing', { conversationId: state.activeId, isTyping: on, kind });
  isTyping = on;
}
input.addEventListener('input', () => {
  drafts.set(state.activeId, input.value);
  syncComposer();
  emitTyping(!!input.value.trim());
  clearTimeout(typingTimer);
  typingTimer = setTimeout(() => emitTyping(false), 2500);
});
input.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !isMobile()) { e.preventDefault(); sendText(); }
  if (e.key === 'Escape') cancelReply();
});
$('#btn-send').onclick = sendText;

function sendText() {
  const body = input.value.trim();
  if (!body || !state.activeId) return;
  input.value = '';
  drafts.delete(state.activeId);
  syncComposer();
  emitTyping(false);
  send({ type: 'text', body });
}

let tempSeq = 0;
function send(payload, convId = state.activeId, onAck) {
  const tempId = `t${Date.now()}${tempSeq++}`;
  const temp = {
    id: tempId, conversationId: convId, senderId: state.me.id, senderName: state.me.name, senderPhoto: state.me.photo,
    createdAt: Date.now(), reactions: [], deleted: false, ...payload,
    replyTo: state.replyTo ? { id: state.replyTo.id, type: state.replyTo.type, body: state.replyTo.body, senderName: state.replyTo.senderName } : null,
  };
  const list = state.messages.get(convId) || [];
  list.push(temp);
  state.messages.set(convId, list);
  if (state.activeId === convId) appendMessage(temp);
  state.socket.emit('message:send', { ...payload, conversationId: convId, replyTo: state.replyTo?.id, tempId }, (res) => {
    if (res?.error) {
      toast('Message not sent', res.error, { error: true });
      const i = list.findIndex((x) => x.id === tempId);
      if (i >= 0) list.splice(i, 1);
      $(`.msg[data-id="${tempId}"]`)?.remove();
    } else onAck?.(res.message);
  });
  cancelReply();
}

// emoji / GIF / sticker panel
$('#btn-emoji').onclick = () => (xp.isOpen() ? xp.close() : xp.open('composer', { anchor: $('#btn-emoji') }));

// attachments
function toggleAttach(show) {
  const m = $('#attach-menu');
  const open = show ?? m.classList.contains('hidden');
  m.classList.toggle('hidden', !open);
  $('#btn-attach').setAttribute('aria-expanded', open);
  if (open) m.querySelector('button').focus();
}
$('#btn-attach').onclick = () => toggleAttach();
$('#attach-menu').addEventListener('keydown', (e) => {
  const items = $$('#attach-menu button'); const i = items.indexOf(document.activeElement);
  if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length].focus(); }
  if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
  if (e.key === 'Escape') { toggleAttach(false); $('#btn-attach').focus(); }
});
document.addEventListener('pointerdown', (e) => { if (!e.target.closest('#attach-menu, #btn-attach')) toggleAttach(false); });
$('#attach-menu').onclick = (e) => {
  const b = e.target.closest('[data-attach]');
  if (!b) return;
  toggleAttach(false);
  ({
    media: () => { $('#file-input').accept = 'image/*,video/*'; $('#file-input').click(); },
    camera: () => $('#camera-input').click(),
    doc: () => $('#doc-input').click(),
    location: () => loc.open(),
    voice: () => beginRecording({ locked: true }),
    sticker: () => xp.stickerMaker(),
    gif: () => xp.openTab('gif'),
  })[b.dataset.attach]?.();
};
$('#camera-input').onchange = $('#doc-input').onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) handleFile(f); };
$('#file-input').onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) handleFile(f); };
async function handleFile(file) {
  if (file.size > 25 * 1024 * 1024) return toast('File too large', 'Max 25 MB', { error: true });
  const convId = state.activeId;
  const type = file.type.startsWith('image/') ? 'image' : file.type.startsWith('video/') ? 'video' : file.type.startsWith('audio/') ? 'audio' : 'file';
  if (type === 'image' || type === 'video') return attachPreview(file, type, convId);
  try {
    toast('Uploading…', file.name);
    const up = await uploadFile(file);
    let duration = null;
    if (type === 'audio') duration = await new Promise((r) => { const a = new Audio(up.url); a.onloadedmetadata = () => r(isFinite(a.duration) ? a.duration : null); a.onerror = () => r(null); });
    const caption = type === 'audio' ? '' : input.value.trim();
    if (caption) { input.value = ''; drafts.delete(state.activeId); syncComposer(); }
    send({ type, mediaUrl: up.url, mediaName: file.name, body: caption, duration }, convId);
  } catch (err) { toast('Upload failed', err.message, { error: true }); }
};

function attachPreview(file, type, convId) {
  const local = URL.createObjectURL(file);
  let once = false;
  openModal(`
    <h3>Send ${type === 'video' ? 'video' : 'photo'}</h3>
    ${type === 'video' ? `<video class="attach-preview" src="${local}" controls muted playsinline></video>` : `<img class="attach-preview" src="${local}" alt="" />`}
    <input id="ap-cap" maxlength="1000" placeholder="Add a caption…" value="${esc(input.value.trim())}" />
    ${type === 'image' ? '<button type="button" class="btn ghost small" id="ap-sticker" style="align-self:flex-start">⭐ Turn into a sticker instead</button>' : ''}
    <div class="once-row" id="ap-once" role="switch" tabindex="0" aria-checked="false" aria-label="View once"><button type="button" class="once-toggle" tabindex="-1">1</button><div><b>View once</b><small>They can open it one time, then it disappears</small></div></div>
    <div class="modal-actions"><button class="btn ghost" data-close>Cancel</button><button class="btn primary" id="ap-send">Send</button></div>`, (el) => {
    $('#ap-once', el).onclick = () => { once = !once; $('#ap-once .once-toggle', el).classList.toggle('on', once); $('#ap-once', el).setAttribute('aria-checked', once); };
    $('#ap-once', el).onkeydown = (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); e.currentTarget.click(); } };
    $('#ap-sticker', el)?.addEventListener('click', () => { closeModal(); xp.stickerMaker(file); });
    $('#ap-send', el).onclick = async (ev) => {
      ev.target.disabled = true; ev.target.textContent = 'Uploading…';
      try {
        const up = await uploadFile(file, file.name, { private: once });
        const caption = $('#ap-cap', el).value.trim();
        if (caption && caption === input.value.trim()) { input.value = ''; drafts.delete(convId); syncComposer(); }
        closeModal();
        URL.revokeObjectURL(local);
        send({ type, mediaUrl: up.url, mediaName: file.name, body: caption, viewOnce: once }, convId);
      } catch (err) { toast('Upload failed', err.message, { error: true }); ev.target.disabled = false; ev.target.textContent = 'Send'; }
    };
  });
}

/* ---------- view once ---------- */
let onceToken = null;
let onceConv = null;
ctx.onceConvId = () => onceConv;
async function openOnce(m) {
  try {
    const res = await api(`/messages/${m.id}/open`, { method: 'POST' });
    onceToken = res.token;
    const media = $('#once-media');
    if (res.type === 'image') media.innerHTML = `<img src="${res.url}" alt="" draggable="false" />`;
    else if (res.type === 'video') media.innerHTML = `<video src="${res.url}" autoplay playsinline controls controlslist="nodownload noplaybackrate" disablepictureinpicture></video>`;
    else media.innerHTML = `<div class="voice"><audio src="${res.url}" autoplay controls controlslist="nodownload noplaybackrate" style="width:100%"></audio></div>`;
    media.insertAdjacentHTML('beforeend', ctx.watermark?.() || '');
    onceConv = m.conversationId;
    $('#once-from').textContent = m.senderName || 'View once';
    $('#once-caption').textContent = res.body || '';
    $('#once-viewer').classList.remove('hidden');
  } catch (e) { toast('Unable to open', e.message, { error: true }); }
}
function closeOnce() {
  if ($('#once-viewer').classList.contains('hidden')) return;
  $('#once-media').innerHTML = '';
  $('#once-viewer').classList.add('hidden');
  if (onceToken) api(`/once/${onceToken}`, { method: 'DELETE' }).catch(() => {});
  onceToken = null;
}
$('#once-close').onclick = closeOnce;
$('#once-viewer').addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeOnce(); });

// paste an image straight into the chat
input.addEventListener('paste', (e) => {
  const f = [...(e.clipboardData?.files || [])].find((x) => x.type.startsWith('image/'));
  if (!f) return;
  e.preventDefault();
  handleFile(f);
});

/* ---------- voice recorder: tap to record (locked), or hold → release to send, slide ◀ to cancel, slide ▲ to lock ---------- */

let rec = null; // { ctl, convId, once, locked, review: {blob,...}, startX, startY }
async function beginRecording({ locked = false, x = 0, y = 0 } = {}) {
  if (rec) return;
  if (!canRecord) return toast('Voice notes need a modern browser on https or localhost', '', { error: true });
  const convId = state.activeId;
  rec = { convId, once: false, locked, startX: x, startY: y, starting: true };
  try {
    rec.ctl = await startRecording({
      transcribe: a11y.transcribe && canTranscribe, lang: state.me.lang || 'en',
      onLevel: (peak) => {
        const bar = document.createElement('i');
        bar.style.height = `${Math.max(8, Math.min(100, peak * 260))}%`;
        $('#rec-wave').append(bar);
        if ($('#rec-wave').children.length > 120) $('#rec-wave').firstChild.remove();
        $('#rec-time').textContent = fmtDur(rec?.ctl?.elapsed() || 0);
      },
      onTranscript: (t) => { const el = $('#rec-transcript'); el.textContent = `📝 ${t}`; el.classList.toggle('hidden', !t); },
    });
  } catch (e) { rec = null; return toast('Microphone unavailable', e.message.includes('ermission') ? 'Allow microphone access in your browser' : e.message, { error: true }); }
  rec.starting = false;
  if (rec.cancelRequested) return finishRecording('cancel');
  rec.ctl.autoStop = () => toReview();
  $('#rec-wave').innerHTML = '';
  $('#rec-transcript').classList.add('hidden');
  $('#rec-review').classList.add('hidden');
  $('#rec-wave').classList.remove('hidden');
  $('#rec-once').classList.remove('on'); $('#rec-once').setAttribute('aria-pressed', 'false');
  setRecMode(rec.locked ? 'locked' : 'hold');
  $('#composer').classList.add('hidden');
  $('#recorder').classList.remove('hidden');
  emitTyping(true, 'recording');
  announce('Recording voice note', true);
  if (rec.releasedEarly) lockRecording();
}
function setRecMode(mode) {
  const r = $('#recorder');
  r.dataset.mode = mode;
  $('#rec-hint').classList.toggle('hidden', mode !== 'hold');
  for (const id of ['#rec-pause', '#rec-stop', '#rec-once', '#rec-cancel']) $(id).classList.toggle('hidden', mode === 'hold');
  $('#rec-pause').classList.toggle('hidden', mode !== 'locked');
  $('#rec-stop').classList.toggle('hidden', mode !== 'locked');
}
function lockRecording() { if (!rec) return; rec.locked = true; setRecMode('locked'); $('#rec-send').focus(); }
async function toReview() {
  if (!rec?.ctl || rec.review) return;
  rec.review = await rec.ctl.stop();
  emitTyping(false);
  const url = URL.createObjectURL(rec.review.blob);
  $('#rec-wave').classList.add('hidden');
  $('#rec-review').innerHTML = `<audio controls src="${url}" aria-label="Preview your voice note"></audio>`;
  $('#rec-review').classList.remove('hidden');
  $('#rec-time').textContent = fmtDur(rec.review.duration);
  setRecMode('review');
  announce('Recording stopped. Preview it, then send or delete.');
}
async function finishRecording(action) {
  const r = rec;
  if (!r) return;
  if (r.starting) { r.cancelRequested = action === 'cancel'; if (action !== 'cancel') r.releasedEarly = true; return; }
  rec = null;
  $('#recorder').classList.add('hidden');
  $('#composer').classList.remove('hidden');
  emitTyping(false);
  if (action === 'cancel') { if (!r.review) r.ctl.cancel(); announce('Voice note deleted'); return; }
  const res = r.review || (await r.ctl.stop());
  if (res.duration < 0.6) return toast('Hold a little longer to record');
  try {
    const up = await uploadFile(res.blob, `voice-note.${res.ext}`, { private: r.once });
    send({ type: 'audio', mediaUrl: up.url, mediaName: `voice-note.${res.ext}`, duration: res.duration, viewOnce: r.once, transcript: r.once ? '' : res.transcript }, r.convId);
    announce('Voice note sent');
  } catch (e) { toast('Could not send voice note', e.message, { error: true }); }
}

const mic = $('#btn-mic');
let pressAt = 0, viaPointer = false;
mic.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  viaPointer = true; pressAt = Date.now();
  mic.setPointerCapture(e.pointerId);
  beginRecording({ locked: false, x: e.clientX, y: e.clientY });
});
mic.addEventListener('pointermove', (e) => {
  if (!rec || rec.locked || !pressAt) return;
  if (e.clientX - rec.startX < -90) { pressAt = 0; finishRecording('cancel'); }
  else if (e.clientY - rec.startY < -70) { pressAt = 0; lockRecording(); }
});
mic.addEventListener('pointerup', () => {
  if (!pressAt || !rec) { pressAt = 0; return; }
  const quick = Date.now() - pressAt < 400;
  pressAt = 0;
  if (rec.locked) return;
  if (quick) { if (rec.starting) rec.releasedEarly = true; else lockRecording(); }   // tap = hands-free recording
  else finishRecording('send');                                                     // hold & release = send
});
mic.addEventListener('click', () => { if (viaPointer) { viaPointer = false; return; } beginRecording({ locked: true }); }); // keyboard
$('#rec-cancel').onclick = () => finishRecording('cancel');
$('#rec-send').onclick = () => finishRecording('send');
$('#rec-stop').onclick = () => toReview();
$('#rec-pause').onclick = () => {
  if (!rec?.ctl) return;
  if (rec.ctl.paused) { rec.ctl.resume(); $('#rec-pause').textContent = '❚❚'; $('#rec-pause').setAttribute('aria-label', 'Pause recording'); $('#recorder').classList.remove('paused'); }
  else { rec.ctl.pause(); $('#rec-pause').textContent = '●'; $('#rec-pause').setAttribute('aria-label', 'Resume recording'); $('#recorder').classList.add('paused'); }
};
$('#rec-once').onclick = () => {
  if (!rec) return;
  rec.once = !rec.once;
  $('#rec-once').classList.toggle('on', rec.once); $('#rec-once').setAttribute('aria-pressed', rec.once);
  toast(rec.once ? 'View once on' : 'View once off', rec.once ? 'They can play this voice note one time' : '');
};

/* ---------- voice typing (dictation) ---------- */
{
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const btn = $('#btn-dictate');
  if (!SR) btn.classList.add('hidden');
  let recog = null, base = '';
  btn.onclick = () => {
    if (recog) { recog.stop(); return; }
    recog = new SR();
    recog.lang = speechLocale(state.me?.lang || 'en');
    recog.continuous = true; recog.interimResults = true;
    base = input.value ? input.value.replace(/\s*$/, ' ') : '';
    recog.onresult = (e) => {
      let fin = '', interim = '';
      for (let i = 0; i < e.results.length; i++) (e.results[i].isFinal ? (fin += e.results[i][0].transcript) : (interim += e.results[i][0].transcript));
      input.value = base + fin + interim;
      input.dispatchEvent(new Event('input'));
    };
    recog.onend = () => { recog = null; btn.classList.remove('on'); btn.setAttribute('aria-pressed', 'false'); announce('Voice typing off'); };
    recog.onerror = (e) => { if (e.error === 'not-allowed') toast('Microphone permission denied', '', { error: true }); };
    recog.start();
    btn.classList.add('on'); btn.setAttribute('aria-pressed', 'true');
    announce('Voice typing on. Speak now.', true);
    input.focus();
  };
}

/* ---------- chat translate & read-aloud settings ---------- */
function langOptions(selected) {
  return Object.entries(state.langs).map(([c, n]) => `<option value="${c}" ${c === selected ? 'selected' : ''}>${esc(n)}</option>`).join('');
}
function syncChatLangBtn() {
  const p = chatPrefs(state.activeId);
  $('#btn-chat-lang').classList.toggle('on', !!(p.autoTranslate || p.readAloud));
}
$('#btn-chat-lang').onclick = () => {
  const id = state.activeId;
  const c = state.convs.get(id);
  const p = chatPrefs(id);
  openModal(`
    <h3>Translate & speaker</h3>
    <p class="muted" style="margin:0">Settings for ${esc(c.name)} on this device.</p>
    <div class="setting"><div><b>🌐 Auto-translate</b><small>Show their messages in your language</small></div><button type="button" class="switch ${p.autoTranslate ? 'on' : ''}" id="cs-auto"></button></div>
    <label>Translate into<select id="cs-lang">${langOptions(targetLang(id))}</select></label>
    <div class="setting"><div><b>🔊 Read new messages aloud</b><small>Speaks incoming messages while this chat is open</small></div><button type="button" class="switch ${p.readAloud ? 'on' : ''}" id="cs-read"></button></div>
    <button type="button" class="btn ghost small" id="cs-test" style="align-self:flex-start">🔊 Test voice</button>
    <div class="modal-actions"><button class="btn primary" id="cs-save">Done</button></div>`, (el) => {
    $$('.switch', el).forEach((sw) => (sw.onclick = () => sw.classList.toggle('on')));
    $('#cs-test', el).onclick = () => {
      const lang = $('#cs-lang', el).value;
      const sample = { hi: 'नमस्ते! किद्दा जी में आपका स्वागत है', pa: 'ਸਤ ਸ੍ਰੀ ਅਕਾਲ! ਕਿੱਦਾਂ?', es: '¡Hola! ¿Qué tal?', fr: 'Salut ! Ça va ?' }[lang] || 'Hey! Kidda? This is how your messages will sound.';
      speak(sample, lang);
    };
    $('#cs-save', el).onclick = () => {
      setChatPrefs(id, { autoTranslate: $('#cs-auto', el).classList.contains('on'), readAloud: $('#cs-read', el).classList.contains('on'), lang: $('#cs-lang', el).value });
      closeModal();
      syncChatLangBtn();
      if (state.activeId === id) renderMessages({ keepScroll: true });
    };
  });
};

/* ---------- calls ---------- */
$('#btn-voice-call').onclick = () => state.calls.start(state.convs.get(state.activeId), 'audio');
$('#btn-video-call').onclick = () => state.calls.start(state.convs.get(state.activeId), 'video');

/* ============================================================ MODALS */

$('#chat-peer').onclick = () => openInfo();
$('#btn-info').onclick = () => openInfo();

function userRow(u, extra = '') {
  return `<div class="pick">${avatar(u, 42, { dot: true })}<div class="grow"><b>${esc(u.id === state.me.id ? 'You' : u.name)}</b><small>${esc(u.online ? 'online' : lastSeen(u))}</small></div>${extra}</div>`;
}

function openInfo() {
  const c = state.convs.get(state.activeId);
  if (!c) return;
  if (c.isBot) {
    const u = c.members.find((m) => m.id === c.otherUserId) || {};
    openModal(`<div class="modal-head">${avatar(u, 84)}<h3>Kidda AI ✨</h3><p class="muted" style="margin:0">${esc(u.bio || 'Your dating & conversation coach.')}</p></div>
      <p class="muted" style="margin:0">Ask for icebreakers, bio help, first-date ideas or how to reply. Voice notes work too (with transcripts on).</p>
      <div class="modal-actions"><button class="btn primary" data-close>Got it</button></div>`);
    return;
  }
  if (c.type === 'direct') {
    const u = c.members.find((m) => m.id === c.otherUserId);
    openModal(`
      <div class="preview-card" style="height:420px"><div class="card">${cardHTML(u)}</div></div>
      <div class="modal-actions" style="justify-content:space-between">
        <button class="btn danger" id="unmatch">Unmatch</button>
        <div style="display:flex;gap:8px"><button class="btn ghost" id="i-voice">📞 Call</button><button class="btn ghost" id="i-video">🎥 Video</button></div>
      </div>`, (el) => {
      $('#i-voice', el).onclick = () => { closeModal(); state.calls.start(c, 'audio'); };
      $('#i-video', el).onclick = () => { closeModal(); state.calls.start(c, 'video'); };
      $('#unmatch', el).onclick = async () => {
        if (!confirm(`Unmatch ${u.name}? Your chat will be deleted for both of you.`)) return;
        await api(`/matches/${u.id}`, { method: 'DELETE' });
        closeModal();
      };
    });
    return;
  }

  const admin = c.myRole === 'admin';
  const addable = state.matches.filter((m) => !c.members.some((x) => x.id === m.id));
  openModal(`
    <div class="modal-head">${avatar(c, 84)}
      ${admin ? `<input id="g-name" value="${esc(c.name)}" style="text-align:center;font-size:18px;font-weight:600" />` : `<h3>${esc(c.name)}</h3>`}
      ${admin ? `<textarea id="g-desc" rows="2" placeholder="Group description">${esc(c.description || '')}</textarea>` : `<p class="muted" style="margin:0">${esc(c.description || '')}</p>`}
      <small class="muted">Group · ${c.members.length} members</small>
    </div>
    ${admin ? '<button class="btn ghost small" id="g-save">Save changes</button>' : ''}
    <div class="pick-list">${c.members.map((u) => userRow(u, `
      ${u.role === 'admin' ? '<span class="role">admin</span>' : ''}
      ${admin && u.id !== state.me.id ? `${u.role !== 'admin' ? `<button class="btn ghost small" data-mkadmin="${u.id}">Make admin</button>` : ''}<button class="icon-btn danger" title="Remove" data-remove="${u.id}">✕</button>` : ''}`)).join('')}</div>
    ${admin && addable.length ? `<details><summary class="muted" style="cursor:pointer;padding:6px 0">+ Add members</summary>
      <div class="pick-list">${addable.map((u) => `<label class="pick"><input type="checkbox" value="${u.id}" />${avatar(u, 36)}<div class="grow"><b>${esc(u.name)}</b></div></label>`).join('')}</div>
      <button class="btn primary small" id="g-add" style="margin-top:8px">Add selected</button></details>` : ''}
    <div class="modal-actions"><button class="btn danger" id="g-leave">Leave group</button><button class="btn ghost" data-close>Close</button></div>`, (el) => {
    $('#g-save', el)?.addEventListener('click', async () => {
      await api(`/groups/${c.id}`, { method: 'PUT', body: { name: $('#g-name', el).value.trim() || c.name, description: $('#g-desc', el).value } });
      toast('Group updated'); closeModal();
    });
    $('#g-add', el)?.addEventListener('click', async () => {
      const ids = $$('details input:checked', el).map((i) => Number(i.value));
      if (!ids.length) return;
      await api(`/groups/${c.id}/members`, { method: 'POST', body: { userIds: ids } });
      closeModal();
    });
    $$('[data-remove]', el).forEach((b) => (b.onclick = async () => {
      await api(`/groups/${c.id}/members/${b.dataset.remove}`, { method: 'DELETE' }); closeModal();
    }));
    $$('[data-mkadmin]', el).forEach((b) => (b.onclick = async () => {
      await api(`/groups/${c.id}/admins/${b.dataset.mkadmin}`, { method: 'POST' }); closeModal();
    }));
    $('#g-leave', el).onclick = async () => {
      if (!confirm(`Leave "${c.name}"?`)) return;
      await api(`/groups/${c.id}/members/${state.me.id}`, { method: 'DELETE' }); closeModal();
    };
  });
}

$('#btn-new-group').onclick = () => {
  if (!state.matches.length) return toast('No matches yet', 'Groups are made from your matches — go swipe first!');
  openModal(`
    <h3>New group</h3>
    <label>Group name<input id="ng-name" maxlength="60" placeholder="e.g. Weekend Trek ⛰️" /></label>
    <label>Description<input id="ng-desc" maxlength="300" placeholder="Optional" /></label>
    <p class="muted small-cap" style="margin:6px 0 0">Add matches</p>
    <div class="pick-list">${state.matches.map((u) => `<label class="pick"><input type="checkbox" value="${u.id}" />${avatar(u, 40, { dot: true })}<div class="grow"><b>${esc(u.name)}</b><small>${esc(u.city || '')}</small></div></label>`).join('')}</div>
    <p class="form-error" id="ng-err"></p>
    <div class="modal-actions"><button class="btn ghost" data-close>Cancel</button><button class="btn primary" id="ng-create">Create group</button></div>`, (el) => {
    $('#ng-name', el).focus();
    $('#ng-create', el).onclick = async () => {
      try {
        const conv = await api('/groups', { method: 'POST', body: {
          name: $('#ng-name', el).value, description: $('#ng-desc', el).value,
          memberIds: $$('.pick input:checked', el).map((i) => Number(i.value)),
        } });
        state.convs.set(conv.id, conv);
        closeModal();
        openChat(conv.id);
      } catch (e) { $('#ng-err', el).textContent = e.message; }
    };
  });
};

/* ============================================================ PROFILE */

let profileDraft = null;
function renderProfile() {
  const me = state.me;
  profileDraft = { ...me, interests: [...(me.interests || [])] };
  const f = $('#profile-form');
  $('#lang-select').innerHTML = langOptions(me.lang || 'en');
  for (const k of ['name', 'age', 'gender', 'interestedIn', 'city', 'bio', 'username', 'phone', 'about', 'lang']) f.elements[k].value = me[k] ?? '';
  renderInterestChips();
  renderVoiceIntro();
  renderProfilePreview();
}
function renderVoiceIntro() {
  const url = profileDraft.voiceIntro;
  $('#vi-actions').innerHTML = url
    ? `<button type="button" class="btn ghost small" data-vi="${esc(url)}">▶ Voice intro</button><button type="button" class="btn ghost small" id="vi-rec">🎙 Re-record</button><button type="button" class="icon-btn danger" id="vi-del" title="Remove voice intro">🗑</button>`
    : `<button type="button" class="btn primary small" id="vi-rec">🎙 Record voice intro</button>`;
  $('#vi-rec').onclick = () => recordClip({ title: 'Record your voice intro', max: 30, hint: 'Say hi, your vibe, or your hottest take 🎤', onDone: async (res) => {
    const up = await uploadFile(res.blob, `voice-intro.${res.ext}`);
    state.me = await api('/me', { method: 'PUT', body: { voiceIntro: up.url } });
    profileDraft.voiceIntro = up.url;
    renderVoiceIntro(); renderProfilePreview();
    toast('Voice intro saved 🎙', 'It plays on your Discover card');
  } });
  $('#vi-del')?.addEventListener('click', async () => {
    state.me = await api('/me', { method: 'PUT', body: { voiceIntro: null } });
    profileDraft.voiceIntro = null; renderVoiceIntro(); renderProfilePreview();
  });
}

// generic "record a short clip" dialog (voice intro, voice status)
function recordClip({ title, max = 30, hint = '', onDone, sendLabel = 'Save' }) {
  let ctl = null, result = null;
  openModal(`
    <h3>${esc(title)}</h3>
    <p class="muted" style="margin:0">${esc(hint)}</p>
    <div class="clip-rec">
      <div class="clip-time" id="cr-time" aria-live="off">0:00 / ${fmtDur(max)}</div>
      <div class="rec-wave big" id="cr-wave" aria-hidden="true"></div>
      <div id="cr-review"></div>
    </div>
    <div class="modal-actions">
      <button class="btn ghost" data-close>Cancel</button>
      <button class="btn ghost" id="cr-again" hidden>↺ Again</button>
      <button class="btn primary" id="cr-main">● Start recording</button>
    </div>`, (el) => {
    const main = $('#cr-main', el);
    const start = async () => {
      $('#cr-wave', el).innerHTML = ''; $('#cr-review', el).innerHTML = ''; result = null;
      try {
        ctl = await startRecording({ maxSeconds: max, onLevel: (p) => {
          const i = document.createElement('i'); i.style.height = `${Math.max(8, Math.min(100, p * 260))}%`;
          $('#cr-wave', el)?.append(i); if ($('#cr-wave', el)?.children.length > 90) $('#cr-wave', el).firstChild.remove();
          const t = $('#cr-time', el); if (t) t.textContent = `${fmtDur(ctl?.elapsed() || 0)} / ${fmtDur(max)}`;
        } });
      } catch (e) { return toast('Microphone unavailable', e.message, { error: true }); }
      ctl.autoStop = stop;
      main.textContent = '■ Stop'; $('#cr-again', el).hidden = true;
      announce('Recording', true);
    };
    const stop = async () => {
      if (!ctl) return;
      result = await ctl.stop(); ctl = null;
      $('#cr-review', el).innerHTML = `<audio controls src="${URL.createObjectURL(result.blob)}" aria-label="Preview recording"></audio>`;
      main.textContent = `✓ ${sendLabel}`; $('#cr-again', el).hidden = false;
      announce('Recording stopped. Preview, then save.');
    };
    main.onclick = async () => {
      if (ctl) return stop();
      if (result) { main.disabled = true; try { await onDone(result); closeModal(); } catch (e) { toast('Could not save', e.message, { error: true }); main.disabled = false; } return; }
      start();
    };
    $('#cr-again', el).onclick = start;
    $('[data-close]', el).addEventListener('click', () => ctl?.cancel());
  });
}
ctx.recordClip = (o) => recordClip(o);

function renderProfilePreview() {
  $('#profile-photo').innerHTML = avatar(profileDraft, 76);
  $('#profile-preview').innerHTML = `<div class="card">${cardHTML(profileDraft, { preview: true })}</div>`;
}
function renderInterestChips() {
  const box = $('#interests-input');
  $$('.chip', box).forEach((c) => c.remove());
  const inp = $('input', box);
  profileDraft.interests.forEach((t, i) => {
    const chip = document.createElement('span');
    chip.className = 'chip';
    chip.innerHTML = `${esc(t)}<button type="button">✕</button>`;
    chip.querySelector('button').onclick = () => { profileDraft.interests.splice(i, 1); renderInterestChips(); renderProfilePreview(); };
    box.insertBefore(chip, inp);
  });
}
$('#interests-input input').addEventListener('keydown', (e) => {
  const v = e.target.value.trim().replace(/,$/, '');
  if ((e.key === 'Enter' || e.key === ',') && v) {
    e.preventDefault();
    if (profileDraft.interests.length < 12 && !profileDraft.interests.some((x) => x.toLowerCase() === v.toLowerCase())) profileDraft.interests.push(v);
    e.target.value = '';
    renderInterestChips(); renderProfilePreview();
  } else if (e.key === 'Enter') e.preventDefault();
  else if (e.key === 'Backspace' && !e.target.value && profileDraft.interests.length) { profileDraft.interests.pop(); renderInterestChips(); renderProfilePreview(); }
});
$('#profile-form').addEventListener('input', (e) => {
  const k = e.target.name;
  if (!k) return;
  profileDraft[k] = k === 'age' ? Number(e.target.value) || null : e.target.value;
  renderProfilePreview();
});
$('#photo-input').onchange = async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  try { profileDraft.photo = (await uploadFile(f)).url; renderProfilePreview(); toast('Photo ready', 'Hit "Save profile" to keep it.'); }
  catch (err) { toast('Upload failed', err.message, { error: true }); }
};
$('#profile-form').onsubmit = async (e) => {
  e.preventDefault();
  try {
    const { name, age, gender, interestedIn, city, bio, interests, photo, username, phone, about, lang } = profileDraft;
    state.me = await api('/me', { method: 'PUT', body: { name, age, gender, interestedIn, city, bio, interests, photo, username, phone, about, lang } });
    $('#rail-me').innerHTML = avatar(state.me, 40);
    toast('Profile saved ✨');
    loadDeck();
  } catch (err) { toast('Could not save', err.message, { error: true }); }
};
$('#btn-logout').onclick = logout;

/* ============================================================ AI HELPERS */

$('#btn-icebreak').onclick = async () => {
  const btn = $('#btn-icebreak');
  const convId = state.activeId;
  btn.classList.add('loading');
  try {
    const { suggestions } = await api('/ai/icebreakers', { method: 'POST', body: { conversationId: convId } });
    if (state.activeId !== convId) return;
    $('#suggest').innerHTML = suggestions.map((t) => `<button type="button" data-sugg>${esc(t)}</button>`).join('') + '<button type="button" class="x" data-sugg-x>✕</button>';
    $('#suggest').classList.remove('hidden');
  } catch (e) { toast('Could not get ideas', e.message, { error: true }); }
  finally { btn.classList.remove('loading'); }
};
$('#suggest').onclick = (e) => {
  if (e.target.closest('[data-sugg]')) {
    input.value = e.target.closest('[data-sugg]').textContent;
    input.dispatchEvent(new Event('input'));
    input.focus();
  }
  if (e.target.closest('[data-sugg], [data-sugg-x]')) $('#suggest').classList.add('hidden');
};

$('#btn-ai-bio').onclick = async (e) => {
  const btn = e.currentTarget;
  btn.disabled = true; btn.textContent = '✨ Writing…';
  try {
    const { name, age, city, interests, bio } = profileDraft;
    const res = await api('/ai/bio', { method: 'POST', body: { name, age, city, interests, bio } });
    $('#profile-form').elements.bio.value = res.bio;
    profileDraft.bio = res.bio;
    renderProfilePreview();
    toast('Bio drafted ✨', 'Edit it to make it yours, then save');
  } catch (err) { toast('Could not write bio', err.message, { error: true }); }
  finally { btn.disabled = false; btn.textContent = '✨ Write it with AI'; }
};

initA11y(ctx);
$('#skip-link').onclick = (e) => { e.preventDefault(); const t = $('#app').classList.contains('hidden') ? $('#auth-form input') : $('.view.active h2, .view.active [tabindex], #main'); (t || $('#main')).focus(); };

boot();
