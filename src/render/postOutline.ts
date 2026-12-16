// src/render/postOutline.ts
// Dual-channel post-process silhouette outline for P1 (R) and P2 (G) fighters.
// Uses cached per-material MeshBasicMaterial clones for exact SkinnedMesh
// deformation and alpha-cutout hair/eyelashes without custom skinning GLSL.
// Zero per-frame allocations; preserves MToon sRGB & tone-mapping parity.

import * as THREE from "three";

export type FighterSlot = "p1" | "p2";

export type OutlinePreset =
  | "default"
  | "dust"
  | "counter"
  | "romanCancel"
  | "burst"
  | "armor"
  | "ko";

export interface OutlineStyle {
  color: THREE.ColorRepresentation;
  thickness: number;
  opacity: number;
  glow: number;
}

interface InternalStyle {
  color: THREE.Color;
  thickness: number;
  opacity: number;
  glow: number;
}

interface SlotState {
  root: THREE.Object3D | null;
  meshes: THREE.Mesh[];
  originalMaterials: (THREE.Material | THREE.Material[])[];
  maskMaterials: (THREE.Material | THREE.Material[])[];
  ownedMaskMaterials: THREE.Material[];
  base: InternalStyle;
  current: InternalStyle;
  flash: InternalStyle;
  flashTimer: number;
  flashDuration: number;
  pulseSpeed: number;
}

const P1_MASK_COLOR = 0xff0000;
const P2_MASK_COLOR = 0x00ff00;

const DEFAULT_STYLES: Record<FighterSlot, OutlineStyle> = {
  p1: { color: 0x38bdf8, thickness: 2.0, opacity: 0.65, glow: 0.0 },
  p2: { color: 0xfb7185, thickness: 2.0, opacity: 0.65, glow: 0.0 },
};

const PRESET_STYLES: Record<Exclude<OutlinePreset, "default">, { style: OutlineStyle; duration: number; pulse: number }> = {
  dust: {
    style: { color: 0xff8c00, thickness: 3.5, opacity: 0.95, glow: 0.85 },
    duration: 0.45,
    pulse: 0,
  },
  counter: {
    style: { color: 0xffe680, thickness: 4.5, opacity: 1.0, glow: 0.9 },
    duration: 0.35,
    pulse: 0,
  },
  romanCancel: {
    style: { color: 0xff2e93, thickness: 5.0, opacity: 1.0, glow: 1.0 },
    duration: 0.7,
    pulse: 14.0,
  },
  burst: {
    style: { color: 0x7df9ff, thickness: 6.0, opacity: 1.0, glow: 1.0 },
    duration: 0.65,
    pulse: 10.0,
  },
  armor: {
    style: { color: 0xf59e0b, thickness: 3.0, opacity: 0.9, glow: 0.5 },
    duration: 0.4,
    pulse: 6.0,
  },
  ko: {
    style: { color: 0xffffff, thickness: 5.0, opacity: 1.0, glow: 1.0 },
    duration: 1.2,
    pulse: 4.0,
  },
};

const COMPOSITE_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const COMPOSITE_FRAG = /* glsl */ `
  precision highp float;

  uniform sampler2D tScene;
  uniform sampler2D tMask;
  uniform vec2 uTexelSize;

  uniform vec3 uP1Color;
  uniform float uP1Thickness;
  uniform float uP1Opacity;
  uniform float uP1Glow;

  uniform vec3 uP2Color;
  uniform float uP2Thickness;
  uniform float uP2Opacity;
  uniform float uP2Glow;

  varying vec2 vUv;

  const int DIRS = 16;
  const float TWO_PI = 6.28318530718;

  void main() {
    vec4 baseColor = texture2D(tScene, vUv);
    vec2 centerMask = texture2D(tMask, vUv).rg;

    float p1MaxInner = 0.0;
    float p1OuterSum = 0.0;
    float p2MaxInner = 0.0;
    float p2OuterSum = 0.0;

    for (int i = 0; i < DIRS; i++) {
      float angle = (float(i) / float(DIRS)) * TWO_PI;
      vec2 dir = vec2(cos(angle), sin(angle));

      if (uP1Opacity > 0.001 && centerMask.r < 0.5) {
        vec2 off1 = dir * uP1Thickness * uTexelSize;
        p1MaxInner = max(p1MaxInner, texture2D(tMask, vUv + off1).r);
        if (uP1Glow > 0.001) {
          vec2 off1Glow = dir * (uP1Thickness * 2.2) * uTexelSize;
          p1OuterSum += texture2D(tMask, vUv + off1Glow).r;
        }
      }

      if (uP2Opacity > 0.001 && centerMask.g < 0.5) {
        vec2 off2 = dir * uP2Thickness * uTexelSize;
        p2MaxInner = max(p2MaxInner, texture2D(tMask, vUv + off2).g);
        if (uP2Glow > 0.001) {
          vec2 off2Glow = dir * (uP2Thickness * 2.2) * uTexelSize;
          p2OuterSum += texture2D(tMask, vUv + off2Glow).g;
        }
      }
    }

    vec3 outRgb = baseColor.rgb;

    // Exterior-only rule: only apply where centerMask < 0.5 and neighbor > 0.5.
    if (centerMask.r < 0.5) {
      float edge1 = smoothstep(0.45, 0.55, p1MaxInner) * uP1Opacity;
      float glow1 = (p1OuterSum / float(DIRS)) * uP1Glow * uP1Opacity * 0.65;
      outRgb = mix(outRgb, uP1Color, clamp(edge1, 0.0, 1.0));
      outRgb += uP1Color * glow1;
    }

    if (centerMask.g < 0.5) {
      float edge2 = smoothstep(0.45, 0.55, p2MaxInner) * uP2Opacity;
      float glow2 = (p2OuterSum / float(DIRS)) * uP2Glow * uP2Opacity * 0.65;
      outRgb = mix(outRgb, uP2Color, clamp(edge2, 0.0, 1.0));
      outRgb += uP2Color * glow2;
    }

    gl_FragColor = vec4(outRgb, baseColor.a);

    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function createInternalStyle(s: OutlineStyle): InternalStyle {
  return {
    color: new THREE.Color(s.color),
    thickness: s.thickness,
    opacity: s.opacity,
    glow: s.glow,
  };
}

function copyInternalStyle(dst: InternalStyle, src: InternalStyle): void {
  dst.color.copy(src.color);
  dst.thickness = src.thickness;
  dst.opacity = src.opacity;
  dst.glow = src.glow;
}

function createMaskMaterialFor(
  orig: THREE.Material,
  solidHex: number,
  ownedOut: THREE.Material[]
): THREE.Material {
  // Skip purely transparent overlays (e.g. eye highlights, VFX quads) by making them invisible in mask pass.
  if (orig.transparent && orig.alphaTest === 0) {
    const invisible = new THREE.MeshBasicMaterial({
      colorWrite: false,
      depthWrite: false,
    });
    ownedOut.push(invisible);
    return invisible;
  }

  const map = "map" in orig && orig.map instanceof THREE.Texture ? orig.map : null;
  const maskMat = new THREE.MeshBasicMaterial({
    color: solidHex,
    map: map && orig.alphaTest > 0 ? map : null,
    alphaTest: orig.alphaTest,
    side: orig.side,
    toneMapped: false,
  });

  // Preserve map alpha for alphaTest cutouts while keeping RGB flat solid (#ff0000 / #00ff00).
  if (maskMat.map) {
    maskMat.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <map_fragment>",
        `#ifdef USE_MAP
          vec4 sampledDiffuseColor = texture2D( map, vMapUv );
          diffuseColor.a *= sampledDiffuseColor.a;
        #endif`
      );
    };
    maskMat.customProgramCacheKey = () => `post-outline-mask-${solidHex}`;
  }

  ownedOut.push(maskMat);
  return maskMat;
}

export class PostOutlineRenderer {
  enabled = true;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly sceneRT: THREE.WebGLRenderTarget;
  private readonly maskRT: THREE.WebGLRenderTarget;
  private readonly compScene: THREE.Scene;
  private readonly compCamera: THREE.OrthographicCamera;
  private readonly compMat: THREE.ShaderMaterial;
  private readonly compMesh: THREE.Mesh;

  private readonly slots: Record<FighterSlot, SlotState>;
  private readonly clearColorScratch = new THREE.Color();
  private readonly hiddenChildren: THREE.Object3D[] = [];
  private elapsed = 0;
  private pixelRatio = 1;

  constructor(
    renderer: THREE.WebGLRenderer,
    width: number,
    height: number,
    pixelRatio = 1
  ) {
    this.renderer = renderer;
    this.pixelRatio = pixelRatio;

    const rtW = Math.max(1, Math.floor(width * pixelRatio));
    const rtH = Math.max(1, Math.floor(height * pixelRatio));

    this.sceneRT = new THREE.WebGLRenderTarget(rtW, rtH, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
    });

    this.maskRT = new THREE.WebGLRenderTarget(rtW, rtH, {
      type: THREE.UnsignedByteType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
    });

    const p1Base = createInternalStyle(DEFAULT_STYLES.p1);
    const p2Base = createInternalStyle(DEFAULT_STYLES.p2);

    this.slots = {
      p1: {
        root: null,
        meshes: [],
        originalMaterials: [],
        maskMaterials: [],
        ownedMaskMaterials: [],
        base: p1Base,
        current: createInternalStyle(DEFAULT_STYLES.p1),
        flash: createInternalStyle(DEFAULT_STYLES.p1),
        flashTimer: 0,
        flashDuration: 0,
        pulseSpeed: 0,
      },
      p2: {
        root: null,
        meshes: [],
        originalMaterials: [],
        maskMaterials: [],
        ownedMaskMaterials: [],
        base: p2Base,
        current: createInternalStyle(DEFAULT_STYLES.p2),
        flash: createInternalStyle(DEFAULT_STYLES.p2),
        flashTimer: 0,
        flashDuration: 0,
        pulseSpeed: 0,
      },
    };

    // Fullscreen triangle covering NDC [-1, 1] x [-1, 1] with UVs [0, 1].
    const triGeo = new THREE.BufferGeometry();
    triGeo.setAttribute(
      "position",
      new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)
    );
    triGeo.setAttribute(
      "uv",
      new THREE.BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2)
    );

    this.compMat = new THREE.ShaderMaterial({
      vertexShader: COMPOSITE_VERT,
      fragmentShader: COMPOSITE_FRAG,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tScene: { value: this.sceneRT.texture },
        tMask: { value: this.maskRT.texture },
        uTexelSize: { value: new THREE.Vector2(1 / rtW, 1 / rtH) },
        uP1Color: { value: this.slots.p1.current.color },
        uP1Thickness: { value: this.slots.p1.current.thickness * pixelRatio },
        uP1Opacity: { value: this.slots.p1.current.opacity },
        uP1Glow: { value: this.slots.p1.current.glow },
        uP2Color: { value: this.slots.p2.current.color },
        uP2Thickness: { value: this.slots.p2.current.thickness * pixelRatio },
        uP2Opacity: { value: this.slots.p2.current.opacity },
        uP2Glow: { value: this.slots.p2.current.glow },
      },
    });

    this.compMesh = new THREE.Mesh(triGeo, this.compMat);
    this.compMesh.frustumCulled = false;

    this.compScene = new THREE.Scene();
    this.compScene.add(this.compMesh);
    this.compCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  }

  /** Caches fighter meshes and builds reusable flat-color mask materials; disposes previous slot materials. */
  registerFighter(slot: FighterSlot, root: THREE.Object3D): void {
    const state = this.slots[slot];
    for (const m of state.ownedMaskMaterials) m.dispose();
    state.ownedMaskMaterials.length = 0;
    state.meshes.length = 0;
    state.originalMaterials.length = 0;
    state.maskMaterials.length = 0;
    state.root = root;

    const solidHex = slot === "p1" ? P1_MASK_COLOR : P2_MASK_COLOR;

    root.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh) return;
      const mesh = obj as THREE.Mesh;
      const orig = mesh.material;
      if (!orig) return;

      state.meshes.push(mesh);
      state.originalMaterials.push(orig);

      if (Array.isArray(orig)) {
        state.maskMaterials.push(
          orig.map((m) => createMaskMaterialFor(m, solidHex, state.ownedMaskMaterials))
        );
      } else {
        state.maskMaterials.push(
          createMaskMaterialFor(orig, solidHex, state.ownedMaskMaterials)
        );
      }
    });
  }

  setStyle(slot: FighterSlot, style: OutlineStyle): void {
    const state = this.slots[slot];
    state.base.color.set(style.color);
    state.base.thickness = style.thickness;
    state.base.opacity = style.opacity;
    state.base.glow = style.glow;
    if (state.flashTimer <= 0) {
      copyInternalStyle(state.current, state.base);
      this.syncSlotUniforms(slot);
    }
  }

  triggerPreset(slot: FighterSlot, preset: OutlinePreset, durationSec?: number): void {
    const state = this.slots[slot];
    if (preset === "default") {
      state.flashTimer = 0;
      state.flashDuration = 0;
      state.pulseSpeed = 0;
      copyInternalStyle(state.current, state.base);
      this.syncSlotUniforms(slot);
      return;
    }

    const cfg = PRESET_STYLES[preset];
    state.flash.color.set(cfg.style.color);
    state.flash.thickness = cfg.style.thickness;
    state.flash.opacity = cfg.style.opacity;
    state.flash.glow = cfg.style.glow;
    state.flashDuration = durationSec ?? cfg.duration;
    state.flashTimer = state.flashDuration;
    state.pulseSpeed = cfg.pulse;
    copyInternalStyle(state.current, state.flash);
    this.syncSlotUniforms(slot);
  }

  update(dt: number): void {
    this.elapsed += dt;
    this.updateSlot("p1", dt);
    this.updateSlot("p2", dt);
  }

  private updateSlot(slot: FighterSlot, dt: number): void {
    const state = this.slots[slot];
    if (state.flashTimer <= 0) return;

    state.flashTimer = Math.max(0, state.flashTimer - dt);
    const t = state.flashDuration > 0 ? state.flashTimer / state.flashDuration : 0;
    // Ease-out decay back to base style.
    const weight = t * t;
    const pulse = state.pulseSpeed > 0 ? 0.85 + 0.15 * Math.sin(this.elapsed * state.pulseSpeed) : 1.0;

    state.current.color.copy(state.base.color).lerp(state.flash.color, weight);
    state.current.thickness =
      THREE.MathUtils.lerp(state.base.thickness, state.flash.thickness, weight) * pulse;
    state.current.opacity = THREE.MathUtils.lerp(state.base.opacity, state.flash.opacity, weight);
    state.current.glow = THREE.MathUtils.lerp(state.base.glow, state.flash.glow, weight) * pulse;

    this.syncSlotUniforms(slot);
  }

  private syncSlotUniforms(slot: FighterSlot): void {
    const cur = this.slots[slot].current;
    const u = this.compMat.uniforms;
    if (slot === "p1") {
      u.uP1Thickness.value = cur.thickness * this.pixelRatio;
      u.uP1Opacity.value = cur.opacity;
      u.uP1Glow.value = cur.glow;
    } else {
      u.uP2Thickness.value = cur.thickness * this.pixelRatio;
      u.uP2Opacity.value = cur.opacity;
      u.uP2Glow.value = cur.glow;
    }
  }

  resize(width: number, height: number, pixelRatio: number): void {
    this.pixelRatio = pixelRatio;
    const rtW = Math.max(1, Math.floor(width * pixelRatio));
    const rtH = Math.max(1, Math.floor(height * pixelRatio));
    this.sceneRT.setSize(rtW, rtH);
    this.maskRT.setSize(rtW, rtH);
    (this.compMat.uniforms.uTexelSize.value as THREE.Vector2).set(1 / rtW, 1 / rtH);
    this.syncSlotUniforms("p1");
    this.syncSlotUniforms("p2");
  }

  render(scene: THREE.Scene, camera: THREE.Camera): void {
    if (!this.enabled) {
      this.renderer.setRenderTarget(null);
      this.renderer.render(scene, camera);
      return;
    }

    // 1. Main scene pass -> sceneRT (linear HDR HalfFloat, untouched MToon shading).
    this.renderer.setRenderTarget(this.sceneRT);
    this.renderer.render(scene, camera);

    // 2. Dual-channel fighter silhouette mask pass -> maskRT (R = P1, G = P2).
    const prevBg = scene.background;
    const prevFog = scene.fog;
    this.renderer.getClearColor(this.clearColorScratch);
    const prevClearAlpha = this.renderer.getClearAlpha();

    scene.background = null;
    scene.fog = null;

    const p1Root = this.slots.p1.root;
    const p2Root = this.slots.p2.root;
    this.hiddenChildren.length = 0;

    for (let i = 0; i < scene.children.length; i++) {
      const child = scene.children[i]!;
      if (child !== p1Root && child !== p2Root && child.visible) {
        child.visible = false;
        this.hiddenChildren.push(child);
      }
    }

    this.swapToMaskMaterials("p1");
    this.swapToMaskMaterials("p2");

    this.renderer.setRenderTarget(this.maskRT);
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.clear(true, true, false);
    this.renderer.render(scene, camera);

    // Restore original materials and scene state immediately.
    this.restoreOriginalMaterials("p1");
    this.restoreOriginalMaterials("p2");

    for (let i = 0; i < this.hiddenChildren.length; i++) {
      this.hiddenChildren[i]!.visible = true;
    }
    this.hiddenChildren.length = 0;

    scene.background = prevBg;
    scene.fog = prevFog;
    this.renderer.setClearColor(this.clearColorScratch, prevClearAlpha);

    // 3. Composite pass -> screen (applies exterior-only dilation + glow + tone-mapping + sRGB).
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.compScene, this.compCamera);
  }

  private swapToMaskMaterials(slot: FighterSlot): void {
    const state = this.slots[slot];
    for (let i = 0; i < state.meshes.length; i++) {
      state.meshes[i]!.material = state.maskMaterials[i]!;
    }
  }

  private restoreOriginalMaterials(slot: FighterSlot): void {
    const state = this.slots[slot];
    for (let i = 0; i < state.meshes.length; i++) {
      state.meshes[i]!.material = state.originalMaterials[i]!;
    }
  }

  dispose(): void {
    for (const slot of ["p1", "p2"] as const) {
      for (const m of this.slots[slot].ownedMaskMaterials) m.dispose();
      this.slots[slot].ownedMaskMaterials.length = 0;
    }
    this.sceneRT.dispose();
    this.maskRT.dispose();
    this.compMesh.geometry.dispose();
    this.compMat.dispose();
  }
}
