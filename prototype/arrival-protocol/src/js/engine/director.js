/* ============================================================
   engine · camera director
   ============================================================ */

import * as THREE from '../../vendor/three.module.js';

const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeOut = (t) => 1 - Math.pow(1 - t, 3);

function quatFor(pos, target, up = new THREE.Vector3(0, 1, 0)) {
  const m = new THREE.Matrix4().lookAt(pos, target, up);
  return new THREE.Quaternion().setFromRotationMatrix(m);
}

export class Director {
  constructor({ camera, anchors, post, background }) {
    this.camera = camera;
    this.anchors = anchors;
    this.post = post;
    this.background = background;
    this.current = null;
    this.basePos = new THREE.Vector3();
    this.baseQuat = new THREE.Quaternion();
    this.baseFov = 42;
    this.transition = null;
    this.warp = null;
    this.parallax = { x: 0, y: 0, tx: 0, ty: 0 };
    this.static = false;
    this.reduced = false;
    this.tmp = new THREE.Vector3();
    this.forward = new THREE.Vector3();
    this.right = new THREE.Vector3();
    this.up = new THREE.Vector3();
    this.gate = null;
  }

  anchor(id) {
    const a = this.anchors[id];
    if (!a) throw new Error(`unknown camera anchor: ${id}`);
    return a;
  }

  setAnchor(id, { instant = true } = {}) {
    const a = this.anchor(id);
    this.current = id;
    this.basePos.copy(a.pos);
    this.baseQuat.copy(quatFor(a.pos, a.target));
    this.baseFov = a.fov || 42;
    this.transition = null;
    if (instant) {
      this.camera.position.copy(a.pos);
      this.camera.quaternion.copy(this.baseQuat);
      this.camera.fov = this.baseFov;
      this.camera.updateProjectionMatrix();
    }
    this.post.setWarp(0);
    this.post.setFlash(0);
    this.background.setWarp(0);
  }

  setParallax(x, y) {
    this.parallax.tx = THREE.MathUtils.clamp(x, -1, 1);
    this.parallax.ty = THREE.MathUtils.clamp(y, -1, 1);
  }

  moveTo(id, { duration = null } = {}) {
    if (this.current === id && !this.transition) {
      this.basePos.copy(this.anchor(id).pos);
      return Promise.resolve();
    }
    if (this.reduced || this.static) {
      this.setAnchor(id, { instant: true });
      return Promise.resolve();
    }
    const a = this.anchor(id);
    const fromPos = this.camera.position.clone();
    const fromQuat = this.camera.quaternion.clone();
    const fromFov = this.camera.fov;
    const dist = fromPos.distanceTo(a.pos);
    const dur = duration ?? THREE.MathUtils.clamp(1.7 + dist / 900, 2.1, 3.2);

    const dir = a.pos.clone().sub(fromPos);
    const len = dir.length();
    const flat = dir.clone().normalize();
    const side = new THREE.Vector3().crossVectors(flat, new THREE.Vector3(0, 1, 0));
    if (side.lengthSq() < 0.0001) side.set(1, 0, 0);
    side.normalize();

    const p0 = fromPos.clone();
    const p3 = a.pos.clone();
    const p1 = fromPos.clone().addScaledVector(dir, 0.3).addScaledVector(new THREE.Vector3(0, 1, 0), len * 0.09).addScaledVector(side, len * 0.055);
    const p2 = fromPos.clone().addScaledVector(dir, 0.74).addScaledVector(new THREE.Vector3(0, 1, 0), len * 0.055).addScaledVector(side, -len * 0.025);

    this.current = id;
    this.transition = {
      t: 0,
      dur,
      p0,
      p1,
      p2,
      p3,
      q0: fromQuat,
      q1: quatFor(a.pos, a.target),
      f0: fromFov,
      f1: a.fov || 42,
      resolve: null,
    };

    return new Promise((resolve) => {
      this.transition.resolve = resolve;
    });
  }

  playWarp(targetId, { duration = 2.9 } = {}) {
    if (this.reduced || this.static) {
      this.setAnchor(targetId, { instant: true });
      return Promise.resolve();
    }
    const a = this.anchor(targetId);
    const fromPos = this.camera.position.clone();
    const fromQuat = this.camera.quaternion.clone();
    this.forward.set(0, 0, -1).applyQuaternion(fromQuat).normalize();
    this.warp = {
      targetId,
      t: 0,
      dur: duration,
      fromPos,
      fromQuat,
      fromFov: this.camera.fov,
      endQuat: quatFor(a.pos, a.target),
      endFov: a.fov || 42,
      resolve: null,
    };
    return new Promise((resolve) => {
      this.warp.resolve = resolve;
    });
  }

  update(dt, time) {
    this.parallax.x += (this.parallax.tx - this.parallax.x) * Math.min(1, dt * 2.4);
    this.parallax.y += (this.parallax.ty - this.parallax.y) * Math.min(1, dt * 2.4);

    if (this.warp) {
      this.updateWarp(dt, time);
      return;
    }

    if (this.transition) {
      const t = this.transition;
      t.t += dt / t.dur;
      const p = easeInOut(Math.min(1, t.t));
      const pos = new THREE.Vector3();
      const inv = 1 - p;
      pos.x = inv * inv * inv * t.p0.x + 3 * inv * inv * p * t.p1.x + 3 * inv * p * p * t.p2.x + p * p * p * t.p3.x;
      pos.y = inv * inv * inv * t.p0.y + 3 * inv * inv * p * t.p1.y + 3 * inv * p * p * t.p2.y + p * p * p * t.p3.y;
      pos.z = inv * inv * inv * t.p0.z + 3 * inv * inv * p * t.p1.z + 3 * inv * p * p * t.p2.z + p * p * p * t.p3.z;

      this.camera.position.copy(pos);
      this.camera.quaternion.copy(t.q0).slerp(t.q1, p);
      this.camera.fov = THREE.MathUtils.lerp(t.f0, t.f1, p) + Math.sin(Math.PI * p) * 3.4;
      this.camera.updateProjectionMatrix();

      // faint drift during long moves
      const shake = Math.sin(p * Math.PI) * 0.12;
      this.camera.rotateZ(Math.sin(time * 0.7) * 0.0025 * shake);

      if (t.t >= 1) {
        this.basePos.copy(t.p3);
        this.baseQuat.copy(t.q1);
        this.baseFov = t.f1;
        this.camera.position.copy(t.p3);
        this.camera.quaternion.copy(t.q1);
        this.camera.fov = t.f1;
        this.camera.updateProjectionMatrix();
        const resolve = t.resolve;
        this.transition = null;
        resolve?.();
      }
      return;
    }

    if (this.static) {
      return;
    }

    const a = this.anchor(this.current || 'brand');
    const right = this.right.set(1, 0, 0).applyQuaternion(this.baseQuat);
    const up = this.up.set(0, 1, 0).applyQuaternion(this.baseQuat);
    const driftScale = a.drift ?? 1;

    const dx = Math.sin(time * 0.13) * 0.55 + this.parallax.x * 3.2;
    const dy = Math.cos(time * 0.11) * 0.36 + this.parallax.y * 2.3;
    const dz = Math.sin(time * 0.07) * 0.4;

    this.camera.position
      .copy(this.basePos)
      .addScaledVector(right, dx * driftScale)
      .addScaledVector(up, dy * driftScale)
      .addScaledVector(this.forward.set(0, 0, -1).applyQuaternion(this.baseQuat), dz * driftScale);

    const target = a.target
      .clone()
      .addScaledVector(right, this.parallax.x * 2.4 * driftScale)
      .addScaledVector(up, this.parallax.y * 1.7 * driftScale)
      .addScaledVector(up, Math.sin(time * 0.09) * 0.3 * driftScale);

    this.camera.quaternion.copy(quatFor(this.camera.position, target));
    this.camera.fov = this.baseFov + Math.sin(time * 0.12) * 0.12;
    this.camera.updateProjectionMatrix();
  }

  updateWarp(dt, time) {
    const w = this.warp;
    w.t += dt;
    const t = w.t;
    const charge = 0.48;
    const jumpEnd = w.dur - 0.52;

    if (t < charge) {
      const p = easeOut(t / charge);
      this.camera.position.copy(w.fromPos).addScaledVector(this.forward, -p * 8);
      this.camera.quaternion.copy(w.fromQuat);
      this.camera.fov = w.fromFov - p * 5;
      this.camera.updateProjectionMatrix();
      this.post.setWarp(0);
      this.post.setFlash(0);
      this.background.setWarp(0);
      if (this.gate) this.gate.userData.setActive(p * 0.8);
    } else if (t < jumpEnd) {
      const p = Math.min(1, (t - charge) / (jumpEnd - charge));
      const e = Math.pow(p, 2.1);
      this.camera.position.copy(w.fromPos).addScaledVector(this.forward, e * 520);
      this.camera.quaternion.copy(w.fromQuat).slerp(w.endQuat, Math.min(0.15, p * 0.15));
      this.camera.rotateZ(Math.sin(p * 18) * 0.006 * p);
      this.camera.fov = w.fromFov + e * 68;
      this.camera.updateProjectionMatrix();
      const warp = THREE.MathUtils.smoothstep(p, 0.02, 0.28);
      this.post.setWarp(warp);
      this.background.setWarp(warp);
      this.post.setFlash(0);
      if (this.gate) this.gate.userData.setActive(0.8 + p * 0.4);
    } else {
      if (!w.cut) {
        w.cut = true;
        this.setAnchor(w.targetId, { instant: true });
        this.camera.quaternion.copy(w.endQuat);
        this.camera.fov = w.endFov;
        this.camera.updateProjectionMatrix();
        this.post.setFlash(1);
        this.post.setWarp(0);
        this.background.setWarp(0);
        if (this.gate) this.gate.userData.setActive(0);
      }
      const p = Math.min(1, (t - jumpEnd) / 0.52);
      this.post.setFlash(Math.pow(1 - p, 2.2));
      this.camera.fov = w.endFov + Math.sin(p * Math.PI) * 4;
      this.camera.updateProjectionMatrix();
      if (t >= w.dur) {
        this.post.setFlash(0);
        const resolve = w.resolve;
        this.warp = null;
        resolve?.();
      }
    }
  }
}
