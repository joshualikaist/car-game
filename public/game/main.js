import * as THREE from 'three';
import { TRACKS, getTrackById } from './tracks.js';
import { CARS, getCarById } from './cars.js';
import { buildTrack } from './track.js';
import { Car } from './car.js';
import { InputManager } from './input.js';
import { Effects } from './effects.js';
import { Hud } from './hud.js';
import { EffectComposer } from '/vendor/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from '/vendor/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from '/vendor/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from '/vendor/jsm/postprocessing/OutputPass.js';

// ---------------------------------------------------------------------------
// Renderer / scene / camera
// ---------------------------------------------------------------------------
const canvas = document.getElementById('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.5, 6000);
camera.position.set(0, 8, -14);

// gradient sky (ignores fog so the horizon keeps its color)
const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false,
  uniforms: { top: { value: new THREE.Color() }, bottom: { value: new THREE.Color() } },
  vertexShader: `varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
  fragmentShader: `varying vec3 vP; uniform vec3 top; uniform vec3 bottom;
    void main(){ float h = clamp(normalize(vP).y*0.5+0.5,0.0,1.0); gl_FragColor = vec4(mix(bottom, top, pow(h,0.8)),1.0);}`,
});
scene.add(new THREE.Mesh(new THREE.SphereGeometry(3000, 32, 16), skyMat));
skyMat.uniforms.top.value.setHex(0x0a0a2a);
skyMat.uniforms.bottom.value.setHex(0x2a1a4a);

// star field (night themes fade it in, day themes fade it out)
const stars = (() => {
  const count = 650;
  const p = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const y = 0.12 + Math.random() * 0.86;            // upper dome only
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    p[i * 3] = Math.cos(a) * r * 2600;
    p[i * 3 + 1] = y * 2600;
    p[i * 3 + 2] = Math.sin(a) * r * 2600;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  const m = new THREE.PointsMaterial({
    color: 0xcfe0ff, size: 2.2, sizeAttenuation: false,
    transparent: true, opacity: 0.9, fog: false,
    blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const pts = new THREE.Points(g, m);
  pts.renderOrder = -1;
  scene.add(pts);
  return pts;
})();

const hemi = new THREE.HemisphereLight(0xffffff, 0x333344, 0.85);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffffff, 1.4);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 220;
sun.shadow.camera.left = -45; sun.shadow.camera.right = 45;
sun.shadow.camera.top = 45; sun.shadow.camera.bottom = -45;
sun.shadow.bias = -0.0003;
sun.shadow.normalBias = 0.02;
scene.add(sun);
scene.add(sun.target);

// cool rim/fill light from the opposite side of the sun — gives the car paint
// a second specular edge so it reads against dark tracks
const rim = new THREE.DirectionalLight(0x7a9bff, 0.55);
rim.position.set(-60, 35, -80);
scene.add(rim);
scene.add(rim.target);

// ---------------------------------------------------------------------------
// Post-processing: bloom for the neon (moderate res to stay at 60fps)
// ---------------------------------------------------------------------------
const composer = new EffectComposer(renderer);
composer.setPixelRatio(Math.min(devicePixelRatio, 2));
composer.setSize(innerWidth, innerHeight);
const renderPass = new RenderPass(scene, camera);
const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(innerWidth * 0.5, innerHeight * 0.5), 0.7, 0.45, 0.72);
const outputPass = new OutputPass();
composer.addPass(renderPass);
composer.addPass(bloomPass);
composer.addPass(outputPass);
bloomPass.setSize(innerWidth * 0.5, innerHeight * 0.5);

// ---------------------------------------------------------------------------
// Environment map: a tiny themed "light studio" (gradient dome + neon panels)
// run through PMREM so the car clearcoat / wet asphalt get real reflections.
// ---------------------------------------------------------------------------
const pmrem = new THREE.PMREMGenerator(renderer);
let envRT = null;
function applyEnvironment(theme) {
  const envScene = new THREE.Scene();
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(40, 24, 12),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      uniforms: {
        top: { value: new THREE.Color(theme.skyTop).multiplyScalar(1.15) },
        bottom: { value: new THREE.Color(theme.skyBottom).multiplyScalar(1.15) },
      },
      vertexShader: skyMat.vertexShader,
      fragmentShader: skyMat.fragmentShader,
    }));
  envScene.add(dome);
  const panel = (color, intensity, w, h, x, y, z, ry, rx = 0) => {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity) }));
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, ry, 0);
    envScene.add(mesh);
  };
  // key highlight overhead + two neon accent strips + warm kicker
  panel(theme.sun, 2.4, 14, 5, 0, 16, -10, 0, Math.PI / 2.6);
  panel(theme.accent, 1.8, 24, 2.2, -16, 5, 0, Math.PI / 2);
  panel(theme.accent, 1.3, 24, 1.6, 16, 5, 0, -Math.PI / 2);
  panel(theme.skyBottom, 1.2, 18, 3, 0, 7, 18, Math.PI);
  const rt = pmrem.fromScene(envScene, 0.18);
  if (envRT) envRT.dispose();
  envRT = rt;
  scene.environment = rt.texture;
  envScene.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) o.material.dispose();
  });
}

const car = new Car(scene);
car.mesh.visible = false;
const effects = new Effects(scene);
const hud = new Hud();
const input = new InputManager();

// ---------------------------------------------------------------------------
// Pairing UI (QR + room code + controller status)
// ---------------------------------------------------------------------------
input.on('hosted', (msg) => {
  document.getElementById('room-code').textContent = msg.room;
  const link = document.getElementById('ctrl-link');
  link.href = msg.controllerUrl;
  link.textContent = msg.controllerUrl;
  const qrEl = document.getElementById('qr');
  qrEl.innerHTML = '';
  if (window.QRCode) {
    new window.QRCode(qrEl, {
      text: msg.controllerUrl, width: 180, height: 180,
      colorDark: '#0a0a12', colorLight: '#ffffff',
      correctLevel: window.QRCode.CorrectLevel.M,
    });
  }
});
input.on('controller', (connected) => {
  hud.setControllerStatus(connected);
  if (connected && state === 'menu') hud.message('Controller ready 📱', 1500);
});
input.on('start', () => { if (state === 'menu') startRace(selectedTrackId); });

// ---------------------------------------------------------------------------
// Game state
// ---------------------------------------------------------------------------
let state = 'menu';           // menu | countdown | racing | finished
let track = null;
let selectedTrackId = TRACKS[0].id;
let selectedCarId = localStorage.getItem('phantomRushCar') || CARS[0].id;
let playerName = localStorage.getItem('phantomRushName') || '';
let nitroGain = 1;             // per-car drift->nitro charge multiplier
let lastStateSent = 0;         // throttle race-state reports
let nitro = 0;                 // 0..1
let sessionDrift = 0;
let lapsDone = 0;
let totalLaps = 3;
let lapStart = 0;
let raceStart = 0;
let bestLap = Infinity;
let prevT = 0;
let passedHalf = false;
let countdownEnd = 0;
let fov = 62;
const clock = new THREE.Clock();

function bestLapKey(id) { return `bestLap:${id}`; }

function loadTrack(def) {
  if (track) track.dispose();
  track = buildTrack(scene, def);
  totalLaps = def.laps;
  // theme
  const th = def.theme;
  scene.fog = new THREE.Fog(th.fog, th.fogNear, th.fogFar);
  skyMat.uniforms.top.value.setHex(th.skyTop);
  skyMat.uniforms.bottom.value.setHex(th.skyBottom);
  hemi.color.setHex(th.hemiColor ?? th.skyTop); hemi.groundColor.setHex(th.ground);
  hemi.intensity = th.hemiIntensity ?? 0.85;
  sun.color.setHex(th.sun);
  sun.intensity = th.sunIntensity ?? 1.4;
  const d = th.sunDir;
  sun.position.set(d[0] * 100, d[1] * 100, d[2] * 100);
  // mood: rim light color, exposure, star visibility and bloom per theme
  rim.color.setHex(th.rim ?? th.accent);
  rim.intensity = th.rimIntensity ?? 0.55;
  renderer.toneMappingExposure = th.exposure ?? 1.12;
  stars.material.opacity = th.stars ?? 0.9;
  const bl = th.bloom || {};
  bloomPass.strength = bl.strength ?? 0.7;
  bloomPass.radius = bl.radius ?? 0.45;
  bloomPass.threshold = bl.threshold ?? 0.72;
  applyEnvironment(th);
  effects.clear();
  const stored = parseFloat(localStorage.getItem(bestLapKey(def.id)));
  bestLap = isFinite(stored) ? stored : Infinity;
}

function startRace(id) {
  selectedTrackId = id;
  const def = getTrackById(id);
  const carSpec = getCarById(selectedCarId);
  car.applySpec(carSpec);
  nitroGain = carSpec.nitroGain || 1;
  loadTrack(def);
  car.reset(track.startPosition, track.startYaw);
  track.resetProgress(0);
  car.mesh.visible = true;
  nitro = 0; sessionDrift = 0; lapsDone = 0; prevT = 0; passedHalf = false;
  document.getElementById('menu').classList.add('hidden');
  document.getElementById('finish').classList.add('hidden');
  hud.setLap(1, totalLaps);
  state = 'countdown';
  countdownEnd = performance.now() + 3600;
  // snap camera behind the car
  placeCameraBehind(true);
}

function backToMenu() {
  state = 'menu';
  car.mesh.visible = false;
  document.getElementById('menu').classList.remove('hidden');
  document.getElementById('finish').classList.add('hidden');
  hud.clearMessage();
  hud.hideStandings();
  renderLeaderboard();
}

let raceTotal = 0;
function finishRace() {
  state = 'finished';
  const total = performance.now() - raceStart;
  raceTotal = total;
  document.getElementById('finish-track').textContent = getTrackById(selectedTrackId).name;
  document.getElementById('finish-total').textContent = fmt(total);
  document.getElementById('finish-best').textContent = fmt(bestLap);
  document.getElementById('finish-drift').textContent = Math.round(sessionDrift).toLocaleString();
  document.getElementById('finish').classList.remove('hidden');
  input.rumble(400);
}

function fmt(ms) {
  if (!isFinite(ms)) return '--:--.--';
  const m = Math.floor(ms / 60000), s = Math.floor((ms % 60000) / 1000), cs = Math.floor((ms % 1000) / 10);
  return `${m}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

// ---------------------------------------------------------------------------
// Camera
// ---------------------------------------------------------------------------
const camTarget = new THREE.Vector3();
function placeCameraBehind(snap = false) {
  const fwd = new THREE.Vector3(Math.sin(car.yaw), 0, Math.cos(car.yaw));
  const desired = new THREE.Vector3().copy(car.pos)
    .addScaledVector(fwd, -11).add(new THREE.Vector3(0, 5.2, 0));
  if (snap) camera.position.copy(desired);
  else camera.position.lerp(desired, 0.12);
  camTarget.copy(car.pos).addScaledVector(fwd, 7).add(new THREE.Vector3(0, 1.2, 0));
  camera.lookAt(camTarget);
}

// ---------------------------------------------------------------------------
// Main loop
// ---------------------------------------------------------------------------
function tick() {
  requestAnimationFrame(tick);
  const dt = Math.min(clock.getDelta(), 0.05);
  const now = performance.now();

  if (state === 'countdown') {
    const remain = countdownEnd - now;
    if (remain > 600) hud.message(String(Math.ceil((remain - 600) / 1000)), 0);
    else if (remain > 0) hud.message('GO!', 0);
    else {
      state = 'racing';
      hud.clearMessage();
      raceStart = now; lapStart = now;
    }
  }

  if (state === 'racing' || state === 'finished' || state === 'countdown') {
    if (input.consumeRespawn() && track) respawn();

    const raw = input.getInput();
    const frozen = state !== 'racing';
    // nitro logic
    const wantBoost = raw.nitro && nitro > 0.03 && !frozen;
    const boosting = wantBoost;
    const cmd = {
      steer: frozen ? 0 : raw.steer,
      throttle: frozen ? 0 : raw.throttle,
      brake: frozen ? (state === 'countdown' ? 0 : raw.brake) : raw.brake,
      handbrake: !frozen && raw.handbrake,
      boosting,
    };
    const tel = car.update(dt, cmd, track);

    // charge / consume nitro
    if (state === 'racing') {
      if (tel.drifting) nitro = Math.min(1, nitro + tel.driftAmount * 0.55 * nitroGain * dt);
      else if (!boosting) nitro = Math.min(1, nitro + Math.min(1, tel.speedKmh / 310) * 0.05 * dt); // slow charge at speed
      if (boosting) nitro = Math.max(0, nitro - 0.34 * dt);
      // drift scoring
      if (tel.drifting) {
        const pts = tel.speedKmh * tel.driftAmount * dt * 2.2;
        sessionDrift += pts;
        hud.setDrift(sessionDrift, true);
      } else {
        hud.setDrift(sessionDrift, false);
      }
      updateLaps(tel, now);
    }

    effects.update(dt, car, tel, boosting);

    // camera + fov feel
    placeCameraBehind(false);
    const speedNorm = Math.min(1, tel.speedKmh / 310);
    const targetFov = 60 + speedNorm * 16 + (boosting ? 10 : 0);
    fov += (targetFov - fov) * Math.min(1, dt * 4);
    if (boosting || tel.crashed) {
      camera.position.x += (Math.random() - 0.5) * (tel.crashed ? 0.6 : 0.25);
      camera.position.y += (Math.random() - 0.5) * (tel.crashed ? 0.6 : 0.25);
    }
    camera.fov = fov; camera.updateProjectionMatrix();
    if (tel.crashed) input.rumble(120);

    // shadow follows the car
    sun.target.position.copy(car.pos);
    sun.position.copy(car.pos).add(new THREE.Vector3(40, 90, 30));

    // HUD
    hud.setSpeed(tel.speedKmh);
    hud.setNitro(nitro, boosting, nitro >= 0.999);
    if (state === 'racing') hud.setTimes(now - lapStart, bestLap);
    hud.setSpeedLines(boosting ? 0.85 : speedNorm * 0.5);

    // multiplayer: report progress for the live standings (2 Hz)
    if ((state === 'racing' || state === 'finished') && now - lastStateSent > 500) {
      lastStateSent = now;
      input.sendRaceState({
        name: playerName || 'RACER',
        trackId: selectedTrackId,
        lap: Math.min(lapsDone + 1, totalLaps),
        progress: lapsDone + (tel.info ? tel.info.t : 0),
        bestLap: isFinite(bestLap) ? Math.round(bestLap) : null,
        speed: tel.speedKmh,
        finished: state === 'finished',
        totalTime: state === 'finished' ? Math.round(raceTotal) : null,
      });
    }
  }

  composer.render();
}

function updateLaps(tel, now) {
  if (!tel.info) return;
  const t = tel.info.t;
  if (t > 0.5) passedHalf = true;
  const delta = t - prevT;
  // forward wrap: t jumps from ~1 back to ~0
  if (delta < -0.5 && passedHalf) {
    const lapTime = now - lapStart;
    if (lapTime < bestLap) {
      bestLap = lapTime;
      localStorage.setItem(bestLapKey(selectedTrackId), String(bestLap));
      input.sendLapRecord(selectedTrackId, playerName || 'RACER', Math.round(lapTime));
    }
    lapsDone++;
    lapStart = now;
    passedHalf = false;
    if (lapsDone >= totalLaps) {
      hud.setLap(totalLaps, totalLaps);
      finishRace();
    } else {
      hud.setLap(lapsDone + 1, totalLaps);
      hud.message(`LAP ${lapsDone + 1}`, 1200);
    }
  }
  prevT = t;
}

function respawn() {
  const info = track.nearest(car.pos);
  const yaw = Math.atan2(info.tangent.x, info.tangent.z);
  car.reset(new THREE.Vector3(info.point.x, 0, info.point.z), yaw);
}

// ---------------------------------------------------------------------------
// Menu build + wiring (tracks, cars, name, server leaderboard)
// ---------------------------------------------------------------------------
/*
function buildMenu() {
  const list = document.getElementById('track-list');
  list.innerHTML = '';
  TRACKS.forEach((t) => {
    const best = parseFloat(localStorage.getItem(bestLapKey(t.id)));
    const card = document.createElement('button');
    card.className = 'track-card';
    card.innerHTML = `
      <span class="tc-name">${t.name}</span>
      <span class="tc-meta">${t.laps} laps · best ${isFinite(best) ? fmt(best) : '—'}</span>`;
    card.style.setProperty('--accent', '#' + t.theme.accent.toString(16).padStart(6, '0'));
    card.addEventListener('click', () => startRace(t.id));
    card.addEventListener('mouseenter', () => { selectedTrackId = t.id; renderLeaderboard(); });
    list.appendChild(card);
  });
}

function buildCarMenu() {
  const list = document.getElementById('car-list');
  list.innerHTML = '';
  CARS.forEach((c) => {
    const card = document.createElement('button');
    card.className = 'car-card' + (c.id === selectedCarId ? ' selected' : '');
    const bars = (n) => '▮'.repeat(n) + '<span class="dim">' + '▮'.repeat(5 - n) + '</span>';
    card.innerHTML = `
      <span class="cc-swatch"></span>
      <span class="cc-body">
        <span class="cc-name">${c.name}</span>
        <span class="cc-tag">${c.tagline}</span>
        <span class="cc-stats">
          <span>속도 ${bars(c.stats.speed)}</span><span>가속 ${bars(c.stats.accel)}</span>
          <span>그립 ${bars(c.stats.grip)}</span><span>니트로 ${bars(c.stats.nitro)}</span>
        </span>
      </span>`;
    card.style.setProperty('--car-color', '#' + c.color.toString(16).padStart(6, '0'));
    card.style.setProperty('--car-glow', '#' + c.glow.toString(16).padStart(6, '0'));
    card.addEventListener('click', () => {
      selectedCarId = c.id;
      localStorage.setItem('phantomRushCar', c.id);
      list.querySelectorAll('.car-card').forEach((el) => el.classList.remove('selected'));
      card.classList.add('selected');
    });
    list.appendChild(card);
  });
}

renderLeaderboard = function () {
  const board = input.leaderboard || {};
  const records = board[selectedTrackId] || [];
  document.getElementById('lb-track-name').textContent =
    '— ' + getTrackById(selectedTrackId).name;
  const ol = document.getElementById('lb-list');
  if (!records.length) {
    ol.innerHTML = '<li class="lb-empty">아직 기록이 없어요 — 첫 기록의 주인공이 되세요!</li>';
    return;
  }
  ol.innerHTML = records.slice(0, 5).map((r, i) =>
    `<li><span class="lb-rank">${['🥇', '🥈', '🥉'][i] || (i + 1)}</span>` +
    `<span class="lb-name">${String(r.name).replace(/[<>&]/g, '')}</span>` +
    `<span class="lb-time mono">${fmt(r.ms)}</span></li>`).join('');
}

*/

function setMenuView(name) {
  document.querySelectorAll('.menu-view').forEach((view) => {
    view.classList.toggle('active', view.dataset.view === name);
  });
  if (name === 'records') renderLeaderboard();
}

function updateQuickRaceMeta() {
  const meta = document.getElementById('quick-race-meta');
  if (!meta) return;
  meta.textContent = `${getTrackById(selectedTrackId).name} / ${getCarById(selectedCarId).name}`;
}

function selectTrack(id) {
  selectedTrackId = id;
  document.querySelectorAll('.track-card').forEach((el) => {
    el.classList.toggle('selected', el.dataset.trackId === id);
  });
  renderLeaderboard();
  updateQuickRaceMeta();
}

function buildMenu() {
  const list = document.getElementById('track-list');
  list.innerHTML = '';
  TRACKS.forEach((trackDef) => {
    const best = parseFloat(localStorage.getItem(bestLapKey(trackDef.id)));
    const card = document.createElement('button');
    card.className = 'track-card' + (trackDef.id === selectedTrackId ? ' selected' : '');
    card.dataset.trackId = trackDef.id;
    card.innerHTML = `
      <span class="tc-name">${trackDef.name}</span>
      <span class="tc-best">${isFinite(best) ? fmt(best) : 'NO RECORD'}</span>
      <span class="tc-meta">${trackDef.laps} laps</span>`;
    card.style.setProperty('--accent', '#' + trackDef.theme.accent.toString(16).padStart(6, '0'));
    card.addEventListener('click', () => selectTrack(trackDef.id));
    card.addEventListener('dblclick', () => startRace(trackDef.id));
    card.addEventListener('mouseenter', () => selectTrack(trackDef.id));
    list.appendChild(card);
  });
  updateQuickRaceMeta();
}

function buildCarMenu() {
  const list = document.getElementById('car-list');
  list.innerHTML = '';
  CARS.forEach((carDef) => {
    const card = document.createElement('button');
    card.className = 'car-card' + (carDef.id === selectedCarId ? ' selected' : '');
    const bars = (value) =>
      '<span class="stat-bars">' +
      Array.from({ length: 5 }, (_, i) => `<i class="${i < value ? 'on' : ''}"></i>`).join('') +
      '</span>';
    card.innerHTML = `
      <span class="cc-swatch"></span>
      <span class="cc-body">
        <span class="cc-name">${carDef.name}</span>
        <span class="cc-tag">${carDef.tagline}</span>
        <span class="cc-stats">
          <span class="stat-row"><b>SPD</b>${bars(carDef.stats.speed)}</span>
          <span class="stat-row"><b>ACC</b>${bars(carDef.stats.accel)}</span>
          <span class="stat-row"><b>GRIP</b>${bars(carDef.stats.grip)}</span>
          <span class="stat-row"><b>NITRO</b>${bars(carDef.stats.nitro)}</span>
        </span>
      </span>`;
    card.style.setProperty('--car-color', '#' + carDef.color.toString(16).padStart(6, '0'));
    card.style.setProperty('--car-glow', '#' + carDef.glow.toString(16).padStart(6, '0'));
    card.addEventListener('click', () => {
      selectedCarId = carDef.id;
      localStorage.setItem('phantomRushCar', carDef.id);
      list.querySelectorAll('.car-card').forEach((el) => el.classList.remove('selected'));
      card.classList.add('selected');
      updateQuickRaceMeta();
    });
    list.appendChild(card);
  });
}

function renderLeaderboardBroken() {
  const board = input.leaderboard || {};
  const records = board[selectedTrackId] || [];
  document.getElementById('lb-track-name').textContent = `- ${getTrackById(selectedTrackId).name}`;
  const ol = document.getElementById('lb-list');
  if (!records.length) {
    ol.innerHTML = '<li class="lb-empty">아직 기록이 없습니다. 첫 기록을 세워보세요.</li>';
    return;
  }
  ol.innerHTML = records.slice(0, 5).map((record, index) =>
    `<li><span class="lb-rank">${index + 1}</span>` +
    `<span class="lb-name">${String(record.name).replace(/[<>&]/g, '')}</span>` +
    `<span class="lb-time mono">${fmt(record.ms)}</span></li>`).join('');
}

function renderLeaderboard() {
  const board = input.leaderboard || {};
  const records = board[selectedTrackId] || [];
  document.getElementById('lb-track-name').textContent = `- ${getTrackById(selectedTrackId).name}`;
  const ol = document.getElementById('lb-list');
  if (!records.length) {
    ol.innerHTML = '<li class="lb-empty">No records yet. Set the first lap.</li>';
    return;
  }
  ol.innerHTML = records.slice(0, 5).map((record, index) =>
    `<li><span class="lb-rank">${index + 1}</span>` +
    `<span class="lb-name">${String(record.name).replace(/[<>&]/g, '')}</span>` +
    `<span class="lb-time mono">${fmt(record.ms)}</span></li>`).join('');
};

// player name (used in standings + server records)
const nameInput = document.getElementById('player-name');
nameInput.value = playerName;
nameInput.addEventListener('input', () => {
  playerName = nameInput.value.trim().slice(0, 16);
  localStorage.setItem('phantomRushName', playerName);
});

// live standings from the server (only meaningful vs. other players)
input.on('standings', (players, trackId) => {
  if (trackId !== selectedTrackId) return;
  if (state === 'racing' || state === 'finished' || state === 'countdown') {
    hud.setStandings(players, playerName || 'RACER');
  }
});
input.on('leaderboard', () => { if (state === 'menu') renderLeaderboard(); });

buildMenu();
buildCarMenu();
renderLeaderboard();
updateQuickRaceMeta();

document.querySelectorAll('[data-menu-target]').forEach((button) => {
  button.addEventListener('click', () => setMenuView(button.dataset.menuTarget));
});

document.getElementById('btn-quick-race').addEventListener('click', () => startRace(selectedTrackId));
document.getElementById('btn-start-selected').addEventListener('click', () => startRace(selectedTrackId));
document.getElementById('btn-restart').addEventListener('click', () => startRace(selectedTrackId));
document.getElementById('btn-menu').addEventListener('click', () => { backToMenu(); buildMenu(); setMenuView('home'); });
window.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && state === 'menu') startRace(selectedTrackId);
  if (e.key === 'Escape' && state !== 'menu') { backToMenu(); buildMenu(); setMenuView('home'); }
  else if (e.key === 'Escape') setMenuView('home');
});

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
  bloomPass.setSize(innerWidth * 0.5, innerHeight * 0.5); // keep bloom at half res
});

// environment for the menu backdrop (before any race starts)
applyEnvironment(TRACKS[0].theme);

tick();
