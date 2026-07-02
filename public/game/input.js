// Unified input: keyboard (for solo testing) + phone controller over WebSocket.
// The game registers as the WS "host"; the server hands back a room code and a
// controller URL (for the QR). Phone frames overwrite the controller channel;
// getInput() merges keyboard + controller so both work at once.

export class InputManager {
  constructor() {
    this.kb = { steer: 0, throttle: 0, brake: 0, handbrake: false, nitro: false };
    this.ctrl = { steer: 0, throttle: 0, brake: 0, handbrake: false, nitro: false };
    this.keys = new Set();
    this.ctrlConnected = false;
    this.lastCtrlTime = 0;
    this.room = null;
    this.controllerUrl = null;
    this.leaderboard = {};
    this._respawn = false;
    this._listeners = {};
    this._initKeyboard();
    this._initWS();
  }

  on(evt, cb) { (this._listeners[evt] ||= []).push(cb); return this; }
  _emit(evt, ...a) { (this._listeners[evt] || []).forEach((cb) => cb(...a)); }

  _initKeyboard() {
    const set = (e, down) => {
      // ignore keys while typing in a text field (e.g. the racer-name input)
      const tag = e.target && e.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      const k = e.key.toLowerCase();
      const tracked = ['arrowup', 'arrowdown', 'arrowleft', 'arrowright',
        'w', 'a', 's', 'd', ' ', 'shift', 'r', 'enter'];
      if (!tracked.includes(k)) return;
      if (k === ' ') e.preventDefault();
      if (down) this.keys.add(k); else this.keys.delete(k);
      if (k === 'r' && down) this._respawn = true;
      if (k === 'enter' && down) this._emit('start');
      this._recompute();
    };
    window.addEventListener('keydown', (e) => set(e, true));
    window.addEventListener('keyup', (e) => set(e, false));
    window.addEventListener('blur', () => { this.keys.clear(); this._recompute(); });
  }

  _recompute() {
    const k = this.keys;
    this.kb.throttle = (k.has('arrowup') || k.has('w')) ? 1 : 0;
    this.kb.brake = (k.has('arrowdown') || k.has('s')) ? 1 : 0;
    this.kb.steer = (k.has('arrowleft') || k.has('a') ? -1 : 0) +
                    (k.has('arrowright') || k.has('d') ? 1 : 0);
    this.kb.handbrake = k.has(' ');
    this.kb.nitro = k.has('shift');
  }

  _initWS() {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const connect = () => {
      const ws = new WebSocket(`${proto}://${location.host}`);
      this.ws = ws;
      ws.onopen = () => {
        const desired = localStorage.getItem('phantomRushRoom') ||
          localStorage.getItem('neonRushRoom') || undefined; // migrate old key
        ws.send(JSON.stringify({ type: 'host', room: desired }));
      };
      ws.onmessage = (ev) => {
        let msg; try { msg = JSON.parse(ev.data); } catch { return; }
        switch (msg.type) {
          case 'hosted':
            this.room = msg.room;
            this.controllerUrl = msg.controllerUrl;
            localStorage.setItem('phantomRushRoom', msg.room); // stable across refreshes
            this._emit('hosted', msg);
            break;
          case 'standings':
            this._emit('standings', msg.players, msg.trackId);
            break;
          case 'leaderboard':
            this.leaderboard = msg.board || {};
            this._emit('leaderboard', this.leaderboard);
            break;
          case 'controller-connected':
            this.ctrlConnected = true;
            this._emit('controller', true, msg.count);
            break;
          case 'controller-disconnected':
            this.ctrlConnected = (msg.count || 0) > 0;
            this._emit('controller', this.ctrlConnected, msg.count);
            break;
          case 'input':
            this.ctrl = { ...this.ctrl, ...msg.data };
            this.lastCtrlTime = performance.now();
            if (this.ctrl.respawn) { this._respawn = true; this.ctrl.respawn = false; }
            break;
        }
      };
      ws.onclose = () => { this.ctrlConnected = false; setTimeout(connect, 1500); };
      ws.onerror = () => ws.close();
    };
    connect();
  }

  rumble(ms) {
    if (this.ws && this.ws.readyState === 1) {
      this.ws.send(JSON.stringify({ type: 'rumble', ms }));
    }
  }

  // multiplayer: report live race progress (standings) and finished lap records
  sendRaceState(data) {
    if (this.ws && this.ws.readyState === 1) {
      this.ws.send(JSON.stringify({ type: 'race-state', data }));
    }
  }
  sendLapRecord(trackId, name, ms) {
    if (this.ws && this.ws.readyState === 1) {
      this.ws.send(JSON.stringify({ type: 'lap-record', data: { trackId, name, ms } }));
    }
  }

  consumeRespawn() { const r = this._respawn; this._respawn = false; return r; }

  getInput() {
    // controller frame is "fresh" for 500ms; otherwise fall back to keyboard
    const fresh = performance.now() - this.lastCtrlTime < 500;
    const c = fresh ? this.ctrl : { steer: 0, throttle: 0, brake: 0, handbrake: false, nitro: false };
    const k = this.kb;
    return {
      steer: Math.abs(c.steer) > 0.01 ? c.steer : k.steer,
      throttle: Math.max(c.throttle || 0, k.throttle),
      brake: Math.max(c.brake || 0, k.brake),
      handbrake: c.handbrake || k.handbrake,
      nitro: c.nitro || k.nitro,
    };
  }
}
