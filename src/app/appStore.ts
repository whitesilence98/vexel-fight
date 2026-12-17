// src/app/appStore.ts
// Typed reactive store & screen FSM for the game shell.

import type {
  AppScreen,
  AppState,
  DojoScroll,
  FighterSelection,
  KeybindConfig,
  MatchConfig,
  MatchRuleset,
  MatchStats,
  MoveForgeLoadout,
  P2ControlType,
  PauseTab,
  SystemSettings,
} from "./types.ts";
import {
  DEFAULT_LOADOUTS,
  detectChallengerFromUrl,
  loadImportedScrolls,
  loadKeybinds,
  loadSavedLoadouts,
  loadSettings,
  saveImportedScrolls,
  saveKeybinds,
  saveLoadouts,
  saveSettings,
} from "./persistence.ts";

export type StoreListener = (state: AppState) => void;

const DEFAULT_P1: FighterSelection = {
  avatarId: "default-fbx",
  avatarName: "STRIKER // 01",
  archetype: "rushdown",
  auraColor: "#38bdf8",
  loadoutId: DEFAULT_LOADOUTS[0]!.id,
  locked: false,
  dna: { reach: 72, startup: 88, weight: 58 },
};

const DEFAULT_P2: FighterSelection = {
  avatarId: "default-fbx",
  avatarName: "SWEEPER // 02",
  archetype: "heavy",
  auraColor: "#fb7185",
  loadoutId: DEFAULT_LOADOUTS[1]!.id,
  locked: false,
  dna: { reach: 86, startup: 64, weight: 82 },
};

const DEFAULT_RULESET: MatchRuleset = {
  mode: "FORGE_CLASH",
  roundsToWin: 2,
  timerSeconds: 99,
  forgeIntermissionSec: 15,
  stageTheme: "obsidian",
};

export class AppStore {
  private state: AppState;
  private readonly listeners = new Set<StoreListener>();

  constructor() {
    const detected = detectChallengerFromUrl();
    this.state = {
      screen: "TITLE",
      previousScreen: null,
      pauseOpen: false,
      pauseTab: "PAUSE",
      settingsOnlyModal: false,
      audioUnlocked: false,
      detectedChallenger: detected,
      ruleset: { ...DEFAULT_RULESET },
      p1: { ...DEFAULT_P1 },
      p2: { ...DEFAULT_P2 },
      p2Control: "CPU_3",
      activeScroll: detected,
      savedLoadouts: loadSavedLoadouts(),
      importedScrolls: loadImportedScrolls(),
      settings: loadSettings(),
      keybinds: loadKeybinds(),
      lastMatchStats: null,
    };
  }

  getState(): AppState {
    return this.state;
  }

  subscribe(listener: StoreListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }

  setScreen(next: AppScreen): void {
    if (this.state.screen === next) return;
    const prev = this.state.screen;
    this.state = {
      ...this.state,
      previousScreen: prev,
      screen: next,
      pauseOpen: false,
      settingsOnlyModal: false,
    };
    this.emit();
  }

  unlockAudio(): void {
    if (this.state.audioUnlocked) return;
    this.state = { ...this.state, audioUnlocked: true };
    this.emit();
  }

  openPause(tab: PauseTab = "PAUSE", settingsOnly = false): void {
    this.state = {
      ...this.state,
      pauseOpen: true,
      pauseTab: tab,
      settingsOnlyModal: settingsOnly,
    };
    this.emit();
  }

  closePause(): void {
    if (!this.state.pauseOpen) return;
    this.state = { ...this.state, pauseOpen: false, settingsOnlyModal: false };
    this.emit();
  }

  setPauseTab(tab: PauseTab): void {
    if (this.state.pauseTab === tab) return;
    this.state = { ...this.state, pauseTab: tab };
    this.emit();
  }

  updateRuleset(patch: Partial<MatchRuleset>): void {
    this.state = {
      ...this.state,
      ruleset: { ...this.state.ruleset, ...patch },
    };
    this.emit();
  }

  updateFighter(slot: "p1" | "p2", patch: Partial<FighterSelection>): void {
    this.state = {
      ...this.state,
      [slot]: { ...this.state[slot], ...patch },
    };
    this.emit();
  }

  resetLocks(): void {
    this.state = {
      ...this.state,
      p1: { ...this.state.p1, locked: false },
      p2: { ...this.state.p2, locked: false },
    };
    this.emit();
  }

  setP2Control(control: P2ControlType): void {
    this.state = { ...this.state, p2Control: control };
    this.emit();
  }

  setActiveScroll(scroll: DojoScroll | null): void {
    this.state = {
      ...this.state,
      activeScroll: scroll,
      p2Control: scroll ? "GHOST" : this.state.p2Control,
      p2: scroll
        ? {
            ...this.state.p2,
            avatarName: scroll.playerName,
            archetype: scroll.archetype,
            auraColor: scroll.auraColor,
            loadoutId: scroll.loadout.id,
          }
        : this.state.p2,
    };
    this.emit();
  }

  addImportedScroll(scroll: DojoScroll): void {
    const next = [scroll, ...this.state.importedScrolls.filter((s) => s.id !== scroll.id)].slice(0, 12);
    saveImportedScrolls(next);
    this.state = { ...this.state, importedScrolls: next };
    this.emit();
  }

  upsertLoadout(loadout: MoveForgeLoadout): void {
    const exists = this.state.savedLoadouts.some((l) => l.id === loadout.id);
    const next = exists
      ? this.state.savedLoadouts.map((l) => (l.id === loadout.id ? loadout : l))
      : [...this.state.savedLoadouts, loadout];
    saveLoadouts(next);
    this.state = { ...this.state, savedLoadouts: next };
    this.emit();
  }

  updateSettings(patch: Partial<SystemSettings>): void {
    const next = { ...this.state.settings, ...patch };
    saveSettings(next);
    this.state = { ...this.state, settings: next };
    this.emit();
  }

  updateKeybinds(keybinds: KeybindConfig): void {
    saveKeybinds(keybinds);
    this.state = { ...this.state, keybinds };
    this.emit();
  }

  setMatchStats(stats: MatchStats): void {
    this.state = { ...this.state, lastMatchStats: stats };
    this.emit();
  }

  buildMatchConfig(): MatchConfig {
    return {
      ruleset: { ...this.state.ruleset },
      p1: { ...this.state.p1 },
      p2: { ...this.state.p2 },
      p2Control: this.state.p2Control,
      challengerScroll: this.state.activeScroll,
    };
  }
}

export const appStore = new AppStore();
