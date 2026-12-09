// Communities: groups under one roof + admin-only announcements.
import { $, $$, api, esc, avatar, toast, openModal, closeModal } from './ui.js';

export function initCommunities(ctx) {
  const { state } = ctx;
  let data = { mine: [], explore: [] };
  let activeId = null;

  async function load() {
    data = await api('/communities');
    renderList();
    if (activeId) renderDetail(activeId);
  }

  const sq = (c, size) => avatar(c, size).replace('class="av"', 'class="av sq"');

  function renderList() {
    const row = (c) => `
      <div class="comm-row ${c.id === activeId ? 'active' : ''}" data-cid="${c.id}">
        ${sq(c, 46)}
        <div class="grow"><b>${esc(c.name)}</b><small>${c.memberCount} member${c.memberCount === 1 ? '' : 's'} · ${c.groups.length} group${c.groups.length === 1 ? '' : 's'}</small></div>
      </div>`;
    $('#comm-list').innerHTML =
      `<div class="st-section">Your communities</div>${data.mine.map(row).join('') || '<div class="list-empty" style="padding:10px 12px;text-align:left">You haven\'t joined any communities yet.</div>'}` +
      (data.explore.length ? `<div class="st-section">Explore</div>${data.explore.map(row).join('')}` : '');
  }

  const find = (id) => [...data.mine, ...data.explore].find((c) => c.id === id);

  function renderDetail(id) {
    const c = find(id);
    if (!c) { activeId = null; $('#view-communities').classList.remove('in-detail'); return; }
    activeId = id;
    $('#view-communities').classList.add('in-detail');
    $$('.comm-row').forEach((r) => r.classList.toggle('active', Number(r.dataset.cid) === id));
    const member = !!c.myRole;
    const admin = c.myRole === 'admin';
    const ann = c.groups.find((g) => g.announce);
    const groups = c.groups.filter((g) => !g.announce);
    $('#comm-detail').innerHTML = `
      <div class="comm-hero">
        <button class="icon-btn comm-back" id="comm-back">‹</button>
        ${sq(c, 96)}
        <div>
          <h2>${esc(c.name)}</h2>
          <p>${esc(c.description || '')}</p>
          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
            <span class="muted">${c.memberCount} member${c.memberCount === 1 ? '' : 's'}</span>
            ${member ? `<button class="btn ghost small" id="comm-leave">Leave</button>${admin ? '<button class="btn ghost small" id="comm-add-group">＋ New group</button><button class="btn ghost small" id="comm-edit">Edit</button>' : ''}`
                     : '<button class="btn primary small" id="comm-join">Join community</button>'}
          </div>
        </div>
      </div>
      <div class="comm-body">
        ${ann ? `<div class="grp ann">${sq({ name: '📢' }, 46).replace('>📢<', '>📢<')}
          <div class="grow"><b>Announcements</b><small>${admin ? 'Only admins (you) can post here' : 'Updates from the admins'}</small></div>
          ${member ? `<button class="btn ghost small" data-open-conv="${ann.id}">Open</button>` : ''}</div>` : ''}
        <p class="muted small-cap" style="margin:14px 0 4px">Groups in this community</p>
        ${groups.map((g) => `
          <div class="grp">${sq(g, 46)}
            <div class="grow"><b>${esc(g.name)}</b><small>${esc(g.description || '')}${g.description ? ' · ' : ''}${g.memberCount} member${g.memberCount === 1 ? '' : 's'}</small></div>
            ${g.joined ? `<button class="btn ghost small" data-open-conv="${g.id}">Open chat</button>`
                       : member ? `<button class="btn primary small" data-join-group="${g.id}">Join</button>` : ''}
          </div>`).join('') || '<p class="muted">No groups yet.</p>'}
        ${!member ? '<p class="muted" style="margin-top:12px">Join the community to see announcements and join its groups.</p>' : ''}
      </div>`;

    $('#comm-back').onclick = () => { activeId = null; $('#view-communities').classList.remove('in-detail'); renderList(); };
    $('#comm-join')?.addEventListener('click', async () => { await api(`/communities/${c.id}/join`, { method: 'POST' }); toast(`Welcome to ${c.name} 🎉`); load(); });
    $('#comm-leave')?.addEventListener('click', async () => {
      if (!confirm(`Leave ${c.name}? You'll be removed from all its groups.`)) return;
      await api(`/communities/${c.id}/leave`, { method: 'POST' }); toast(`You left ${c.name}`); load();
    });
    $('#comm-add-group')?.addEventListener('click', () => groupModal(c));
    $('#comm-edit')?.addEventListener('click', () => communityModal(c));
    $$('[data-join-group]').forEach((b) => (b.onclick = async () => {
      const conv = await api(`/communities/${c.id}/groups/${b.dataset.joinGroup}/join`, { method: 'POST' });
      state.convs.set(conv.id, conv);
      ctx.setView('chats'); ctx.openChat(conv.id); load();
    }));
    $$('[data-open-conv]').forEach((b) => (b.onclick = () => { ctx.setView('chats'); ctx.openChat(Number(b.dataset.openConv)); }));
  }

  $('#comm-list').addEventListener('click', (e) => {
    const r = e.target.closest('[data-cid]');
    if (r) renderDetail(Number(r.dataset.cid));
  });

  function communityModal(c = null) {
    openModal(`
      <h3>${c ? 'Edit community' : 'New community'}</h3>
      <p class="muted" style="margin:0">${c ? '' : 'Communities bring members together in topic-based groups, with an announcements channel only admins can post in.'}</p>
      <label>Name<input id="cm-name" maxlength="60" value="${esc(c?.name || '')}" placeholder="e.g. Delhi NCR Trekkers" /></label>
      <label>Description<textarea id="cm-desc" rows="3" maxlength="400" placeholder="What's this community about?">${esc(c?.description || '')}</textarea></label>
      <p class="form-error" id="cm-err"></p>
      <div class="modal-actions"><button class="btn ghost" data-close>Cancel</button><button class="btn primary" id="cm-go">${c ? 'Save' : 'Create community'}</button></div>`, (el) => {
      $('#cm-name', el).focus();
      $('#cm-go', el).onclick = async () => {
        try {
          const body = { name: $('#cm-name', el).value, description: $('#cm-desc', el).value };
          const res = await api(c ? `/communities/${c.id}` : '/communities', { method: c ? 'PUT' : 'POST', body });
          closeModal();
          activeId = res.id;
          await load();
          if (!c) toast(`${res.name} created 🎉`, 'An announcements channel and a General group were added');
        } catch (err) { $('#cm-err', el).textContent = err.message; }
      };
    });
  }
  $('#btn-new-community').onclick = () => communityModal();

  function groupModal(c) {
    openModal(`
      <h3>New group in ${esc(c.name)}</h3>
      <label>Group name<input id="cg-name" maxlength="60" placeholder="e.g. Carpool" /></label>
      <label>Description<input id="cg-desc" maxlength="300" placeholder="Optional" /></label>
      <p class="form-error" id="cg-err"></p>
      <div class="modal-actions"><button class="btn ghost" data-close>Cancel</button><button class="btn primary" id="cg-go">Add group</button></div>`, (el) => {
      $('#cg-name', el).focus();
      $('#cg-go', el).onclick = async () => {
        try { await api(`/communities/${c.id}/groups`, { method: 'POST', body: { name: $('#cg-name', el).value, description: $('#cg-desc', el).value } }); closeModal(); load(); }
        catch (err) { $('#cg-err', el).textContent = err.message; }
      };
    });
  }

  state.socket.on('community:update', ({ id }) => { if (state.view === 'communities' || id === activeId) load(); });
  ctx.onShow.communities = load;
}
