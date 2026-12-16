// src/combat/matchManager.ts
// Round flow, timers, KO slow-mo, hitstop freeze, combo scaling orchestration.
// Owns both Fighters + projectile list, runs the fixed 60Hz tick, and is the
// single place that resolves attacker-vs-defender hit/collision outcomes.

import * as THREE from "three";
import type { MatchMode, PlayerSide, RoundCallout } from "../core/types.ts";
import { FIXED_DT, clamp } from "../core/math.ts";
import { Fighter, MAX_HP, RC_TENSION_COST } from "./fighterFSM.ts";
import {
  capsulesOverlapSwept,
  computeHitboxForChain,
  hurtboxList,
  resolvePushboxes,
  spawnProjectile,
  updateProjectile,
  type Projectile,
} from "./collision.ts";
import type { CapsuleSegment } from "../core/types.ts";

export const ROUND_TIME_SECONDS = 99;
export const ROUNDS_TO_WIN = 2;

export interface MatchEvent {
  type: "hit" | "block" | "ko" | "romanCancel" | "burst" | "roundStart" | "roundEnd";
  side?: PlayerSide;
  isCounterHit?: boolean;
  damage?: number;
  comboHits?: number;
}

export class MatchManager {
  p1: Fighter;
  p2: Fighter;
  mode: MatchMode = "VS_AI";

  roundTime = ROUND_TIME_SECONDS;
  p1Wins = 0;
  p2Wins = 0;
  roundOver = false;

  /** Global sim speed multiplier; set to 0.25 for 36 frames when RC catches opponent. */
  private simSpeedScale = 1;
  private simSpeedTimer = 0;

  /** Hitstop: freezes gameplay advancement (not rendering) for N frames on hit. */
  private hitstopFrames = 0;

  projectiles: Projectile[] = [];
  private prevP1Hitbox: CapsuleSegment = { a: new THREE.Vector3(), b: new THREE.Vector3(), radius: 0 };
  private prevP2Hitbox: CapsuleSegment = { a: new THREE.Vector3(), b: new THREE.Vector3(), radius: 0 };
  private prevP1Hurtboxes: CapsuleSegment[] = [];
  private prevP2Hurtboxes: CapsuleSegment[] = [];

  callouts: RoundCallout[] = [];
  readonly events: MatchEvent[] = []; // drained by caller (HUD/VFX/audio) each tick

  constructor(p1: Fighter, p2: Fighter) {
    this.p1 = p1;
    this.p2 = p2;
  }

  setTrainingRefill(): void {
    if (this.mode !== "TRAINING") return;
    this.p1.hp = MAX_HP;
    this.p2.hp = MAX_HP;
    this.p1.tension = 100;
    this.p2.tension = 100;
  }

  private pushCallout(text: string, color: string): void {
    this.callouts.push({ text, color, ttl: 1.2 });
  }

  private pushEvent(e: MatchEvent): void {
    this.events.push(e);
  }

  requestRomanCancel(side: PlayerSide): void {
    const f = side === "P1" ? this.p1 : this.p2;
    if (f.tryRomanCancel()) {
      this.pushCallout("ROMAN CANCEL!", "#49e0ff");
      this.pushEvent({ type: "romanCancel", side });
      // Slow opponent's sim tick to 25% for 36 frames if caught in radius.
      const other = side === "P1" ? this.p2 : this.p1;
      if (Math.abs(other.position.x - f.position.x) < 2.2) {
        this.simSpeedScale = 0.25;
        this.simSpeedTimer = 36;
      }
    }
  }

  requestBurst(side: PlayerSide): void {
    const f = side === "P1" ? this.p1 : this.p2;
    if (f.tryBurst()) {
      this.pushEvent({ type: "burst", side });
    }
  }

  /** One fixed 60Hz tick. Returns true if the round just ended this tick. */
  tick(): boolean {
    if (this.roundOver) return true;

    if (this.hitstopFrames > 0) {
      this.hitstopFrames--;
      // During hitstop, fighters don't advance state but we still let hit-reaction
      // vibration/springs and VRM update run via a zero-length tick substitute.
      return false;
    }

    if (this.simSpeedTimer > 0) {
      this.simSpeedTimer--;
      if (this.simSpeedTimer === 0) this.simSpeedScale = 1;
    }

    if (this.mode !== "TRAINING") {
      this.roundTime = Math.max(0, this.roundTime - FIXED_DT);
    } else if (!this.p2.isInHitstunOrBlock && this.p2.state === "IDLE") {
      this.setTrainingRefill();
    }

    // Each fighter's own scale: Roman Cancel slows only the *caught* opponent,
    // approximated here as a global scale since we already gate by proximity above.
    this.p1.tick(this.p2.position.x, this.simSpeedScale);
    this.p2.tick(this.p1.position.x, this.simSpeedScale);

    this.resolvePushboxes();
    this.resolveProjectiles();
    this.resolveAttackCollisions();
    this.updateCallouts();

    if (this.p1.hp <= 0 || this.p2.hp <= 0 || this.roundTime <= 0) {
      return this.endRound();
    }
    return false;
  }

  private resolvePushboxes(): void {
    const groundedA = !this.p1.isAirborne;
    const groundedB = !this.p2.isAirborne;
    const [nx1, nx2] = resolvePushboxes(this.p1.position.x, this.p2.position.x, groundedA, groundedB);
    this.p1.position.x = nx1;
    this.p2.position.x = nx2;
  }

  private resolveProjectiles(): void {
    for (const p of this.projectiles) updateProjectile(p);
    this.projectiles = this.projectiles.filter((p) => {
      if (p.framesAlive > 180 || Math.abs(p.position.x) > 10) return false;
      const defender = p.owner === "P1" ? this.p2 : this.p1;
      const hurtboxes = hurtboxList(defender.hurtboxes);
      for (const hb of hurtboxes) {
        if (capsulesOverlapSwept(p.capsule, p.capsule, hb, hb)) {
          this.landHit(p.owner, p.owner === "P1" ? "P2" : "P1", p.move);
          return false; // projectile consumed on hit
        }
      }
      return true;
    });

    // Spawn newly-requested projectiles from either fighter (consumed one-shot).
    for (const [owner, fighter] of [["P1", this.p1], ["P2", this.p2]] as const) {
      const req = fighter.consumeProjectileRequest();
      if (req && fighter.state === "ATTACK_ACTIVE") {
        const spawnPos = fighter.position.clone();
        spawnPos.y += 0.5;
        this.projectiles.push(spawnProjectile(owner, req.move, spawnPos, fighter.facing));
      }
    }
  }

  private resolveAttackCollisions(): void {
    this.checkAttacker(this.p1, this.p2, "P1", "P2", this.prevP1Hitbox, this.prevP2Hurtboxes);
    this.checkAttacker(this.p2, this.p1, "P2", "P1", this.prevP2Hitbox, this.prevP1Hurtboxes);
  }

  private hitboxScratch: CapsuleSegment = { a: new THREE.Vector3(), b: new THREE.Vector3(), radius: 0 };

  private checkAttacker(
    attacker: Fighter,
    defender: Fighter,
    attackerSide: PlayerSide,
    defenderSide: PlayerSide,
    prevHitbox: CapsuleSegment,
    prevDefenderHurtboxes: CapsuleSegment[]
  ): void {
    const chain = attacker.getActiveHitboxChain();
    if (!chain || !attacker.currentMove) {
      prevHitbox.radius = 0;
      return;
    }
    const hb = computeHitboxForChain(attacker.rig, chain, attacker.currentMove.hitboxRadius, this.hitboxScratch);
    if (!hb) {
      prevHitbox.radius = 0;
      return;
    }

    const defenderHurtboxes = hurtboxList(defender.hurtboxes);
    const prevList = prevDefenderHurtboxes.length === defenderHurtboxes.length ? prevDefenderHurtboxes : defenderHurtboxes;

    let hit = false;
    if (prevHitbox.radius > 0) {
      for (let i = 0; i < defenderHurtboxes.length; i++) {
        const curr = defenderHurtboxes[i]!;
        const prev = prevList[i] ?? curr;
        if (capsulesOverlapSwept(prevHitbox, hb, prev, curr)) {
          hit = true;
          break;
        }
      }
    }

    // Save current frame as "prev" for next tick's swept test.
    prevHitbox.a.copy(hb.a);
    prevHitbox.b.copy(hb.b);
    prevHitbox.radius = hb.radius;

    if (hit && !attacker.lastMoveHitLanded) {
      attacker.lastMoveHitLanded = true;
      this.landHit(attackerSide, defenderSide, attacker.currentMove);
    }
  }

  private landHit(attackerSide: PlayerSide, defenderSide: PlayerSide, move: import("../core/types.ts").MoveBlueprint): void {
    const attacker = attackerSide === "P1" ? this.p1 : this.p2;
    const defender = defenderSide === "P1" ? this.p1 : this.p2;

    const defenderDir = this.readBlockDirection(defender);
    const isBlocking = this.isBlockingCorrectly(defender, move, defenderDir);

    const result = defender.applyHit(move, isBlocking, attacker.facing);
    const isBlocked = result.damage === move.chipDamage && !result.isCounterHit && isBlocking;

    if (!isBlocked) {
      attacker.gainTension(move.tensionGain);
      this.hitstopFrames = Math.max(this.hitstopFrames, result.isCounterHit ? move.counterHitstop : move.hitstop);
      this.pushEvent({
        type: "hit",
        side: defenderSide,
        isCounterHit: result.isCounterHit,
        damage: result.damage,
        comboHits: defender.combo.hits,
      });
      if (result.isCounterHit) this.pushCallout("COUNTER!", "#ff4d4d");
      else if (defender.combo.hits > 1) this.pushCallout(`${defender.combo.hits} HITS!`, "#ffd34d");
    } else {
      this.hitstopFrames = Math.max(this.hitstopFrames, Math.round(move.hitstop * 0.6));
      this.pushEvent({ type: "block", side: defenderSide, damage: result.damage });
    }

    if (defender.hp <= 0) {
      this.pushCallout("K.O.!", "#ffffff");
      this.pushEvent({ type: "ko", side: defenderSide });
    }
  }

  private readBlockDirection(f: Fighter): number {
    return f.input.current?.dir ?? 5;
  }

  private isBlockingCorrectly(defender: Fighter, move: import("../core/types.ts").MoveBlueprint, dir: number): boolean {
    if (defender.state === "ATTACK_STARTUP" || defender.state === "ATTACK_ACTIVE") return false;
    const holdingBack = dir === 4 || dir === 1 || dir === 7;
    if (!holdingBack) return false;
    const crouchGuard = dir === 1;
    if (move.guardType === "low" && !crouchGuard) return false;
    if (move.guardType === "high" && crouchGuard) return false;
    return true;
  }

  private updateCallouts(): void {
    for (const c of this.callouts) c.ttl -= FIXED_DT;
    this.callouts = this.callouts.filter((c) => c.ttl > 0);
  }

  private endRound(): boolean {
    this.roundOver = true;
    const timeUp = this.roundTime <= 0;
    if (this.p1.hp <= 0 && this.p2.hp <= 0) {
      // double KO: no winner credited this round beyond callout
    } else if (this.p1.hp <= 0 || (timeUp && this.p1.hp < this.p2.hp)) {
      this.p2Wins++;
    } else {
      this.p1Wins++;
    }
    this.pushEvent({ type: "roundEnd" });
    return true;
  }

  resetRound(): void {
    this.roundOver = false;
    this.roundTime = ROUND_TIME_SECONDS;
    this.hitstopFrames = 0;
    this.simSpeedScale = 1;
    this.simSpeedTimer = 0;
    this.projectiles = [];
    this.callouts = [];
    this.p1.hp = MAX_HP;
    this.p2.hp = MAX_HP;
    this.p1.tension = clamp(this.p1.tension, 0, 100);
    this.p2.tension = clamp(this.p2.tension, 0, 100);
    this.p1.position.set(-2.2, 0, 0);
    this.p2.position.set(2.2, 0, 0);
    this.p1.facing = 1;
    this.p2.facing = -1;
    this.pushEvent({ type: "roundStart" });
  }

  matchWinner(): PlayerSide | null {
    if (this.p1Wins >= ROUNDS_TO_WIN) return "P1";
    if (this.p2Wins >= ROUNDS_TO_WIN) return "P2";
    return null;
  }
}

export { RC_TENSION_COST };
