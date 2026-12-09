// Reels: full-screen vertical feed with snap scrolling, autoplay, double-tap like, comments and share-to-chat.
import { $, $$, api, uploadFile, esc, avatar, toast, openModal, closeModal, dayLabel } from './ui.js';

export function initReels(ctx) {
  const { state } = ctx;
  const feedEl = $('#reel-feed');
  let reels = [];
  let next = null;
  let loading = false;
  let muted = true;
  let commentsFor = null;
  const viewed = new Set();
  const fmt = (n) => (n >= 1000 ? (n / 1000).toFixed(n >= 1e4 ? 0 : 1) + 'K' : n);

  const reelHTML = (r) => `
    <section class="reel" data-id="${r.id}">
      <div class="reel-box">
        ${r.mediaType === 'video'
          ? `<video src="${esc(r.mediaUrl)}" loop playsinline muted preload="metadata"></video>`
          : `<img src="${esc(r.mediaUrl)}" alt="" />`}
        <div class="reel-paused">▶</div>
        <div class="reel-info">
          <div class="reel-user">${avatar(r.user, 34)}<span>${esc(r.user.name)}</span>${r.user.id !== state.me.id ? '' : '<span class="muted" style="font-weight:500">· you</span>'}</div>
          <p>${esc(r.caption)}</p>
          <small class="muted">👁 ${fmt(r.views)} · ${dayLabel(r.createdAt)}</small>
        </div>
        <div class="reel-actions">
          <button data-like class="${r.liked ? 'liked' : ''}"><i>${r.liked ? '❤' : '♡'}</i><span>${fmt(r.likes)}</span></button>
          <button data-comments><i>💬</i><span>${fmt(r.comments)}</span></button>
          <button data-share><i>➤</i><span>Share</span></button>
          ${r.user.id === state.me.id ? '<button data-delete><i>🗑</i><span>Delete</span></button>' : ''}
        </div>
        <div class="reel-progress"></div>
      </div>
    </section>`;

  async function load(reset = false) {
    if (loading || (!reset && next === null && reels.length)) return;
    loading = true;
    const data = await api(`/reels${!reset && next ? `?cursor=${next}` : ''}`);
    loading = false;
    next = data.next;
    if (reset) { reels = data.items; feedEl.innerHTML = ''; feedEl.scrollTop = 0; }
    else reels.push(...data.items);
    feedEl.insertAdjacentHTML('beforeend', data.items.map(reelHTML).join(''));
    if (!reels.length) feedEl.innerHTML = '<div class="reel-empty"><div><div class="glow">🎬</div><h3>No reels yet</h3><p>Be the first to upload one!</p></div></div>';
    $$('.reel:not([data-obs])', feedEl).forEach((el) => { el.dataset.obs = 1; io.observe(el); });
  }

  const reelOf = (el) => reels.find((r) => r.id === Number(el.closest('.reel').dataset.id));

  // autoplay whichever reel is on screen
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      const v = $('video', e.target);
      if (e.isIntersecting && e.intersectionRatio > 0.6 && state.view === 'reels') {
        const still = document.documentElement.classList.contains('a11y-motion');
        if (v) { v.muted = muted; v.currentTime = 0; if (!still) v.play().catch(() => {}); }
        e.target.classList.toggle('paused', still && !!v);
        const r = reelOf(e.target);
        if (r && !viewed.has(r.id)) { viewed.add(r.id); api(`/reels/${r.id}/view`, { method: 'POST' }).catch(() => {}); }
        if (reels.indexOf(r) >= reels.length - 3) load();
      } else if (v) v.pause();
    }
  }, { root: feedEl, threshold: [0, 0.6, 1] });

  // progress bar
  setInterval(() => {
    if (state.view !== 'reels') return;
    for (const v of $$('video', feedEl)) {
      if (v.paused || !v.duration) continue;
      const bar = v.parentElement.querySelector('.reel-progress');
      if (bar) bar.style.width = `${(v.currentTime / v.duration) * 100}%`;
    }
  }, 120);

  function pauseAll() { $$('video', feedEl).forEach((v) => v.pause()); }

  async function toggleLike(r, el, force) {
    if (force && r.liked) return;
    const res = await api(`/reels/${r.id}/like`, { method: 'POST' });
    Object.assign(r, { liked: res.liked, likes: res.likes });
    const b = $('[data-like]', el);
    b.classList.toggle('liked', r.liked);
    b.innerHTML = `<i>${r.liked ? '❤' : '♡'}</i><span>${fmt(r.likes)}</span>`;
  }

  let lastTap = 0, tapTimer;
  feedEl.addEventListener('click', async (e) => {
    const reelEl = e.target.closest('.reel');
    if (!reelEl) return;
    const r = reelOf(reelEl);
    if (e.target.closest('[data-like]')) return toggleLike(r, reelEl);
    if (e.target.closest('[data-comments]')) return openComments(r);
    if (e.target.closest('[data-share]')) return share(r);
    if (e.target.closest('[data-delete]')) {
      if (!confirm('Delete this reel?')) return;
      await api(`/reels/${r.id}`, { method: 'DELETE' });
      reels = reels.filter((x) => x !== r); reelEl.remove(); return;
    }
    if (e.target.closest('.reel-info, .reel-actions')) return;
    const now = Date.now();
    if (now - lastTap < 300) { // double tap → like + heart burst
      clearTimeout(tapTimer);
      const box = $('.reel-box', reelEl);
      const h = document.createElement('div');
      h.className = 'heart-burst'; h.textContent = '❤️';
      const rect = box.getBoundingClientRect();
      h.style.left = `${e.clientX - rect.left - 55}px`; h.style.top = `${e.clientY - rect.top - 70}px`;
      box.append(h); setTimeout(() => h.remove(), 900);
      toggleLike(r, reelEl, true);
    } else {
      tapTimer = setTimeout(() => { // single tap → play/pause
        const v = $('video', reelEl);
        if (!v) return;
        if (v.paused) { v.play(); reelEl.classList.remove('paused'); } else { v.pause(); reelEl.classList.add('paused'); }
      }, 260);
    }
    lastTap = now;
  });

  $('#reels-mute').onclick = () => {
    muted = !muted;
    $('#reels-mute').textContent = muted ? '🔇' : '🔊';
    $$('video', feedEl).forEach((v) => (v.muted = muted));
  };

  document.addEventListener('keydown', (e) => {
    if (state.view !== 'reels' || e.target.matches('input, textarea')) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      feedEl.scrollBy({ top: (e.key === 'ArrowDown' ? 1 : -1) * feedEl.clientHeight, behavior: 'smooth' });
    }
    if (e.key === 'm') $('#reels-mute').click();
  });

  /* ---------- comments ---------- */
  async function openComments(r) {
    commentsFor = r;
    $('#comments-drawer').classList.remove('hidden');
    $('#cd-list').innerHTML = '<p class="muted">Loading…</p>';
    const list = await api(`/reels/${r.id}/comments`);
    renderComments(list);
    $('#cd-input').focus();
  }
  function renderComments(list) {
    $('#cd-list').innerHTML = list.length
      ? list.map((c) => `<div class="cd-item">${avatar(c.user, 32)}<div><b>${esc(c.user.name)}</b><small>${dayLabel(c.createdAt)}</small><div>${esc(c.body)}</div></div></div>`).join('')
      : '<p class="muted">No comments yet. Start the conversation!</p>';
    $('#cd-list').scrollTop = 1e9;
  }
  $('#cd-close').onclick = () => $('#comments-drawer').classList.add('hidden');
  $('#cd-form').onsubmit = async (e) => {
    e.preventDefault();
    const body = $('#cd-input').value.trim();
    if (!body || !commentsFor) return;
    $('#cd-input').value = '';
    await api(`/reels/${commentsFor.id}/comments`, { method: 'POST', body: { body } });
    commentsFor.comments++;
    const el = $(`.reel[data-id="${commentsFor.id}"] [data-comments] span`);
    if (el) el.textContent = fmt(commentsFor.comments);
    renderComments(await api(`/reels/${commentsFor.id}/comments`));
  };

  /* ---------- share to a chat ---------- */
  function share(r) {
    const convs = [...state.convs.values()].filter((c) => !c.isBot && !(c.announce && c.myRole !== 'admin'))
      .sort((a, b) => (b.lastMessage?.createdAt || 0) - (a.lastMessage?.createdAt || 0));
    openModal(`
      <h3>Share reel</h3>
      <div class="pick-list">${convs.map((c) => {
        const o = c.members.find((m) => m.id === c.otherUserId);
        return `<label class="pick"><input type="checkbox" value="${c.id}" />${avatar(c.type === 'direct' ? o || c : c, 38)}<div class="grow"><b>${esc(c.name)}</b><small>${c.type === 'group' ? 'Group' : ''}</small></div></label>`;
      }).join('')}</div>
      <div class="modal-actions"><button class="btn ghost" data-close>Cancel</button><button class="btn primary" id="share-go">Send</button></div>`, (el) => {
      $('#share-go', el).onclick = () => {
        const ids = $$('input:checked', el).map((i) => Number(i.value));
        if (!ids.length) return;
        for (const id of ids) state.socket.emit('message:send', { conversationId: id, type: 'reel', mediaUrl: r.mediaUrl, mediaName: `reel:${r.id}`, body: r.caption }, () => {});
        closeModal();
        toast('Reel shared', `Sent to ${ids.length} chat${ids.length > 1 ? 's' : ''}`);
      };
    });
  }

  /* ---------- upload ---------- */
  $('#reel-file').onchange = (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    if (f.size > 25 * 1024 * 1024) return toast('File too large', 'Max 25 MB', { error: true });
    const isVideo = f.type.startsWith('video/');
    const local = URL.createObjectURL(f);
    openModal(`
      <h3>New reel</h3>
      ${isVideo ? `<video class="media-preview" src="${local}" autoplay loop muted playsinline></video>` : `<img class="media-preview" src="${local}" />`}
      <textarea id="reel-cap" rows="2" maxlength="300" placeholder="Write a caption…"></textarea>
      <div class="modal-actions"><button class="btn ghost" data-close>Cancel</button><button class="btn primary" id="reel-post">Share reel</button></div>`, (el) => {
      $('#reel-post', el).onclick = async (ev) => {
        ev.target.disabled = true; ev.target.textContent = 'Uploading…';
        try {
          const up = await uploadFile(f);
          await api('/reels', { method: 'POST', body: { mediaUrl: up.url, mediaType: isVideo ? 'video' : 'image', caption: $('#reel-cap', el).value } });
          closeModal(); toast('Reel posted 🎬'); await load(true);
        } catch (err) { toast('Upload failed', err.message, { error: true }); ev.target.disabled = false; ev.target.textContent = 'Share reel'; }
      };
    });
  };

  // open a specific reel (from a shared message)
  ctx.openReel = async (id) => {
    ctx.setView('reels');
    if (!reels.length) await load(true);
    let el = $(`.reel[data-id="${id}"]`, feedEl);
    if (!el) {
      try { const r = await api(`/reels/${id}`); reels.unshift(r); feedEl.insertAdjacentHTML('afterbegin', reelHTML(r)); el = $(`.reel[data-id="${id}"]`, feedEl); el.dataset.obs = 1; io.observe(el); }
      catch { return toast('This reel is no longer available'); }
    }
    el.scrollIntoView();
  };

  ctx.onShow.reels = () => {
    if (!reels.length) return load(true);
    const cur = $$('.reel', feedEl)[Math.round(feedEl.scrollTop / (feedEl.clientHeight || 1))];
    const v = cur && $('video', cur);
    if (v) { v.muted = muted; v.play().catch(() => {}); }
  };
  ctx.onHide.reels = pauseAll;
}
