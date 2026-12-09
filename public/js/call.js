// 1:1 voice & video calls over WebRTC. Socket.io carries the signalling.
import { $, avatar, esc, toast, ringtone, fmtDur } from './ui.js';

const ICE = { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }] };

export function setupCalls(socket) {
  let call = null; // { id, peer, kind, pc, stream, pendingIce, role, timer, stopRing }
  const el = $('#call');

  function showCallUI(peer, kind, status) {
    el.className = `call${kind === 'video' ? ' video' : ''}`;
    $('#call-avatar').innerHTML = avatar(peer, 120);
    $('#call-name').textContent = peer.name;
    $('#call-status').textContent = status;
    $('#call-mute').classList.remove('off');
    $('#call-speaker').textContent = '🔈';
    $('#call-cam').classList.remove('off');
  }

  async function getMedia(kind) {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Calls need https or localhost');
    return navigator.mediaDevices.getUserMedia({ audio: true, video: kind === 'video' ? { width: 1280, height: 720, facingMode: 'user' } : false });
  }

  function makePeer() {
    const pc = new RTCPeerConnection(ICE);
    call.stream.getTracks().forEach((t) => pc.addTrack(t, call.stream));
    pc.onicecandidate = (e) => e.candidate && socket.emit('call:signal', { callId: call.id, data: { candidate: e.candidate } });
    pc.ontrack = (e) => {
      const [stream] = e.streams;
      if (call.kind === 'video') $('#remote-video').srcObject = stream;
      $('#remote-audio').srcObject = stream;
    };
    pc.onconnectionstatechange = () => {
      if (!call) return;
      if (pc.connectionState === 'connected') onConnected();
      if (['failed', 'disconnected'].includes(pc.connectionState)) $('#call-status').textContent = 'Reconnecting…';
    };
    call.pc = pc;
    return pc;
  }

  function onConnected() {
    if (call.timer) return;
    el.classList.add('connected');
    const start = Date.now();
    const tick = () => ($('#call-status').textContent = fmtDur((Date.now() - start) / 1000));
    tick();
    call.timer = setInterval(tick, 1000);
  }

  async function flushIce() {
    for (const c of call.pendingIce.splice(0)) await call.pc.addIceCandidate(c).catch(() => {});
  }

  function cleanup(message) {
    if (!call) return;
    call.stopRing?.();
    clearInterval(call.timer);
    call.stream?.getTracks().forEach((t) => t.stop());
    call.pc?.close();
    $('#remote-video').srcObject = null;
    $('#local-video').srcObject = null;
    $('#remote-audio').srcObject = null;
    el.classList.add('hidden');
    $('#incoming').classList.add('hidden');
    call = null;
    if (message) toast(message);
  }

  /* ---------- outgoing ---------- */
  async function start(conversation, kind) {
    if (call) return toast('You are already in a call');
    const peer = conversation.members.find((m) => m.id === conversation.otherUserId);
    let stream;
    try { stream = await getMedia(kind); } catch (e) { return toast('Could not access microphone/camera', e.message, { error: true }); }
    call = { peer, kind, stream, pendingIce: [], role: 'caller' };
    showCallUI(peer, kind, 'Calling…');
    if (kind === 'video') $('#local-video').srcObject = stream;
    socket.emit('call:invite', { conversationId: conversation.id, kind }, (res) => {
      if (!call) return;
      if (res.error) return cleanup(res.error);
      call.id = res.callId;
      $('#call-status').textContent = peer.online ? 'Ringing…' : 'Calling…';
      call.stopRing = ringtone();
    });
  }

  socket.on('call:accepted', async ({ callId }) => {
    if (!call || call.id !== callId) return;
    call.stopRing?.();
    $('#call-status').textContent = 'Connecting…';
    const pc = makePeer();
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    socket.emit('call:signal', { callId, data: { sdp: pc.localDescription } });
  });

  /* ---------- incoming ---------- */
  socket.on('call:incoming', ({ callId, kind, from }) => {
    if (call) return socket.emit('call:reject', { callId }); // busy
    call = { id: callId, peer: from, kind, pendingIce: [], role: 'callee', stopRing: ringtone() };
    $('#incoming-avatar').innerHTML = avatar(from, 46);
    $('#incoming-name').textContent = from.name;
    $('#incoming-kind').textContent = `Incoming ${kind === 'video' ? 'video' : 'voice'} call…`;
    $('#incoming').classList.remove('hidden');
  });

  $('#incoming-accept').onclick = async () => {
    if (!call) return;
    call.stopRing?.();
    $('#incoming').classList.add('hidden');
    try { call.stream = await getMedia(call.kind); } catch (e) {
      socket.emit('call:reject', { callId: call.id });
      return cleanup('Could not access microphone/camera');
    }
    showCallUI(call.peer, call.kind, 'Connecting…');
    if (call.kind === 'video') $('#local-video').srcObject = call.stream;
    makePeer();
    socket.emit('call:accept', { callId: call.id });
  };

  $('#incoming-reject').onclick = () => {
    if (!call) return;
    socket.emit('call:reject', { callId: call.id });
    cleanup();
  };

  /* ---------- signalling ---------- */
  socket.on('call:signal', async ({ callId, data }) => {
    if (!call || call.id !== callId || !call.pc) return;
    const pc = call.pc;
    if (data.sdp) {
      await pc.setRemoteDescription(data.sdp);
      if (data.sdp.type === 'offer') {
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        socket.emit('call:signal', { callId, data: { sdp: pc.localDescription } });
      }
      await flushIce();
    } else if (data.candidate) {
      if (pc.remoteDescription) await pc.addIceCandidate(data.candidate).catch(() => {});
      else call.pendingIce.push(data.candidate);
    }
  });

  socket.on('call:ended', ({ callId, reason }) => {
    if (!call || call.id !== callId) return;
    const msg = { rejected: `${call.peer.name} declined`, missed: call.role === 'caller' ? 'No answer' : `Missed call from ${call.peer.name}`, 'answered-elsewhere': null }[reason] ?? 'Call ended';
    cleanup(msg);
  });

  /* ---------- controls ---------- */
  $('#call-end').onclick = () => {
    if (!call) return;
    if (call.id) socket.emit('call:end', { callId: call.id });
    cleanup('Call ended');
  };
  $('#call-mute').onclick = (e) => {
    const t = call?.stream?.getAudioTracks()[0];
    if (!t) return;
    t.enabled = !t.enabled;
    e.currentTarget.classList.toggle('off', !t.enabled);
  };
  $('#call-cam').onclick = (e) => {
    const t = call?.stream?.getVideoTracks()[0];
    if (!t) return;
    t.enabled = !t.enabled;
    e.currentTarget.classList.toggle('off', !t.enabled);
  };

  // Speaker: cycle the call audio through the available output devices (speakers, headphones, earbuds…)
  let sinkIdx = 0;
  $('#call-speaker').onclick = async (e) => {
    const audio = $('#remote-audio');
    if (typeof audio.setSinkId !== 'function') {
      return toast('Switch the speaker from your device', "This browser doesn't let websites choose the audio output");
    }
    try {
      const outs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audiooutput');
      if (outs.length < 2) return toast('Only one speaker available', outs[0]?.label || 'Default output');
      sinkIdx = (sinkIdx + 1) % outs.length;
      await audio.setSinkId(outs[sinkIdx].deviceId);
      e.currentTarget.textContent = sinkIdx === 0 ? '🔈' : '🔊';
      toast('Audio output', outs[sinkIdx].label || `Output ${sinkIdx + 1}`);
    } catch (err) { toast('Could not switch speaker', err.message, { error: true }); }
  };

  return { start, get active() { return !!call; } };
}
