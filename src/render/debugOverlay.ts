// src/render/debugOverlay.ts
// F1 toggle: wireframe hurtbox/hitbox/pushbox capsules, IK target spheres,
// bone axes, and a bottom frame-data strip (DOM overlay).

import * as THREE from "three";
import type { CapsuleSegment } from "../core/types.ts";

const HURTBOX_COLOR = 0x33ff66;
const HITBOX_COLOR = 0xff3344;
const PUSHBOX_COLOR = 0xffee33;
const IK_TARGET_COLOR = 0xff33ee;
const BONE_AXIS_SIZE = 0.05;

function capsuleWireMesh(color: number): THREE.LineSegments {
  // A capsule approximated as a cylinder + two end rings for wireframe debug.
  const geo = new THREE.CylinderGeometry(1, 1, 1, 10, 1, true);
  const edges = new THREE.EdgesGeometry(geo);
  const mat = new THREE.LineBasicMaterial({ color });
  const mesh = new THREE.LineSegments(edges, mat);
  return mesh;
}

export class DebugOverlay {
  enabled = false;
  readonly group: THREE.Group;
  private hurtboxPool: THREE.LineSegments[] = [];
  private hitboxPool: THREE.LineSegments[] = [];
  private pushboxPool: THREE.LineSegments[] = [];
  private ikPool: THREE.Mesh[] = [];
  private boneAxesPool: THREE.AxesHelper[] = [];
  private strip: HTMLDivElement;

  constructor(scene: THREE.Scene, parentEl: HTMLElement) {
    this.group = new THREE.Group();
    this.group.visible = false;
    scene.add(this.group);

    this.strip = document.createElement("div");
    this.strip.className = "debug-frame-strip";
    this.strip.style.display = "none";
    parentEl.appendChild(this.strip);

    window.addEventListener("keydown", (e) => {
      if (e.code === "F1") {
        e.preventDefault();
        this.setEnabled(!this.enabled);
      }
    });
  }

  setEnabled(v: boolean): void {
    this.enabled = v;
    this.group.visible = v;
    this.strip.style.display = v ? "flex" : "none";
  }

  private getFromPool(pool: THREE.LineSegments[], color: number, index: number): THREE.LineSegments {
    if (index >= pool.length) {
      const mesh = capsuleWireMesh(color);
      this.group.add(mesh);
      pool.push(mesh);
    }
    const m = pool[index]!;
    m.visible = true;
    return m;
  }

  private layoutCapsule(mesh: THREE.LineSegments, seg: CapsuleSegment): void {
    const mid = new THREE.Vector3().addVectors(seg.a, seg.b).multiplyScalar(0.5);
    const dir = new THREE.Vector3().subVectors(seg.b, seg.a);
    const length = Math.max(dir.length(), 1e-4);
    mesh.position.copy(mid);
    mesh.scale.set(seg.radius, length, seg.radius);
    dir.normalize();
    const up = new THREE.Vector3(0, 1, 0);
    mesh.quaternion.setFromUnitVectors(up, dir);
  }

  private hideRest(pool: THREE.Object3D[], fromIndex: number): void {
    for (let i = fromIndex; i < pool.length; i++) pool[i]!.visible = false;
  }

  updateCapsules(hurtboxes: CapsuleSegment[], hitboxes: CapsuleSegment[], pushboxes: CapsuleSegment[]): void {
    if (!this.enabled) return;
    hurtboxes.forEach((seg, i) => this.layoutCapsule(this.getFromPool(this.hurtboxPool, HURTBOX_COLOR, i), seg));
    this.hideRest(this.hurtboxPool, hurtboxes.length);

    hitboxes.forEach((seg, i) => this.layoutCapsule(this.getFromPool(this.hitboxPool, HITBOX_COLOR, i), seg));
    this.hideRest(this.hitboxPool, hitboxes.length);

    pushboxes.forEach((seg, i) => this.layoutCapsule(this.getFromPool(this.pushboxPool, PUSHBOX_COLOR, i), seg));
    this.hideRest(this.pushboxPool, pushboxes.length);
  }

  updateIKTargets(targets: THREE.Vector3[]): void {
    if (!this.enabled) return;
    targets.forEach((t, i) => {
      if (i >= this.ikPool.length) {
        const mesh = new THREE.Mesh(
          new THREE.SphereGeometry(0.03, 6, 6),
          new THREE.MeshBasicMaterial({ color: IK_TARGET_COLOR, wireframe: true })
        );
        this.group.add(mesh);
        this.ikPool.push(mesh);
      }
      const m = this.ikPool[i]!;
      m.position.copy(t);
      m.visible = true;
    });
    this.hideRest(this.ikPool, targets.length);
  }

  updateBoneAxes(boneNodes: THREE.Object3D[]): void {
    if (!this.enabled) return;
    boneNodes.forEach((node, i) => {
      if (i >= this.boneAxesPool.length) {
        const axes = new THREE.AxesHelper(BONE_AXIS_SIZE);
        this.group.add(axes);
        this.boneAxesPool.push(axes);
      }
      const axes = this.boneAxesPool[i]!;
      node.getWorldPosition(axes.position);
      node.getWorldQuaternion(axes.quaternion);
      axes.visible = true;
    });
    this.hideRest(this.boneAxesPool, boneNodes.length);
  }

  updateFrameStrip(info: {
    p1State: string;
    p2State: string;
    activeFrame: number;
    startup: number;
    active: number;
    recovery: number;
    advantage: number | null;
  }): void {
    if (!this.enabled) return;
    const adv =
      info.advantage === null
        ? "--"
        : info.advantage >= 0
          ? `+${info.advantage}`
          : `${info.advantage}`;
    this.strip.textContent =
      `P1:${info.p1State} | P2:${info.p2State} | frame ${info.activeFrame} ` +
      `[S:${info.startup} A:${info.active} R:${info.recovery}] | adv ${adv}`;
  }
}
