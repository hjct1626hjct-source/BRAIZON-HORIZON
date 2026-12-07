import * as THREE from 'three';
import { GAME_CONSTANTS } from '../types/game';

interface AABBCollider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

interface CircleCollider {
  x: number;
  z: number;
  radius: number;
}

interface PbrMapSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

export class Step1Stage {
  readonly group = new THREE.Group();
  readonly wireAnchorPos = new THREE.Vector3(...GAME_CONSTANTS.WIRE_ANCHOR_POS);
  readonly clearGatePos = new THREE.Vector3(...GAME_CONSTANTS.CLEAR_GATE_POS);

  private aabbColliders: AABBCollider[] = [];
  private circleColliders: CircleCollider[] = [];
  private skyRings: Array<{ mesh: THREE.Mesh; speedY: number }> = [];
  private wireCrystal!: THREE.Mesh;
  private wireRings: THREE.Mesh[] = [];
  private gatePortalMesh!: THREE.Mesh;
  private gatePortalMat!: THREE.MeshBasicMaterial;
  private gateSealBarMesh!: THREE.Mesh;
  private gateSealMat!: THREE.MeshBasicMaterial;
  private gateSealTex!: THREE.CanvasTexture;
  private gateSealLightRing!: THREE.Mesh;
  private motesPoints!: THREE.Points;
  private motesBasePos!: Float32Array;
  private gateOpen = false;

  private createdGeometries: THREE.BufferGeometry[] = [];
  private createdMaterials: THREE.Material[] = [];
  private createdTextures: THREE.Texture[] = [];

  constructor() {
    this.buildSkyAndHorizon();
    this.buildArea1RuinCliff();
    this.buildArea2WireCanyon();
    this.buildArea3ForestRuins();
    this.buildFloatingMotes();
  }

  private trackGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.createdGeometries.push(g);
    return g;
  }

  private trackMat<T extends THREE.Material>(m: T): T {
    this.createdMaterials.push(m);
    return m;
  }

  private trackTex<T extends THREE.Texture>(t: T): T {
    this.createdTextures.push(t);
    return t;
  }

  private hash2D(x: number, y: number): number {
    const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
    return n - Math.floor(n);
  }

  private valueNoise2D(x: number, y: number): number {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const ux = fx * fx * (3 - 2 * fx);
    const uy = fy * fy * (3 - 2 * fy);
    const a = this.hash2D(ix, iy);
    const b = this.hash2D(ix + 1, iy);
    const c = this.hash2D(ix, iy + 1);
    const d = this.hash2D(ix + 1, iy + 1);
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
  }

  private fbm(x: number, y: number, octaves = 4): number {
    let sum = 0;
    let amp = 0.5;
    let freq = 1;
    for (let i = 0; i < octaves; i++) {
      sum += amp * this.valueNoise2D(x * freq, y * freq);
      freq *= 2.02;
      amp *= 0.5;
    }
    return sum;
  }

  private createNormalMapFromHeight(
    height: Float32Array,
    size: number,
    strength: number,
    repeatX: number,
    repeatY: number,
  ): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const imgData = ctx.createImageData(size, size);
    const data = imgData.data;

    for (let y = 0; y < size; y++) {
      const ym = (y - 1 + size) % size;
      const yp = (y + 1) % size;
      for (let x = 0; x < size; x++) {
        const xm = (x - 1 + size) % size;
        const xp = (x + 1) % size;

        const dx = (height[y * size + xp] - height[y * size + xm]) * strength;
        const dy = (height[yp * size + x] - height[ym * size + x]) * strength;

        let nx = -dx;
        let ny = -dy;
        let nz = 1.0;
        const invLen = 1 / Math.hypot(nx, ny, nz);
        nx *= invLen;
        ny *= invLen;
        nz *= invLen;

        const idx = (y * size + x) * 4;
        data[idx] = Math.round((nx * 0.5 + 0.5) * 255);
        data[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
        data[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
        data[idx + 3] = 255;
      }
    }

    ctx.putImageData(imgData, 0, 0);
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    return this.trackTex(tex);
  }

  private createStonePbrMaps(repeatX: number, repeatY: number): PbrMapSet {
    const size = 512;
    const albedoCanvas = document.createElement('canvas');
    albedoCanvas.width = size;
    albedoCanvas.height = size;
    const actx = albedoCanvas.getContext('2d')!;

    const roughCanvas = document.createElement('canvas');
    roughCanvas.width = size;
    roughCanvas.height = size;
    const rctx = roughCanvas.getContext('2d')!;

    const height = new Float32Array(size * size);
    const aImg = actx.createImageData(size, size);
    const rImg = rctx.createImageData(size, size);

    const rows = 6;
    const cols = 4;
    const rowH = size / rows;
    const colW = size / cols;

    for (let y = 0; y < size; y++) {
      const row = Math.floor(y / rowH);
      const localY = y - row * rowH;
      const offsetX = (row % 2) * (colW * 0.5);

      for (let x = 0; x < size; x++) {
        const sx = (x + offsetX) % size;
        const col = Math.floor(sx / colW);
        const localX = sx - col * colW;

        const edgeDist = Math.min(localX, colW - localX, localY, rowH - localY);
        const mortar = edgeDist < 1.8 ? 0.25 : Math.min(1, 0.25 + ((edgeDist - 1.8) / 5.5) * 0.75);

        const blockSeed = this.hash2D(row * 17 + col, col * 31 + row);
        const grain = this.fbm(x * 0.045, y * 0.045, 4);
        const fine = this.fbm(x * 0.16, y * 0.16, 2);
        const mossMask = Math.max(0, this.fbm(x * 0.025 + 11, y * 0.025 + 7, 3) - 0.52) * 2.2;

        const hVal = mortar * (0.55 + grain * 0.35 + fine * 0.1) + (1 - mortar) * 0.18;
        height[y * size + x] = hVal;

        const baseShade = (92 + blockSeed * 24 + grain * 24 + fine * 10) * (0.72 + 0.28 * mortar);
        let r = baseShade * 0.96;
        let g = baseShade * 0.99;
        let b = baseShade * 1.03;

        // Blend natural moss into crevices and stone edges
        const mossBlend = Math.min(0.68, mossMask + (1 - mortar) * 0.35 * mossMask);
        if (mossBlend > 0.01) {
          r = r * (1 - mossBlend) + 66 * mossBlend;
          g = g * (1 - mossBlend) + 102 * mossBlend;
          b = b * (1 - mossBlend) + 54 * mossBlend;
        }

        const idx = (y * size + x) * 4;
        aImg.data[idx] = Math.min(255, Math.max(0, Math.round(r)));
        aImg.data[idx + 1] = Math.min(255, Math.max(0, Math.round(g)));
        aImg.data[idx + 2] = Math.min(255, Math.max(0, Math.round(b)));
        aImg.data[idx + 3] = 255;

        const roughByte = Math.min(
          255,
          Math.max(120, Math.round(185 + (1 - mortar) * 55 + (0.5 - grain) * 45)),
        );
        rImg.data[idx] = roughByte;
        rImg.data[idx + 1] = roughByte;
        rImg.data[idx + 2] = roughByte;
        rImg.data[idx + 3] = 255;
      }
    }

    actx.putImageData(aImg, 0, 0);
    rctx.putImageData(rImg, 0, 0);

    const map = new THREE.CanvasTexture(albedoCanvas);
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = THREE.RepeatWrapping;
    map.repeat.set(repeatX, repeatY);
    map.colorSpace = THREE.SRGBColorSpace;
    this.trackTex(map);

    const roughnessMap = new THREE.CanvasTexture(roughCanvas);
    roughnessMap.wrapS = THREE.RepeatWrapping;
    roughnessMap.wrapT = THREE.RepeatWrapping;
    roughnessMap.repeat.set(repeatX, repeatY);
    this.trackTex(roughnessMap);

    const normalMap = this.createNormalMapFromHeight(height, size, 2.8, repeatX, repeatY);

    return { map, normalMap, roughnessMap };
  }

  private createGrassPbrMaps(repeatX: number, repeatY: number): PbrMapSet {
    const size = 512;
    const albedoCanvas = document.createElement('canvas');
    albedoCanvas.width = size;
    albedoCanvas.height = size;
    const actx = albedoCanvas.getContext('2d')!;

    const roughCanvas = document.createElement('canvas');
    roughCanvas.width = size;
    roughCanvas.height = size;
    const rctx = roughCanvas.getContext('2d')!;

    const height = new Float32Array(size * size);
    const aImg = actx.createImageData(size, size);
    const rImg = rctx.createImageData(size, size);

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const macro = this.fbm(x * 0.018, y * 0.018, 4);
        const micro = this.fbm(x * 0.14, y * 0.14, 3);
        const soilPatch = Math.max(0, (0.42 - macro) * 2.4);

        const hVal = macro * 0.6 + micro * 0.4;
        height[y * size + x] = hVal;

        // Rich forest turf blending moss green, sunlit olive, and warm soil patches
        let r = 58 + macro * 42 + micro * 20;
        let g = 96 + macro * 54 + micro * 24;
        let b = 44 + macro * 20 + micro * 10;

        if (soilPatch > 0) {
          const sb = Math.min(0.65, soilPatch);
          r = r * (1 - sb) + 92 * sb;
          g = g * (1 - sb) + 78 * sb;
          b = b * (1 - sb) + 56 * sb;
        }

        const idx = (y * size + x) * 4;
        aImg.data[idx] = Math.min(255, Math.max(0, Math.round(r)));
        aImg.data[idx + 1] = Math.min(255, Math.max(0, Math.round(g)));
        aImg.data[idx + 2] = Math.min(255, Math.max(0, Math.round(b)));
        aImg.data[idx + 3] = 255;

        const roughByte = Math.min(255, Math.max(165, Math.round(215 + (0.5 - micro) * 50)));
        rImg.data[idx] = roughByte;
        rImg.data[idx + 1] = roughByte;
        rImg.data[idx + 2] = roughByte;
        rImg.data[idx + 3] = 255;
      }
    }

    actx.putImageData(aImg, 0, 0);
    rctx.putImageData(rImg, 0, 0);

    const map = new THREE.CanvasTexture(albedoCanvas);
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = THREE.RepeatWrapping;
    map.repeat.set(repeatX, repeatY);
    map.colorSpace = THREE.SRGBColorSpace;
    this.trackTex(map);

    const roughnessMap = new THREE.CanvasTexture(roughCanvas);
    roughnessMap.wrapS = THREE.RepeatWrapping;
    roughnessMap.wrapT = THREE.RepeatWrapping;
    roughnessMap.repeat.set(repeatX, repeatY);
    this.trackTex(roughnessMap);

    const normalMap = this.createNormalMapFromHeight(height, size, 2.2, repeatX, repeatY);

    return { map, normalMap, roughnessMap };
  }

  private createBarkPbrMaps(): PbrMapSet {
    const size = 256;
    const albedoCanvas = document.createElement('canvas');
    albedoCanvas.width = size;
    albedoCanvas.height = size;
    const actx = albedoCanvas.getContext('2d')!;

    const roughCanvas = document.createElement('canvas');
    roughCanvas.width = size;
    roughCanvas.height = size;
    const rctx = roughCanvas.getContext('2d')!;

    const height = new Float32Array(size * size);
    const aImg = actx.createImageData(size, size);
    const rImg = rctx.createImageData(size, size);

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        // Vertical bark furrows
        const furrow = this.fbm(x * 0.14, y * 0.025, 3);
        const detail = this.fbm(x * 0.25, y * 0.12, 2);
        const hVal = furrow * 0.75 + detail * 0.25;
        height[y * size + x] = hVal;

        const shade = 48 + hVal * 52;
        const idx = (y * size + x) * 4;
        aImg.data[idx] = Math.round(shade * 1.15);
        aImg.data[idx + 1] = Math.round(shade * 0.84);
        aImg.data[idx + 2] = Math.round(shade * 0.62);
        aImg.data[idx + 3] = 255;

        const roughByte = Math.round(215 + (0.5 - furrow) * 35);
        rImg.data[idx] = roughByte;
        rImg.data[idx + 1] = roughByte;
        rImg.data[idx + 2] = roughByte;
        rImg.data[idx + 3] = 255;
      }
    }

    actx.putImageData(aImg, 0, 0);
    rctx.putImageData(rImg, 0, 0);

    const map = new THREE.CanvasTexture(albedoCanvas);
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = THREE.RepeatWrapping;
    map.repeat.set(2, 3);
    map.colorSpace = THREE.SRGBColorSpace;
    this.trackTex(map);

    const roughnessMap = new THREE.CanvasTexture(roughCanvas);
    roughnessMap.wrapS = THREE.RepeatWrapping;
    roughnessMap.wrapT = THREE.RepeatWrapping;
    roughnessMap.repeat.set(2, 3);
    this.trackTex(roughnessMap);

    const normalMap = this.createNormalMapFromHeight(height, size, 3.0, 2, 3);
    return { map, normalMap, roughnessMap };
  }

  private createRuneRingTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, 512, 512);

    const cx = 256;
    const cy = 256;
    ctx.strokeStyle = 'rgba(105, 245, 255, 0.92)';
    ctx.shadowColor = '#00eaff';
    ctx.shadowBlur = 12;

    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy, 224, 0, Math.PI * 2);
    ctx.stroke();

    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy, 182, 0, Math.PI * 2);
    ctx.stroke();

    ctx.lineWidth = 3;
    const glyphs = 24;
    for (let i = 0; i < glyphs; i++) {
      const a = (i / glyphs) * Math.PI * 2;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(a);
      ctx.beginPath();
      ctx.moveTo(0, -216);
      ctx.lineTo(0, -190);
      if (i % 2 === 0) {
        ctx.moveTo(-7, -208);
        ctx.lineTo(7, -198);
      } else {
        ctx.moveTo(0, -212);
        ctx.lineTo(8, -203);
        ctx.lineTo(0, -194);
      }
      ctx.stroke();
      ctx.restore();
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return this.trackTex(tex);
  }

  private createSealBarrierTexture(): THREE.CanvasTexture {
    const size = 512;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, size, size);

    // Subtle warm-amber to cyan energy wash
    const bg = ctx.createRadialGradient(256, 256, 24, 256, 256, 256);
    bg.addColorStop(0, 'rgba(255, 168, 72, 0.34)');
    bg.addColorStop(0.55, 'rgba(255, 118, 48, 0.18)');
    bg.addColorStop(1, 'rgba(0, 234, 255, 0.08)');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, size, size);

    // Diagonal arcane lattice lines
    ctx.strokeStyle = 'rgba(255, 194, 110, 0.42)';
    ctx.lineWidth = 2;
    for (let i = -size; i < size * 2; i += 44) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + size, size);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(i, size);
      ctx.lineTo(i + size, 0);
      ctx.stroke();
    }

    // Center magic seal circles & rune ticks
    ctx.save();
    ctx.translate(256, 256);
    ctx.strokeStyle = 'rgba(255, 212, 130, 0.88)';
    ctx.shadowColor = '#ff8b3d';
    ctx.shadowBlur = 14;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(0, 0, 170, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(98, 244, 255, 0.72)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, 132, 0, Math.PI * 2);
    ctx.stroke();

    for (let i = 0; i < 16; i++) {
      ctx.save();
      ctx.rotate((i / 16) * Math.PI * 2);
      ctx.beginPath();
      ctx.moveTo(0, -162);
      ctx.lineTo(0, -140);
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return this.trackTex(tex);
  }

  private createPortalVortexTexture(): THREE.CanvasTexture {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, size, size);

    const cx = 128;
    const cy = 128;
    const rg = ctx.createRadialGradient(cx, cy, 8, cx, cy, 120);
    rg.addColorStop(0.0, 'rgba(185, 252, 255, 0.65)');
    rg.addColorStop(0.45, 'rgba(0, 224, 255, 0.42)');
    rg.addColorStop(0.8, 'rgba(0, 140, 210, 0.16)');
    rg.addColorStop(1.0, 'rgba(0, 80, 140, 0)');
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, size, size);

    ctx.save();
    ctx.translate(cx, cy);
    for (let arm = 0; arm < 4; arm++) {
      ctx.save();
      ctx.rotate((arm * Math.PI) / 2);
      ctx.strokeStyle = 'rgba(130, 248, 255, 0.58)';
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (let t = 0; t <= 28; t++) {
        const a = t * 0.16;
        const r = 12 + t * 3.6;
        const px = Math.cos(a) * r;
        const py = Math.sin(a) * r;
        if (t === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return this.trackTex(tex);
  }

  private buildMountainRangeMesh(
    width: number,
    depth: number,
    segX: number,
    segZ: number,
    maxHeight: number,
    seedOffset: number,
    lowColor: THREE.Color,
    highColor: THREE.Color,
  ): THREE.Mesh {
    const geo = new THREE.PlaneGeometry(width, depth, segX, segZ);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    const tmp = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const nz = (z + depth * 0.5) / depth; // 0 (back) .. 1 (front)
      const edgeMask = Math.sin(Math.min(1, Math.max(0, nz)) * Math.PI);
      const n1 = this.fbm((x + seedOffset) * 0.022, (z + seedOffset) * 0.025, 4);
      const ridge = 1 - Math.abs(n1 * 2 - 1); // ridged noise for natural mountain crests
      const h = Math.pow(ridge, 1.35) * maxHeight * edgeMask;

      pos.setY(i, h);
      const t = Math.min(1, h / Math.max(1, maxHeight * 0.75));
      tmp.copy(lowColor).lerp(highColor, t);
      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    this.trackGeo(geo);

    const mat = this.trackMat(
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.96,
        metalness: 0.0,
      }),
    );

    return new THREE.Mesh(geo, mat);
  }

  private buildSkyAndHorizon(): void {
    // Rich sunlit fantasy sky dome
    const skyCanvas = document.createElement('canvas');
    skyCanvas.width = 16;
    skyCanvas.height = 256;
    const sctx = skyCanvas.getContext('2d')!;
    const grad = sctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0.0, '#1350a0');
    grad.addColorStop(0.32, '#2c84d6');
    grad.addColorStop(0.55, '#82cbf5');
    grad.addColorStop(0.66, '#d9f0fa');
    grad.addColorStop(0.75, '#f4e8ca');
    grad.addColorStop(1.0, '#30485c');
    sctx.fillStyle = grad;
    sctx.fillRect(0, 0, 16, 256);
    const skyTex = this.trackTex(new THREE.CanvasTexture(skyCanvas));
    skyTex.colorSpace = THREE.SRGBColorSpace;

    const skyDome = new THREE.Mesh(
      this.trackGeo(new THREE.SphereGeometry(240, 24, 16)),
      this.trackMat(
        new THREE.MeshBasicMaterial({
          map: skyTex,
          side: THREE.BackSide,
          depthWrite: false,
          fog: false,
        }),
      ),
    );
    this.group.add(skyDome);

    // Bioluminescent cyan-violet grove in far right valley (01_home_screen.png)
    const groveMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x2de8ff,
        transparent: true,
        opacity: 0.45,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    const groveGlow = new THREE.Mesh(this.trackGeo(new THREE.CircleGeometry(15, 24)), groveMat);
    groveGlow.rotation.x = -Math.PI / 2;
    groveGlow.position.set(38, -17.4, -88);
    this.group.add(groveGlow);

    // Distant dark citadel silhouette on far horizon ridge (01_home_screen.png)
    const castleMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0x2b3648 }));
    const castleGroup = new THREE.Group();
    castleGroup.position.set(46, -12, -142);
    const mainKeep = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(10, 18, 8)), castleMat);
    mainKeep.position.y = 9;
    const mainSpire = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(4.5, 16, 5)), castleMat);
    mainSpire.position.y = 25;
    const towerL = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(2.8, 14, 5)), castleMat);
    towerL.position.set(-7, 16, 1);
    const towerR = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(2.8, 14, 5)), castleMat);
    towerR.position.set(7, 16, -1);
    castleGroup.add(mainKeep, mainSpire, towerL, towerR);
    this.group.add(castleGroup);

    // Multi-layered procedural mountain ridges (replaces ConeGeometry cones)
    const nearRidge = this.buildMountainRangeMesh(
      260,
      58,
      54,
      14,
      34,
      17,
      new THREE.Color(0x3a5452),
      new THREE.Color(0x6c8ba1),
    );
    nearRidge.position.set(0, -24, -120);
    this.group.add(nearRidge);

    const farRidge = this.buildMountainRangeMesh(
      340,
      72,
      64,
      14,
      54,
      93,
      new THREE.Color(0x5b7c96),
      new THREE.Color(0x9fc4de),
    );
    farRidge.position.set(0, -22, -168);
    this.group.add(farRidge);

    // Side horizon ridges framing the canyon
    const leftRidge = this.buildMountainRangeMesh(
      140,
      52,
      28,
      10,
      36,
      211,
      new THREE.Color(0x436062),
      new THREE.Color(0x7d9bb0),
    );
    leftRidge.rotation.y = Math.PI * 0.42;
    leftRidge.position.set(-108, -22, -72);
    this.group.add(leftRidge);

    const rightRidge = this.buildMountainRangeMesh(
      140,
      52,
      28,
      10,
      38,
      317,
      new THREE.Color(0x436062),
      new THREE.Color(0x7d9bb0),
    );
    rightRidge.rotation.y = -Math.PI * 0.42;
    rightRidge.position.set(108, -22, -72);
    this.group.add(rightRidge);

    // 3 Glowing Cyan Ancient Rune Rings in the sky (y = 25..45, z = -70..-110)
    const ringTex = this.createRuneRingTexture();
    const skyRingConfigs: Array<{ pos: [number, number, number]; radius: number; tilt: number; speed: number }> = [
      { pos: [13, 36, -74], radius: 13.5, tilt: 0.35, speed: 0.22 },
      { pos: [16, 28, -90], radius: 10.5, tilt: 0.28, speed: -0.18 },
      { pos: [19, 43, -106], radius: 8.2, tilt: 0.22, speed: 0.14 },
    ];
    for (let i = 0; i < skyRingConfigs.length; i++) {
      const cfg = skyRingConfigs[i];
      const mat = this.trackMat(
        new THREE.MeshBasicMaterial({
          map: ringTex,
          color: 0x62f4ff,
          transparent: true,
          opacity: 0.92 - i * 0.2,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          depthWrite: false,
          fog: false,
        }),
      );
      const mesh = new THREE.Mesh(
        this.trackGeo(new THREE.PlaneGeometry(cfg.radius * 2, cfg.radius * 2)),
        mat,
      );
      mesh.position.set(...cfg.pos);
      mesh.rotation.x = Math.PI * 0.5 - cfg.tilt;
      this.group.add(mesh);
      this.skyRings.push({ mesh, speedY: cfg.speed });
    }
  }

  private buildArea1RuinCliff(): void {
    const stoneMaps = this.createStonePbrMaps(5, 6);
    const stoneMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: stoneMaps.map,
        normalMap: stoneMaps.normalMap,
        normalScale: new THREE.Vector2(0.85, 0.85),
        roughnessMap: stoneMaps.roughnessMap,
        roughness: 0.92,
        metalness: 0.05,
      }),
    );
    const mossStoneMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: stoneMaps.map,
        normalMap: stoneMaps.normalMap,
        color: 0xc2ccd4,
        roughness: 0.9,
        metalness: 0.05,
      }),
    );
    const cliffRockMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x3b424c,
        roughness: 0.96,
      }),
    );
    const mossMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x4b7738,
        roughness: 0.9,
      }),
    );

    // Single 260x260 continuous terrain mesh (Area 1 cliff -> winding river ravine -> Area 3 forest -> dunes & valley)
    this.buildContinuousTerrain();

    // Flush stone courtyard inlay on Area 1 (y = 0.015, zero floating box)
    const area1Inlay = new THREE.Mesh(
      this.trackGeo(new THREE.PlaneGeometry(18.5, 20.8)),
      stoneMat,
    );
    area1Inlay.rotation.x = -Math.PI / 2;
    area1Inlay.position.set(0, 0.015, -7.2);
    area1Inlay.receiveShadow = true;
    this.group.add(area1Inlay);

    // Subtle carved rune inlay near starting spot
    const floorRuneMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: this.createRuneRingTexture(),
        color: 0x48e8ff,
        transparent: true,
        opacity: 0.25,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    const floorRune = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(5.2, 5.2)), floorRuneMat);
    floorRune.rotation.x = -Math.PI / 2;
    floorRune.position.set(0, 0.028, -3.5);
    this.group.add(floorRune);

    // Mossy broken ancient stone arch framing the left edge (matching 01_home_screen.png, clear of center path)
    const ruinCluster = new THREE.Group();
    ruinCluster.position.set(-6.9, 0, -6.8);
    ruinCluster.rotation.y = 0.42;

    const plinthL = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.3, 0.45, 1.4)), mossStoneMat);
    plinthL.position.set(-1.15, 0.225, 0);
    plinthL.receiveShadow = true;

    const brokenColL = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.45, 0.54, 3.3, 8)), mossStoneMat);
    brokenColL.position.set(-1.15, 2.05, 0);
    brokenColL.castShadow = true;
    brokenColL.receiveShadow = true;

    const brokenColR = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.42, 0.52, 2.7, 8)), mossStoneMat);
    brokenColR.position.set(1.15, 1.35, 0);
    brokenColR.castShadow = true;
    brokenColR.receiveShadow = true;

    const archLintel = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(3.2, 0.72, 1.25)), mossStoneMat);
    archLintel.position.set(-0.15, 3.62, 0);
    archLintel.rotation.z = 0.08;
    archLintel.castShadow = true;

    const ruinMossGeo = this.createFoliageClusterGeo(77);
    const ruinMoss1 = new THREE.Mesh(ruinMossGeo, mossMat);
    ruinMoss1.position.set(-0.85, 4.02, 0.08);
    ruinMoss1.scale.set(0.85, 0.28, 0.65);
    const ruinMoss2 = new THREE.Mesh(ruinMossGeo, mossMat);
    ruinMoss2.position.set(0.55, 3.85, -0.08);
    ruinMoss2.scale.set(0.6, 0.22, 0.55);
    const ruinRock1 = new THREE.Mesh(this.trackGeo(new THREE.DodecahedronGeometry(0.58, 0)), cliffRockMat);
    ruinRock1.position.set(-1.95, 0.25, 0.85);
    ruinRock1.scale.set(1.2, 0.65, 1.0);

    ruinCluster.add(plinthL, brokenColL, brokenColR, archLintel, ruinMoss1, ruinMoss2, ruinRock1);
    this.group.add(ruinCluster);
    this.aabbColliders.push({ minX: -8.6, maxX: -5.2, minZ: -8.4, maxZ: -5.2 });

    // Invisible safety boundary colliders around Area 1 (keeps right/front cliff vista wide open)
    const safetyBounds: Array<[number, number, number, number]> = [
      [-9.5, -7, 0.9, 21.6],
      [9.5, -7, 0.9, 21.6],
      [0, 3.6, 19.8, 0.8],
      [-6.3, -17.6, 7.2, 0.8],
      [6.3, -17.6, 7.2, 0.8],
    ];
    for (const [wx, wz, ww, wd] of safetyBounds) {
      this.aabbColliders.push({
        minX: wx - ww * 0.5,
        maxX: wx + ww * 0.5,
        minZ: wz - wd * 0.5,
        maxZ: wz + wd * 0.5,
      });
    }

    // Low boulders along left/back cliff edge only (keep right-front cliff clean for 01_home_screen.png view)
    const cliffBoulders: Array<[number, number, number]> = [
      [-8.8, 1.5, 0.75],
      [-8.7, -15.8, 0.6],
    ];
    for (const [bx, bz, bsc] of cliffBoulders) {
      const boulder = new THREE.Mesh(this.trackGeo(new THREE.DodecahedronGeometry(0.55, 0)), cliffRockMat);
      boulder.position.set(bx, 0.2 * bsc, bz);
      boulder.scale.set(bsc * 1.2, bsc * 0.65, bsc);
      boulder.rotation.y = bx * 0.7;
      boulder.receiveShadow = true;
      this.group.add(boulder);
    }
  }

  private sampleTerrainVisualHeight(x: number, z: number): number {
    const noise = (this.fbm(x * 0.055 + 5, z * 0.055 + 13, 4) - 0.5) * 3.0;

    // Area 1 plateau (x: -10..10, z: +4..-18) -> drops to deep valley (-18) outside
    if (z <= 4.5 && z >= -18.0) {
      const dx = Math.max(0, Math.abs(x) - 10.0);
      if (dx === 0 && z <= 4.0) return 0.0;
      const slope = Math.min(1, dx / 9.5);
      return -18.0 * Math.pow(slope, 1.1) + noise * slope;
    }

    // Area 2 canyon (z: -18..-34) -> drops steeply into y = -18 river valley
    if (z < -18.0 && z > -34.0) {
      const distEdge = Math.min(Math.abs(z + 18.0), Math.abs(z + 34.0));
      const t = Math.min(1, distEdge / 3.8);
      const base = -18.0 * (1 - Math.pow(1 - t, 2));
      return base + noise * 0.65;
    }

    // Area 3 forest plaza (x: -16..16, z: -34..-66) -> surrounded by gentle earthen slopes
    if (z <= -34.0 && z >= -66.5) {
      const dx = Math.max(0, Math.abs(x) - 16.0);
      if (dx === 0) return 0.0;
      const slope = Math.min(1, dx / 12.0);
      return -17.5 * slope + noise * slope;
    }

    // Distant vista: continuous valley floor at y = -18 with subtle rolling hills
    if (z < -66.5) {
      const dz = Math.min(1, (-66.5 - z) / 14.0);
      const hillRise = Math.abs(x) < 22 ? (1 - dz) * 0.0 + dz * -16.5 : -17.5;
      return hillRise + noise * 1.1;
    }

    const backDz = Math.min(1, (z - 4.5) / 12.0);
    return -18.0 * backDz + noise * backDz;
  }

  private buildContinuousTerrain(): void {
    const width = 260;
    const depth = 260;
    const segX = 128;
    const segZ = 128;
    const geo = new THREE.PlaneGeometry(width, depth, segX, segZ);
    geo.rotateX(-Math.PI / 2);
    // Center around z = -55 so it spans z = +75 to z = -185
    geo.translate(0, 0, -55);

    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    const turfColor = new THREE.Color(0x416c36);
    const dirtColor = new THREE.Color(0x63523d);
    const cliffColor = new THREE.Color(0x4a525d);
    const riverBedColor = new THREE.Color(0x28434e);
    const desertColor = new THREE.Color(0xa6895b);
    const tmp = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = this.sampleTerrainVisualHeight(x, z);
      pos.setY(i, y);

      if (y < -15.5) {
        // Distant desert dunes on far left (-X, -Z) matching 01_home_screen.png
        if (x < -22 && z < -55) {
          tmp.copy(desertColor).lerp(turfColor, 0.2);
        } else if (z < -18 && z > -36) {
          tmp.copy(riverBedColor);
        } else {
          const blend = this.fbm(x * 0.06, z * 0.06, 3);
          tmp.copy(turfColor).lerp(dirtColor, Math.max(0, (0.45 - blend) * 1.1));
        }
      } else if (y < -1.2 || (z >= -18.5 && z <= 4.5 && Math.abs(x) > 9.6)) {
        tmp.copy(cliffColor).lerp(dirtColor, 0.28);
      } else {
        const blend = this.fbm(x * 0.12, z * 0.12, 3);
        tmp.copy(turfColor).lerp(dirtColor, Math.max(0, (0.48 - blend) * 1.4));
      }
      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    this.trackGeo(geo);

    const grassMaps = this.createGrassPbrMaps(26, 26);
    const terrainMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: grassMaps.map,
        normalMap: grassMaps.normalMap,
        normalScale: new THREE.Vector2(0.7, 0.7),
        roughnessMap: grassMaps.roughnessMap,
        vertexColors: true,
        roughness: 0.94,
        metalness: 0.0,
      }),
    );

    const terrainMesh = new THREE.Mesh(geo, terrainMat);
    terrainMesh.receiveShadow = true;
    this.group.add(terrainMesh);
  }

  private buildArea2WireCanyon(): void {
    // Winding blue river through the canyon & downstream valley (matching 01_home_screen.png)
    const riverPoints = [
      new THREE.Vector3(-120, -17.1, -25),
      new THREE.Vector3(-45, -17.1, -26),
      new THREE.Vector3(0, -17.1, -26),
      new THREE.Vector3(28, -17.1, -29),
      new THREE.Vector3(46, -17.1, -55),
      new THREE.Vector3(34, -17.1, -92),
      new THREE.Vector3(58, -17.1, -135),
    ];
    const curve = new THREE.CatmullRomCurve3(riverPoints);
    const segments = 64;
    const riverGeo = new THREE.BufferGeometry();
    const rVerts: number[] = [];
    const rIndices: number[] = [];
    const halfWidth = 6.5;

    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const pt = curve.getPoint(t);
      const tan = curve.getTangent(t).normalize();
      const side = new THREE.Vector3(-tan.z, 0, tan.x).multiplyScalar(halfWidth);
      rVerts.push(pt.x - side.x, pt.y, pt.z - side.z);
      rVerts.push(pt.x + side.x, pt.y, pt.z + side.z);
      if (i < segments) {
        const b = i * 2;
        rIndices.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
      }
    }
    riverGeo.setAttribute('position', new THREE.Float32BufferAttribute(rVerts, 3));
    riverGeo.setIndex(rIndices);
    riverGeo.computeVertexNormals();
    this.trackGeo(riverGeo);

    const riverMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x268cb3,
        emissive: 0x0d3d52,
        emissiveIntensity: 0.4,
        roughness: 0.16,
        metalness: 0.28,
        transparent: true,
        opacity: 0.9,
      }),
    );
    const riverMesh = new THREE.Mesh(riverGeo, riverMat);
    this.group.add(riverMesh);

    const mistMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xb0eaf7,
        transparent: true,
        opacity: 0.16,
        depthWrite: false,
      }),
    );
    const mist = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(96, 16)), mistMat);
    mist.rotation.x = -Math.PI / 2;
    mist.position.set(0, -14.2, -26);
    this.group.add(mist);

    // Floating Wire Anchor at (0, 6.5, -26)
    const anchorGroup = new THREE.Group();
    anchorGroup.position.copy(this.wireAnchorPos);

    const crystalMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x7ef8ff,
        emissive: 0x00eaff,
        emissiveIntensity: 1.6,
        roughness: 0.2,
      }),
    );
    this.wireCrystal = new THREE.Mesh(this.trackGeo(new THREE.OctahedronGeometry(0.42, 0)), crystalMat);
    anchorGroup.add(this.wireCrystal);

    const ringMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x00eaff,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      }),
    );
    const outerRing = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(0.88, 0.055, 8, 28)), ringMat);
    const innerRing = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(0.62, 0.04, 8, 24)), ringMat);
    innerRing.rotation.x = Math.PI * 0.35;
    anchorGroup.add(outerRing, innerRing);
    this.wireRings.push(outerRing, innerRing);

    this.group.add(anchorGroup);
  }

  private createFoliageClusterGeo(seed: number): THREE.BufferGeometry {
    const geo = new THREE.IcosahedronGeometry(1.0, 1);
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      const n = 0.8 + 0.38 * this.hash2D(vx * 7.3 + seed, vz * 9.1 + vy * 5.7);
      pos.setXYZ(i, vx * n, vy * n * 0.68, vz * n);
    }
    geo.computeVertexNormals();
    return this.trackGeo(geo);
  }

  private buildArea3ForestRuins(): void {
    const stoneMaps = this.createStonePbrMaps(4, 7);
    const barkMaps = this.createBarkPbrMaps();
    const pathMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: stoneMaps.map,
        normalMap: stoneMaps.normalMap,
        normalScale: new THREE.Vector2(0.95, 0.95),
        roughnessMap: stoneMaps.roughnessMap,
        roughness: 0.88,
        metalness: 0.05,
      }),
    );
    const trunkMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: barkMaps.map,
        normalMap: barkMaps.normalMap,
        roughnessMap: barkMaps.roughnessMap,
        roughness: 0.94,
        metalness: 0.0,
      }),
    );

    const canopyMats = [
      this.trackMat(new THREE.MeshStandardMaterial({ color: 0x2c5c29, roughness: 0.88 })),
      this.trackMat(new THREE.MeshStandardMaterial({ color: 0x3b7233, roughness: 0.86 })),
      this.trackMat(new THREE.MeshStandardMaterial({ color: 0x4d8739, roughness: 0.84 })),
    ];
    const canopyClusterGeos = [
      this.createFoliageClusterGeo(11),
      this.createFoliageClusterGeo(29),
      this.createFoliageClusterGeo(47),
    ];

    const pillarMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: stoneMaps.map,
        normalMap: stoneMaps.normalMap,
        color: 0xc8d0d8,
        roughness: 0.88,
        metalness: 0.05,
      }),
    );

    // Flush weathered stone road & arena plaza inlays (y = 0.015)
    const plazaPath = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(6.8, 28)), pathMat);
    plazaPath.rotation.x = -Math.PI / 2;
    plazaPath.position.set(0, 0.015, -49);
    plazaPath.receiveShadow = true;
    this.group.add(plazaPath);

    const plazaCircle = new THREE.Mesh(
      this.trackGeo(new THREE.CircleGeometry(8.7, 28)),
      pathMat,
    );
    plazaCircle.rotation.x = -Math.PI / 2;
    plazaCircle.position.set(0, 0.018, -51);
    plazaCircle.receiveShadow = true;
    this.group.add(plazaCircle);

    // Perimeter invisible barrier walls along Area 3 edges (keeping bridge entry z=-34 open)
    this.aabbColliders.push(
      { minX: -16.8, maxX: -14.8, minZ: -66.5, maxZ: -33.5 },
      { minX: 14.8, maxX: 16.8, minZ: -66.5, maxZ: -33.5 },
      { minX: -16.5, maxX: 16.5, minZ: -66.8, maxZ: -64.8 },
      { minX: -16.2, maxX: -4.2, minZ: -34.6, maxZ: -33.4 },
      { minX: 4.2, maxX: 16.2, minZ: -34.6, maxZ: -33.4 },
    );

    // Organic multi-branched trees with layered asymmetric foliage clusters (NO ball trees)
    const treePositions: Array<[number, number, number]> = [
      [-12.8, -37.5, 1.08],
      [12.8, -37.5, 1.02],
      [-13.4, -44.0, 1.24],
      [13.4, -44.5, 1.15],
      [-13.0, -52.0, 1.28],
      [13.2, -52.5, 1.2],
      [-12.6, -59.5, 1.15],
      [12.6, -59.5, 1.24],
      [-7.8, -63.8, 1.1],
      [7.8, -63.8, 1.12],
    ];
    for (let i = 0; i < treePositions.length; i++) {
      const [tx, tz, sc] = treePositions[i];
      const tree = new THREE.Group();
      tree.position.set(tx, 0, tz);
      tree.rotation.y = (i * 1.17) % (Math.PI * 2);

      // Lower & slightly bent upper trunk
      const lowerTrunk = new THREE.Mesh(
        this.trackGeo(new THREE.CylinderGeometry(0.34 * sc, 0.54 * sc, 2.5 * sc, 8)),
        trunkMat,
      );
      lowerTrunk.position.y = 1.25 * sc;
      lowerTrunk.rotation.z = (i % 2 === 0 ? 1 : -1) * 0.04;
      lowerTrunk.castShadow = true;
      lowerTrunk.receiveShadow = true;

      const upperTrunk = new THREE.Mesh(
        this.trackGeo(new THREE.CylinderGeometry(0.2 * sc, 0.34 * sc, 2.3 * sc, 7)),
        trunkMat,
      );
      upperTrunk.position.set((i % 2 === 0 ? -0.14 : 0.14) * sc, 3.3 * sc, 0.08 * sc);
      upperTrunk.rotation.z = (i % 2 === 0 ? -1 : 1) * 0.1;
      upperTrunk.castShadow = true;

      // Two angled side branches
      const branchA = new THREE.Mesh(
        this.trackGeo(new THREE.CylinderGeometry(0.09 * sc, 0.17 * sc, 1.8 * sc, 6)),
        trunkMat,
      );
      branchA.position.set(0.55 * sc, 3.6 * sc, 0.22 * sc);
      branchA.rotation.z = -0.72;
      branchA.rotation.x = 0.25;

      const branchB = new THREE.Mesh(
        this.trackGeo(new THREE.CylinderGeometry(0.08 * sc, 0.15 * sc, 1.6 * sc, 6)),
        trunkMat,
      );
      branchB.position.set(-0.5 * sc, 3.4 * sc, -0.28 * sc);
      branchB.rotation.z = 0.68;
      branchB.rotation.x = -0.3;

      tree.add(lowerTrunk, upperTrunk, branchA, branchB);

      // 4 overlapping flattened asymmetric foliage clusters
      const clusterSpecs: Array<[number, number, number, number, number, number]> = [
        [0, 5.1 * sc, 0, 2.15 * sc, 1.35 * sc, 1.95 * sc],
        [1.15 * sc, 4.35 * sc, 0.45 * sc, 1.55 * sc, 1.05 * sc, 1.45 * sc],
        [-1.05 * sc, 4.25 * sc, -0.55 * sc, 1.6 * sc, 1.0 * sc, 1.5 * sc],
        [0.15 * sc, 5.65 * sc, -0.35 * sc, 1.35 * sc, 0.95 * sc, 1.25 * sc],
      ];
      clusterSpecs.forEach(([cx, cy, cz, sx, sy, sz], cIdx) => {
        const leaf = new THREE.Mesh(
          canopyClusterGeos[(i + cIdx) % canopyClusterGeos.length],
          canopyMats[(i + cIdx) % canopyMats.length],
        );
        leaf.position.set(cx, cy, cz);
        leaf.scale.set(sx, sy, sz);
        leaf.rotation.y = cIdx * 1.4;
        leaf.castShadow = cIdx === 0;
        leaf.receiveShadow = true;
        tree.add(leaf);
      });

      this.group.add(tree);
      this.circleColliders.push({ x: tx, z: tz, radius: 0.72 * sc });
    }

    // InstancedMesh grass tufts, mossy stones, and fallen logs for rich ground detail at 60fps
    this.buildInstancedGroundDetails(barkMaps);

    // Broken ancient pillars framing the arena
    const pillarConfigs: Array<[number, number, number]> = [
      [-9.2, -41.5, 3.2],
      [9.2, -41.5, 2.5],
      [-10.4, -55.0, 3.8],
      [10.4, -55.0, 2.9],
    ];
    for (const [px, pz, h] of pillarConfigs) {
      const col = new THREE.Mesh(
        this.trackGeo(new THREE.CylinderGeometry(0.55, 0.65, h, 10)),
        pillarMat,
      );
      col.position.set(px, h * 0.5, pz);
      col.castShadow = true;
      col.receiveShadow = true;

      const plinth = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.5, 0.4, 1.5)), pillarMat);
      plinth.position.set(px, 0.2, pz);
      plinth.receiveShadow = true;

      this.group.add(col, plinth);
      this.circleColliders.push({ x: px, z: pz, radius: 0.85 });
    }

    // Clear Gate at (0, 0, -63)
    const gateGroup = new THREE.Group();
    gateGroup.position.copy(this.clearGatePos);

    const obeliskL = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.0, 4.6, 1.0)), pillarMat);
    obeliskL.position.set(-2.3, 2.3, 0);
    obeliskL.castShadow = true;
    const obeliskR = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.0, 4.6, 1.0)), pillarMat);
    obeliskR.position.set(2.3, 2.3, 0);
    obeliskR.castShadow = true;
    const gateArch = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(6.0, 0.8, 1.2)), pillarMat);
    gateArch.position.set(0, 4.8, 0);
    gateArch.castShadow = true;

    // Arcane rune-lattice energy seal barrier (replaces solid flat slab)
    this.gateSealTex = this.createSealBarrierTexture();
    this.gateSealMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: this.gateSealTex,
        transparent: true,
        opacity: 0.82,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    this.gateSealBarMesh = new THREE.Mesh(
      this.trackGeo(new THREE.PlaneGeometry(3.6, 4.0)),
      this.gateSealMat,
    );
    this.gateSealBarMesh.position.set(0, 2.15, 0);

    // Translucent swirling cyan magic vortex portal (shown when Goblin defeated)
    const vortexTex = this.createPortalVortexTexture();
    this.gatePortalMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: vortexTex,
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    this.gatePortalMesh = new THREE.Mesh(
      this.trackGeo(new THREE.PlaneGeometry(3.6, 4.0)),
      this.gatePortalMat,
    );
    this.gatePortalMesh.position.set(0, 2.15, 0);
    this.gatePortalMesh.visible = false;

    this.gateSealLightRing = new THREE.Mesh(
      this.trackGeo(new THREE.PlaneGeometry(3.1, 3.1)),
      this.trackMat(
        new THREE.MeshBasicMaterial({
          map: vortexTex,
          color: 0x6ef6ff,
          transparent: true,
          opacity: 0.55,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      ),
    );
    this.gateSealLightRing.position.set(0, 2.2, 0.05);
    this.gateSealLightRing.visible = false;

    gateGroup.add(
      obeliskL,
      obeliskR,
      gateArch,
      this.gateSealBarMesh,
      this.gatePortalMesh,
      this.gateSealLightRing,
    );
    this.group.add(gateGroup);
    this.circleColliders.push({ x: -2.3, z: -63, radius: 0.65 });
    this.circleColliders.push({ x: 2.3, z: -63, radius: 0.65 });
  }

  private createGrassBladeTexture(): THREE.CanvasTexture {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, size, size);

    const blades: Array<{ bx: number; tx: number; ty: number; w: number; bend: number }> = [
      { bx: 38, tx: 16, ty: 56, w: 14, bend: -12 },
      { bx: 72, tx: 60, ty: 24, w: 16, bend: -6 },
      { bx: 108, tx: 114, ty: 10, w: 18, bend: 4 },
      { bx: 142, tx: 148, ty: 28, w: 16, bend: 8 },
      { bx: 178, tx: 196, ty: 18, w: 16, bend: 12 },
      { bx: 214, tx: 238, ty: 62, w: 14, bend: 14 },
      { bx: 128, tx: 96, ty: 44, w: 14, bend: -10 },
    ];

    for (const b of blades) {
      const grad = ctx.createLinearGradient(0, size, 0, b.ty);
      grad.addColorStop(0.0, '#1f4918');
      grad.addColorStop(0.55, '#4c8e32');
      grad.addColorStop(1.0, '#8ad953');
      ctx.fillStyle = grad;

      ctx.beginPath();
      ctx.moveTo(b.bx - b.w, size);
      ctx.quadraticCurveTo(b.bx + b.bend, (size + b.ty) * 0.5, b.tx, b.ty);
      ctx.quadraticCurveTo(b.bx + b.bend + b.w * 0.35, (size + b.ty) * 0.52, b.bx + b.w, size);
      ctx.closePath();
      ctx.fill();
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return this.trackTex(tex);
  }

  private createSoftGlowParticleTexture(): THREE.CanvasTexture {
    const size = 64;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0.0, 'rgba(255, 255, 255, 1)');
    g.addColorStop(0.32, 'rgba(148, 248, 255, 0.72)');
    g.addColorStop(0.7, 'rgba(0, 234, 255, 0.18)');
    g.addColorStop(1.0, 'rgba(0, 234, 255, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return this.trackTex(tex);
  }

  private buildInstancedGroundDetails(barkMaps: PbrMapSet): void {
    // 1. Crossed pointed grass blades InstancedMesh (strictly on turf/edges, NEVER on stone paving)
    const bladeA = new THREE.PlaneGeometry(0.62, 0.52);
    bladeA.translate(0, 0.25, 0);
    const bladeB = bladeA.clone();
    bladeB.rotateY(Math.PI * 0.5);

    const posA = bladeA.getAttribute('position').array as Float32Array;
    const posB = bladeB.getAttribute('position').array as Float32Array;
    const normA = bladeA.getAttribute('normal').array as Float32Array;
    const normB = bladeB.getAttribute('normal').array as Float32Array;
    const uvA = bladeA.getAttribute('uv').array as Float32Array;
    const uvB = bladeB.getAttribute('uv').array as Float32Array;
    const idxA = bladeA.getIndex()!.array;
    const idxB = bladeB.getIndex()!.array;

    const mergedPos = new Float32Array(posA.length + posB.length);
    mergedPos.set(posA, 0);
    mergedPos.set(posB, posA.length);
    const mergedNorm = new Float32Array(normA.length + normB.length);
    mergedNorm.set(normA, 0);
    mergedNorm.set(normB, normA.length);
    const mergedUv = new Float32Array(uvA.length + uvB.length);
    mergedUv.set(uvA, 0);
    mergedUv.set(uvB, uvA.length);

    const vOffset = posA.length / 3;
    const mergedIdx = new Uint16Array(idxA.length + idxB.length);
    mergedIdx.set(idxA, 0);
    for (let i = 0; i < idxB.length; i++) mergedIdx[idxA.length + i] = idxB[i] + vOffset;

    const grassGeo = new THREE.BufferGeometry();
    grassGeo.setAttribute('position', new THREE.BufferAttribute(mergedPos, 3));
    grassGeo.setAttribute('normal', new THREE.BufferAttribute(mergedNorm, 3));
    grassGeo.setAttribute('uv', new THREE.BufferAttribute(mergedUv, 2));
    grassGeo.setIndex(new THREE.BufferAttribute(mergedIdx, 1));
    bladeA.dispose();
    bladeB.dispose();
    this.trackGeo(grassGeo);

    const grassBladeTex = this.createGrassBladeTexture();
    const grassMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: grassBladeTex,
        alphaTest: 0.45,
        roughness: 0.85,
        side: THREE.DoubleSide,
      }),
    );

    const grassCoords: Array<[number, number, number]> = [];
    for (let i = 0; i < 420; i++) {
      const rx = (this.hash2D(i * 1.3, 4.7) - 0.5) * 29.6;
      const rz = -35.0 - this.hash2D(i * 2.9, 9.1) * 29.6;
      // Strictly exclude stone plaza circle (r=8.8) and stone road (|x|<3.7)
      const inPlaza = Math.hypot(rx, rz + 51) < 8.95 || Math.abs(rx) < 3.75;
      if (inPlaza) continue;
      const sc = 0.85 + this.hash2D(i * 5.1, 2.3) * 0.85;
      grassCoords.push([rx, rz, sc]);
    }

    const grassInst = new THREE.InstancedMesh(grassGeo, grassMat, grassCoords.length);
    const dummy = new THREE.Object3D();
    const tint = new THREE.Color();
    grassCoords.forEach(([x, z, sc], idx) => {
      dummy.position.set(x, 0, z);
      dummy.rotation.set(0, this.hash2D(idx, 13.7) * Math.PI, 0);
      dummy.scale.set(sc, sc * (0.85 + this.hash2D(idx, 3.1) * 0.45), sc);
      dummy.updateMatrix();
      grassInst.setMatrixAt(idx, dummy.matrix);

      tint.setHSL(0.25 + this.hash2D(idx, 7.7) * 0.04, 0.25, 0.85 + this.hash2D(idx, 19.3) * 0.15);
      grassInst.setColorAt(idx, tint);
    });
    grassInst.instanceMatrix.needsUpdate = true;
    if (grassInst.instanceColor) grassInst.instanceColor.needsUpdate = true;
    this.group.add(grassInst);

    // 2. Mossy pebbles & rocks InstancedMesh (~80 instances)
    const rockGeo = this.trackGeo(new THREE.DodecahedronGeometry(0.32, 0));
    const rockMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x626b73,
        roughness: 0.92,
      }),
    );
    const rockCoords: Array<[number, number, number]> = [];
    for (let i = 0; i < 84; i++) {
      const rx = (this.hash2D(i * 3.7, 17.2) - 0.5) * 29;
      const rz = -35.2 - this.hash2D(i * 4.3, 21.8) * 29;
      if (Math.hypot(rx, rz + 51) < 8.8 || Math.abs(rx) < 3.85) continue;
      rockCoords.push([rx, rz, 0.5 + this.hash2D(i, 91.1) * 1.1]);
    }
    const rockInst = new THREE.InstancedMesh(rockGeo, rockMat, rockCoords.length);
    rockInst.receiveShadow = true;
    rockCoords.forEach(([x, z, sc], idx) => {
      dummy.position.set(x, sc * 0.1, z);
      dummy.rotation.set(
        this.hash2D(idx, 1.1) * 0.6,
        this.hash2D(idx, 2.2) * Math.PI * 2,
        this.hash2D(idx, 3.3) * 0.6,
      );
      dummy.scale.set(sc * 1.2, sc * 0.65, sc);
      dummy.updateMatrix();
      rockInst.setMatrixAt(idx, dummy.matrix);
    });
    rockInst.instanceMatrix.needsUpdate = true;
    this.group.add(rockInst);

    // 3. Fallen mossy logs near forest perimeter
    const logGeo = this.trackGeo(new THREE.CylinderGeometry(0.24, 0.28, 3.0, 8));
    const logMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: barkMaps.map,
        normalMap: barkMaps.normalMap,
        roughness: 0.95,
      }),
    );
    const logs: Array<[number, number, number]> = [
      [-11.2, -39.5, 0.4],
      [11.4, -47.8, -0.55],
      [-11.5, -57.2, 0.72],
      [10.8, -61.5, -0.3],
    ];
    for (const [lx, lz, rotY] of logs) {
      const log = new THREE.Mesh(logGeo, logMat);
      log.position.set(lx, 0.2, lz);
      log.rotation.z = Math.PI * 0.5;
      log.rotation.y = rotY;
      log.castShadow = true;
      log.receiveShadow = true;
      this.group.add(log);
    }
  }

  private buildFloatingMotes(): void {
    const count = 75;
    const positions = new Float32Array(count * 3);
    this.motesBasePos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const x = (Math.random() - 0.5) * 28;
      const y = 0.6 + Math.random() * 6.5;
      const z = 2 - Math.random() * 66;
      positions[i * 3] = x;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = z;
      this.motesBasePos[i * 3] = x;
      this.motesBasePos[i * 3 + 1] = y;
      this.motesBasePos[i * 3 + 2] = z;
    }

    const geo = this.trackGeo(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const glowTex = this.createSoftGlowParticleTexture();
    const mat = this.trackMat(
      new THREE.PointsMaterial({
        map: glowTex,
        color: 0x9cf7ff,
        size: 0.28,
        transparent: true,
        opacity: 0.85,
        alphaTest: 0.01,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.motesPoints = new THREE.Points(geo, mat);
    this.group.add(this.motesPoints);
  }

  setClearGateOpen(open: boolean): void {
    this.gateOpen = open;
    this.gateSealBarMesh.visible = !open;
    this.gatePortalMesh.visible = open;
    this.gateSealLightRing.visible = open;
  }

  isInsideClearGate(pos: THREE.Vector3): boolean {
    if (!this.gateOpen) return false;
    return Math.abs(pos.x - this.clearGatePos.x) < 1.9 && Math.abs(pos.z - this.clearGatePos.z) < 1.3;
  }

  getGroundHeight(x: number, z: number): number {
    // Area 1: x: -10..10, z: +4..-18
    if (x >= -10.15 && x <= 10.15 && z <= 4.15 && z >= -18.8) {
      return 0;
    }
    // Area 3: x: -16..16, z: -33.2..-66
    if (x >= -16.15 && x <= 16.15 && z <= -33.1 && z >= -66.15) {
      return 0;
    }
    return -Infinity;
  }

  resolveHorizontalCollisions(pos: THREE.Vector3, radius: number): void {
    if (pos.y < -1.5) return;

    // Prevent passing through Clear Gate while sealed
    if (!this.gateOpen) {
      const gxMin = -2.2;
      const gxMax = 2.2;
      const gzMin = -63.6;
      const gzMax = -62.4;
      const cx = Math.max(gxMin, Math.min(pos.x, gxMax));
      const cz = Math.max(gzMin, Math.min(pos.z, gzMax));
      const dx = pos.x - cx;
      const dz = pos.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 < radius * radius) {
        if (d2 > 0.000001) {
          const d = Math.sqrt(d2);
          pos.x += (dx / d) * (radius - d);
          pos.z += (dz / d) * (radius - d);
        } else {
          pos.z = gzMax + radius;
        }
      }
    }

    for (const box of this.aabbColliders) {
      const closestX = Math.max(box.minX, Math.min(pos.x, box.maxX));
      const closestZ = Math.max(box.minZ, Math.min(pos.z, box.maxZ));
      const dx = pos.x - closestX;
      const dz = pos.z - closestZ;
      const distSq = dx * dx + dz * dz;
      if (distSq < radius * radius) {
        if (distSq > 0.000001) {
          const dist = Math.sqrt(distSq);
          const push = radius - dist;
          pos.x += (dx / dist) * push;
          pos.z += (dz / dist) * push;
        } else {
          const penLeft = Math.abs(pos.x - box.minX);
          const penRight = Math.abs(box.maxX - pos.x);
          const penBack = Math.abs(pos.z - box.minZ);
          const penFront = Math.abs(box.maxZ - pos.z);
          const minPen = Math.min(penLeft, penRight, penBack, penFront);
          if (minPen === penLeft) pos.x = box.minX - radius;
          else if (minPen === penRight) pos.x = box.maxX + radius;
          else if (minPen === penBack) pos.z = box.minZ - radius;
          else pos.z = box.maxZ + radius;
        }
      }
    }

    for (const c of this.circleColliders) {
      const dx = pos.x - c.x;
      const dz = pos.z - c.z;
      const minD = radius + c.radius;
      const distSq = dx * dx + dz * dz;
      if (distSq < minD * minD && distSq > 0.000001) {
        const dist = Math.sqrt(distSq);
        const push = minD - dist;
        pos.x += (dx / dist) * push;
        pos.z += (dz / dist) * push;
      }
    }
  }

  update(dt: number, elapsed: number): void {
    for (const ring of this.skyRings) {
      ring.mesh.rotation.z += ring.speedY * dt;
    }

    this.wireCrystal.rotation.y += dt * 1.4;
    this.wireCrystal.position.y = Math.sin(elapsed * 2.5) * 0.14;
    if (this.wireRings.length >= 2) {
      this.wireRings[0].rotation.z += dt * 1.1;
      this.wireRings[1].rotation.y -= dt * 1.6;
    }

    if (!this.gateOpen) {
      this.gateSealMat.opacity = 0.68 + Math.sin(elapsed * 3.6) * 0.16;
    } else {
      this.gateSealLightRing.rotation.z += dt * 1.5;
      this.gatePortalMat.opacity = 0.52 + Math.sin(elapsed * 4.5) * 0.14;
    }

    const posAttr = this.motesPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;
    for (let i = 0; i < arr.length / 3; i++) {
      const bx = this.motesBasePos[i * 3];
      const by = this.motesBasePos[i * 3 + 1];
      const bz = this.motesBasePos[i * 3 + 2];
      arr[i * 3] = bx + Math.sin(elapsed * 0.7 + i) * 0.45;
      arr[i * 3 + 1] = by + Math.sin(elapsed * 1.1 + i * 1.7) * 0.35;
      arr[i * 3 + 2] = bz + Math.cos(elapsed * 0.6 + i) * 0.45;
    }
    posAttr.needsUpdate = true;
  }

  dispose(): void {
    for (const t of this.createdTextures) t.dispose();
    for (const m of this.createdMaterials) m.dispose();
    for (const g of this.createdGeometries) g.dispose();
    this.createdTextures.length = 0;
    this.createdMaterials.length = 0;
    this.createdGeometries.length = 0;
  }
}
