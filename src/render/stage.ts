// src/render/stage.ts
// Three.js scene bootstrap: cel-style lighting, GLSL dot-matrix floor,
// corner boundary pillars, atmospheric fog. Pure render setup, zero combat logic.

import * as THREE from "three";

export const STAGE_HALF_WIDTH = 8.0;
export const FLOOR_Y = 0.0;

export interface Stage {
  scene: THREE.Scene;
  floor: THREE.Mesh;
  pillars: THREE.Mesh[];
  floorMaterial: THREE.ShaderMaterial;
  pillarMaterials: THREE.MeshStandardMaterial[];
  /** 0..1 pressure glow per corner (P1 side, P2 side). */
  setCornerPressure(leftPressure: number, rightPressure: number): void;
}

const FLOOR_VERTEX = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorldPos;
  void main() {
    vUv = uv;
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPos.xyz;
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const FLOOR_FRAGMENT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorldPos;
  uniform vec3 uBaseColor;
  uniform vec3 uSmokeColor;
  uniform float uHalfWidth;
  uniform float uTime;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p *= 2.02;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec2 p = vWorldPos.xz * 0.28;
    float n1 = fbm(p + vec2(uTime * 0.04, -uTime * 0.02));
    float n2 = fbm(p * 1.6 - vec2(uTime * 0.03, uTime * 0.025));
    float smoke = mix(n1, n2, 0.5);

    float distFromCenter = length(vWorldPos.xz) / uHalfWidth;
    float radialFade = 1.0 - smoothstep(0.45, 1.15, distFromCenter);

    vec3 color = mix(uBaseColor, uSmokeColor, (0.35 + smoke * 0.65) * radialFade);
    gl_FragColor = vec4(color, 1.0);
  }
`;

function buildFloor(): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(STAGE_HALF_WIDTH * 2 + 4, 20, 1, 1);
  const mat = new THREE.ShaderMaterial({
    vertexShader: FLOOR_VERTEX,
    fragmentShader: FLOOR_FRAGMENT,
    uniforms: {
      uBaseColor: { value: new THREE.Color(0x1e2024) },
      uSmokeColor: { value: new THREE.Color(0x4a4e57) },
      uHalfWidth: { value: STAGE_HALF_WIDTH },
      uTime: { value: 0 },
    },
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = FLOOR_Y;
  mesh.receiveShadow = true;
  mesh.name = "Floor";
  return mesh;
}

function buildPillar(x: number): { mesh: THREE.Mesh; mat: THREE.MeshStandardMaterial } {
  const geo = new THREE.CylinderGeometry(0.22, 0.3, 6.5, 8);
  const mat = new THREE.MeshStandardMaterial({
    color: 0x111722,
    emissive: new THREE.Color(0x0a1b3a),
    emissiveIntensity: 0.6,
    roughness: 0.35,
    metalness: 0.6,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x, 3.25, -1.2);
  mesh.castShadow = true;
  return { mesh, mat };
}

export function createStage(): Stage {
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x05060a, 0.045);
  scene.background = new THREE.Color(0x05060a);

  // --- Cel lighting rig ------------------------------------------------
  const keyLight = new THREE.DirectionalLight(0xfff2e0, 2.2);
  keyLight.position.set(4, 7, 6);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.near = 1;
  keyLight.shadow.camera.far = 25;
  keyLight.shadow.camera.left = -10;
  keyLight.shadow.camera.right = 10;
  keyLight.shadow.camera.top = 10;
  keyLight.shadow.camera.bottom = -10;
  scene.add(keyLight);

  const fillLight = new THREE.DirectionalLight(0x6fa8ff, 0.6);
  fillLight.position.set(-5, 3, 4);
  scene.add(fillLight);

  const rimLight = new THREE.DirectionalLight(0xffffff, 1.4);
  rimLight.position.set(0, 4, -8);
  scene.add(rimLight);

  const ambient = new THREE.AmbientLight(0x30405a, 0.5);
  scene.add(ambient);

  // --- Floor & walls -----------------------------------------------------
  const floor = buildFloor();
  scene.add(floor);

  const leftPillarRig = buildPillar(-STAGE_HALF_WIDTH - 0.6);
  const rightPillarRig = buildPillar(STAGE_HALF_WIDTH + 0.6);
  scene.add(leftPillarRig.mesh, rightPillarRig.mesh);

  // Invisible hard corner walls (collision only, not rendered as solid).
  const wallGeo = new THREE.BoxGeometry(0.1, 6, 6);
  const wallMat = new THREE.MeshBasicMaterial({ visible: false });
  const leftWall = new THREE.Mesh(wallGeo, wallMat);
  leftWall.position.set(-STAGE_HALF_WIDTH, 3, 0);
  leftWall.name = "WallLeft";
  const rightWall = new THREE.Mesh(wallGeo, wallMat);
  rightWall.position.set(STAGE_HALF_WIDTH, 3, 0);
  rightWall.name = "WallRight";
  scene.add(leftWall, rightWall);

  const floorMaterial = floor.material as THREE.ShaderMaterial;

  return {
    scene,
    floor,
    pillars: [leftPillarRig.mesh, rightPillarRig.mesh],
    floorMaterial,
    pillarMaterials: [leftPillarRig.mat, rightPillarRig.mat],
    setCornerPressure(leftPressure: number, rightPressure: number) {
      leftPillarRig.mat.emissiveIntensity = 0.6 + leftPressure * 2.5;
      rightPillarRig.mat.emissiveIntensity = 0.6 + rightPressure * 2.5;
    },
  };
}

export function updateStage(stage: Stage, elapsed: number): void {
  stage.floorMaterial.uniforms.uTime.value = elapsed;
}
