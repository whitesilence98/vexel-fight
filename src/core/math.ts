// src/core/math.ts
// Vector/quaternion helpers, segment distance, spring dampers.
// All hot-path functions take pre-allocated output params; module-scoped
// scratch temporaries are reused to avoid GC churn inside the 60Hz loop.

import * as THREE from "three";

export const FIXED_DT = 1 / 60;

// ---------------------------------------------------------------------------
// Scratch pool (module-scoped, reused every call - never allocate in loops)
// ---------------------------------------------------------------------------

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _v4 = new THREE.Vector3();
const _q1 = new THREE.Quaternion();
const _m1 = new THREE.Matrix4();

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Steep ease-out with slight overshoot, for GG-style snappy key poses. */
export function easeOutBack(t: number, overshoot = 1.70158): number {
  const c = overshoot;
  const x = clamp(t, 0, 1) - 1;
  return 1 + (c + 1) * x * x * x + c * x * x;
}

/** Simple quantized step: snaps t into N discrete pose-holds in [0,1]. */
export function quantizeStep(t: number, steps: number): number {
  if (steps <= 1) return t;
  return Math.round(clamp(t, 0, 1) * (steps - 1)) / (steps - 1);
}

/**
 * Closest distance between two 3D segments (a0-a1) and (b0-b1).
 * Writes nothing; pure read, returns scalar distance. Uses scratch vectors.
 * Standard closest-point-between-segments algorithm (Ericson, RTCD 5.1.9).
 */
export function segmentSegmentDistance(
  a0: THREE.Vector3,
  a1: THREE.Vector3,
  b0: THREE.Vector3,
  b1: THREE.Vector3
): number {
  const d1 = _v1.subVectors(a1, a0); // direction of segment A
  const d2 = _v2.subVectors(b1, b0); // direction of segment B
  const r = _v3.subVectors(a0, b0);

  const a = d1.dot(d1);
  const e = d2.dot(d2);
  const f = d2.dot(r);

  let s: number;
  let t: number;
  const EPS = 1e-8;

  if (a <= EPS && e <= EPS) {
    // Both segments degenerate to points.
    return r.length();
  }

  if (a <= EPS) {
    s = 0;
    t = clamp(f / e, 0, 1);
  } else {
    const c = d1.dot(r);
    if (e <= EPS) {
      t = 0;
      s = clamp(-c / a, 0, 1);
    } else {
      const b = d1.dot(d2);
      const denom = a * e - b * b;
      if (denom !== 0) {
        s = clamp((b * f - c * e) / denom, 0, 1);
      } else {
        s = 0;
      }
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = clamp(-c / a, 0, 1);
      } else if (t > 1) {
        t = 1;
        s = clamp((b - c) / a, 0, 1);
      }
    }
  }

  // closestA = a0 + d1 * s ; closestB = b0 + d2 * t
  const closestA = _v4.copy(d1).multiplyScalar(s).add(a0);
  const closestB = _v3.copy(d2).multiplyScalar(t).add(b0); // reuse _v3 (r no longer needed)
  return closestA.distanceTo(closestB);
}

/** Critically-damped spring step (semi-implicit), writes result into `outPos`/`outVel`. */
export function springDamp(
  outPos: { value: number },
  outVel: { value: number },
  target: number,
  stiffness: number,
  damping: number,
  dt: number
): void {
  const force = (target - outPos.value) * stiffness - outVel.value * damping;
  outVel.value += force * dt;
  outPos.value += outVel.value * dt;
}

/** Vector3 critically-damped spring, operates in-place on pos/vel THREE.Vector3. */
export function springDampVec3(
  pos: THREE.Vector3,
  vel: THREE.Vector3,
  target: THREE.Vector3,
  stiffness: number,
  damping: number,
  dt: number
): void {
  _v1.subVectors(target, pos).multiplyScalar(stiffness);
  _v1.addScaledVector(vel, -damping);
  vel.addScaledVector(_v1, dt);
  pos.addScaledVector(vel, dt);
}

/**
 * Converts a desired world-space rotation for `node` into a parent-local
 * quaternion delta applied on top of `restQuat`. Writes into `outDelta`.
 * This is the canonical way IK/pose code must ever touch bone rotation:
 *   bone.quaternion.copy(restQuat).multiply(outDelta)
 */
export function worldQuatToLocalDelta(
  node: THREE.Object3D,
  restQuat: THREE.Quaternion,
  worldQuat: THREE.Quaternion,
  outDelta: THREE.Quaternion
): void {
  const parent = node.parent;
  if (parent) {
    parent.getWorldQuaternion(_q1);
    _q1.invert();
    outDelta.copy(_q1).multiply(worldQuat);
  } else {
    outDelta.copy(worldQuat);
  }
  // outDelta is now the local-space rotation that achieves worldQuat.
  // The delta over rest is: restQuat^-1 * localTarget
  _q1.copy(restQuat).invert();
  outDelta.premultiply(_q1);
}

/** Safe normalize: returns zero vector untouched (no NaN) if length ~0. */
export function safeNormalize(v: THREE.Vector3): THREE.Vector3 {
  const len = v.length();
  if (len < 1e-6) {
    v.set(0, 0, 0);
    return v;
  }
  return v.multiplyScalar(1 / len);
}

/** Reusable matrix scratch exposed for rig code that must avoid allocation. */
export function scratchMatrix(): THREE.Matrix4 {
  return _m1;
}

export function scratchVec(i: 0 | 1 | 2 | 3): THREE.Vector3 {
  return i === 0 ? _v1 : i === 1 ? _v2 : i === 2 ? _v3 : _v4;
}
