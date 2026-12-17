// src/ui/screens/vsSplash.ts
// Pre-Match VS Splash: 2.2s anime diagonal split overlay (skippable after 0.6s via key/click)
// displaying P1 vs P2 names, archetypes, and signature forged move titles before starting match.

import type {
  ArchetypeId,
  GameplayBridge,
  MoveForgeLoadout,
  ScreenController,
} from "../../app/types.ts";
import { appStore } from "../../app/appStore.ts";
import { uiAudio } from "../../app/uiAudio.ts";

const TOTAL_DURATION_MS = 2200;
const SKIP_UNLOCK_MS = 600;
const STYLE_ID = "vrm-vs-splash-styles";

function formatArchetype(id: ArchetypeId): string {
  switch (id) {
    case "rushdown":
      return "RUSHDOWN";
    case "heavy":
      return "HEAVY SWEEPER";
    case "allrounder":
      return "ALL-ROUNDER";
  }
}

function ensureStyles(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = `
    .vs-root {
      position: absolute;
      inset: 0;
      width: 100vw;
      height: 100vh;
      overflow: hidden;
      pointer-events: auto;
      display: flex;
      align-items: center;
      justify-content: center;
      user-select: none;
    }
    .vs-blade {
      position: absolute;
      top: 50%;
      width: 44%;
      padding: 24px 32px;
      background: var(--surface-glass);
      backdrop-filter: blur(8px);
      border: 1px solid var(--border-sharp);
      transition: transform 160ms var(--snap-ease), opacity 140ms var(--snap-ease);
    }
    .vs-blade-p1 {
      left: 0;
      transform: translate(0, -58%);
      border-left: 5px solid var(--p1-cyan);
      border-top-color: var(--p1-cyan);
      clip-path: polygon(0 0, 100% 0, calc(100% - 36px) 100%, 0 100%);
    }
    .vs-blade-p2 {
      right: 0;
      transform: translate(0, -42%);
      border-right: 5px solid var(--p2-crimson);
      border-bottom-color: var(--p2-crimson);
      clip-path: polygon(36px 0, 100% 0, 100% 100%, 0 100%);
      text-align: right;
    }
    .vs-name {
      font-family: var(--font-display);
      font-size: 44px;
      font-weight: 800;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      line-height: 1;
      transform: skewX(-6deg);
      color: var(--text-primary);
    }
    .vs-arch {
      margin-top: 6px;
      font-family: var(--font-mono);
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.16em;
      text-transform: uppercase;
    }
    .vs-moves {
      margin-top: 14px;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .vs-move-item {
      font-family: var(--font-mono);
      font-size: 11px;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      color: var(--text-secondary);
    }
    .vs-move-slot {
      color: var(--accent-forge);
      font-weight: 700;
      margin-right: 6px;
    }
    .vs-emblem {
      position: relative;
      z-index: 2;
      padding: 14px 28px;
      background: var(--surface-elevated);
      border: 2px solid var(--accent-gold-bright);
      clip-path: polygon(16px 0, 100% 0, calc(100% - 16px) 100%, 0 100%);
      transform: skewX(-8deg);
    }
    .vs-emblem-text {
      font-family: var(--font-display);
      font-size: 56px;
      font-weight: 800;
      letter-spacing: 0.12em;
      color: var(--accent-gold-bright);
      line-height: 1;
    }
    .vs-skip-hint {
      position: absolute;
      bottom: 24px;
      left: 50%;
      transform: translateX(-50%);
      padding: 6px 16px;
      background: var(--surface-steel);
      border: 1px solid var(--border-gold);
      font-family: var(--font-mono);
      font-size: 10px;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      color: var(--text-secondary);
      opacity: 0;
      transition: opacity 140ms var(--snap-ease);
    }
    .vs-skip-hint.is-visible {
      opacity: 1;
    }
  `;
  document.head.appendChild(style);
}

export class VsSplashScreen implements ScreenController {
  private root: HTMLDivElement | null = null;
  private skipHint: HTMLDivElement | null = null;
  private skipTimer: number | null = null;
  private finishTimer: number | null = null;
  private skippable = false;
  private finished = false;

  constructor(private readonly bridge: GameplayBridge) {}

  mount(container: HTMLElement): void {
    ensureStyles();
    this.skippable = false;
    this.finished = false;

    const state = appStore.getState();
    const p1Loadout = this.findLoadout(state.savedLoadouts, state.p1.loadoutId);
    const p2Loadout = this.findLoadout(state.savedLoadouts, state.p2.loadoutId);

    uiAudio.playVsClash();

    const root = document.createElement("div");
    root.className = "vs-root";
    this.root = root;

    // Left P1 Diagonal Blade
    const p1Blade = document.createElement("div");
    p1Blade.className = "vs-blade vs-blade-p1";
    p1Blade.appendChild(this.buildFighterBlock("P1 // CHALLENGER", state.p1.avatarName, formatArchetype(state.p1.archetype), "var(--p1-cyan)", p1Loadout));

    // Right P2 Diagonal Blade
    const p2Blade = document.createElement("div");
    p2Blade.className = "vs-blade vs-blade-p2";
    const p2Subtitle = `${formatArchetype(state.p2.archetype)} // ${state.p2Control.replace("_", " ")}`;
    p2Blade.appendChild(this.buildFighterBlock("P2 // OPPONENT", state.p2.avatarName, p2Subtitle, "var(--p2-crimson)", p2Loadout));

    // Center VS Emblem
    const emblem = document.createElement("div");
    emblem.className = "vs-emblem tac-hazard-strip";
    const emblemText = document.createElement("div");
    emblemText.className = "vs-emblem-text";
    emblemText.textContent = "VS";
    emblem.appendChild(emblemText);

    // Skip Hint
    const skipHint = document.createElement("div");
    skipHint.className = "vs-skip-hint";
    skipHint.textContent = "PRESS ANY KEY OR CLICK TO SKIP";
    this.skipHint = skipHint;

    root.appendChild(p1Blade);
    root.appendChild(p2Blade);
    root.appendChild(emblem);
    root.appendChild(skipHint);
    container.appendChild(root);

    window.addEventListener("keydown", this.handleSkip);
    root.addEventListener("click", this.handleSkip);

    this.skipTimer = window.setTimeout(() => {
      this.skipTimer = null;
      this.skippable = true;
      this.skipHint?.classList.add("is-visible");
    }, SKIP_UNLOCK_MS);

    this.finishTimer = window.setTimeout(() => {
      this.finishTimer = null;
      this.finish();
    }, TOTAL_DURATION_MS);
  }

  unmount(): void {
    this.clearTimers();
    window.removeEventListener("keydown", this.handleSkip);
    this.root?.removeEventListener("click", this.handleSkip);
    this.root?.remove();
    this.root = null;
    this.skipHint = null;
  }

  private readonly handleSkip = (): void => {
    if (!this.skippable || this.finished) return;
    uiAudio.playConfirm();
    this.finish();
  };

  private finish(): void {
    if (this.finished) return;
    this.finished = true;
    this.clearTimers();
    window.removeEventListener("keydown", this.handleSkip);
    this.root?.removeEventListener("click", this.handleSkip);

    appStore.setScreen("IN_MATCH");
    this.bridge.startMatch(appStore.buildMatchConfig());
  }

  private clearTimers(): void {
    if (this.skipTimer !== null) {
      window.clearTimeout(this.skipTimer);
      this.skipTimer = null;
    }
    if (this.finishTimer !== null) {
      window.clearTimeout(this.finishTimer);
      this.finishTimer = null;
    }
  }

  private findLoadout(loadouts: MoveForgeLoadout[], id: string): MoveForgeLoadout | undefined {
    return loadouts.find((l) => l.id === id) ?? loadouts[0];
  }

  private buildFighterBlock(
    micro: string,
    name: string,
    archetypeText: string,
    accentCss: string,
    loadout: MoveForgeLoadout | undefined
  ): HTMLDivElement {
    const wrap = document.createElement("div");

    const microEl = document.createElement("div");
    microEl.className = "tac-micro-label";
    microEl.style.color = accentCss;
    microEl.textContent = micro;

    const nameEl = document.createElement("div");
    nameEl.className = "vs-name";
    nameEl.textContent = name;

    const archEl = document.createElement("div");
    archEl.className = "vs-arch";
    archEl.style.color = accentCss;
    archEl.textContent = archetypeText;

    const movesEl = document.createElement("div");
    movesEl.className = "vs-moves";
    if (loadout) {
      for (const curve of loadout.curves.slice(0, 3)) {
        const row = document.createElement("div");
        row.className = "vs-move-item";
        const slotSpan = document.createElement("span");
        slotSpan.className = "vs-move-slot";
        slotSpan.textContent = curve.slot;
        const titleSpan = document.createElement("span");
        titleSpan.textContent = curve.name;
        row.appendChild(slotSpan);
        row.appendChild(titleSpan);
        movesEl.appendChild(row);
      }
    }

    wrap.appendChild(microEl);
    wrap.appendChild(nameEl);
    wrap.appendChild(archEl);
    wrap.appendChild(movesEl);
    return wrap;
  }
}
