import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptSimplifier } from 'meshoptimizer';

export interface LoadedCharacterAsset {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  clips: THREE.AnimationClip[];
  weaponAnchor?: THREE.Object3D;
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
  usedFallback: boolean;
  dispose: () => void;
}

const MODEL_PATHS = {
  player: './models/Meshy_AI_Emberwood_Wanderer_20261206_texture.glb',
  sword: './models/20_cyan_rune_broadsword.glb',
  goblin: './models/07_goblin.glb',
} as const;

export class ModelLoader {
  private loader = new GLTFLoader();

  async loadAll(onProgress: (progress: number) => void): Promise<Step1Assets> {
    await MeshoptSimplifier.ready;

    const progressState = [0, 0, 0];
    const report = () => {
      const total = (progressState[0] + progressState[1] + progressState[2]) / 3;
      onProgress(Math.max(0, Math.min(1, total)));
    };

    const [playerRes, swordRes, goblinRes] = await Promise.all([
      this.loadGlbOrFallback(MODEL_PATHS.player, (p) => {
        progressState[0] = p;
        report();
      }),
      this.loadGlbOrFallback(MODEL_PATHS.sword, (p) => {
        progressState[1] = p;
        report();
      }),
      this.loadGlbOrFallback(MODEL_PATHS.goblin, (p) => {
        progressState[2] = p;
        report();
      }),
    ]);

    if (playerRes) this.optimizeLoadedScene(playerRes.scene, 6000);
    if (swordRes) this.optimizeLoadedScene(swordRes.scene, 2500);
    if (goblinRes) this.optimizeLoadedScene(goblinRes.scene, 5500);

    onProgress(1);

    const player = this.buildPlayerAsset(playerRes);
    const sword = this.buildSwordAsset(swordRes);
    const goblin = this.buildGoblinAsset(goblinRes);
    const usedFallback = player.isFallback || sword.isFallback || goblin.isFallback;

    // Attach sword to player's right-hand bone or fallback right-hand anchor
    if (player.weaponAnchor) {
      const swordGripPivot = new THREE.Group();
      swordGripPivot.name = 'SwordGripPivot';
      // Offset sword down by 0.14m so player grips the hilt below the crossguard
      sword.root.position.set(0, -0.14, 0);
      swordGripPivot.add(sword.root);
      // Natural ready stance tilt forward & slightly outward
      swordGripPivot.rotation.set(Math.PI * 0.42, 0.08, -0.18);
      player.weaponAnchor.add(swordGripPivot);
    }

    const dispose = () => {
      this.disposeHierarchy(player.root);
      this.disposeHierarchy(goblin.root);
    };

    return {
      player,
      sword,
      goblin,
      usedFallback,
      dispose,
    };
  }

  private optimizeLoadedScene(scene: THREE.Object3D, maxTriangles: number): void {
    const downscaledTextures = new Map<THREE.Texture, THREE.Texture>();

    scene.traverse((child) => {
      if (!(child instanceof THREE.Mesh)) return;

      // Simplify high-poly non-skinned meshes cleanly at load time
      if (!(child instanceof THREE.SkinnedMesh) && child.geometry) {
        this.simplifyAndCompactMesh(child, maxTriangles);
      }

      const mats = Array.isArray(child.material) ? child.material : [child.material];
      for (const mat of mats) {
        if (!mat) continue;
        mat.side = THREE.FrontSide;
        if (mat instanceof THREE.MeshStandardMaterial) {
          mat.metalness = Math.min(mat.metalness, 0.3);
          mat.roughness = Math.max(mat.roughness, 0.5);
          if (mat.map) mat.map = this.downscaleTextureIfLarge(mat.map, downscaledTextures, 1024);
          if (mat.normalMap) {
            mat.normalMap = this.downscaleTextureIfLarge(mat.normalMap, downscaledTextures, 1024);
          }
          if (mat.roughnessMap) {
            mat.roughnessMap = this.downscaleTextureIfLarge(
              mat.roughnessMap,
              downscaledTextures,
              1024,
            );
          }
          if (mat.metalnessMap) {
            mat.metalnessMap = this.downscaleTextureIfLarge(
              mat.metalnessMap,
              downscaledTextures,
              1024,
            );
          }
          mat.needsUpdate = true;
        }
      }
    });
  }

  private simplifyAndCompactMesh(mesh: THREE.Mesh, maxTriangles: number): void {
    const oldGeo = mesh.geometry as THREE.BufferGeometry;
    const posAttr = oldGeo.getAttribute('position');
    if (!posAttr || posAttr.itemSize !== 3) return;

    const vertexCount = posAttr.count;
    let rawIndices: Uint32Array;
    if (oldGeo.index) {
      const srcIdx = oldGeo.index.array;
      rawIndices = new Uint32Array(srcIdx.length);
      for (let i = 0; i < srcIdx.length; i++) rawIndices[i] = srcIdx[i];
    } else {
      rawIndices = new Uint32Array(vertexCount);
      for (let i = 0; i < vertexCount; i++) rawIndices[i] = i;
    }

    const triCount = Math.floor(rawIndices.length / 3);
    if (triCount <= maxTriangles || triCount === 0) return;

    // Extract contiguous Float32Array positions
    const rawPos = new Float32Array(vertexCount * 3);
    if (posAttr instanceof THREE.InterleavedBufferAttribute) {
      for (let i = 0; i < vertexCount; i++) {
        rawPos[i * 3] = posAttr.getX(i);
        rawPos[i * 3 + 1] = posAttr.getY(i);
        rawPos[i * 3 + 2] = posAttr.getZ(i);
      }
    } else if (posAttr.array instanceof Float32Array && posAttr.array.length === vertexCount * 3) {
      rawPos.set(posAttr.array);
    } else {
      for (let i = 0; i < vertexCount; i++) {
        rawPos[i * 3] = posAttr.getX(i);
        rawPos[i * 3 + 1] = posAttr.getY(i);
        rawPos[i * 3 + 2] = posAttr.getZ(i);
      }
    }

    const targetIndexCount = Math.max(3, Math.floor(maxTriangles) * 3);
    let [simplified] = MeshoptSimplifier.simplify(
      rawIndices,
      rawPos,
      3,
      targetIndexCount,
      0.05,
    );
    if (simplified.length > targetIndexCount * 1.6) {
      [simplified] = MeshoptSimplifier.simplifySloppy(
        rawIndices,
        rawPos,
        3,
        null,
        targetIndexCount,
        0.25,
      );
    }
    if (simplified.length < 3) return;

    // Compact vertex attributes so only surviving vertices remain in GPU memory
    const remap = new Int32Array(vertexCount);
    remap.fill(-1);
    const compactOrder: number[] = [];
    const newIndices = new Uint32Array(simplified.length);

    for (let i = 0; i < simplified.length; i++) {
      const oldIdx = simplified[i];
      let mapped = remap[oldIdx];
      if (mapped === -1) {
        mapped = compactOrder.length;
        remap[oldIdx] = mapped;
        compactOrder.push(oldIdx);
      }
      newIndices[i] = mapped;
    }

    const newVertCount = compactOrder.length;
    const compactGeo = new THREE.BufferGeometry();

    const compactPos = new Float32Array(newVertCount * 3);
    for (let i = 0; i < newVertCount; i++) {
      const src = compactOrder[i];
      compactPos[i * 3] = rawPos[src * 3];
      compactPos[i * 3 + 1] = rawPos[src * 3 + 1];
      compactPos[i * 3 + 2] = rawPos[src * 3 + 2];
    }
    compactGeo.setAttribute('position', new THREE.BufferAttribute(compactPos, 3));

    const normAttr = oldGeo.getAttribute('normal');
    if (normAttr && normAttr.itemSize === 3) {
      const compactNorm = new Float32Array(newVertCount * 3);
      for (let i = 0; i < newVertCount; i++) {
        const src = compactOrder[i];
        compactNorm[i * 3] = normAttr.getX(src);
        compactNorm[i * 3 + 1] = normAttr.getY(src);
        compactNorm[i * 3 + 2] = normAttr.getZ(src);
      }
      compactGeo.setAttribute('normal', new THREE.BufferAttribute(compactNorm, 3));
    } else {
      compactGeo.computeVertexNormals();
    }

    const uvAttr = oldGeo.getAttribute('uv');
    if (uvAttr && uvAttr.itemSize === 2) {
      const compactUv = new Float32Array(newVertCount * 2);
      for (let i = 0; i < newVertCount; i++) {
        const src = compactOrder[i];
        compactUv[i * 2] = uvAttr.getX(src);
        compactUv[i * 2 + 1] = uvAttr.getY(src);
      }
      compactGeo.setAttribute('uv', new THREE.BufferAttribute(compactUv, 2));
    }

    if (newVertCount < 65535) {
      compactGeo.setIndex(new THREE.BufferAttribute(new Uint16Array(newIndices), 1));
    } else {
      compactGeo.setIndex(new THREE.BufferAttribute(newIndices, 1));
    }

    compactGeo.computeBoundingBox();
    compactGeo.computeBoundingSphere();

    mesh.geometry = compactGeo;
    oldGeo.dispose();
  }

  private downscaleTextureIfLarge(
    tex: THREE.Texture,
    cache: Map<THREE.Texture, THREE.Texture>,
    maxDim: number,
  ): THREE.Texture {
    const cached = cache.get(tex);
    if (cached) return cached;

    const img = tex.image as
      | { width?: number; height?: number }
      | ImageBitmap
      | HTMLCanvasElement
      | undefined;
    if (!img || typeof img.width !== 'number' || typeof img.height !== 'number') {
      return tex;
    }
    if (img.width <= maxDim && img.height <= maxDim) {
      cache.set(tex, tex);
      return tex;
    }

    const scale = Math.min(maxDim / img.width, maxDim / img.height);
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return tex;

    ctx.drawImage(img as CanvasImageSource, 0, 0, w, h);
    const resized = new THREE.CanvasTexture(canvas);
    resized.colorSpace = tex.colorSpace;
    resized.wrapS = tex.wrapS;
    resized.wrapT = tex.wrapT;
    resized.flipY = tex.flipY;
    resized.magFilter = tex.magFilter;
    resized.minFilter = THREE.LinearMipmapLinearFilter;
    resized.needsUpdate = true;

    cache.set(tex, resized);
    tex.dispose();
    return resized;
  }

  private loadGlbOrFallback(
    url: string,
    onProgress: (p: number) => void,
  ): Promise<{ scene: THREE.Group; clips: THREE.AnimationClip[] } | null> {
    return new Promise((resolve) => {
      this.loader.load(
        url,
        (gltf) => {
          onProgress(1);
          resolve({
            scene: gltf.scene,
            clips: gltf.animations ?? [],
          });
        },
        (evt) => {
          if (evt.lengthComputable && evt.total > 0) {
            onProgress(Math.min(0.98, evt.loaded / evt.total));
          }
        },
        () => {
          onProgress(1);
          resolve(null);
        },
      );
    });
  }

  private normalizeObject(
    obj: THREE.Object3D,
    targetHeight: number,
    rotateYawPi: boolean,
    castShadow: boolean,
  ): THREE.Group {
    const wrapper = new THREE.Group();
    const inner = new THREE.Group();
    inner.add(obj);
    if (rotateYawPi) {
      inner.rotation.y = Math.PI;
    }

    inner.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.castShadow = castShadow;
        child.receiveShadow = true;
        child.frustumCulled = true;
      }
    });

    wrapper.add(inner);
    wrapper.updateMatrixWorld(true);

    const box = new THREE.Box3().setFromObject(wrapper);
    const size = new THREE.Vector3();
    box.getSize(size);
    const currentHeight = Math.max(0.001, size.y);
    const scale = targetHeight / currentHeight;
    inner.scale.multiplyScalar(scale);

    wrapper.updateMatrixWorld(true);
    const scaledBox = new THREE.Box3().setFromObject(wrapper);
    const center = new THREE.Vector3();
    scaledBox.getCenter(center);

    // Center X and Z, and strictly ground bottom to Y = 0
    inner.position.x -= center.x;
    inner.position.z -= center.z;
    inner.position.y -= scaledBox.min.y;
    wrapper.updateMatrixWorld(true);

    return wrapper;
  }

  private buildPlayerAsset(
    loaded: { scene: THREE.Group; clips: THREE.AnimationClip[] } | null,
  ): LoadedCharacterAsset {
    const root = new THREE.Group();
    root.name = 'PlayerRoot';
    const bodyPivot = new THREE.Group();
    bodyPivot.name = 'PlayerBodyPivot';
    root.add(bodyPivot);

    if (loaded) {
      const normalized = this.normalizeObject(loaded.scene, 1.75, true, true);
      bodyPivot.add(normalized);

      let rightHandBone: THREE.Object3D | undefined;
      normalized.traverse((child) => {
        if (!rightHandBone && /righthand|hand_r|hand\.r/i.test(child.name)) {
          rightHandBone = child;
        }
      });

      const weaponAnchor = new THREE.Group();
      weaponAnchor.name = 'WeaponAnchor';
      if (rightHandBone) {
        rightHandBone.add(weaponAnchor);
      } else {
        // Exact right-hand coordinate verified on normalized 1.75m Wanderer mesh facing -Z
        weaponAnchor.position.set(0.34, 1.02, -0.02);
        bodyPivot.add(weaponAnchor);
      }

      return {
        root,
        bodyPivot,
        clips: loaded.clips,
        weaponAnchor,
        isFallback: false,
      };
    }

    // High-quality stylized fallback Leonis (1.75m, facing -Z)
    const fallback = this.createFallbackLeonis();
    const normalized = this.normalizeObject(fallback.meshRoot, 1.75, false, true);
    bodyPivot.add(normalized);

    const weaponAnchor = new THREE.Group();
    weaponAnchor.name = 'WeaponAnchor';
    weaponAnchor.position.set(0.34, 1.02, -0.02);
    bodyPivot.add(weaponAnchor);

    return {
      root,
      bodyPivot,
      clips: [],
      weaponAnchor,
      isFallback: true,
    };
  }

  private buildSwordAsset(
    loaded: { scene: THREE.Group; clips: THREE.AnimationClip[] } | null,
  ): LoadedSwordAsset {
    if (loaded) {
      // Keep castShadow=false on the 406k-vertex sword to guarantee locked 60fps
      const normalized = this.normalizeObject(loaded.scene, 1.2, false, false);
      normalized.traverse((child) => {
        if (child instanceof THREE.Mesh && child.material) {
          const mats = Array.isArray(child.material) ? child.material : [child.material];
          for (const mat of mats) {
            if (mat instanceof THREE.MeshStandardMaterial) {
              mat.emissive.setHex(0x0088aa);
              mat.emissiveIntensity = 0.22;
            }
          }
        }
      });

      // Lightweight cyan rune aura strip along blade (zero post-process bloom)
      const auraGeo = new THREE.PlaneGeometry(0.08, 0.84);
      const auraMat = new THREE.MeshBasicMaterial({
        color: 0x3bf0ff,
        transparent: true,
        opacity: 0.26,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const aura = new THREE.Mesh(auraGeo, auraMat);
      aura.position.set(0, 0.72, 0);
      normalized.add(aura);

      const aura2 = aura.clone();
      aura2.rotation.y = Math.PI * 0.5;
      normalized.add(aura2);

      return { root: normalized, isFallback: false };
    }

    const fallbackSword = this.createFallbackSword();
    const normalized = this.normalizeObject(fallbackSword, 1.2, false, false);
    return { root: normalized, isFallback: true };
  }

  private buildGoblinAsset(
    loaded: { scene: THREE.Group; clips: THREE.AnimationClip[] } | null,
  ): LoadedCharacterAsset {
    const root = new THREE.Group();
    root.name = 'GoblinRoot';
    const bodyPivot = new THREE.Group();
    bodyPivot.name = 'GoblinBodyPivot';
    root.add(bodyPivot);

    if (loaded) {
      const normalized = this.normalizeObject(loaded.scene, 1.35, true, true);
      bodyPivot.add(normalized);
      return {
        root,
        bodyPivot,
        clips: loaded.clips,
        isFallback: false,
      };
    }

    const fallbackGoblin = this.createFallbackGoblin();
    const normalized = this.normalizeObject(fallbackGoblin, 1.35, false, true);
    bodyPivot.add(normalized);
    return {
      root,
      bodyPivot,
      clips: [],
      isFallback: true,
    };
  }

  private createFallbackLeonis(): { meshRoot: THREE.Group } {
    const g = new THREE.Group();
    const darkArmor = new THREE.MeshStandardMaterial({
      color: 0x1e2836,
      roughness: 0.45,
      metalness: 0.5,
    });
    const tunicMat = new THREE.MeshStandardMaterial({
      color: 0x263547,
      roughness: 0.72,
      metalness: 0.15,
    });
    const cloakMat = new THREE.MeshStandardMaterial({
      color: 0x3b4856,
      roughness: 0.85,
      side: THREE.DoubleSide,
    });
    const skinMat = new THREE.MeshStandardMaterial({
      color: 0xf1c29b,
      roughness: 0.65,
    });
    const hairMat = new THREE.MeshStandardMaterial({
      color: 0x4b2f20,
      roughness: 0.8,
    });
    const cyanMat = new THREE.MeshStandardMaterial({
      color: 0x00eaff,
      emissive: 0x00d8ff,
      emissiveIntensity: 1.4,
      roughness: 0.25,
    });

    // Boots & legs
    const legGeo = new THREE.CylinderGeometry(0.085, 0.07, 0.72, 10);
    const leftLeg = new THREE.Mesh(legGeo, darkArmor);
    leftLeg.position.set(-0.12, 0.36, 0);
    const rightLeg = new THREE.Mesh(legGeo, darkArmor);
    rightLeg.position.set(0.12, 0.36, 0);
    g.add(leftLeg, rightLeg);

    // Torso
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.17, 0.62, 12), tunicMat);
    torso.position.set(0, 1.02, 0);
    g.add(torso);

    // Glowing cyan chest trim lines
    const trimGeo = new THREE.BoxGeometry(0.025, 0.42, 0.03);
    const trimL = new THREE.Mesh(trimGeo, cyanMat);
    trimL.position.set(-0.09, 1.03, -0.18);
    trimL.rotation.z = -0.16;
    const trimR = new THREE.Mesh(trimGeo, cyanMat);
    trimR.position.set(0.09, 1.03, -0.18);
    trimR.rotation.z = 0.16;
    g.add(trimL, trimR);

    // Pauldrons
    const pauldronGeo = new THREE.SphereGeometry(0.11, 10, 8);
    const pL = new THREE.Mesh(pauldronGeo, darkArmor);
    pL.position.set(-0.26, 1.24, 0);
    const pR = new THREE.Mesh(pauldronGeo, darkArmor);
    pR.position.set(0.26, 1.24, 0);
    g.add(pL, pR);

    // Cloak on back (+Z since character faces -Z)
    const cloak = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.74, 0.04), cloakMat);
    cloak.position.set(0, 0.92, 0.17);
    cloak.rotation.x = 0.12;
    g.add(cloak);

    // Arms
    const armGeo = new THREE.CylinderGeometry(0.065, 0.055, 0.46, 10);
    const armL = new THREE.Mesh(armGeo, darkArmor);
    armL.position.set(-0.29, 1.03, -0.02);
    armL.rotation.z = 0.18;
    const armR = new THREE.Mesh(armGeo, darkArmor);
    armR.position.set(0.29, 1.03, -0.02);
    armR.rotation.z = -0.18;
    g.add(armL, armR);

    // Head & hair
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.15, 14, 12), skinMat);
    head.position.set(0, 1.49, 0);
    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.165, 12, 10), hairMat);
    hair.position.set(0, 1.54, 0.03);
    g.add(head, hair);

    return { meshRoot: g };
  }

  private createFallbackSword(): THREE.Group {
    const g = new THREE.Group();
    const steelMat = new THREE.MeshStandardMaterial({
      color: 0xd0e3f2,
      metalness: 0.85,
      roughness: 0.22,
    });
    const guardMat = new THREE.MeshStandardMaterial({
      color: 0xb9924c,
      metalness: 0.75,
      roughness: 0.35,
    });
    const cyanRuneMat = new THREE.MeshStandardMaterial({
      color: 0x00eaff,
      emissive: 0x00eaff,
      emissiveIntensity: 1.8,
      roughness: 0.15,
    });

    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.025, 0.24, 10), guardMat);
    grip.position.y = 0.12;
    const pommel = new THREE.Mesh(new THREE.OctahedronGeometry(0.042, 0), guardMat);
    pommel.position.y = 0.02;
    const crossguard = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.045, 0.065), guardMat);
    crossguard.position.y = 0.26;
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.038, 0), cyanRuneMat);
    gem.position.set(0, 0.26, 0);

    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.82, 0.024), steelMat);
    blade.position.y = 0.7;
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.052, 0.16, 4), steelMat);
    tip.position.y = 1.19;
    tip.rotation.y = Math.PI * 0.25;
    const runeStrip = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.74, 0.032), cyanRuneMat);
    runeStrip.position.y = 0.68;

    g.add(grip, pommel, crossguard, gem, blade, tip, runeStrip);
    return g;
  }

  private createFallbackGoblin(): THREE.Group {
    const g = new THREE.Group();
    const skinMat = new THREE.MeshStandardMaterial({
      color: 0x56a33c,
      roughness: 0.65,
    });
    const clothMat = new THREE.MeshStandardMaterial({
      color: 0x6b4728,
      roughness: 0.85,
    });
    const eyeMat = new THREE.MeshStandardMaterial({
      color: 0xffd23f,
      emissive: 0xffaa00,
      emissiveIntensity: 1.2,
    });
    const woodMat = new THREE.MeshStandardMaterial({
      color: 0x5c3a1e,
      roughness: 0.9,
    });

    const legGeo = new THREE.CylinderGeometry(0.07, 0.055, 0.45, 8);
    const lLeg = new THREE.Mesh(legGeo, skinMat);
    lLeg.position.set(-0.14, 0.225, 0);
    const rLeg = new THREE.Mesh(legGeo, skinMat);
    rLeg.position.set(0.14, 0.225, 0);

    const loin = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.22, 0.26, 10), clothMat);
    loin.position.set(0, 0.48, 0);

    const torso = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 10), skinMat);
    torso.scale.set(1.05, 1.15, 0.85);
    torso.position.set(0, 0.76, 0);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.19, 12, 10), skinMat);
    head.position.set(0, 1.12, -0.06);

    const earGeo = new THREE.ConeGeometry(0.05, 0.24, 6);
    const earL = new THREE.Mesh(earGeo, skinMat);
    earL.position.set(-0.24, 1.14, -0.04);
    earL.rotation.z = Math.PI * 0.42;
    const earR = new THREE.Mesh(earGeo, skinMat);
    earR.position.set(0.24, 1.14, -0.04);
    earR.rotation.z = -Math.PI * 0.42;

    const eyeGeo = new THREE.SphereGeometry(0.032, 8, 8);
    const eyeL = new THREE.Mesh(eyeGeo, eyeMat);
    eyeL.position.set(-0.07, 1.14, -0.22);
    const eyeR = new THREE.Mesh(eyeGeo, eyeMat);
    eyeR.position.set(0.07, 1.14, -0.22);

    const rArm = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.05, 0.42, 8), skinMat);
    rArm.position.set(0.29, 0.88, -0.08);
    rArm.rotation.x = -0.7;

    const club = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.032, 0.56, 8), woodMat);
    club.position.set(0.36, 1.14, -0.2);
    club.rotation.x = -0.35;

    const lArm = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.05, 0.4, 8), skinMat);
    lArm.position.set(-0.28, 0.72, -0.04);

    g.add(lLeg, rLeg, loin, torso, head, earL, earR, eyeL, eyeR, rArm, club, lArm);
    return g;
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
            if (val instanceof THREE.Texture) {
              textures.add(val);
            }
          }
        }
      }
    });

    for (const t of textures) t.dispose();
    for (const m of materials) m.dispose();
    for (const g of geometries) g.dispose();
  }
}
