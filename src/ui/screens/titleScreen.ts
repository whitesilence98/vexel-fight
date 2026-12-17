// src/ui/screens/titleScreen.ts
// Title Screen: sharp architectural lockup, animated grid accent, audio unlock,
// and ?challenger=<base64> fast-track entry.

import type { AppState, DojoScroll, ScreenController } from "../../app/types.ts";
import { appStore, type AppStore } from "../../app/appStore.ts";
import { uiAudio } from "../../app/uiAudio.ts";
import { createBladeButton } from "../components/bladeButton.ts";

const STYLE_ID = "vrm-strive-title-screen-styles";

function ensureStyles(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = `
    .title-screen {
      position: absolute;
      inset: 0;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: space-between;
      padding: 28px 40px 36px;
      overflow: hidden;
      user-select: none;
      cursor: pointer;
    }

    .title-grid-accent {
      position: absolute;
      inset: -40px;
      pointer-events: none;
      background-image:
        linear-gradient(to right, rgba(255, 255, 255, 0.045) 1px, transparent 1px),
        linear-gradient(to bottom, rgba(255, 255, 255, 0.045) 1px, transparent 1px);
      background-size: 64px 64px;
      mask-image: radial-gradient(ellipse 75% 65% at 50% 50%, rgba(0, 0, 0, 0.85), transparent 100%);
      animation: titleGridDrift 18s linear infinite;
    }

    @keyframes titleGridDrift {
      0% { transform: translate3d(0, 0, 0); }
      100% { transform: translate3d(64px, 64px, 0); }
    }

    .title-top-bar,
    .title-bottom-bar {
      position: relative;
      z-index: 2;
      width: 100%;
      display: flex;
      align-items: center;
      justify-content: space-between;
      border-top: 1px solid var(--border-subtle);
      padding-top: 10px;
    }

    .title-bottom-bar {
      border-top: none;
      border-bottom: 1px solid var(--border-subtle);
      padding-top: 0;
      padding-bottom: 10px;
    }

    .title-center {
      position: relative;
      z-index: 2;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 18px;
      text-align: center;
      max-width: 820px;
      width: 100%;
    }

    .title-lockup {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 6px;
      padding: 24px 44px;
      background: rgba(10, 12, 16, 0.62);
      border: 1px solid var(--border-sharp);
      border-left: 4px solid var(--accent-gold);
      border-right: 4px solid var(--accent-gold);
      backdrop-filter: blur(8px);
      clip-path: var(--chamfer-md);
    }

    .title-main {
      margin: 0;
      font-family: var(--font-display);
      font-size: clamp(44px, 6.2vw, 84px);
      font-weight: 800;
      line-height: 0.95;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      color: var(--text-primary);
      transform: skewX(-6deg);
    }

    .title-sub-row {
      display: flex;
      align-items: center;
      gap: 12px;
      margin-top: 4px;
    }

    .title-slash {
      color: var(--accent-gold);
      font-family: var(--font-display);
      font-size: 20px;
      font-weight: 800;
      letter-spacing: 0.14em;
    }

    .title-sub {
      font-family: var(--font-display);
      font-size: clamp(18px, 2.2vw, 28px);
      font-weight: 700;
      letter-spacing: 0.18em;
      text-transform: uppercase;
      color: var(--accent-gold-bright);
    }

    .title-hazard {
      width: 100%;
      height: 6px;
      margin-top: 8px;
      border-top: 1px solid var(--border-gold);
      border-bottom: 1px solid var(--border-subtle);
    }

    .title-prompt {
      padding: 10px 26px;
      background: var(--surface-glass);
      border: 1px solid var(--border-gold);
      font-family: var(--font-display);
      font-size: 16px;
      font-weight: 700;
      letter-spacing: 0.22em;
      text-transform: uppercase;
      color: var(--text-primary);
      clip-path: var(--chamfer-sm);
      animation: titlePromptPulse 1.6s ease-in-out infinite;
    }

    @keyframes titlePromptPulse {
      0%, 100% { opacity: 1; border-color: var(--border-gold); }
      50% { opacity: 0.55; border-color: var(--border-subtle); }
    }

    .title-challenger-wrap {
      width: min(520px, 90vw);
      margin-top: 4px;
    }
  `;
  document.head.appendChild(style);
}

export class TitleScreen implements ScreenController {
  private container: HTMLElement | null = null;
  private rootEl: HTMLDivElement | null = null;
  private challengerWrap: HTMLDivElement | null = null;
  private entered = false;

  constructor(private readonly store: AppStore = appStore) {}

  mount(container: HTMLElement): void {
    ensureStyles();
    this.container = container;
    this.entered = false;

    const root = document.createElement("div");
    root.className = "title-screen shell-interactive";

    const grid = document.createElement("div");
    grid.className = "title-grid-accent";
    root.appendChild(grid);

    // Top architectural telemetry bar
    const topBar = document.createElement("div");
    topBar.className = "title-top-bar";
    topBar.innerHTML = `
      <span class="tac-micro-label">VRM STRIVE // COMBAT SHELL REV 1.0</span>
      <span class="tac-micro-label tac-tabular">2.5D PROCEDURAL IK · MOVE FORGE ENGINE</span>
    `;
    root.appendChild(topBar);

    // Center lockup
    const center = document.createElement("div");
    center.className = "title-center";

    const lockup = document.createElement("div");
    lockup.className = "title-lockup";

    const kicker = document.createElement("div");
    kicker.className = "tac-micro-label";
    kicker.textContent = "TACTICAL ANIME FIGHTING ARENA";
    lockup.appendChild(kicker);

    const h1 = document.createElement("h1");
    h1.className = "title-main";
    h1.textContent = "VRM STRIVE";
    lockup.appendChild(h1);

    const subRow = document.createElement("div");
    subRow.className = "title-sub-row";

    const slash = document.createElement("span");
    slash.className = "title-slash";
    slash.textContent = "//";

    const sub = document.createElement("span");
    sub.className = "title-sub";
    sub.textContent = "FORGE & CLASH";

    subRow.appendChild(slash);
    subRow.appendChild(sub);
    lockup.appendChild(subRow);

    const hazard = document.createElement("div");
    hazard.className = "title-hazard tac-hazard-strip";
    lockup.appendChild(hazard);

    center.appendChild(lockup);

    const prompt = document.createElement("div");
    prompt.className = "title-prompt";
    prompt.textContent = "PRESS ANY KEY OR CLICK TO ENTER";
    center.appendChild(prompt);

    const challengerWrap = document.createElement("div");
    challengerWrap.className = "title-challenger-wrap";
    center.appendChild(challengerWrap);
    this.challengerWrap = challengerWrap;

    root.appendChild(center);

    // Bottom telemetry bar
    const bottomBar = document.createElement("div");
    bottomBar.className = "title-bottom-bar";
    bottomBar.innerHTML = `
      <span class="tac-micro-label">KEYBOARD + MOUSE DUAL INPUT</span>
      <span class="tac-micro-label tac-tabular">AUDIO: STANDBY</span>
    `;
    root.appendChild(bottomBar);

    root.addEventListener("click", this.handleEnter);
    window.addEventListener("keydown", this.handleKeyDown);

    this.rootEl = root;
    container.appendChild(root);

    this.renderChallenger(this.store.getState().detectedChallenger);
  }

  onStateChange(state: AppState): void {
    this.renderChallenger(state.detectedChallenger);
  }

  unmount(): void {
    window.removeEventListener("keydown", this.handleKeyDown);
    if (this.rootEl) {
      this.rootEl.removeEventListener("click", this.handleEnter);
      this.rootEl.remove();
      this.rootEl = null;
    }
    this.challengerWrap = null;
    this.container = null;
  }

  private renderChallenger(challenger: DojoScroll | null): void {
    if (!this.challengerWrap) return;
    this.challengerWrap.innerHTML = "";
    if (!challenger) return;

    const btn = createBladeButton({
      label: "CHALLENGER SCROLL DETECTED — ENTER ARENA",
      sublabel: `${challenger.playerName} · ${challenger.archetype.toUpperCase()}`,
      accent: "p2",
      onClick: () => {
        this.unlockAndProceed(challenger);
      },
    });
    btn.classList.add("is-focused");
    btn.addEventListener("click", (e) => e.stopPropagation());
    this.challengerWrap.appendChild(btn);
  }

  private unlockAndProceed(challenger: DojoScroll | null): void {
    if (this.entered) return;
    this.entered = true;

    const settings = this.store.getState().settings;
    uiAudio.setVolume(settings.uiVolume * settings.masterVolume);
    uiAudio.unlock();
    this.store.unlockAudio();
    uiAudio.playConfirm();

    if (challenger) {
      this.store.setActiveScroll(challenger);
      this.store.updateRuleset({ mode: "LOBBY_DUEL" });
      this.store.setScreen("LOBBY");
    } else {
      this.store.setScreen("MAIN_MENU");
    }
  }

  private readonly handleEnter = (): void => {
    this.unlockAndProceed(null);
  };

  private readonly handleKeyDown = (e: KeyboardEvent): void => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    e.preventDefault();
    this.unlockAndProceed(null);
  };
}
