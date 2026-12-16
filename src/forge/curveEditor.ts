// src/forge/curveEditor.ts
// Interactive 2.5D Curve Editor on the Z=0 combat plane.
// Captures P0 (Windup), P1 (Apex), and P2 (Follow-Through) in rig-normalized
// (u, v) coordinates, renders reach envelope rings, phase-colored TubeGeometry
// ribbons with knockback arrowhead, a live translucent Apex ghost silhouette,
// and a sharp-edged dark-glass live frame-data telemetry strip.

import * as THREE from "three";
import { clamp } from "../core/math.ts";
import type { NormalizedRig } from "../core/types.ts";
import { createFallbackRig } from "../rig/vrmNormalizer.ts";
import { balanceForgedMove } from "./frameBalancer.ts";
import { evaluateApexGhostPose, getLimbLengths } from "./splineEvaluator.ts";
import {
  cloneForgedCurveInput,
  DEFAULT_FORGED_SLOTS,
  evaluateExactApexBezier,
  type ForgeLimb,
  type ForgedCurveInput,
  type ForgedFrameData,
  type ForgeSlotId,
  type Vec2,
} from "./types.ts";

export interface CurveEditorCallbacks {
  onCommitSlot: (slot: ForgeSlotId, curve: ForgedCurveInput, data: ForgedFrameData) => void;
  onPreviewMove: (curve: ForgedCurveInput, data: ForgedFrameData) => void;
  onClose: () => void;
}

type HandleKey = "p0" | "p1" | "p2";

const COMBAT_PLANE = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);

export class CurveEditor {
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.Camera;
  private readonly domElement: HTMLElement;
  private readonly callbacks: CurveEditorCallbacks;

  private readonly group = new THREE.Group();
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointerNdc = new THREE.Vector2();
  private readonly hitPoint = new THREE.Vector3();

  private readonly handles: Record<HandleKey, THREE.Mesh>;
  private readonly innerRing: THREE.LineLoop;
  private readonly outerRing: THREE.LineLoop;
  private readonly arrowMesh: THREE.Mesh;
  private ribbonMeshes: THREE.Mesh[] = [];

  private readonly ghostRig: NormalizedRig;
  private activeRig: NormalizedRig | null = null;
  private anchorPos = new THREE.Vector3(-1.4, 0, 0);
  private facing: 1 | -1 = 1;

  private slots: Record<ForgeSlotId, ForgedCurveInput> = {
    "236S": cloneForgedCurveInput(DEFAULT_FORGED_SLOTS["236S"]),
    "623HS": cloneForgedCurveInput(DEFAULT_FORGED_SLOTS["623HS"]),
  };
  private activeSlot: ForgeSlotId = "236S";
  private dragging: HandleKey | null = null;
  private _visible = false;
  private intermissionRemaining = 0;

  // Dark-glass bottom telemetry strip
  private readonly uiRoot: HTMLDivElement;
  private readonly timerBadge: HTMLSpanElement;
  private readonly statsEl: HTMLDivElement;
  private readonly traitsEl: HTMLDivElement;
  private readonly slotButtons: Record<ForgeSlotId, HTMLButtonElement>;
  private readonly limbButtons: Record<ForgeLimb, HTMLButtonElement>;

  constructor(
    scene: THREE.Scene,
    camera: THREE.Camera,
    domElement: HTMLElement,
    uiParent: HTMLElement,
    callbacks: CurveEditorCallbacks
  ) {
    this.scene = scene;
    this.camera = camera;
    this.domElement = domElement;
    this.callbacks = callbacks;

    this.group.visible = false;
    this.scene.add(this.group);

    // 3 direct handles: P0 (Windup), P1 (Apex), P2 (Follow-Through)
    this.handles = {
      p0: this.makeHandle(0x38bdf8, 0.085),
      p1: this.makeHandle(0xff4d6d, 0.11),
      p2: this.makeHandle(0xa78bfa, 0.085),
    };
    this.group.add(this.handles.p0, this.handles.p1, this.handles.p2);

    // Reach envelope rings (1.0 R_max inner, 2.0 R_max outer)
    this.innerRing = this.makeCircleLine(1.0, 0x38bdf8, 0.45);
    this.outerRing = this.makeCircleLine(2.0, 0xfbbf24, 0.3);
    this.group.add(this.innerRing, this.outerRing);

    // Directional knockback arrowhead at Apex
    const arrowGeo = new THREE.ConeGeometry(0.065, 0.2, 10);
    arrowGeo.rotateZ(-Math.PI / 2); // align cone tip with +X
    const arrowMat = new THREE.MeshBasicMaterial({ color: 0xffd166, depthTest: false });
    this.arrowMesh = new THREE.Mesh(arrowGeo, arrowMat);
    this.arrowMesh.renderOrder = 20;
    this.group.add(this.arrowMesh);

    // Translucent wireframe ghost silhouette frozen at P1 (Apex)
    this.ghostRig = createFallbackRig();
    this.ghostRig.root.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.material = new THREE.MeshBasicMaterial({
          color: 0x38bdf8,
          wireframe: true,
          transparent: true,
          opacity: 0.32,
          depthWrite: false,
        });
      }
    });
    this.group.add(this.ghostRig.root);

    // Build docked dark-glass telemetry bar
    const built = this.buildUI(uiParent);
    this.uiRoot = built.root;
    this.timerBadge = built.timerBadge;
    this.statsEl = built.statsEl;
    this.traitsEl = built.traitsEl;
    this.slotButtons = built.slotButtons;
    this.limbButtons = built.limbButtons;

    this.domElement.addEventListener("pointerdown", this.onPointerDown);
    window.addEventListener("pointermove", this.onPointerMove);
    window.addEventListener("pointerup", this.onPointerUp);
  }

  get visible(): boolean {
    return this._visible;
  }

  getSlotCurve(slot: ForgeSlotId): ForgedCurveInput {
    return cloneForgedCurveInput(this.slots[slot]);
  }

  open(
    rig: NormalizedRig,
    anchorPos: THREE.Vector3,
    facing: 1 | -1,
    intermissionSeconds = 0
  ): void {
    this.activeRig = rig;
    this.anchorPos.copy(anchorPos);
    this.facing = facing;
    this.intermissionRemaining = intermissionSeconds;
    this._visible = true;
    this.group.visible = true;
    this.uiRoot.style.display = "flex";
    this.syncVisualsAndTelemetry();
  }

  close(): void {
    if (!this._visible) return;
    this._visible = false;
    this.dragging = null;
    this.intermissionRemaining = 0;
    this.group.visible = false;
    this.uiRoot.style.display = "none";
    this.commitCurrentSlot();
    this.callbacks.onClose();
  }

  /** Called every render frame when open to tick the optional 15s intermission timer. */
  update(dt: number): void {
    if (!this._visible) return;
    if (this.intermissionRemaining > 0) {
      this.intermissionRemaining = Math.max(0, this.intermissionRemaining - dt);
      this.timerBadge.textContent = `FORGE ${Math.ceil(this.intermissionRemaining)}s`;
      this.timerBadge.style.display = "inline-block";
      if (this.intermissionRemaining <= 0) {
        this.close();
      }
    } else {
      this.timerBadge.style.display = "none";
    }
  }

  private currentCurve(): ForgedCurveInput {
    return this.slots[this.activeSlot];
  }

  private getMetrics(): { rMax: number; hipH: number; socketWorld: THREE.Vector3 } {
    const rig = this.activeRig ?? this.ghostRig;
    const curve = this.currentCurve();
    const { rMax, isLeg } = getLimbLengths(rig, curve.limb);
    const hipH = rig.segments.hipHeight;
    const socketY = isLeg ? hipH : hipH * 1.42;
    return {
      rMax,
      hipH,
      socketWorld: new THREE.Vector3(this.anchorPos.x, socketY, 0),
    };
  }

  private uvToWorld(pt: Vec2, out: THREE.Vector3): THREE.Vector3 {
    const { rMax, hipH } = this.getMetrics();
    return out.set(
      this.anchorPos.x + this.facing * pt.u * rMax,
      pt.v * hipH,
      0
    );
  }

  private worldToClampedUV(world: THREE.Vector3, out: Vec2): void {
    const { rMax, hipH, socketWorld } = this.getMetrics();
    const curve = this.currentCurve();
    const maxRadius = (curve.allowLunge ? 2.0 : 1.0) * rMax;

    // Clamp inside outer reach envelope around socket
    const dx = world.x - socketWorld.x;
    const dy = world.y - socketWorld.y;
    const dist = Math.hypot(dx, dy);
    let cx = world.x;
    let cy = world.y;
    if (dist > maxRadius && dist > 1e-5) {
      const s = maxRadius / dist;
      cx = socketWorld.x + dx * s;
      cy = socketWorld.y + dy * s;
    }

    const u = ((cx - this.anchorPos.x) * this.facing) / rMax;
    const v = cy / hipH;
    out.u = clamp(u, -0.6, curve.allowLunge ? 2.2 : 1.0);
    out.v = clamp(v, 0.05, 1.85);
  }

  private makeHandle(color: number, radius: number): THREE.Mesh {
    const geo = new THREE.SphereGeometry(radius, 14, 14);
    const mat = new THREE.MeshBasicMaterial({ color, depthTest: false });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = 25;
    return mesh;
  }

  private makeCircleLine(radiusScale: number, color: number, opacity: number): THREE.LineLoop {
    const pts: THREE.Vector3[] = [];
    const segs = 48;
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(a) * radiusScale, Math.sin(a) * radiusScale, 0));
    }
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthTest: false });
    const loop = new THREE.LineLoop(geo, mat);
    loop.renderOrder = 10;
    return loop;
  }

  private rebuildRibbon(curve: ForgedCurveInput, data: ForgedFrameData): void {
    for (const m of this.ribbonMeshes) {
      this.group.remove(m);
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
    this.ribbonMeshes = [];

    const phases: Array<{ t0: number; t1: number; color: number; radius: number }> = [
      { t0: 0.0, t1: 0.32, color: 0x38bdf8, radius: 0.024 },
      { t0: 0.32, t1: 0.78, color: 0xff4d6d, radius: 0.036 },
      { t0: 0.78, t1: 1.0, color: 0xa78bfa, radius: 0.022 },
    ];

    const tmpUv: Vec2 = { u: 0, v: 0 };
    for (const seg of phases) {
      const pts: THREE.Vector3[] = [];
      const steps = 12;
      for (let i = 0; i <= steps; i++) {
        const t = seg.t0 + (seg.t1 - seg.t0) * (i / steps);
        evaluateExactApexBezier(curve.p0, curve.p1, curve.p2, t, tmpUv);
        pts.push(this.uvToWorld(tmpUv, new THREE.Vector3()));
      }
      const path = new THREE.CatmullRomCurve3(pts);
      const geo = new THREE.TubeGeometry(path, 16, seg.radius, 8, false);
      const mat = new THREE.MeshBasicMaterial({
        color: seg.color,
        transparent: true,
        opacity: 0.88,
        depthTest: false,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.renderOrder = 15;
      this.group.add(mesh);
      this.ribbonMeshes.push(mesh);
    }

    // Position knockback arrowhead at Apex (P1) along launchDir
    this.uvToWorld(curve.p1, this.arrowMesh.position);
    const angle = Math.atan2(data.launchDir.y, data.launchDir.x * this.facing);
    this.arrowMesh.rotation.set(0, 0, angle);
  }

  private syncVisualsAndTelemetry(): void {
    const curve = this.currentCurve();
    const data = balanceForgedMove(curve);
    const { rMax, socketWorld } = this.getMetrics();

    this.innerRing.position.copy(socketWorld);
    this.innerRing.scale.setScalar(rMax);
    this.outerRing.position.copy(socketWorld);
    this.outerRing.scale.setScalar(rMax);

    this.uvToWorld(curve.p0, this.handles.p0.position);
    this.uvToWorld(curve.p1, this.handles.p1.position);
    this.uvToWorld(curve.p2, this.handles.p2.position);

    this.rebuildRibbon(curve, data);
    evaluateApexGhostPose(this.ghostRig, curve, data, this.facing, this.anchorPos);
    this.renderTelemetry(data);
  }

  private renderTelemetry(data: ForgedFrameData): void {
    const obSign = data.onBlock > 0 ? `+${data.onBlock}` : `${data.onBlock}`;
    const obColor = data.onBlock >= 0 ? "#4ade80" : data.onBlock >= -6 ? "#fbbf24" : "#f87171";

    this.statsEl.innerHTML =
      `<span><b>START</b> ${data.startup}f</span>` +
      `<span><b>ACT</b> ${data.active}f</span>` +
      `<span><b>REC</b> ${data.recovery}f</span>` +
      `<span><b>DMG</b> ${data.damage}</span>` +
      `<span style="color:${obColor}"><b>ON BLOCK</b> ${obSign}</span>` +
      `<span><b>GUARD</b> ${data.guardType}</span>` +
      (data.tensionCost > 0
        ? `<span style="color:#ffd166"><b>EX</b> -${data.tensionCost}</span>`
        : `<span><b>COST</b> 0</span>`);

    const tags: string[] = [];
    if (data.traits.antiAirInvuln) tags.push("ANTI-AIR INVULN (1-7f)");
    if (data.traits.launcher) tags.push("LAUNCHER");
    if (data.traits.hardKnockdown) tags.push("HARD KNOCKDOWN");
    if (data.maxLungeRatio > 1.0) tags.push(`LUNGE ${data.maxLungeRatio.toFixed(2)}x`);
    this.traitsEl.textContent = tags.length > 0 ? tags.join("  |  ") : "STANDARD STRIKE";
  }

  private commitCurrentSlot(): void {
    const curve = this.currentCurve();
    const data = balanceForgedMove(curve);
    this.callbacks.onCommitSlot(this.activeSlot, cloneForgedCurveInput(curve), data);
  }

  private updateRayFromEvent(e: PointerEvent): void {
    const rect = this.domElement.getBoundingClientRect();
    this.pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
  }

  private readonly onPointerDown = (e: PointerEvent): void => {
    if (!this._visible) return;
    this.updateRayFromEvent(e);
    const list: THREE.Object3D[] = [this.handles.p0, this.handles.p1, this.handles.p2];
    const hits = this.raycaster.intersectObjects(list, false);
    if (hits.length === 0) return;

    const hitObj = hits[0]!.object;
    if (hitObj === this.handles.p0) this.dragging = "p0";
    else if (hitObj === this.handles.p1) this.dragging = "p1";
    else if (hitObj === this.handles.p2) this.dragging = "p2";
  };

  private readonly onPointerMove = (e: PointerEvent): void => {
    if (!this._visible || !this.dragging) return;
    this.updateRayFromEvent(e);
    if (!this.raycaster.ray.intersectPlane(COMBAT_PLANE, this.hitPoint)) return;

    const curve = this.currentCurve();
    this.worldToClampedUV(this.hitPoint, curve[this.dragging]);
    this.syncVisualsAndTelemetry();
  };

  private readonly onPointerUp = (): void => {
    if (!this.dragging) return;
    this.dragging = null;
    this.commitCurrentSlot();
  };

  private buildUI(parent: HTMLElement): {
    root: HTMLDivElement;
    timerBadge: HTMLSpanElement;
    statsEl: HTMLDivElement;
    traitsEl: HTMLDivElement;
    slotButtons: Record<ForgeSlotId, HTMLButtonElement>;
    limbButtons: Record<ForgeLimb, HTMLButtonElement>;
  } {
    const root = document.createElement("div");
    root.style.cssText =
      "position:fixed;left:50%;bottom:54px;transform:translateX(-50%);z-index:40;" +
      "display:none;flex-direction:column;gap:6px;padding:10px 14px;min-width:680px;" +
      "background:rgba(10,14,22,0.88);backdrop-filter:blur(10px);" +
      "border:1px solid rgba(56,189,248,0.45);color:#e2e8f0;font-family:monospace;font-size:12px;" +
      "box-shadow:0 8px 30px rgba(0,0,0,0.6);pointer-events:auto;";

    const topRow = document.createElement("div");
    topRow.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:10px;";

    const leftGrp = document.createElement("div");
    leftGrp.style.cssText = "display:flex;align-items:center;gap:6px;";

    const title = document.createElement("span");
    title.textContent = "MOVE FORGE";
    title.style.cssText = "font-weight:700;color:#38bdf8;letter-spacing:1px;margin-right:4px;";
    leftGrp.appendChild(title);

    const timerBadge = document.createElement("span");
    timerBadge.style.cssText =
      "display:none;padding:2px 6px;background:#ef4444;color:#fff;font-weight:700;font-size:11px;";
    leftGrp.appendChild(timerBadge);

    const slotButtons = {} as Record<ForgeSlotId, HTMLButtonElement>;
    for (const slot of ["236S", "623HS"] as const) {
      const btn = document.createElement("button");
      btn.className = "btn" + (slot === this.activeSlot ? " active" : "");
      btn.textContent = slot;
      btn.onclick = () => {
        this.commitCurrentSlot();
        this.activeSlot = slot;
        this.refreshButtons();
        this.syncVisualsAndTelemetry();
      };
      slotButtons[slot] = btn;
      leftGrp.appendChild(btn);
    }

    const limbGrp = document.createElement("div");
    limbGrp.style.cssText = "display:flex;align-items:center;gap:4px;";
    const limbLabels: Record<ForgeLimb, string> = {
      rightArm: "R-ARM",
      leftArm: "L-ARM",
      rightLeg: "R-LEG",
      leftLeg: "L-LEG",
    };
    const limbButtons = {} as Record<ForgeLimb, HTMLButtonElement>;
    for (const limb of ["rightArm", "leftArm", "rightLeg", "leftLeg"] as const) {
      const btn = document.createElement("button");
      btn.className = "btn";
      btn.textContent = limbLabels[limb];
      btn.onclick = () => {
        this.currentCurve().limb = limb;
        this.refreshButtons();
        this.syncVisualsAndTelemetry();
        this.commitCurrentSlot();
      };
      limbButtons[limb] = btn;
      limbGrp.appendChild(btn);
    }

    const rightGrp = document.createElement("div");
    rightGrp.style.cssText = "display:flex;align-items:center;gap:6px;";
    const testBtn = document.createElement("button");
    testBtn.className = "btn";
    testBtn.textContent = "TEST";
    testBtn.onclick = () => {
      const curve = this.currentCurve();
      const data = balanceForgedMove(curve);
      this.commitCurrentSlot();
      this.callbacks.onPreviewMove(cloneForgedCurveInput(curve), data);
    };
    const doneBtn = document.createElement("button");
    doneBtn.className = "btn active";
    doneBtn.textContent = "COMMIT";
    doneBtn.onclick = () => this.close();
    rightGrp.append(testBtn, doneBtn);

    topRow.append(leftGrp, limbGrp, rightGrp);

    const statsEl = document.createElement("div");
    statsEl.style.cssText = "display:flex;flex-wrap:wrap;gap:14px;font-size:12px;";

    const traitsEl = document.createElement("div");
    traitsEl.style.cssText = "font-size:11px;color:#94a3b8;letter-spacing:0.5px;";

    root.append(topRow, statsEl, traitsEl);
    parent.appendChild(root);

    return { root, timerBadge, statsEl, traitsEl, slotButtons, limbButtons };
  }

  private refreshButtons(): void {
    for (const slot of ["236S", "623HS"] as const) {
      this.slotButtons[slot].classList.toggle("active", slot === this.activeSlot);
    }
    const limb = this.currentCurve().limb;
    for (const key of ["rightArm", "leftArm", "rightLeg", "leftLeg"] as const) {
      this.limbButtons[key].classList.toggle("active", key === limb);
    }
  }

  dispose(): void {
    this.domElement.removeEventListener("pointerdown", this.onPointerDown);
    window.removeEventListener("pointermove", this.onPointerMove);
    window.removeEventListener("pointerup", this.onPointerUp);
    this.scene.remove(this.group);
    this.ghostRig.dispose();
    this.uiRoot.remove();
  }
}
