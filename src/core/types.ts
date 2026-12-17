// src/core/types.ts
// Shared interfaces: fighter state, bone map, move data, input types.
// Pure data/interfaces only - zero logic, zero circular deps.

import type * as THREE from "three";

// ---------------------------------------------------------------------------
// Basic math-ish POD types (plain objects, not THREE classes, for move data)
// ---------------------------------------------------------------------------

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

export interface EulerLike {
  x: number;
  y: number;
  z: number;
}

// ---------------------------------------------------------------------------
// Normalized VRM bone interface - both real VRM and the fallback mannequin
// implement this so downstream rig/combat code never cares which one it has.
// ---------------------------------------------------------------------------

export type HumanBoneName =
  | "hips"
  | "spine"
  | "chest"
  | "upperChest"
  | "neck"
  | "head"
  | "leftShoulder"
  | "rightShoulder"
  | "leftUpperArm"
  | "rightUpperArm"
  | "leftLowerArm"
  | "rightLowerArm"
  | "leftHand"
  | "rightHand"
  | "leftUpperLeg"
  | "rightUpperLeg"
  | "leftLowerLeg"
  | "rightLowerLeg"
  | "leftFoot"
  | "rightFoot";

/** Cached rest-pose data for one bone, captured once right after load. */
export interface BoneRest {
  node: THREE.Object3D;
  restQuat: THREE.Quaternion;
  restPos: THREE.Vector3;
}

/** Exact world segment lengths cached once after loading, used by IK. */
export interface SegmentLengths {
  upperArmLen: number;
  lowerArmLen: number;
  upperLegLen: number;
  lowerLegLen: number;
  hipHeight: number;
}

export type ExpressionName =
  | "happy"
  | "angry"
  | "sad"
  | "relaxed"
  | "surprised"
  | "blink";

export interface ClipPlayOptions {
  loop?: boolean;
  timeScale?: number;
  fadeDuration?: number;
  restart?: boolean;
  clampWhenFinished?: boolean;
}

/** Normalized rig interface shared by real VRM instances, FBX clip rigs, and the fallback mannequin. */
export interface NormalizedRig {
  readonly root: THREE.Object3D;
  readonly bones: Partial<Record<HumanBoneName, BoneRest>>;
  readonly segments: SegmentLengths;
  /** True forward is always canonical +Z after normalization. */
  readonly isVRM: boolean;
  /** True when the rig is driven by baked AnimationClips (e.g. rigged FBX) instead of procedural IK. */
  readonly hasClips?: boolean;
  getBone(name: HumanBoneName): BoneRest | undefined;
  setExpression(name: ExpressionName, weight: number): void;
  playClip?(name: string, opts?: ClipPlayOptions): void;
  getClipDuration?(name: string): number;
  update(dt: number): void;
  dispose(): void;
}

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------

export type ButtonName = "P" | "K" | "S" | "HS" | "D" | "RC" | "BURST" | "FORGE";

/** Numpad notation: 1-9, 5 = neutral. Already facing-normalized. */
export type NumpadDir =
  | 1
  | 2
  | 3
  | 4
  | 5
  | 6
  | 7
  | 8
  | 9;

export interface InputFrame {
  dir: NumpadDir;
  pressed: Set<ButtonName>;
  /** Buttons that just went down this frame (edge). */
  justPressed: Set<ButtonName>;
}

export type MotionInput =
  | "236" // QCF
  | "623" // DP
  | "66" // dash
  | "44" // backdash
  | "214" // QCB (reserved)
  | "none";

// ---------------------------------------------------------------------------
// Fighter FSM
// ---------------------------------------------------------------------------

export type FighterStateName =
  | "IDLE"
  | "WALK_F"
  | "WALK_B"
  | "DASH"
  | "BACKDASH"
  | "CROUCH"
  | "JUMP_SQUAT"
  | "AIRBORNE"
  | "ATTACK_STARTUP"
  | "ATTACK_ACTIVE"
  | "ATTACK_RECOVERY"
  | "BLOCKSTUN"
  | "HITSTUN"
  | "LAUNCHED"
  | "KNOCKDOWN"
  | "WAKEUP"
  | "ROMAN_CANCEL"
  | "BURST"
  | "KO"
  | "VICTORY";

export type GuardType = "high" | "mid" | "low";
export type AttackChain =
  | "rightArm"
  | "leftArm"
  | "rightLeg"
  | "leftLeg"
  | "bothArms"
  | "head"
  | "projectile";

export interface MoveKeyframe {
  /** Normalized phase along this move's timeline, 0..1. */
  phase: number;
  /** Simulation frames to hold this pose (stepped/quantized evaluation). */
  holdFrames: number;
  hipsOffset: Vec3Like;
  spineRot: EulerLike;
  leftHand: Vec3Like;
  rightHand: Vec3Like;
  leftFoot: Vec3Like;
  rightFoot: Vec3Like;
  expression: ExpressionName | "none";
}

export interface MoveBlueprint {
  id: string;
  name: string;
  guardType: GuardType;
  startup: number;
  active: number;
  recovery: number;
  hitstop: number;
  counterHitstop: number;
  hitstun: number;
  blockstun: number;
  damage: number;
  chipDamage: number;
  tensionGain: number;
  knockback: { x: number; y: number };
  launch: boolean;
  knockdown: boolean;
  cancelRoutes: string[];
  invincibleFrames: number;
  activeChain: AttackChain;
  hitboxRadius: number;
  smearColor: string;
  isSpecial: boolean;
  isProjectile: boolean;
  projectileSpeed?: number;
  tensionCost?: number;
  keyframes: MoveKeyframe[];
  forgedCurve?: import("../forge/types.ts").ForgedCurveInput;
  forgedData?: import("../forge/types.ts").ForgedFrameData;
}

// ---------------------------------------------------------------------------
// Combat runtime
// ---------------------------------------------------------------------------

export type PlayerSide = "P1" | "P2";

export interface HitResult {
  attacker: PlayerSide;
  defender: PlayerSide;
  move: MoveBlueprint;
  isCounterHit: boolean;
  isBlocked: boolean;
  comboHitNumber: number;
}

export interface CapsuleSegment {
  a: THREE.Vector3;
  b: THREE.Vector3;
  radius: number;
}

export type MatchMode = "VS_AI" | "LOCAL_2P" | "TRAINING" | "ONLINE";

export interface RoundCallout {
  text: string;
  color: string;
  ttl: number;
}
