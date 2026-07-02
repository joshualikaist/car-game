// Arcade car: a forgiving, slidey physics model tuned for "Asphalt-style" fun,
// plus a procedural neon car model. Physics is a forward/lateral velocity split
// with adjustable lateral grip — low grip (handbrake / hard steer) = drift.
import * as THREE from 'three';

const TUNE = {
  accel: 34,            // m/s^2
  boostAccel: 26,       // extra accel while boosting
  brakePower: 60,
  maxSpeed: 86,         // ~310 km/h
  boostMaxSpeed: 118,   // ~425 km/h
  reverseMax: 22,
  airDrag: 0.35,        // proportional drag
  rollResist: 6,        // constant coast deceleration
  maxYaw: 2.4,          // rad/s peak turn rate
  gripHigh: 9.0,        // lateral grip (grippy)
  gripDrift: 1.4,       // lateral grip while drifting (slidey)
  driftMinSpeed: 14,
  driftLatThreshold: 3.5,
  rideHeight: 0.55,
  wallBounce: 0.45,
};

export class Car {
  // spec: legacy color number, or { color, glow, tune } (tune overrides TUNE)
  constructor(scene, spec = 0xff2e63) {
    this.scene = scene;
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3(); // world XZ velocity
    this.yaw = 0;
    this.speedKmh = 0;
    this.drifting = false;
    this.driftAmount = 0;
    this.offroad = false;
    this._steerVisual = 0;
    this._wheelSpin = 0;
    this.applySpec(spec);
  }

  // Swap paint/glow/physics for the selected car; rebuilds the visual mesh.
  applySpec(spec = {}) {
    const color = typeof spec === 'number' ? spec : (spec.color ?? 0xff2e63);
    const glow = (typeof spec === 'object' && spec.glow) || 0x00e5ff;
    this.tune = { ...TUNE, ...((typeof spec === 'object' && spec.tune) || {}) };
    if (this.mesh) {
      const wasVisible = this.mesh.visible;
      this.scene.remove(this.mesh);
      this.mesh.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) {
          const ms = Array.isArray(o.material) ? o.material : [o.material];
          ms.forEach((m) => m.dispose()); // shared glow texture survives (not owned)
        }
      });
      this._steerVisual = 0;
      this._wheelSpin = 0;
      this._build(color, glow);
      this.mesh.visible = wasVisible;
      this._syncMesh();
    } else {
      this._build(color, glow);
    }
  }

  _build(color, glow = 0x00e5ff) {
    const root = new THREE.Group();
    const tilt = new THREE.Group(); // body roll/pitch without disturbing yaw
    root.add(tilt);
    this.mesh = root;
    this.tilt = tilt;

    // -- materials -----------------------------------------------------------
    const paint = new THREE.MeshPhysicalMaterial({
      color, metalness: 0.85, roughness: 0.24,
      clearcoat: 1.0, clearcoatRoughness: 0.08,
      emissive: color, emissiveIntensity: 0.05,
      envMapIntensity: 1.35,
    });
    const trim = new THREE.MeshStandardMaterial({
      color: 0x0b0b10, metalness: 0.6, roughness: 0.45 });
    const glass = new THREE.MeshPhysicalMaterial({
      color: 0x070a12, metalness: 0.9, roughness: 0.06,
      clearcoat: 1.0, clearcoatRoughness: 0.04,
      emissive: 0x0a2a4a, emissiveIntensity: 0.35,
      envMapIntensity: 2.0,
    });
    const neonMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(glow).multiplyScalar(1.5) }); // HDR -> blooms
    const headMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xdff4ff).multiplyScalar(2.2) });
    const brakeMat = new THREE.MeshStandardMaterial({
      color: 0x2a0008, emissive: 0xff1133, emissiveIntensity: 1.4 });
    this._brakeMat = brakeMat;

    // -- sleek body: extruded side silhouette with beveled edges --------------
    // profile authored in (length z, height y); extruded across the width
    const prof = new THREE.Shape();
    prof.moveTo(-2.15, 0.3);
    prof.lineTo(-2.3, 0.56);
    prof.lineTo(-2.26, 0.92);   // tail kick-up
    prof.lineTo(-1.55, 1.0);
    prof.lineTo(-0.35, 1.02);
    prof.lineTo(1.05, 0.86);    // long hood slope
    prof.lineTo(2.15, 0.6);
    prof.lineTo(2.38, 0.44);    // nose tip
    prof.lineTo(2.3, 0.3);
    prof.lineTo(1.7, 0.22);
    prof.lineTo(-1.8, 0.22);
    prof.closePath();
    const bodyGeo = new THREE.ExtrudeGeometry(prof, {
      depth: 1.68, steps: 1,
      bevelEnabled: true, bevelThickness: 0.16, bevelSize: 0.13, bevelSegments: 3,
    });
    bodyGeo.rotateY(-Math.PI / 2);       // profile length -> local +Z (nose fwd)
    bodyGeo.translate(1.68 / 2, 0, 0);   // center the width
    const body = new THREE.Mesh(bodyGeo, paint);
    body.castShadow = true;
    tilt.add(body);

    // -- glass canopy ----------------------------------------------------------
    const cab = new THREE.Shape();
    cab.moveTo(-1.5, 0.92);
    cab.lineTo(-1.12, 1.34);
    cab.lineTo(-0.05, 1.4);
    cab.lineTo(0.78, 1.02);
    cab.lineTo(0.4, 0.92);
    cab.closePath();
    const cabGeo = new THREE.ExtrudeGeometry(cab, {
      depth: 1.15, steps: 1,
      bevelEnabled: true, bevelThickness: 0.1, bevelSize: 0.1, bevelSegments: 2,
    });
    cabGeo.rotateY(-Math.PI / 2);
    cabGeo.translate(1.15 / 2, 0, 0);
    const cabin = new THREE.Mesh(cabGeo, glass);
    cabin.castShadow = true;
    tilt.add(cabin);

    // -- rear wing -------------------------------------------------------------
    const wing = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.07, 0.5), paint);
    wing.position.set(0, 1.34, -2.05);
    wing.rotation.x = 0.14;
    wing.castShadow = true;
    tilt.add(wing);
    for (const sx of [-0.85, 0.85]) {
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.4, 0.22), trim);
      strut.position.set(sx, 1.12, -2.05);
      tilt.add(strut);
      const plate = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.22, 0.55), trim);
      plate.position.set(sx * 1.26, 1.36, -2.05);
      tilt.add(plate);
    }

    // -- front splitter + neon side skirts --------------------------------------
    const splitter = new THREE.Mesh(new THREE.BoxGeometry(1.95, 0.08, 0.5), trim);
    splitter.position.set(0, 0.2, 2.25);
    tilt.add(splitter);
    for (const sx of [-1.02, 1.02]) {
      const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 3.1), neonMat);
      skirt.position.set(sx, 0.26, -0.1);
      tilt.add(skirt);
    }

    // -- lights ------------------------------------------------------------------
    // slim LED headlight strips + additive flares
    const flareTex = glowTexture();
    for (const sx of [-0.62, 0.62]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.09, 0.08), headMat);
      hl.position.set(sx, 0.62, 2.42);
      hl.rotation.y = sx > 0 ? -0.25 : 0.25;
      tilt.add(hl);
      const flare = new THREE.Sprite(new THREE.SpriteMaterial({
        map: flareTex, color: 0xbfe8ff, transparent: true, opacity: 0.5,
        blending: THREE.AdditiveBlending, depthWrite: false }));
      flare.scale.set(0.6, 0.4, 1);
      flare.position.set(sx, 0.55, 2.6);
      tilt.add(flare);
    }
    // full-width taillight bar (brightens under braking)
    const tail = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.09, 0.07), brakeMat);
    tail.position.set(0, 0.96, -2.34);
    tilt.add(tail);
    const tailGlow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: flareTex, color: 0xff2244, transparent: true, opacity: 0.35,
      blending: THREE.AdditiveBlending, depthWrite: false }));
    tailGlow.scale.set(2.2, 0.55, 1);
    tailGlow.position.set(0, 0.96, -2.45);
    tilt.add(tailGlow);
    this._tailGlow = tailGlow;
    // exhaust tips
    for (const sx of [-0.45, 0.45]) {
      const ex = new THREE.Mesh(
        new THREE.CylinderGeometry(0.09, 0.11, 0.28, 10), trim);
      ex.rotation.x = Math.PI / 2;
      ex.position.set(sx, 0.42, -2.32);
      tilt.add(ex);
    }

    // -- underglow (plane + real light pool) --------------------------------------
    const glowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(2.6, 4.8),
      new THREE.MeshBasicMaterial({
        color: glow, transparent: true, opacity: 0.35,
        blending: THREE.AdditiveBlending, depthWrite: false }));
    glowPlane.rotation.x = -Math.PI / 2;
    glowPlane.position.y = -0.46;
    tilt.add(glowPlane);
    this.glow = glowPlane;
    const underLight = new THREE.PointLight(glow, 7, 7, 2);
    underLight.position.set(0, 0.25, 0);
    tilt.add(underLight);
    this._underLight = underLight;

    // -- wheels: fat tires, metal rims, glowing neon rings -------------------------
    this.wheels = [];
    this.frontPivots = [];
    const tireGeo = new THREE.CylinderGeometry(0.48, 0.48, 0.42, 18);
    const tireMat = new THREE.MeshStandardMaterial({
      color: 0x0a0a0c, roughness: 0.92 });
    const rimGeo = new THREE.CylinderGeometry(0.29, 0.29, 0.44, 12);
    const rimMat = new THREE.MeshStandardMaterial({
      color: 0xcfd4dd, metalness: 0.95, roughness: 0.18,
      emissive: glow, emissiveIntensity: 0.25, envMapIntensity: 1.4 });
    const ringGeo = new THREE.TorusGeometry(0.32, 0.035, 6, 24);
    const wp = [
      [-1.0, 1.35, true], [1.0, 1.35, true],    // front
      [-1.05, -1.4, false], [1.05, -1.4, false], // rear
    ];
    for (const [x, z, front] of wp) {
      const pivot = new THREE.Group();
      pivot.position.set(x, -0.05, z); // wheel bottoms touch the road
      const spin = new THREE.Group();
      const w = new THREE.Mesh(tireGeo, tireMat);
      w.rotation.z = Math.PI / 2;
      const rimM = new THREE.Mesh(rimGeo, rimMat);
      rimM.rotation.z = Math.PI / 2;
      const ring = new THREE.Mesh(ringGeo, neonMat);
      ring.rotation.y = Math.PI / 2; // ring plane perpendicular to the axle
      spin.add(w, rimM, ring);
      pivot.add(spin);
      tilt.add(pivot);
      this.wheels.push(spin);
      if (front) this.frontPivots.push(pivot);
    }

    this.scene.add(root);
  }

  reset(position, yaw) {
    this.pos.copy(position);
    this.pos.y = this.tune.rideHeight;
    this.yaw = yaw;
    this.vel.set(0, 0, 0);
    this.speedKmh = 0;
    this.drifting = false;
    this.driftAmount = 0;
    this._syncMesh();
  }

  _syncMesh() {
    this.mesh.position.copy(this.pos);
    this.mesh.rotation.y = this.yaw;
  }

  // input: {steer[-1..1], throttle[0..1], brake[0..1], handbrake bool, boosting bool}
  update(dt, input, track) {
    // Negate steer once here so joystick/keyboard "right" turns the car to the
    // driver's right as seen through the chase camera. (three.js chase-cam right
    // vector = -worldX for a +Z heading, so +steer would otherwise curve left.)
    // Flipping at the source keeps yaw, drift kick, wheel visuals and body roll
    // all internally consistent.
    const s = -Math.max(-1, Math.min(1, input.steer || 0));
    const throttle = clamp01(input.throttle || 0);
    const brake = clamp01(input.brake || 0);
    const handbrake = !!input.handbrake;
    const boosting = !!input.boosting;

    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
    const fwd = new THREE.Vector3(sy, 0, cy);   // heading
    const right = new THREE.Vector3(cy, 0, -sy);

    let vF = this.vel.dot(fwd);
    let vL = this.vel.dot(right);

    // --- engine ---
    const maxSpeed = boosting ? this.tune.boostMaxSpeed : this.tune.maxSpeed;
    const accel = this.tune.accel + (boosting ? this.tune.boostAccel : 0);
    if (throttle > 0) vF += accel * throttle * dt;
    if (brake > 0) {
      if (vF > 0.5) vF -= this.tune.brakePower * brake * dt;
      else vF -= this.tune.accel * 0.6 * brake * dt; // reverse
    }
    // coast drag
    if (throttle === 0 && brake === 0) {
      vF -= Math.sign(vF) * this.tune.rollResist * dt;
      if (Math.abs(vF) < this.tune.rollResist * dt) vF = 0;
    }
    vF -= vF * this.tune.airDrag * dt;
    vF = Math.max(-this.tune.reverseMax, Math.min(maxSpeed, vF));

    // --- steering ---
    const spd = Math.abs(vF);
    const moveFactor = Math.min(1, spd / 4);           // no turning at standstill
    const lowSpeedBoost = 0.55 + 0.45 * Math.min(1, spd / 26);
    const highSpeedCut = 1 - 0.32 * clamp01((spd - 55) / 55);
    const yawRate = s * this.tune.maxYaw * moveFactor * lowSpeedBoost * highSpeedCut;
    this.yaw += yawRate * dt * Math.sign(vF === 0 ? 1 : vF);

    // --- drift / lateral grip ---
    const hardSteer = Math.abs(s) > 0.35 && spd > this.tune.driftMinSpeed;
    this.drifting =
      (handbrake || hardSteer) &&
      spd > this.tune.driftMinSpeed &&
      Math.abs(vL) > this.tune.driftLatThreshold * 0.5;
    // hard steer at speed injects some lateral velocity to kick the slide out
    if ((handbrake || hardSteer) && spd > this.tune.driftMinSpeed) {
      vL += s * spd * 0.9 * dt * (handbrake ? 1.6 : 1.0);
    }
    const grip = (handbrake || this.drifting) ? this.tune.gripDrift : this.tune.gripHigh;
    vL -= vL * Math.min(1, grip * dt);
    this.driftAmount = clamp01(Math.abs(vL) / 12);
    this.drifting = this.drifting && Math.abs(vL) > this.tune.driftLatThreshold;

    // --- recompose velocity & integrate ---
    this.vel.set(fwd.x * vF + right.x * vL, 0, fwd.z * vF + right.z * vL);
    this.pos.addScaledVector(this.vel, dt);

    // --- track interaction (off-road + walls) ---
    let crashed = false;
    this.offroad = false;
    if (track) {
      const info = track.nearest(this.pos);
      const lat = info.lateral;
      const limit = track.half;
      if (Math.abs(lat) > limit) {
        this.offroad = true;
        // grass/sand drag: bleed speed
        vF *= (1 - 2.2 * dt);
        const wall = limit + 1.6;
        if (Math.abs(lat) > wall) {
          // clamp back to the wall, keep tangential motion, kill outward
          const along = (this.pos.x - info.point.x) * info.tangent.x +
                        (this.pos.z - info.point.z) * info.tangent.z;
          const sign = Math.sign(lat);
          this.pos.set(
            info.point.x + info.tangent.x * along + info.right.x * sign * wall,
            this.tune.rideHeight,
            info.point.z + info.tangent.z * along + info.right.z * sign * wall
          );
          vF *= this.tune.wallBounce;
          vL = -vL * 0.2;
          this.vel.set(fwd.x * vF + right.x * vL, 0, fwd.z * vF + right.z * vL);
          crashed = spd > 40;
        }
      }
      this._trackInfo = info;
    }
    this.pos.y = this.tune.rideHeight;
    this.speedKmh = Math.round(Math.abs(vF) * 3.6);
    this._vF = vF;
    this._vL = vL;

    // --- visuals ---
    this._syncMesh();
    this._steerVisual += (s * 0.6 - this._steerVisual) * Math.min(1, dt * 10);
    for (const p of this.frontPivots) p.rotation.y = this._steerVisual;
    this._wheelSpin += (vF / 0.5) * dt;
    for (const w of this.wheels) w.rotation.x = this._wheelSpin;
    // body roll into corners + drift lean, pitch on accel/brake
    const targetRoll = -clamp(vL * 0.02 + s * spd * 0.0016, -0.28, 0.28);
    const targetPitch = clamp((throttle - brake) * 0.03, -0.05, 0.05);
    this.tilt.rotation.z += (targetRoll - this.tilt.rotation.z) * Math.min(1, dt * 8);
    this.tilt.rotation.x += (targetPitch - this.tilt.rotation.x) * Math.min(1, dt * 8);
    this.glow.material.opacity = boosting ? 0.7 : 0.32;
    // brake lights flare when slowing, tail glows harder on boost too
    const braking = brake > 0.05 && vF > 2;
    const tailTarget = braking ? 6.0 : (boosting ? 2.4 : 1.4);
    this._brakeMat.emissiveIntensity +=
      (tailTarget - this._brakeMat.emissiveIntensity) * Math.min(1, dt * 14);
    this._tailGlow.material.opacity = braking ? 0.9 : (boosting ? 0.55 : 0.3);
    // underglow light pool pulses with nitro
    this._underLight.intensity = boosting ? 15 : 7;

    return {
      speedKmh: this.speedKmh,
      drifting: this.drifting,
      driftAmount: this.driftAmount,
      offroad: this.offroad,
      crashed,
      info: this._trackInfo,
      vLateral: vL,
      forwardSpeed: vF,
    };
  }

  // rear-wheel world positions (for skid marks)
  rearWheelWorld() {
    const out = [];
    for (let i = 2; i < 4; i++) {
      const w = new THREE.Vector3();
      this.wheels[i].getWorldPosition(w);
      w.y = 0.02;
      out.push(w);
    }
    return out;
  }
}

function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

// shared soft radial glow sprite texture (headlight / taillight flares)
let _glowTex = null;
function glowTexture() {
  if (_glowTex) return _glowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.5)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  _glowTex = new THREE.CanvasTexture(c);
  return _glowTex;
}
