// src/app/cameraDirector.ts
// Persistent single-canvas 3D camera director across all AppScreen states.
// Zero per-frame allocations: reuses module-scoped scratch vectors.

import * as THREE from "three";
import type { AppScreen } from "./types.ts";

const s_targetPos = new THREE.Vector3();
const s_targetLook = new THREE.Vector3();
const s_currentLook = new THREE.Vector3(0, 1.1, 0);

export class CameraDirector {
  private screen: AppScreen = "TITLE";
  private elapsed = 0;
  private winnerX = 0;

  setScreen(screen: AppScreen): void {
    this.screen = screen;
  }

  setWinnerX(x: number): void {
    this.winnerX = x;
  }

  /**
   * Smoothly damps camera position, lookAt, FOV, and roll for non-match screens.
   * Returns false during IN_MATCH so CombatCamera retains full control.
   */
  update(camera: THREE.PerspectiveCamera, dt: number): boolean {
    if (this.screen === "IN_MATCH") return false;

    this.elapsed += dt;
    const damp = 1 - Math.exp(-dt * 6.5);
    let targetFov = 42;
    let targetRoll = 0;

    switch (this.screen) {
      case "TITLE": {
        const angle = this.elapsed * 0.22;
        s_targetPos.set(Math.sin(angle) * 5.6, 1.35, Math.cos(angle) * 5.6);
        s_targetLook.set(0, 1.15, 0);
        targetFov = 40;
        break;
      }
      case "MAIN_MENU": {
        // Shift camera left so fighters frame cleanly in the right 66% viewport.
        s_targetPos.set(-1.35 + Math.sin(this.elapsed * 0.35) * 0.15, 1.45, 6.2);
        s_targetLook.set(-0.9, 1.1, 0);
        targetFov = 42;
        break;
      }
      case "LOBBY": {
        s_targetPos.set(Math.sin(this.elapsed * 0.18) * 0.4, 2.35, 7.6);
        s_targetLook.set(0, 1.0, 0);
        targetFov = 44;
        break;
      }
      case "CHAR_SELECT":
      case "MOVE_FORGE": {
        // Twin pedestal framing (P1 at x=-1.6, P2 at x=+1.6), center 48% clear.
        s_targetPos.set(0, 1.32, 5.25);
        s_targetLook.set(0, 1.12, 0);
        targetFov = 38;
        break;
      }
      case "VS_SPLASH": {
        const sweep = Math.sin(this.elapsed * 3.2) * 0.35;
        s_targetPos.set(sweep, 1.28, 4.1);
        s_targetLook.set(0, 1.15, 0);
        targetFov = 34;
        targetRoll = -0.09;
        break;
      }
      case "POST_MATCH": {
        const angle = this.elapsed * 0.35;
        s_targetPos.set(
          this.winnerX + Math.sin(angle) * 3.6,
          1.15,
          Math.cos(angle) * 3.6
        );
        s_targetLook.set(this.winnerX, 1.15, 0);
        targetFov = 36;
        break;
      }
    }

    camera.position.lerp(s_targetPos, damp);
    s_currentLook.lerp(s_targetLook, damp);
    camera.lookAt(s_currentLook);

    if (Math.abs(camera.fov - targetFov) > 0.05) {
      camera.fov = THREE.MathUtils.lerp(camera.fov, targetFov, damp);
      camera.updateProjectionMatrix();
    }
    camera.rotation.z = THREE.MathUtils.lerp(camera.rotation.z, targetRoll, damp);
    return true;
  }
}
