// Builds a drivable course from a track definition:
//   - smooth closed road ribbon (Catmull-Rom) with procedural wet-look asphalt
//   - striped curbs, neon edge strips, glowing guardrail posts, start gantry
//   - themed roadside scenery (lit skyscrapers / palms / pines + distant forms)
//   - a sampler (nearest point / progress / signed lateral offset) used by physics
import * as THREE from 'three';
import { GLTFLoader } from '/vendor/jsm/loaders/GLTFLoader.js';

const UP = new THREE.Vector3(0, 1, 0);

// --- Real building models (Kenney City Kit Commercial, CC0) -------------------
// Loaded once and cached; clones share geometry with the cache, so track
// dispose() must skip them (handled via the sharedAssets flag).
const BUILDING_FILES = [
  ...'abcdefghijklmn'.split('').map((ch) => `building-${ch}`),
  ...'abcde'.split('').map((ch) => `building-skyscraper-${ch}`),
].map((n) => `/assets/buildings/${n}.glb`);
const SKYSCRAPER_START = 14; // lib[14..18] are the tall ones

let _buildingLib = null;
function loadBuildingLib() {
  if (_buildingLib) return _buildingLib;
  const loader = new GLTFLoader();
  _buildingLib = Promise.all(BUILDING_FILES.map((url) =>
    loader.loadAsync(url).then((g) => {
      g.scene.traverse((o) => {
        if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; }
      });
      return g.scene;
    }).catch(() => null)
  )).then((list) => list.filter(Boolean));
  return _buildingLib;
}

// Per-theme material variants (windows softly self-lit at night); cached at
// module level so they are shared across track reloads and never disposed.
const _buildingMats = new Map();
function themedBuildingMaterial(srcMat, propType) {
  const key = `${propType}:${srcMat.uuid}`;
  let m = _buildingMats.get(key);
  if (!m) {
    m = srcMat.clone();
    m.emissive = new THREE.Color(0xffffff);
    m.emissiveMap = m.map; // facade colors glow softly -> night-city ambience
    m.emissiveIntensity = propType === 'city' ? 0.34 : 0.06;
    m.roughness = 0.85;
    _buildingMats.set(key, m);
  }
  return m;
}

function hex(n) { return '#' + n.toString(16).padStart(6, '0'); }
// HDR color helper: >1 values survive the half-float buffer and feed the bloom
function hdr(n, mult = 2.2) { return new THREE.Color(n).multiplyScalar(mult); }

// --- Procedural textures -----------------------------------------------------
function makeRoadTexture(theme) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = hex(theme.road);
  ctx.fillRect(0, 0, 256, 256);
  // asphalt speckle
  for (let i = 0; i < 2600; i++) {
    const g = 110 + Math.floor(Math.random() * 100);
    ctx.fillStyle = `rgba(${g},${g},${g + 8},0.05)`;
    ctx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
  }
  // darker tire-wear bands where the wheels run
  const wear = ctx.createLinearGradient(0, 0, 256, 0);
  wear.addColorStop(0.0, 'rgba(0,0,0,0)');
  wear.addColorStop(0.22, 'rgba(0,0,0,0.22)');
  wear.addColorStop(0.36, 'rgba(0,0,0,0)');
  wear.addColorStop(0.64, 'rgba(0,0,0,0)');
  wear.addColorStop(0.78, 'rgba(0,0,0,0.22)');
  wear.addColorStop(1.0, 'rgba(0,0,0,0)');
  ctx.fillStyle = wear;
  ctx.fillRect(0, 0, 256, 256);
  // edge lines
  ctx.fillStyle = 'rgba(240,240,240,0.85)';
  ctx.fillRect(10, 0, 5, 256);
  ctx.fillRect(241, 0, 5, 256);
  // center dashed line
  ctx.fillStyle = 'rgba(255,220,70,0.9)';
  for (let y = 20; y < 256; y += 64) ctx.fillRect(125, y, 6, 34);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

// lane markings only, used as an emissive map so the paint softly glows
function makeRoadEmissiveTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, 256, 256);
  ctx.fillStyle = 'rgba(210,225,235,0.8)';
  ctx.fillRect(10, 0, 5, 256);
  ctx.fillRect(241, 0, 5, 256);
  ctx.fillStyle = 'rgba(255,205,80,0.85)';
  for (let y = 20; y < 256; y += 64) ctx.fillRect(125, y, 6, 34);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

// roughness variation: mostly smooth-wet with rougher patches and dry streaks
function makeRoadRoughnessTexture() {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#9e9e9e'; // base: damp but not mirror-wet
  ctx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 40; i++) { // rough dry blotches
    const r = 6 + Math.random() * 18;
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
    const v = 120 + Math.floor(Math.random() * 80);
    g.addColorStop(0, `rgba(${v},${v},${v},0.55)`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.save();
    ctx.translate(Math.random() * 128, Math.random() * 128);
    ctx.fillStyle = g;
    ctx.fillRect(-r, -r, r * 2, r * 2);
    ctx.restore();
  }
  for (let i = 0; i < 24; i++) { // extra-glossy puddle streaks
    ctx.fillStyle = 'rgba(70,70,70,0.5)';
    ctx.fillRect(Math.random() * 128, Math.random() * 128, 3 + Math.random() * 8, 14 + Math.random() * 30);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function makeCurbTexture(theme) {
  const c = document.createElement('canvas');
  c.width = 8; c.height = 64;
  const ctx = c.getContext('2d');
  ctx.fillStyle = hex(theme.curbA); ctx.fillRect(0, 0, 8, 32);
  ctx.fillStyle = hex(theme.curbB); ctx.fillRect(0, 32, 8, 32);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

// lit-window facade texture for night skyscrapers
function makeWindowTexture(rand, palette) {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#020208';
  ctx.fillRect(0, 0, 64, 64);
  for (let y = 2; y < 62; y += 6) {
    for (let x = 2; x < 62; x += 6) {
      if (rand() < 0.42) {
        const col = palette[Math.floor(rand() * palette.length)];
        const bright = 0.35 + rand() * 0.65;
        ctx.fillStyle = col;
        ctx.globalAlpha = bright;
        ctx.fillRect(x, y, 4, 3);
      }
    }
  }
  ctx.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

// --- Main builder ------------------------------------------------------------
export function buildTrack(scene, def) {
  const group = new THREE.Group();
  scene.add(group);
  const theme = def.theme;
  const width = def.roadWidth;
  const half = width / 2;

  // Smooth closed curve through the control points.
  const ctrl = def.points.map(([x, z]) => new THREE.Vector3(x, 0, z));
  const curve = new THREE.CatmullRomCurve3(ctrl, true, 'catmullrom', 0.5);

  const N = Math.max(500, def.points.length * 48);
  const spaced = curve.getSpacedPoints(N); // N+1 pts, [N] == [0]
  const samplePos = spaced.slice(0, N);
  const totalLength = curve.getLength();
  const segLen = totalLength / N;

  // tangents / right vectors per sample (wrap-around)
  const sampleTan = [];
  const sampleRight = [];
  for (let i = 0; i < N; i++) {
    const a = samplePos[(i - 1 + N) % N];
    const b = samplePos[(i + 1) % N];
    const t = new THREE.Vector3().subVectors(b, a).setY(0).normalize();
    sampleTan.push(t);
    // right = tangent rotated -90° about Y  => (t.z, 0, -t.x)
    sampleRight.push(new THREE.Vector3(t.z, 0, -t.x).normalize());
  }

  // ribbon helper: strip between two lateral offsets following the loop.
  // Offsets are sorted so the winding (and thus the face normal) is always up,
  // regardless of which side of the road the ribbon sits on.
  function buildRibbon(innerOff, outerOff, y, uvTile) {
    const lo = Math.min(innerOff, outerOff);
    const hi = Math.max(innerOff, outerOff);
    const verts = [], uvs = [], idx = [];
    for (let i = 0; i <= N; i++) {
      const p = samplePos[i % N];
      const r = sampleRight[i % N];
      const a = new THREE.Vector3().copy(p).addScaledVector(r, lo);
      const b = new THREE.Vector3().copy(p).addScaledVector(r, hi);
      verts.push(a.x, y, a.z, b.x, y, b.z);
      const v = (i * segLen) / uvTile;
      uvs.push(0, v, 1, v);
    }
    for (let i = 0; i < N; i++) {
      const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
      // wound so the face normal points UP (the old order faced down, which
      // silently culled the road/curbs when viewed from above)
      idx.push(a, c, b, b, c, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }

  // --- Road ribbon: wet-look asphalt (env reflections + roughness variation) ---
  const roadMat = new THREE.MeshStandardMaterial({
    map: makeRoadTexture(theme),
    roughnessMap: makeRoadRoughnessTexture(),
    roughness: 1.0,
    metalness: 0.03,
    emissiveMap: makeRoadEmissiveTexture(),
    emissive: 0xffffff,
    emissiveIntensity: theme.laneGlow ?? 0.5,
    envMapIntensity: 0.08, // just a hint of sheen — grazing angles blow out fast
  });
  const road = new THREE.Mesh(buildRibbon(-half, half, 0.02, 16), roadMat);
  road.receiveShadow = true;
  group.add(road);

  // --- Neon edge strips just inside the white lines (the big bloom sell) ---
  const edgeMat = new THREE.MeshBasicMaterial({ color: hdr(theme.accent, 1.35) });
  for (const side of [-1, 1]) {
    const strip = new THREE.Mesh(
      buildRibbon(side * (half - 0.5), side * (half - 0.22), 0.045, 8), edgeMat);
    group.add(strip);
  }

  // --- Curbs (striped strips just outside each edge, softly self-lit) ---
  const curbTex = makeCurbTexture(theme);
  curbTex.repeat.set(1, totalLength / 4);
  const curbW = 1.4;
  for (const side of [-1, 1]) {
    const g = buildRibbon(side * half, side * (half + curbW), 0.06, 4);
    const mat = new THREE.MeshStandardMaterial({
      map: curbTex.clone(), roughness: 0.75, metalness: 0.02,
      emissiveMap: curbTex.clone(), emissive: 0xffffff,
      emissiveIntensity: theme.curbGlow ?? 0.18,
      envMapIntensity: 0.08,
    });
    group.add(new THREE.Mesh(g, mat));
  }

  // --- Neon guardrail posts (instanced) ---
  const postStep = 6; // samples between posts
  const postCount = Math.floor(N / postStep) * 2;
  const postGeo = new THREE.BoxGeometry(0.42, 2.4, 0.42);
  const postMat = new THREE.MeshStandardMaterial({
    color: theme.accent, emissive: theme.accent, emissiveIntensity: 1.35,
    roughness: 0.4,
  });
  const posts = new THREE.InstancedMesh(postGeo, postMat, postCount);
  const m = new THREE.Matrix4();
  let pi = 0;
  for (let i = 0; i < N; i += postStep) {
    const p = samplePos[i];
    const r = sampleRight[i];
    for (const side of [-1, 1]) {
      const pos = new THREE.Vector3().copy(p)
        .addScaledVector(r, side * (half + curbW + 0.8));
      pos.y = 1.2;
      m.makeTranslation(pos.x, pos.y, pos.z);
      posts.setMatrixAt(pi++, m);
    }
  }
  posts.instanceMatrix.needsUpdate = true;
  group.add(posts);

  // --- Start / finish line + neon gantry ---
  {
    const p = samplePos[0], r = sampleRight[0], t = sampleTan[0];
    const geo = new THREE.PlaneGeometry(width, 4);
    const ctex = makeCheckerTexture();
    const line = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
      map: ctex, roughness: 0.7, metalness: 0.05, envMapIntensity: 0.12,
    }));
    line.rotation.x = -Math.PI / 2;
    line.rotation.z = Math.atan2(t.x, t.z);
    line.position.set(p.x, 0.05, p.z);
    group.add(line);
    // glowing gantry arch
    const yawRot = Math.atan2(t.x, t.z);
    const poleMat = new THREE.MeshStandardMaterial({
      color: 0x1a1a22, metalness: 0.8, roughness: 0.3, envMapIntensity: 1.2 });
    const poleStripMat = new THREE.MeshBasicMaterial({ color: hdr(theme.accent, 1.15) });
    for (const side of [-1, 1]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.6, 10), poleMat);
      const pos = new THREE.Vector3().copy(p).addScaledVector(r, side * (half + 2));
      pole.position.set(pos.x, 5, pos.z);
      group.add(pole);
      // neon runner up each pole
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.14, 9.4, 0.14), poleStripMat);
      strip.position.set(pos.x - t.x * 0.55, 4.7, pos.z - t.z * 0.55);
      group.add(strip);
    }
    const bar = new THREE.Mesh(
      new THREE.BoxGeometry(width + 6, 1.4, 1),
      new THREE.MeshStandardMaterial({
        color: theme.accent, emissive: theme.accent, emissiveIntensity: 1.5,
      })
    );
    bar.position.set(p.x, 10, p.z);
    bar.rotation.y = yawRot;
    group.add(bar);
    // thin bright underline that blooms hard
    const barLine = new THREE.Mesh(
      new THREE.BoxGeometry(width + 5.5, 0.18, 0.18), poleStripMat);
    barLine.position.set(p.x, 9.15, p.z);
    barLine.rotation.y = yawRot;
    group.add(barLine);
  }

  // --- Ground plane ---
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(6000, 6000),
    new THREE.MeshStandardMaterial({
      color: theme.ground, roughness: theme.groundRough ?? 1.0, metalness: 0,
      envMapIntensity: 0.05,
    })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.05;
  ground.receiveShadow = true;
  group.add(ground);

  // --- Roadside scenery (themed) ---
  addScenery(group, { samplePos, sampleRight, N, half, theme });

  // --- Sampler used by the car physics ---
  let lastIndex = 0;
  function nearest(pos) {
    // search a window around the last known index, expanding if needed
    const WIN = 40;
    let best = -1, bestD = Infinity;
    for (let k = -WIN; k <= WIN; k++) {
      const i = ((lastIndex + k) % N + N) % N;
      const dx = pos.x - samplePos[i].x;
      const dz = pos.z - samplePos[i].z;
      const d = dx * dx + dz * dz;
      if (d < bestD) { bestD = d; best = i; }
    }
    // occasional global correction (e.g. after respawn / wrong way)
    if (bestD > (half * 6) * (half * 6)) {
      for (let i = 0; i < N; i++) {
        const dx = pos.x - samplePos[i].x;
        const dz = pos.z - samplePos[i].z;
        const d = dx * dx + dz * dz;
        if (d < bestD) { bestD = d; best = i; }
      }
    }
    lastIndex = best;
    const p = samplePos[best];
    const r = sampleRight[best];
    const t = sampleTan[best];
    const lateral = (pos.x - p.x) * r.x + (pos.z - p.z) * r.z; // signed
    return { index: best, t: best / N, point: p, right: r, tangent: t, lateral };
  }

  function resetProgress(i = 0) { lastIndex = i; }

  const startPoint = samplePos[0];
  const startTan = sampleTan[0];
  const startYaw = Math.atan2(startTan.x, startTan.z);

  return {
    group, curve, samplePos, sampleTan, sampleRight, N,
    totalLength, roadWidth: width, half, laps: def.laps,
    startPosition: new THREE.Vector3(startPoint.x, 0, startPoint.z),
    startYaw, nearest, resetProgress,
    dispose() {
      // detach shared GLTF building clones first — their geometry/materials
      // live in the module-level cache and must survive track reloads
      const shared = [];
      group.traverse((o) => { if (o.userData.sharedAssets) shared.push(o); });
      shared.forEach((s) => s.parent && s.parent.remove(s));
      scene.remove(group);
      group.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) {
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          mats.forEach((mm) => {
            for (const key of ['map', 'emissiveMap', 'roughnessMap', 'metalnessMap', 'normalMap']) {
              if (mm[key]) mm[key].dispose();
            }
            mm.dispose();
          });
        }
      });
    },
  };
}

function makeCheckerTexture() {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 16;
  const ctx = c.getContext('2d');
  const s = 8;
  for (let y = 0; y < 16; y += s) {
    for (let x = 0; x < 64; x += s) {
      ctx.fillStyle = ((x / s + y / s) % 2 === 0) ? '#f8f8f8' : '#101014';
      ctx.fillRect(x, y, s, s);
    }
  }
  return new THREE.CanvasTexture(c);
}

function addScenery(group, { samplePos, sampleRight, N, half, theme }) {
  const rand = mulberry(12345);
  const step = 10;
  const offset = half + 8;
  const NEON = [0x00e5ff, 0xff2e63, 0xffe74c, 0x8a5cff];
  const WINDOW_PALETTE = ['#ffd9a0', '#7af0ff', '#ff7ad9', '#86a0ff', '#fff6e0'];

  // shared window facades (few variants, cloned per building for repeat counts)
  const winTexes = theme.propType === 'city'
    ? [0, 1, 2, 3].map(() => makeWindowTexture(rand, WINDOW_PALETTE)) : [];

  const makeBuilding = (scaleMin = 8, scaleVar = 16, hMin = 20, hVar = 90) => {
    const w = scaleMin + rand() * scaleVar;
    const h = hMin + rand() * hVar;
    const d = scaleMin + rand() * scaleVar;
    const grp = new THREE.Group();
    const tex = winTexes[Math.floor(rand() * winTexes.length)].clone();
    tex.repeat.set(Math.max(1, Math.round(w / 9)), Math.max(1, Math.round(h / 11)));
    const mat = new THREE.MeshStandardMaterial({
      color: 0x0c0c16, roughness: 0.55, metalness: 0.25,
      emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 1.15,
      envMapIntensity: 0.6,
    });
    const tower = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    tower.position.y = h / 2;
    grp.add(tower);
    // rooftop neon trim on most towers — makes the skyline sparkle with bloom
    if (rand() < 0.65) {
      const emc = NEON[Math.floor(rand() * NEON.length)];
      const trim = new THREE.Mesh(
        new THREE.BoxGeometry(w + 0.4, 0.5, d + 0.4),
        new THREE.MeshBasicMaterial({ color: hdr(emc, 1.4) }));
      trim.position.y = h + 0.25;
      grp.add(trim);
    }
    return grp;
  };
  const makePalm = () => {
    const grp = new THREE.Group();
    const h = 8 + rand() * 4;
    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.55, h, 6),
      new THREE.MeshStandardMaterial({ color: 0x8a6238, roughness: 0.9, flatShading: true }));
    trunk.position.y = h / 2;
    grp.add(trunk);
    const leafMat = new THREE.MeshStandardMaterial({
      color: 0x2fbf71, roughness: 0.8, flatShading: true,
      emissive: 0x0a3320, emissiveIntensity: 0.4 });
    for (let k = 0; k < 6; k++) {
      const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.4, 3.4, 4), leafMat);
      const holder = new THREE.Group();
      leaf.position.y = 1.5;
      leaf.rotation.x = 0.35;
      holder.add(leaf);
      holder.rotation.y = (k / 6) * Math.PI * 2;
      holder.rotation.z = 1.05 + rand() * 0.25;
      holder.position.y = h;
      grp.add(holder);
    }
    return grp;
  };
  const makePine = () => {
    const grp = new THREE.Group();
    const h = 10 + rand() * 14;
    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.5, 0.7, h * 0.3, 6),
      new THREE.MeshStandardMaterial({ color: 0x4a3520, flatShading: true }));
    trunk.position.y = h * 0.15;
    const tierMat = new THREE.MeshStandardMaterial({
      color: 0x1f5c34, roughness: 0.9, flatShading: true });
    const t1 = new THREE.Mesh(new THREE.ConeGeometry(h * 0.3, h * 0.62, 7), tierMat);
    t1.position.y = h * 0.42;
    const t2 = new THREE.Mesh(new THREE.ConeGeometry(h * 0.22, h * 0.5, 7), tierMat);
    t2.position.y = h * 0.74;
    grp.add(trunk, t1, t2);
    return grp;
  };

  for (let i = 0; i < N; i += step) {
    for (const side of [-1, 1]) {
      // city: real GLTF buildings take the front row, procedural glow towers
      // move to the mid-ground so the skyline still sparkles behind them
      if (rand() < (theme.propType === 'city' ? 0.62 : 0.45)) continue;
      const p = samplePos[i];
      const r = sampleRight[i];
      const jitter = theme.propType === 'city'
        ? offset + 34 + rand() * 46
        : offset + rand() * 30;
      let obj;
      if (theme.propType === 'city') obj = makeBuilding();
      else if (theme.propType === 'coast') obj = makePalm();
      else obj = makePine();
      const pos = new THREE.Vector3().copy(p).addScaledVector(r, side * jitter);
      obj.position.set(pos.x, obj.position.y, pos.z);
      obj.rotation.y = rand() * Math.PI * 2;
      group.add(obj);
    }
  }

  // ----- real 3D buildings (Kenney CC0 models) along the road -----
  if (theme.propType === 'city' || theme.propType === 'coast') {
    placeRealBuildings(group, { samplePos, sampleRight, N, half, theme, seed: 777 });
  }

  // ----- distant atmosphere per theme (cheap, fog does the blending) -----
  if (theme.propType === 'city') {
    // outer mega-tower skyline ring
    for (let k = 0; k < 14; k++) {
      const a = rand() * Math.PI * 2;
      const rad = 650 + rand() * 500;
      const obj = makeBuilding(30, 40, 120, 200);
      obj.position.set(Math.cos(a) * rad, 0, Math.sin(a) * rad);
      obj.rotation.y = rand() * Math.PI;
      group.add(obj);
    }
  } else if (theme.propType === 'mountain') {
    // dark ridgeline silhouettes
    const ridgeMat = new THREE.MeshStandardMaterial({
      color: 0x141c24, roughness: 1, flatShading: true });
    for (let k = 0; k < 10; k++) {
      const a = rand() * Math.PI * 2;
      const rad = 750 + rand() * 600;
      const rr = 160 + rand() * 200;
      const hh = 140 + rand() * 220;
      const peak = new THREE.Mesh(new THREE.ConeGeometry(rr, hh, 5), ridgeMat);
      peak.position.set(Math.cos(a) * rad, hh / 2 - 8, Math.sin(a) * rad);
      peak.rotation.y = rand() * Math.PI;
      group.add(peak);
    }
  }

  if (theme.propType === 'coast') {
    // glassy ocean picking up the environment + sun
    const water = new THREE.Mesh(
      new THREE.PlaneGeometry(4000, 4000),
      new THREE.MeshStandardMaterial({
        color: 0x0e6a9e, transparent: true, opacity: 0.92,
        roughness: 0.12, metalness: 0.55, envMapIntensity: 1.5,
      }));
    water.rotation.x = -Math.PI / 2;
    water.position.y = -2;
    group.add(water);
  }
}

// Clone cached GLTF buildings along the road. Async: models pop in right after
// the first load, instantly on later loads. Clones share cached geometry, so
// the holder is flagged sharedAssets and skipped by track dispose().
function placeRealBuildings(group, { samplePos, sampleRight, N, half, theme, seed }) {
  const holder = new THREE.Group();
  holder.userData.sharedAssets = true;
  group.add(holder);
  loadBuildingLib().then((lib) => {
    if (!lib.length || !holder.parent) return; // track was disposed meanwhile
    const rand = mulberry(seed);
    const lowCount = Math.min(SKYSCRAPER_START, lib.length);
    const isCity = theme.propType === 'city';
    const step = isCity ? 12 : 26;
    const chance = isCity ? 0.6 : 0.3;
    for (let i = 0; i < N; i += step) {
      for (const side of [-1, 1]) {
        if (rand() > chance) continue;
        const p = samplePos[i];
        const r = sampleRight[i];
        // occasionally drop a scaled-up skyscraper one row back (city only)
        const tall = isCity && rand() < 0.22 && lib.length > SKYSCRAPER_START;
        const src = tall
          ? lib[SKYSCRAPER_START + Math.floor(rand() * (lib.length - SKYSCRAPER_START))]
          : lib[Math.floor(rand() * lowCount)];
        const clone = src.clone(true);
        clone.traverse((o) => {
          if (o.isMesh) o.material = themedBuildingMaterial(o.material, theme.propType);
        });
        const scale = tall ? 3.6 + rand() * 1.6 : 2.4 + rand() * 1.4;
        clone.scale.setScalar(scale);
        const dist = half + (tall ? 20 + rand() * 14 : 9 + rand() * 9);
        clone.position.set(
          p.x + r.x * side * dist, 0, p.z + r.z * side * dist);
        // face the road
        clone.rotation.y = Math.atan2(-r.x * side, -r.z * side);
        holder.add(clone);
      }
    }
  });
}

// small deterministic PRNG so scenery is stable per load
function mulberry(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
