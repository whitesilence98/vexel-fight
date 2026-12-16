// src/render/vfx.ts
// Procedural VFX: limb smear ribbons (vertex-buffered triangle strips),
// impact cross-star flashes, velocity sparks, dust footstep rings, Roman
// Cancel distortion sphere, Burst wave ring. All geometry built at runtime,
// zero textures.

import * as THREE from "three";

const SMEAR_TRAIL_LENGTH = 6;

export interface SmearRibbon {
  mesh: THREE.Mesh;
  geometry: THREE.BufferGeometry;
  positions: Float32Array;
  history: THREE.Vector3[];
  active: boolean;
  life: number;
}

function createSmearRibbon(colorHex: number): SmearRibbon {
  const positions = new Float32Array(SMEAR_TRAIL_LENGTH * 2 * 3);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const indices: number[] = [];
  for (let i = 0; i < SMEAR_TRAIL_LENGTH - 1; i++) {
    const a = i * 2;
    indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  geometry.setIndex(indices);
  const material = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.85,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  const history: THREE.Vector3[] = [];
  for (let i = 0; i < SMEAR_TRAIL_LENGTH; i++) history.push(new THREE.Vector3());
  return { mesh, geometry, positions, history, active: false, life: 0 };
}

function colorForButton(btn: "P" | "K" | "S" | "HS" | "D"): number {
  switch (btn) {
    case "P":
    case "K":
      return 0x5ad8ff;
    case "S":
    case "HS":
      return 0xff4d4d;
    case "D":
      return 0xff9a2e;
  }
}

const s_perp = new THREE.Vector3();
const s_camDir = new THREE.Vector3();

export class VFXSystem {
  readonly group: THREE.Group;
  private smears: SmearRibbon[] = [];
  private flashes: { mesh: THREE.Mesh; life: number; maxLife: number }[] = [];
  private sparks: { points: THREE.Points; velocities: THREE.Vector3[]; life: number }[] = [];
  private rings: { mesh: THREE.Mesh; life: number; maxLife: number; maxScale: number }[] = [];

  constructor(scene: THREE.Scene) {
    this.group = new THREE.Group();
    scene.add(this.group);
  }

  private getFreeSmear(colorHex: number): SmearRibbon {
    for (const s of this.smears) {
      if (!s.active) {
        (s.mesh.material as THREE.MeshBasicMaterial).color.setHex(colorHex);
        return s;
      }
    }
    const s = createSmearRibbon(colorHex);
    this.group.add(s.mesh);
    this.smears.push(s);
    return s;
  }

  /** Call every tick a strike limb is active, feeding the live world-space hand/foot position. */
  updateLimbSmear(key: string, worldPos: THREE.Vector3, button: "P" | "K" | "S" | "HS" | "D"): void {
    let ribbon = this.activeByKey.get(key);
    if (!ribbon) {
      ribbon = this.getFreeSmear(colorForButton(button));
      ribbon.active = true;
      ribbon.life = 6;
      for (const h of ribbon.history) h.copy(worldPos);
      this.activeByKey.set(key, ribbon);
    }
    for (let i = ribbon.history.length - 1; i > 0; i--) ribbon.history[i]!.copy(ribbon.history[i - 1]!);
    ribbon.history[0]!.copy(worldPos);
    ribbon.life = 6;
    this.writeRibbonGeometry(ribbon);
  }

  private activeByKey = new Map<string, SmearRibbon>();

  private writeRibbonGeometry(ribbon: SmearRibbon): void {
    s_camDir.set(0, 0, 1);
    for (let i = 0; i < ribbon.history.length; i++) {
      const p = ribbon.history[i]!;
      const width = 0.06 * (1 - i / ribbon.history.length);
      s_perp.set(0, width, 0);
      const idx = i * 6;
      ribbon.positions[idx] = p.x - s_perp.x;
      ribbon.positions[idx + 1] = p.y - s_perp.y;
      ribbon.positions[idx + 2] = p.z - s_perp.z;
      ribbon.positions[idx + 3] = p.x + s_perp.x;
      ribbon.positions[idx + 4] = p.y + s_perp.y;
      ribbon.positions[idx + 5] = p.z + s_perp.z;
    }
    const attr = ribbon.geometry.getAttribute("position") as THREE.BufferAttribute;
    attr.needsUpdate = true;
  }

  /** Call once per tick, stops fading smears that are no longer being fed (key not updated this tick). */
  decaySmears(activeKeysThisTick: Set<string>): void {
    for (const [key, ribbon] of this.activeByKey) {
      if (!activeKeysThisTick.has(key)) {
        ribbon.life -= 1;
        if (ribbon.life <= 0) {
          ribbon.active = false;
          this.activeByKey.delete(key);
          (ribbon.mesh.material as THREE.MeshBasicMaterial).opacity = 0;
        }
      }
    }
    for (const ribbon of this.activeByKey.values()) {
      (ribbon.mesh.material as THREE.MeshBasicMaterial).opacity = Math.min(1, ribbon.life / 6) * 0.85;
    }
  }

  /** Anime cross-star impact flash at a world position. */
  spawnImpactStar(pos: THREE.Vector3, colorHex: number, scale = 1): void {
    const shape = new THREE.Shape();
    const spikes = 4;
    const outer = 0.3 * scale;
    const inner = 0.08 * scale;
    for (let i = 0; i < spikes * 2; i++) {
      const r = i % 2 === 0 ? outer : inner;
      const a = (i / (spikes * 2)) * Math.PI * 2;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      if (i === 0) shape.moveTo(x, y);
      else shape.lineTo(x, y);
    }
    shape.closePath();
    const geo = new THREE.ShapeGeometry(shape);
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 1,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(pos);
    mesh.rotation.z = Math.random() * Math.PI;
    this.group.add(mesh);
    this.flashes.push({ mesh, life: 10, maxLife: 10 });
  }

  /** Directional velocity sparks burst from a point. */
  spawnSparks(pos: THREE.Vector3, dirX: number, colorHex: number, count = 10): void {
    const geo = new THREE.BufferGeometry();
    const positions = new Float32Array(count * 3);
    const velocities: THREE.Vector3[] = [];
    for (let i = 0; i < count; i++) {
      positions[i * 3] = pos.x;
      positions[i * 3 + 1] = pos.y;
      positions[i * 3 + 2] = pos.z;
      const spread = (Math.random() - 0.5) * 0.6;
      velocities.push(new THREE.Vector3(dirX * (0.1 + Math.random() * 0.15), spread * 0.5 + 0.05, (Math.random() - 0.5) * 0.1));
    }
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({ color: colorHex, size: 0.045, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false });
    const points = new THREE.Points(geo, mat);
    this.group.add(points);
    this.sparks.push({ points, velocities, life: 18 });
  }

  /** Dust ring at feet on footstep/landing. */
  spawnDustRing(pos: THREE.Vector3): void {
    const geo = new THREE.RingGeometry(0.05, 0.1, 16);
    const mat = new THREE.MeshBasicMaterial({ color: 0xaaaaaa, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(pos);
    mesh.position.y += 0.01;
    mesh.rotation.x = -Math.PI / 2;
    this.group.add(mesh);
    this.rings.push({ mesh, life: 16, maxLife: 16, maxScale: 2.2 });
  }

  /** Expanding Roman Cancel distortion sphere (wireframe, additive cyan). */
  spawnRomanCancelSphere(pos: THREE.Vector3): void {
    const geo = new THREE.IcosahedronGeometry(0.2, 2);
    const mat = new THREE.MeshBasicMaterial({ color: 0x49e0ff, wireframe: true, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(pos);
    this.group.add(mesh);
    this.rings.push({ mesh, life: 30, maxLife: 30, maxScale: 8 });
  }

  /** Burst wave ring: expanding orange/white torus. */
  spawnBurstRing(pos: THREE.Vector3): void {
    const geo = new THREE.RingGeometry(0.15, 0.25, 32);
    const mat = new THREE.MeshBasicMaterial({ color: 0xfff2c2, transparent: true, opacity: 1, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(pos);
    this.group.add(mesh);
    this.rings.push({ mesh, life: 24, maxLife: 24, maxScale: 10 });
  }

  /** Advance all transient VFX; call once per render frame (not sim tick) with real dt-derived frame count. */
  update(): void {
    this.flashes = this.flashes.filter((f) => {
      f.life--;
      const t = f.life / f.maxLife;
      (f.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, t);
      f.mesh.scale.setScalar(1 + (1 - t) * 1.5);
      if (f.life <= 0) {
        this.group.remove(f.mesh);
        f.mesh.geometry.dispose();
        (f.mesh.material as THREE.Material).dispose();
        return false;
      }
      return true;
    });

    this.sparks = this.sparks.filter((s) => {
      s.life--;
      const attr = s.points.geometry.getAttribute("position") as THREE.BufferAttribute;
      for (let i = 0; i < s.velocities.length; i++) {
        const v = s.velocities[i]!;
        v.y -= 0.01;
        attr.array[i * 3] += v.x;
        attr.array[i * 3 + 1] += v.y;
        attr.array[i * 3 + 2] += v.z;
      }
      attr.needsUpdate = true;
      (s.points.material as THREE.PointsMaterial).opacity = Math.max(0, s.life / 18);
      if (s.life <= 0) {
        this.group.remove(s.points);
        s.points.geometry.dispose();
        (s.points.material as THREE.Material).dispose();
        return false;
      }
      return true;
    });

    this.rings = this.rings.filter((r) => {
      r.life--;
      const t = 1 - r.life / r.maxLife;
      const scale = 0.3 + t * r.maxScale;
      r.mesh.scale.setScalar(scale);
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - t);
      if (r.life <= 0) {
        this.group.remove(r.mesh);
        r.mesh.geometry.dispose();
        (r.mesh.material as THREE.Material).dispose();
        return false;
      }
      return true;
    });
  }
}
