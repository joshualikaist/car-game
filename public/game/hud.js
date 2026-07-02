// HUD: thin wrapper over the DOM overlay elements. main.js pushes values here.

export function formatTime(ms) {
  if (ms == null || !isFinite(ms)) return "--:--.--";
  const m = Math.floor(ms / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const cs = Math.floor((ms % 1000) / 10);
  return `${m}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

export class Hud {
  constructor() {
    this.el = {
      speed: document.getElementById('speed-val'),
      lap: document.getElementById('lap-val'),
      cur: document.getElementById('cur-time'),
      best: document.getElementById('best-time'),
      nitroFill: document.getElementById('nitro-fill'),
      nitroWrap: document.getElementById('nitro-wrap'),
      drift: document.getElementById('drift-score'),
      message: document.getElementById('message'),
      speedlines: document.getElementById('speedlines'),
      pill: document.getElementById('ctrl-pill'),
      standings: document.getElementById('standings'),
      standingsList: document.getElementById('standings-list'),
    };
    this._driftHideAt = 0;
  }

  setSpeed(kmh) { this.el.speed.textContent = kmh; }

  setLap(cur, total) { this.el.lap.textContent = `${Math.min(cur, total)}/${total}`; }

  setTimes(curMs, bestMs) {
    this.el.cur.textContent = formatTime(curMs);
    this.el.best.textContent = formatTime(bestMs);
  }

  setNitro(frac, boosting, ready) {
    this.el.nitroFill.style.width = `${Math.round(frac * 100)}%`;
    this.el.nitroWrap.classList.toggle('active', boosting);
    this.el.nitroWrap.classList.toggle('ready', ready && !boosting);
  }

  setDrift(points, active) {
    if (active && points > 0) {
      this.el.drift.textContent = `DRIFT  +${Math.round(points)}`;
      this.el.drift.classList.add('show');
      this._driftHideAt = performance.now() + 900;
    } else if (performance.now() > this._driftHideAt) {
      this.el.drift.classList.remove('show');
    }
  }

  setSpeedLines(intensity) {
    this.el.speedlines.style.opacity = Math.min(0.9, intensity).toFixed(2);
  }

  setControllerStatus(connected) {
    this.el.pill.textContent = connected ? '📱 Controller connected' : '📱 No controller (keyboard OK)';
    this.el.pill.classList.toggle('ok', connected);
  }

  // Live multiplayer ranking. players: sorted [{name, lap, bestLap, finished}],
  // myName marks our own row. Hidden when racing alone.
  setStandings(players, myName) {
    const el = this.el.standings;
    if (!players || players.length < 2) { el.classList.add('hidden'); return; }
    el.classList.remove('hidden');
    this.el.standingsList.innerHTML = players.slice(0, 8).map((p) => {
      const me = p.name === myName ? ' me' : '';
      const status = p.finished ? '🏁' : `L${Math.max(1, p.lap)}`;
      const best = p.bestLap ? formatTime(p.bestLap) : '--:--.--';
      return `<li class="st-row${me}"><span class="st-name">${escapeHtml(p.name)}</span>` +
             `<span class="st-lap">${status}</span><span class="st-best mono">${best}</span></li>`;
    }).join('');
  }
  hideStandings() { this.el.standings.classList.add('hidden'); }

  message(text, ms = 1200) {
    const m = this.el.message;
    m.textContent = text;
    m.classList.add('show');
    if (ms > 0) {
      clearTimeout(this._msgT);
      this._msgT = setTimeout(() => m.classList.remove('show'), ms);
    }
  }
  clearMessage() { this.el.message.classList.remove('show'); }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (ch) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}
