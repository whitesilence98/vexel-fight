// src/render/camera.ts
// Dynamic 2.5D framing camera: tracks fighter midpoint, zooms on separation,
// directional spring shake on hit, Dutch-angle cut on Counter-Hit/Dust, flash
// invert, and slow-motion orbit on KO.

import * as THREE from "three";
import { springDampVec3 } from "../core/math.ts";

const BASE_Z = 6.5;
const MIN_Z = 4.5;
const MAX_Z = 9.5;
const BASE_Y = 1.3;

export class FightCamera {
  readonly camera: THREE.PerspectiveCamera;

  private shakePos = new THREE.Vector3();
  private shakeVel = new THREE.Vector3();
  private shakeTarget = new THREE.Vector3();
  private shakeTimer = 0;

  private dutchAngle = 0;
  private dutchTimer = 0;

  private koOrbitActive = false;
  private koOrbitAngle = 0;
  private koOrbitCenter = new THREE.Vector3();

  flashInvert = false;
  private flashTimer = 0;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(42, aspect, 0.1, 60);
    this.camera.position.set(0, BASE_Y, BASE_Z);
  }

  setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  triggerHitShake(intensity: number): void {
    this.shakeTarget.set((Math.random() - 0.5) * intensity, (Math.random() - 0.5) * intensity * 0.6, 0);
    this.shakeTimer = 8;
  }

  triggerDutchCut(): void {
    this.dutchAngle = (Math.random() > 0.5 ? 1 : -1) * 0.12;
    this.dutchTimer = 14;
  }

  triggerCounterFlash(): void {
    this.flashInvert = true;
    this.flashTimer = 6;
  }

  triggerKOOrbit(center: THREE.Vector3): void {
    this.koOrbitActive = true;
    this.koOrbitAngle = 0;
    this.koOrbitCenter.copy(center);
  }

  resetKOOrbit(): void {
    this.koOrbitActive = false;
  }

  /** dt here is real (unscaled) seconds for smooth camera motion even during slow-mo KO. */
  update(p1x: number, p2x: number, p1y: number, p2y: number, dt: number): void {
    if (this.koOrbitActive) {
      this.koOrbitAngle += dt * 0.9;
      const yaw = Math.sin(Math.min(this.koOrbitAngle, Math.PI * 0.5)) * 0.55;
      const radius = 4.4;
      this.camera.position.set(
        this.koOrbitCenter.x + Math.sin(yaw) * radius,
        this.koOrbitCenter.y + 1.1,
        this.koOrbitCenter.z + Math.cos(yaw) * radius
      );
      this.camera.lookAt(this.koOrbitCenter);
      return;
    }

    const midX = (p1x + p2x) * 0.5;
    const midY = BASE_Y + Math.max(p1y, p2y) * 0.3;
    const separation = Math.abs(p1x - p2x);
    const targetZ = THREE.MathUtils.clamp(BASE_Z + separation * 0.35, MIN_Z, MAX_Z);

    springDampVec3(this.shakePos, this.shakeVel, this.shakeTarget, 220, 18, dt);
    if (this.shakeTimer > 0) {
      this.shakeTimer--;
      if (this.shakeTimer === 0) this.shakeTarget.set(0, 0, 0);
    }

    this.camera.position.x = midX + this.shakePos.x;
    this.camera.position.y = midY + this.shakePos.y;
    this.camera.position.z = THREE.MathUtils.lerp(this.camera.position.z, targetZ, 1 - Math.pow(0.001, dt));

    this.camera.lookAt(midX, midY - 0.2, 0);

    if (this.dutchTimer > 0) {
      this.dutchTimer--;
      const t = this.dutchTimer / 14;
      this.camera.rotation.z = this.dutchAngle * t;
    } else {
      this.camera.rotation.z = 0;
    }

    if (this.flashTimer > 0) {
      this.flashTimer--;
      if (this.flashTimer === 0) this.flashInvert = false;
    }
  }
}
