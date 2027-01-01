import * as THREE from 'three';
import { GAME_CONSTANTS } from '../types/game';

/** Sky horizon / fog shared color: distant terrain melts into the sky. */
export const SKY_HORIZON_COLOR = 0xe8dfc4;

interface CircleCollider { x: number; z: number; radius: number }
interface Placement { x: number; z: number; y?: number; rotY: number; scale: number; tiltX?: number; tiltZ?: number }

/**
 * Step1.5 stage: single-source heightfield terrain (mesh + getGroundHeight
 * share terrainHeight()), modular environment GLBs via InstancedMesh,
 * morning sky dome, fog-friendly far mountains, wind sway on leaf/grass.
 * Layout: start (0,0,-14.8) -> anchor (0,6.5,-26) -> safe (0,0,-37)
 * -> goblin (0,0,-52) -> gate (0,0,-63), forward -Z.
 */
export class Step1Stage {
  readonly group = new THREE.Group();
  readonly wireAnchorPos = new THREE.Vector3(...GAME_CONSTANTS.WIRE_ANCHOR_POS);
  readonly clearGatePos = new THREE.Vector3(...GAME_CONSTANTS.CLEAR_GATE_POS);

  private colliders: CircleCollider[] = [];
  private gateOpen = false;
  private gatePortal!: THREE.Mesh;
  private gatePortalMat!: THREE.MeshBasicMaterial;
  private gateSeal!: THREE.Mesh;
  private gateSealMat!: THREE.MeshBasicMaterial;
  private anchorCrystal: THREE.Object3D | null = null;
  readonly wirePickupPos = new THREE.Vector3(3.2, 0, -16.8);
  private wirePickupGroup: THREE.Group | null = null;
  private wirePickupCrystal: THREE.Mesh | null = null;
  private wirePickupLight: THREE.PointLight | null = null;
  private gateCrystal: THREE.Object3D | null = null;
  private mistLayers: THREE.Mesh[] = [];
  private cyanLights: THREE.PointLight[] = [];
  private motes!: THREE.Points;
  private motesBase!: Float32Array;
  private windUniform = { value: 0 };
  private disposables: Array<{ dispose: () => void }> = [];
  private rngState = 1234567;

  constructor(envTemplates?: Map<string, THREE.Group>) {
    this.buildSky();
    this.buildTerrain();
    this.buildWaterAndMist();
    if (envTemplates && envTemplates.size > 0) this.placeEnvironment(envTemplates);
    this.buildGateFx();
    this.buildWirePickup();
    this.buildMotes();
  }

  private rand(): number {
    this.rngState = (this.rngState * 1664525 + 1013904223) >>> 0;
    return this.rngState / 4294967296;
  }
  private hash(x: number, y: number): number {
    const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
    return n - Math.floor(n);
  }
  private noise(x: number, y: number): number {
    const ix = Math.floor(x), iy = Math.floor(y);
    const fx = x - ix, fy = y - iy;
    const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
    const a = this.hash(ix, iy), b = this.hash(ix + 1, iy);
    const c = this.hash(ix, iy + 1), d = this.hash(ix + 1, iy + 1);
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
  }
  private fbm(x: number, y: number): number {
    return this.noise(x, y) * 0.55 + this.noise(x * 2.1, y * 2.1) * 0.3 + this.noise(x * 4.3, y * 4.3) * 0.15;
  }
  private smoothstep(a: number, b: number, v: number): number {
    const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
    return t * t * (3 - 2 * t);
  }

  /** Single source of truth: mesh sampling and collision both use this. */
  terrainHeight(x: number, z: number): number {
    const depthBand = this.smoothstep(18.0, 21.0, -z) * (1 - this.smoothstep(30.5, 34.0, -z));
    let h = -13.5 * depthBand;
    const side = Math.max(0, Math.abs(x) - 13);
    h += Math.min(16, side * side * 0.14) * (1 - depthBand * 0.55);
    h += Math.max(0, -z - 68) * 0.55;
    h += Math.max(0, z - 6) * 0.8;
    const pathMask = this.smoothstep(4.5, 11, Math.abs(x));
    const arenaMask = this.smoothstep(9.5, 15, Math.hypot(x, z + 52));
    const startMask = this.smoothstep(6, 12, Math.hypot(x, z + 14));
    h += (this.fbm(x * 0.09 + 7, z * 0.09 + 3) - 0.5) * 2.4 * pathMask * arenaMask * (1 - depthBand);
    h += (this.fbm(x * 0.35, z * 0.35) - 0.5) * 0.35 * pathMask * startMask * (1 - depthBand);
    h += depthBand * (this.fbm(x * 0.15, z * 0.15) - 0.5) * 1.6;
    return h;
  }

  getGroundHeight(x: number, z: number): number {
    return this.terrainHeight(x, z);
  }

  private buildSky(): void {
    const geo = new THREE.SphereGeometry(320, 24, 16);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: {
        top: { value: new THREE.Color(0x3d7dc4) },
        mid: { value: new THREE.Color(0x9fd0ee) },
        horizon: { value: new THREE.Color(SKY_HORIZON_COLOR) },
        sunDir: { value: new THREE.Vector3(18, 20, 14).normalize() },
      },
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `varying vec3 vDir; uniform vec3 top; uniform vec3 mid;
        uniform vec3 horizon; uniform vec3 sunDir;
        void main(){
          float h = clamp(vDir.y, -0.08, 1.0);
          vec3 col = mix(horizon, mid, smoothstep(0.0, 0.22, h));
          col = mix(col, top, smoothstep(0.18, 0.75, h));
          float sun = pow(max(dot(vDir, sunDir), 0.0), 220.0);
          float glow = pow(max(dot(vDir, sunDir), 0.0), 8.0);
          col += vec3(1.0,0.82,0.55)*sun*1.6 + vec3(1.0,0.75,0.45)*glow*0.28;
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    const sky = new THREE.Mesh(geo, mat);
    sky.position.set(0, 0, -40);
    sky.frustumCulled = false;
    this.group.add(sky);
    this.disposables.push(geo, mat);

    const mtnMat = new THREE.MeshStandardMaterial({ color: 0x5d7d8c, roughness: 1, flatShading: true });
    this.disposables.push(mtnMat);
    for (let i = 0; i < 14; i++) {
      const angle = (i / 14) * Math.PI * 2 + this.rand() * 0.3;
      const dist = 150 + this.rand() * 70;
      const hgt = 34 + this.rand() * 42;
      const cone = new THREE.ConeGeometry(38 + this.rand() * 40, hgt, 6);
      const m = new THREE.Mesh(cone, mtnMat);
      m.position.set(Math.sin(angle) * dist, hgt / 2 - 6, -40 + Math.cos(angle) * dist);
      m.rotation.y = this.rand() * Math.PI;
      this.group.add(m);
      this.disposables.push(cone);
    }
  }

  private buildTerrain(): void {
    const geo = new THREE.PlaneGeometry(170, 190, 150, 168);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    const grass = new THREE.Color(0x5f9440);
    const grassDry = new THREE.Color(0xa8b95e);
    const dirt = new THREE.Color(0x937a52);
    const rock = new THREE.Color(0x7d7b74);
    const rockSteep = new THREE.Color(0x66727c);
    const rockDark = new THREE.Color(0x4f585e);
    const sand = new THREE.Color(0xb8a888);
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i) - 38;
      const h = this.terrainHeight(x, z);
      pos.setY(i, h);
      pos.setZ(i, z);
      const e = 0.9;
      const gx = (this.terrainHeight(x + e, z) - this.terrainHeight(x - e, z)) / (2 * e);
      const gz = (this.terrainHeight(x, z + e) - this.terrainHeight(x, z - e)) / (2 * e);
      const grad = Math.hypot(gx, gz); // tan(slope angle)
      const n = this.fbm(x * 0.22 + 11, z * 0.22 + 5);
      const patch = this.fbm(x * 0.07 + 41, z * 0.07 + 23);
      c.copy(grass).lerp(grassDry, Math.min(1, n * 0.75 + patch * 0.45));
      // Gentle ground: yellow-green grass <-> exposed dirt patches (world noise).
      c.lerp(dirt, this.smoothstep(0.58, 0.82, patch) * 0.55);
      const pathWobble = Math.sin(z * 0.08) * 0.8 + (this.fbm(z * 0.16 + 31, 4.7) - 0.5) * 1.6;
      const path = 1 - this.smoothstep(1.5, 3.4, Math.abs(x + pathWobble));
      if (z < 2 && z > -66 && h > -3) c.lerp(dirt, path * 0.85);
      const arena = 1 - this.smoothstep(7.5, 11.5, Math.hypot(x, z + 52));
      c.lerp(sand, arena * 0.45);
      // Steep faces: blue-grey rock, darker with gradient; strata banding by
      // world height + noise so big smooth slopes stop reading as clay.
      const strata = 0.5 + 0.5 * Math.sin(h * 1.35 + this.fbm(x * 0.3, z * 0.3) * 4.0);
      c.lerp(rock, this.smoothstep(0.38, 0.8, grad) * 0.85);
      c.lerp(rockSteep, this.smoothstep(0.65, 1.5, grad));
      c.lerp(rockDark, this.smoothstep(1.4, 3.2, grad) * (0.35 + strata * 0.4));
      c.lerp(rockDark, this.smoothstep(-6, -12.5, h) * 0.6);
      // Near-ground detail: fine grain so the dirt path / grass is not
      // billiard-smooth up close (vertex spacing is ~1.1m).
      const grain = this.fbm(x * 1.35 + 53, z * 1.35 + 17) - 0.5;
      const shade = 0.92 + n * 0.14 + grain * 0.13;
      colors[i * 3] = c.r * shade;
      colors[i * 3 + 1] = c.g * shade;
      colors[i * 3 + 2] = c.b * shade;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, metalness: 0 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    this.group.add(mesh);
    this.disposables.push(geo, mat);
  }

  private buildWaterAndMist(): void {
    const geo = new THREE.PlaneGeometry(90, 15);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshStandardMaterial({
      color: 0x2e7fa8, roughness: 0.18, metalness: 0.1, transparent: true, opacity: 0.88,
    });
    const water = new THREE.Mesh(geo, mat);
    water.position.set(0, -12.4, -26);
    this.group.add(water);
    this.disposables.push(geo, mat);
    for (let i = 0; i < 3; i++) {
      const mGeo = new THREE.PlaneGeometry(56, 9);
      mGeo.rotateX(-Math.PI / 2);
      const mMat = new THREE.MeshBasicMaterial({
        color: 0xdceef5, transparent: true, opacity: 0.16 - i * 0.035, depthWrite: false,
      });
      const mist = new THREE.Mesh(mGeo, mMat);
      mist.position.set(0, -8.5 + i * 2.2, -26 + (i - 1) * 2);
      this.mistLayers.push(mist);
      this.group.add(mist);
      this.disposables.push(mGeo, mMat);
    }
  }

  private addWind(mat: THREE.Material): void {
    const std = mat as THREE.MeshStandardMaterial;
    if (!/leaf|grass/.test(std.name) || std.userData.wind) return;
    std.userData.wind = true;
    std.onBeforeCompile = (shader) => {
      shader.uniforms.uWindTime = this.windUniform;
      shader.vertexShader = 'uniform float uWindTime;\n' + shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vec4 ipos = instanceMatrix * vec4(0.0,0.0,0.0,1.0);
          float wphase = ipos.x * 0.35 + ipos.z * 0.45;
        #else
          float wphase = 0.0;
        #endif
        float wamt = smoothstep(0.1, 1.4, position.y) * 0.055;
        transformed.x += sin(uWindTime * 1.9 + wphase) * wamt;
        transformed.z += cos(uWindTime * 1.5 + wphase * 1.3) * wamt * 0.7;`,
      );
    };
  }

  /** Gradient (tan of slope) from 4 surrounding samples. */
  private gradientAt(x: number, z: number, r = 0.8): number {
    const gx = (this.terrainHeight(x + r, z) - this.terrainHeight(x - r, z)) / (2 * r);
    const gz = (this.terrainHeight(x, z + r) - this.terrainHeight(x, z - r)) / (2 * r);
    return Math.hypot(gx, gz);
  }

  /**
   * Grounded Y: lowest of center + 4 footprint samples, minus sink.
   * Basing Y on the lowest surrounding point (not the center) is what stops
   * trees/rocks floating on the downhill side of a slope.
   */
  private groundedY(x: number, z: number, footprint: number, sink: number): number {
    let y = this.terrainHeight(x, z);
    y = Math.min(y, this.terrainHeight(x + footprint, z), this.terrainHeight(x - footprint, z));
    y = Math.min(y, this.terrainHeight(x, z + footprint), this.terrainHeight(x, z - footprint));
    return y - sink;
  }

  private instantiate(
    template: THREE.Group,
    placements: Placement[],
    opts: { colliderRadius?: number; castShadow?: boolean; colliderOffsetsX?: number[] } = {},
  ): void {
    if (placements.length === 0) return;
    template.updateMatrixWorld(true);
    const submeshes: Array<{ mesh: THREE.Mesh; local: THREE.Matrix4 }> = [];
    template.traverse((child) => {
      if (child instanceof THREE.Mesh) submeshes.push({ mesh: child, local: child.matrixWorld.clone() });
    });
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const v = new THREE.Vector3();
    const s = new THREE.Vector3();
    for (const { mesh, local } of submeshes) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of mats) this.addWind(mat);
      const inst = new THREE.InstancedMesh(mesh.geometry, mesh.material, placements.length);
      inst.castShadow = opts.castShadow ?? true;
      inst.receiveShadow = true;
      placements.forEach((p, i) => {
        const y = p.y ?? this.terrainHeight(p.x, p.z);
        e.set(p.tiltX ?? 0, p.rotY, p.tiltZ ?? 0);
        q.setFromEuler(e);
        v.set(p.x, y, p.z);
        s.setScalar(p.scale);
        m.compose(v, q, s).multiply(local);
        inst.setMatrixAt(i, m);
      });
      inst.instanceMatrix.needsUpdate = true;
      this.group.add(inst);
    }
    if (opts.colliderRadius) {
      const offsets = opts.colliderOffsetsX ?? [0];
      for (const p of placements) {
        for (const off of offsets) {
          // Local +X rotated by rotY around Y.
          this.colliders.push({
            x: p.x + Math.cos(p.rotY) * off * p.scale,
            z: p.z - Math.sin(p.rotY) * off * p.scale,
            radius: opts.colliderRadius * p.scale,
          });
        }
      }
    }
  }

  private placeSingle(template: THREE.Group, p: Placement, colliderRadius?: number): THREE.Group {
    const clone = template.clone(true);
    clone.position.set(p.x, p.y ?? this.terrainHeight(p.x, p.z), p.z);
    clone.rotation.set(p.tiltX ?? 0, p.rotY, p.tiltZ ?? 0);
    clone.scale.setScalar(p.scale);
    clone.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        for (const mat of mats) this.addWind(mat);
      }
    });
    this.group.add(clone);
    if (colliderRadius) this.colliders.push({ x: p.x, z: p.z, radius: colliderRadius * p.scale });
    return clone;
  }

  private scatter(
    count: number,
    area: { xMin: number; xMax: number; zMin: number; zMax: number },
    accept: (x: number, z: number) => boolean,
    scaleMin: number,
    scaleMax: number,
    ground: { maxGradient?: number; footprint?: number; sink?: number } = {},
  ): Placement[] {
    const maxGradient = ground.maxGradient ?? 0.55; // ~29deg: nothing on steeper ground
    const footprint = ground.footprint ?? 0.6;
    const sink = ground.sink ?? 0.15;
    const out: Placement[] = [];
    let guard = count * 60;
    while (out.length < count && guard-- > 0) {
      const x = area.xMin + this.rand() * (area.xMax - area.xMin);
      const z = area.zMin + this.rand() * (area.zMax - area.zMin);
      if (!accept(x, z)) continue;
      if (this.gradientAt(x, z, Math.max(0.5, footprint)) > maxGradient) continue;
      out.push({
        x, z,
        y: this.groundedY(x, z, footprint, sink),
        rotY: this.rand() * Math.PI * 2,
        scale: scaleMin + this.rand() * (scaleMax - scaleMin),
      });
    }
    return out;
  }

  private placeEnvironment(env: Map<string, THREE.Group>): void {
    const get = (name: string) => env.get(name);
    const arenaClear = (x: number, z: number, r = 10.5) => Math.hypot(x, z + 52) > r;
    const pathClear = (x: number, w = 3.4) => Math.abs(x) > w;
    const notCanyon = (z: number) => z > -18 || z < -34;

    const gate = get('14_clear_gate');
    if (gate) {
      const g = this.placeSingle(gate, { x: 0, z: -63, rotY: 0, scale: 1.0 });
      this.gateCrystal = g.getObjectByName('gate_crystal') ?? null;
      this.colliders.push({ x: -2.6, z: -63, radius: 0.9 }, { x: 2.6, z: -63, radius: 0.9 });
    }
    const anchor = get('13_wire_anchor');
    if (anchor) {
      const a = this.placeSingle(anchor, { x: 0, z: -26, y: 4.62, rotY: 0, scale: 0.72 });
      this.anchorCrystal = a.getObjectByName('anchor_crystal') ?? null;
      const strutMat = new THREE.MeshStandardMaterial({ color: 0x7d7b74, roughness: 0.95 });
      this.disposables.push(strutMat);
      for (const sx of [-1.1, 1.1]) {
        const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.3, 15, 7), strutMat);
        strut.position.set(sx, -2.5, -26);
        strut.rotation.z = sx > 0 ? 0.09 : -0.09;
        strut.castShadow = true;
        this.colliders.push({ x: sx, z: -26, radius: 0.4 });
        this.group.add(strut);
        this.disposables.push(strut.geometry);
      }
    }
    const bridge = get('15_bridge_fragment');
    if (bridge) {
      this.placeSingle(bridge, { x: 3.4, z: -26, y: -1.6, rotY: Math.PI / 2 + 0.12, scale: 1.15, tiltZ: 0.1 });
      this.placeSingle(bridge, { x: -4.2, z: -25.4, y: -4.5, rotY: Math.PI / 2 - 0.2, scale: 0.95, tiltZ: -0.22 });
      this.colliders.push({ x: 3.4, z: -26, radius: 1.2 }, { x: -4.2, z: -25.4, radius: 1.2 });
    }
    const arch = get('04_arch_small');
    if (arch) {
      // Legs only: a center circle would block walking through the arch.
      for (const a of [
        { x: -6.5, z: -40, rotY: 0.5, scale: 1.0 },
        { x: 7.5, z: -12, rotY: -0.7, scale: 0.9 },
      ]) {
        this.placeSingle(arch, { ...a, y: this.groundedY(a.x, a.z, 1.2, 0.2) });
        for (const off of [-1.2, 1.2]) {
          this.colliders.push({
            x: a.x + Math.cos(a.rotY) * off * a.scale,
            z: a.z - Math.sin(a.rotY) * off * a.scale,
            radius: 0.45 * a.scale,
          });
        }
      }
    }
    const steps = get('05_steps_curb');
    if (steps) {
      // Steps are walkable dressing: grounded, but no wall collider.
      this.placeSingle(steps, { x: 0, z: -35.6, y: this.groundedY(0, -35.6, 0.8, 0.12), rotY: Math.PI, scale: 1.0 });
      this.placeSingle(steps, { x: -4.6, z: -59.5, y: this.groundedY(-4.6, -59.5, 0.8, 0.12), rotY: 0.4, scale: 0.9 });
    }

    const pillar = get('01_pillar_intact');
    if (pillar) {
      this.instantiate(pillar, [
        { x: -5.2, z: -16.5, rotY: 0.2, scale: 1 }, { x: 5.4, z: -15.8, rotY: -0.3, scale: 0.95 },
        { x: -9.5, z: -46, rotY: 0.6, scale: 1.05 }, { x: 9.8, z: -47.5, rotY: -0.4, scale: 1 },
        { x: -8.8, z: -58, rotY: 0.1, scale: 0.9 }, { x: 9.2, z: -58.5, rotY: 0.9, scale: 1.1 },
        { x: -6.8, z: -6, rotY: 0.4, scale: 0.85 },
      ].map((pl) => ({ ...pl, y: this.groundedY(pl.x, pl.z, 0.7, 0.22) })), { colliderRadius: 0.75 });
    }
    const brokenPillar = get('02_pillar_broken');
    if (brokenPillar) {
      this.instantiate(brokenPillar, this.scatter(9,
        { xMin: -15, xMax: 15, zMin: -66, zMax: 2 },
        (x, z) => pathClear(x, 4) && arenaClear(x, z) && notCanyon(z), 0.8, 1.25,
        { maxGradient: 0.55, footprint: 0.7, sink: 0.22 }),
        { colliderRadius: 0.9 });
    }
    const wall = get('03_wall_broken');
    if (wall) {
      this.instantiate(wall, [
        { x: -8.5, z: -38, rotY: 0.9, scale: 1 }, { x: 8.8, z: -42, rotY: -1.1, scale: 1.1 },
        { x: -7.8, z: -61, rotY: 0.3, scale: 0.95 }, { x: 8.2, z: -60, rotY: -0.5, scale: 1 },
        { x: -8.2, z: -10, rotY: 1.2, scale: 0.9 },
      ].map((pl) => ({ ...pl, y: this.groundedY(pl.x, pl.z, 1.4, 0.25) })),
      // Long wall = 3 circles along its length, not one fat center circle.
      { colliderRadius: 0.85, colliderOffsetsX: [-1.5, 0, 1.5] });
    }
    const cliff = get('06_cliff_rock_large');
    if (cliff) {
      const placements: Placement[] = [];
      for (let i = 0; i < 9; i++) {
        const x = -20 + i * 5 + (this.rand() - 0.5) * 2;
        if (Math.abs(x) < 3.5) continue;
        placements.push({ x, z: -20.5, y: -3.2 - this.rand() * 2, rotY: this.rand() * 3, scale: 1.1 + this.rand() * 0.7 });
        placements.push({ x: x + 2, z: -31.5, y: -3.6 - this.rand() * 2, rotY: this.rand() * 3, scale: 1.1 + this.rand() * 0.7 });
      }
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        const x = Math.sin(a) * 17, z = -52 + Math.cos(a) * 16;
        // Keep the wire-landing / checkpoint / gate corridor (|x| < 6.5)
        // clear: a ring cliff used to sit at (0,-36), exactly on the
        // landing spot, swallowing the camera and blocking the path.
        if (z > -40 || Math.abs(x) < 6.5) continue;
        placements.push({ x, z, y: this.terrainHeight(x, z) - 1.2, rotY: this.rand() * 3, scale: 1.2 + this.rand() * 0.8 });
      }
      placements.push({ x: -13, z: -14, y: -0.8, rotY: 0.7, scale: 1.4 });
      placements.push({ x: 13.5, z: -8, y: -0.8, rotY: 2.1, scale: 1.3 });
      this.instantiate(cliff, placements);
      for (const pl of placements) {
        // 2.5-3.5m, but never reaching into the wire path at |x| < ~1.
        const radius = Math.min(3.5, Math.max(2.5, 1.9 * pl.scale), Math.abs(pl.x) - 0.6);
        if (radius > 0.8) this.colliders.push({ x: pl.x, z: pl.z, radius });
      }
    }
    const rockM = get('07_rock_medium');
    if (rockM) {
      this.instantiate(rockM, this.scatter(26,
        { xMin: -20, xMax: 20, zMin: -70, zMax: 4 },
        (x, z) => pathClear(x, 3.6) && arenaClear(x, z, 9.8), 0.7, 1.6,
        { maxGradient: 0.55, footprint: 0.8, sink: 0.22 }),
        { colliderRadius: 0.85 });
    }
    const rockS = get('08_rock_small');
    if (rockS) {
      this.instantiate(rockS, this.scatter(60,
        { xMin: -18, xMax: 18, zMin: -68, zMax: 4 },
        (x, z) => arenaClear(x, z, 9.2) && notCanyon(z), 0.6, 1.5,
        { maxGradient: 0.55, footprint: 0.45, sink: 0.14 }),
        { castShadow: false });
    }
    const rubble = get('16_rubble_cluster');
    if (rubble) {
      this.instantiate(rubble, this.scatter(16,
        { xMin: -14, xMax: 14, zMin: -66, zMax: 2 },
        (x, z) => pathClear(x, 3.2) && arenaClear(x, z, 9.5) && notCanyon(z), 0.7, 1.2,
        { maxGradient: 0.5, footprint: 0.7, sink: 0.16 }),
        { castShadow: false });
    }

    const broad = get('09_tree_broadleaf');
    const conifer = get('10_tree_conifer');
    const treeSpots: Placement[] = [];
    const treeAccept = (x: number, z: number) => pathClear(x, 5) && arenaClear(x, z, 11) && notCanyon(z);
    if (broad) {
      const spots = this.scatter(26, { xMin: -22, xMax: 22, zMin: -78, zMax: 8 }, treeAccept, 0.9, 1.5,
        { maxGradient: 0.5, footprint: 1.0, sink: 0.45 });
      treeSpots.push(...spots);
      this.instantiate(broad, spots, { colliderRadius: 0.55 });
    }
    if (conifer) {
      const spots = this.scatter(30, { xMin: -22, xMax: 22, zMin: -84, zMax: 10 }, treeAccept, 0.9, 1.7,
        { maxGradient: 0.5, footprint: 1.0, sink: 0.5 });
      treeSpots.push(...spots);
      this.instantiate(conifer, spots, { colliderRadius: 0.5 });
    }
    const bush = get('11_bush');
    if (bush) {
      const spots = this.scatter(70, { xMin: -20, xMax: 20, zMin: -72, zMax: 6 },
        (x, z) => pathClear(x, 2.8) && arenaClear(x, z, 9.4) && notCanyon(z), 0.7, 1.4,
        { maxGradient: 0.55, footprint: 0.55, sink: 0.2 });
      for (const t of treeSpots) {
        const bx = t.x + (this.rand() - 0.5) * 2.4;
        const bz = t.z + (this.rand() - 0.5) * 2.4;
        if (arenaClear(bx, bz, 9.4) && notCanyon(bz) && this.gradientAt(bx, bz, 0.55) <= 0.55) {
          spots.push({ x: bx, z: bz, y: this.groundedY(bx, bz, 0.55, 0.2), rotY: this.rand() * 3, scale: 0.8 + this.rand() * 0.5 });
        }
      }
      this.instantiate(bush, spots, { castShadow: false });
    }
    const grass = get('12_grass_tuft');
    if (grass) {
      const spots = this.scatter(340, { xMin: -20, xMax: 20, zMin: -72, zMax: 6 },
        (x, z) => arenaClear(x, z, 8.8) && notCanyon(z) && this.terrainHeight(x, z) > -2.5, 0.8, 1.7,
        { maxGradient: 0.6, footprint: 0.35, sink: 0.08 });
      for (const t of treeSpots) {
        for (let i = 0; i < 3; i++) {
          const gx = t.x + (this.rand() - 0.5) * 3;
          const gz = t.z + (this.rand() - 0.5) * 3;
          if (arenaClear(gx, gz, 8.8) && notCanyon(gz) && this.gradientAt(gx, gz, 0.35) <= 0.6) {
            spots.push({ x: gx, z: gz, y: this.groundedY(gx, gz, 0.35, 0.08), rotY: this.rand() * 3, scale: 0.9 + this.rand() * 0.7 });
          }
        }
      }
      this.instantiate(grass, spots, { castShadow: false });
    }
  }

  private buildGateFx(): void {
    const sealGeo = new THREE.PlaneGeometry(4.6, 5.6);
    this.gateSealMat = new THREE.MeshBasicMaterial({
      color: 0x2a9ec4, transparent: true, opacity: 0.34,
      blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false,
    });
    this.gateSeal = new THREE.Mesh(sealGeo, this.gateSealMat);
    this.gateSeal.position.set(0, 2.8, -63);
    this.group.add(this.gateSeal);
    const portalGeo = new THREE.PlaneGeometry(4.2, 5.4);
    this.gatePortalMat = new THREE.MeshBasicMaterial({
      color: 0x59e6ff, transparent: true, opacity: 0.4,
      blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false,
    });
    this.gatePortal = new THREE.Mesh(portalGeo, this.gatePortalMat);
    this.gatePortal.position.set(0, 2.7, -63.2);
    this.gatePortal.visible = false;
    this.group.add(this.gatePortal);
    // Weak cyan spill so crystal glow tints nearby stone (bloom alone
    // reads as a pasted-on sticker). Short distance, physical falloff.
    const gateLight = new THREE.PointLight(0x2fd4f2, 14, 15, 2);
    gateLight.position.set(0, 3.4, -61.8);
    const anchorLight = new THREE.PointLight(0x2fd4f2, 10, 13, 2);
    anchorLight.position.set(0, 6.5, -26);
    this.cyanLights.push(gateLight, anchorLight);
    this.group.add(gateLight, anchorLight);
    this.disposables.push(sealGeo, portalGeo, this.gateSealMat, this.gatePortalMat);
  }

  private buildMotes(): void {
    const count = 140;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (this.rand() - 0.5) * 36;
      positions[i * 3 + 1] = 0.4 + this.rand() * 5.5;
      positions[i * 3 + 2] = 4 - this.rand() * 74;
    }
    this.motesBase = positions.slice();
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: 0xffe9b8, size: 0.07, transparent: true, opacity: 0.55,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    this.motes = new THREE.Points(geo, mat);
    this.group.add(this.motes);
    this.disposables.push(geo, mat);
  }

  /** Wire device on a stone pedestal by the highland ruins pillars. */
  private buildWirePickup(): void {
    const g = new THREE.Group();
    const groundY = this.groundedY(this.wirePickupPos.x, this.wirePickupPos.z, 0.5, 0.05);
    this.wirePickupPos.y = groundY;
    g.position.set(this.wirePickupPos.x, groundY, this.wirePickupPos.z);
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0xb8b09e, roughness: 0.95, flatShading: true });
    const bronzeMat = new THREE.MeshStandardMaterial({ color: 0x8a6a3a, roughness: 0.45, metalness: 0.7 });
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.72, 0.35, 8), stoneMat);
    base.position.y = 0.17;
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.24, 0.85, 8), stoneMat);
    post.position.y = 0.75;
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.05, 8, 20), bronzeMat);
    collar.rotation.x = Math.PI / 2;
    collar.position.y = 1.22;
    const crystalMat = new THREE.MeshStandardMaterial({
      color: 0x9beeff, emissive: 0x00c8ee, emissiveIntensity: 1.8,
      roughness: 0.2, metalness: 0.1, flatShading: true,
    });
    const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.3, 0), crystalMat);
    crystal.scale.y = 1.7;
    crystal.position.y = 1.62;
    const light = new THREE.PointLight(0x2fd4f2, 7, 8, 2);
    light.position.y = 1.7;
    for (const m of [base, post, collar, crystal]) { m.castShadow = true; m.receiveShadow = true; }
    g.add(base, post, collar, crystal, light);
    this.group.add(g);
    this.wirePickupGroup = g;
    this.wirePickupCrystal = crystal;
    this.wirePickupLight = light;
    this.colliders.push({ x: this.wirePickupPos.x, z: this.wirePickupPos.z, radius: 0.5 });
    this.disposables.push(base.geometry, post.geometry, collar.geometry, crystal.geometry, stoneMat, bronzeMat, crystalMat);
  }

  setWirePickupTaken(taken: boolean): void {
    if (this.wirePickupGroup) this.wirePickupGroup.visible = !taken;
  }

  setClearGateOpen(open: boolean): void {
    this.gateOpen = open;
    this.gateSeal.visible = !open;
    this.gatePortal.visible = open;
  }

  isInsideClearGate(pos: THREE.Vector3): boolean {
    if (!this.gateOpen) return false;
    return Math.abs(pos.x) < 2.1 && pos.z < -62.2 && pos.z > -64.6;
  }

  /** Push a camera position out of prop colliders so it never sits inside
   *  a pillar/rock/wall. Horizontal only; terrain lift is caller's job. */
  pushCameraOut(pos: THREE.Vector3): void {
    for (const c of this.colliders) {
      const dx = pos.x - c.x;
      const dz = pos.z - c.z;
      const minD = c.radius + 0.35;
      const d2 = dx * dx + dz * dz;
      if (d2 < minD * minD && d2 > 0.000001) {
        const d = Math.sqrt(d2);
        pos.x = c.x + (dx / d) * minD;
        pos.z = c.z + (dz / d) * minD;
      }
    }
  }

  resolveHorizontalCollisions(pos: THREE.Vector3, radius: number): void {
    // Only the canyon floor (y ~ -13.5) disables colliders; the old -1.5
    // cutoff let the player walk through ruins on any low ground.
    if (pos.y < -10) return;
    pos.x = Math.max(-16.5, Math.min(16.5, pos.x));
    pos.z = Math.max(-66.5, Math.min(4.5, pos.z));
    if (!this.gateOpen && Math.abs(pos.x) < 2.8 && pos.z < -61.6 && pos.z > -64.5) {
      pos.z = -61.6;
    }
    for (const c of this.colliders) {
      const dx = pos.x - c.x;
      const dz = pos.z - c.z;
      const minD = radius + c.radius;
      const d2 = dx * dx + dz * dz;
      if (d2 < minD * minD && d2 > 0.000001) {
        const d = Math.sqrt(d2);
        pos.x += (dx / d) * (minD - d);
        pos.z += (dz / d) * (minD - d);
      }
    }
  }

  update(dt: number, elapsed: number): void {
    this.windUniform.value = elapsed;
    if (this.anchorCrystal) {
      this.anchorCrystal.rotation.y += dt * 1.3;
      this.anchorCrystal.position.y = 2.62 + Math.sin(elapsed * 1.8) * 0.09;
    }
    if (this.gateCrystal) this.gateCrystal.rotation.y += dt * 0.9;
    if (this.wirePickupCrystal && this.wirePickupGroup?.visible) {
      this.wirePickupCrystal.rotation.y += dt * 2.2;
      this.wirePickupCrystal.position.y = 1.62 + Math.sin(elapsed * 2.6) * 0.07;
      if (this.wirePickupLight) this.wirePickupLight.intensity = 7 * (0.85 + Math.sin(elapsed * 3.1) * 0.15);
    }
    if (this.gateOpen) {
      this.gatePortalMat.opacity = 0.36 + Math.sin(elapsed * 4.2) * 0.12;
    } else {
      this.gateSealMat.opacity = 0.3 + Math.sin(elapsed * 3.2) * 0.1;
    }
    this.mistLayers.forEach((mist, i) => {
      mist.position.x = Math.sin(elapsed * (0.05 + i * 0.02) + i * 2.1) * 3.2;
    });
    this.cyanLights.forEach((light, i) => {
      const base = i === 0 ? 14 : 10;
      light.intensity = base * (0.88 + Math.sin(elapsed * 2.2 + i * 1.7) * 0.12);
    });
    const attr = this.motes.geometry.getAttribute('position') as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    for (let i = 0; i < arr.length / 3; i++) {
      arr[i * 3] = this.motesBase[i * 3] + Math.sin(elapsed * 0.5 + i * 1.7) * 0.6;
      arr[i * 3 + 1] = this.motesBase[i * 3 + 1] + Math.sin(elapsed * 0.8 + i) * 0.35;
      arr[i * 3 + 2] = this.motesBase[i * 3 + 2] + Math.cos(elapsed * 0.4 + i * 2.3) * 0.6;
    }
    attr.needsUpdate = true;
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
    this.disposables.length = 0;
  }
}
