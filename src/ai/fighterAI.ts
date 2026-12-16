// src/ai/fighterAI.ts
// Spacing-aware Utility AI with a human-like reaction delay queue. Drives a
// virtual input source (same `isDown(code)` interface as KeyboardSource) so
// it plugs into the exact same InputBuffer/KeyMap pipeline as a human.

import type { KeyMap } from "../combat/inputBuffer.ts";
import type { Fighter } from "../combat/fighterFSM.ts";

/** Virtual key source: AI writes into it, InputBuffer reads it exactly like real keyboard state. */
export class VirtualInputSource {
  private held = new Set<string>();
  isDown(code: string): boolean {
    return this.held.has(code);
  }
  press(code: string): void {
    this.held.add(code);
  }
  release(code: string): void {
    this.held.delete(code);
  }
  releaseAll(): void {
    this.held.clear();
  }
}

export const AI_KEYS: KeyMap = {
  up: "AI_UP",
  down: "AI_DOWN",
  left: "AI_LEFT",
  right: "AI_RIGHT",
  P: "AI_P",
  K: "AI_K",
  S: "AI_S",
  HS: "AI_HS",
  D: "AI_D",
  RC: "AI_RC",
  BURST: "AI_BURST",
};

type SpacingBand = "pointBlank" | "footsie" | "far";

interface QueuedCommand {
  framesRemaining: number;
  apply: () => void;
}

const REACTION_DELAY_MIN = 14;
const REACTION_DELAY_MAX = 20;

export class FighterAI {
  private readonly source: VirtualInputSource;
  private queue: QueuedCommand[] = [];
  private decisionCooldown = 0;
  private pokeCooldown = 0;

  constructor(source: VirtualInputSource) {
    this.source = source;
  }

  private queueDelayed(apply: () => void): void {
    const delay = REACTION_DELAY_MIN + Math.floor(Math.random() * (REACTION_DELAY_MAX - REACTION_DELAY_MIN));
    this.queue.push({ framesRemaining: delay, apply });
  }

  private spacingBand(dist: number): SpacingBand {
    if (dist < 1.2) return "pointBlank";
    if (dist < 3.2) return "footsie";
    return "far";
  }

  private tapButton(code: string): void {
    this.source.press(code);
    // Released after a short delay by scheduling a follow-up frame toggle below.
    this.pendingReleases.push({ code, framesRemaining: 3 });
  }
  private pendingReleases: { code: string; framesRemaining: number }[] = [];

  /** Call once per fixed 60Hz tick, after reading `self`/`opponent` fighter state. */
  tick(self: Fighter, opponent: Fighter): void {
    // Drain the reaction-delay queue every frame, independent of decision cadence.
    this.queue = this.queue.filter((cmd) => {
      cmd.framesRemaining--;
      if (cmd.framesRemaining <= 0) {
        cmd.apply();
        return false;
      }
      return true;
    });
    this.pendingReleases = this.pendingReleases.filter((r) => {
      r.framesRemaining--;
      if (r.framesRemaining <= 0) {
        this.source.release(r.code);
        return false;
      }
      return true;
    });

    // Always release horizontal holds first; decisions below re-press as needed each tick.
    this.source.release(AI_KEYS.left);
    this.source.release(AI_KEYS.right);
    this.source.release(AI_KEYS.down);

    if (this.decisionCooldown > 0) {
      this.decisionCooldown--;
    }
    if (this.pokeCooldown > 0) this.pokeCooldown--;

    const dist = Math.abs(self.position.x - opponent.position.x);
    const band = this.spacingBand(dist);
    const facing = self.facing;
    const forwardCode = facing === 1 ? AI_KEYS.right : AI_KEYS.left;
    const backCode = facing === 1 ? AI_KEYS.left : AI_KEYS.right;

    // --- Reactive blocking (immediate, not delayed - blocking is the one
    // thing real players react to almost on-reflex via held-back habit) ---
    if (opponent.state === "ATTACK_ACTIVE" || opponent.state === "ATTACK_STARTUP") {
      const move = opponent.currentMove;
      if (move && dist < 2.0 && self.state !== "ATTACK_STARTUP" && self.state !== "ATTACK_ACTIVE") {
        if (move.guardType === "low") this.source.press(AI_KEYS.down);
        this.source.press(backCode);
        return;
      }
    }

    if (self.isInHitstunOrBlock) {
      // Roman Cancel pressure escape / Burst attempt at high tension, delayed like a human read.
      if (self.tension >= 50 && this.decisionCooldown === 0) {
        this.decisionCooldown = 30;
        this.queueDelayed(() => this.tapButton(AI_KEYS.RC));
      } else if (self.burst >= 100 && this.decisionCooldown === 0) {
        this.decisionCooldown = 60;
        this.queueDelayed(() => this.tapButton(AI_KEYS.BURST));
      }
      return;
    }

    if (this.decisionCooldown > 0) return;

    // Anti-air: opponent airborne and closing in.
    if (opponent.isAirborne && dist < 2.5 && self.state === "IDLE") {
      this.decisionCooldown = 18;
      this.queueDelayed(() => this.tapButton(AI_KEYS.P)); // 6P via forward+P requires dir=6; simplified to P here
      return;
    }

    switch (band) {
      case "far":
        this.decisionCooldown = 6;
        this.source.press(forwardCode);
        break;
      case "footsie":
        if (this.pokeCooldown === 0 && Math.random() < 0.04) {
          this.pokeCooldown = 40;
          this.decisionCooldown = 20;
          this.queueDelayed(() => this.tapButton(AI_KEYS.S));
        } else if (Math.random() < 0.3) {
          this.source.press(forwardCode);
        }
        break;
      case "pointBlank":
        if (Math.random() < 0.08) {
          this.decisionCooldown = 16;
          // Gatling confirm: 5P -> 5K -> 5S -> 236S over successive decisions.
          this.queueDelayed(() => this.tapButton(AI_KEYS.P));
        } else if (Math.random() < 0.15) {
          this.source.press(backCode); // footsie retreat
        }
        break;
    }
  }
}
