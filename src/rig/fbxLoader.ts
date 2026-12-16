// src/rig/fbxLoader.ts
// Loads a rigged FBX with embedded animation clips (e.g. fighter_20clips.fbx)
// and wraps it behind NormalizedRig so hurtboxes, hitboxes, limb smears, and
// FighterFSM all work seamlessly with baked clips.

import * as THREE from "three";
import { FBXLoader } from "three/examples/jsm/loaders/FBXLoader.js";
import type {
  BoneRest,
  ClipPlayOptions,
  ExpressionName,
  HumanBoneName,
  NormalizedRig,
  SegmentLengths,
} from "../core/types.ts";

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

function computeSegmentLengths(bones: Partial<Record<HumanBoneName, BoneRest>>): SegmentLengths {
  const wp = (b?: BoneRest): THREE.Vector3 | null => {
    if (!b) return null;
    const v = new THREE.Vector3();
    b.node.getWorldPosition(v);
    return v;
  };
  const dist = (a: THREE.Vector3 | null, b: THREE.Vector3 | null, fallback: number) =>
    a && b ? a.distanceTo(b) : fallback;

  return {
    upperArmLen: dist(wp(bones.rightUpperArm), wp(bones.rightLowerArm), 0.28),
    lowerArmLen: dist(wp(bones.rightLowerArm), wp(bones.rightHand), 0.26),
    upperLegLen: dist(wp(bones.rightUpperLeg), wp(bones.rightLowerLeg), 0.44),
    lowerLegLen: dist(wp(bones.rightLowerLeg), wp(bones.rightFoot), 0.42),
    hipHeight: wp(bones.hips)?.y ?? 0.88,
  };
}

const CLIP_ALIASES: Record<string, string[]> = {
  Idle: ["IDLE"],
  Walk: ["WALK"],
  Sprint: ["DASH"],
  Crouch_Idle: ["CROUCH"],
  "Jump_Take-Off": ["JUMP_SQUAT", "BACKDASH", "ROMAN_CANCEL", "BURST"],
  Jump_Air: ["AIRBORNE"],
  Jump_Landing: ["LANDING"],
  Punch_Jab: ["5P", "2P", "j.P"],
  Punch_Cross: ["5K", "2K", "6P", "j.K"],
  Sword_Slash: ["5S", "2S", "236S", "j.S"],
  Punch_Hook: ["5HS", "2HS", "5D", "2D", "623HS", "j.HS", "j.D"],
  Sword_Block: ["BLOCKSTUN"],
  Hit_Head: ["HIT_HIGH"],
  Hit_Chest: ["HIT_MID"],
  Hit_Knockback: ["LAUNCHED"],
  Death_Fall: ["KO", "KNOCKDOWN"],
  Get_Up: ["WAKEUP"],
  Clap: ["VICTORY"],
  Wave: ["TAUNT"],
  Dance: ["VICTORY_ALT"],
};

class FbxClipRig implements NormalizedRig {
  readonly root: THREE.Group;
  readonly bones: Partial<Record<HumanBoneName, BoneRest>>;
  readonly segments: SegmentLengths;
  readonly isVRM = false;
  readonly hasClips = true;

  private readonly mixer: THREE.AnimationMixer;
  private readonly actions = new Map<string, THREE.AnimationAction>();
  private readonly clipDurations = new Map<string, number>();
  private currentClipName: string | null = null;
  private currentAction: THREE.AnimationAction | null = null;

  constructor(
    root: THREE.Group,
    fbxModel: THREE.Group,
    bones: Partial<Record<HumanBoneName, BoneRest>>,
    segments: SegmentLengths,
    clips: THREE.AnimationClip[]
  ) {
    this.root = root;
    this.bones = bones;
    this.segments = segments;
    this.mixer = new THREE.AnimationMixer(fbxModel);

    for (const clip of clips) {
      const action = this.mixer.clipAction(clip);
      this.actions.set(clip.name, action);
      this.clipDurations.set(clip.name, clip.duration);
      const aliases = CLIP_ALIASES[clip.name];
      if (aliases) {
        for (const alias of aliases) {
          this.actions.set(alias, action);
          this.clipDurations.set(alias, clip.duration);
        }
      }
    }
  }

  getBone(name: HumanBoneName): BoneRest | undefined {
    return this.bones[name];
  }

  setExpression(_name: ExpressionName, _weight: number): void {
    // FBX rig has no VRM expressionManager; safe no-op.
  }

  getClipDuration(name: string): number {
    return this.clipDurations.get(name) ?? 0.5;
  }

  playClip(name: string, opts: ClipPlayOptions = {}): void {
    const action = this.actions.get(name);
    if (!action) return;

    const loop = opts.loop ?? true;
    const timeScale = opts.timeScale ?? 1;
    const fadeDuration = opts.fadeDuration ?? 0.08;
    const restart = opts.restart ?? false;
    const clampWhenFinished = opts.clampWhenFinished ?? !loop;

    if (this.currentClipName === name && !restart) {
      action.timeScale = timeScale;
      return;
    }

    action.reset();
    action.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
    action.clampWhenFinished = clampWhenFinished;
    action.timeScale = timeScale;
    action.enabled = true;

    if (this.currentAction && this.currentAction !== action) {
      this.currentAction.crossFadeTo(action, fadeDuration, false);
    }
    action.play();

    this.currentClipName = name;
    this.currentAction = action;
  }

  update(dt: number): void {
    const safeDt = Math.min(dt, 0.033);
    this.mixer.update(safeDt);
    // Strip horizontal root motion from baked FBX clips so Sprint/Walk/etc.
    // never snap back to origin when looping or transitioning to Idle.
    const hips = this.bones.hips;
    if (hips) {
      hips.node.position.x = hips.restPos.x;
      hips.node.position.z = hips.restPos.z;
    }
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.root.removeFromParent();
    this.root.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.geometry?.dispose();
        if (Array.isArray(mesh.material)) {
          mesh.material.forEach((m) => m.dispose());
        } else {
          mesh.material?.dispose();
        }
      }
    });
  }
}

const fbxLoader = new FBXLoader();

function wrapFbxModel(model: THREE.Group, tintHex?: number): NormalizedRig {
  const root = new THREE.Group();
  root.name = "FbxFighterRoot";

  // Normalize height to ~1.72m fighting scale and ground at Y=0.
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model);
  const height = box.max.y - box.min.y;
  if (height > 0.01) {
    const scale = 1.72 / height;
    model.scale.multiplyScalar(scale);
    model.position.y -= box.min.y * scale;
  }

  // Rotate inner model so +Z forward faces right (+X) angled ~22° toward camera (+Z)
  // in a classic 2.5D Guilty Gear 3/4 open stance.
  model.rotation.y = Math.PI * 0.38;

  model.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      const mesh = child as THREE.Mesh;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      if (tintHex !== undefined && mesh.material) {
        const applyTint = (m: THREE.Material) => {
          const cloned = m.clone();
          if ("color" in cloned && cloned.color instanceof THREE.Color) {
            cloned.color.lerp(new THREE.Color(tintHex), 0.22);
          }
          return cloned;
        };
        mesh.material = Array.isArray(mesh.material)
          ? mesh.material.map(applyTint)
          : applyTint(mesh.material);
      }
    }
  });

  root.add(model);
  root.updateMatrixWorld(true);

  const boneByName = new Map<string, THREE.Object3D>();
  model.traverse((obj) => {
    if ((obj as THREE.Bone).isBone || obj.name) {
      if (!boneByName.has(obj.name)) boneByName.set(obj.name, obj);
    }
  });

  const bones: Partial<Record<HumanBoneName, BoneRest>> = {};
  for (const name of BONE_NAMES) {
    const node = boneByName.get(name) ?? (name === "upperChest" ? boneByName.get("chest") : undefined);
    if (!node) continue;
    bones[name] = {
      node,
      restQuat: node.quaternion.clone(),
      restPos: node.position.clone(),
    };
  }

  const segments = computeSegmentLengths(bones);
  const rig = new FbxClipRig(root, model, bones, segments, model.animations ?? []);
  rig.playClip("IDLE", { loop: true, fadeDuration: 0 });
  return rig;
}

export async function loadFBXFromUrl(url: string, tintHex?: number): Promise<NormalizedRig> {
  const model = await fbxLoader.loadAsync(url);
  return wrapFbxModel(model, tintHex);
}

export async function loadFBXFromFile(file: File, tintHex?: number): Promise<NormalizedRig> {
  const buffer = await file.arrayBuffer();
  const model = fbxLoader.parse(buffer, "");
  return wrapFbxModel(model, tintHex);
}
