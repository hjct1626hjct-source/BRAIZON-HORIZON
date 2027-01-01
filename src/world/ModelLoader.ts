import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export interface LoadedCharacterAsset {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  clips: THREE.AnimationClip[];
  weaponAnchor?: THREE.Object3D;
  club?: THREE.Object3D;
  isFallback: boolean;
}

export interface LoadedSwordAsset {
  root: THREE.Group;
  isFallback: boolean;
}

export interface Step1Assets {
  player: LoadedCharacterAsset;
  sword: LoadedSwordAsset;
  goblin: LoadedCharacterAsset;
  env: Map<string, THREE.Group>;
  usedFallback: boolean;
  dispose: () => void;
}

const ENV_PARTS = [
  '01_pillar_intact', '02_pillar_broken', '03_wall_broken', '04_arch_small',
  '05_steps_curb', '06_cliff_rock_large', '07_rock_medium', '08_rock_small',
  '09_tree_broadleaf', '10_tree_conifer', '11_bush', '12_grass_tuft',
  '13_wire_anchor', '14_clear_gate', '15_bridge_fragment', '16_rubble_cluster',
] as const;

interface LoadedGlb { scene: THREE.Group; clips: THREE.AnimationClip[] }

/**
 * Step1.5 loader: pre-optimized lightweight GLBs only.
 * Runtime MeshoptSimplifier / canvas texture downscale were removed after
 * placing the new assets (leonis 2.0MB, goblin 1.26MB, sword 0.25MB,
 * environment v4 3.32MB) so loading no longer stalls at 99%.
 */
export class ModelLoader {
  private loader = new GLTFLoader();

  async loadAll(onProgress: (progress: number) => void): Promise<Step1Assets> {
    const jobs: Array<{ key: string; url: string }> = [
      { key: 'player', url: './models/step15/leonis.glb' },
      { key: 'sword', url: './models/step15/sword.glb' },
      { key: 'goblin', url: './models/step15/goblin.glb' },
      ...ENV_PARTS.map((name) => ({ key: `env:${name}`, url: `./models/step15/env/${name}.glb` })),
    ];
    const fractions = new Array(jobs.length).fill(0);
    const report = () => {
      const total = fractions.reduce((a, b) => a + b, 0) / jobs.length;
      onProgress(Math.max(0, Math.min(1, total)));
    };
    const results = await Promise.all(
      jobs.map((job, i) =>
        this.loadGlb(job.url, (p) => { fractions[i] = p; report(); }),
      ),
    );
    onProgress(1);
    const byKey = new Map(jobs.map((job, i) => [job.key, results[i]]));

    const player = this.buildCharacter(byKey.get('player') ?? null, 'Player', 1.75, true);
    const goblin = this.buildCharacter(byKey.get('goblin') ?? null, 'Goblin', 1.35, false);
    const sword = this.buildSword(byKey.get('sword') ?? null);

    // Sword grip center is the GLB origin, blade +Y. Attach to right-hand bone.
    if (player.weaponAnchor) {
      const pivot = new THREE.Group();
      pivot.name = 'SwordGripPivot';
      // Blade +Y aligned to the hand bone's +Y (which points down/outward
      // in idle, along the forearm in swings). The old rotX -90deg pointed
      // the blade across/behind the thigh, reading as a tiny dagger.
      // Scale 1.18 compensates the character inner scale (~0.92) and gives
      // a readable ~0.98m broadsword.
      pivot.position.set(0, 0.04, 0);
      pivot.rotation.set(0, 0, 0);
      pivot.scale.setScalar(1.18);
      pivot.add(sword.root);
      player.weaponAnchor.add(pivot);
    }

    const env = new Map<string, THREE.Group>();
    // Env GLBs embed the same 3 shared textures per file; dedupe materials by
    // name across templates so only one decoded copy of each texture lives.
    const sharedMats = new Map<string, THREE.Material>();
    for (const name of ENV_PARTS) {
      const loaded = byKey.get(`env:${name}`);
      if (loaded) {
        this.prepareEnvTemplate(loaded.scene);
        loaded.scene.traverse((child) => {
          if (child instanceof THREE.Mesh) {
            const mats = Array.isArray(child.material) ? child.material : [child.material];
            const replaced = mats.map((m) => {
              const existing = sharedMats.get(m.name);
              if (existing) return existing;
              sharedMats.set(m.name, m);
              return m;
            });
            child.material = Array.isArray(child.material) ? replaced : replaced[0];
          }
        });
        env.set(name, loaded.scene);
      }
    }

    const usedFallback = player.isFallback || goblin.isFallback || sword.isFallback;
    const dispose = () => {
      this.disposeHierarchy(player.root);
      this.disposeHierarchy(goblin.root);
      for (const g of env.values()) this.disposeHierarchy(g);
    };
    return { player, sword, goblin, env, usedFallback, dispose };
  }

  private loadGlb(url: string, onProgress: (p: number) => void): Promise<LoadedGlb | null> {
    return new Promise((resolve) => {
      this.loader.load(
        url,
        (gltf) => { onProgress(1); resolve({ scene: gltf.scene, clips: gltf.animations ?? [] }); },
        (evt) => {
          if (evt.lengthComputable && evt.total > 0) {
            onProgress(Math.min(0.98, evt.loaded / evt.total));
          }
        },
        () => { onProgress(1); resolve(null); },
      );
    });
  }

  private buildCharacter(
    loaded: LoadedGlb | null,
    label: string,
    targetHeight: number,
    wantWeaponAnchor: boolean,
  ): LoadedCharacterAsset {
    const root = new THREE.Group();
    root.name = `${label}Root`;
    const bodyPivot = new THREE.Group();
    bodyPivot.name = `${label}BodyPivot`;
    root.add(bodyPivot);

    if (!loaded) {
      // Minimal capsule fallback so the game still boots if an asset 404s.
      const mat = new THREE.MeshStandardMaterial({ color: 0x8a97a5, roughness: 0.8 });
      const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.32, targetHeight - 0.64, 4, 10), mat);
      mesh.position.y = targetHeight / 2;
      mesh.castShadow = true;
      bodyPivot.add(mesh);
      const weaponAnchor = new THREE.Group();
      weaponAnchor.position.set(0.35, targetHeight * 0.55, 0);
      bodyPivot.add(weaponAnchor);
      return { root, bodyPivot, clips: [], weaponAnchor, isFallback: true };
    }

    const scene = loaded.scene;
    scene.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.castShadow = true;
        child.receiveShadow = true;
        child.frustumCulled = false; // skinned bounds move with animation
      }
    });
    // Scale to target height, ground at y=0, face -Z (glTF characters face +Z).
    const box = new THREE.Box3().setFromObject(scene);
    const height = Math.max(0.001, box.max.y - box.min.y);
    const scale = targetHeight / height;
    const inner = new THREE.Group();
    inner.rotation.y = Math.PI;
    inner.scale.setScalar(scale);
    inner.position.y = -box.min.y * scale;
    inner.add(scene);
    bodyPivot.add(inner);

    let weaponAnchor: THREE.Object3D | undefined;
    let club: THREE.Object3D | undefined;
    scene.traverse((child) => {
      // GLTFLoader sanitizes node names (PropertyBinding.sanitizeNodeName
      // strips ':'), so 'mixamorig:RightHand' arrives as 'mixamorigRightHand'.
      // Match both forms, anchored so finger bones (RightHandIndex1...) miss.
      if (/^mixamorig:?RightHand$/.test(child.name) && wantWeaponAnchor) weaponAnchor = child;
      if (child.name === 'goblin_club') club = child;
    });
    if (wantWeaponAnchor && !weaponAnchor) {
      console.warn('[ModelLoader] RightHand bone not found; sword uses fallback anchor');
      weaponAnchor = new THREE.Group();
      weaponAnchor.position.set(0.35, 1.0, 0);
      bodyPivot.add(weaponAnchor);
    }
    return { root, bodyPivot, clips: loaded.clips, weaponAnchor, club, isFallback: false };
  }

  private buildSword(loaded: LoadedGlb | null): LoadedSwordAsset {
    if (!loaded) {
      const g = new THREE.Group();
      const blade = new THREE.Mesh(
        new THREE.BoxGeometry(0.07, 0.8, 0.02),
        new THREE.MeshStandardMaterial({ color: 0xcfe6f2, metalness: 0.8, roughness: 0.25 }),
      );
      blade.position.y = 0.45;
      g.add(blade);
      return { root: g, isFallback: true };
    }
    const scene = loaded.scene;
    scene.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.castShadow = false;
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        for (const mat of mats) {
          if (mat instanceof THREE.MeshStandardMaterial) {
            // Cyan runes live in diffuse; reuse as emissiveMap for a soft glow.
            if (mat.map) mat.emissiveMap = mat.map;
            mat.emissive.setHex(0x18c8e8);
            mat.emissiveIntensity = 0.55;
            mat.envMapIntensity = 1.1;
          }
        }
      }
    });
    const root = new THREE.Group();
    root.add(scene);
    return { root, isFallback: false };
  }

  private prepareEnvTemplate(scene: THREE.Group): void {
    scene.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.castShadow = true;
        child.receiveShadow = true;
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        for (const mat of mats) {
          if (mat instanceof THREE.MeshStandardMaterial) {
            mat.envMapIntensity = 0.55;
            if (mat.name === 'cyan_crystal') {
              mat.emissive.setHex(0x00c8ee);
              mat.emissiveIntensity = 1.6;
            }
          }
        }
      }
    });
  }

  private disposeHierarchy(root: THREE.Object3D): void {
    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>();
    const textures = new Set<THREE.Texture>();
    root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        geometries.add(obj.geometry);
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          materials.add(m);
          for (const val of Object.values(m)) {
            if (val instanceof THREE.Texture) textures.add(val);
          }
        }
      }
    });
    for (const t of textures) t.dispose();
    for (const m of materials) m.dispose();
    for (const g of geometries) g.dispose();
  }
}
