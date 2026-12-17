// src/app/types.ts
// Frozen Phase 1 contracts for the VRM STRIVE // FORGE & CLASH game shell.
// All downstream screens (Phases 2-4) depend strictly on these interfaces.

import type { KeyMap } from "../combat/inputBuffer.ts";
import type { FighterSlot, OutlinePreset } from "../render/postOutline.ts";

export type AppScreen =
  | "TITLE"
  | "MAIN_MENU"
  | "LOBBY"
  | "CHAR_SELECT"
  | "MOVE_FORGE"
  | "VS_SPLASH"
  | "IN_MATCH"
  | "POST_MATCH";

export type PauseTab = "PAUSE" | "COMMAND_LIST" | "CONTROLS" | "SYSTEM";

export type GameModeId = "FORGE_CLASH" | "VERSUS" | "TRAINING" | "LOBBY_DUEL";

export type P2ControlType = "CPU_1" | "CPU_2" | "CPU_3" | "CPU_4" | "CPU_5" | "LOCAL_2P" | "GHOST";

export type ArchetypeId = "rushdown" | "heavy" | "allrounder";

export type StageThemeId = "obsidian" | "crimson" | "neon" | "halftone";

export interface FighterDNA {
  reach: number; // 0..100
  startup: number; // 0..100
  weight: number; // 0..100
}

export interface FighterPreviewHandle {
  slot: FighterSlot;
  name: string;
  dna: FighterDNA;
  isVRM: boolean;
}

export interface ForgedCurve {
  slot: "236S" | "623HS" | "214K" | "236D";
  name: string;
  points: { x: number; y: number }[];
  startup: number;
  active: number;
  recovery: number;
  onBlock: number;
}

export interface MoveForgeLoadout {
  id: string;
  name: string;
  archetype: ArchetypeId;
  curves: ForgedCurve[];
}

export interface DojoScroll {
  id: string;
  playerName: string;
  archetype: ArchetypeId;
  auraColor: string;
  loadout: MoveForgeLoadout;
  encoded?: string;
}

export interface FighterSelection {
  avatarId: string;
  avatarName: string;
  archetype: ArchetypeId;
  auraColor: string;
  loadoutId: string;
  locked: boolean;
  dna: FighterDNA;
}

export interface MatchRuleset {
  mode: GameModeId;
  roundsToWin: 1 | 2 | 3;
  timerSeconds: 60 | 99 | 0; // 0 = infinite
  forgeIntermissionSec: 0 | 10 | 15 | 30;
  stageTheme: StageThemeId;
}

export interface MatchConfig {
  ruleset: MatchRuleset;
  p1: FighterSelection;
  p2: FighterSelection;
  p2Control: P2ControlType;
  challengerScroll: DojoScroll | null;
}

export interface MatchStats {
  winner: FighterSlot;
  perfect: boolean;
  p1Rounds: number;
  p2Rounds: number;
  totalDamageP1: number;
  totalDamageP2: number;
  maxComboP1: number;
  maxComboP2: number;
  counterHitsP1: number;
  counterHitsP2: number;
  forgedLandedP1: number;
  forgedLandedP2: number;
  fastestRoundSec: number;
}

export interface SystemSettings {
  masterVolume: number; // 0..1
  uiVolume: number; // 0..1
  postOutlineEnabled: boolean;
  dprCap: 1.0 | 1.25 | 1.5;
  debugHitboxes: boolean;
  reducedCameraShake: boolean;
}

export interface KeybindConfig {
  p1: KeyMap;
  p2: KeyMap;
}

export interface AppState {
  screen: AppScreen;
  previousScreen: AppScreen | null;
  pauseOpen: boolean;
  pauseTab: PauseTab;
  settingsOnlyModal: boolean;
  audioUnlocked: boolean;
  detectedChallenger: DojoScroll | null;
  ruleset: MatchRuleset;
  p1: FighterSelection;
  p2: FighterSelection;
  p2Control: P2ControlType;
  activeScroll: DojoScroll | null;
  savedLoadouts: MoveForgeLoadout[];
  importedScrolls: DojoScroll[];
  settings: SystemSettings;
  keybinds: KeybindConfig;
  lastMatchStats: MatchStats | null;
}

export interface LobbyTransport {
  readonly kind: "local-async" | "websocket";
  encodeScroll(scroll: DojoScroll): string;
  decodeScroll(input: string): DojoScroll | null;
  listBuiltInRivals(): DojoScroll[];
}

export interface GameplayBridge {
  loadFighterVRM(slot: FighterSlot, source: File | string): Promise<FighterPreviewHandle>;
  startMatch(config: MatchConfig): void;
  resetMatch(): void;
  setPaused(paused: boolean): void;
  getMatchStats(): MatchStats;
  applyOutlinePreset(slot: FighterSlot, preset: OutlinePreset, durationSec?: number): void;
  setOutlineColor(slot: FighterSlot, colorHex: string): void;
  setOutlineEnabled(enabled: boolean): void;
  setDebugHitboxes(enabled: boolean): void;
  openMoveForge(slot: FighterSlot, loadout: MoveForgeLoadout, onSave: (updated: MoveForgeLoadout) => void): void;
}

export interface ScreenController {
  mount(container: HTMLElement): void;
  unmount(): void;
  onStateChange?(state: AppState): void;
}
