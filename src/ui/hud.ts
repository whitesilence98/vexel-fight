// src/ui/hud.ts
// Minimalist sharp-edged HUD: health/tension/burst bars, round pips, timer,
// combo counter, center callouts, VRM drag-and-drop loader, mode selector,
// controls cheat sheet, and the F1 debug toggle hook (actual overlay lives
// in render/debugOverlay.ts; this just surfaces the button).

import type { MatchMode, RoundCallout } from "../core/types.ts";

export interface HudCallbacks {
  onVRMDrop: (side: "P1" | "P2", file: File) => void;
  onVRMReset: (side: "P1" | "P2") => void;
  onModeChange: (mode: MatchMode) => void;
  onDebugToggle: (enabled: boolean) => void;
  onForgeToggle?: () => void;
  onCreateRoom: () => Promise<string>;
  onJoinRoom: (code: string) => Promise<void>;
  onLeaveRoom: () => void;
}

export interface HudState {
  p1Hp: number;
  p2Hp: number;
  maxHp: number;
  p1Tension: number;
  p2Tension: number;
  p1Burst: number;
  p2Burst: number;
  p1Wins: number;
  p2Wins: number;
  roundTime: number;
  comboHits: number;
  comboDamage: number;
  mode: MatchMode;
}

const ROUNDS_TO_WIN = 2;

export class Hud {
  readonly root: HTMLDivElement;
  /** Tracked by main.ts so VRM hot-swap can re-create MatchManager with the active mode. */
  currentMode: MatchMode = "VS_AI";
  private p1HpFill!: HTMLDivElement;
  private p1HpDrain!: HTMLDivElement;
  private p2HpFill!: HTMLDivElement;
  private p2HpDrain!: HTMLDivElement;
  private p1TensionFill!: HTMLDivElement;
  private p2TensionFill!: HTMLDivElement;
  private p1BurstFill!: HTMLDivElement;
  private p2BurstFill!: HTMLDivElement;
  private p1Pips!: HTMLDivElement;
  private p2Pips!: HTMLDivElement;
  private timerBox!: HTMLDivElement;
  private comboReadout!: HTMLDivElement;
  private calloutLayer!: HTMLDivElement;
  private debugBtn!: HTMLButtonElement;
  private cheatSheet!: HTMLDivElement;
  private onlineModal!: HTMLDivElement;
  private onlineCodeBox!: HTMLDivElement;
  private onlineStatus!: HTMLDivElement;

  private debugEnabled = false;
  private displayedP1Hp: number;
  private displayedP2Hp: number;
  private activeCallouts: { el: HTMLDivElement; ttl: number }[] = [];

  constructor(parent: HTMLElement, private readonly callbacks: HudCallbacks, maxHp: number) {
    this.displayedP1Hp = maxHp;
    this.displayedP2Hp = maxHp;
    this.root = document.createElement("div");
    this.root.className = "hud-root";
    parent.appendChild(this.root);

    this.buildTopBar();
    this.buildComboReadout();
    this.buildCalloutLayer();
    this.buildUtilityBar();
    this.buildCheatSheet();
    this.buildOnlineModal();
  }

  private buildTopBar(): void {
    const top = document.createElement("div");
    top.className = "hud-top";

    const p1Col = this.buildFighterColumn("left", "P1");
    const timer = document.createElement("div");
    timer.className = "panel timer-box";
    timer.textContent = "99";
    this.timerBox = timer;
    const p2Col = this.buildFighterColumn("right", "P2");

    top.appendChild(p1Col.col);
    top.appendChild(timer);
    top.appendChild(p2Col.col);
    this.root.appendChild(top);

    this.p1HpFill = p1Col.hpFill;
    this.p1HpDrain = p1Col.hpDrain;
    this.p1TensionFill = p1Col.tensionFill;
    this.p1BurstFill = p1Col.burstFill;
    this.p1Pips = p1Col.pips;

    this.p2HpFill = p2Col.hpFill;
    this.p2HpDrain = p2Col.hpDrain;
    this.p2TensionFill = p2Col.tensionFill;
    this.p2BurstFill = p2Col.burstFill;
    this.p2Pips = p2Col.pips;
  }

  private buildFighterColumn(side: "left" | "right", label: string) {
    const col = document.createElement("div");
    col.className = `panel fighter-col ${side}`;

    const nameRow = document.createElement("div");
    nameRow.className = "name-row";
    nameRow.innerHTML = side === "left" ? `<span>${label}</span>` : `<span>${label}</span>`;
    col.appendChild(nameRow);

    const hpShell = document.createElement("div");
    hpShell.className = "bar-shell";
    const hpDrain = document.createElement("div");
    hpDrain.className = "bar-fill-drain";
    const hpFill = document.createElement("div");
    hpFill.className = "bar-fill-red";
    hpShell.appendChild(hpDrain);
    hpShell.appendChild(hpFill);
    col.appendChild(hpShell);

    const tensionShell = document.createElement("div");
    tensionShell.className = "tension-shell";
    const tensionFill = document.createElement("div");
    tensionFill.className = "tension-fill";
    tensionFill.style.transform = "scaleX(0)";
    tensionShell.appendChild(tensionFill);
    col.appendChild(tensionShell);

    const burstShell = document.createElement("div");
    burstShell.className = "burst-shell";
    const burstFill = document.createElement("div");
    burstFill.className = "burst-fill";
    burstFill.style.transform = "scaleX(0)";
    burstShell.appendChild(burstFill);
    col.appendChild(burstShell);

    const pips = document.createElement("div");
    pips.className = "round-pips";
    for (let i = 0; i < ROUNDS_TO_WIN; i++) {
      const pip = document.createElement("div");
      pip.className = "round-pip";
      pips.appendChild(pip);
    }
    col.appendChild(pips);

    return { col, hpFill, hpDrain, tensionFill, burstFill, pips };
  }

  private buildComboReadout(): void {
    this.comboReadout = document.createElement("div");
    this.comboReadout.className = "combo-readout";
    this.root.appendChild(this.comboReadout);
  }

  private buildCalloutLayer(): void {
    this.calloutLayer = document.createElement("div");
    this.root.appendChild(this.calloutLayer);
  }

  private buildUtilityBar(): void {
    const bar = document.createElement("div");
    bar.className = "panel utility-bar";

    const left = document.createElement("div");
    left.className = "utility-group";
    left.appendChild(this.buildVRMDropControl("P1"));
    left.appendChild(this.buildVRMDropControl("P2"));

    const center = document.createElement("div");
    center.className = "utility-group";
    const modes: MatchMode[] = ["VS_AI", "LOCAL_2P", "TRAINING", "ONLINE"];
    const labels: Record<MatchMode, string> = {
      VS_AI: "VS AI",
      LOCAL_2P: "2P LOCAL",
      TRAINING: "TRAINING",
      ONLINE: "ONLINE",
    };
    const modeButtons: HTMLButtonElement[] = [];
    for (const m of modes) {
      const btn = document.createElement("button");
      btn.className = "btn" + (m === "VS_AI" ? " active" : "");
      btn.textContent = labels[m];
      btn.onclick = () => {
        modeButtons.forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        this.callbacks.onModeChange(m);
      };
      modeButtons.push(btn);
      center.appendChild(btn);
    }

    const right = document.createElement("div");
    right.className = "utility-group";
    const forgeBtn = document.createElement("button");
    forgeBtn.className = "btn";
    forgeBtn.textContent = "FORGE (F3)";
    forgeBtn.onclick = () => this.callbacks.onForgeToggle?.();
    right.appendChild(forgeBtn);

    const helpBtn = document.createElement("button");
    helpBtn.className = "btn";
    helpBtn.textContent = "CONTROLS";
    helpBtn.onclick = () => this.cheatSheet.classList.toggle("visible");
    right.appendChild(helpBtn);

    this.debugBtn = document.createElement("button");
    this.debugBtn.className = "btn";
    this.debugBtn.textContent = "DEBUG (F1)";
    this.debugBtn.onclick = () => this.setDebugEnabled(!this.debugEnabled);
    right.appendChild(this.debugBtn);

    bar.appendChild(left);
    bar.appendChild(center);
    bar.appendChild(right);
    this.root.appendChild(bar);
  }

  private buildVRMDropControl(side: "P1" | "P2"): HTMLDivElement {
    const wrap = document.createElement("div");
    wrap.className = "utility-group";

    const label = document.createElement("span");
    label.className = "vrm-drop-label";
    label.textContent = `${side} VRM:`;
    wrap.appendChild(label);

    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".vrm,.fbx";
    input.onchange = () => {
      const file = input.files?.[0];
      if (file) this.callbacks.onVRMDrop(side, file);
    };
    wrap.appendChild(input);

    const resetBtn = document.createElement("button");
    resetBtn.className = "btn";
    resetBtn.textContent = "RESET";
    resetBtn.onclick = () => this.callbacks.onVRMReset(side);
    wrap.appendChild(resetBtn);

    return wrap;
  }

  private buildCheatSheet(): void {
    this.cheatSheet = document.createElement("div");
    this.cheatSheet.className = "panel cheat-sheet";
    this.cheatSheet.innerHTML = `
      <strong>P1:</strong> WASD move, U=P I=K O=S J=HS K=Dust L=RC Space=Burst<br/>
      <strong>P2:</strong> Arrows move, Numpad 4=P 5=K 6=S 1=HS 2=Dust 3=RC 0=Burst<br/>
      <strong>Motions:</strong> 236=QCF special, 623=DP special, 66/44=dash/backdash<br/>
      <strong>F1:</strong> toggle hitbox/hurtbox debug overlay
    `;
    this.root.appendChild(this.cheatSheet);
  }

  private buildOnlineModal(): void {
    const modal = document.createElement("div");
    modal.className = "panel online-modal";
    this.onlineModal = modal;

    const title = document.createElement("div");
    title.className = "online-title";
    title.innerHTML = `<span>ONLINE P2P LOBBY</span>`;
    const closeBtn = document.createElement("button");
    closeBtn.className = "btn";
    closeBtn.textContent = "X";
    closeBtn.onclick = () => modal.classList.remove("visible");
    title.appendChild(closeBtn);
    modal.appendChild(title);

    const hostRow = document.createElement("div");
    hostRow.className = "online-row";
    const createBtn = document.createElement("button");
    createBtn.className = "btn";
    createBtn.textContent = "CREATE ROOM";
    const codeBox = document.createElement("div");
    codeBox.className = "online-code-box";
    codeBox.textContent = "------";
    this.onlineCodeBox = codeBox;
    const copyBtn = document.createElement("button");
    copyBtn.className = "btn";
    copyBtn.textContent = "COPY";
    copyBtn.onclick = () => {
      if (codeBox.textContent && codeBox.textContent !== "------") {
        void navigator.clipboard.writeText(codeBox.textContent);
        this.setOnlineStatus(`Copied ${codeBox.textContent}`);
      }
    };
    createBtn.onclick = () => {
      void this.callbacks.onCreateRoom().then((code) => {
        codeBox.textContent = code;
      });
    };
    hostRow.appendChild(createBtn);
    hostRow.appendChild(codeBox);
    hostRow.appendChild(copyBtn);
    modal.appendChild(hostRow);

    const joinRow = document.createElement("div");
    joinRow.className = "online-row";
    const codeInput = document.createElement("input");
    codeInput.className = "online-input";
    codeInput.placeholder = "ENTER CODE (E.G. VX-492A)";
    const joinBtn = document.createElement("button");
    joinBtn.className = "btn";
    joinBtn.textContent = "JOIN";
    joinBtn.onclick = () => {
      if (codeInput.value.trim()) {
        void this.callbacks.onJoinRoom(codeInput.value.trim());
      }
    };
    joinRow.appendChild(codeInput);
    joinRow.appendChild(joinBtn);
    modal.appendChild(joinRow);

    const footerRow = document.createElement("div");
    footerRow.className = "online-row";
    const status = document.createElement("div");
    status.className = "online-status";
    status.style.flex = "1";
    status.textContent = "Create a room or enter an invite code.";
    this.onlineStatus = status;
    const leaveBtn = document.createElement("button");
    leaveBtn.className = "btn";
    leaveBtn.textContent = "DISCONNECT";
    leaveBtn.onclick = () => {
      this.callbacks.onLeaveRoom();
      codeBox.textContent = "------";
      this.setOnlineStatus("Disconnected");
    };
    footerRow.appendChild(status);
    footerRow.appendChild(leaveBtn);
    modal.appendChild(footerRow);

    this.root.appendChild(modal);
  }

  setOnlineModalVisible(visible: boolean): void {
    this.onlineModal.classList.toggle("visible", visible);
  }

  setOnlineStatus(text: string): void {
    this.onlineStatus.textContent = text;
  }

  /** Enables global drag-and-drop of .vrm files anywhere over the canvas host for P1 (left half) / P2 (right half). */
  enableGlobalDragDrop(target: HTMLElement): void {
    target.addEventListener("dragover", (e) => e.preventDefault());
    target.addEventListener("drop", (e) => {
      e.preventDefault();
      const file = e.dataTransfer?.files?.[0];
      const lower = file?.name.toLowerCase() ?? "";
      if (!file || (!lower.endsWith(".vrm") && !lower.endsWith(".fbx"))) return;
      const rect = target.getBoundingClientRect();
      const side: "P1" | "P2" = e.clientX - rect.left < rect.width / 2 ? "P1" : "P2";
      this.callbacks.onVRMDrop(side, file);
    });
  }

  setDebugEnabled(v: boolean): void {
    this.debugEnabled = v;
    this.debugBtn.classList.toggle("active", v);
    this.callbacks.onDebugToggle(v);
  }

  /** Call when F1 is pressed externally (debugOverlay owns the keydown listener; HUD just mirrors button state). */
  syncDebugButton(v: boolean): void {
    this.debugEnabled = v;
    this.debugBtn.classList.toggle("active", v);
  }

  showCallout(callout: RoundCallout): void {
    const el = document.createElement("div");
    el.className = "callout";
    el.textContent = callout.text;
    el.style.color = callout.color;
    this.calloutLayer.appendChild(el);
    this.activeCallouts.push({ el, ttl: callout.ttl });
  }

  /** Call once per render frame with real dt (seconds) to fade callouts and smooth HP drain bars. */
  update(state: HudState, dt: number): void {
    const hpPct1 = state.p1Hp / state.maxHp;
    const hpPct2 = state.p2Hp / state.maxHp;
    this.p1HpFill.style.transform = `scaleX(${hpPct1})`;
    this.p2HpFill.style.transform = `scaleX(${hpPct2})`;

    // Delayed red drain bar: displayed value eases toward the true value.
    this.displayedP1Hp += (state.p1Hp - this.displayedP1Hp) * Math.min(1, dt * 2.5);
    this.displayedP2Hp += (state.p2Hp - this.displayedP2Hp) * Math.min(1, dt * 2.5);
    this.p1HpDrain.style.transform = `scaleX(${this.displayedP1Hp / state.maxHp})`;
    this.p2HpDrain.style.transform = `scaleX(${this.displayedP2Hp / state.maxHp})`;

    this.p1TensionFill.style.transform = `scaleX(${state.p1Tension / 100})`;
    this.p2TensionFill.style.transform = `scaleX(${state.p2Tension / 100})`;
    this.p1BurstFill.style.transform = `scaleX(${state.p1Burst / 100})`;
    this.p2BurstFill.style.transform = `scaleX(${state.p2Burst / 100})`;

    this.syncPips(this.p1Pips, state.p1Wins);
    this.syncPips(this.p2Pips, state.p2Wins);

    this.timerBox.textContent = String(Math.ceil(state.roundTime));

    if (state.comboHits > 1) {
      this.comboReadout.textContent = `${state.comboHits} HITS - ${state.comboDamage} DMG`;
      this.comboReadout.classList.add("visible");
    } else {
      this.comboReadout.classList.remove("visible");
    }

    this.activeCallouts = this.activeCallouts.filter((c) => {
      c.ttl -= dt;
      c.el.style.opacity = String(Math.max(0, Math.min(1, c.ttl * 3)));
      if (c.ttl <= 0) {
        c.el.remove();
        return false;
      }
      return true;
    });
  }

  private syncPips(container: HTMLDivElement, wins: number): void {
    const pips = container.children;
    for (let i = 0; i < pips.length; i++) {
      pips[i]!.classList.toggle("won", i < wins);
    }
  }
}
