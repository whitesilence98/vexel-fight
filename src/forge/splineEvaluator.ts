// src/forge/splineEvaluator.ts
// IK Spline Evaluator for Parametric Move Forging.
// Drives any VRM 1.0 / NormalizedRig along an exact-Apex quadratic Bezier with
// 60Hz stepped anime timing, automatic root lunge, torso counter-torque,
// counter-balance limb motion, and stable pole vectors.

import * as THREE from "three";
import { clamp, safeNormalize, worldQuatToLocalDelta } from "../core/math.ts";
import type { BoneRest, NormalizedRig } from "../core/types.ts";
import { applyTwoBoneIK } from "../rig/ikSolver.ts";
import {
  evaluateExactApexBezier,
  type ForgeLimb,
  type ForgedCurveInput,
  type ForgedFrameData,
  type Vec2,
} from "./types.ts";

export interface ForgedPoseContext {
  rig: NormalizedRig;
  facing: 1 | -1;
  rootPos: THREE.Vector3;
  curve: ForgedCurveInput;
  frameData: ForgedFrameData;
  elapsedFrames: number;
}

const MAX_SPINE_PITCH = THREE.MathUtils.degToRad(28);
const FOOT_SOLE_HEIGHT = 0.02;

// Module-scoped scratch (zero per-frame allocation)
const s_pos: Vec2 = { u: 0, v: 0 };
const s_tan: Vec2 = { u: 0, v: 0 };
const s_socketWorld = new THREE.Vector3();
const s_targetWorld = new THREE.Vector3();
const s_clampedTarget = new THREE.Vector3();
const s_toTarget = new THREE.Vector3();
const s_pole = new THREE.Vector3();
const s_counterTarget = new THREE.Vector3();
const s_hipsWorld = new THREE.Vector3();
const s_footTargetL = new THREE.Vector3();
const s_footTargetR = new THREE.Vector3();
const s_euler = new THREE.Euler();
const s_quatDelta = new THREE.Quaternion();
const s_boneRestWorld = new THREE.Quaternion();
const s_desiredWorld = new THREE.Quaternion();
const s_localDelta = new THREE.Quaternion();

/** Applies a world-space rotation delta on top of a bone's rest orientation. */
function applyWorldDeltaOverRest(bone: BoneRest, worldDelta: THREE.Quaternion): void {
  bone.node.quaternion.copy(bone.restQuat);
  bone.node.updateMatrix();
  bone.node.updateMatrixWorld(false);
  bone.node.getWorldQuaternion(s_boneRestWorld);
  s_desiredWorld.copy(worldDelta).multiply(s_boneRestWorld);
  worldQuatToLocalDelta(bone.node, bone.restQuat, s_desiredWorld, s_localDelta);
  bone.node.quaternion.copy(bone.restQuat).multiply(s_localDelta);
  bone.node.updateMatrix();
  bone.node.updateMatrixWorld(false);
}

/** Returns limb segment lengths (l1, l2) and R_max = l1 + l2. */
export function getLimbLengths(
  rig: NormalizedRig,
  limb: ForgeLimb
): { l1: number; l2: number; rMax: number; isLeg: boolean } {
  const isLeg = limb === "rightLeg" || limb === "leftLeg";
  const l1 = isLeg ? rig.segments.upperLegLen : rig.segments.upperArmLen;
  const l2 = isLeg ? rig.segments.lowerLegLen : rig.segments.lowerArmLen;
  return { l1, l2, rMax: Math.max(l1 + l2, 0.25), isLeg };
}

/**
 * Stepped Anime Time Warping (60Hz):
 * - Startup (0 -> F_start): t in [0.00, 0.32], 2-frame quantized ease-in hold,
 *   snapping rapidly in the final 2 frames.
 * - Active (F_start -> F_start + F_act): t in [0.32, 0.78], near-linear peak
 *   velocity sweeping right through P1 (t = 0.5).
 * - Recovery (F_start + F_act -> F_total): t in [0.78, 1.00], 2-frame quantized
 *   steep ease-out deceleration into P2.
 */
export function mapFrameToSplineT(
  elapsedFrames: number,
  data: ForgedFrameData
): { t: number; phase: "startup" | "active" | "recovery"; recoveryReturn: number } {
  const fStart = Math.max(data.startup, 1);
  const fAct = Math.max(data.active, 1);
  const fRec = Math.max(data.recovery, 1);

  if (elapsedFrames <= fStart) {
    // Final 2 frames snap smoothly toward active entry; earlier frames hold on 2-frame steps
    const remaining = fStart - elapsedFrames;
    const rawU = clamp(elapsedFrames / fStart, 0, 1);
    let warped: number;
    if (remaining <= 2) {
      warped = 0.25 + 0.75 * Math.pow(rawU, 2.2);
    } else {
      const qFrame = Math.floor(elapsedFrames / 2) * 2;
      const qU = clamp(qFrame / fStart, 0, 1);
      warped = Math.pow(qU, 2.8) * 0.65;
    }
    return { t: warped * 0.32, phase: "startup", recoveryReturn: 0 };
  }

  const activeFrame = elapsedFrames - fStart;
  if (activeFrame <= fAct) {
    const u = clamp(activeFrame / fAct, 0, 1);
    return { t: 0.32 + u * (0.78 - 0.32), phase: "active", recoveryReturn: 0 };
  }

  const recFrame = elapsedFrames - fStart - fAct;
  const qRec = Math.floor(recFrame / 2) * 2;
  const u = clamp(qRec / fRec, 0, 1);
  const easeOut = 1 - Math.pow(1 - u, 3);
  const returnBlend = u > 0.55 ? clamp((u - 0.55) / 0.45, 0, 1) : 0;
  return { t: 0.78 + easeOut * 0.22, phase: "recovery", recoveryReturn: returnBlend };
}

function getChainBones(
  rig: NormalizedRig,
  limb: ForgeLimb
): { upper: BoneRest; lower: BoneRest; end: BoneRest } | null {
  if (limb === "rightArm") {
    const upper = rig.getBone("rightUpperArm");
    const lower = rig.getBone("rightLowerArm");
    const end = rig.getBone("rightHand");
    return upper && lower && end ? { upper, lower, end } : null;
  }
  if (limb === "leftArm") {
    const upper = rig.getBone("leftUpperArm");
    const lower = rig.getBone("leftLowerArm");
    const end = rig.getBone("leftHand");
    return upper && lower && end ? { upper, lower, end } : null;
  }
  if (limb === "rightLeg") {
    const upper = rig.getBone("rightUpperLeg");
    const lower = rig.getBone("rightLowerLeg");
    const end = rig.getBone("rightFoot");
    return upper && lower && end ? { upper, lower, end } : null;
  }
  const upper = rig.getBone("leftUpperLeg");
  const lower = rig.getBone("leftLowerLeg");
  const end = rig.getBone("leftFoot");
  return upper && lower && end ? { upper, lower, end } : null;
}

/**
 * Evaluates and applies the forged spline pose onto `rig`.
 * Returns the computed forward lunge offset applied to `rig.root.position.x`.
 */
export function evaluateForgedSplinePose(ctx: ForgedPoseContext): number {
  const { rig, facing, rootPos, curve, frameData, elapsedFrames } = ctx;
  const { t, phase, recoveryReturn } = mapFrameToSplineT(elapsedFrames, frameData);
  return applySplineAtT(rig, facing, rootPos, curve, frameData, t, phase, recoveryReturn);
}

/**
 * Freezes a rig (e.g., translucent ghost silhouette) strictly at Apex (P1, t = 0.5).
 */
export function evaluateApexGhostPose(
  rig: NormalizedRig,
  curve: ForgedCurveInput,
  frameData: ForgedFrameData,
  facing: 1 | -1,
  rootPos: THREE.Vector3
): number {
  return applySplineAtT(rig, facing, rootPos, curve, frameData, 0.5, "active", 0);
}

function applySplineAtT(
  rig: NormalizedRig,
  facing: 1 | -1,
  rootPos: THREE.Vector3,
  curve: ForgedCurveInput,
  frameData: ForgedFrameData,
  t: number,
  phase: "startup" | "active" | "recovery",
  recoveryReturn: number
): number {
  const { l1, l2, rMax, isLeg } = getLimbLengths(rig, curve.limb);
  const hipH = rig.segments.hipHeight;

  // Reset root to base combat position & facing (matching FighterFSM)
  rig.root.position.copy(rootPos);
  const rootYaw = rig.hasClips
    ? (facing === 1 ? 0 : -Math.PI * 0.76)
    : (facing === 1 ? 0 : Math.PI);
  rig.root.rotation.set(0, rootYaw, 0);

  // Clear leftover clip rotations on upper-body IK joints (keep FBX legs/head intact on arm strikes)
  const resetBones = isLeg || !rig.hasClips
    ? (["leftShoulder", "rightShoulder", "neck", "head", "leftHand", "rightHand", "leftFoot", "rightFoot"] as const)
    : (["leftShoulder", "rightShoulder", "leftHand", "rightHand"] as const);
  for (const name of resetBones) {
    const b = rig.getBone(name);
    if (b) b.node.quaternion.copy(b.restQuat);
  }
  rig.root.updateMatrixWorld(true);

  evaluateExactApexBezier(curve.p0, curve.p1, curve.p2, t, s_pos, s_tan);

  // Facing mirror: negate u when facing left (-1)
  s_targetWorld.set(
    rootPos.x + facing * s_pos.u * rMax,
    Math.max(FOOT_SOLE_HEIGHT, s_pos.v * hipH),
    rootPos.z
  );

  // Locate striking socket in world space
  const strikeChain = getChainBones(rig, curve.limb);
  if (!strikeChain) return 0;

  strikeChain.upper.node.getWorldPosition(s_socketWorld);

  // 1. Lunge Decomposition
  const rawDist = s_targetWorld.distanceTo(s_socketWorld);
  const softLimit = 0.95 * rMax;
  let lungeOffset = 0;
  let spinePitch = 0;

  if (curve.allowLunge && rawDist > softLimit) {
    const excess = rawDist - softLimit;
    const bleed = 1 - recoveryReturn * 0.7;
    lungeOffset = excess * bleed;
    rig.root.position.x = rootPos.x + facing * lungeOffset;
    spinePitch = clamp((excess / rMax) * 0.65, 0, MAX_SPINE_PITCH) * bleed;
  }

  // 2. Pelvis & Chest Twist proportional to horizontal velocity B'_x(t) (world-space delta)
  const velX = clamp(s_tan.u, -2.5, 2.5);
  const twistScale = 1 - recoveryReturn;
  const hips = rig.getBone("hips");
  const spine = rig.getBone("spine");
  const chest = rig.getBone("chest");

  if (hips && (!rig.hasClips || isLeg)) {
    hips.node.position.copy(hips.restPos);
    s_euler.set(0, velX * 0.14 * facing * twistScale, 0, "YXZ");
    s_quatDelta.setFromEuler(s_euler);
    applyWorldDeltaOverRest(hips, s_quatDelta);
  }
  if (spine) {
    s_euler.set(0, velX * 0.12 * facing * twistScale, -facing * spinePitch, "YXZ");
    s_quatDelta.setFromEuler(s_euler);
    applyWorldDeltaOverRest(spine, s_quatDelta);
  }
  if (chest) {
    s_euler.set(0, velX * 0.18 * facing * twistScale, -facing * spinePitch * 0.5, "YXZ");
    s_quatDelta.setFromEuler(s_euler);
    applyWorldDeltaOverRest(chest, s_quatDelta);
  }

  rig.root.updateMatrixWorld(true);
  strikeChain.upper.node.getWorldPosition(s_socketWorld);

  // Clamp final 2-bone IK target to 0.995 R_max so elbows/knees never hyper-extend
  s_toTarget.subVectors(s_targetWorld, s_socketWorld);
  const clampedDist = Math.min(s_toTarget.length(), 0.995 * rMax);
  safeNormalize(s_toTarget);
  s_clampedTarget.copy(s_socketWorld).addScaledVector(s_toTarget, clampedDist);

  // 4. Pole-Vector Stability
  if (isLeg) {
    // Rotate knee pole smoothly toward apex tangent so roundhouses open the hip
    // while straight thrust kicks drive the knee vertically.
    const apexX = frameData.launchDir.x * facing;
    const apexY = frameData.launchDir.y;
    s_pole.set(apexX * 0.75 + facing * 0.35, Math.max(0.25, apexY * 0.6 + 0.4), curve.limb === "rightLeg" ? 0.45 : -0.45);
  } else {
    // Keep elbow pole pointing outward and behind the torso
    const sideSign = curve.limb === "rightArm" ? 1 : -1;
    s_pole.set(-facing * 0.6, -0.45, sideSign * 0.75);
  }
  safeNormalize(s_pole);

  applyTwoBoneIK(strikeChain, s_socketWorld, s_clampedTarget, s_pole, l1, l2);

  // 3. Counter-Balance Limb (non-striking arm moves opposite strike delta: -0.45)
  const counterLimb: ForgeLimb =
    curve.limb === "rightArm" ? "leftArm" : "rightArm";
  const counterChain = getChainBones(rig, counterLimb);
  if (counterChain) {
    counterChain.upper.node.getWorldPosition(s_socketWorld);
    const armLen = rig.segments.upperArmLen + rig.segments.lowerArmLen;
    s_counterTarget.set(
      s_socketWorld.x - facing * s_pos.u * armLen * 0.45,
      clamp(s_socketWorld.y - (s_pos.v - 1.1) * hipH * 0.45, 0.35 * hipH, 1.55 * hipH),
      s_socketWorld.z + (counterLimb === "rightArm" ? 0.18 : -0.18)
    );
    s_pole.set(-facing * 0.5, -0.6, counterLimb === "rightArm" ? 0.65 : -0.65);
    safeNormalize(s_pole);
    applyTwoBoneIK(
      counterChain,
      s_socketWorld,
      s_counterTarget,
      s_pole,
      rig.segments.upperArmLen,
      rig.segments.lowerArmLen
    );
  }

  // Plant non-striking feet on the floor (skip on FBX arm strikes so idle leg stance stays natural)
  if (!rig.hasClips || isLeg) {
    if (hips) hips.node.getWorldPosition(s_hipsWorld);
    const stanceHalf = 0.24;
    if (curve.limb !== "leftLeg") {
      const leftLeg = getChainBones(rig, "leftLeg");
      if (leftLeg) {
        leftLeg.upper.node.getWorldPosition(s_socketWorld);
        s_footTargetL.set(rig.root.position.x - facing * stanceHalf, FOOT_SOLE_HEIGHT, -0.1);
        s_pole.set(facing, 0.15, -0.2);
        safeNormalize(s_pole);
        applyTwoBoneIK(leftLeg, s_socketWorld, s_footTargetL, s_pole, rig.segments.upperLegLen, rig.segments.lowerLegLen);
      }
    }
    if (curve.limb !== "rightLeg") {
      const rightLeg = getChainBones(rig, "rightLeg");
      if (rightLeg) {
        rightLeg.upper.node.getWorldPosition(s_socketWorld);
        s_footTargetR.set(rig.root.position.x + facing * stanceHalf, FOOT_SOLE_HEIGHT, 0.1);
        s_pole.set(facing, 0.15, 0.2);
        safeNormalize(s_pole);
        applyTwoBoneIK(rightLeg, s_socketWorld, s_footTargetR, s_pole, rig.segments.upperLegLen, rig.segments.lowerLegLen);
      }
    }
  }

  // VRM expression: set angry during Startup anticipation
  if (phase === "startup") {
    rig.setExpression("angry", 1);
  } else {
    rig.setExpression("angry", 0);
  }

  return lungeOffset;
}
