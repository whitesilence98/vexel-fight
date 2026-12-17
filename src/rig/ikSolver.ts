// src/rig/ikSolver.ts
// Analytical 2-bone IK solver (Law of Cosines) with explicit pole vectors.
// Operates purely in world space, then writes results as local quaternion
// deltas over each bone's cached restQuat. No raw Euler overwrites, ever.
//
// Convention: for a bone B with child C, the bind/rest direction vector
// `aLocal = normalize(C.restPos)` is expressed in B's own local axes (the
// same frame restQuat operates in). This makes the solver bind-pose-agnostic
// (works for T-pose, A-pose, or any other avatar rest pose).
//
// ponytail: bone roll/twist around the limb axis is left at the minimal
// swing rotation (no explicit twist correction). Fine for capsule limbs and
// most VRM sleeves; add a twist term here if a specific avatar's forearm
// visibly untwists under IK.

import * as THREE from "three";
import type { BoneRest } from "../core/types.ts";
import { clamp, safeNormalize, worldQuatToLocalDelta } from "../core/math.ts";

export interface IKChainDef {
  upper: BoneRest;
  lower: BoneRest;
  end: BoneRest;
}

export interface IKResult {
  midWorld: THREE.Vector3;
  endWorld: THREE.Vector3;
}

// --- module-scoped scratch (reused every call, zero per-frame allocation) ---
const s_toTarget = new THREE.Vector3();
const s_dirToTarget = new THREE.Vector3();
const s_poleDir = new THREE.Vector3();
const s_planeNormal = new THREE.Vector3();
const s_bendDir = new THREE.Vector3();
const s_mid = new THREE.Vector3();
const s_endClamped = new THREE.Vector3();
const s_upperDir = new THREE.Vector3();
const s_lowerDir = new THREE.Vector3();
const s_aLocalUpper = new THREE.Vector3();
const s_aLocalLower = new THREE.Vector3();
const s_upperWorldQuat = new THREE.Quaternion();
const s_lowerWorldQuat = new THREE.Quaternion();
const s_restWorldQuat = new THREE.Quaternion();
const s_swingWorld = new THREE.Quaternion();
const s_curDir = new THREE.Vector3();
const s_delta = new THREE.Quaternion();
const s_fallbackUp = new THREE.Vector3(0, 1, 0);
const s_fallbackRight = new THREE.Vector3(1, 0, 0);
const result: IKResult = { midWorld: new THREE.Vector3(), endWorld: new THREE.Vector3() };

/**
 * Pure analytical solve. Writes into module-scoped `result` (copy out if you
 * need to retain it past the next call - the debug overlay/pose evaluator
 * both consume it immediately so this is safe).
 */
export function solveTwoBoneIK(
  rootWorldPos: THREE.Vector3,
  targetWorldPos: THREE.Vector3,
  poleWorldDir: THREE.Vector3,
  l1: number,
  l2: number
): IKResult {
  s_toTarget.subVectors(targetWorldPos, rootWorldPos);
  const rawDist = s_toTarget.length();

  // Hard reach clamp: guarantees zero NaN singularities (fully extended or
  // fully folded chains both stay numerically well-posed).
  const maxReach = (l1 + l2) * 0.998;
  const minReach = Math.abs(l1 - l2) + 0.002;
  const dist = clamp(rawDist, minReach, maxReach);

  if (rawDist < 1e-6) {
    s_dirToTarget.copy(s_fallbackUp).negate(); // degenerate: fall straight down
  } else {
    s_dirToTarget.copy(s_toTarget).multiplyScalar(1 / rawDist);
  }

  s_poleDir.copy(poleWorldDir);
  safeNormalize(s_poleDir);

  // Bend-plane normal from target direction and pole direction.
  s_planeNormal.crossVectors(s_dirToTarget, s_poleDir);
  if (s_planeNormal.lengthSq() < 1e-8) {
    // Pole is parallel/antiparallel to target dir: pick any stable perpendicular.
    s_planeNormal.crossVectors(s_dirToTarget, s_fallbackUp);
    if (s_planeNormal.lengthSq() < 1e-8) {
      s_planeNormal.crossVectors(s_dirToTarget, s_fallbackRight);
    }
  }
  safeNormalize(s_planeNormal);

  // Bend direction: perpendicular to target dir, inside the bend plane, biased toward pole.
  s_bendDir.crossVectors(s_planeNormal, s_dirToTarget);
  safeNormalize(s_bendDir);

  // Law of cosines: angle at root between upper-bone segment and the root->target line.
  const cosAngle0 = clamp((l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist), -1, 1);
  const angle0 = Math.acos(cosAngle0);

  s_mid
    .copy(s_dirToTarget)
    .multiplyScalar(l1 * Math.cos(angle0))
    .addScaledVector(s_bendDir, l1 * Math.sin(angle0))
    .add(rootWorldPos);

  s_endClamped.copy(s_dirToTarget).multiplyScalar(dist).add(rootWorldPos);

  result.midWorld.copy(s_mid);
  result.endWorld.copy(s_endClamped);
  return result;
}

/**
 * Full apply: solves IK, derives upper/lower world aim quaternions from each
 * bone's bind-pose child direction, converts to local deltas over restQuat,
 * writes bone.quaternion, and keeps matrixWorld current down the chain so the
 * lower bone's parent-local conversion sees the upper bone's new orientation.
 */
export function applyTwoBoneIK(
  chain: IKChainDef,
  rootWorldPos: THREE.Vector3,
  targetWorldPos: THREE.Vector3,
  poleWorldDir: THREE.Vector3,
  l1: number,
  l2: number
): IKResult {
  const ik = solveTwoBoneIK(rootWorldPos, targetWorldPos, poleWorldDir, l1, l2);

  s_aLocalUpper.copy(chain.lower.restPos);
  safeNormalize(s_aLocalUpper);
  s_aLocalLower.copy(chain.end.restPos);
  safeNormalize(s_aLocalLower);

  s_upperDir.subVectors(ik.midWorld, rootWorldPos);
  safeNormalize(s_upperDir);
  s_lowerDir.subVectors(ik.endWorld, ik.midWorld);
  safeNormalize(s_lowerDir);

  // Swing-from-rest-world-orientation: preserves each bone's native bind roll/twist
  // across both VRM 1.0 and Mixamo/FBX skeletons (no 180° shin/forearm flip).
  const upperNode = chain.upper.node;
  upperNode.quaternion.copy(chain.upper.restQuat);
  upperNode.updateMatrix();
  upperNode.updateMatrixWorld(false);
  upperNode.getWorldQuaternion(s_restWorldQuat);
  s_curDir.copy(s_aLocalUpper).applyQuaternion(s_restWorldQuat);
  safeNormalize(s_curDir);
  s_swingWorld.setFromUnitVectors(s_curDir, s_upperDir);
  s_upperWorldQuat.copy(s_swingWorld).multiply(s_restWorldQuat);

  worldQuatToLocalDelta(upperNode, chain.upper.restQuat, s_upperWorldQuat, s_delta);
  upperNode.quaternion.copy(chain.upper.restQuat).multiply(s_delta);
  upperNode.updateMatrix();
  upperNode.updateMatrixWorld(false);

  const lowerNode = chain.lower.node;
  lowerNode.quaternion.copy(chain.lower.restQuat);
  lowerNode.updateMatrix();
  lowerNode.updateMatrixWorld(false);
  lowerNode.getWorldQuaternion(s_restWorldQuat);
  s_curDir.copy(s_aLocalLower).applyQuaternion(s_restWorldQuat);
  safeNormalize(s_curDir);
  s_swingWorld.setFromUnitVectors(s_curDir, s_lowerDir);
  s_lowerWorldQuat.copy(s_swingWorld).multiply(s_restWorldQuat);

  worldQuatToLocalDelta(lowerNode, chain.lower.restQuat, s_lowerWorldQuat, s_delta);
  lowerNode.quaternion.copy(chain.lower.restQuat).multiply(s_delta);
  lowerNode.updateMatrix();
  lowerNode.updateMatrixWorld(false);

  return ik;
}
