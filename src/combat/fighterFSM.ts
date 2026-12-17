// src/combat/fighterFSM.ts
// Deterministic 60Hz fighter state machine: locomotion, attack execution via
// moveData blueprints, Gatling cancel tree, Tension/Roman Cancel, Burst,
// combo scaling & gravity. Drives rig via poseEvaluator + hitReaction.

import * as THREE from "three";
import type {
  AttackChain,
  ExpressionName,
  FighterStateName,
  MoveBlueprint,
  NormalizedRig,
  PlayerSide,
} from "../core/types.ts";
import { FIXED_DT, clamp } from "../core/math.ts";
import { InputBuffer } from "./inputBuffer.ts";
import { getMove } from "./moveData.ts";
import { evaluatePose, type LocomotionMode, type PoseContext } from "../rig/poseEvaluator.ts";
import { evaluateForgedSplinePose } from "../forge/splineEvaluator.ts";
import {
  applyBlink,
  applyStateExpression,
  createHitReactionState,
  injectHitImpulse,
  tickHitReaction,
  triggerHitstopVibration,
  type HitHeight,
  type HitReactionState,
} from "../rig/hitReaction.ts";
import { STAGE_HALF_WIDTH } from "../render/stage.ts";
import { createHurtboxPool, type Hurtboxes, updateHurtboxes } from "./collision.ts";

export const MAX_HP = 420;
export const MAX_TENSION = 100;
export const MAX_BURST = 100;
export const RC_TENSION_COST = 50;
export const GROUND_Y = 0;
export const GRAVITY = -0.022; // per-tick velocity change (60Hz units)
export const JUMP_VELOCITY = 0.34;
export const WALK_SPEED = 0.052;
export const DASH_SPEED = 0.11;
export const BACKDASH_SPEED = 0.095;

export interface ComboState {
  hits: number;
  damageScaling: number; // multiplies subsequent hit damage, decays toward floor
  gravityScaling: number; // multiplies knockback/launch magnitude
}

export interface PendingHitEvent {
  defender: PlayerSide;
  attacker: PlayerSide;
  move: MoveBlueprint;
  isCounterHit: boolean;
  isBlocked: boolean;
}

export class Fighter {
  readonly side: PlayerSide;
  readonly rig: NormalizedRig;
  readonly input: InputBuffer;
  readonly hurtboxes: Hurtboxes;
  readonly hitReaction: HitReactionState = createHitReactionState();

  position = new THREE.Vector3(0, GROUND_Y, 0);
  velocity = new THREE.Vector3(0, 0, 0);
  facing: 1 | -1 = 1;

  state: FighterStateName = "IDLE";
  stateTimer = 0; // frames elapsed in current state
  hp = MAX_HP;
  tension = 0;
  burst = 0;
  crouching = false;

  currentMove: MoveBlueprint | null = null;
  moveFrame = 0; // frames elapsed since move start (startup+active+recovery continuous)
  attackChainHistory: string[] = []; // for gatling route validation
  pendingCancel: MoveBlueprint | null = null;

  combo: ComboState = { hits: 0, damageScaling: 1, gravityScaling: 1 };

  cyclePhase = 0;
  time = 0;

  invincible = false;
  projectileSpawnRequest: { move: MoveBlueprint } | null = null;
  lastMoveHitLanded = false;
  private lastHitHeight: HitHeight = "mid";
  private justLandedFrames = 0;

  constructor(side: PlayerSide, rig: NormalizedRig, input: InputBuffer, startX: number, facing: 1 | -1) {
    this.side = side;
    this.rig = rig;
    this.input = input;
    this.position.set(startX, GROUND_Y, 0);
    this.facing = facing;
    this.hurtboxes = createHurtboxPool();
  }

  private setState(next: FighterStateName): void {
    this.state = next;
    this.stateTimer = 0;
  }

  get isAirborne(): boolean {
    return this.state === "AIRBORNE" || this.position.y > 1e-4;
  }

  get isInHitstunOrBlock(): boolean {
    return this.state === "HITSTUN" || this.state === "BLOCKSTUN" || this.state === "LAUNCHED";
  }

  /** Main per-tick update. `opponentX` used for facing-mirror and AI-free spacing checks. */
  tick(opponentX: number, simSpeedScale: number): void {
    this.time += FIXED_DT;
    this.stateTimer++;

    // --- Automatic facing mirror when grounded and not mid-attack-lock ---
    if (!this.isAirborne && this.state !== "ATTACK_STARTUP" && this.state !== "ATTACK_ACTIVE") {
      this.facing = opponentX >= this.position.x ? 1 : -1;
    }

    switch (this.state) {
      case "IDLE":
      case "WALK_F":
      case "WALK_B":
        this.updateGroundedNeutral(simSpeedScale);
        break;
      case "CROUCH":
        this.updateCrouch(simSpeedScale);
        break;
      case "DASH":
      case "BACKDASH":
        this.updateDashLike(simSpeedScale);
        break;
      case "JUMP_SQUAT":
        this.updateJumpSquat();
        break;
      case "AIRBORNE":
        this.updateAirborne(simSpeedScale);
        break;
      case "ATTACK_STARTUP":
      case "ATTACK_ACTIVE":
      case "ATTACK_RECOVERY":
        this.updateAttack(simSpeedScale);
        break;
      case "BLOCKSTUN":
      case "HITSTUN":
        this.updateStun(simSpeedScale);
        break;
      case "LAUNCHED":
        this.updateLaunched(simSpeedScale);
        break;
      case "KNOCKDOWN":
        this.updateKnockdown();
        break;
      case "WAKEUP":
        this.updateWakeup();
        break;
      case "ROMAN_CANCEL":
        this.updateRomanCancel();
        break;
      case "BURST":
        this.updateBurstState();
        break;
      case "KO":
      case "VICTORY":
        break;
    }

    this.clampToStage();
    this.decayTension();
    if (this.justLandedFrames > 0) this.justLandedFrames--;
    this.updateHurtboxWorld();
    const isForgedAttack =
      !!(this.currentMove?.forgedCurve && this.currentMove?.forgedData) &&
      (this.state === "ATTACK_STARTUP" ||
        this.state === "ATTACK_ACTIVE" ||
        this.state === "ATTACK_RECOVERY");

    if (isForgedAttack) {
      this.rig.update(FIXED_DT);
      evaluateForgedSplinePose({
        rig: this.rig,
        facing: this.facing,
        rootPos: this.position,
        curve: this.currentMove!.forgedCurve!,
        frameData: this.currentMove!.forgedData!,
        elapsedFrames: this.moveFrame,
      });
      if (this.hitReaction.vibrationFrames > 0) {
        this.hitReaction.vibrationFrames--;
        this.rig.root.position.x += (Math.random() - 0.5) * this.hitReaction.vibrationAmp;
      }
    } else if (this.rig.hasClips) {
      this.driveClips();
      if (this.hitReaction.vibrationFrames > 0) {
        this.hitReaction.vibrationFrames--;
        this.rig.root.position.x += (Math.random() - 0.5) * this.hitReaction.vibrationAmp;
      }
      this.rig.update(FIXED_DT);
    } else {
      this.drivePose(opponentX);
      tickHitReaction(this.rig, this.hitReaction, FIXED_DT, this.rig.root);
      applyBlink(this.rig, this.hitReaction);
      this.rig.update(FIXED_DT);
    }
  }

  private decayTension(): void {
    // Tension bleeds very slowly when idle to discourage turtling indefinitely; gains dominate in practice.
    if (this.state === "IDLE") this.tension = Math.max(0, this.tension - 0.01);
    this.burst = Math.min(MAX_BURST, this.burst + 0.02);
  }

  gainTension(amount: number): void {
    this.tension = clamp(this.tension + amount, 0, MAX_TENSION);
  }

  private clampToStage(): void {
    this.position.x = clamp(this.position.x, -STAGE_HALF_WIDTH + 0.4, STAGE_HALF_WIDTH - 0.4);
    if (this.position.y < 0) {
      this.position.y = 0;
      this.velocity.y = 0;
    }
  }

  // --- Neutral / locomotion -------------------------------------------------

  private readInputDir(): number {
    return this.input.current?.dir ?? 5;
  }

  private updateGroundedNeutral(simSpeedScale: number): void {
    const dir = this.readInputDir();
    const movingF = dir === 6 || dir === 9 || dir === 3;
    const movingB = dir === 4 || dir === 7 || dir === 1;
    const crouchHeld = dir === 1 || dir === 2 || dir === 3;

    if (crouchHeld) {
      this.setState("CROUCH");
      return;
    }
    if (this.input.justPressed("D") && dir === 5) {
      this.tryJumpSquat(dir);
      return;
    }
    if (dir === 7 || dir === 8 || dir === 9) {
      this.tryJumpSquat(dir);
      return;
    }

    const motion = this.input.parseMotion();
    if (motion === "66" && !movingB) {
      this.setState("DASH");
      this.velocity.x = DASH_SPEED * this.facing;
      this.cyclePhase = 0;
      return;
    }
    if (motion === "44" && !movingF) {
      this.setState("BACKDASH");
      this.velocity.x = -BACKDASH_SPEED * this.facing;
      this.cyclePhase = 0;
      return;
    }

    if (this.tryStartAttackFromInput()) return;

    if (movingF) {
      this.setState("WALK_F");
      this.velocity.x = WALK_SPEED * this.facing * simSpeedScale;
      this.cyclePhase += 0.12 * simSpeedScale;
    } else if (movingB) {
      this.setState("WALK_B");
      this.velocity.x = -WALK_SPEED * this.facing * simSpeedScale;
      this.cyclePhase += 0.12 * simSpeedScale;
    } else {
      this.setState("IDLE");
      this.velocity.x = 0;
    }
    this.position.x += this.velocity.x;
    if (movingF) this.gainTension(0.01);
  }

  private updateCrouch(_simSpeedScale: number): void {
    const dir = this.readInputDir();
    if (dir !== 1 && dir !== 2 && dir !== 3) {
      this.setState("IDLE");
      return;
    }
    if (this.tryStartAttackFromInput()) return;
    this.velocity.x = 0;
  }

  private updateDashLike(simSpeedScale: number): void {
    const dir = this.readInputDir();
    const holdingForward = dir === 6 || dir === 9 || dir === 3;

    if (this.state === "DASH") {
      if (holdingForward) {
        this.velocity.x = DASH_SPEED * this.facing;
      } else {
        this.velocity.x *= 0.84;
      }
      this.position.x += this.velocity.x * simSpeedScale;
      if (this.stateTimer > 16 && !holdingForward) {
        this.setState("IDLE");
      }
    } else {
      // BACKDASH: fixed-length hop back
      this.position.x += this.velocity.x * simSpeedScale;
      this.velocity.x *= 0.9;
      if (this.stateTimer > 16) {
        this.setState("IDLE");
      }
    }
    if (this.tryStartAttackFromInput()) return;
  }

  private tryJumpSquat(dir: number): void {
    this.setState("JUMP_SQUAT");
    this.pendingJumpDir = dir;
  }
  private pendingJumpDir = 5;

  private updateJumpSquat(): void {
    if (this.stateTimer >= 3) {
      this.setState("AIRBORNE");
      this.velocity.y = JUMP_VELOCITY;
      const dir = this.pendingJumpDir;
      const horiz = dir === 7 || dir === 1 ? -1 : dir === 9 || dir === 3 ? 1 : 0;
      this.velocity.x = horiz * WALK_SPEED * 1.4 * this.facing;
    }
  }

  private updateAirborne(simSpeedScale: number): void {
    this.position.x += this.velocity.x * simSpeedScale;
    this.velocity.y += GRAVITY * simSpeedScale;
    this.position.y += this.velocity.y * simSpeedScale;

    if (this.tryStartAttackFromInput(true)) return;

    if (this.position.y <= 0) {
      this.position.y = 0;
      this.velocity.set(0, 0, 0);
      this.justLandedFrames = 10;
      this.setState("IDLE");
    }
  }

  // --- Attacks / Gatling ------------------------------------------------

  private customMoves: Partial<Record<string, MoveBlueprint>> = {};

  setForgedMove(slot: string, move: MoveBlueprint): void {
    this.customMoves[slot] = move;
  }

  triggerMove(move: MoveBlueprint): boolean {
    return this.startMove(move, false, true);
  }

  private resolveMove(id: string): MoveBlueprint | undefined {
    return this.customMoves[id] ?? getMove(id);
  }

  private buttonToMoveId(btn: string, dir: number): string | null {
    const low = dir === 1 || dir === 2 || dir === 3;
    const air = this.isAirborne;
    const prefix = air ? "j." : low ? "2" : "5";
    const table: Record<string, string> = { P: "P", K: "K", S: "S", HS: "HS", D: "D" };
    const suffix = table[btn];
    if (!suffix) return null;
    if (air) return `j.${suffix}`;
    return `${prefix}${suffix}`;
  }

  private tryStartAttackFromInput(airOnly = false): boolean {
    const dir = this.readInputDir();
    void airOnly;

    const motion = this.input.parseMotion();
    if (this.input.justPressed("FORGE") && !this.isAirborne) {
      const slot = dir === 1 || dir === 2 || dir === 3 ? "623HS" : "236S";
      return this.startMove(this.resolveMove(slot)!);
    }
    if (this.input.justPressed("S") && motion === "236" && !this.isAirborne) {
      return this.startMove(this.resolveMove("236S")!);
    }
    if (this.input.justPressed("HS") && motion === "623" && !this.isAirborne) {
      return this.startMove(this.resolveMove("623HS")!);
    }
    if (this.input.justPressed("P") && dir === 6 && !this.isAirborne) {
      return this.startMove(getMove("6P")!);
    }

    for (const btn of ["P", "K", "S", "HS", "D"] as const) {
      if (this.input.justPressed(btn)) {
        const id = this.buttonToMoveId(btn, dir);
        if (id) {
          const move = getMove(id);
          if (move) return this.startMove(move);
        }
      }
    }
    return false;
  }

  /** Attempts a Gatling-cancel attack while already attacking, validated against cancelRoutes. */
  private tryGatlingCancel(): boolean {
    if (!this.currentMove) return false;
    const inRecoveryOrActive = this.state === "ATTACK_ACTIVE" || this.state === "ATTACK_RECOVERY";
    if (!inRecoveryOrActive) return false;
    if (!this.lastMoveHitLanded && this.state === "ATTACK_RECOVERY") return false; // whiff cancel not allowed

    const dir = this.readInputDir();
    const motion = this.input.parseMotion();
    if (this.input.justPressed("FORGE")) {
      const slot = dir === 1 || dir === 2 || dir === 3 ? "623HS" : "236S";
      if (this.currentMove.cancelRoutes.includes(slot)) {
        return this.startMove(this.resolveMove(slot)!, true);
      }
    }
    if (this.input.justPressed("S") && motion === "236" && this.currentMove.cancelRoutes.includes("236S")) {
      return this.startMove(this.resolveMove("236S")!, true);
    }
    if (this.input.justPressed("HS") && motion === "623" && this.currentMove.cancelRoutes.includes("623HS")) {
      return this.startMove(this.resolveMove("623HS")!, true);
    }
    for (const btn of ["P", "K", "S", "HS"] as const) {
      if (this.input.justPressed(btn)) {
        const id = this.buttonToMoveId(btn, dir);
        if (id && this.currentMove.cancelRoutes.includes(id)) {
          const move = getMove(id);
          if (move) return this.startMove(move, true);
        }
      }
    }
    return false;
  }

  private startMove(move: MoveBlueprint, isCancel = false, freePreview = false): boolean {
    const cost = move.tensionCost ?? 0;
    if (!freePreview && cost > 0) {
      if (this.tension < cost) return false;
      this.tension = Math.max(0, this.tension - cost);
    }
    this.currentMove = move;
    this.moveFrame = 0;
    this.lastMoveHitLanded = false;
    this.invincible = move.invincibleFrames > 0;
    this.setState("ATTACK_STARTUP");
    if (!isCancel) this.combo = { hits: 0, damageScaling: 1, gravityScaling: 1 };
    if (move.isProjectile) this.projectileSpawnRequest = { move };
    return true;
  }

  private updateAttack(simSpeedScale: number): void {
    if (!this.currentMove) {
      this.setState(this.position.y > 0 ? "AIRBORNE" : "IDLE");
      return;
    }

    if (this.position.y > 0 || this.velocity.y !== 0) {
      this.position.x += this.velocity.x * simSpeedScale;
      this.velocity.y += GRAVITY * simSpeedScale;
      this.position.y += this.velocity.y * simSpeedScale;
      if (this.position.y <= 0) {
        this.position.y = 0;
        this.velocity.set(0, 0, 0);
        this.justLandedFrames = 10;
        this.currentMove = null;
        this.setState("IDLE");
        return;
      }
    }

    const move = this.currentMove;
    this.moveFrame++;
    this.invincible = move.invincibleFrames > this.moveFrame;

    const startupEnd = move.startup;
    const activeEnd = startupEnd + move.active;
    const totalEnd = activeEnd + move.recovery;

    if (this.moveFrame <= startupEnd) {
      if (this.state !== "ATTACK_STARTUP") this.setState("ATTACK_STARTUP");
    } else if (this.moveFrame <= activeEnd) {
      if (this.state !== "ATTACK_ACTIVE") this.setState("ATTACK_ACTIVE");
      if (this.lastMoveHitLanded && this.tryGatlingCancel()) return;
      if (move.isProjectile && this.projectileSpawnRequest) {
        // spawn handled by matchManager, which clears projectileSpawnRequest after reading it.
      }
    } else if (this.moveFrame <= totalEnd) {
      if (this.state !== "ATTACK_RECOVERY") this.setState("ATTACK_RECOVERY");
      if (this.tryGatlingCancel()) return;
    } else {
      this.currentMove = null;
      this.setState(this.position.y > 0 ? "AIRBORNE" : "IDLE");
    }
  }

  getActiveHitboxChain(): AttackChain | null {
    if (this.state !== "ATTACK_ACTIVE" || !this.currentMove) return null;
    return this.currentMove.activeChain;
  }

  /** Called by matchManager after a successful projectile spawn to clear the one-shot request. */
  consumeProjectileRequest(): { move: MoveBlueprint } | null {
    const req = this.projectileSpawnRequest;
    this.projectileSpawnRequest = null;
    return req;
  }

  // --- Reacting to being hit ----------------------------------------------

  /** Applies a landed hit (or block) from an opponent's move. Returns actual damage dealt (0 if blocked/invincible). */
  applyHit(move: MoveBlueprint, isBlocking: boolean, attackerFacing: 1 | -1): { damage: number; isCounterHit: boolean } {
    if (this.invincible) return { damage: 0, isCounterHit: false };

    const isCounterHit = this.state === "ATTACK_STARTUP" || this.state === "ATTACK_ACTIVE";
    const blocked = isBlocking && !isCounterHit;

    if (blocked) {
      this.hp = Math.max(0, this.hp - move.chipDamage);
      this.gainTension(move.tensionGain * 0.4);
      this.currentMoveHitstunRef = move;
      this.setState("BLOCKSTUN");
      this.stateTimer = 0;
      triggerHitstopVibration(this.hitReaction, 1, 0.01);
      return { damage: move.chipDamage, isCounterHit: false };
    }

    this.combo.hits++;
    const scale = this.combo.damageScaling;
    const dmg = Math.round(move.damage * scale * (isCounterHit ? 1.15 : 1));
    this.hp = Math.max(0, this.hp - dmg);
    this.gainTension(move.tensionGain * 0.6);
    this.combo.damageScaling = Math.max(0.3, this.combo.damageScaling - 0.08);
    this.combo.gravityScaling = Math.max(0.5, this.combo.gravityScaling - 0.05);

    const height: HitHeight = move.guardType === "high" ? "high" : move.guardType === "low" ? "low" : "mid";
    this.lastHitHeight = height;
    injectHitImpulse(this.hitReaction, height, move.knockback.x * attackerFacing, isCounterHit);
    triggerHitstopVibration(this.hitReaction, isCounterHit ? 3 : 2, isCounterHit ? 0.02 : 0.012);

    this.velocity.x = move.knockback.x * attackerFacing * this.combo.gravityScaling;
    this.velocity.y = move.knockback.y * this.combo.gravityScaling;

    this.currentMoveHitstunRef = move;
    if (move.launch || this.velocity.y > 0.05) {
      this.setState("LAUNCHED");
    } else {
      this.setState("HITSTUN");
    }
    this.stateTimer = 0;
    this.currentMove = null;

    if (this.hp <= 0) {
      this.setState("KO");
    }

    return { damage: dmg, isCounterHit };
  }

  private updateStun(_simSpeedScale: number): void {
    this.position.x += this.velocity.x;
    this.velocity.x *= 0.85;
    const move = this.currentMoveHitstunRef;
    const stunFrames = this.state === "BLOCKSTUN" ? move?.blockstun ?? 10 : move?.hitstun ?? 14;
    if (this.stateTimer >= stunFrames) {
      this.setState("IDLE");
    }
  }
  private currentMoveHitstunRef: MoveBlueprint | null = null;

  private updateLaunched(_simSpeedScale: number): void {
    this.position.x += this.velocity.x;
    this.velocity.y += GRAVITY * 0.8;
    this.position.y += this.velocity.y;
    this.velocity.x *= 0.97;
    if (this.position.y <= 0) {
      this.position.y = 0;
      this.setState("KNOCKDOWN");
      this.velocity.set(0, 0, 0);
    }
  }

  private updateKnockdown(): void {
    if (this.stateTimer >= 30) {
      this.setState("WAKEUP");
    }
  }

  private updateWakeup(): void {
    if (this.stateTimer >= 12) {
      this.setState("IDLE");
      this.combo = { hits: 0, damageScaling: 1, gravityScaling: 1 };
    }
  }

  /** Spends tension for a Roman Cancel if available and currently cancellable (recovery/hitstun). */
  tryRomanCancel(): boolean {
    if (this.tension < RC_TENSION_COST) return false;
    const cancellable = this.state === "ATTACK_RECOVERY" || this.state === "HITSTUN" || this.state === "BLOCKSTUN";
    if (!cancellable) return false;
    this.tension -= RC_TENSION_COST;
    this.currentMove = null;
    this.setState("ROMAN_CANCEL");
    this.velocity.set(0, 0, 0);
    return true;
  }

  private updateRomanCancel(): void {
    if (this.stateTimer >= 6) {
      this.setState("IDLE");
    }
  }

  /** Spends burst gauge for an invincible pushback escape during hitstun/blockstun. */
  tryBurst(): boolean {
    if (this.burst < MAX_BURST) return false;
    if (!this.isInHitstunOrBlock) return false;
    this.burst = 0;
    this.setState("BURST");
    this.invincible = true;
    this.velocity.x = -this.facing * 0.18;
    return true;
  }

  private updateBurstState(): void {
    if (this.stateTimer >= 20) {
      this.invincible = false;
      this.setState("IDLE");
    }
    this.position.x += this.velocity.x;
    this.velocity.x *= 0.85;
  }

  // --- Rig driving --------------------------------------------------------

  private updateHurtboxWorld(): void {
    this.rig.root.position.set(this.position.x, this.rig.hasClips ? this.position.y : 0, this.position.z);
    if (this.rig.hasClips) {
      // Inner FBX is rotated +0.38*PI; 0 keeps +68° (facing right, open to camera),
      // -0.76*PI flips to -68° (facing left, still open to camera).
      this.rig.root.rotation.y = this.facing === 1 ? 0 : -Math.PI * 0.76;
    } else {
      this.rig.root.rotation.y = this.facing === 1 ? 0 : Math.PI;
    }
    this.rig.root.updateMatrixWorld(true);
    updateHurtboxes(this.rig, this.hurtboxes);
  }

  private driveClips(): void {
    const play = this.rig.playClip?.bind(this.rig);
    if (!play) return;

    switch (this.state) {
      case "IDLE":
        if (this.justLandedFrames > 0) {
          play("LANDING", { loop: false, timeScale: 2.2, fadeDuration: 0.05 });
        } else {
          play("IDLE", { loop: true, timeScale: 1, fadeDuration: 0.1 });
        }
        break;
      case "WALK_F":
        play("WALK", { loop: true, timeScale: 1.15, fadeDuration: 0.08 });
        break;
      case "WALK_B":
        play("WALK", { loop: true, timeScale: -0.95, fadeDuration: 0.08 });
        break;
      case "DASH":
        play("DASH", { loop: true, timeScale: 1.75, fadeDuration: 0.06 });
        break;
      case "BACKDASH":
        play("BACKDASH", { loop: false, timeScale: 1.8, fadeDuration: 0.04, restart: this.stateTimer <= 1 });
        break;
      case "CROUCH":
        play("CROUCH", { loop: true, timeScale: 1, fadeDuration: 0.08 });
        break;
      case "JUMP_SQUAT":
        play("JUMP_SQUAT", { loop: false, timeScale: 2.5, fadeDuration: 0.04, restart: this.stateTimer <= 1 });
        break;
      case "AIRBORNE":
        play("AIRBORNE", { loop: true, timeScale: 1, fadeDuration: 0.08 });
        break;
      case "ATTACK_STARTUP":
      case "ATTACK_ACTIVE":
      case "ATTACK_RECOVERY":
        if (this.currentMove) {
          const clipName = this.currentMove.id;
          const totalSec = Math.max((this.currentMove.startup + this.currentMove.active + this.currentMove.recovery) / 60, 0.15);
          const clipDur = this.rig.getClipDuration?.(clipName) ?? 0.5;
          const timeScale = clamp(clipDur / totalSec, 0.8, 3.5);
          play(clipName, {
            loop: false,
            timeScale,
            fadeDuration: 0.04,
            restart: this.moveFrame <= 1,
          });
        }
        break;
      case "BLOCKSTUN":
        play("BLOCKSTUN", { loop: false, timeScale: 1.4, fadeDuration: 0.04, restart: this.stateTimer <= 1 });
        break;
      case "HITSTUN":
        play(this.lastHitHeight === "high" ? "HIT_HIGH" : "HIT_MID", {
          loop: false,
          timeScale: 1.2,
          fadeDuration: 0.03,
          restart: this.stateTimer <= 1,
        });
        break;
      case "LAUNCHED":
        play("LAUNCHED", { loop: false, timeScale: 1.1, fadeDuration: 0.04, restart: this.stateTimer <= 1 });
        break;
      case "KNOCKDOWN":
      case "KO":
        play("KO", { loop: false, timeScale: 1.2, fadeDuration: 0.06, clampWhenFinished: true, restart: this.stateTimer <= 1 });
        break;
      case "WAKEUP":
        play("WAKEUP", { loop: false, timeScale: 2.0, fadeDuration: 0.06, restart: this.stateTimer <= 1 });
        break;
      case "ROMAN_CANCEL":
      case "BURST":
        play(this.state, { loop: false, timeScale: 2.0, fadeDuration: 0.04, restart: this.stateTimer <= 1 });
        break;
      case "VICTORY":
        play("VICTORY", { loop: true, timeScale: 1, fadeDuration: 0.12 });
        break;
    }
  }

  private drivePose(opponentX: number): void {
    const mode: LocomotionMode =
      this.state === "WALK_F"
        ? "walkF"
        : this.state === "WALK_B"
          ? "walkB"
          : this.state === "DASH"
            ? "dash"
            : this.state === "BACKDASH"
              ? "backdash"
              : this.state === "CROUCH"
                ? "crouch"
                : this.state === "JUMP_SQUAT"
                  ? "jumpSquat"
                  : this.state === "AIRBORNE"
                    ? "airborne"
                    : "idle";

    const attack =
      this.currentMove && (this.state === "ATTACK_STARTUP" || this.state === "ATTACK_ACTIVE" || this.state === "ATTACK_RECOVERY")
        ? { move: this.currentMove, elapsedFrames: this.moveFrame }
        : null;

    const dx = (opponentX - this.position.x) * this.facing;
    const opponentDir = new THREE.Vector3(dx, 0, 1).normalize();

    const ctx: PoseContext = {
      rig: this.rig,
      facing: this.facing,
      rootPos: this.position,
      mode,
      time: this.time,
      crouchAmount: this.state === "CROUCH" ? 1 : 0,
      cyclePhase: this.cyclePhase,
      isGrounded: !this.isAirborne,
      attack,
      opponentDirLocal: opponentDir,
    };
    if (attack && attack.move.forgedCurve && attack.move.forgedData) {
      evaluateForgedSplinePose({
        rig: this.rig,
        facing: this.facing,
        rootPos: this.position,
        curve: attack.move.forgedCurve,
        frameData: attack.move.forgedData,
        elapsedFrames: attack.elapsedFrames,
      });
    } else {
      evaluatePose(ctx);
    }

    // Expression hooks tied to FSM state (angry on attack startup already set by keyframes;
    // this covers hitstun/KO/victory which keyframes don't drive).
    let expr: ExpressionName | null = null;
    if (this.state === "KO" || this.state === "HITSTUN" || this.state === "LAUNCHED") expr = "sad";
    else if (this.state === "VICTORY") expr = "happy";
    if (expr) applyStateExpression(this.rig, expr, 1);
  }

}
