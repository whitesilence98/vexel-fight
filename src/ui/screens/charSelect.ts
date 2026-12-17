// src/ui/screens/charSelect.ts
// Live 3D Character Select screen: symmetric 26% P1 (left, cyan) & 26% P2 (right, crimson)
// tactical rails leaving the center 48% completely clear for twin 3D pedestals.

import type {
  AppState,
  ArchetypeId,
  FighterSelection,
  GameplayBridge,
  MoveForgeLoadout,
  P2ControlType,
  ScreenController,
} from "../../app/types.ts";
import { appStore } from "../../app/appStore.ts";
import { uiAudio } from "../../app/uiAudio.ts";
import { createBladeButton, createStatBar, showToast, type StatBarHandle } from "../components/bladeButton.ts";
import { FocusNav } from "../components/focusNav.ts";

type FighterSlot = "p1" | "p2";

interface AvatarPreset {
  id: string;
  label: string;
  source: string | File;
}

const BUILTIN_AVATARS: readonly AvatarPreset[] = [
  { id: "default-fbx", label: "DEFAULT FBX", source: "default-fbx" },
  { id: "procedural-mannequin", label: "MANNEQUIN", source: "procedural-mannequin" },
];

const ARCHETYPES: readonly { id: ArchetypeId; label: string; short: string }[] = [
  { id: "rushdown", label: "RUSHDOWN", short: "RUSH" },
  { id: "heavy", label: "HEAVY SWEEPER", short: "HEAVY" },
  { id: "allrounder", label: "ALL-ROUNDER", short: "ALL" },
];

const AURA_SWATCHES: readonly { hex: string; name: string }[] = [
  { hex: "#38bdf8", name: "CYAN" },
  { hex: "#fb7185", name: "CRIMSON" },
  { hex: "#d4af37", name: "GOLD" },
  { hex: "#ff8c00", name: "FORGE" },
  { hex: "#a855f7", name: "VIOLET" },
  { hex: "#22c55e", name: "EMERALD" },
];

const P2_CONTROLS: readonly { id: P2ControlType; label: string }[] = [
  { id: "LOCAL_2P", label: "LOCAL 2P" },
  { id: "CPU_1", label: "CPU LV.1" },
  { id: "CPU_2", label: "CPU LV.2" },
  { id: "CPU_3", label: "CPU LV.3" },
  { id: "CPU_4", label: "CPU LV.4" },
  { id: "CPU_5", label: "CPU LV.5" },
  { id: "GHOST", label: "GHOST" },
];

const STYLE_ID = "vrm-char-select-styles";

function ensureStyles(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = `
    .cs-root {
      position: absolute;
      inset: 0;
      width: 100vw;
      height: 100vh;
      overflow: hidden;
      pointer-events: none;
      display: flex;
      justify-content: space-between;
      align-items: stretch;
      padding: 14px;
    }
    .cs-rail {
      width: 26%;
      max-width: 380px;
      min-width: 260px;
      height: 100%;
      pointer-events: auto;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 8px;
      padding: 12px 14px;
      background: var(--surface-glass);
      border: 1px solid var(--border-subtle);
      backdrop-filter: blur(8px);
      overflow: hidden;
    }
    .cs-rail-p1 {
      border-left: 3px solid var(--p1-cyan);
      clip-path: polygon(0 0, calc(100% - 14px) 0, 100% 14px, 100% 100%, 0 100%);
    }
    .cs-rail-p2 {
      border-right: 3px solid var(--p2-crimson);
      clip-path: polygon(14px 0, 100% 0, 100% 100%, 0 100%, 0 14px);
    }
    .cs-rail.is-locked-p1 {
      border-color: var(--accent-gold-bright);
      border-left-color: var(--accent-gold-bright);
    }
    .cs-rail.is-locked-p2 {
      border-color: var(--accent-gold-bright);
      border-right-color: var(--accent-gold-bright);
    }
    .cs-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 8px;
      padding-bottom: 6px;
      border-bottom: 1px solid var(--border-subtle);
    }
    .cs-name {
      font-family: var(--font-display);
      font-size: 20px;
      font-weight: 800;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      line-height: 1.05;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .cs-badge {
      padding: 2px 6px;
      font-family: var(--font-mono);
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      border: 1px solid var(--border-sharp);
      background: var(--surface-steel);
      white-space: nowrap;
    }
    .cs-section {
      display: flex;
      flex-direction: column;
      gap: 5px;
    }
    .cs-preset-row {
      display: flex;
      gap: 4px;
      overflow-x: auto;
    }
    .cs-chip {
      flex: 1 0 auto;
      padding: 5px 8px;
      background: var(--surface-steel);
      border: 1px solid var(--border-subtle);
      color: var(--text-secondary);
      font-family: var(--font-display);
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      cursor: pointer;
      outline: none;
      transition: background 110ms var(--snap-ease), border-color 110ms var(--snap-ease), color 110ms var(--snap-ease);
    }
    .cs-chip:hover {
      color: var(--text-primary);
      border-color: var(--border-sharp);
      background: var(--surface-elevated);
    }
    .cs-chip.is-active-p1 {
      color: var(--p1-cyan);
      border-color: var(--p1-cyan);
      background: rgba(56, 189, 248, 0.14);
    }
    .cs-chip.is-active-p2 {
      color: var(--p2-crimson);
      border-color: var(--p2-crimson);
      background: rgba(251, 113, 133, 0.14);
    }
    .cs-dropzone {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 7px 10px;
      background: rgba(10, 12, 16, 0.6);
      border: 1px dashed var(--border-sharp);
      color: var(--text-secondary);
      font-family: var(--font-mono);
      font-size: 10px;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      cursor: pointer;
      transition: border-color 110ms var(--snap-ease), background 110ms var(--snap-ease), color 110ms var(--snap-ease);
    }
    .cs-dropzone:hover,
    .cs-dropzone.is-dragover {
      border-color: var(--accent-gold);
      color: var(--accent-gold-bright);
      background: rgba(212, 175, 55, 0.1);
    }
    .cs-dna-grid {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .cs-swatch-row {
      display: grid;
      grid-template-columns: repeat(6, 1fr);
      gap: 5px;
    }
    .cs-swatch {
      height: 22px;
      border: 1px solid var(--border-subtle);
      cursor: pointer;
      outline: none;
      padding: 0;
      transition: transform 100ms var(--snap-ease), border-color 100ms var(--snap-ease);
    }
    .cs-swatch:hover {
      transform: translateY(-2px);
      border-color: var(--text-primary);
    }
    .cs-swatch.is-selected {
      border: 2px solid var(--accent-gold-bright);
      transform: translateY(-2px);
    }
    .cs-loadout-row {
      display: flex;
      align-items: center;
      gap: 4px;
    }
    .cs-loadout-name {
      flex: 1;
      padding: 5px 8px;
      background: var(--surface-steel);
      border: 1px solid var(--border-subtle);
      font-family: var(--font-mono);
      font-size: 11px;
      color: var(--text-primary);
      text-transform: uppercase;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .cs-step-btn {
      width: 26px;
      height: 26px;
      background: var(--surface-steel);
      border: 1px solid var(--border-sharp);
      color: var(--text-primary);
      font-family: var(--font-mono);
      font-size: 12px;
      cursor: pointer;
    }
    .cs-step-btn:hover {
      border-color: var(--accent-gold);
      color: var(--accent-gold-bright);
    }
    .cs-top-center {
      position: absolute;
      top: 14px;
      left: 50%;
      transform: translateX(-50%);
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 6px 14px;
      background: var(--surface-glass);
      border: 1px solid var(--border-subtle);
      backdrop-filter: blur(8px);
      clip-path: var(--chamfer-sm);
      pointer-events: auto;
    }
    .cs-back-btn {
      padding: 4px 10px;
      background: var(--surface-steel);
      border: 1px solid var(--border-sharp);
      color: var(--text-secondary);
      font-family: var(--font-mono);
      font-size: 10px;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      cursor: pointer;
    }
    .cs-back-btn:hover,
    .cs-back-btn.is-focused {
      border-color: var(--accent-gold);
      color: var(--accent-gold-bright);
    }
    .cs-confirm-banner {
      position: absolute;
      bottom: 24px;
      left: 50%;
      transform: translateX(-50%);
      padding: 10px 26px;
      background: var(--surface-elevated);
      border: 1px solid var(--accent-gold-bright);
      border-left: 4px solid var(--accent-gold);
      border-right: 4px solid var(--accent-gold);
      clip-path: var(--chamfer-sm);
      text-align: center;
      pointer-events: none;
      opacity: 0;
      transition: opacity 140ms var(--snap-ease);
    }
    .cs-confirm-banner.is-visible {
      opacity: 1;
    }
  `;
  document.head.appendChild(style);
}

interface RailRefs {
  rail: HTMLDivElement;
  nameEl: HTMLDivElement;
  statusBadge: HTMLSpanElement;
  presetRow: HTMLDivElement;
  dropzone: HTMLDivElement;
  dropStatus: HTMLSpanElement;
  archetypeBtns: Map<ArchetypeId, HTMLButtonElement>;
  reachBar: StatBarHandle;
  startupBar: StatBarHandle;
  weightBar: StatBarHandle;
  swatchBtns: Map<string, HTMLButtonElement>;
  loadoutNameEl: HTMLDivElement;
  forgeBtn: HTMLButtonElement;
  p2ModeNameEl: HTMLDivElement | null;
  lockBtn: HTMLButtonElement;
}

export class CharSelectScreen implements ScreenController {
  private root: HTMLDivElement | null = null;
  private confirmBanner: HTMLDivElement | null = null;
  private focusNav: FocusNav | null = null;
  private confirmTimer: number | null = null;
  private readonly sessionAvatars: AvatarPreset[] = [];
  private rails: Record<FighterSlot, RailRefs> | null = null;

  constructor(private readonly bridge: GameplayBridge) {}

  mount(container: HTMLElement): void {
    ensureStyles();
    appStore.resetLocks();

    const root = document.createElement("div");
    root.className = "cs-root";
    this.root = root;

    const topCenter = document.createElement("div");
    topCenter.className = "cs-top-center";

    const backBtn = document.createElement("button");
    backBtn.type = "button";
    backBtn.className = "cs-back-btn";
    backBtn.textContent = "ESC // BACK";
    backBtn.addEventListener("click", () => this.goBack());

    const titleEl = document.createElement("span");
    titleEl.className = "tac-display";
    titleEl.style.fontSize = "14px";
    titleEl.style.color = "var(--accent-gold-bright)";
    titleEl.textContent = "CHARACTER SELECT";

    topCenter.appendChild(backBtn);
    topCenter.appendChild(titleEl);

    const p1Rail = this.buildRail("p1");
    const p2Rail = this.buildRail("p2");
    this.rails = { p1: p1Rail, p2: p2Rail };

    const confirmBanner = document.createElement("div");
    confirmBanner.className = "cs-confirm-banner tac-hazard-strip";
    confirmBanner.innerHTML = `<div class="tac-display" style="font-size:18px;color:var(--accent-gold-bright);letter-spacing:0.14em;">FIGHTERS LOCKED // ENTERING ARENA</div>`;
    this.confirmBanner = confirmBanner;

    root.appendChild(p1Rail.rail);
    root.appendChild(p2Rail.rail);
    root.appendChild(topCenter);
    root.appendChild(confirmBanner);
    container.appendChild(root);

    this.focusNav = new FocusNav({
      items: [p1Rail.lockBtn, p2Rail.lockBtn, p1Rail.forgeBtn, p2Rail.forgeBtn, backBtn],
      orientation: "vertical",
      initialIndex: 0,
      onBack: () => this.goBack(),
    });
    this.focusNav.attach();

    this.onStateChange(appStore.getState());
  }

  unmount(): void {
    this.clearConfirmTimer();
    this.focusNav?.detach();
    this.focusNav = null;
    this.root?.remove();
    this.root = null;
    this.confirmBanner = null;
    this.rails = null;
  }

  onStateChange(state: AppState): void {
    if (!this.rails) return;
    this.syncRail("p1", state.p1, state.savedLoadouts, state.p2Control);
    this.syncRail("p2", state.p2, state.savedLoadouts, state.p2Control);

    const bothLocked = state.p1.locked && state.p2.locked;
    if (this.confirmBanner) {
      this.confirmBanner.classList.toggle("is-visible", bothLocked);
    }

    if (bothLocked && this.confirmTimer === null) {
      this.confirmTimer = window.setTimeout(() => {
        this.confirmTimer = null;
        appStore.setScreen("VS_SPLASH");
      }, 1000);
    } else if (!bothLocked && this.confirmTimer !== null) {
      this.clearConfirmTimer();
    }
  }

  private clearConfirmTimer(): void {
    if (this.confirmTimer !== null) {
      window.clearTimeout(this.confirmTimer);
      this.confirmTimer = null;
    }
  }

  private goBack(): void {
    this.clearConfirmTimer();
    uiAudio.playCancel();
    appStore.resetLocks();
    const prev = appStore.getState().previousScreen;
    appStore.setScreen(prev === "LOBBY" ? "LOBBY" : "MAIN_MENU");
  }

  private buildRail(slot: FighterSlot): RailRefs {
    const isP1 = slot === "p1";
    const accentCss = isP1 ? "var(--p1-cyan)" : "var(--p2-crimson)";

    const rail = document.createElement("div");
    rail.className = `cs-rail ${isP1 ? "cs-rail-p1" : "cs-rail-p2"}`;

    // 1. Header
    const header = document.createElement("div");
    header.className = "cs-header";

    const titleWrap = document.createElement("div");
    titleWrap.style.minWidth = "0";

    const slotLabel = document.createElement("div");
    slotLabel.className = "tac-micro-label";
    slotLabel.style.color = accentCss;
    slotLabel.textContent = isP1 ? "P1 // LEFT RAIL" : "P2 // RIGHT RAIL";

    const nameEl = document.createElement("div");
    nameEl.className = "cs-name";
    nameEl.textContent = isP1 ? "STRIKER // 01" : "SWEEPER // 02";

    titleWrap.appendChild(slotLabel);
    titleWrap.appendChild(nameEl);

    const statusBadge = document.createElement("span");
    statusBadge.className = "cs-badge";
    statusBadge.textContent = "SELECTING";

    header.appendChild(titleWrap);
    header.appendChild(statusBadge);
    rail.appendChild(header);

    // 2. VRM / FBX Avatar Selector + Dropzone
    const avatarSec = document.createElement("div");
    avatarSec.className = "cs-section";

    const avatarLbl = document.createElement("span");
    avatarLbl.className = "tac-micro-label";
    avatarLbl.textContent = "AVATAR MODEL (.VRM / .FBX)";

    const presetRow = document.createElement("div");
    presetRow.className = "cs-preset-row";

    const fileInput = document.createElement("input");
    fileInput.type = "file";
    fileInput.accept = ".vrm,.fbx";
    fileInput.style.display = "none";

    const dropzone = document.createElement("div");
    dropzone.className = "cs-dropzone";

    const dropText = document.createElement("span");
    dropText.textContent = "DROP .VRM / .FBX OR CLICK";

    const dropStatus = document.createElement("span");
    dropStatus.style.color = accentCss;
    dropStatus.textContent = "READY";

    dropzone.appendChild(dropText);
    dropzone.appendChild(dropStatus);

    dropzone.addEventListener("click", () => {
      if (appStore.getState()[slot].locked) return;
      fileInput.click();
    });

    fileInput.addEventListener("change", () => {
      const file = fileInput.files?.[0];
      if (file) void this.handleFileUpload(slot, file);
      fileInput.value = "";
    });

    dropzone.addEventListener("dragover", (e) => {
      e.preventDefault();
      dropzone.classList.add("is-dragover");
    });
    dropzone.addEventListener("dragleave", () => {
      dropzone.classList.remove("is-dragover");
    });
    dropzone.addEventListener("drop", (e) => {
      e.preventDefault();
      dropzone.classList.remove("is-dragover");
      if (appStore.getState()[slot].locked) return;
      const file = e.dataTransfer?.files?.[0];
      if (file) void this.handleFileUpload(slot, file);
    });

    avatarSec.appendChild(avatarLbl);
    avatarSec.appendChild(presetRow);
    avatarSec.appendChild(dropzone);
    avatarSec.appendChild(fileInput);
    rail.appendChild(avatarSec);

    // 3. Archetype + VRM DNA Bars
    const archSec = document.createElement("div");
    archSec.className = "cs-section";

    const archLbl = document.createElement("span");
    archLbl.className = "tac-micro-label";
    archLbl.textContent = "ARCHETYPE & VRM DNA";

    const archRow = document.createElement("div");
    archRow.className = "cs-preset-row";

    const archetypeBtns = new Map<ArchetypeId, HTMLButtonElement>();
    for (const arch of ARCHETYPES) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "cs-chip";
      btn.textContent = arch.short;
      btn.title = arch.label;
      btn.addEventListener("click", () => {
        if (appStore.getState()[slot].locked) return;
        uiAudio.playHover();
        appStore.updateFighter(slot, { archetype: arch.id });
      });
      archetypeBtns.set(arch.id, btn);
      archRow.appendChild(btn);
    }

    const dnaGrid = document.createElement("div");
    dnaGrid.className = "cs-dna-grid";
    const reachBar = createStatBar("REACH", 70, accentCss);
    const startupBar = createStatBar("STARTUP", 70, accentCss);
    const weightBar = createStatBar("WEIGHT", 70, accentCss);
    dnaGrid.appendChild(reachBar.el);
    dnaGrid.appendChild(startupBar.el);
    dnaGrid.appendChild(weightBar.el);

    archSec.appendChild(archLbl);
    archSec.appendChild(archRow);
    archSec.appendChild(dnaGrid);
    rail.appendChild(archSec);

    // 4. Post-Process Aura Swatches (6)
    const auraSec = document.createElement("div");
    auraSec.className = "cs-section";

    const auraLbl = document.createElement("span");
    auraLbl.className = "tac-micro-label";
    auraLbl.textContent = "POST-PROCESS AURA";

    const swatchRow = document.createElement("div");
    swatchRow.className = "cs-swatch-row";
    const swatchBtns = new Map<string, HTMLButtonElement>();

    for (const sw of AURA_SWATCHES) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "cs-swatch";
      btn.style.background = sw.hex;
      btn.title = sw.name;
      btn.addEventListener("click", () => {
        if (appStore.getState()[slot].locked) return;
        uiAudio.playHover();
        this.bridge.setOutlineColor(slot, sw.hex);
        appStore.updateFighter(slot, { auraColor: sw.hex });
      });
      swatchBtns.set(sw.hex, btn);
      swatchRow.appendChild(btn);
    }

    auraSec.appendChild(auraLbl);
    auraSec.appendChild(swatchRow);
    rail.appendChild(auraSec);

    // 5. Move Forge Loadout Picker
    const forgeSec = document.createElement("div");
    forgeSec.className = "cs-section";

    const forgeLbl = document.createElement("span");
    forgeLbl.className = "tac-micro-label";
    forgeLbl.textContent = "MOVE FORGE LOADOUT";

    const loadoutRow = document.createElement("div");
    loadoutRow.className = "cs-loadout-row";

    const prevLoadout = document.createElement("button");
    prevLoadout.type = "button";
    prevLoadout.className = "cs-step-btn";
    prevLoadout.textContent = "<";
    prevLoadout.addEventListener("click", () => this.cycleLoadout(slot, -1));

    const loadoutNameEl = document.createElement("div");
    loadoutNameEl.className = "cs-loadout-name";
    loadoutNameEl.textContent = "DEFAULT";

    const nextLoadout = document.createElement("button");
    nextLoadout.type = "button";
    nextLoadout.className = "cs-step-btn";
    nextLoadout.textContent = ">";
    nextLoadout.addEventListener("click", () => this.cycleLoadout(slot, 1));

    loadoutRow.appendChild(prevLoadout);
    loadoutRow.appendChild(loadoutNameEl);
    loadoutRow.appendChild(nextLoadout);

    const forgeBtn = createBladeButton({
      label: "CUSTOMIZE CURVES",
      sublabel: "FORGE",
      accent: slot,
      onClick: () => this.openForge(slot),
    });
    forgeBtn.style.padding = "7px 14px 7px 12px";
    forgeBtn.style.fontSize = "13px";

    forgeSec.appendChild(forgeLbl);
    forgeSec.appendChild(loadoutRow);
    forgeSec.appendChild(forgeBtn);
    rail.appendChild(forgeSec);

    // 6. P2 Control Mode Selector (P2 only)
    let p2ModeNameEl: HTMLDivElement | null = null;
    if (!isP1) {
      const ctrlSec = document.createElement("div");
      ctrlSec.className = "cs-section";

      const ctrlLbl = document.createElement("span");
      ctrlLbl.className = "tac-micro-label";
      ctrlLbl.textContent = "P2 CONTROL MODE";

      const ctrlRow = document.createElement("div");
      ctrlRow.className = "cs-loadout-row";

      const prevCtrl = document.createElement("button");
      prevCtrl.type = "button";
      prevCtrl.className = "cs-step-btn";
      prevCtrl.textContent = "<";
      prevCtrl.addEventListener("click", () => this.cycleP2Control(-1));

      p2ModeNameEl = document.createElement("div");
      p2ModeNameEl.className = "cs-loadout-name";
      p2ModeNameEl.textContent = "CPU LV.3";

      const nextCtrl = document.createElement("button");
      nextCtrl.type = "button";
      nextCtrl.className = "cs-step-btn";
      nextCtrl.textContent = ">";
      nextCtrl.addEventListener("click", () => this.cycleP2Control(1));

      ctrlRow.appendChild(prevCtrl);
      ctrlRow.appendChild(p2ModeNameEl);
      ctrlRow.appendChild(nextCtrl);

      ctrlSec.appendChild(ctrlLbl);
      ctrlSec.appendChild(ctrlRow);
      rail.appendChild(ctrlSec);
    }

    // 7. Lock-In Button
    const lockBtn = createBladeButton({
      label: "LOCK IN FIGHTER",
      sublabel: isP1 ? "P1 READY" : "P2 READY",
      accent: slot,
      onClick: () => this.toggleLock(slot),
    });
    rail.appendChild(lockBtn);

    return {
      rail,
      nameEl,
      statusBadge,
      presetRow,
      dropzone,
      dropStatus,
      archetypeBtns,
      reachBar,
      startupBar,
      weightBar,
      swatchBtns,
      loadoutNameEl,
      forgeBtn,
      p2ModeNameEl,
      lockBtn,
    };
  }

  private syncRail(
    slot: FighterSlot,
    fighter: FighterSelection,
    loadouts: MoveForgeLoadout[],
    p2Control: P2ControlType
  ): void {
    if (!this.rails) return;
    const refs = this.rails[slot];
    const activeClass = slot === "p1" ? "is-active-p1" : "is-active-p2";

    refs.nameEl.textContent = fighter.avatarName;
    refs.statusBadge.textContent = fighter.locked ? "LOCKED" : "SELECTING";
    refs.statusBadge.style.color = fighter.locked ? "var(--accent-gold-bright)" : "var(--text-secondary)";
    refs.statusBadge.style.borderColor = fighter.locked ? "var(--accent-gold)" : "var(--border-sharp)";

    refs.rail.classList.toggle(slot === "p1" ? "is-locked-p1" : "is-locked-p2", fighter.locked);

    // Rebuild avatar preset buttons
    refs.presetRow.innerHTML = "";
    const allAvatars = [...BUILTIN_AVATARS, ...this.sessionAvatars];
    for (const preset of allAvatars) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "cs-chip";
      if (fighter.avatarId === preset.id) btn.classList.add(activeClass);
      btn.textContent = preset.label;
      btn.addEventListener("click", () => {
        if (appStore.getState()[slot].locked) return;
        void this.selectAvatarPreset(slot, preset);
      });
      refs.presetRow.appendChild(btn);
    }

    // Archetype highlight
    for (const [archId, btn] of refs.archetypeBtns) {
      btn.classList.toggle(activeClass, fighter.archetype === archId);
    }

    // DNA bars
    refs.reachBar.setValue(fighter.dna.reach);
    refs.startupBar.setValue(fighter.dna.startup);
    refs.weightBar.setValue(fighter.dna.weight);

    // Aura swatches
    for (const [hex, btn] of refs.swatchBtns) {
      btn.classList.toggle("is-selected", fighter.auraColor.toLowerCase() === hex.toLowerCase());
    }

    // Loadout name
    const activeLoadout = loadouts.find((l) => l.id === fighter.loadoutId) ?? loadouts[0];
    refs.loadoutNameEl.textContent = activeLoadout ? activeLoadout.name : "DEFAULT";

    // P2 Control
    if (refs.p2ModeNameEl) {
      const entry = P2_CONTROLS.find((c) => c.id === p2Control);
      refs.p2ModeNameEl.textContent = entry ? entry.label : p2Control;
    }

    // Lock-In button
    refs.lockBtn.classList.toggle("is-locked", fighter.locked);
    const spans = refs.lockBtn.querySelectorAll("span");
    if (spans[0]) spans[0].textContent = fighter.locked ? "LOCKED IN" : "LOCK IN FIGHTER";
    if (spans[1]) spans[1].textContent = fighter.locked ? "UNLOCK" : slot === "p1" ? "P1 READY" : "P2 READY";
  }

  private async selectAvatarPreset(slot: FighterSlot, preset: AvatarPreset): Promise<void> {
    if (!this.rails) return;
    uiAudio.playHover();
    this.rails[slot].dropStatus.textContent = "LOADING...";
    try {
      const handle = await this.bridge.loadFighterVRM(slot, preset.source);
      appStore.updateFighter(slot, {
        avatarId: preset.id,
        avatarName: handle.name,
        dna: handle.dna,
      });
      if (this.rails) this.rails[slot].dropStatus.textContent = "READY";
    } catch {
      if (this.rails) this.rails[slot].dropStatus.textContent = "ERROR";
      showToast(`FAILED TO LOAD ${preset.label}`);
    }
  }

  private async handleFileUpload(slot: FighterSlot, file: File): Promise<void> {
    if (!this.rails) return;
    const ext = file.name.toLowerCase();
    if (!ext.endsWith(".vrm") && !ext.endsWith(".fbx")) {
      showToast("ONLY .VRM OR .FBX FILES SUPPORTED");
      return;
    }

    uiAudio.playConfirm();
    this.rails[slot].dropStatus.textContent = "LOADING...";
    try {
      const handle = await this.bridge.loadFighterVRM(slot, file);
      const id = `upload-${file.name}-${file.size}`;
      const label = file.name.replace(/\.(vrm|fbx)$/i, "").slice(0, 14).toUpperCase();
      if (!this.sessionAvatars.some((a) => a.id === id)) {
        this.sessionAvatars.push({ id, label, source: file });
      }
      appStore.updateFighter(slot, {
        avatarId: id,
        avatarName: handle.name || label,
        dna: handle.dna,
      });
      if (this.rails) this.rails[slot].dropStatus.textContent = "LOADED";
      showToast(`${slot.toUpperCase()} LOADED: ${handle.name || label}`);
    } catch {
      if (this.rails) this.rails[slot].dropStatus.textContent = "ERROR";
      showToast(`VRM/FBX LOAD FAILED: ${file.name}`);
    }
  }

  private cycleLoadout(slot: FighterSlot, delta: -1 | 1): void {
    const state = appStore.getState();
    if (state[slot].locked || state.savedLoadouts.length === 0) return;
    uiAudio.playHover();
    const list = state.savedLoadouts;
    const idx = list.findIndex((l) => l.id === state[slot].loadoutId);
    const nextIdx = ((idx < 0 ? 0 : idx) + delta + list.length) % list.length;
    const next = list[nextIdx];
    if (next) {
      appStore.updateFighter(slot, { loadoutId: next.id });
    }
  }

  private openForge(slot: FighterSlot): void {
    const state = appStore.getState();
    if (state[slot].locked) return;
    uiAudio.playConfirm();
    const current =
      state.savedLoadouts.find((l) => l.id === state[slot].loadoutId) ?? state.savedLoadouts[0];
    if (!current) return;
    this.bridge.openMoveForge(slot, current, (updated) => {
      appStore.upsertLoadout(updated);
      appStore.updateFighter(slot, { loadoutId: updated.id });
      showToast(`${slot.toUpperCase()} LOADOUT SAVED: ${updated.name}`);
    });
  }

  private cycleP2Control(delta: -1 | 1): void {
    const state = appStore.getState();
    if (state.p2.locked) return;
    uiAudio.playHover();
    const idx = P2_CONTROLS.findIndex((c) => c.id === state.p2Control);
    const nextIdx = ((idx < 0 ? 0 : idx) + delta + P2_CONTROLS.length) % P2_CONTROLS.length;
    const next = P2_CONTROLS[nextIdx];
    if (next) {
      appStore.setP2Control(next.id);
    }
  }

  private toggleLock(slot: FighterSlot): void {
    const state = appStore.getState();
    const currentlyLocked = state[slot].locked;
    if (!currentlyLocked) {
      uiAudio.playLockIn();
      this.bridge.applyOutlinePreset(slot, "counter", 0.9);
      appStore.updateFighter(slot, { locked: true });
    } else {
      uiAudio.playCancel();
      appStore.updateFighter(slot, { locked: false });
    }
  }
}
