// src/ui/screens/pauseAndSettings.ts
// Tabbed Pause, Command List, Controls (P1/P2 Keybind Remapper), and System Settings overlay.

import type { KeyMap } from "../../combat/inputBuffer.ts";
import type {
  AppState,
  GameplayBridge,
  KeybindConfig,
  MoveForgeLoadout,
  PauseTab,
  ScreenController,
  SystemSettings,
} from "../../app/types.ts";
import { appStore, type AppStore } from "../../app/appStore.ts";
import { DEFAULT_KEYBINDS, DEFAULT_LOADOUTS } from "../../app/persistence.ts";
import { uiAudio } from "../../app/uiAudio.ts";
import { createBladeButton, createMiniCurveSvg, showToast } from "../components/bladeButton.ts";
import { FocusNav } from "../components/focusNav.ts";

type KeyAction = keyof KeyMap;

interface ActionMeta {
  key: KeyAction;
  label: string;
}

const KEY_ACTIONS: ActionMeta[] = [
  { key: "up", label: "JUMP / UP" },
  { key: "down", label: "CROUCH / DOWN" },
  { key: "left", label: "MOVE LEFT" },
  { key: "right", label: "MOVE RIGHT" },
  { key: "P", label: "PUNCH (P)" },
  { key: "K", label: "KICK (K)" },
  { key: "S", label: "SLASH (S)" },
  { key: "HS", label: "HEAVY SLASH (HS)" },
  { key: "D", label: "DUST / SWEEP (D)" },
  { key: "RC", label: "ROMAN CANCEL" },
  { key: "BURST", label: "PSYCH BURST" },
];

const ALL_TABS: { id: PauseTab; label: string }[] = [
  { id: "PAUSE", label: "PAUSE" },
  { id: "COMMAND_LIST", label: "COMMAND LIST" },
  { id: "CONTROLS", label: "CONTROLS" },
  { id: "SYSTEM", label: "SYSTEM" },
];

const NORMALS_LIST: { btn: KeyAction; name: string; startup: string; note: string }[] = [
  { btn: "P", name: "5P / 2P PUNCH", startup: "4F", note: "FAST JAB · RAPID CANCEL" },
  { btn: "K", name: "5K / 2K KICK", startup: "6F", note: "LOW POKE · DASH CANCEL" },
  { btn: "S", name: "c.S / f.S SLASH", startup: "7F", note: "PRIMARY GATLING STARTER" },
  { btn: "HS", name: "5HS / 6HS HEAVY", startup: "11F", note: "HIGH DAMAGE · COUNTER LAUNCH" },
  { btn: "D", name: "5D / 2D DUST", startup: "14F", note: "5D OVERHEAD · 2D HARD KNOCKDOWN" },
];

const DPR_OPTIONS: (1.0 | 1.25 | 1.5)[] = [1.0, 1.25, 1.5];

function formatKeyCode(code: string): string {
  if (code.startsWith("Key")) return code.slice(3);
  if (code.startsWith("Digit")) return code.slice(5);
  if (code.startsWith("Numpad")) return `NUM ${code.slice(6)}`;
  if (code === "ArrowUp") return "↑";
  if (code === "ArrowDown") return "↓";
  if (code === "ArrowLeft") return "←";
  if (code === "ArrowRight") return "→";
  if (code === "Space") return "SPACE";
  return code.toUpperCase();
}

const STYLE_ID = "vrm-strive-pause-settings-styles";

function ensureStyles(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = `
    .pause-backdrop {
      position: absolute;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      background: rgba(10, 12, 16, 0.72);
      backdrop-filter: blur(8px);
      pointer-events: auto;
      overflow: hidden;
    }

    .pause-console {
      width: min(940px, 92vw);
      height: min(620px, 88vh);
      display: flex;
      flex-direction: column;
      background: var(--surface-steel);
      border: 1px solid var(--border-sharp);
      border-top: 2px solid var(--accent-gold);
      clip-path: var(--chamfer-md);
      overflow: hidden;
    }

    .pause-tab-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 0 16px;
      height: 46px;
      background: rgba(10, 12, 16, 0.85);
      border-bottom: 1px solid var(--border-subtle);
      flex-shrink: 0;
    }

    .pause-tabs-group {
      display: flex;
      align-items: stretch;
      height: 100%;
      gap: 4px;
    }

    .pause-keycap {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 24px;
      height: 22px;
      padding: 0 6px;
      align-self: center;
      background: rgba(255, 255, 255, 0.06);
      border: 1px solid var(--border-sharp);
      font-family: var(--font-mono);
      font-size: 10px;
      font-weight: 700;
      color: var(--accent-gold-bright);
    }

    .pause-tab-btn {
      padding: 0 18px;
      background: transparent;
      border: none;
      border-bottom: 2px solid transparent;
      color: var(--text-secondary);
      font-family: var(--font-display);
      font-size: 15px;
      font-weight: 700;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      cursor: pointer;
      transition: color 120ms var(--snap-ease), border-color 120ms var(--snap-ease), background 120ms var(--snap-ease);
    }

    .pause-tab-btn:hover {
      color: var(--text-primary);
      background: rgba(255, 255, 255, 0.04);
    }

    .pause-tab-btn.is-active {
      color: var(--accent-gold-bright);
      border-bottom-color: var(--accent-gold);
      background: rgba(212, 175, 55, 0.1);
    }

    .pause-body {
      flex: 1;
      padding: 20px 24px;
      overflow: hidden;
      display: flex;
      flex-direction: column;
    }

    /* --- PAUSE TAB --- */
    .pause-split {
      display: grid;
      grid-template-columns: 1.15fr 0.85fr;
      gap: 24px;
      height: 100%;
      align-items: start;
    }

    .pause-action-list {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }

    .pause-status-card {
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }

    .pause-status-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 12px;
      border-bottom: 1px solid var(--border-subtle);
      padding-bottom: 6px;
    }

    /* --- COMMAND LIST TAB --- */
    .cmd-grid {
      display: grid;
      grid-template-columns: 1fr 1.05fr;
      gap: 20px;
      height: 100%;
      overflow: hidden;
    }

    .cmd-col {
      display: flex;
      flex-direction: column;
      gap: 12px;
      overflow: hidden;
    }

    .cmd-section {
      padding: 12px 14px;
      background: rgba(10, 12, 16, 0.58);
      border: 1px solid var(--border-subtle);
      display: flex;
      flex-direction: column;
      gap: 7px;
    }

    .cmd-section-title {
      font-family: var(--font-display);
      font-size: 14px;
      font-weight: 800;
      letter-spacing: 0.1em;
      color: var(--accent-gold-bright);
      text-transform: uppercase;
      border-bottom: 1px solid var(--border-subtle);
      padding-bottom: 4px;
    }

    .cmd-normal-row {
      display: grid;
      grid-template-columns: 52px 1fr 34px;
      align-items: center;
      gap: 8px;
      font-size: 11px;
    }

    .cmd-key-tag {
      padding: 2px 6px;
      background: rgba(56, 189, 248, 0.14);
      border: 1px solid var(--p1-cyan);
      color: var(--p1-cyan);
      text-align: center;
      font-size: 10px;
      font-weight: 700;
    }

    .cmd-curve-card {
      display: grid;
      grid-template-columns: 88px 1fr;
      gap: 10px;
      align-items: center;
      padding: 8px 10px;
      background: rgba(20, 24, 33, 0.72);
      border: 1px solid var(--border-subtle);
      border-left: 2px solid var(--accent-forge);
    }

    .cmd-curve-meta {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }

    .cmd-curve-head {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
    }

    .cmd-frame-strip {
      display: flex;
      gap: 10px;
      font-size: 10px;
      color: var(--text-secondary);
    }

    /* --- CONTROLS TAB --- */
    .controls-wrap {
      display: flex;
      flex-direction: column;
      height: 100%;
      gap: 12px;
    }

    .controls-cols {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 18px;
      flex: 1;
      overflow: hidden;
    }

    .controls-panel {
      display: flex;
      flex-direction: column;
      gap: 5px;
      padding: 12px 14px;
      background: rgba(10, 12, 16, 0.58);
      border: 1px solid var(--border-subtle);
      overflow-y: auto;
    }

    .controls-panel.p1 { border-top: 2px solid var(--p1-cyan); }
    .controls-panel.p2 { border-top: 2px solid var(--p2-crimson); }

    .controls-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 3px 0;
      border-bottom: 1px solid rgba(255, 255, 255, 0.05);
    }

    .keybind-btn {
      min-width: 112px;
      padding: 4px 10px;
      background: var(--surface-steel);
      border: 1px solid var(--border-sharp);
      color: var(--text-primary);
      font-family: var(--font-mono);
      font-size: 11px;
      font-weight: 700;
      text-align: center;
      cursor: pointer;
      transition: border-color 110ms var(--snap-ease), background 110ms var(--snap-ease), color 110ms var(--snap-ease);
    }

    .keybind-btn:hover {
      border-color: var(--accent-gold);
      color: var(--accent-gold-bright);
    }

    .keybind-btn.is-capturing {
      border-color: var(--accent-gold-bright);
      background: rgba(212, 175, 55, 0.24);
      color: var(--accent-gold-bright);
    }

    .controls-footer {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding-top: 4px;
    }

    /* --- SYSTEM TAB --- */
    .system-list {
      display: flex;
      flex-direction: column;
      gap: 10px;
      max-width: 680px;
      width: 100%;
      margin: 0 auto;
    }

    .system-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      padding: 12px 16px;
      background: rgba(10, 12, 16, 0.62);
      border: 1px solid var(--border-subtle);
      border-left: 3px solid var(--border-sharp);
    }

    .system-control-group {
      display: flex;
      align-items: center;
      gap: 10px;
    }

    .tac-range {
      -webkit-appearance: none;
      appearance: none;
      width: 160px;
      height: 6px;
      background: rgba(255, 255, 255, 0.12);
      border: 1px solid var(--border-subtle);
      outline: none;
      cursor: pointer;
    }

    .tac-range::-webkit-slider-thumb {
      -webkit-appearance: none;
      appearance: none;
      width: 12px;
      height: 16px;
      background: var(--accent-gold);
      border: 1px solid var(--accent-gold-bright);
      cursor: pointer;
    }

    .tac-seg-btn {
      padding: 6px 14px;
      background: var(--surface-steel);
      border: 1px solid var(--border-subtle);
      color: var(--text-secondary);
      font-family: var(--font-mono);
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      cursor: pointer;
      transition: all 110ms var(--snap-ease);
    }

    .tac-seg-btn:hover {
      border-color: var(--border-sharp);
      color: var(--text-primary);
    }

    .tac-seg-btn.is-on {
      background: rgba(212, 175, 55, 0.2);
      border-color: var(--accent-gold);
      color: var(--accent-gold-bright);
    }
  `;
  document.head.appendChild(style);
}

export class PauseAndSettingsOverlay implements ScreenController {
  private rootEl: HTMLDivElement | null = null;
  private tabBarGroup: HTMLDivElement | null = null;
  private bodyEl: HTMLDivElement | null = null;
  private pauseNav: FocusNav | null = null;
  private capturing: { slot: "p1" | "p2"; action: KeyAction } | null = null;
  private lastTab: PauseTab | null = null;

  constructor(
    private readonly store: AppStore = appStore,
    private readonly bridge?: GameplayBridge
  ) {}

  mount(container: HTMLElement): void {
    ensureStyles();

    const backdrop = document.createElement("div");
    backdrop.className = "pause-backdrop";

    const consoleEl = document.createElement("div");
    consoleEl.className = "pause-console";

    // Top Q/E Tab Bar
    const tabBar = document.createElement("div");
    tabBar.className = "pause-tab-bar";

    const tabsGroup = document.createElement("div");
    tabsGroup.className = "pause-tabs-group";
    this.tabBarGroup = tabsGroup;

    const closeHint = document.createElement("button");
    closeHint.type = "button";
    closeHint.className = "tac-seg-btn";
    closeHint.textContent = "ESC // CLOSE";
    closeHint.addEventListener("click", () => this.closeOverlay());

    tabBar.appendChild(tabsGroup);
    tabBar.appendChild(closeHint);
    consoleEl.appendChild(tabBar);

    const body = document.createElement("div");
    body.className = "pause-body";
    this.bodyEl = body;
    consoleEl.appendChild(body);

    backdrop.appendChild(consoleEl);
    this.rootEl = backdrop;
    container.appendChild(backdrop);

    window.addEventListener("keydown", this.handleKeyDown, true);
    this.render(this.store.getState());
  }

  onStateChange(state: AppState): void {
    this.render(state);
  }

  unmount(): void {
    window.removeEventListener("keydown", this.handleKeyDown, true);
    this.pauseNav?.detach();
    this.pauseNav = null;
    this.capturing = null;
    this.lastTab = null;
    this.rootEl?.remove();
    this.rootEl = null;
    this.tabBarGroup = null;
    this.bodyEl = null;
  }

  private getAvailableTabs(state: AppState): { id: PauseTab; label: string }[] {
    if (state.settingsOnlyModal) {
      return ALL_TABS.filter((t) => t.id !== "PAUSE");
    }
    return ALL_TABS;
  }

  private closeOverlay(): void {
    uiAudio.playCancel();
    this.store.closePause();
    if (this.store.getState().screen === "IN_MATCH") {
      this.bridge?.setPaused(false);
    }
  }

  private stepTab(delta: -1 | 1): void {
    const state = this.store.getState();
    const tabs = this.getAvailableTabs(state);
    const idx = Math.max(0, tabs.findIndex((t) => t.id === state.pauseTab));
    const next = tabs[(idx + delta + tabs.length) % tabs.length];
    if (next) {
      uiAudio.playHover();
      this.store.setPauseTab(next.id);
    }
  }

  private render(state: AppState): void {
    if (!this.tabBarGroup || !this.bodyEl) return;

    const tabs = this.getAvailableTabs(state);
    const activeTab = tabs.some((t) => t.id === state.pauseTab) ? state.pauseTab : tabs[0]!.id;

    // Render tab bar
    this.tabBarGroup.innerHTML = "";
    const qCap = document.createElement("span");
    qCap.className = "pause-keycap";
    qCap.textContent = "Q";
    this.tabBarGroup.appendChild(qCap);

    for (const tab of tabs) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "pause-tab-btn";
      if (tab.id === activeTab) btn.classList.add("is-active");
      btn.textContent = tab.label;
      btn.addEventListener("click", () => {
        this.capturing = null;
        uiAudio.playHover();
        this.store.setPauseTab(tab.id);
      });
      this.tabBarGroup.appendChild(btn);
    }

    const eCap = document.createElement("span");
    eCap.className = "pause-keycap";
    eCap.textContent = "E";
    this.tabBarGroup.appendChild(eCap);

    // Detach previous FocusNav if switching tabs
    if (this.lastTab !== activeTab) {
      this.pauseNav?.detach();
      this.pauseNav = null;
      this.capturing = null;
      this.lastTab = activeTab;
    }

    this.bodyEl.innerHTML = "";
    switch (activeTab) {
      case "PAUSE":
        this.renderPauseTab(state, this.bodyEl);
        break;
      case "COMMAND_LIST":
        this.renderCommandListTab(state, this.bodyEl);
        break;
      case "CONTROLS":
        this.renderControlsTab(state, this.bodyEl);
        break;
      case "SYSTEM":
        this.renderSystemTab(state, this.bodyEl);
        break;
    }
  }

  private renderPauseTab(state: AppState, host: HTMLElement): void {
    const split = document.createElement("div");
    split.className = "pause-split";

    const list = document.createElement("div");
    list.className = "pause-action-list";

    const activeLoadout = this.getP1Loadout(state);

    const actions: { label: string; sublabel: string; accent?: "gold" | "p1" | "p2"; run: () => void }[] = [
      {
        label: "RESUME MATCH",
        sublabel: "RETURN TO ARENA",
        run: () => {
          this.store.closePause();
          this.bridge?.setPaused(false);
        },
      },
      {
        label: "RESTART MATCH",
        sublabel: "ZERO-RELOAD RESET",
        run: () => {
          this.store.closePause();
          this.bridge?.setPaused(false);
          this.bridge?.resetMatch();
        },
      },
      {
        label: "OPEN MOVE FORGE",
        sublabel: state.ruleset.mode === "TRAINING" ? "TRAINING LAB" : "EDIT P1 CURVES",
        accent: "p1",
        run: () => {
          this.store.closePause();
          if (this.bridge) {
            this.bridge.openMoveForge("p1", activeLoadout, (updated) => {
              this.store.upsertLoadout(updated);
              this.store.updateFighter("p1", { loadoutId: updated.id });
            });
          } else {
            this.store.setScreen("MOVE_FORGE");
          }
        },
      },
      {
        label: "CHARACTER SELECT",
        sublabel: "CHANGE VRM / LOADOUT",
        run: () => {
          this.store.closePause();
          this.store.resetLocks();
          this.store.setScreen("CHAR_SELECT");
        },
      },
      {
        label: "LOBBY & CHALLENGE ROOM",
        sublabel: "DOJO SCROLLS",
        run: () => {
          this.store.closePause();
          this.store.setScreen("LOBBY");
        },
      },
      {
        label: "MAIN MENU",
        sublabel: "EXIT MATCH",
        accent: "p2",
        run: () => {
          this.store.closePause();
          this.store.setScreen("MAIN_MENU");
        },
      },
    ];

    const buttons: HTMLButtonElement[] = [];
    for (const act of actions) {
      const btn = createBladeButton({
        label: act.label,
        sublabel: act.sublabel,
        accent: act.accent,
        onClick: () => {
          uiAudio.playConfirm();
          act.run();
        },
      });
      buttons.push(btn);
      list.appendChild(btn);
    }

    const status = document.createElement("div");
    status.className = "pause-status-card tac-panel";
    status.innerHTML = `
      <div class="cmd-section-title">MATCH TELEMETRY</div>
      <div class="pause-status-row">
        <span class="tac-micro-label">MODE</span>
        <span class="tac-tabular">${state.ruleset.mode}</span>
      </div>
      <div class="pause-status-row">
        <span class="tac-micro-label">STAGE</span>
        <span class="tac-tabular">${state.ruleset.stageTheme.toUpperCase()}</span>
      </div>
      <div class="pause-status-row">
        <span class="tac-micro-label">P1 FIGHTER</span>
        <span class="tac-tabular" style="color:var(--p1-cyan)">${state.p1.avatarName}</span>
      </div>
      <div class="pause-status-row">
        <span class="tac-micro-label">P2 OPPONENT</span>
        <span class="tac-tabular" style="color:var(--p2-crimson)">${state.p2.avatarName} (${state.p2Control})</span>
      </div>
      <div class="pause-status-row" style="border-bottom:none">
        <span class="tac-micro-label">LOADOUT</span>
        <span class="tac-tabular">${activeLoadout.name}</span>
      </div>
    `;

    split.appendChild(list);
    split.appendChild(status);
    host.appendChild(split);

    this.pauseNav?.detach();
    this.pauseNav = new FocusNav({
      items: buttons,
      orientation: "vertical",
      initialIndex: 0,
      onTabDelta: (delta) => this.stepTab(delta),
      onBack: () => this.closeOverlay(),
    });
    this.pauseNav.attach();
  }

  private renderCommandListTab(state: AppState, host: HTMLElement): void {
    const grid = document.createElement("div");
    grid.className = "cmd-grid";

    // Left column: 5-Button Normals + Gatling Tree + RC / Burst Rules
    const left = document.createElement("div");
    left.className = "cmd-col";

    const normalsSec = document.createElement("div");
    normalsSec.className = "cmd-section";
    normalsSec.innerHTML = `<div class="cmd-section-title">5-BUTTON NORMALS (P1)</div>`;

    for (const n of NORMALS_LIST) {
      const row = document.createElement("div");
      row.className = "cmd-normal-row";
      row.innerHTML = `
        <span class="cmd-key-tag tac-tabular">${formatKeyCode(state.keybinds.p1[n.btn])}</span>
        <div>
          <div style="font-weight:700;color:var(--text-primary)">${n.name}</div>
          <div class="tac-micro-label" style="font-size:9px">${n.note}</div>
        </div>
        <span class="tac-tabular" style="color:var(--accent-gold-bright);text-align:right">${n.startup}</span>
      `;
      normalsSec.appendChild(row);
    }
    left.appendChild(normalsSec);

    const gatlingSec = document.createElement("div");
    gatlingSec.className = "cmd-section";
    gatlingSec.innerHTML = `
      <div class="cmd-section-title">GATLING CANCEL TREE</div>
      <div class="tac-tabular" style="font-size:11px;color:var(--text-primary)">P → P / K → S → HS → FORGED SPECIAL</div>
      <div class="tac-tabular" style="font-size:11px;color:var(--text-secondary)">K → 2D (SWEEP) · c.S → 5D (OVERHEAD) · 2D → SPECIAL</div>
    `;
    left.appendChild(gatlingSec);

    const sysRulesSec = document.createElement("div");
    sysRulesSec.className = "cmd-section";
    sysRulesSec.innerHTML = `
      <div class="cmd-section-title">ROMAN CANCEL &amp; PSYCH BURST</div>
      <div style="font-size:11px;color:var(--text-secondary)">
        <strong style="color:var(--accent-gold-bright)">RC [${formatKeyCode(state.keybinds.p1.RC)}]</strong> — 50% Tension. Cancels recovery &amp; slows opponent briefly.
      </div>
      <div style="font-size:11px;color:var(--text-secondary)">
        <strong style="color:var(--p1-cyan)">BURST [${formatKeyCode(state.keybinds.p1.BURST)}]</strong> — 100% Burst Gauge. Invincible shockwave combo breaker.
      </div>
    `;
    left.appendChild(sysRulesSec);

    // Right column: Equipped Forged Specials with SVG curve thumbnails + frame data
    const right = document.createElement("div");
    right.className = "cmd-col";

    const loadout = this.getP1Loadout(state);
    const specialsSec = document.createElement("div");
    specialsSec.className = "cmd-section";
    specialsSec.style.flex = "1";
    specialsSec.innerHTML = `<div class="cmd-section-title">FORGED SPECIALS // ${loadout.name}</div>`;

    for (const curve of loadout.curves) {
      const card = document.createElement("div");
      card.className = "cmd-curve-card";

      const svg = createMiniCurveSvg(curve, "#ff8c00", 84, 32);
      card.appendChild(svg);

      const meta = document.createElement("div");
      meta.className = "cmd-curve-meta";

      const head = document.createElement("div");
      head.className = "cmd-curve-head";
      head.innerHTML = `
        <span class="tac-display" style="font-size:14px;color:var(--text-primary)">${curve.name}</span>
        <span class="tac-tabular" style="font-size:11px;color:var(--accent-forge);font-weight:700">${curve.slot}</span>
      `;
      meta.appendChild(head);

      const onBlockColor = curve.onBlock >= 0 ? "var(--p1-cyan)" : "var(--p2-crimson)";
      const onBlockStr = curve.onBlock >= 0 ? `+${curve.onBlock}` : `${curve.onBlock}`;
      const frames = document.createElement("div");
      frames.className = "cmd-frame-strip tac-tabular";
      frames.innerHTML = `
        <span>ST <strong style="color:var(--text-primary)">${curve.startup}F</strong></span>
        <span>ACT <strong style="color:var(--text-primary)">${curve.active}F</strong></span>
        <span>REC <strong style="color:var(--text-primary)">${curve.recovery}F</strong></span>
        <span>BLK <strong style="color:${onBlockColor}">${onBlockStr}</strong></span>
      `;
      meta.appendChild(frames);

      card.appendChild(meta);
      specialsSec.appendChild(card);
    }

    right.appendChild(specialsSec);

    grid.appendChild(left);
    grid.appendChild(right);
    host.appendChild(grid);
  }

  private renderControlsTab(state: AppState, host: HTMLElement): void {
    const wrap = document.createElement("div");
    wrap.className = "controls-wrap";

    const cols = document.createElement("div");
    cols.className = "controls-cols";

    cols.appendChild(this.buildKeybindColumn("p1", "PLAYER 1 // CYAN RAIL", state.keybinds.p1));
    cols.appendChild(this.buildKeybindColumn("p2", "PLAYER 2 // CRIMSON RAIL", state.keybinds.p2));

    const footer = document.createElement("div");
    footer.className = "controls-footer";

    const hint = document.createElement("span");
    hint.className = "tac-micro-label";
    hint.textContent = this.capturing
      ? "PRESS ANY KEY TO BIND · ESC TO CANCEL"
      : "CLICK ANY BIND TO REMAP · DUPLICATE GUARD ACTIVE";

    const resetBtn = document.createElement("button");
    resetBtn.type = "button";
    resetBtn.className = "tac-seg-btn";
    resetBtn.textContent = "RESET DEFAULTS";
    resetBtn.addEventListener("click", () => {
      this.capturing = null;
      const fresh: KeybindConfig = {
        p1: { ...DEFAULT_KEYBINDS.p1 },
        p2: { ...DEFAULT_KEYBINDS.p2 },
      };
      this.store.updateKeybinds(fresh);
      uiAudio.playConfirm();
      showToast("KEYBINDS RESET TO DEFAULTS");
    });

    footer.appendChild(hint);
    footer.appendChild(resetBtn);

    wrap.appendChild(cols);
    wrap.appendChild(footer);
    host.appendChild(wrap);
  }

  private buildKeybindColumn(slot: "p1" | "p2", title: string, map: KeyMap): HTMLDivElement {
    const panel = document.createElement("div");
    panel.className = `controls-panel ${slot}`;

    const head = document.createElement("div");
    head.className = "cmd-section-title";
    head.style.color = slot === "p1" ? "var(--p1-cyan)" : "var(--p2-crimson)";
    head.textContent = title;
    panel.appendChild(head);

    for (const act of KEY_ACTIONS) {
      const row = document.createElement("div");
      row.className = "controls-row";

      const lbl = document.createElement("span");
      lbl.className = "tac-micro-label";
      lbl.textContent = act.label;

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "keybind-btn";
      const isCap = this.capturing?.slot === slot && this.capturing?.action === act.key;
      if (isCap) {
        btn.classList.add("is-capturing");
        btn.textContent = "PRESS ANY KEY...";
      } else {
        btn.textContent = formatKeyCode(map[act.key]);
      }

      btn.addEventListener("click", () => {
        uiAudio.playHover();
        this.capturing = { slot, action: act.key };
        this.render(this.store.getState());
      });

      row.appendChild(lbl);
      row.appendChild(btn);
      panel.appendChild(row);
    }

    return panel;
  }

  private renderSystemTab(state: AppState, host: HTMLElement): void {
    const list = document.createElement("div");
    list.className = "system-list";
    const s = state.settings;

    // 1. Master Volume
    list.appendChild(
      this.buildSliderRow("MASTER VOLUME", s.masterVolume, (val) => {
        this.store.updateSettings({ masterVolume: val });
        uiAudio.setVolume(val * this.store.getState().settings.uiVolume);
      })
    );

    // 2. UI Volume
    list.appendChild(
      this.buildSliderRow("UI SFX VOLUME", s.uiVolume, (val) => {
        this.store.updateSettings({ uiVolume: val });
        uiAudio.setVolume(this.store.getState().settings.masterVolume * val);
      })
    );

    // 3. Post-Process Outline (F2)
    list.appendChild(
      this.buildToggleRow("POST-PROCESS OUTLINE (F2)", s.postOutlineEnabled, (next) => {
        this.store.updateSettings({ postOutlineEnabled: next });
        this.bridge?.setOutlineEnabled(next);
      })
    );

    // 4. Render DPR Cap
    const dprRow = document.createElement("div");
    dprRow.className = "system-row";
    const dprLbl = document.createElement("span");
    dprLbl.className = "tac-micro-label";
    dprLbl.textContent = "RENDER DPR CAP";

    const dprGroup = document.createElement("div");
    dprGroup.className = "system-control-group";
    for (const cap of DPR_OPTIONS) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "tac-seg-btn";
      if (s.dprCap === cap) btn.classList.add("is-on");
      btn.textContent = `${cap.toFixed(cap === 1.25 ? 2 : 1)}X`;
      btn.addEventListener("click", () => {
        uiAudio.playConfirm();
        this.store.updateSettings({ dprCap: cap });
      });
      dprGroup.appendChild(btn);
    }
    dprRow.appendChild(dprLbl);
    dprRow.appendChild(dprGroup);
    list.appendChild(dprRow);

    // 5. Debug Hitbox Overlay (F1)
    list.appendChild(
      this.buildToggleRow("DEBUG HITBOX OVERLAY (F1)", s.debugHitboxes, (next) => {
        this.store.updateSettings({ debugHitboxes: next });
        this.bridge?.setDebugHitboxes(next);
      })
    );

    // 6. Reduced Camera Shake
    list.appendChild(
      this.buildToggleRow("REDUCED CAMERA SHAKE", s.reducedCameraShake, (next) => {
        this.store.updateSettings({ reducedCameraShake: next });
      })
    );

    host.appendChild(list);
  }

  private buildSliderRow(label: string, value: number, onChange: (val: number) => void): HTMLDivElement {
    const row = document.createElement("div");
    row.className = "system-row";

    const lbl = document.createElement("span");
    lbl.className = "tac-micro-label";
    lbl.textContent = label;

    const group = document.createElement("div");
    group.className = "system-control-group";

    const input = document.createElement("input");
    input.type = "range";
    input.className = "tac-range";
    input.min = "0";
    input.max = "100";
    input.step = "5";
    input.value = String(Math.round(value * 100));

    const readout = document.createElement("span");
    readout.className = "tac-tabular";
    readout.style.minWidth = "42px";
    readout.style.textAlign = "right";
    readout.style.fontSize = "12px";
    readout.textContent = `${Math.round(value * 100)}%`;

    input.addEventListener("input", () => {
      const pct = Number(input.value);
      readout.textContent = `${pct}%`;
      onChange(pct / 100);
    });
    input.addEventListener("change", () => uiAudio.playHover());

    group.appendChild(input);
    group.appendChild(readout);
    row.appendChild(lbl);
    row.appendChild(group);
    return row;
  }

  private buildToggleRow(label: string, active: boolean, onToggle: (next: boolean) => void): HTMLDivElement {
    const row = document.createElement("div");
    row.className = "system-row";

    const lbl = document.createElement("span");
    lbl.className = "tac-micro-label";
    lbl.textContent = label;

    const group = document.createElement("div");
    group.className = "system-control-group";

    const onBtn = document.createElement("button");
    onBtn.type = "button";
    onBtn.className = `tac-seg-btn${active ? " is-on" : ""}`;
    onBtn.textContent = "ON";
    onBtn.addEventListener("click", () => {
      if (!active) {
        uiAudio.playConfirm();
        onToggle(true);
      }
    });

    const offBtn = document.createElement("button");
    offBtn.type = "button";
    offBtn.className = `tac-seg-btn${!active ? " is-on" : ""}`;
    offBtn.textContent = "OFF";
    offBtn.addEventListener("click", () => {
      if (active) {
        uiAudio.playCancel();
        onToggle(false);
      }
    });

    group.appendChild(onBtn);
    group.appendChild(offBtn);
    row.appendChild(lbl);
    row.appendChild(group);
    return row;
  }

  private getP1Loadout(state: AppState): MoveForgeLoadout {
    return (
      state.savedLoadouts.find((l) => l.id === state.p1.loadoutId) ??
      state.savedLoadouts[0] ??
      DEFAULT_LOADOUTS[0]!
    );
  }

  private readonly handleKeyDown = (e: KeyboardEvent): void => {
    // Active keybind capture intercepts all keys first
    if (this.capturing) {
      e.preventDefault();
      e.stopPropagation();

      if (e.code === "Escape") {
        this.capturing = null;
        uiAudio.playCancel();
        this.render(this.store.getState());
        return;
      }

      const { slot, action } = this.capturing;
      const current = this.store.getState().keybinds;

      // Duplicate-key guard across both P1 and P2
      for (const checkSlot of ["p1", "p2"] as const) {
        const map = current[checkSlot];
        for (const act of KEY_ACTIONS) {
          if (checkSlot === slot && act.key === action) continue;
          if (map[act.key] === e.code) {
            uiAudio.playCancel();
            showToast(`DUPLICATE KEY: ${formatKeyCode(e.code)} BOUND TO ${checkSlot.toUpperCase()} ${act.key.toUpperCase()}`);
            return;
          }
        }
      }

      const next: KeybindConfig = {
        p1: { ...current.p1 },
        p2: { ...current.p2 },
      };
      next[slot][action] = e.code;
      this.capturing = null;
      this.store.updateKeybinds(next);
      uiAudio.playConfirm();
      showToast(`${slot.toUpperCase()} ${action.toUpperCase()} → ${formatKeyCode(e.code)}`);
      return;
    }

    // Q/E tab switching when FocusNav isn't handling it (non-PAUSE tabs)
    const state = this.store.getState();
    if (state.pauseTab !== "PAUSE") {
      if (e.code === "KeyQ") {
        e.preventDefault();
        this.stepTab(-1);
        return;
      }
      if (e.code === "KeyE") {
        e.preventDefault();
        this.stepTab(1);
        return;
      }
      if (e.code === "Escape") {
        e.preventDefault();
        this.closeOverlay();
      }
    }
  };
}

export type { SystemSettings };
