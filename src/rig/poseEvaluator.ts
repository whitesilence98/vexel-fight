// src/rig/poseEvaluator.ts
// Stepped Guilty Gear-style pose synthesizer: idle breathing, walk/dash/
// backdash locomotion cycles, crouch/foot-locking, and quantized key-pose
// evaluation for attacks (Windup -> Snap/Apex -> Hold -> Follow-Through).
//
// This module is purely functional per-tick: given a rig + fighter pose
// context, it writes target hand/foot/hips/spine values and calls into the
// IK solver. It never allocates per tick (module-scoped scratch only).

import * as THREE from "three";
import type { MoveBlueprint, MoveKeyframe, NormalizedRig } from "../core/types.ts";
import { applyTwoBoneIK } from "./ikSolver.ts";
import { clamp, easeOutBack, quantizeStep, worldQuatToLocalDelta } from "../core/math.ts";

export type LocomotionMode =
  | "idle"
  | "walkF"
  | "walkB"
  | "dash"
  | "backdash"
  | "crouch"
  | "jumpSquat"
  | "airborne";

export interface PoseContext {
  rig: NormalizedRig;
  /** +1 facing right, -1 facing left. */
  facing: 1 | -1;
  /** Fighter root world position (hips anchor on the floor plane). */
  rootPos: THREE.Vector3;
  mode: LocomotionMode;
  /** Seconds elapsed, used for idle sinusoids. */
  time: number;
  /** 0..1 crouch amount (also used during landing squats). */
  crouchAmount: number;
  /** 0..1 walk/dash cycle phase, advanced by caller based on distance moved. */
  cyclePhase: number;
  isGrounded: boolean;
  /** Active attack context, or null when not attacking. */
  attack: AttackPoseContext | null;
  /** Normalized opponent chest direction, fighter-local, for neck/head aim. */
  opponentDirLocal: THREE.Vector3 | null;
}

export interface AttackPoseContext {
  move: MoveBlueprint;
  /** Elapsed frames since move start (startup+active+recovery continuous counter). */
  elapsedFrames: number;
}

const FOOT_SOLE_HEIGHT = 0.02;

// --- scratch (module scoped, zero per-tick allocation) ---
const s_targetL = new THREE.Vector3();
const s_targetR = new THREE.Vector3();
const s_rootWorld = new THREE.Vector3();
const s_poleForward = new THREE.Vector3();
const s_poleDown = new THREE.Vector3();
const s_hipsWorld = new THREE.Vector3();
const s_shoulderWorld = new THREE.Vector3();
const s_spineDelta = new THREE.Quaternion();
const s_neckWorldQuat = new THREE.Quaternion();
const s_lookDir = new THREE.Vector3();
const s_forwardLocal = new THREE.Vector3();
const s_euler = new THREE.Euler();
const s_identityQuat = new THREE.Quaternion();
const s_defaultLeftHand = new THREE.Vector3();
const s_defaultRightHand = new THREE.Vector3();
const s_defaultLeftFoot = new THREE.Vector3();
const s_defaultRightFoot = new THREE.Vector3();

/** Resolves a world-space IK target from either an active move keyframe or a default local offset. */
function resolveIKTarget(
  out: THREE.Vector3,
  facing: 1 | -1,
  hipsWorld: THREE.Vector3,
  kfVal: { x: number; y: number; z: number } | undefined,
  defaultLocal: THREE.Vector3
): void {
  if (kfVal) {
    out.set(kfVal.x * facing, kfVal.y, kfVal.z).add(hipsWorld);
  } else {
    out.set(defaultLocal.x * facing + hipsWorld.x, defaultLocal.y + hipsWorld.y, defaultLocal.z + hipsWorld.z);
  }
}

function lerpKeyframes(a: MoveKeyframe, b: MoveKeyframe, t: number): MoveKeyframe {
  const lv = (x: number, y: number) => x + (y - x) * t;
  const lvec = (x: { x: number; y: number; z: number }, y: typeof x) => ({
    x: lv(x.x, y.x),
    y: lv(x.y, y.y),
    z: lv(x.z, y.z),
  });
  return {
    phase: lv(a.phase, b.phase),
    holdFrames: b.holdFrames,
    hipsOffset: lvec(a.hipsOffset, b.hipsOffset),
    spineRot: lvec(a.spineRot, b.spineRot),
    leftHand: lvec(a.leftHand, b.leftHand),
    rightHand: lvec(a.rightHand, b.rightHand),
    leftFoot: lvec(a.leftFoot, b.leftFoot),
    rightFoot: lvec(a.rightFoot, b.rightFoot),
    expression: t < 0.5 ? a.expression : b.expression,
  };
}

/**
 * Samples a move's keyframe array at normalized time `u` (0..1), applying
 * GG-style quantized pose stepping (2-3 discrete steps) with a steep
 * ease-out-back snap into each held pose rather than smooth interpolation.
 */
export function sampleMoveKeyframes(move: MoveBlueprint, u: number): MoveKeyframe {
  const kfs = move.keyframes;
  if (kfs.length === 0) {
    throw new Error(`Move ${move.id} has no keyframes`);
  }
  if (kfs.length === 1) return kfs[0]!;

  const uc = clamp(u, 0, 1);
  let i = 0;
  while (i < kfs.length - 2 && kfs[i + 1]!.phase <= uc) i++;
  const a = kfs[i]!;
  const b = kfs[i + 1] ?? a;
  const span = Math.max(b.phase - a.phase, 1e-6);
  const localT = clamp((uc - a.phase) / span, 0, 1);

  // Quantize into 3 discrete pose-steps within this segment, then snap each
  // step with ease-out-back so the limb "pops" into position rather than
  // gliding - the core GG limited-animation key-pose look.
  const stepped = quantizeStep(localT, 3);
  const snapped = easeOutBack(stepped);
  return lerpKeyframes(a, b, clamp(snapped, 0, 1));
}

/** Idle breathing: chest pitch sinusoid + hips bob + guard sway. Writes into keyframe-shaped out. */
function idlePose(time: number): { hipsBob: number; chestPitch: number; swayX: number } {
  return {
    hipsBob: Math.sin(time * 1.6) * 0.012,
    chestPitch: Math.sin(time * 1.6 + 0.3) * 0.035,
    swayX: Math.sin(time * 1.1) * 0.015,
  };
}

/** Analytical foot-arc cycle for walk/dash: planted-stance + lifted-swing phases. */
function footArc(phase01: number, strideLen: number, liftHeight: number): { x: number; y: number } {
  // phase01 in [0,1): first half = this foot swings forward+up, second half = planted (drags back to neutral).
  const p = ((phase01 % 1) + 1) % 1;
  if (p < 0.5) {
    const t = p / 0.5;
    const eased = easeOutBack(t, 0.9);
    return { x: (eased - 0.5) * strideLen, y: Math.sin(t * Math.PI) * liftHeight };
  }
  const t = (p - 0.5) / 0.5;
  return { x: (0.5 - t) * strideLen, y: 0 };
}

/**
 * Evaluates one tick of procedural pose and writes it directly onto the rig
 * via IK solves + direct spine/neck/head quaternion deltas.
 */
export function evaluatePose(ctx: PoseContext): void {
  const { rig, facing } = ctx;
  const hips = rig.getBone("hips");
  const chest = rig.getBone("chest");
  const upperChest = rig.getBone("upperChest") ?? chest;
  const neck = rig.getBone("neck");
  const head = rig.getBone("head");
  if (!hips || !chest) return;

  const seg = rig.segments;

  // --- Hips vertical offset: crouch + idle bob + attack keyframe offset ---
  let hipsY = ctx.rootPos.y + seg.hipHeight * (1 - ctx.crouchAmount * 0.35);
  let hipsBobX = 0;
  let chestPitch = 0;
  let activeKf: MoveKeyframe | null = null;

  if (ctx.attack) {
    const move = ctx.attack.move;
    const totalFrames = Math.max(move.startup + move.active + move.recovery, 1);
    const u = clamp(ctx.attack.elapsedFrames / totalFrames, 0, 1);
    activeKf = sampleMoveKeyframes(move, u);
    hipsY += activeKf.hipsOffset.y;
    hipsBobX = activeKf.hipsOffset.x * facing;
    chestPitch = activeKf.spineRot.x;
  } else if (ctx.mode === "idle") {
    const idle = idlePose(ctx.time);
    hipsY += idle.hipsBob;
    hipsBobX = idle.swayX * facing;
    chestPitch = idle.chestPitch;
  } else if (ctx.mode === "dash") {
    chestPitch = THREE.MathUtils.degToRad(35); // aggressive forward lean
  } else if (ctx.mode === "backdash") {
    chestPitch = THREE.MathUtils.degToRad(-8);
  }

  hips.node.position.set(hipsBobX, hipsY - ctx.rootPos.y, 0);
  hips.node.updateMatrix();
  hips.node.updateMatrixWorld(false);

  // --- Spine/chest pitch + counter-twist as a local delta over restQuat ---
  s_euler.set(chestPitch, 0, 0);
  s_spineDelta.setFromEuler(s_euler);
  chest.node.quaternion.copy(chest.restQuat).multiply(s_spineDelta);
  chest.node.updateMatrix();
  chest.node.updateMatrixWorld(false);

  if (upperChest && upperChest !== chest) {
    upperChest.node.updateMatrixWorld(false);
  }

  // --- Neck/head aim toward opponent chest (locked orientation) ---
  if (neck && head && ctx.opponentDirLocal) {
    s_lookDir.copy(ctx.opponentDirLocal);
    if (s_lookDir.lengthSq() > 1e-6) {
      s_forwardLocal.set(0, 0, 1);
      s_neckWorldQuat.setFromUnitVectors(s_forwardLocal, s_lookDir.normalize());
      worldQuatToLocalDelta(neck.node, neck.restQuat, s_neckWorldQuat, s_spineDelta);
      // Limit neck twist influence so it doesn't look unnatural.
      s_spineDelta.slerp(s_identityQuat, 0.55);
      neck.node.quaternion.copy(neck.restQuat).multiply(s_spineDelta);
      neck.node.updateMatrix();
      neck.node.updateMatrixWorld(false);
    }
  }

  // --- Arms & legs via IK ---
  const leftShoulder = rig.getBone("leftShoulder") ?? rig.getBone("leftUpperArm");
  const rightShoulder = rig.getBone("rightShoulder") ?? rig.getBone("rightUpperArm");
  const leftUpperArm = rig.getBone("leftUpperArm");
  const rightUpperArm = rig.getBone("rightUpperArm");
  const leftLowerArm = rig.getBone("leftLowerArm");
  const rightLowerArm = rig.getBone("rightLowerArm");
  const leftHand = rig.getBone("leftHand");
  const rightHand = rig.getBone("rightHand");
  const leftUpperLeg = rig.getBone("leftUpperLeg");
  const rightUpperLeg = rig.getBone("rightUpperLeg");
  const leftLowerLeg = rig.getBone("leftLowerLeg");
  const rightLowerLeg = rig.getBone("rightLowerLeg");
  const leftFoot = rig.getBone("leftFoot");
  const rightFoot = rig.getBone("rightFoot");

  hips.node.getWorldPosition(s_hipsWorld);

  // Guard-sway idle hand targets (fighter-local, mirrored by facing).
  const idleGuard = ctx.mode === "idle" ? Math.sin(ctx.time * 1.6) * 0.02 : 0;
  const resolveTarget = (
    out: THREE.Vector3,
    kfVal: { x: number; y: number; z: number } | undefined,
    defaultLocal: THREE.Vector3
  ): void => resolveIKTarget(out, facing, s_hipsWorld, activeKf ? kfVal : undefined, defaultLocal);

  // Default guard-stance local offsets from hips.
  const defaultLeftHand = s_defaultLeftHand.set(-0.28, 0.42 + idleGuard, 0.22);
  const defaultRightHand = s_defaultRightHand.set(0.28, 0.42 - idleGuard, 0.22);
  const defaultLeftFoot = s_defaultLeftFoot.set(-0.18, -seg.hipHeight + FOOT_SOLE_HEIGHT, 0);
  const defaultRightFoot = s_defaultRightFoot.set(0.18, -seg.hipHeight + FOOT_SOLE_HEIGHT, 0);

  // Locomotion foot-arc overrides default feet when walking/dashing.
  if (!activeKf && (ctx.mode === "walkF" || ctx.mode === "walkB" || ctx.mode === "dash" || ctx.mode === "backdash")) {
    const strideLen = ctx.mode === "dash" ? 0.55 : ctx.mode === "backdash" ? 0.4 : 0.28;
    const liftHeight = ctx.mode === "backdash" ? 0.18 : 0.08;
    const left = footArc(ctx.cyclePhase, strideLen, liftHeight);
    const right = footArc(ctx.cyclePhase + 0.5, strideLen, liftHeight);
    defaultLeftFoot.x = -0.18 + left.x * facing;
    defaultLeftFoot.y = -seg.hipHeight + FOOT_SOLE_HEIGHT + left.y;
    defaultRightFoot.x = 0.18 + right.x * facing;
    defaultRightFoot.y = -seg.hipHeight + FOOT_SOLE_HEIGHT + right.y;
  }

  if (ctx.crouchAmount > 0.01) {
    defaultLeftFoot.y = Math.max(defaultLeftFoot.y, -seg.hipHeight * (1 - ctx.crouchAmount * 0.35) + FOOT_SOLE_HEIGHT);
    defaultRightFoot.y = Math.max(defaultRightFoot.y, -seg.hipHeight * (1 - ctx.crouchAmount * 0.35) + FOOT_SOLE_HEIGHT);
  }

  s_poleForward.set(0, 0.15, facing * 1.0); // elbows bend outward/back
  s_poleDown.set(0, -1, facing * 0.35); // knees bend forward in facing direction

  if (leftShoulder && leftUpperArm && leftLowerArm && leftHand) {
    resolveTarget(s_targetL, activeKf?.leftHand, defaultLeftHand);
    leftShoulder.node.getWorldPosition(s_shoulderWorld);
    applyTwoBoneIK(
      { upper: leftUpperArm, lower: leftLowerArm, end: leftHand },
      s_shoulderWorld,
      s_targetL,
      s_poleForward,
      seg.upperArmLen,
      seg.lowerArmLen
    );
  }
  if (rightShoulder && rightUpperArm && rightLowerArm && rightHand) {
    resolveTarget(s_targetR, activeKf?.rightHand, defaultRightHand);
    rightShoulder.node.getWorldPosition(s_shoulderWorld);
    applyTwoBoneIK(
      { upper: rightUpperArm, lower: rightLowerArm, end: rightHand },
      s_shoulderWorld,
      s_targetR,
      s_poleForward,
      seg.upperArmLen,
      seg.lowerArmLen
    );
  }

  if (leftUpperLeg && leftLowerLeg && leftFoot) {
    resolveTarget(s_targetL, activeKf?.leftFoot, defaultLeftFoot);
    s_targetL.y = Math.max(s_targetL.y, FOOT_SOLE_HEIGHT);
    leftUpperLeg.node.getWorldPosition(s_rootWorld);
    applyTwoBoneIK(
      { upper: leftUpperLeg, lower: leftLowerLeg, end: leftFoot },
      s_rootWorld,
      s_targetL,
      s_poleDown,
      seg.upperLegLen,
      seg.lowerLegLen
    );
  }
  if (rightUpperLeg && rightLowerLeg && rightFoot) {
    resolveTarget(s_targetR, activeKf?.rightFoot, defaultRightFoot);
    s_targetR.y = Math.max(s_targetR.y, FOOT_SOLE_HEIGHT);
    rightUpperLeg.node.getWorldPosition(s_rootWorld);
    applyTwoBoneIK(
      { upper: rightUpperLeg, lower: rightLowerLeg, end: rightFoot },
      s_rootWorld,
      s_targetR,
      s_poleDown,
      seg.upperLegLen,
      seg.lowerLegLen
    );
  }

  // --- Expression from active keyframe ---
  if (activeKf && activeKf.expression !== "none") {
    rig.setExpression(activeKf.expression, 1);
  }
}
