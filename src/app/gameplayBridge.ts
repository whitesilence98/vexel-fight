// src/app/gameplayBridge.ts
// Phase 4: Adapter factory bridging shell UI actions to existing engine instances
// in src/main.ts without modifying combat/ or rig/.

import type { FighterSlot, OutlinePreset } from "../render/postOutline.ts";
import type {
  FighterPreviewHandle,
  GameplayBridge,
  MatchConfig,
  MatchStats,
  MoveForgeLoadout,
} from "./types.ts";

export interface GameplayBridgeDeps {
  loadFighterVRM: (slot: FighterSlot, source: File | string) => Promise<FighterPreviewHandle>;
  startMatch: (config: MatchConfig) => void;
  resetMatch: () => void;
  setPaused: (paused: boolean) => void;
  getMatchStats?: () => MatchStats;
  applyOutlinePreset?: (slot: FighterSlot, preset: OutlinePreset, durationSec?: number) => void;
  setOutlineColor?: (slot: FighterSlot, colorHex: string) => void;
  setOutlineEnabled?: (enabled: boolean) => void;
  setDebugHitboxes?: (enabled: boolean) => void;
  openMoveForge?: (
    slot: FighterSlot,
    loadout: MoveForgeLoadout,
    onSave: (updated: MoveForgeLoadout) => void
  ) => void;
}

const DEFAULT_MATCH_STATS: MatchStats = {
  winner: "p1",
  perfect: false,
  p1Rounds: 0,
  p2Rounds: 0,
  totalDamageP1: 0,
  totalDamageP2: 0,
  maxComboP1: 0,
  maxComboP2: 0,
  counterHitsP1: 0,
  counterHitsP2: 0,
  forgedLandedP1: 0,
  forgedLandedP2: 0,
  fastestRoundSec: 0,
};

export function createGameplayBridge(deps: GameplayBridgeDeps): GameplayBridge {
  return {
    loadFighterVRM(slot: FighterSlot, source: File | string): Promise<FighterPreviewHandle> {
      return deps.loadFighterVRM(slot, source);
    },

    startMatch(config: MatchConfig): void {
      deps.setOutlineColor?.("p1", config.p1.auraColor);
      deps.setOutlineColor?.("p2", config.p2.auraColor);
      deps.startMatch(config);
    },

    resetMatch(): void {
      deps.resetMatch();
    },

    setPaused(paused: boolean): void {
      deps.setPaused(paused);
    },

    getMatchStats(): MatchStats {
      return deps.getMatchStats ? deps.getMatchStats() : { ...DEFAULT_MATCH_STATS };
    },

    applyOutlinePreset(slot: FighterSlot, preset: OutlinePreset, durationSec?: number): void {
      deps.applyOutlinePreset?.(slot, preset, durationSec);
    },

    setOutlineColor(slot: FighterSlot, colorHex: string): void {
      deps.setOutlineColor?.(slot, colorHex);
    },

    setOutlineEnabled(enabled: boolean): void {
      deps.setOutlineEnabled?.(enabled);
    },

    setDebugHitboxes(enabled: boolean): void {
      deps.setDebugHitboxes?.(enabled);
    },

    openMoveForge(
      slot: FighterSlot,
      loadout: MoveForgeLoadout,
      onSave: (updated: MoveForgeLoadout) => void
    ): void {
      if (deps.openMoveForge) {
        deps.openMoveForge(slot, loadout, onSave);
      } else {
        onSave(loadout);
      }
    },
  };
}
