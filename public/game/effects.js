// Visual juice: persistent skid marks (instanced), GPU tire-smoke particles,
// additive nitro exhaust flames, and speed streaks that whip past at velocity.
import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0);

class SkidMarks {
  constructor(scene, max = 1400) {
    const geo = new THREE.PlaneGeometry(1, 1);
    geo.rotateX(-Math.PI / 2); // lie flat, length along +Z, width along X
    const mat = new THREE.MeshBasicMaterial({
      color: 0x0a0a0a, transparent: true, opacity: 0.55,
      depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < max; i++) this.mesh.setMatrixAt(i, zero);
    scene.add(this.mesh);
    this.max = max;
    this.cursor = 0;
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._p = new THREE.Vector3();
    this._s = new THREE.Vector3();
    this._last = [null, null];
  }
  addMark(pos, dirYaw, wheelIdx, intensity = 1) {
    const last = this._last[wheelIdx];
    if (last && pos.distanceToSquared(last) < 0.16) return; // ~0.4m spacing
    this._last[wheelIdx] = pos.clone();
    this._q.setFromAxisAngle(UP, dirYaw);
    this._p.set(pos.x, 0.03, pos.z);
    this._s.set(0.32 * intensity, 1, 1.3);
    this._m.compose(this._p, this._q, this._s);
    this.mesh.setMatrixAt(this.cursor, this._m);
    this.cursor = (this.cursor + 1) % this.max;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
  clear() {
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < this.max; i++) this.mesh.setMatrixAt(i, zero);
    this.mesh.instanceMatrix.needsUpdate = true;
    this._last = [null, null];
  }
}

class Smoke {
  constructor(scene, max = 500) {
    this.max = max;
    this.cursor = 0;
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.size = new Float32Array(max);
    this.tint = new Float32Array(max * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('aLife', new THREE.BufferAttribute(this.life, 1));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    geo.setAttribute('aTint', new THREE.BufferAttribute(this.tint, 3));
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.NormalBlending,
      vertexShader: `
        attribute float aLife; attribute float aSize; attribute vec3 aTint;
        varying float vLife; varying vec3 vTint;
        void main(){
          vLife = aLife; vTint = aTint;
          vec4 mv = modelViewMatrix * vec4(position,1.0);
          gl_PointSize = aSize * (260.0 / -mv.z) * (0.5 + 0.7*aLife);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        varying float vLife; varying vec3 vTint;
        void main(){
          float r = length(gl_PointCoord - 0.5);
          float a = smoothstep(0.5, 0.08, r) * vLife * 0.55;
          if(a < 0.01) discard;
          gl_FragColor = vec4(vTint, a);
        }`,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }
  spawn(pos, count, color = [0.85, 0.85, 0.9], upward = 2.5) {
    for (let n = 0; n < count; n++) {
      const i = this.cursor;
      this.pos[i * 3] = pos.x + (Math.random() - 0.5) * 0.6;
      this.pos[i * 3 + 1] = pos.y + 0.2;
      this.pos[i * 3 + 2] = pos.z + (Math.random() - 0.5) * 0.6;
      this.vel[i * 3] = (Math.random() - 0.5) * 2;
      this.vel[i * 3 + 1] = upward + Math.random() * 1.5;
      this.vel[i * 3 + 2] = (Math.random() - 0.5) * 2;
      this.life[i] = 1;
      this.size[i] = 8 + Math.random() * 8;
      this.tint[i * 3] = color[0]; this.tint[i * 3 + 1] = color[1]; this.tint[i * 3 + 2] = color[2];
      this.cursor = (this.cursor + 1) % this.max;
    }
  }
  update(dt) {
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt * 0.9;
      if (this.life[i] < 0) this.life[i] = 0;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      this.vel[i * 3] *= 0.94;
      this.vel[i * 3 + 1] *= 0.94;
      this.vel[i * 3 + 2] *= 0.94;
      this.size[i] += dt * 10;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.aLife.needsUpdate = true;
    this.points.geometry.attributes.aSize.needsUpdate = true;
  }
  clear() {
    this.life.fill(0);
    this.points.geometry.attributes.aLife.needsUpdate = true;
  }
}

// additive, HDR-bright exhaust flames — white-hot core fading to the tint color
class Flames {
  constructor(scene, max = 260) {
    this.max = max;
    this.cursor = 0;
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.size = new Float32Array(max);
    this.tint = new Float32Array(max * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('aLife', new THREE.BufferAttribute(this.life, 1));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    geo.setAttribute('aTint', new THREE.BufferAttribute(this.tint, 3));
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `
        attribute float aLife; attribute float aSize; attribute vec3 aTint;
        varying float vLife; varying vec3 vTint;
        void main(){
          vLife = aLife; vTint = aTint;
          vec4 mv = modelViewMatrix * vec4(position,1.0);
          gl_PointSize = aSize * (240.0 / -mv.z) * (0.35 + 0.85*aLife);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        varying float vLife; varying vec3 vTint;
        void main(){
          float r = length(gl_PointCoord - 0.5);
          float core = smoothstep(0.5, 0.0, r);
          float a = core * vLife;
          if(a < 0.01) discard;
          // hot white core melting into the tint, HDR-bright so it blooms
          vec3 col = mix(vTint, vec3(1.6,1.5,1.3), core * vLife * 0.9) * (1.2 + vLife);
          gl_FragColor = vec4(col * a, a);
        }`,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }
  spawn(pos, baseVel, count, color) {
    for (let n = 0; n < count; n++) {
      const i = this.cursor;
      this.pos[i * 3] = pos.x + (Math.random() - 0.5) * 0.16;
      this.pos[i * 3 + 1] = pos.y + (Math.random() - 0.5) * 0.16;
      this.pos[i * 3 + 2] = pos.z + (Math.random() - 0.5) * 0.16;
      this.vel[i * 3] = baseVel.x + (Math.random() - 0.5) * 2.4;
      this.vel[i * 3 + 1] = baseVel.y + (Math.random() - 0.2) * 1.6;
      this.vel[i * 3 + 2] = baseVel.z + (Math.random() - 0.5) * 2.4;
      this.life[i] = 1;
      this.size[i] = 3.2 + Math.random() * 2.6;
      this.tint[i * 3] = color[0]; this.tint[i * 3 + 1] = color[1]; this.tint[i * 3 + 2] = color[2];
      this.cursor = (this.cursor + 1) % this.max;
    }
  }
  update(dt) {
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt * 3.4; // short, snappy flame
      if (this.life[i] < 0) this.life[i] = 0;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      this.vel[i * 3] *= 0.9;
      this.vel[i * 3 + 1] *= 0.9;
      this.vel[i * 3 + 2] *= 0.9;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.aLife.needsUpdate = true;
    this.points.geometry.attributes.aSize.needsUpdate = true;
  }
  clear() {
    this.life.fill(0);
    this.points.geometry.attributes.aLife.needsUpdate = true;
  }
}

// thin additive light streaks that rush past the car at high speed / on nitro
class Streaks {
  constructor(scene, count = 80) {
    this.count = count;
    this.data = []; // {ang, rad, along}
    for (let i = 0; i < count; i++) this.data.push(this._randomSlot());
    this.positions = new Float32Array(count * 2 * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.mat = new THREE.LineBasicMaterial({
      color: new THREE.Color(0x9fdcff).multiplyScalar(1.6),
      transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    this.lines = new THREE.LineSegments(geo, this.mat);
    this.lines.frustumCulled = false;
    this.lines.visible = false;
    scene.add(this.lines);
    this._fwd = new THREE.Vector3();
    this._right = new THREE.Vector3();
  }
  _randomSlot(aheadOnly = false) {
    return {
      ang: Math.random() * Math.PI * 2,
      rad: 5 + Math.random() * 11,
      along: aheadOnly ? 20 + Math.random() * 40 : -25 + Math.random() * 85,
    };
  }
  update(dt, car, telemetry, boosting) {
    const speedN = Math.min(1, telemetry.speedKmh / 320);
    const show = boosting ? 0.55 : Math.max(0, (speedN - 0.62) * 1.1);
    this.mat.opacity += (show - this.mat.opacity) * Math.min(1, dt * 6);
    if (this.mat.opacity < 0.02) { this.lines.visible = false; return; }
    this.lines.visible = true;

    const fwd = this._fwd.set(Math.sin(car.yaw), 0, Math.cos(car.yaw));
    const right = this._right.set(fwd.z, 0, -fwd.x);
    const spd = Math.abs(telemetry.forwardSpeed || 0);
    const len = 1.5 + spd * 0.09 + (boosting ? 4 : 0);
    const flow = spd * 1.6 * dt;
    for (let i = 0; i < this.count; i++) {
      const s = this.data[i];
      s.along -= flow;
      if (s.along < -28) {
        const fresh = this._randomSlot(true);
        s.ang = fresh.ang; s.rad = fresh.rad; s.along = fresh.along;
      }
      const ox = Math.cos(s.ang) * s.rad;
      const oy = Math.max(0.4, 1.2 + Math.sin(s.ang) * s.rad * 0.6);
      const cx = car.pos.x + fwd.x * s.along + right.x * ox;
      const cz = car.pos.z + fwd.z * s.along + right.z * ox;
      const j = i * 6;
      this.positions[j] = cx + fwd.x * len * 0.5;
      this.positions[j + 1] = oy;
      this.positions[j + 2] = cz + fwd.z * len * 0.5;
      this.positions[j + 3] = cx - fwd.x * len * 0.5;
      this.positions[j + 4] = oy;
      this.positions[j + 5] = cz - fwd.z * len * 0.5;
    }
    this.lines.geometry.attributes.position.needsUpdate = true;
  }
  clear() {
    this.mat.opacity = 0;
    this.lines.visible = false;
  }
}

export class Effects {
  constructor(scene) {
    this.skid = new SkidMarks(scene);
    this.smoke = new Smoke(scene);
    this.flames = new Flames(scene);
    this.streaks = new Streaks(scene);
    this._exL = new THREE.Vector3();
    this._exVel = new THREE.Vector3();
  }
  update(dt, car, telemetry, boosting) {
    this.smoke.update(dt);
    this.flames.update(dt);
    this.streaks.update(dt, car, telemetry, boosting);
    const rear = car.rearWheelWorld();
    const dirYaw = Math.atan2(car.vel.x, car.vel.z);
    if ((telemetry.drifting || telemetry.offroad) && telemetry.speedKmh > 30) {
      const inten = telemetry.offroad ? 0.7 : 1;
      rear.forEach((w, idx) => this.skid.addMark(w, dirYaw, idx, inten));
      if (Math.random() < 0.7) {
        const col = telemetry.offroad ? [0.8, 0.7, 0.5] : [0.9, 0.9, 0.95];
        this.smoke.spawn(rear[Math.random() < 0.5 ? 0 : 1], 2, col, 2.5);
      }
    }
    if (boosting) {
      // twin nitro jets from the exhaust tips, flung backwards
      const fx = Math.sin(car.yaw), fz = Math.cos(car.yaw);
      const rx = fz, rz = -fx;
      this._exVel.set(
        car.vel.x * 0.35 - fx * 11,
        0.6,
        car.vel.z * 0.35 - fz * 11);
      for (const sx of [-0.45, 0.45]) {
        this._exL.set(
          car.pos.x - fx * 2.35 + rx * sx,
          0.62,
          car.pos.z - fz * 2.35 + rz * sx);
        this.flames.spawn(this._exL, this._exVel, 2, [0.25, 0.65, 1.0]);
      }
      // faint heat haze puffs
      if (Math.random() < 0.4) {
        this.smoke.spawn(rear[Math.random() < 0.5 ? 0 : 1], 1, [0.45, 0.7, 0.95], 1.2);
      }
    }
  }
  clear() {
    this.skid.clear();
    this.smoke.clear();
    this.flames.clear();
    this.streaks.clear();
  }
}
