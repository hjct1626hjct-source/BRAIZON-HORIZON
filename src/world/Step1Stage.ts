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

export class Step1Stage {
  readonly group = new THREE.Group();
  readonly wireAnchorPos = new THREE.Vector3(...GAME_CONSTANTS.WIRE_ANCHOR_POS);
  readonly clearGatePos = new THREE.Vector3(...GAME_CONSTANTS.CLEAR_GATE_POS);

  private aabbColliders: AABBCollider[] = [];
  private circleColliders: CircleCollider[] = [];
  private skyRings: Array<{ mesh: THREE.Mesh; speedY: number; tiltPhase: number }> = [];
  private wireCrystal!: THREE.Mesh;
  private wireRings: THREE.Mesh[] = [];
  private gatePortalMesh!: THREE.Mesh;
  private gatePortalMat!: THREE.MeshBasicMaterial;
  private gateSealBarMesh!: THREE.Mesh;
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

  private createStoneTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#4e5661';
    ctx.fillRect(0, 0, 256, 256);

    // Flagstone blocks
    ctx.strokeStyle = '#2d333b';
    ctx.lineWidth = 3;
    const rows = 4;
    const rowH = 256 / rows;
    for (let r = 0; r < rows; r++) {
      const y = r * rowH;
      const offset = (r % 2) * 42;
      for (let x = -42; x < 256; x += 85) {
        const shade = 70 + ((r * 13 + x * 7) % 22);
        ctx.fillStyle = `rgb(${shade}, ${shade + 6}, ${shade + 12})`;
        ctx.fillRect(x + offset + 2, y + 2, 81, rowH - 4);
        ctx.strokeRect(x + offset, y, 85, rowH);
      }
    }

    // Subtle moss flecks
    for (let i = 0; i < 160; i++) {
      const mx = (i * 73) % 256;
      const my = (i * 139) % 256;
      ctx.fillStyle = i % 3 === 0 ? 'rgba(84, 128, 66, 0.24)' : 'rgba(32, 37, 45, 0.25)';
      ctx.fillRect(mx, my, 4, 4);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.repeat.set(5, 6);
    return this.trackTex(tex);
  }

  private createGrassGroundTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#4d733d';
    ctx.fillRect(0, 0, 256, 256);

    for (let i = 0; i < 420; i++) {
      const x = (i * 61) % 256;
      const y = (i * 97) % 256;
      ctx.fillStyle =
        i % 3 === 0
          ? 'rgba(104, 148, 68, 0.35)'
          : i % 3 === 1
            ? 'rgba(56, 84, 43, 0.35)'
            : 'rgba(124, 114, 78, 0.24)';
      ctx.fillRect(x, y, 6, 6);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.repeat.set(6, 6);
    return this.trackTex(tex);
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

    // Stylized geometric rune glyphs around ring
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

    // Distant vista: valley forest, bioluminescent cyan grove, dark citadel & mountain silhouettes
    const valleyPlane = new THREE.Mesh(
      this.trackGeo(new THREE.PlaneGeometry(360, 260)),
      this.trackMat(
        new THREE.MeshLambertMaterial({
          color: 0x3b6342,
        }),
      ),
    );
    valleyPlane.rotation.x = -Math.PI / 2;
    valleyPlane.position.set(0, -24, -85);
    this.group.add(valleyPlane);

    // Bioluminescent cyan-violet grove in far right valley (matching 01_home_screen.png)
    const groveMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x2de8ff,
        transparent: true,
        opacity: 0.42,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    const groveGlow = new THREE.Mesh(this.trackGeo(new THREE.CircleGeometry(14, 24)), groveMat);
    groveGlow.rotation.x = -Math.PI / 2;
    groveGlow.position.set(34, -23.5, -86);
    this.group.add(groveGlow);

    // Distant dark citadel silhouette & mountain range
    const mtnMat = this.trackMat(
      new THREE.MeshLambertMaterial({ color: 0x4b637c }),
    );
    const peaks: Array<[number, number, number, number]> = [
      [-65, -140, 26, 38],
      [-28, -148, 20, 32],
      [25, -155, 22, 34],
      [72, -135, 28, 42],
      [-92, -95, 22, 30],
      [96, -90, 24, 34],
    ];
    for (const [px, pz, r, h] of peaks) {
      const m = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(r, h, 6)), mtnMat);
      m.position.set(px, -24 + h * 0.45, pz);
      this.group.add(m);
    }

    // Distant castle silhouette
    const spireMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0x2b3648 }));
    const spire = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(7, 28, 5)), spireMat);
    spire.position.set(38, -2, -136);
    this.group.add(spire);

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
      this.skyRings.push({ mesh, speedY: cfg.speed, tiltPhase: i * 1.3 });
    }
  }

  private buildArea1RuinCliff(): void {
    const stoneTex = this.createStoneTexture();
    const stoneMat = this.trackMat(
      new THREE.MeshLambertMaterial({
        map: stoneTex,
      }),
    );
    const mossStoneMat = this.trackMat(
      new THREE.MeshLambertMaterial({
        color: 0x454f57,
      }),
    );
    const cliffRockMat = this.trackMat(
      new THREE.MeshLambertMaterial({
        color: 0x3b424c,
      }),
    );
    const mossMat = this.trackMat(
      new THREE.MeshLambertMaterial({
        color: 0x527d3c,
      }),
    );

    // Main Area 1 deck: x: -10..+10 (w=20), z: +4..-18 (d=22), top strictly at y = 0
    const area1Base = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(20, 18, 22)),
      stoneMat,
    );
    area1Base.position.set(0, -9, -7);
    area1Base.receiveShadow = true;
    this.group.add(area1Base);

    // Stepped stone cliff trim along edges
    const rim = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(20.5, 0.45, 22.5)), cliffRockMat);
    rim.position.set(0, -0.24, -7);
    rim.receiveShadow = true;
    this.group.add(rim);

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
    floorRune.position.set(0, 0.02, -3.5);
    this.group.add(floorRune);

    // Broken mossy stone arch on left side (frames 01_home_screen.png composition)
    const archGroup = new THREE.Group();
    archGroup.position.set(-5.8, 0, -5.8);
    archGroup.rotation.y = 0.25;

    const pillarL = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.1, 4.4, 1.3)), mossStoneMat);
    pillarL.position.set(-1.3, 2.2, 0);
    pillarL.castShadow = true;
    pillarL.receiveShadow = true;

    const pillarR = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.1, 3.8, 1.3)), mossStoneMat);
    pillarR.position.set(1.3, 1.9, 0);
    pillarR.castShadow = true;
    pillarR.receiveShadow = true;

    const lintel = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(4.0, 0.95, 1.45)), mossStoneMat);
    lintel.position.set(-0.15, 4.25, 0);
    lintel.rotation.z = 0.04;
    lintel.castShadow = true;

    const topCap = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.0, 1.2, 1.3)), mossStoneMat);
    topCap.position.set(-1.05, 5.2, 0);
    topCap.castShadow = true;

    const archMoss = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.6, 0.28, 1.5)), mossMat);
    archMoss.position.set(-0.15, 4.78, 0);

    archGroup.add(pillarL, pillarR, lintel, topCap, archMoss);
    this.group.add(archGroup);
    this.aabbColliders.push({ minX: -7.8, maxX: -3.9, minZ: -7.1, maxZ: -4.4 });

    // Low stone side parapets along x = +-9.5 & back z = +3.5 (leaves front bridge opening clear!)
    const wallSpecs: Array<[number, number, number, number, number]> = [
      [-9.5, 0.7, -7, 0.9, 21.6], // left wall
      [9.5, 0.7, -7, 0.9, 21.6], // right wall
      [0, 0.7, 3.6, 19.8, 0.8], // back wall
      [-6.3, 0.65, -17.6, 7.2, 0.8], // front-left parapet
      [6.3, 0.65, -17.6, 7.2, 0.8], // front-right parapet
    ];
    for (const [wx, wy, wz, ww, wd] of wallSpecs) {
      const m = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(ww, 1.4, wd)), mossStoneMat);
      m.position.set(wx, wy, wz);
      m.castShadow = true;
      m.receiveShadow = true;
      this.group.add(m);
      this.aabbColliders.push({
        minX: wx - ww * 0.5,
        maxX: wx + ww * 0.5,
        minZ: wz - wd * 0.5,
        maxZ: wz + wd * 0.5,
      });
    }

    // Grass tufts around Area 1 edges
    for (let i = 0; i < 18; i++) {
      const gx = i % 2 === 0 ? -8.4 + (i % 5) * 0.6 : 8.4 - (i % 5) * 0.6;
      const gz = 2 - i * 1.05;
      const tuft = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(0.45, 0.55, 5)), mossMat);
      tuft.position.set(gx, 0.26, gz);
      this.group.add(tuft);
    }

    // Broken bridge lip extending slightly at z = -18..-19
    const bridgeStart = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(5.6, 0.7, 1.8)), stoneMat);
    bridgeStart.position.set(0, -0.35, -18.3);
    bridgeStart.receiveShadow = true;
    this.group.add(bridgeStart);
  }

  private buildArea2WireCanyon(): void {
    const stoneMat = this.trackMat(
      new THREE.MeshLambertMaterial({ color: 0x48505b }),
    );
    const canyonFloorMat = this.trackMat(
      new THREE.MeshLambertMaterial({ color: 0x25303b }),
    );

    // Canyon abyss floor at y = -18 (z: -18..-34)
    const abyssFloor = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(44, 2, 18)), canyonFloorMat);
    abyssFloor.position.set(0, -19, -26);
    this.group.add(abyssFloor);

    // Broken bridge lip at Area 3 side (z = -33..-34)
    const bridgeEnd = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(5.6, 0.7, 1.8)), stoneMat);
    bridgeEnd.position.set(0, -0.35, -33.7);
    bridgeEnd.receiveShadow = true;
    this.group.add(bridgeEnd);

    // Floating Wire Anchor at (0, 6.5, -26)
    const anchorGroup = new THREE.Group();
    anchorGroup.position.copy(this.wireAnchorPos);

    const crystalMat = this.trackMat(
      new THREE.MeshLambertMaterial({
        color: 0x7ef8ff,
        emissive: 0x00eaff,
        emissiveIntensity: 1.5,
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

  private buildArea3ForestRuins(): void {
    const grassTex = this.createGrassGroundTexture();
    const stoneTex = this.createStoneTexture();

    const groundMat = this.trackMat(
      new THREE.MeshLambertMaterial({
        map: grassTex,
      }),
    );
    const pathMat = this.trackMat(
      new THREE.MeshLambertMaterial({
        map: stoneTex,
      }),
    );
    const trunkMat = this.trackMat(
      new THREE.MeshLambertMaterial({ color: 0x4c3725 }),
    );
    const foliageMat = this.trackMat(
      new THREE.MeshLambertMaterial({ color: 0x3b6e35 }),
    );
    const foliageLightMat = this.trackMat(
      new THREE.MeshLambertMaterial({ color: 0x559242 }),
    );
    const pillarMat = this.trackMat(
      new THREE.MeshLambertMaterial({ color: 0x626a73 }),
    );

    // Area 3 terrain: x: -16..+16 (w=32), z: -34..-66 (d=32), top strictly at y = 0
    const base = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(32, 18, 32)), groundMat);
    base.position.set(0, -9, -50);
    base.receiveShadow = true;
    this.group.add(base);

    // Central stone ruin road & arena plaza slabs at y = 0.015
    const plazaPath = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(6.8, 0.03, 28)), pathMat);
    plazaPath.position.set(0, 0.015, -49);
    plazaPath.receiveShadow = true;
    this.group.add(plazaPath);

    const plazaCircle = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(8.5, 8.8, 0.03, 24)), pathMat);
    plazaCircle.position.set(0, 0.015, -51);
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

    // Perimeter trees & mossy boulders (outside central 11m combat radius)
    const treePositions: Array<[number, number, number]> = [
      [-12.8, -37.5, 1.1],
      [12.8, -37.5, 1.0],
      [-13.4, -44.0, 1.25],
      [13.4, -44.5, 1.15],
      [-13.0, -52.0, 1.3],
      [13.2, -52.5, 1.2],
      [-12.6, -59.5, 1.15],
      [12.6, -59.5, 1.25],
      [-7.5, -63.8, 1.1],
      [7.5, -63.8, 1.1],
    ];
    for (let i = 0; i < treePositions.length; i++) {
      const [tx, tz, sc] = treePositions[i];
      const tree = new THREE.Group();
      tree.position.set(tx, 0, tz);

      const trunk = new THREE.Mesh(
        this.trackGeo(new THREE.CylinderGeometry(0.32 * sc, 0.52 * sc, 4.4 * sc, 8)),
        trunkMat,
      );
      trunk.position.y = 2.2 * sc;
      trunk.castShadow = true;
      trunk.receiveShadow = true;

      const canopy1 = new THREE.Mesh(
        this.trackGeo(new THREE.DodecahedronGeometry(2.1 * sc, 1)),
        i % 2 === 0 ? foliageMat : foliageLightMat,
      );
      canopy1.position.set(0, 4.9 * sc, 0);
      canopy1.castShadow = true;

      const canopy2 = new THREE.Mesh(
        this.trackGeo(new THREE.DodecahedronGeometry(1.45 * sc, 1)),
        foliageLightMat,
      );
      canopy2.position.set(0.7 * sc, 4.1 * sc, -0.5 * sc);

      tree.add(trunk, canopy1, canopy2);
      this.group.add(tree);
      this.circleColliders.push({ x: tx, z: tz, radius: 0.72 * sc });
    }

    // Broken ancient pillars framing the arena (matching 03_step1_hud_goblin.png forest ruins)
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

    // Sealed lock barrier (hidden when open)
    this.gateSealBarMesh = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(3.6, 3.8, 0.14)),
      this.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xff6e40,
          transparent: true,
          opacity: 0.28,
          side: THREE.DoubleSide,
        }),
      ),
    );
    this.gateSealBarMesh.position.set(0, 2.1, 0);

    // Open cyan portal mesh (shown when Goblin defeated)
    this.gatePortalMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x00eaff,
        transparent: true,
        opacity: 0.62,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    this.gatePortalMesh = new THREE.Mesh(
      this.trackGeo(new THREE.PlaneGeometry(3.5, 4.0)),
      this.gatePortalMat,
    );
    this.gatePortalMesh.position.set(0, 2.15, 0);
    this.gatePortalMesh.visible = false;

    this.gateSealLightRing = new THREE.Mesh(
      this.trackGeo(new THREE.TorusGeometry(1.35, 0.06, 8, 28)),
      this.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0x6ef6ff,
          transparent: true,
          opacity: 0.9,
          blending: THREE.AdditiveBlending,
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
    const mat = this.trackMat(
      new THREE.PointsMaterial({
        color: 0x9cf7ff,
        size: 0.18,
        transparent: true,
        opacity: 0.72,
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
    // Only collide with surface walls/pillars when above chasm fall height
    if (pos.y < -1.5) return;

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
          // Inside AABB: push out via nearest face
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

    if (this.gateOpen) {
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
