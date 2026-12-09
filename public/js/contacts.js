// Contacts: search by @username / phone / email, add with a nickname, invite link + QR code.
import { $, $$, api, esc, avatar, lastSeen, toast, openModal, closeModal } from './ui.js';

export function initContacts(ctx) {
  const { state } = ctx;
  let contacts = [];
  let searchT;

  const card = (u) => `
    <div class="contact" data-uid="${u.id}">
      ${avatar(u, 46, { dot: true })}
      <div class="grow">
        <b>${esc(u.nickname || u.name)}${u.isMatch ? '<span class="tag match">match</span>' : ''}${u.isContact ? '<span class="tag contact">contact</span>' : ''}</b>
        <small>@${esc(u.username || '')}${u.nickname ? ` · ${esc(u.name)}` : ''}</small>
        <small>${esc(u.online ? 'online' : u.about || lastSeen(u))}</small>
      </div>
      ${u.conversationId ? `<button class="icon-btn" title="Message" data-msg="${u.conversationId}">💬</button>` : ''}
      ${u.isContact ? `<button class="icon-btn" title="Edit" data-edit="${u.id}">✎</button>`
                    : u.isMatch ? `<button class="icon-btn" title="Save to contacts" data-add="${u.id}">＋</button>`
                    : `<button class="btn primary small" data-add="${u.id}">Add</button>`}
    </div>`;

  async function load() {
    contacts = await api('/contacts');
    $('#contact-list').innerHTML = contacts.map(card).join('') || '<p class="muted">No contacts yet — search above or share your invite link.</p>';
    renderInvite();
  }

  async function renderInvite() {
    const me = state.me;
    const link = `${location.origin}/#add/${me.username}`;
    $('#invite-card').innerHTML = `
      ${avatar(me, 64)}
      <h3>@${esc(me.username || '')}</h3>
      <p class="muted" style="margin:0">${me.phone ? esc(me.phone) + ' · ' : ''}Share this so people can add you</p>
      <div class="qr" id="qr"></div>
      <div class="invite-link">${esc(link)}</div>
      <div style="display:flex;gap:8px"><button class="btn ghost small" id="copy-link">Copy link</button>${navigator.share ? '<button class="btn ghost small" id="share-link">Share</button>' : ''}</div>`;
    $('#copy-link').onclick = async () => { try { await navigator.clipboard.writeText(link); toast('Invite link copied'); } catch { prompt('Copy your invite link:', link); } };
    $('#share-link')?.addEventListener('click', () => navigator.share({ title: 'Add me on Kidda-G', url: link }).catch(() => {}));
    try {
      const svg = await fetch(`/api/me/qr?origin=${encodeURIComponent(location.origin)}`, { headers: { Authorization: `Bearer ${localStorage.getItem('kiddag_token')}` } }).then((r) => r.text());
      $('#qr').innerHTML = svg;
    } catch {}
  }

  $('#contact-search').addEventListener('input', (e) => {
    clearTimeout(searchT);
    const q = e.target.value.trim();
    if (q.length < 2) { $('#search-results').innerHTML = ''; return; }
    searchT = setTimeout(async () => {
      const res = await api(`/users/search?q=${encodeURIComponent(q)}`);
      $('#search-results').innerHTML = res.length ? res.map(card).join('') : `<p class="muted" style="padding:10px">No one found for “${esc(q)}”. Try their exact phone number or email.</p>`;
    }, 250);
  });

  async function add(userId, nickname) {
    const u = await api('/contacts', { method: 'POST', body: { userId, nickname } });
    toast(`${u.name} added to contacts`, 'You can now chat', { html: avatar(u, 34), onClick: () => { ctx.setView('chats'); ctx.openChat(u.conversationId); } });
    await ctx.loadConversations();
    load();
    $('#contact-search').dispatchEvent(new Event('input'));
    return u;
  }

  $('#view-contacts').addEventListener('click', async (e) => {
    const m = e.target.closest('[data-msg]');
    if (m) { ctx.setView('chats'); return ctx.openChat(Number(m.dataset.msg)); }
    const a = e.target.closest('[data-add]');
    if (a) return add(Number(a.dataset.add));
    const ed = e.target.closest('[data-edit]');
    if (ed) {
      const u = contacts.find((c) => c.id === Number(ed.dataset.edit));
      openModal(`
        <div class="modal-head">${avatar(u, 72)}<h3>${esc(u.name)}</h3><small class="muted">@${esc(u.username)} ${u.about ? '· ' + esc(u.about) : ''}</small></div>
        <label>Nickname<input id="ct-nick" maxlength="40" value="${esc(u.nickname || '')}" placeholder="${esc(u.name)}" /></label>
        <div class="modal-actions" style="justify-content:space-between">
          <button class="btn danger" id="ct-del">Remove contact</button>
          <div style="display:flex;gap:8px"><button class="btn ghost" data-close>Cancel</button><button class="btn primary" id="ct-save">Save</button></div>
        </div>`, (el) => {
        $('#ct-save', el).onclick = async () => { await api(`/contacts/${u.id}`, { method: 'PUT', body: { nickname: $('#ct-nick', el).value.trim() } }); closeModal(); load(); };
        $('#ct-del', el).onclick = async () => { await api(`/contacts/${u.id}`, { method: 'DELETE' }); closeModal(); toast('Contact removed', 'Your chat history is kept'); load(); };
      });
    }
  });

  $('#btn-add-contact').onclick = () => openModal(`
    <h3>Add contact</h3>
    <label>Username, phone number or email<input id="ac-id" placeholder="@diya · +91 98765 00001 · diya@kiddag.dev" /></label>
    <label>Nickname <small class="muted">(optional)</small><input id="ac-nick" maxlength="40" placeholder="How you'll see them" /></label>
    <p class="form-error" id="ac-err"></p>
    <div class="modal-actions"><button class="btn ghost" data-close>Cancel</button><button class="btn primary" id="ac-go">Add contact</button></div>`, (el) => {
    $('#ac-id', el).focus();
    $('#ac-go', el).onclick = async () => {
      try {
        const u = await api('/contacts', { method: 'POST', body: { identifier: $('#ac-id', el).value.replace(/^@/, ''), nickname: $('#ac-nick', el).value.trim() } });
        closeModal();
        await ctx.loadConversations();
        load();
        ctx.setView('chats'); ctx.openChat(u.conversationId);
      } catch (err) { $('#ac-err', el).textContent = err.message; }
    };
  });

  // invite links: /#add/<username>
  ctx.handleInvite = async (username) => {
    try {
      const u = await api(`/invite/${encodeURIComponent(username)}`);
      if (u.id === state.me.id) return toast("That's your own invite link 🙂");
      openModal(`
        <div class="modal-head">${avatar(u, 84)}<h3>${esc(u.name)}</h3><small class="muted">@${esc(u.username)}${u.city ? ' · ' + esc(u.city) : ''}</small><p class="muted" style="margin:0">${esc(u.about || '')}</p></div>
        <div class="modal-actions">${u.isContact ? '<button class="btn ghost" data-close>Close</button>' : '<button class="btn ghost" data-close>Not now</button>'}
        <button class="btn primary" id="inv-go">${u.isContact ? 'Message' : 'Add contact & chat'}</button></div>`, (el) => {
        $('#inv-go', el).onclick = async () => {
          const res = u.isContact ? u : await add(u.id);
          closeModal(); ctx.setView('chats'); ctx.openChat(res.conversationId);
        };
      });
    } catch (e) { toast('Invite link not valid', e.message, { error: true }); }
  };

  ctx.onShow.contacts = load;
}
