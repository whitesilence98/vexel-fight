// src/forge/types.ts
// Zero-allocation data contract shared by the Curve Editor, Frame Balancer,
// Spline Evaluator, and Combat FSM.

export type ForgeLimb = "rightArm" | "leftArm" | "rightLeg" | "leftLeg";
export type GuardType = "HIGH" | "MID" | "LOW";
export type ForgeSlotId = "236S" | "623HS";

export interface Vec2 {
  u: number; // Normalized horizontal reach (multiples of limb R_max)
  v: number; // Normalized vertical height (multiples of hipHeight)
}

export interface ForgedCurveInput {
  id: string;
  name: string;
  limb: ForgeLimb;
  p0: Vec2; // Windup
  p1: Vec2; // Exact Apex (t = 0.5)
  p2: Vec2; // Follow-Through
  allowLunge: boolean;
}

export interface ForgedFrameData {
  startup: number;
  active: number;
  recovery: number;
  totalFrames: number;
  hitstop: number;
  hitstun: number;
  blockstun: number;
  onBlock: number;
  damage: number;
  tensionCost: 0 | 25;
  guardType: GuardType;
  traits: {
    antiAirInvuln: boolean;
    launcher: boolean;
    hardKnockdown: boolean;
  };
  launchDir: { x: number; y: number }; // Normalized apex tangent
  maxLungeRatio: number; // > 1.0 triggers root forward slide
}

/** Closed-form quadratic Bezier passing strictly through p1 at t = 0.5 */
export function evaluateExactApexBezier(
  p0: Vec2,
  p1: Vec2,
  p2: Vec2,
  t: number,
  outPos: Vec2,
  outTan?: Vec2
): void {
  const cx = 2 * p1.u - 0.5 * (p0.u + p2.u);
  const cy = 2 * p1.v - 0.5 * (p0.v + p2.v);
  const mt = 1 - t;

  outPos.u = mt * mt * p0.u + 2 * mt * t * cx + t * t * p2.u;
  outPos.v = mt * mt * p0.v + 2 * mt * t * cy + t * t * p2.v;

  if (outTan) {
    outTan.u = 2 * mt * (cx - p0.u) + 2 * t * (p2.u - cx);
    outTan.v = 2 * mt * (cy - p0.v) + 2 * t * (p2.v - cy);
  }
}

export const DEFAULT_FORGED_SLOTS: Record<ForgeSlotId, ForgedCurveInput> = {
  "236S": {
    id: "236S",
    name: "Forged Slash",
    limb: "rightArm",
    p0: { u: -0.25, v: 1.05 },
    p1: { u: 1.05, v: 1.15 },
    p2: { u: 0.85, v: 0.72 },
    allowLunge: true,
  },
  "623HS": {
    id: "623HS",
    name: "Forged Rising Hook",
    limb: "rightArm",
    p0: { u: -0.2, v: 0.65 },
    p1: { u: 0.75, v: 1.48 },
    p2: { u: 0.35, v: 1.75 },
    allowLunge: true,
  },
};

export function cloneForgedCurveInput(src: ForgedCurveInput): ForgedCurveInput {
  return {
    id: src.id,
    name: src.name,
    limb: src.limb,
    p0: { u: src.p0.u, v: src.p0.v },
    p1: { u: src.p1.u, v: src.p1.v },
    p2: { u: src.p2.u, v: src.p2.v },
    allowLunge: src.allowLunge,
  };
}
