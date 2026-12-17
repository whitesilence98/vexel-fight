// src/ui/screens/mainMenu.ts
// Main Menu / Mode Select: Left 34% angled blade menu + bottom-right mode telemetry card
// with unified FocusNav keyboard/mouse parity.

import type { AppState, ScreenController } from "../../app/types.ts";
import { appStore, type AppStore } from "../../app/appStore.ts";
import { createBladeButton } from "../components/bladeButton.ts";
import { FocusNav } from "../components/focusNav.ts";

interface MenuItemSpec {
  id: string;
  label: string;
  sublabel: string;
  code: string;
  description: string;
  specs: { key: string; val: string }[];
  action: (store: AppStore) => void;
}

const MENU_ITEMS: MenuItemSpec[] = [
  {
    id: "forge-clash",
    label: "FORGE & CLASH",
    sublabel: "3-ROUND ADAPT",
    code: "MODE // 01",
    description:
      "Signature 3-round Read & Adapt duel. Sculpt counter-curves during 15s between-round Move Forge intermissions.",
    specs: [
      { key: "ROUNDS", val: "FT2 (3 MAX)" },
      { key: "TIMER", val: "99 SEC" },
      { key: "FORGE BREAK", val: "15 SEC" },
    ],
    action: (store) => {
      store.updateRuleset({
        mode: "FORGE_CLASH",
        roundsToWin: 2,
        timerSeconds: 99,
        forgeIntermissionSec: 15,
      });
      store.resetLocks();
      store.setScreen("CHAR_SELECT");
    },
  },
  {
    id: "versus",
    label: "VERSUS MODE",
    sublabel: "2.5D DUEL",
    code: "MODE // 02",
    description:
      "Classic real-time 2.5D fighting match. Face CPU rivals (Lv.1–Lv.5) or local 2-player keyboard clash.",
    specs: [
      { key: "ROUNDS", val: "FT2" },
      { key: "TIMER", val: "99 SEC" },
      { key: "OPPONENT", val: "CPU / 2P" },
    ],
    action: (store) => {
      store.updateRuleset({
        mode: "VERSUS",
        roundsToWin: 2,
        timerSeconds: 99,
        forgeIntermissionSec: 0,
      });
      store.resetLocks();
      store.setScreen("CHAR_SELECT");
    },
  },
  {
    id: "training",
    label: "TRAINING DOJO",
    sublabel: "INFINITE LAB",
    code: "MODE // 03",
    description:
      "Infinite timer with auto-refilling HP & Tension, F1 Hitbox & Frame-Data strip, and instant Move Forge access.",
    specs: [
      { key: "TIMER", val: "INFINITE" },
      { key: "METERS", val: "AUTO-REFILL" },
      { key: "TOOLS", val: "F1 HITBOX / FORGE" },
    ],
    action: (store) => {
      store.updateRuleset({
        mode: "TRAINING",
        roundsToWin: 1,
        timerSeconds: 0,
        forgeIntermissionSec: 0,
      });
      store.resetLocks();
      store.setScreen("CHAR_SELECT");
    },
  },
  {
    id: "lobby",
    label: "LOBBY & CHALLENGE ROOM",
    sublabel: "GHOST SCROLLS",
    code: "MODE // 04",
    description:
      "Async Ghost Lobby & Dojo Scroll exchange. Share your forged loadout URL or challenge built-in & imported rivals.",
    specs: [
      { key: "TRANSPORT", val: "LOCAL ASYNC" },
      { key: "SCROLLS", val: "BASE64 URL" },
      { key: "RIVALS", val: "3 BUILT-IN + CUSTOM" },
    ],
    action: (store) => {
      store.setScreen("LOBBY");
    },
  },
  {
    id: "move-forge",
    label: "MOVE FORGE STUDIO",
    sublabel: "CURVE EDITOR",
    code: "MODE // 05",
    description:
      "Standalone kinetic curve workshop. Sculpt, name, and save 4-slot special loadouts for any archetype.",
    specs: [
      { key: "SLOTS", val: "236S / 623HS / 214K / 236D" },
      { key: "STORAGE", val: "LOCAL PERSISTED" },
      { key: "PREVIEW", val: "LIVE 3D IK" },
    ],
    action: (store) => {
      store.setScreen("MOVE_FORGE");
    },
  },
  {
    id: "system",
    label: "SYSTEM & CONTROLS",
    sublabel: "AUDIO / KEYS",
    code: "MODE // 06",
    description:
      "Configure P1 & P2 keybinds, audio mix, post-process outline renderer (F2), DPR cap, and combat accessibility.",
    specs: [
      { key: "INPUT", val: "P1 + P2 REMAP" },
      { key: "DISPLAY", val: "OUTLINE / DPR" },
      { key: "AUDIO", val: "WEB AUDIO SYNTH" },
    ],
    action: (store) => {
      store.openPause("SYSTEM", true);
    },
  },
];

const STYLE_ID = "vrm-strive-main-menu-styles";

function ensureStyles(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = `
    .main-menu-screen {
      position: absolute;
      inset: 0;
      display: flex;
      justify-content: space-between;
      align-items: stretch;
      padding: 28px 32px;
      pointer-events: none;
      overflow: hidden;
    }

    .main-menu-rail {
      width: clamp(340px, 34vw, 480px);
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 16px;
      pointer-events: auto;
    }

    .main-menu-header {
      padding: 14px 18px;
      background: var(--surface-glass);
      border: 1px solid var(--border-subtle);
      border-left: 3px solid var(--accent-gold);
      backdrop-filter: blur(8px);
      clip-path: var(--chamfer-sm);
    }

    .main-menu-title {
      margin: 2px 0 0;
      font-family: var(--font-display);
      font-size: 28px;
      font-weight: 800;
      letter-spacing: 0.09em;
      text-transform: uppercase;
      color: var(--text-primary);
      transform: skewX(-5deg);
    }

    .main-menu-list {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }

    .main-menu-footer {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 8px 12px;
      background: rgba(10, 12, 16, 0.65);
      border: 1px solid var(--border-subtle);
    }

    .main-menu-telemetry {
      align-self: flex-end;
      width: clamp(300px, 28vw, 390px);
      padding: 18px 20px;
      display: flex;
      flex-direction: column;
      gap: 12px;
      pointer-events: auto;
    }

    .telemetry-head {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      border-bottom: 1px solid var(--border-subtle);
      padding-bottom: 8px;
    }

    .telemetry-title {
      margin: 0;
      font-family: var(--font-display);
      font-size: 22px;
      font-weight: 800;
      letter-spacing: 0.08em;
      color: var(--accent-gold-bright);
      text-transform: uppercase;
    }

    .telemetry-desc {
      margin: 0;
      font-size: 12px;
      line-height: 1.5;
      color: var(--text-secondary);
    }

    .telemetry-specs {
      display: flex;
      flex-direction: column;
      gap: 5px;
      border-top: 1px solid var(--border-subtle);
      padding-top: 10px;
    }

    .telemetry-spec-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 11px;
    }

    .telemetry-spec-val {
      color: var(--text-primary);
      font-weight: 600;
    }
  `;
  document.head.appendChild(style);
}

export class MainMenuScreen implements ScreenController {
  private rootEl: HTMLDivElement | null = null;
  private focusNav: FocusNav | null = null;
  private telemetryCode: HTMLSpanElement | null = null;
  private telemetryTitle: HTMLHeadingElement | null = null;
  private telemetryDesc: HTMLParagraphElement | null = null;
  private telemetrySpecs: HTMLDivElement | null = null;
  private navPaused = false;

  constructor(private readonly store: AppStore = appStore) {}

  mount(container: HTMLElement): void {
    ensureStyles();

    const root = document.createElement("div");
    root.className = "main-menu-screen";

    // Left 34% angled blade rail
    const rail = document.createElement("div");
    rail.className = "main-menu-rail";

    const header = document.createElement("div");
    header.className = "main-menu-header";
    header.innerHTML = `
      <div class="tac-micro-label">VRM STRIVE // MAIN TERMINAL</div>
      <h2 class="main-menu-title">SELECT MODE</h2>
    `;
    rail.appendChild(header);

    const list = document.createElement("div");
    list.className = "main-menu-list";

    const buttons: HTMLButtonElement[] = [];
    for (const item of MENU_ITEMS) {
      const btn = createBladeButton({
        label: item.label,
        sublabel: item.sublabel,
        onClick: () => item.action(this.store),
      });
      buttons.push(btn);
      list.appendChild(btn);
    }
    rail.appendChild(list);

    const footer = document.createElement("div");
    footer.className = "main-menu-footer";
    footer.innerHTML = `
      <span class="tac-micro-label">W/S OR ↑/↓ NAVIGATE</span>
      <span class="tac-micro-label">ENTER / U CONFIRM · ESC TITLE</span>
    `;
    rail.appendChild(footer);

    root.appendChild(rail);

    // Bottom-right mode telemetry card
    const telemetry = document.createElement("div");
    telemetry.className = "main-menu-telemetry tac-panel";

    const tHead = document.createElement("div");
    tHead.className = "telemetry-head";

    const tTitle = document.createElement("h3");
    tTitle.className = "telemetry-title";
    this.telemetryTitle = tTitle;

    const tCode = document.createElement("span");
    tCode.className = "tac-micro-label tac-tabular";
    this.telemetryCode = tCode;

    tHead.appendChild(tTitle);
    tHead.appendChild(tCode);
    telemetry.appendChild(tHead);

    const tDesc = document.createElement("p");
    tDesc.className = "telemetry-desc";
    this.telemetryDesc = tDesc;
    telemetry.appendChild(tDesc);

    const tSpecs = document.createElement("div");
    tSpecs.className = "telemetry-specs";
    this.telemetrySpecs = tSpecs;
    telemetry.appendChild(tSpecs);

    root.appendChild(telemetry);

    this.rootEl = root;
    container.appendChild(root);

    this.focusNav = new FocusNav({
      items: buttons,
      orientation: "vertical",
      initialIndex: 0,
      onFocusChange: (idx) => this.renderTelemetry(idx),
      onBack: () => this.store.setScreen("TITLE"),
    });
    this.focusNav.attach();
    this.navPaused = false;
    this.renderTelemetry(0);
  }

  onStateChange(state: AppState): void {
    if (!this.focusNav) return;
    if (state.pauseOpen && !this.navPaused) {
      this.focusNav.detach();
      this.navPaused = true;
    } else if (!state.pauseOpen && this.navPaused) {
      this.focusNav.attach();
      this.navPaused = false;
    }
  }

  unmount(): void {
    this.focusNav?.detach();
    this.focusNav = null;
    this.rootEl?.remove();
    this.rootEl = null;
    this.telemetryCode = null;
    this.telemetryTitle = null;
    this.telemetryDesc = null;
    this.telemetrySpecs = null;
  }

  private renderTelemetry(index: number): void {
    const item = MENU_ITEMS[index];
    if (!item || !this.telemetryTitle || !this.telemetryCode || !this.telemetryDesc || !this.telemetrySpecs) {
      return;
    }
    this.telemetryTitle.textContent = item.label;
    this.telemetryCode.textContent = item.code;
    this.telemetryDesc.textContent = item.description;

    this.telemetrySpecs.innerHTML = "";
    for (const spec of item.specs) {
      const row = document.createElement("div");
      row.className = "telemetry-spec-row";

      const k = document.createElement("span");
      k.className = "tac-micro-label";
      k.textContent = spec.key;

      const v = document.createElement("span");
      v.className = "telemetry-spec-val tac-tabular";
      v.textContent = spec.val;

      row.appendChild(k);
      row.appendChild(v);
      this.telemetrySpecs.appendChild(row);
    }
  }
}
