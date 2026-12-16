// src/rig/hitReaction.ts
// Spring-damped rotational hit reactions injected into spine/chest/neck,
// scaled by hit height and force vector, plus hitstop vibration and VRM
// expression driving. Pure per-fighter state + tick function, no allocation
// in the hot path (module-scoped scratch reused).

import * as THREE from "three";
import type { ExpressionName, NormalizedRig } from "../core/types.ts";
import { springDamp } from "../core/math.ts";

export type HitHeight = "high" | "mid" | "low";

export interface HitReactionState {
  /** Spine/chest pitch spring (radians), positive = fold forward. */
  pitch: { value: number };
  pitchVel: { value: number };
  /** Yaw twist spring for counter-twist feel. */
  twist: { value: number };
  twistVel: { value: number };
  /** Hitstop high-frequency vibration timer (frames remaining) and amplitude. */
  vibrationFrames: number;
  vibrationAmp: number;
  /** Knockdown floor-bounce arc progress, 0 = not knocked down. */
  knockdownArc: number;
  blinkTimer: number;
  blinkPhase: "closed" | "open";
}

export function createHitReactionState(): HitReactionState {
  return {
    pitch: { value: 0 },
    pitchVel: { value: 0 },
    twist: { value: 0 },
    twistVel: { value: 0 },
    vibrationFrames: 0,
    vibrationAmp: 0,
    knockdownArc: 0,
    blinkTimer: 1.5 + Math.random() * 2,
    blinkPhase: "open",
  };
}

const STIFFNESS = 140;
const DAMPING = 14;

/** Call once when a hit lands on the defender. Injects an impulse into the spring targets. */
export function injectHitImpulse(
  state: HitReactionState,
  height: HitHeight,
  forceX: number,
  isCounter: boolean
): void {
  const mag = Math.min(Math.abs(forceX) * 0.6 + 0.3, 1.4) * (isCounter ? 1.4 : 1);
  switch (height) {
    case "high":
      state.pitchVel.value -= mag * 9; // snap backward (negative pitch = arch back)
      break;
    case "mid":
      state.pitchVel.value += mag * 9; // fold forward (gut punch curl)
      break;
    case "low":
      state.pitchVel.value += mag * 6;
      state.knockdownArc = 0.001; // kick off floor-bounce knockdown arc
      break;
  }
  state.twistVel.value += (Math.random() - 0.5) * mag * 3;
}

/** Call during hitstop frames to trigger a brief 1-3 frame high-frequency jitter. */
export function triggerHitstopVibration(state: HitReactionState, frames: number, amplitude: number): void {
  state.vibrationFrames = frames;
  state.vibrationAmp = amplitude;
}

const s_euler = new THREE.Euler();
const s_delta = new THREE.Quaternion();
const s_jitter = new THREE.Vector3();

/**
 * Advances the hit-reaction springs one fixed tick and applies the resulting
 * pitch/twist as a local quaternion delta over spine/chest restQuat, plus
 * root-position jitter during hitstop.
 */
export function tickHitReaction(
  rig: NormalizedRig,
  state: HitReactionState,
  dt: number,
  rootForJitter: THREE.Object3D | null
): void {
  springDamp(state.pitch, state.pitchVel, 0, STIFFNESS, DAMPING, dt);
  springDamp(state.twist, state.twistVel, 0, STIFFNESS * 0.7, DAMPING, dt);

  const chest = rig.getBone("chest");
  if (chest) {
    s_euler.set(state.pitch.value, state.twist.value * 0.3, 0);
    s_delta.setFromEuler(s_euler);
    chest.node.quaternion.copy(chest.restQuat).multiply(s_delta);
    chest.node.updateMatrix();
  }

  if (state.vibrationFrames > 0 && rootForJitter) {
    state.vibrationFrames--;
    const amp = state.vibrationAmp;
    s_jitter.set((Math.random() - 0.5) * amp, 0, 0);
    rootForJitter.position.x += s_jitter.x;
  }

  // Idle blink timer, independent of hit reactions but lives here since it
  // shares the expression-driving responsibility.
  state.blinkTimer -= dt;
  if (state.blinkTimer <= 0) {
    state.blinkPhase = state.blinkPhase === "open" ? "closed" : "open";
    state.blinkTimer = state.blinkPhase === "closed" ? 0.08 : 1.5 + Math.random() * 2.5;
  }
}

/** Drives the VRM blink expression from the reaction state's blink phase. */
export function applyBlink(rig: NormalizedRig, state: HitReactionState): void {
  rig.setExpression("blink", state.blinkPhase === "closed" ? 1 : 0);
}

/** Drives expression for FSM-level emotional states; safely no-ops on avatars lacking the blendshape. */
export function applyStateExpression(rig: NormalizedRig, name: ExpressionName, weight: number): void {
  rig.setExpression(name, weight);
}
