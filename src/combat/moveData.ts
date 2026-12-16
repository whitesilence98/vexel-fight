// src/combat/moveData.ts
// Complete parametric Guilty Gear-style moveset blueprints. Pure data: every
// move is startup/active/recovery frames + a small keyframe array consumed
// by poseEvaluator's stepped key-pose sampler. All offsets are fighter-local
// (x mirrored by facing, y up, z toward/away camera) relative to hips.

import type { MoveBlueprint, MoveKeyframe } from "../core/types.ts";

function kf(partial: Partial<MoveKeyframe> & { phase: number }): MoveKeyframe {
  return {
    phase: partial.phase,
    holdFrames: partial.holdFrames ?? 2,
    hipsOffset: partial.hipsOffset ?? { x: 0, y: 0, z: 0 },
    spineRot: partial.spineRot ?? { x: 0, y: 0, z: 0 },
    leftHand: partial.leftHand ?? { x: -0.28, y: 0.42, z: 0.22 },
    rightHand: partial.rightHand ?? { x: 0.28, y: 0.42, z: 0.22 },
    leftFoot: partial.leftFoot ?? { x: -0.18, y: 0.02, z: 0 },
    rightFoot: partial.rightFoot ?? { x: 0.18, y: 0.02, z: 0 },
    expression: partial.expression ?? "none",
  };
}

/** Standard 4-phase GG pose arc: Windup -> Snap/Apex -> Hold -> Follow-Through. */
function strikeArc(opts: {
  windupHand: { x: number; y: number; z: number };
  snapHand: { x: number; y: number; z: number };
  followHand: { x: number; y: number; z: number };
  arm: "left" | "right";
  spineWindup: { x: number; y: number; z: number };
  spineSnap: { x: number; y: number; z: number };
  hipsWindup?: { x: number; y: number; z: number };
  hipsSnap?: { x: number; y: number; z: number };
  expression?: MoveKeyframe["expression"];
}): MoveKeyframe[] {
  const handKey = opts.arm === "right" ? "rightHand" : "leftHand";
  const idleOther = opts.arm === "right" ? "leftHand" : "rightHand";
  const idleOtherVal = { x: opts.arm === "right" ? -0.28 : 0.28, y: 0.42, z: 0.22 };
  return [
    kf({
      phase: 0,
      holdFrames: 3,
      spineRot: opts.spineWindup,
      hipsOffset: opts.hipsWindup ?? { x: -0.03, y: 0, z: 0 },
      [handKey]: opts.windupHand,
      [idleOther]: idleOtherVal,
      expression: opts.expression ?? "angry",
    } as Partial<MoveKeyframe> & { phase: number }),
    kf({
      phase: 0.35,
      holdFrames: 2,
      spineRot: opts.spineSnap,
      hipsOffset: opts.hipsSnap ?? { x: 0.08, y: 0, z: 0 },
      [handKey]: opts.snapHand,
      [idleOther]: idleOtherVal,
      expression: opts.expression ?? "angry",
    } as Partial<MoveKeyframe> & { phase: number }),
    kf({
      phase: 0.55,
      holdFrames: 3,
      spineRot: opts.spineSnap,
      hipsOffset: opts.hipsSnap ?? { x: 0.08, y: 0, z: 0 },
      [handKey]: opts.snapHand,
      [idleOther]: idleOtherVal,
      expression: opts.expression ?? "angry",
    } as Partial<MoveKeyframe> & { phase: number }),
    kf({
      phase: 1,
      holdFrames: 3,
      spineRot: { x: opts.spineSnap.x * 0.4, y: 0, z: 0 },
      hipsOffset: { x: 0.02, y: 0, z: 0 },
      [handKey]: opts.followHand,
      [idleOther]: idleOtherVal,
      expression: "none",
    } as Partial<MoveKeyframe> & { phase: number }),
  ];
}

// ---------------------------------------------------------------------------
// Normals
// ---------------------------------------------------------------------------

export const MOVE_5P: MoveBlueprint = {
  id: "5P",
  name: "Jab",
  guardType: "high",
  startup: 5,
  active: 3,
  recovery: 7,
  hitstop: 8,
  counterHitstop: 12,
  hitstun: 12,
  blockstun: 9,
  damage: 35,
  chipDamage: 2,
  tensionGain: 3,
  knockback: { x: 0.15, y: 0.05 },
  launch: false,
  knockdown: false,
  cancelRoutes: ["2P", "5K", "2K", "5S", "2S", "5HS", "2HS", "236S", "623HS"],
  invincibleFrames: 0,
  activeChain: "rightArm",
  hitboxRadius: 0.16,
  smearColor: "#5ad8ff",
  isSpecial: false,
  isProjectile: false,
  keyframes: strikeArc({
    arm: "right",
    windupHand: { x: 0.2, y: 0.5, z: 0.18 },
    snapHand: { x: 0.55, y: 0.46, z: 0.3 },
    followHand: { x: 0.4, y: 0.44, z: 0.26 },
    spineWindup: { x: 0.02, y: -0.05, z: 0 },
    spineSnap: { x: 0.05, y: 0.08, z: 0 },
  }),
};

export const MOVE_2P: MoveBlueprint = {
  ...MOVE_5P,
  id: "2P",
  name: "Crouch Jab",
  guardType: "mid",
  cancelRoutes: ["5K", "2K", "5S", "2S", "5HS", "2HS", "236S", "623HS"],
  keyframes: strikeArc({
    arm: "right",
    windupHand: { x: 0.2, y: 0.26, z: 0.18 },
    snapHand: { x: 0.5, y: 0.24, z: 0.3 },
    followHand: { x: 0.38, y: 0.24, z: 0.26 },
    spineWindup: { x: 0.1, y: -0.05, z: 0 },
    spineSnap: { x: 0.14, y: 0.06, z: 0 },
    hipsWindup: { x: -0.03, y: -0.22, z: 0 },
    hipsSnap: { x: 0.05, y: -0.22, z: 0 },
  }),
};

export const MOVE_5K: MoveBlueprint = {
  id: "5K",
  name: "Mid Kick",
  guardType: "mid",
  startup: 7,
  active: 3,
  recovery: 10,
  hitstop: 9,
  counterHitstop: 13,
  hitstun: 15,
  blockstun: 11,
  damage: 48,
  chipDamage: 3,
  tensionGain: 4,
  knockback: { x: 0.25, y: 0.08 },
  launch: false,
  knockdown: false,
  cancelRoutes: ["5S", "2S", "5HS", "2HS", "236S", "623HS"],
  invincibleFrames: 0,
  activeChain: "rightLeg",
  hitboxRadius: 0.18,
  smearColor: "#5ad8ff",
  isSpecial: false,
  isProjectile: false,
  keyframes: [
    kf({ phase: 0, holdFrames: 3, spineRot: { x: -0.05, y: -0.1, z: 0 }, rightFoot: { x: 0.1, y: 0.3, z: -0.1 }, expression: "angry" }),
    kf({ phase: 0.4, holdFrames: 2, spineRot: { x: 0.08, y: 0.12, z: 0 }, rightFoot: { x: 0.65, y: 0.5, z: 0.35 } }),
    kf({ phase: 0.6, holdFrames: 3, spineRot: { x: 0.08, y: 0.12, z: 0 }, rightFoot: { x: 0.65, y: 0.5, z: 0.35 } }),
    kf({ phase: 1, holdFrames: 3, spineRot: { x: 0.02, y: 0, z: 0 }, rightFoot: { x: 0.18, y: 0.02, z: 0 } }),
  ],
};

export const MOVE_2K: MoveBlueprint = {
  ...MOVE_5K,
  id: "2K",
  name: "Low Kick",
  guardType: "low",
  damage: 32,
  cancelRoutes: ["5S", "2S", "5HS", "2HS", "236S", "623HS"],
  keyframes: [
    kf({ phase: 0, holdFrames: 3, spineRot: { x: 0.1, y: -0.08, z: 0 }, hipsOffset: { x: 0, y: -0.2, z: 0 }, rightFoot: { x: 0.05, y: 0.08, z: -0.1 } }),
    kf({ phase: 0.4, holdFrames: 2, spineRot: { x: 0.16, y: 0.1, z: 0 }, hipsOffset: { x: 0.03, y: -0.22, z: 0 }, rightFoot: { x: 0.55, y: 0.06, z: 0.3 } }),
    kf({ phase: 0.6, holdFrames: 3, spineRot: { x: 0.16, y: 0.1, z: 0 }, hipsOffset: { x: 0.03, y: -0.22, z: 0 }, rightFoot: { x: 0.55, y: 0.06, z: 0.3 } }),
    kf({ phase: 1, holdFrames: 3, spineRot: { x: 0.1, y: 0, z: 0 }, hipsOffset: { x: 0, y: -0.2, z: 0 }, rightFoot: { x: 0.18, y: 0.02, z: 0 } }),
  ],
};

export const MOVE_5S: MoveBlueprint = {
  id: "5S",
  name: "Slash",
  guardType: "mid",
  startup: 10,
  active: 4,
  recovery: 14,
  hitstop: 11,
  counterHitstop: 16,
  hitstun: 18,
  blockstun: 13,
  damage: 62,
  chipDamage: 4,
  tensionGain: 6,
  knockback: { x: 0.4, y: 0.1 },
  launch: false,
  knockdown: false,
  cancelRoutes: ["5HS", "2HS", "236S", "623HS"],
  invincibleFrames: 0,
  activeChain: "rightArm",
  hitboxRadius: 0.16,
  smearColor: "#ff4d4d",
  isSpecial: false,
  isProjectile: false,
  keyframes: strikeArc({
    arm: "right",
    windupHand: { x: -0.1, y: 0.75, z: 0.1 },
    snapHand: { x: 0.75, y: 0.3, z: 0.5 },
    followHand: { x: 0.55, y: 0.2, z: 0.4 },
    spineWindup: { x: -0.15, y: -0.2, z: 0.05 },
    spineSnap: { x: 0.22, y: 0.25, z: -0.05 },
    hipsWindup: { x: -0.06, y: 0, z: 0 },
    hipsSnap: { x: 0.1, y: 0, z: 0 },
  }),
};

export const MOVE_2S: MoveBlueprint = {
  ...MOVE_5S,
  id: "2S",
  name: "Crouch Slash",
  damage: 54,
  keyframes: strikeArc({
    arm: "right",
    windupHand: { x: -0.05, y: 0.5, z: 0.1 },
    snapHand: { x: 0.7, y: 0.1, z: 0.5 },
    followHand: { x: 0.5, y: 0.08, z: 0.4 },
    spineWindup: { x: 0.0, y: -0.2, z: 0.05 },
    spineSnap: { x: 0.3, y: 0.25, z: -0.05 },
    hipsWindup: { x: -0.05, y: -0.22, z: 0 },
    hipsSnap: { x: 0.08, y: -0.22, z: 0 },
  }),
};

export const MOVE_5HS: MoveBlueprint = {
  id: "5HS",
  name: "Heavy Smash",
  guardType: "high",
  startup: 14,
  active: 5,
  recovery: 20,
  hitstop: 16,
  counterHitstop: 22,
  hitstun: 26,
  blockstun: 18,
  damage: 95,
  chipDamage: 6,
  tensionGain: 9,
  knockback: { x: 0.6, y: 0.35 },
  launch: false,
  knockdown: true,
  cancelRoutes: ["236S", "623HS"],
  invincibleFrames: 0,
  activeChain: "bothArms",
  hitboxRadius: 0.22,
  smearColor: "#ffd34d",
  isSpecial: false,
  isProjectile: false,
  keyframes: strikeArc({
    arm: "right",
    windupHand: { x: -0.2, y: 0.95, z: -0.1 },
    snapHand: { x: 0.9, y: 0.15, z: 0.6 },
    followHand: { x: 0.6, y: 0.1, z: 0.45 },
    spineWindup: { x: -0.3, y: -0.3, z: 0 },
    spineSnap: { x: 0.4, y: 0.3, z: 0 },
    hipsWindup: { x: -0.1, y: 0, z: 0 },
    hipsSnap: { x: 0.14, y: -0.05, z: 0 },
    expression: "angry",
  }),
};

export const MOVE_2HS: MoveBlueprint = {
  ...MOVE_5HS,
  id: "2HS",
  name: "Anti-Air Smash",
  guardType: "mid",
  launch: true,
  knockback: { x: 0.2, y: 0.9 },
  keyframes: strikeArc({
    arm: "right",
    windupHand: { x: -0.1, y: 0.2, z: -0.1 },
    snapHand: { x: 0.3, y: 1.1, z: 0.4 },
    followHand: { x: 0.2, y: 0.9, z: 0.3 },
    spineWindup: { x: 0.2, y: -0.3, z: 0 },
    spineSnap: { x: -0.35, y: 0.25, z: 0 },
    hipsWindup: { x: -0.08, y: -0.1, z: 0 },
    hipsSnap: { x: 0.06, y: 0.05, z: 0 },
  }),
};

export const MOVE_5D: MoveBlueprint = {
  id: "5D",
  name: "Dust",
  guardType: "high",
  startup: 22,
  active: 6,
  recovery: 24,
  hitstop: 20,
  counterHitstop: 26,
  hitstun: 40,
  blockstun: 0, // unblockable overhead launcher
  damage: 70,
  chipDamage: 0,
  tensionGain: 10,
  knockback: { x: 0.1, y: 1.6 },
  launch: true,
  knockdown: false,
  cancelRoutes: [],
  invincibleFrames: 0,
  activeChain: "rightArm",
  hitboxRadius: 0.2,
  smearColor: "#ff9a2e",
  isSpecial: false,
  isProjectile: false,
  keyframes: strikeArc({
    arm: "right",
    windupHand: { x: -0.3, y: 0.9, z: -0.1 },
    snapHand: { x: 0.1, y: 1.3, z: 0.3 },
    followHand: { x: 0.0, y: 1.0, z: 0.25 },
    spineWindup: { x: -0.25, y: -0.25, z: 0 },
    spineSnap: { x: -0.4, y: 0.15, z: 0 },
    expression: "surprised",
  }),
};

export const MOVE_2D: MoveBlueprint = {
  id: "2D",
  name: "Low Sweep",
  guardType: "low",
  startup: 12,
  active: 4,
  recovery: 18,
  hitstop: 13,
  counterHitstop: 18,
  hitstun: 22,
  blockstun: 14,
  damage: 50,
  chipDamage: 3,
  tensionGain: 7,
  knockback: { x: 0.3, y: 0.15 },
  launch: false,
  knockdown: true,
  cancelRoutes: [],
  invincibleFrames: 0,
  activeChain: "rightLeg",
  hitboxRadius: 0.16,
  smearColor: "#ff4d4d",
  isSpecial: false,
  isProjectile: false,
  keyframes: [
    kf({ phase: 0, holdFrames: 4, spineRot: { x: 0.2, y: -0.1, z: 0 }, hipsOffset: { x: -0.04, y: -0.3, z: 0 }, rightFoot: { x: -0.1, y: 0.05, z: -0.15 } }),
    kf({ phase: 0.4, holdFrames: 2, spineRot: { x: 0.3, y: 0.15, z: 0 }, hipsOffset: { x: 0.05, y: -0.32, z: 0 }, rightFoot: { x: 0.75, y: 0.04, z: 0.35 } }),
    kf({ phase: 0.6, holdFrames: 3, spineRot: { x: 0.3, y: 0.15, z: 0 }, hipsOffset: { x: 0.05, y: -0.32, z: 0 }, rightFoot: { x: 0.75, y: 0.04, z: 0.35 } }),
    kf({ phase: 1, holdFrames: 3, spineRot: { x: 0.15, y: 0, z: 0 }, hipsOffset: { x: 0, y: -0.3, z: 0 }, rightFoot: { x: 0.18, y: 0.02, z: 0 } }),
  ],
};

export const MOVE_6P: MoveBlueprint = {
  id: "6P",
  name: "Anti-Air Upper",
  guardType: "mid",
  startup: 6,
  active: 4,
  recovery: 16,
  hitstop: 12,
  counterHitstop: 16,
  hitstun: 20,
  blockstun: 10,
  damage: 45,
  chipDamage: 3,
  tensionGain: 5,
  knockback: { x: 0.1, y: 0.7 },
  launch: true,
  knockdown: false,
  cancelRoutes: [],
  invincibleFrames: 5, // upper-body invincible startup
  activeChain: "rightArm",
  hitboxRadius: 0.14,
  smearColor: "#5ad8ff",
  isSpecial: false,
  isProjectile: false,
  keyframes: strikeArc({
    arm: "right",
    windupHand: { x: 0.1, y: 0.2, z: 0.1 },
    snapHand: { x: 0.2, y: 1.0, z: 0.2 },
    followHand: { x: 0.15, y: 0.8, z: 0.2 },
    spineWindup: { x: 0.1, y: -0.1, z: 0 },
    spineSnap: { x: -0.2, y: 0.1, z: 0 },
  }),
};

// ---------------------------------------------------------------------------
// Air normals (reuse ground arcs with elevated offsets)
// ---------------------------------------------------------------------------

function airNormal(base: MoveBlueprint, id: string, name: string): MoveBlueprint {
  return { ...base, id, name, knockdown: false, launch: false };
}

export const MOVE_JP = airNormal(MOVE_5P, "j.P", "Air Jab");
export const MOVE_JK = airNormal(MOVE_5K, "j.K", "Air Kick");
export const MOVE_JS = airNormal(MOVE_5S, "j.S", "Air Slash");
export const MOVE_JHS = airNormal(MOVE_5HS, "j.HS", "Air Heavy");
export const MOVE_JD = { ...airNormal(MOVE_5D, "j.D", "Air Dust"), knockback: { x: 0.1, y: 0.3 } };

// ---------------------------------------------------------------------------
// Specials
// ---------------------------------------------------------------------------

export const MOVE_236S: MoveBlueprint = {
  id: "236S",
  name: "Energy Wave",
  guardType: "mid",
  startup: 16,
  active: 40, // projectile travel handled by collision system beyond active window
  recovery: 18,
  hitstop: 10,
  counterHitstop: 14,
  hitstun: 16,
  blockstun: 12,
  damage: 40,
  chipDamage: 4,
  tensionGain: 8,
  knockback: { x: 0.35, y: 0.05 },
  launch: false,
  knockdown: false,
  cancelRoutes: [],
  invincibleFrames: 0,
  activeChain: "projectile",
  hitboxRadius: 0.18,
  smearColor: "#49e0ff",
  isSpecial: true,
  isProjectile: true,
  projectileSpeed: 6.5,
  keyframes: [
    kf({ phase: 0, holdFrames: 4, spineRot: { x: -0.1, y: -0.25, z: 0 }, hipsOffset: { x: -0.08, y: 0, z: 0 }, rightHand: { x: -0.1, y: 0.4, z: 0.1 }, leftHand: { x: -0.1, y: 0.4, z: -0.1 }, expression: "angry" }),
    kf({ phase: 0.5, holdFrames: 3, spineRot: { x: 0.15, y: 0.2, z: 0 }, hipsOffset: { x: 0.1, y: 0, z: 0 }, rightHand: { x: 0.6, y: 0.4, z: 0.3 }, leftHand: { x: 0.6, y: 0.4, z: -0.05 }, expression: "angry" }),
    kf({ phase: 1, holdFrames: 4, spineRot: { x: 0.1, y: 0.1, z: 0 }, hipsOffset: { x: 0.04, y: 0, z: 0 }, rightHand: { x: 0.55, y: 0.4, z: 0.28 }, leftHand: { x: 0.55, y: 0.4, z: -0.02 } }),
  ],
};

export const MOVE_623HS: MoveBlueprint = {
  id: "623HS",
  name: "Rising Uppercut",
  guardType: "mid",
  startup: 4,
  active: 10,
  recovery: 28,
  hitstop: 18,
  counterHitstop: 24,
  hitstun: 34,
  blockstun: 20,
  damage: 85,
  chipDamage: 2,
  tensionGain: 12,
  knockback: { x: 0.05, y: 1.8 },
  launch: true,
  knockdown: true,
  cancelRoutes: [],
  invincibleFrames: 9, // invincible startup
  activeChain: "rightArm",
  hitboxRadius: 0.2,
  smearColor: "#ff6b3d",
  isSpecial: true,
  isProjectile: false,
  keyframes: [
    kf({ phase: 0, holdFrames: 2, spineRot: { x: 0.15, y: -0.15, z: 0 }, hipsOffset: { x: -0.1, y: -0.05, z: 0 }, rightHand: { x: -0.1, y: 0.15, z: 0.1 } }),
    kf({ phase: 0.3, holdFrames: 3, spineRot: { x: -0.3, y: 0.15, z: 0 }, hipsOffset: { x: 0.05, y: 0.1, z: 0 }, rightHand: { x: 0.15, y: 1.25, z: 0.2 }, expression: "angry" }),
    kf({ phase: 0.6, holdFrames: 4, spineRot: { x: -0.35, y: 0.1, z: 0 }, hipsOffset: { x: 0.08, y: 0.3, z: 0 }, rightHand: { x: 0.1, y: 1.3, z: 0.2 } }),
    kf({ phase: 1, holdFrames: 3, spineRot: { x: -0.15, y: 0, z: 0 }, hipsOffset: { x: 0.04, y: 0.1, z: 0 }, rightHand: { x: 0.1, y: 1.0, z: 0.15 } }),
  ],
};

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

export const MOVES: Record<string, MoveBlueprint> = {
  "5P": MOVE_5P,
  "2P": MOVE_2P,
  "5K": MOVE_5K,
  "2K": MOVE_2K,
  "5S": MOVE_5S,
  "2S": MOVE_2S,
  "5HS": MOVE_5HS,
  "2HS": MOVE_2HS,
  "5D": MOVE_5D,
  "2D": MOVE_2D,
  "6P": MOVE_6P,
  "j.P": MOVE_JP,
  "j.K": MOVE_JK,
  "j.S": MOVE_JS,
  "j.HS": MOVE_JHS,
  "j.D": MOVE_JD,
  "236S": MOVE_236S,
  "623HS": MOVE_623HS,
};

export function getMove(id: string): MoveBlueprint | undefined {
  return MOVES[id];
}
