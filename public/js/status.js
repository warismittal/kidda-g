// Status: 24-hour stories with a full-screen viewer, view receipts and replies.
import { $, $$, api, uploadFile, esc, avatar, clock, dayLabel, toast, openModal, closeModal } from './ui.js';

const BGS = [
  'linear-gradient(135deg,#ff4f6d,#ffb347)', 'linear-gradient(135deg,#7b5cff,#ff5fa2)', 'linear-gradient(135deg,#00b4a0,#4f8bff)',
  'linear-gradient(135deg,#2bb673,#b6e35b)', 'linear-gradient(135deg,#1b1b2f,#5b6cff)', 'linear-gradient(135deg,#ff7a45,#9d0208)',
];

export function initStatus(ctx) {
  const { state } = ctx;
  let feed = { mine: { items: [] }, updates: [] };
  let viewer = null; // { groups, gi, ii, timer, start, paused, elapsed, dur }

  const when = (ts) => { const l = dayLabel(ts); return `${l === 'Today' ? 'Today' : l} at ${clock(ts)}`; };

  function ring(user, items, size = 52, add = false) {
    const n = Math.max(items.length, 1);
    const seen = items.map((i) => i.viewed);
    const gap = n > 1 ? 4 : 0;
    const seg = 360 / n;
    const stops = items.length
      ? items.map((_, k) => { const c = seen[k] ? '#b9cbdc' : '#1f8bff'; return `${c} ${k * seg + gap / 2}deg ${(k + 1) * seg - gap / 2}deg, transparent ${(k + 1) * seg - gap / 2}deg ${(k + 1) * seg + gap / 2}deg`; }).join(',')
      : 'transparent 0deg 360deg';
    return `<div class="ring" style="background:conic-gradient(${stops})">${avatar(user, size)}${add ? '<span class="ring-add">+</span>' : ''}</div>`;
  }

  async function load() {
    feed = await api('/status');
    render();
  }

  function render() {
    const mine = feed.mine;
    const unseen = feed.updates.filter((g) => !g.allViewed);
    const seen = feed.updates.filter((g) => g.allViewed);
    const row = (g, i, own) => `
      <button class="st-row" data-g="${own ? 'mine' : i}">
        ${ring(g.user, g.items, 52, own && !g.items.length)}
        <div><b>${own ? 'My status' : esc(g.user.name)}</b>
        <small>${own ? (g.items.length ? `${g.items.length} update${g.items.length > 1 ? 's' : ''} · ${when(g.items.at(-1).createdAt)}` : 'Tap to add a status update') : when(g.latest)}</small></div>
      </button>`;
    $('#status-list').innerHTML =
      row(mine, 0, true) +
      (unseen.length ? `<div class="st-section">Recent updates</div>${unseen.map((g) => row(g, feed.updates.indexOf(g))).join('')}` : '') +
      (seen.length ? `<div class="st-section">Viewed updates</div>${seen.map((g) => row(g, feed.updates.indexOf(g))).join('')}` : '') +
      (!feed.updates.length ? '<div class="list-empty">No updates from your contacts yet.</div>' : '');
    $('#status-badge').classList.toggle('hidden', !unseen.length);
  }

  $('#status-list').addEventListener('click', (e) => {
    const r = e.target.closest('[data-g]');
    if (!r) return;
    if (r.dataset.g === 'mine') {
      if (!feed.mine.items.length) return composeText();
      return open([feed.mine], 0, 0);
    }
    const gi = Number(r.dataset.g);
    const g = feed.updates[gi];
    const firstUnseen = g.items.findIndex((i) => !i.viewed);
    open(feed.updates, gi, firstUnseen >= 0 ? firstUnseen : 0);
  });

  /* ---------- composer ---------- */
  function composeText() {
    let bg = 0;
    openModal(`
      <h3>Text status</h3>
      <div class="status-compose" id="sc" style="background:${BGS[0]}"><textarea id="sc-text" maxlength="700" placeholder="Type a status"></textarea></div>
      <div class="bg-dots">${BGS.map((b, i) => `<button type="button" data-bg="${i}" class="${i ? '' : 'on'}" style="background:${b}"></button>`).join('')}</div>
      <div class="modal-actions"><button class="btn ghost" data-close>Cancel</button><button class="btn primary" id="sc-post">Post status</button></div>`, (el) => {
      $('#sc-text', el).focus();
      $$('[data-bg]', el).forEach((b) => (b.onclick = () => {
        bg = Number(b.dataset.bg); $('#sc', el).style.background = BGS[bg];
        $$('[data-bg]', el).forEach((x) => x.classList.toggle('on', x === b));
      }));
      $('#sc-post', el).onclick = async () => {
        const body = $('#sc-text', el).value.trim();
        if (!body) return;
        try { await api('/status', { method: 'POST', body: { type: 'text', body, bg: BGS[bg] } }); closeModal(); toast('Status posted ✨', 'Visible for 24 hours'); load(); }
        catch (err) { toast('Could not post', err.message, { error: true }); }
      };
    });
  }
  $('#btn-status-text').onclick = composeText;
  $('#btn-status-voice').onclick = () => ctx.recordClip({ title: 'Voice status', max: 30, sendLabel: 'Post', hint: 'Disappears after 24 hours 🎙', onDone: async (res) => {
    const up = await uploadFile(res.blob, `voice-status.${res.ext}`);
    await api('/status', { method: 'POST', body: { type: 'voice', mediaUrl: up.url, body: res.transcript || '' } });
    toast('Voice status posted 🎙'); load();
  } });

  $('#status-file').onchange = async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    const type = f.type.startsWith('video/') ? 'video' : 'image';
    const local = URL.createObjectURL(f);
    openModal(`
      <h3>New ${type} status</h3>
      ${type === 'video' ? `<video class="media-preview" src="${local}" controls muted></video>` : `<img class="media-preview" src="${local}" />`}
      <input id="sc-cap" placeholder="Add a caption…" maxlength="300" />
      <div class="modal-actions"><button class="btn ghost" data-close>Cancel</button><button class="btn primary" id="sc-post">Post status</button></div>`, (el) => {
      $('#sc-post', el).onclick = async (ev) => {
        ev.target.disabled = true; ev.target.textContent = 'Uploading…';
        try {
          const up = await uploadFile(f);
          await api('/status', { method: 'POST', body: { type, mediaUrl: up.url, body: $('#sc-cap', el).value.trim() } });
          closeModal(); toast('Status posted ✨', 'Visible for 24 hours'); load();
        } catch (err) { toast('Could not post', err.message, { error: true }); ev.target.disabled = false; ev.target.textContent = 'Post status'; }
      };
    });
  };

  /* ---------- viewer ---------- */
  ctx.storyOwnerId = () => (viewer ? viewer.groups[viewer.gi].user.id : null);
  function open(groups, gi, ii) {
    viewer = { groups, gi, ii };
    $('#story').classList.remove('hidden');
    show();
  }
  function close() {
    if (!viewer) return;
    clearInterval(viewer.timer);
    $('#story-content').innerHTML = '';
    $('#story').classList.add('hidden');
    viewer = null;
    load();
  }
  function show() {
    clearInterval(viewer.timer);
    const g = viewer.groups[viewer.gi];
    const item = g.items[viewer.ii];
    const own = g.user.id === state.me.id;
    $('#story-bars').innerHTML = g.items.map((_, k) => `<i class="${k < viewer.ii ? 'done' : ''}"><b></b></i>`).join('');
    $('#story-head').innerHTML = `${avatar(g.user, 38)}<div class="grow"><b>${own ? 'You' : esc(g.user.name)}</b><small>${when(item.createdAt)}</small></div>
      <button class="icon-btn" id="story-pause" title="Pause">❚❚</button>${own ? '<button class="icon-btn" id="story-del" title="Delete">🗑</button>' : ''}`;
    const c = $('#story-content');
    if (item.type === 'text') c.innerHTML = `<div class="txt-status" style="background:${esc(item.bg || BGS[0])}">${esc(item.body)}</div>`;
    else if (item.type === 'image') c.innerHTML = `<img src="${esc(item.mediaUrl)}" alt="" />${item.body ? `<div class="story-caption">${esc(item.body)}</div>` : ''}`;
    else if (item.type === 'voice') c.innerHTML = `<div class="voice-status" style="background:${BGS[item.id % BGS.length]}"><div class="vs-bars" aria-hidden="true">${Array.from({ length: 24 }, (_, i) => `<i style="animation-delay:${(i % 6) * 0.12}s"></i>`).join('')}</div><span>🎙 Voice status</span>${item.body ? `<p class="vs-text">“${esc(item.body)}”</p>` : ''}<audio src="${esc(item.mediaUrl)}" autoplay></audio></div>`;
    else c.innerHTML = `<video src="${esc(item.mediaUrl)}" autoplay playsinline></video>${item.body ? `<div class="story-caption">${esc(item.body)}</div>` : ''}`;

    $('#story-foot').innerHTML = own
      ? `<button class="views" id="story-views">👁 ${item.viewCount || 0} view${item.viewCount === 1 ? '' : 's'}</button>`
      : `<input id="story-reply" placeholder="Reply to ${esc(g.user.name)}…" maxlength="500" autocomplete="off" /><button class="btn primary small" id="story-send">Send</button>`;

    if (!own && !item.viewed) { item.viewed = true; api(`/status/${item.id}/view`, { method: 'POST' }).catch(() => {}); }

    viewer.elapsed = 0;
    viewer.paused = false;
    const video = $('video, audio', c);
    viewer.dur = 5000;
    if (video) video.onloadedmetadata = () => (viewer.dur = Math.min(30, video.duration || 5) * 1000);
    let last = Date.now();
    viewer.timer = setInterval(() => {
      const now = Date.now();
      if (!viewer.paused) viewer.elapsed += now - last;
      last = now;
      const bar = $(`#story-bars i:nth-child(${viewer.ii + 1}) b`);
      if (bar) bar.style.width = `${Math.min(100, (viewer.elapsed / viewer.dur) * 100)}%`;
      if (viewer.elapsed >= viewer.dur) next();
    }, 50);

    $('#story-pause').onclick = () => setPaused(!viewer.paused);
    $('#story-del')?.addEventListener('click', async () => {
      if (!confirm('Delete this status?')) return;
      await api(`/status/${item.id}`, { method: 'DELETE' });
      g.items.splice(viewer.ii, 1);
      if (!g.items.length) return close();
      viewer.ii = Math.min(viewer.ii, g.items.length - 1);
      show();
    });
    $('#story-views')?.addEventListener('click', async () => {
      setPaused(true);
      const vs = await api(`/status/${item.id}/viewers`);
      openModal(`<h3>Viewed by ${vs.length}</h3><div class="pick-list">${vs.map((u) => `<div class="pick">${avatar(u, 40)}<div class="grow"><b>${esc(u.name)}</b><small>${when(u.viewedAt)}</small></div></div>`).join('') || '<p class="muted">No views yet</p>'}</div><div class="modal-actions"><button class="btn ghost" data-close>Close</button></div>`);
      document.addEventListener('click', function resume(e) { if (e.target.closest('[data-close]') || e.target.id === 'modal') { setPaused(false); document.removeEventListener('click', resume); } });
    });
    const reply = $('#story-reply');
    if (reply) {
      reply.onfocus = () => setPaused(true);
      reply.onblur = () => !reply.value && setPaused(false);
      const send = async () => {
        const body = reply.value.trim();
        if (!body) return;
        reply.value = '';
        try { await api(`/status/${item.id}/reply`, { method: 'POST', body: { body } }); toast('Reply sent', `to ${g.user.name}`); } catch (e) { toast('Could not send', e.message, { error: true }); }
        reply.blur(); setPaused(false);
      };
      $('#story-send').onclick = send;
      reply.onkeydown = (e) => { if (e.key === 'Enter') send(); e.stopPropagation(); };
    }
  }
  function setPaused(p) {
    if (!viewer) return;
    viewer.paused = p;
    const v = $('#story-content video, #story-content audio');
    if (v) p ? v.pause() : v.play().catch(() => {});
    const b = $('#story-pause'); if (b) b.textContent = p ? '▶' : '❚❚';
  }
  function next() {
    const g = viewer.groups[viewer.gi];
    if (viewer.ii < g.items.length - 1) viewer.ii++;
    else if (viewer.gi < viewer.groups.length - 1) { viewer.gi++; viewer.ii = Math.max(0, viewer.groups[viewer.gi].items.findIndex((i) => !i.viewed)); }
    else return close();
    show();
  }
  function prev() {
    if (viewer.ii > 0) viewer.ii--;
    else if (viewer.gi > 0) { viewer.gi--; viewer.ii = viewer.groups[viewer.gi].items.length - 1; }
    show();
  }
  const tap = (fn) => () => { if (!viewer) return; if (viewer.skipClick) { viewer.skipClick = false; return; } fn(); };
  $('#story-next').onclick = tap(next);
  $('#story-prev').onclick = tap(prev);
  $('#story-close').onclick = close;
  for (const el of ['#story-next', '#story-prev']) {
    $(el).onpointerdown = () => { if (viewer) viewer.holdT = setTimeout(() => setPaused(true), 250); };
    $(el).onpointerup = () => { if (viewer) { clearTimeout(viewer.holdT); if (viewer.paused && document.activeElement?.id !== 'story-reply') { setPaused(false); viewer.skipClick = true; } } };
  }
  document.addEventListener('keydown', (e) => {
    if (!viewer) return;
    if (e.key === 'Escape') close();
    if (e.key === 'ArrowRight') next();
    if (e.key === 'ArrowLeft') prev();
  });

  /* ---------- realtime ---------- */
  state.socket.on('status:new', ({ userId }) => {
    load();
    if (userId !== state.me.id) {
      const u = [...state.convs.values()].flatMap((c) => c.members).find((m) => m.id === userId);
      if (u) toast(`${u.name} posted a status`, 'Tap to view', { html: avatar(u, 34), onClick: () => ctx.setView('status') });
    }
  });
  state.socket.on('status:viewed', ({ statusId }) => {
    const it = feed.mine.items.find((i) => i.id === statusId);
    if (it) it.viewCount = (it.viewCount || 0) + 1;
    if (viewer && viewer.groups[viewer.gi].user.id === state.me.id) {
      const cur = viewer.groups[viewer.gi].items[viewer.ii];
      const v = $('#story-views'); if (v && cur.id === statusId) v.textContent = `👁 ${cur.viewCount} view${cur.viewCount === 1 ? '' : 's'}`;
    }
    render();
  });

  ctx.onShow.status = load;
  load();
}
