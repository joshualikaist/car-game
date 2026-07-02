// Phone controller: virtual joystick (steer) + gas/brake/nitro/drift buttons.
// Connects to the same server as the game and joins the room from ?room=.
(() => {
  'use strict';

  const state = { steer: 0, throttle: 0, brake: 0, nitro: false, handbrake: false, respawn: false };
  let ws = null, joined = false, room = null;

  const $ = (id) => document.getElementById(id);
  const joinScreen = $('join');
  const pad = $('pad');
  const roomInput = $('room-input');

  // --- URL param ---
  const params = new URLSearchParams(location.search);
  const urlRoom = (params.get('room') || '').toUpperCase();
  const lastRoom = localStorage.getItem('phantomRushLastRoom');
  if (urlRoom) roomInput.value = urlRoom;
  else if (lastRoom) roomInput.value = lastRoom;

  // --- WebSocket (resilient: keeps retrying until the game room is up, and
  //     survives game refreshes so you only pair once) ---
  let retryTimer = null;
  function scheduleRejoin() {
    clearTimeout(retryTimer);
    retryTimer = setTimeout(() => {
      if (ws && ws.readyState === 1 && !joined) ws.send(JSON.stringify({ type: 'join', room }));
    }, 1500);
  }
  function connect(code) {
    room = code.toUpperCase();
    localStorage.setItem('phantomRushLastRoom', room);
    setStatus(`방 ${room} 연결 중…`);
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    ws = new WebSocket(`${proto}://${location.host}`);
    ws.onopen = () => ws.send(JSON.stringify({ type: 'join', room }));
    ws.onmessage = (ev) => {
      let msg; try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.type === 'joined' || msg.type === 'host-rejoined') {
        joined = true; setConn(true); showPad();
      } else if (msg.type === 'join-failed') {
        joined = false; setConn(false);
        setStatus(`방 ${room} 대기 중… PC 게임 화면이 켜져 있고 방 코드가 같은지 확인하세요.`);
        scheduleRejoin(); // keep trying — the game may not be hosting yet
      } else if (msg.type === 'host-left') {
        joined = false; setConn(false);
        setStatus('게임 재접속 대기 중…'); // stay on the pad, auto-recover
        scheduleRejoin();
      } else if (msg.type === 'rumble') {
        vibrate(msg.ms || 100);
      }
    };
    ws.onclose = () => {
      joined = false; setConn(false);
      clearTimeout(retryTimer);
      setTimeout(() => { if (room) connect(room); }, 1500);
    };
    ws.onerror = () => ws.close();
  }

  function setStatus(t) { $('join-status').textContent = t; }
  function setConn(ok) {
    const dot = $('conn-dot'), txt = $('conn-text');
    if (dot) { dot.style.background = ok ? 'var(--green)' : '#ff4b4b'; dot.style.boxShadow = `0 0 10px ${ok ? 'var(--green)' : '#ff4b4b'}`; }
    if (txt) txt.textContent = ok ? '연결됨' : '재접속 대기…';
  }
  function showPad() {
    joinScreen.classList.add('hidden');
    pad.classList.remove('hidden');
    requestFullscreenSafe();
  }
  function showJoin() {
    pad.classList.add('hidden');
    joinScreen.classList.remove('hidden');
  }

  $('join-btn').addEventListener('click', () => {
    const code = roomInput.value.trim();
    if (code.length >= 3) connect(code);
    else setStatus('4자리 방 코드를 입력하세요.');
  });
  roomInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') $('join-btn').click(); });

  // auto-connect from the QR param, or the last room used
  if (urlRoom) connect(urlRoom);
  else if (lastRoom) connect(lastRoom);

  // --- send loop (40 Hz) ---
  setInterval(() => {
    if (ws && ws.readyState === 1 && joined) {
      ws.send(JSON.stringify({ type: 'input', data: { ...state } }));
      state.respawn = false;
    }
  }, 25);

  // --- joystick ---
  const zone = $('stick-zone');
  const base = $('stick-base');
  const knob = $('stick-knob');
  let stickId = null, baseCx = 0, baseCy = 0, radius = 60;

  function recenterKnob() { knob.style.transform = 'translate(-50%, -50%)'; }

  zone.addEventListener('pointerdown', (e) => {
    if (stickId !== null) return;
    stickId = e.pointerId;
    zone.setPointerCapture(e.pointerId);
    const r = base.getBoundingClientRect();
    baseCx = r.left + r.width / 2;
    baseCy = r.top + r.height / 2;
    radius = r.width / 2;
    moveStick(e.clientX, e.clientY);
  });
  zone.addEventListener('pointermove', (e) => {
    if (e.pointerId !== stickId) return;
    moveStick(e.clientX, e.clientY);
  });
  const endStick = (e) => {
    if (e.pointerId !== stickId) return;
    stickId = null;
    state.steer = 0;
    recenterKnob();
  };
  zone.addEventListener('pointerup', endStick);
  zone.addEventListener('pointercancel', endStick);

  function moveStick(x, y) {
    let dx = x - baseCx;
    let dy = y - baseCy;
    const dist = Math.hypot(dx, dy);
    const max = radius;
    if (dist > max) { dx = (dx / dist) * max; dy = (dy / dist) * max; }
    knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
    let s = dx / max; // -1..1
    if (Math.abs(s) < 0.07) s = 0;      // deadzone
    state.steer = Math.max(-1, Math.min(1, s));
  }

  // --- buttons (multi-touch via pointer capture) ---
  function bindButton(el, onDown, onUp) {
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      el.classList.add('pressed');
      onDown();
    });
    const up = (e) => { el.releasePointerCapture?.(e.pointerId); el.classList.remove('pressed'); onUp(); };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  }

  bindButton($('btn-gas'), () => state.throttle = 1, () => state.throttle = 0);
  bindButton($('btn-brake'), () => state.brake = 1, () => state.brake = 0);
  bindButton($('btn-drift'), () => state.handbrake = true, () => state.handbrake = false);
  bindButton($('btn-nitro'), () => { state.nitro = true; vibrate(30); }, () => state.nitro = false);
  $('respawn-btn').addEventListener('click', () => { state.respawn = true; vibrate(40); });

  // --- misc ---
  function vibrate(ms) { try { navigator.vibrate && navigator.vibrate(ms); } catch {} }
  function requestFullscreenSafe() {
    const el = document.documentElement;
    try { el.requestFullscreen && el.requestFullscreen({ navigationUI: 'hide' }); } catch {}
    try { screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape').catch(() => {}); } catch {}
  }

  // block page scroll / zoom gestures
  ['touchmove', 'gesturestart', 'dblclick'].forEach((ev) =>
    document.addEventListener(ev, (e) => e.preventDefault(), { passive: false }));
})();
