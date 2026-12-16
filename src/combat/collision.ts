// src/combat/collision.ts
// Live bone-bound capsules: hurtboxes from world bone segments, hitboxes
// from active-chain bones during ATTACK_ACTIVE, pushbox resolution, and
// projectile capsules. Exact segment-to-segment closest distance checks
// with previous-frame swept interpolation against tunneling.

import * as THREE from "three";
import type { AttackChain, CapsuleSegment, MoveBlueprint, NormalizedRig } from "../core/types.ts";
import { segmentSegmentDistance } from "../core/math.ts";

export interface Hurtboxes {
  head: CapsuleSegment;
  torso: CapsuleSegment;
  leftArm: CapsuleSegment;
  rightArm: CapsuleSegment;
  leftLeg: CapsuleSegment;
  rightLeg: CapsuleSegment;
}

const HEAD_RADIUS = 0.14;
const TORSO_RADIUS = 0.18;
const ARM_RADIUS = 0.07;
const LEG_RADIUS = 0.085;

// Pool of capsule segments reused across calls (one set per fighter side,
// caller is responsible for keeping two instances - one per fighter).
export function createHurtboxPool(): Hurtboxes {
  const seg = (): CapsuleSegment => ({ a: new THREE.Vector3(), b: new THREE.Vector3(), radius: 0.1 });
  return {
    head: { ...seg(), radius: HEAD_RADIUS },
    torso: { ...seg(), radius: TORSO_RADIUS },
    leftArm: { ...seg(), radius: ARM_RADIUS },
    rightArm: { ...seg(), radius: ARM_RADIUS },
    leftLeg: { ...seg(), radius: LEG_RADIUS },
    rightLeg: { ...seg(), radius: LEG_RADIUS },
  };
}

/** Recomputes all hurtbox capsule endpoints from the rig's live world bone positions. */
export function updateHurtboxes(rig: NormalizedRig, out: Hurtboxes): void {
  const head = rig.getBone("head");
  const neck = rig.getBone("neck");
  const hips = rig.getBone("hips");
  const upperChest = rig.getBone("upperChest") ?? rig.getBone("chest");
  const leftUpperArm = rig.getBone("leftUpperArm");
  const leftLowerArm = rig.getBone("leftLowerArm");
  const leftHand = rig.getBone("leftHand");
  const rightUpperArm = rig.getBone("rightUpperArm");
  const rightLowerArm = rig.getBone("rightLowerArm");
  const rightHand = rig.getBone("rightHand");
  const leftUpperLeg = rig.getBone("leftUpperLeg");
  const leftLowerLeg = rig.getBone("leftLowerLeg");
  const leftFoot = rig.getBone("leftFoot");
  const rightUpperLeg = rig.getBone("rightUpperLeg");
  const rightLowerLeg = rig.getBone("rightLowerLeg");
  const rightFoot = rig.getBone("rightFoot");

  if (head && neck) {
    head.node.getWorldPosition(out.head.a);
    neck.node.getWorldPosition(out.head.b);
  }
  if (hips && upperChest) {
    hips.node.getWorldPosition(out.torso.a);
    upperChest.node.getWorldPosition(out.torso.b);
  }
  if (leftUpperArm && leftLowerArm && leftHand) {
    leftUpperArm.node.getWorldPosition(out.leftArm.a);
    leftHand.node.getWorldPosition(out.leftArm.b);
  }
  if (rightUpperArm && rightLowerArm && rightHand) {
    rightUpperArm.node.getWorldPosition(out.rightArm.a);
    rightHand.node.getWorldPosition(out.rightArm.b);
  }
  if (leftUpperLeg && leftLowerLeg && leftFoot) {
    leftUpperLeg.node.getWorldPosition(out.leftLeg.a);
    leftFoot.node.getWorldPosition(out.leftLeg.b);
  }
  if (rightUpperLeg && rightLowerLeg && rightFoot) {
    rightUpperLeg.node.getWorldPosition(out.rightLeg.a);
    rightFoot.node.getWorldPosition(out.rightLeg.b);
  }
}

export function hurtboxList(h: Hurtboxes): CapsuleSegment[] {
  return [h.head, h.torso, h.leftArm, h.rightArm, h.leftLeg, h.rightLeg];
}

/** Picks the two bone world-positions spanning a move's active chain, for the hitbox capsule. */
export function computeHitboxForChain(rig: NormalizedRig, chain: AttackChain, radius: number, out: CapsuleSegment): CapsuleSegment | null {
  const pick = (a: ReturnType<NormalizedRig["getBone"]>, b: ReturnType<NormalizedRig["getBone"]>): CapsuleSegment | null => {
    if (!a || !b) return null;
    a.node.getWorldPosition(out.a);
    b.node.getWorldPosition(out.b);
    out.radius = radius;
    return out;
  };

  switch (chain) {
    case "rightArm":
      return pick(rig.getBone("rightLowerArm"), rig.getBone("rightHand"));
    case "leftArm":
      return pick(rig.getBone("leftLowerArm"), rig.getBone("leftHand"));
    case "bothArms":
      return pick(rig.getBone("rightLowerArm"), rig.getBone("rightHand"));
    case "rightLeg":
      return pick(rig.getBone("rightLowerLeg"), rig.getBone("rightFoot"));
    case "leftLeg":
      return pick(rig.getBone("leftLowerLeg"), rig.getBone("leftFoot"));
    case "head":
      return pick(rig.getBone("head"), rig.getBone("neck"));
    case "projectile":
      return null; // projectiles are tracked separately, not bone-bound
  }
}

/**
 * Swept segment-vs-segment overlap test using the previous AND current frame
 * capsule positions, so fast limbs can't tunnel through a thin hurtbox
 * between ticks. We approximate the swept volume by testing both the
 * previous and current segment pairs plus the "diagonal" cross pairing.
 */
export function capsulesOverlapSwept(
  prevA: CapsuleSegment,
  currA: CapsuleSegment,
  prevB: CapsuleSegment,
  currB: CapsuleSegment
): boolean {
  const rSum = currA.radius + currB.radius;
  if (segmentSegmentDistance(currA.a, currA.b, currB.a, currB.b) <= rSum) return true;
  if (segmentSegmentDistance(prevA.a, prevA.b, prevB.a, prevB.b) <= rSum) return true;
  if (segmentSegmentDistance(prevA.a, currA.b, prevB.a, currB.b) <= rSum) return true;
  if (segmentSegmentDistance(currA.a, prevA.b, currB.a, prevB.b) <= rSum) return true;
  return false;
}

export function capsulesOverlap(a: CapsuleSegment, b: CapsuleSegment): boolean {
  return segmentSegmentDistance(a.a, a.b, b.a, b.b) <= a.radius + b.radius;
}

// ---------------------------------------------------------------------------
// Pushbox (ground-only overlap resolution; airborne allows crossover)
// ---------------------------------------------------------------------------

export const PUSHBOX_HALF_WIDTH = 0.32;
export const PUSHBOX_HEIGHT = 1.7;

export interface Pushbox {
  x: number;
  grounded: boolean;
}

/** Resolves overlapping ground pushboxes by separating along X; returns new [xA, xB]. */
export function resolvePushboxes(
  xA: number,
  xB: number,
  groundedA: boolean,
  groundedB: boolean
): [number, number] {
  if (!groundedA || !groundedB) return [xA, xB]; // allow airborne crossover
  const dist = xB - xA;
  const minDist = PUSHBOX_HALF_WIDTH * 2;
  if (Math.abs(dist) >= minDist) return [xA, xB];
  const overlap = minDist - Math.abs(dist);
  const sign = dist >= 0 ? 1 : -1;
  const push = (overlap / 2) * sign;
  return [xA - push, xB + push];
}

// ---------------------------------------------------------------------------
// Projectiles
// ---------------------------------------------------------------------------

export interface Projectile {
  id: number;
  owner: "P1" | "P2";
  move: MoveBlueprint;
  position: THREE.Vector3;
  velocityX: number;
  framesAlive: number;
  capsule: CapsuleSegment;
}

let nextProjectileId = 1;

export function spawnProjectile(owner: "P1" | "P2", move: MoveBlueprint, spawnPos: THREE.Vector3, facing: 1 | -1): Projectile {
  return {
    id: nextProjectileId++,
    owner,
    move,
    position: spawnPos.clone(),
    velocityX: (move.projectileSpeed ?? 6) * facing,
    framesAlive: 0,
    capsule: {
      a: spawnPos.clone(),
      b: spawnPos.clone().add(new THREE.Vector3(0, 0.01, 0)),
      radius: move.hitboxRadius,
    },
  };
}

const FIXED_DT = 1 / 60;

export function updateProjectile(p: Projectile): void {
  p.position.x += p.velocityX * FIXED_DT;
  p.framesAlive++;
  p.capsule.a.copy(p.position);
  p.capsule.b.copy(p.position).y += 0.01;
}
