// src/rig/vrmNormalizer.ts
// VRM 0.x / 1.0 loader + bone mapper + fallback procedural mannequin.
// Both real VRM avatars and the fallback mannequin are wrapped behind the
// `NormalizedRig` interface so every downstream system is avatar-agnostic.

import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import {
  VRMLoaderPlugin,
  VRMUtils,
  type VRM,
  type VRMHumanBoneName,
  type VRMExpressionPresetName,
} from "@pixiv/three-vrm";
import type {
  BoneRest,
  ExpressionName,
  HumanBoneName,
  NormalizedRig,
  SegmentLengths,
} from "../core/types.ts";

/** All humanoid bones we require/optionally use (names match VRMHumanBoneName 1:1). */
const BONE_NAMES: HumanBoneName[] = [
  "hips",
  "spine",
  "chest",
  "upperChest",
  "neck",
  "head",
  "leftShoulder",
  "rightShoulder",
  "leftUpperArm",
  "rightUpperArm",
  "leftLowerArm",
  "rightLowerArm",
  "leftHand",
  "rightHand",
  "leftUpperLeg",
  "rightUpperLeg",
  "leftLowerLeg",
  "rightLowerLeg",
  "leftFoot",
  "rightFoot",
];

// Map our normalized expression set onto VRM expression preset names.
// Any name not present in a given avatar safely no-ops (checked via getExpression).
const EXPRESSION_MAP: Record<ExpressionName, VRMExpressionPresetName> = {
  happy: "happy",
  angry: "angry",
  sad: "sad",
  relaxed: "relaxed",
  surprised: "surprised",
  blink: "blink",
};

function computeSegmentLengths(
  bones: Partial<Record<HumanBoneName, BoneRest>>
): SegmentLengths {
  const wp = (b?: BoneRest): THREE.Vector3 | null => {
    if (!b) return null;
    const v = new THREE.Vector3();
    b.node.getWorldPosition(v);
    return v;
  };

  const dist = (a: THREE.Vector3 | null, b: THREE.Vector3 | null, fallback: number) =>
    a && b ? a.distanceTo(b) : fallback;

  const rUpperArm = wp(bones.rightUpperArm);
  const rLowerArm = wp(bones.rightLowerArm);
  const rHand = wp(bones.rightHand);
  const rUpperLeg = wp(bones.rightUpperLeg);
  const rLowerLeg = wp(bones.rightLowerLeg);
  const rFoot = wp(bones.rightFoot);
  const hips = wp(bones.hips);

  return {
    upperArmLen: dist(rUpperArm, rLowerArm, 0.28),
    lowerArmLen: dist(rLowerArm, rHand, 0.26),
    upperLegLen: dist(rUpperLeg, rLowerLeg, 0.44),
    lowerLegLen: dist(rLowerLeg, rFoot, 0.42),
    hipHeight: hips ? hips.y : 0.88,
  };
}

class RigImpl implements NormalizedRig {
  readonly root: THREE.Object3D;
  readonly bones: Partial<Record<HumanBoneName, BoneRest>>;
  readonly segments: SegmentLengths;
  readonly isVRM: boolean;
  private readonly vrm: VRM | null;

  constructor(
    root: THREE.Object3D,
    bones: Partial<Record<HumanBoneName, BoneRest>>,
    segments: SegmentLengths,
    isVRM: boolean,
    vrm: VRM | null
  ) {
    this.root = root;
    this.bones = bones;
    this.segments = segments;
    this.isVRM = isVRM;
    this.vrm = vrm;
  }

  getBone(name: HumanBoneName): BoneRest | undefined {
    return this.bones[name];
  }

  setExpression(name: ExpressionName, weight: number): void {
    const mgr = this.vrm?.expressionManager;
    if (!mgr) return;
    const preset = EXPRESSION_MAP[name];
    if (!mgr.getExpression(preset)) return; // avatar lacks this blendshape: safe no-op
    mgr.setValue(preset, THREE.MathUtils.clamp(weight, 0, 1));
  }

  update(dt: number): void {
    const safeDt = Math.min(dt, 0.033);
    this.vrm?.update(safeDt);
  }

  dispose(): void {
    this.root.removeFromParent();
    if (this.vrm) VRMUtils.deepDispose(this.vrm.scene);
  }
}

/** Builds the bone/rest-pose map shared by VRM and fallback paths. */
function captureBoneRests(
  getNode: (name: HumanBoneName) => THREE.Object3D | null
): Partial<Record<HumanBoneName, BoneRest>> {
  const out: Partial<Record<HumanBoneName, BoneRest>> = {};
  for (const name of BONE_NAMES) {
    const node = getNode(name);
    if (!node) continue;
    out[name] = {
      node,
      restQuat: node.quaternion.clone(),
      restPos: node.position.clone(),
    };
  }
  return out;
}

// ---------------------------------------------------------------------------
// Real VRM loading
// ---------------------------------------------------------------------------

const gltfLoader = new GLTFLoader();
gltfLoader.register((parser) => new VRMLoaderPlugin(parser));

export async function loadVRMFromBuffer(buffer: ArrayBuffer): Promise<NormalizedRig> {
  const gltf = await gltfLoader.parseAsync(buffer, "");
  const vrm = gltf.userData.vrm as VRM | undefined;
  if (!vrm) throw new Error("File did not contain a valid VRM extension.");

  // --- Unify VRM 0.x (-Z forward) and VRM 1.0 (+Z forward) -----------------
  const metaVersion = vrm.meta?.metaVersion;
  if (metaVersion === "0") {
    VRMUtils.rotateVRM0(vrm); // rotates root 180deg so forward becomes canonical +Z
  }
  VRMUtils.removeUnnecessaryVertices(vrm.scene);
  VRMUtils.combineSkeletons(vrm.scene);

  vrm.scene.updateMatrixWorld(true);

  const bones = captureBoneRests((name) => {
    const node = vrm.humanoid?.getNormalizedBoneNode(name as VRMHumanBoneName);
    if (node) return node;
    // upperChest optionally falls back to chest per spec.
    if (name === "upperChest") {
      return vrm.humanoid?.getNormalizedBoneNode("chest") ?? null;
    }
    return null;
  });

  const segments = computeSegmentLengths(bones);
  return new RigImpl(vrm.scene, bones, segments, true, vrm);
}

export async function loadVRMFromFile(file: File): Promise<NormalizedRig> {
  const buffer = await file.arrayBuffer();
  return loadVRMFromBuffer(buffer);
}

// ---------------------------------------------------------------------------
// Fallback procedural mannequin
// ---------------------------------------------------------------------------

const MANNEQUIN_LENGTHS: SegmentLengths = {
  upperArmLen: 0.28,
  lowerArmLen: 0.26,
  upperLegLen: 0.44,
  lowerLegLen: 0.42,
  hipHeight: 0.92,
};

const MANNEQUIN_MATERIAL = new THREE.MeshStandardMaterial({
  color: 0x9aa5b1,
  roughness: 0.55,
  metalness: 0.15,
});
const MANNEQUIN_ACCENT = new THREE.MeshStandardMaterial({
  color: 0x3d4b5c,
  roughness: 0.5,
  metalness: 0.2,
});

function makeLimbMesh(length: number, radius: number, accent = false): THREE.Mesh {
  const geo = new THREE.CapsuleGeometry(radius, Math.max(length - radius * 2, 0.01), 4, 8);
  const mesh = new THREE.Mesh(geo, accent ? MANNEQUIN_ACCENT : MANNEQUIN_MATERIAL);
  // Capsule is centered on its own axis along Y; offset half length down from the bone origin.
  mesh.position.y = -length / 2;
  mesh.castShadow = true;
  return mesh;
}

/** Creates a bone node, parents it, and attaches a drawn limb segment toward +childOffset. */
function addBone(
  parent: THREE.Object3D,
  name: HumanBoneName,
  localPos: THREE.Vector3,
  visual?: THREE.Mesh
): THREE.Object3D {
  const bone = new THREE.Object3D();
  bone.name = name;
  bone.position.copy(localPos);
  parent.add(bone);
  if (visual) bone.add(visual);
  return bone;
}

/**
 * Builds a stylized articulated mannequin exposing the exact same normalized
 * bone interface as a loaded VRM, so P1/P2 are playable before any .vrm drop.
 */
export function createFallbackRig(): NormalizedRig {
  const L = MANNEQUIN_LENGTHS;
  const root = new THREE.Group();
  root.name = "MannequinRoot";

  const nodes: Partial<Record<HumanBoneName, THREE.Object3D>> = {};

  const hips = addBone(
    root,
    "hips",
    new THREE.Vector3(0, L.hipHeight, 0),
    (() => {
      const m = makeLimbMesh(0.18, 0.11, true);
      m.position.y = 0;
      return m;
    })()
  );
  nodes.hips = hips;

  const spine = addBone(hips, "spine", new THREE.Vector3(0, 0.12, 0));
  nodes.spine = spine;
  const chest = addBone(
    spine,
    "chest",
    new THREE.Vector3(0, 0.14, 0),
    makeLimbMesh(0.26, 0.15)
  );
  nodes.chest = chest;
  const upperChest = addBone(chest, "upperChest", new THREE.Vector3(0, 0.12, 0));
  nodes.upperChest = upperChest;
  const neck = addBone(upperChest, "neck", new THREE.Vector3(0, 0.1, 0));
  nodes.neck = neck;
  const head = addBone(neck, "head", new THREE.Vector3(0, 0.08, 0), (() => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 10), MANNEQUIN_MATERIAL);
    m.position.y = 0.11;
    m.castShadow = true;
    return m;
  })());
  nodes.head = head;

  for (const side of ["left", "right"] as const) {
    const sign = side === "left" ? -1 : 1;
    const shoulderName = `${side}Shoulder` as HumanBoneName;
    const upperArmName = `${side}UpperArm` as HumanBoneName;
    const lowerArmName = `${side}LowerArm` as HumanBoneName;
    const handName = `${side}Hand` as HumanBoneName;

    const shoulder = addBone(upperChest, shoulderName, new THREE.Vector3(sign * 0.08, 0.02, 0));
    nodes[shoulderName] = shoulder;
    const upperArm = addBone(
      shoulder,
      upperArmName,
      new THREE.Vector3(sign * 0.1, -0.02, 0),
      (() => {
        const m = makeLimbMesh(L.upperArmLen, 0.055);
        m.rotation.z = 0; // arms hang along bone-local -Y by construction below
        return m;
      })()
    );
    // Rotate the arm bone so its local -Y (limb mesh direction) points outward/down.
    upperArm.rotation.z = sign * (Math.PI * 0.46);
    nodes[upperArmName] = upperArm;

    const lowerArm = addBone(
      upperArm,
      lowerArmName,
      new THREE.Vector3(0, -L.upperArmLen, 0),
      makeLimbMesh(L.lowerArmLen, 0.048)
    );
    nodes[lowerArmName] = lowerArm;

    const hand = addBone(
      lowerArm,
      handName,
      new THREE.Vector3(0, -L.lowerArmLen, 0),
      (() => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.1, 0.05), MANNEQUIN_ACCENT);
        m.position.y = -0.05;
        m.castShadow = true;
        return m;
      })()
    );
    nodes[handName] = hand;

    const upperLegName = `${side}UpperLeg` as HumanBoneName;
    const lowerLegName = `${side}LowerLeg` as HumanBoneName;
    const footName = `${side}Foot` as HumanBoneName;

    const upperLeg = addBone(
      hips,
      upperLegName,
      new THREE.Vector3(sign * 0.1, -0.05, 0),
      makeLimbMesh(L.upperLegLen, 0.07)
    );
    nodes[upperLegName] = upperLeg;

    const lowerLeg = addBone(
      upperLeg,
      lowerLegName,
      new THREE.Vector3(0, -L.upperLegLen, 0),
      makeLimbMesh(L.lowerLegLen, 0.06)
    );
    nodes[lowerLegName] = lowerLeg;

    const foot = addBone(
      lowerLeg,
      footName,
      new THREE.Vector3(0, -L.lowerLegLen, 0),
      (() => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.06, 0.2), MANNEQUIN_ACCENT);
        m.position.set(0, -0.03, 0.05);
        m.castShadow = true;
        return m;
      })()
    );
    nodes[footName] = foot;
  }

  root.updateMatrixWorld(true);

  const bones = captureBoneRests((name) => nodes[name] ?? null);
  const segments = computeSegmentLengths(bones);
  // Mannequin has no real humanoid skeleton segment data for hipHeight via hips
  // world Y alone when parented under a moving root at y=0, so trust our constants.
  segments.hipHeight = L.hipHeight;

  return new RigImpl(root, bones, segments, false, null);
}
