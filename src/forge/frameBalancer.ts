// src/forge/frameBalancer.ts
// Deterministic geometric frame-data auto-balancer for Parametric Move Forging.
// Samples the exact-Apex Bezier at 24 uniform steps (zero per-call allocation)
// and maps pure curve geometry to fair 60Hz fighting-game frame data and traits.

import { clamp } from "../core/math.ts";
import type { MoveBlueprint } from "../core/types.ts";
import {
  evaluateExactApexBezier,
  type ForgedCurveInput,
  type ForgedFrameData,
  type GuardType,
  type Vec2,
} from "./types.ts";

const SAMPLE_STEPS = 24;
const WIND_T_END = 0.32;
const ACT_T_END = 0.78;
const MIN_TOTAL_ARC = 0.35;

// Module-scoped scratch vectors (zero allocation)
const s_prev: Vec2 = { u: 0, v: 0 };
const s_curr: Vec2 = { u: 0, v: 0 };
const s_p0: Vec2 = { u: 0, v: 0 };
const s_p1: Vec2 = { u: 0, v: 0 };
const s_p2: Vec2 = { u: 0, v: 0 };

/**
 * Normalizes a forged curve in-place into scratch points, enforcing:
 * - u in [-0.6, allowLunge ? 2.2 : 1.0], v in [0.05, 1.85]
 * - Minimum total arc length >= 0.35 R_max (auto-expands degenerate stacked nodes)
 */
function sanitizeCurveToScratch(input: ForgedCurveInput): void {
  const maxU = input.allowLunge ? 2.2 : 1.0;
  s_p0.u = clamp(input.p0.u, -0.6, maxU);
  s_p0.v = clamp(input.p0.v, 0.05, 1.85);
  s_p1.u = clamp(input.p1.u, -0.6, maxU);
  s_p1.v = clamp(input.p1.v, 0.05, 1.85);
  s_p2.u = clamp(input.p2.u, -0.6, maxU);
  s_p2.v = clamp(input.p2.v, 0.05, 1.85);

  const chord = Math.hypot(s_p2.u - s_p0.u, s_p2.v - s_p0.v);
  const leg1 = Math.hypot(s_p1.u - s_p0.u, s_p1.v - s_p0.v);
  const leg2 = Math.hypot(s_p2.u - s_p1.u, s_p2.v - s_p1.v);
  const approxArc = leg1 + leg2;

  if (approxArc < MIN_TOTAL_ARC) {
    // Auto-expand along horizontal strike axis around P1 so players cannot
    // stack all 3 dots to manufacture a zero-commitment spam move.
    const halfSpan = MIN_TOTAL_ARC * 0.55;
    if (chord < 1e-4) {
      s_p0.u = clamp(s_p1.u - halfSpan, -0.6, maxU);
      s_p2.u = clamp(s_p1.u + halfSpan, -0.6, maxU);
    } else {
      const scale = MIN_TOTAL_ARC / Math.max(approxArc, 1e-4);
      s_p0.u = clamp(s_p1.u + (s_p0.u - s_p1.u) * scale, -0.6, maxU);
      s_p0.v = clamp(s_p1.v + (s_p0.v - s_p1.v) * scale, 0.05, 1.85);
      s_p2.u = clamp(s_p1.u + (s_p2.u - s_p1.u) * scale, -0.6, maxU);
      s_p2.v = clamp(s_p1.v + (s_p2.v - s_p1.v) * scale, 0.05, 1.85);
    }
  }
}

/**
 * Evaluates all 6 geometric metrics and returns balanced 60Hz frame data + traits.
 */
export function balanceForgedMove(input: ForgedCurveInput): ForgedFrameData {
  sanitizeCurveToScratch(input);

  const isLeg = input.limb === "rightLeg" || input.limb === "leftLeg";
  const socketV = isLeg ? 1.0 : 1.42; // Approximate hip vs shoulder height in hipHeight units
  const wLimb = isLeg ? 1.15 : 1.0;
  const limbStartBias = isLeg ? 1 : 0;

  // Step A: Sample B(t) at 24 uniform steps (zero allocation)
  let lWind = 0;
  let lSweep = 0;
  let eMax = 0;

  evaluateExactApexBezier(s_p0, s_p1, s_p2, 0, s_prev);
  for (let i = 1; i <= SAMPLE_STEPS; i++) {
    const t = i / SAMPLE_STEPS;
    evaluateExactApexBezier(s_p0, s_p1, s_p2, t, s_curr);
    const segLen = Math.hypot(s_curr.u - s_prev.u, s_curr.v - s_prev.v);

    if (t <= WIND_T_END + 1e-6) {
      lWind += segLen;
    } else if (t <= ACT_T_END + 1e-6) {
      lSweep += segLen;
      const reach = Math.hypot(s_curr.u, s_curr.v - socketV);
      if (reach > eMax) eMax = reach;
    }

    s_prev.u = s_curr.u;
    s_prev.v = s_curr.v;
  }

  // Ensure Apex itself is included in E_max
  const apexReach = Math.hypot(s_p1.u, s_p1.v - socketV);
  if (apexReach > eMax) eMax = apexReach;

  const hApex = s_p1.v;
  const dx = s_p2.u - s_p0.u;
  const dy = s_p2.v - s_p0.v;
  const chordLen = Math.hypot(dx, dy);
  const launchX = chordLen > 1e-5 ? dx / chordLen : 1;
  const launchY = chordLen > 1e-5 ? dy / chordLen : 0;
  const sinTheta = launchY;

  // Normalized whip curvature: |(P1 - P0) x (P2 - P1)| / (||P2 - P0||^2 + 0.05)
  const cross =
    (s_p1.u - s_p0.u) * (s_p2.v - s_p1.v) -
    (s_p1.v - s_p0.v) * (s_p2.u - s_p1.u);
  const kappa = Math.abs(cross) / (chordLen * chordLen + 0.05);

  // Step B: Auto-classified Guard & Traits
  let guardType: GuardType = "MID";
  let traitTax = 0;
  let fMin = 6;
  let hardKnockdown = false;

  if (hApex < 0.48 && s_p2.v < 0.65) {
    guardType = "LOW";
    traitTax += 4;
    if (lSweep > 0.75) hardKnockdown = true;
  } else if (hApex > 1.25 && sinTheta < -0.35) {
    guardType = "HIGH";
    fMin = 19;
    traitTax += 4;
  }

  const antiAirInvuln = sinTheta > 0.65 && hApex > 1.35;
  if (antiAirInvuln) {
    traitTax += 6;
  }

  // Step C: Closed-form 60Hz Frame & Damage Equations
  const lungeExcess = Math.max(0, eMax - 1.0);
  const startup = clamp(
    Math.round(
      6 + 5.5 * eMax + 3.0 * lWind + 4.0 * lungeExcess * lungeExcess + limbStartBias
    ),
    fMin,
    28
  );

  const active = clamp(Math.round(2 + 4.5 * lSweep), 3, 10);

  const recovery = clamp(
    Math.round(9 + 6.5 * eMax + 5.0 * lSweep + 4.0 * kappa + traitTax),
    11,
    38
  );

  const damage = Math.round(wLimb * (28 + 26 * lWind + 22 * eMax + 16 * kappa));

  const blockstun = clamp(Math.round(10 + 0.14 * damage), 11, 24);
  const onBlock = clamp(blockstun - recovery, -22, 3);

  const launcher = sinTheta > 0.5 && damage >= 65;
  const tensionCost: 0 | 25 = damage > 95 || eMax > 1.65 ? 25 : 0;

  const hitstop = clamp(Math.round(7 + damage * 0.06), 8, 16);
  const hitstun = clamp(blockstun + 4, 15, 30);

  return {
    startup,
    active,
    recovery,
    totalFrames: startup + active + recovery,
    hitstop,
    hitstun,
    blockstun,
    onBlock,
    damage,
    tensionCost,
    guardType,
    traits: {
      antiAirInvuln,
      launcher,
      hardKnockdown,
    },
    launchDir: { x: launchX, y: launchY },
    maxLungeRatio: eMax,
  };
}

/**
 * Converts a forged curve + balanced frame data into a runtime MoveBlueprint
 * consumed directly by FighterFSM and MatchManager.
 */
export function forgedMoveToBlueprint(
  input: ForgedCurveInput,
  data: ForgedFrameData
): MoveBlueprint {
  const kbMag = 0.075 + Math.min(data.damage / 1200, 0.08);
  const kbX = Math.max(0.03, Math.abs(data.launchDir.x) * kbMag + 0.025);
  const kbY = data.traits.launcher
    ? Math.max(0.11, data.launchDir.y * 0.16)
    : data.traits.hardKnockdown
      ? 0.05
      : Math.max(0, data.launchDir.y * 0.06);

  return {
    id: input.id,
    name: input.name,
    guardType: data.guardType.toLowerCase() as "high" | "mid" | "low",
    startup: data.startup,
    active: data.active,
    recovery: data.recovery,
    hitstop: data.hitstop,
    counterHitstop: data.hitstop + 5,
    hitstun: data.hitstun,
    blockstun: data.blockstun,
    damage: data.damage,
    chipDamage: Math.max(4, Math.round(data.damage * 0.12)),
    tensionGain: data.tensionCost > 0 ? 0 : 10,
    tensionCost: data.tensionCost,
    knockback: { x: kbX, y: kbY },
    launch: data.traits.launcher,
    knockdown: data.traits.hardKnockdown,
    cancelRoutes: [],
    invincibleFrames: data.traits.antiAirInvuln ? 7 : 0,
    activeChain: input.limb,
    hitboxRadius: input.limb.includes("Leg") ? 0.19 : 0.16,
    smearColor: data.tensionCost > 0 ? "#ffd166" : "#38bdf8",
    isSpecial: true,
    isProjectile: false,
    keyframes: [],
    forgedCurve: {
      ...input,
      p0: { ...input.p0 },
      p1: { ...input.p1 },
      p2: { ...input.p2 },
    },
    forgedData: {
      ...data,
      traits: { ...data.traits },
      launchDir: { ...data.launchDir },
    },
  };
}
