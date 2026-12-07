import * as THREE from 'three';
import { GAME_CONSTANTS } from '../types/game';
import { LoadedCharacterAsset } from '../world/ModelLoader';
import { Step1Stage } from '../world/Step1Stage';

export interface PlayerAttackHitbox {
  active: boolean;
  hitId: number;
  origin: THREE.Vector3;
  forward: THREE.Vector3;
  damage: number;
  comboStep: number;
}

export interface PlayerCallbacks {
  onAttackSwing: (comboStep: number) => void;
  onParryStart: () => void;
  onDodge: () => void;
  onJump: () => void;
  onWireShoot: () => void;
  onHeal: (amount: number) => void;
  onHurt: (amount: number, worldPos: THREE.Vector3) => void;
  onDefeat: () => void;
  onChasmFall: (safeReturnPos: THREE.Vector3) => void;
}

export class Player {
  readonly group: THREE.Group;
  private bodyPivot: THREE.Group;
  private weaponAnchor?: THREE.Object3D;
  private swordDefaultPos = new THREE.Vector3(0.315, 0.785, -0.085);
  private swordDefaultRot = new THREE.Euler(0, 0, 0);

  private mixer: THREE.AnimationMixer | null = null;
  private animTime = 0;

  // Transform & Physics
  readonly position = new THREE.Vector3(...GAME_CONSTANTS.PLAYER_START_POS);
  private velocityY = 0;
  private grounded = true;
  private facingYaw = 0; // 0 => facing -Z
  private lastSafeGroundPos = new THREE.Vector3(...GAME_CONSTANTS.AREA1_SAFE_POS);

  // Camera state
  cameraYaw = 0;
  cameraPitch = 0.24;
  private readonly camTarget = new THREE.Vector3();
  private readonly camCurrentPos = new THREE.Vector3(...GAME_CONSTANTS.TITLE_CAM_POS);
  private readonly camLookCurrent = new THREE.Vector3(...GAME_CONSTANTS.TITLE_CAM_LOOK);
  private shakeTimer = 0;
  private shakeIntensity = 0;

  // Combat & Vitals
  hp: number = GAME_CONSTANTS.PLAYER_MAX_HP;
  stamina: number = GAME_CONSTANTS.PLAYER_MAX_STAMINA;
  potions: number = GAME_CONSTANTS.INITIAL_POTIONS;
  private staminaRegenDelayTimer = 0;
  private invulnTimer = 0;
  private hurtAnimTimer = 0;
  private dead = false;

  // Dodge
  private dodgeTimer = 0;
  private dodgeDir = new THREE.Vector3(0, 0, -1);

  // Attack 3-hit combo
  private attackTimer = 0;
  private attackDuration = 0.38;
  private comboStep = 0;
  private comboResetTimer = 0;
  private attackBuffered = false;
  private currentAttackHitId = 0;
  private attackWindowStart = 0.1;
  private attackWindowEnd = 0.26;

  // Just Parry
  private parryWindowTimer = 0;
  private parryCooldownTimer = 0;
  private parryWhiffTimer = 0;
  private parrySuccessFlashTimer = 0;

  // Wire grapple
  private wireActive = false;
  private wireTimer = 0;
  private wireStartPos = new THREE.Vector3();
  private wireEndPos = new THREE.Vector3();
  private wireBeamMesh: THREE.Mesh;
  private wireBeamMat: THREE.MeshBasicMaterial;

  // VFX attached to player
  private shadowBlob: THREE.Mesh;
  private slashArcMesh: THREE.Mesh;
  private slashArcMat: THREE.MeshBasicMaterial;
  private slashAnimTimer = 0;
  private parryShieldMesh: THREE.Mesh;
  private parryShieldMat: THREE.MeshBasicMaterial;
  private wispGroup: THREE.Group;
  private wispRing1: THREE.Mesh;
  private wispRing2: THREE.Mesh;
  private ownedGeos: THREE.BufferGeometry[] = [];
  private ownedMats: THREE.Material[] = [];

  private callbacks: PlayerCallbacks;

  constructor(asset: LoadedCharacterAsset, callbacks: PlayerCallbacks) {
    this.callbacks = callbacks;
    this.group = asset.root;
    this.bodyPivot = asset.bodyPivot;
    this.weaponAnchor = asset.weaponAnchor;
    if (this.weaponAnchor) {
      this.swordDefaultPos.copy(this.weaponAnchor.position);
      this.swordDefaultRot.copy(this.weaponAnchor.rotation);
    }

    if (asset.clips.length > 0) {
      this.mixer = new THREE.AnimationMixer(this.group);
      const action = this.mixer.clipAction(asset.clips[0]);
      action.play();
    }

    // Soft radial-gradient ground contact shadow (no hard black disc edge)
    const blobGeo = new THREE.PlaneGeometry(1.15, 1.15);
    const shadowCanvas = document.createElement('canvas');
    shadowCanvas.width = 128;
    shadowCanvas.height = 128;
    const sctx = shadowCanvas.getContext('2d')!;
    const sg = sctx.createRadialGradient(64, 64, 6, 64, 64, 60);
    sg.addColorStop(0.0, 'rgba(6, 12, 10, 0.46)');
    sg.addColorStop(0.48, 'rgba(6, 12, 10, 0.22)');
    sg.addColorStop(1.0, 'rgba(6, 12, 10, 0)');
    sctx.fillStyle = sg;
    sctx.fillRect(0, 0, 128, 128);
    const shadowTex = new THREE.CanvasTexture(shadowCanvas);
    const blobMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    this.ownedGeos.push(blobGeo);
    this.ownedMats.push(blobMat);
    this.shadowBlob = new THREE.Mesh(blobGeo, blobMat);
    this.shadowBlob.rotation.x = -Math.PI / 2;
    this.shadowBlob.position.y = 0.025;
    this.group.add(this.shadowBlob);

    // Mini-orb near left shoulder: brass ring (0.11m, #d4a857) + cyan core (0.075m, #3ef0ff)
    this.wispGroup = new THREE.Group();
    this.wispGroup.position.set(-0.55, 1.55, 0.12);
    const coreGeo = new THREE.SphereGeometry(0.075, 14, 12);
    const coreMat = new THREE.MeshBasicMaterial({
      color: 0x3ef0ff,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const brassRingGeo = new THREE.TorusGeometry(0.11, 0.011, 8, 28);
    const brassRingMat = new THREE.MeshStandardMaterial({
      color: 0xd4a857,
      metalness: 0.78,
      roughness: 0.28,
    });
    const cyanRingGeo = new THREE.TorusGeometry(0.088, 0.006, 6, 24);
    const cyanRingMat = new THREE.MeshBasicMaterial({
      color: 0x3ef0ff,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.ownedGeos.push(coreGeo, brassRingGeo, cyanRingGeo);
    this.ownedMats.push(coreMat, brassRingMat, cyanRingMat);
    const coreMesh = new THREE.Mesh(coreGeo, coreMat);
    this.wispRing1 = new THREE.Mesh(brassRingGeo, brassRingMat);
    this.wispRing2 = new THREE.Mesh(cyanRingGeo, cyanRingMat);
    this.wispRing1.rotation.x = Math.PI * 0.35;
    this.wispRing2.rotation.y = Math.PI * 0.4;
    this.wispGroup.add(coreMesh, this.wispRing1, this.wispRing2);
    this.group.add(this.wispGroup);

    // Sleek Crescent Blade-Tip Slash Trail (radius 1.35m, arc width 0.26m, #38f2ff)
    const slashTex = this.createSlashTrailTexture();
    const slashGeo = new THREE.RingGeometry(1.09, 1.35, 32, 1, -Math.PI * 0.42, Math.PI * 0.84);
    this.slashArcMat = new THREE.MeshBasicMaterial({
      map: slashTex,
      color: 0x38f2ff,
      transparent: true,
      opacity: 0,
      alphaTest: 0.02,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.ownedGeos.push(slashGeo);
    this.ownedMats.push(this.slashArcMat);
    this.slashArcMesh = new THREE.Mesh(slashGeo, this.slashArcMat);
    this.slashArcMesh.position.set(0, 1.15, -0.85);
    this.slashArcMesh.visible = false;
    this.group.add(this.slashArcMesh);

    // Parry Guard Barrier Ring
    const parryGeo = new THREE.RingGeometry(0.45, 0.72, 28);
    this.parryShieldMat = new THREE.MeshBasicMaterial({
      color: 0x62f5ff,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.ownedGeos.push(parryGeo);
    this.ownedMats.push(this.parryShieldMat);
    this.parryShieldMesh = new THREE.Mesh(parryGeo, this.parryShieldMat);
    this.parryShieldMesh.position.set(0, 1.05, -0.58);
    this.parryShieldMesh.visible = false;
    this.group.add(this.parryShieldMesh);

    // Wire Grapple Sharp Energy Rope (radius 0.025m #00eaff outer + 0.009m white core)
    const beamGeo = new THREE.CylinderGeometry(0.025, 0.025, 1, 8);
    this.wireBeamMat = new THREE.MeshBasicMaterial({
      color: 0x00eaff,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const beamCoreGeo = new THREE.CylinderGeometry(0.009, 0.009, 1, 6);
    const beamCoreMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
    });
    this.ownedGeos.push(beamGeo, beamCoreGeo);
    this.ownedMats.push(this.wireBeamMat, beamCoreMat);
    this.wireBeamMesh = new THREE.Mesh(beamGeo, this.wireBeamMat);
    const beamCore = new THREE.Mesh(beamCoreGeo, beamCoreMat);
    this.wireBeamMesh.add(beamCore);
    this.wireBeamMesh.visible = false;

    this.syncTransform();
  }

  getWireBeamObject(): THREE.Mesh {
    return this.wireBeamMesh;
  }

  resetForNewGame(): void {
    this.position.set(...GAME_CONSTANTS.PLAYER_START_POS);
    this.lastSafeGroundPos.set(...GAME_CONSTANTS.AREA1_SAFE_POS);
    this.resetCommonState();
    this.facingYaw = GAME_CONSTANTS.TITLE_PLAYER_YAW;
    this.cameraYaw = 0;
    this.syncTransform();
  }

  resetAtArea3Checkpoint(): void {
    this.position.set(...GAME_CONSTANTS.AREA3_SAFE_POS);
    this.lastSafeGroundPos.set(...GAME_CONSTANTS.AREA3_SAFE_POS);
    this.resetCommonState();
  }

  private resetCommonState(): void {
    this.velocityY = 0;
    this.grounded = true;
    this.facingYaw = 0;
    this.cameraYaw = 0;
    this.cameraPitch = 0.24;
    this.hp = GAME_CONSTANTS.PLAYER_MAX_HP;
    this.stamina = GAME_CONSTANTS.PLAYER_MAX_STAMINA;
    this.potions = GAME_CONSTANTS.INITIAL_POTIONS;
    this.staminaRegenDelayTimer = 0;
    this.invulnTimer = 0;
    this.hurtAnimTimer = 0;
    this.dead = false;
    this.dodgeTimer = 0;
    this.attackTimer = 0;
    this.comboStep = 0;
    this.comboResetTimer = 0;
    this.attackBuffered = false;
    this.parryWindowTimer = 0;
    this.parryCooldownTimer = 0;
    this.parryWhiffTimer = 0;
    this.parrySuccessFlashTimer = 0;
    this.wireActive = false;
    this.wireTimer = 0;
    this.wireBeamMesh.visible = false;
    this.slashArcMesh.visible = false;
    this.parryShieldMesh.visible = false;
    this.bodyPivot.rotation.set(0, 0, 0);
    this.bodyPivot.position.set(0, 0, 0);
    if (this.weaponAnchor) {
      this.weaponAnchor.position.copy(this.swordDefaultPos);
      this.weaponAnchor.rotation.copy(this.swordDefaultRot);
    }
    this.syncTransform();
  }

  snapFollowCamera(camera: THREE.PerspectiveCamera): void {
    const desired = this.computeFollowCameraDesired();
    this.camCurrentPos.copy(desired.pos);
    this.camLookCurrent.copy(desired.look);
    camera.position.copy(desired.pos);
    camera.lookAt(desired.look);
  }

  getFollowCameraSnapshot(): { pos: THREE.Vector3; look: THREE.Vector3 } {
    return this.computeFollowCameraDesired();
  }

  private computeFollowCameraDesired(): { pos: THREE.Vector3; look: THREE.Vector3 } {
    const dist = 5.4;
    const horiz = Math.cos(this.cameraPitch) * dist;
    const vert = Math.sin(this.cameraPitch) * dist + 1.55;

    const camX = this.position.x + Math.sin(this.cameraYaw) * horiz;
    const camZ = this.position.z + Math.cos(this.cameraYaw) * horiz;
    const camY = Math.max(this.position.y + 0.65, this.position.y + vert);

    this.camTarget.set(this.position.x, this.position.y + 1.32, this.position.z);
    return {
      pos: new THREE.Vector3(camX, camY, camZ),
      look: this.camTarget.clone(),
    };
  }

  updateTitleIdle(dt: number, elapsed: number): void {
    this.animTime += dt;
    this.bodyPivot.position.y = Math.sin(elapsed * 2.1) * 0.025;
    this.bodyPivot.rotation.set(0, 0, 0);
    this.wispGroup.position.set(
      -0.56 + Math.sin(elapsed * 1.8) * 0.035,
      1.56 + Math.sin(elapsed * 2.6) * 0.07,
      0.12 + Math.cos(elapsed * 1.5) * 0.035,
    );
    this.wispRing1.rotation.z += dt * 1.6;
    this.wispRing2.rotation.x -= dt * 2.1;
    if (this.mixer) this.mixer.update(dt);
  }

  applyLookDelta(dx: number, dy: number, sensitivity: number): void {
    const yawRate = 0.0042 * sensitivity;
    const pitchRate = 0.0034 * sensitivity;
    this.cameraYaw -= dx * yawRate;
    this.cameraPitch = Math.max(-0.42, Math.min(0.82, this.cameraPitch + dy * pitchRate));
  }

  updateCamera(camera: THREE.PerspectiveCamera, dt: number): void {
    const desired = this.computeFollowCameraDesired();
    const smooth = 1 - Math.exp(-13 * dt);
    this.camCurrentPos.lerp(desired.pos, smooth);
    this.camLookCurrent.lerp(desired.look, smooth);

    camera.position.copy(this.camCurrentPos);
    if (this.shakeTimer > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - dt);
      const decay = this.shakeTimer > 0 ? this.shakeIntensity : 0;
      camera.position.x += (Math.random() - 0.5) * decay;
      camera.position.y += (Math.random() - 0.5) * decay * 0.7;
    }
    camera.lookAt(this.camLookCurrent);
  }

  triggerCameraShake(intensity: number, duration: number): void {
    this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
    this.shakeTimer = Math.max(this.shakeTimer, duration);
  }

  canLockWire(stage: Step1Stage, camera: THREE.PerspectiveCamera): boolean {
    if (this.dead || this.wireActive) return false;
    const dist = this.position.distanceTo(stage.wireAnchorPos);
    if (dist > GAME_CONSTANTS.WIRE_RANGE) return false;

    const camForward = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    const toAnchor = stage.wireAnchorPos.clone().sub(camera.position).normalize();
    return camForward.dot(toAnchor) > 0.12;
  }

  isParryWindowActive(): boolean {
    return this.parryWindowTimer > 0 && !this.dead;
  }

  isInvulnerable(): boolean {
    return this.invulnTimer > 0 || this.wireActive || this.dead;
  }

  onJustParrySuccess(): void {
    this.parryWindowTimer = 0;
    this.parryWhiffTimer = 0;
    this.parrySuccessFlashTimer = 0.5;
    this.invulnTimer = Math.max(this.invulnTimer, 0.5);
    this.stamina = Math.min(
      GAME_CONSTANTS.PLAYER_MAX_STAMINA,
      this.stamina + GAME_CONSTANTS.PARRY_STAMINA_GAIN,
    );
    this.triggerCameraShake(0.24, 0.2);
  }

  receiveDamage(amount: number, attackerPos: THREE.Vector3): boolean {
    if (this.isInvulnerable()) return false;
    this.hp = Math.max(0, this.hp - amount);
    this.invulnTimer = 0.42;
    this.hurtAnimTimer = 0.25;
    this.attackTimer = 0;
    this.attackBuffered = false;
    this.triggerCameraShake(0.22, 0.16);

    // Small knockback away from attacker
    const push = this.position.clone().sub(attackerPos);
    push.y = 0;
    if (push.lengthSq() > 0.001) {
      push.normalize();
      this.position.x += push.x * 0.55;
      this.position.z += push.z * 0.55;
    }

    this.callbacks.onHurt(amount, this.position.clone().add(new THREE.Vector3(0, 1.5, 0)));

    if (this.hp <= 0) {
      this.dead = true;
      this.callbacks.onDefeat();
    }
    return true;
  }

  update(
    dt: number,
    realDt: number,
    stage: Step1Stage,
    camera: THREE.PerspectiveCamera,
    enemyPos: THREE.Vector3 | null,
    input: {
      moveX: number;
      moveY: number;
      dashHeld: boolean;
      attackPressed: boolean;
      parryPressed: boolean;
      dodgePressed: boolean;
      wirePressed: boolean;
      jumpPressed: boolean;
      potionPressed: boolean;
    },
  ): PlayerAttackHitbox {
    this.animTime += dt;
    const hitBox: PlayerAttackHitbox = {
      active: false,
      hitId: this.currentAttackHitId,
      origin: this.position,
      forward: new THREE.Vector3(-Math.sin(this.facingYaw), 0, -Math.cos(this.facingYaw)),
      damage: 0,
      comboStep: this.comboStep,
    };

    if (this.dead) {
      this.bodyPivot.rotation.x = THREE.MathUtils.lerp(this.bodyPivot.rotation.x, -Math.PI * 0.45, 8 * realDt);
      this.bodyPivot.position.y = THREE.MathUtils.lerp(this.bodyPivot.position.y, -0.35, 8 * realDt);
      this.syncTransform();
      return hitBox;
    }

    // Cooldowns & timers (player actions tick cleanly with realDt when parry slow-mo runs, or dt during hitstop)
    const stepDt = dt;
    if (this.invulnTimer > 0) this.invulnTimer = Math.max(0, this.invulnTimer - stepDt);
    if (this.hurtAnimTimer > 0) this.hurtAnimTimer = Math.max(0, this.hurtAnimTimer - stepDt);
    if (this.parryCooldownTimer > 0) this.parryCooldownTimer = Math.max(0, this.parryCooldownTimer - realDt);
    if (this.parrySuccessFlashTimer > 0) {
      this.parrySuccessFlashTimer = Math.max(0, this.parrySuccessFlashTimer - realDt);
    }

    if (this.parryWindowTimer > 0) {
      this.parryWindowTimer = Math.max(0, this.parryWindowTimer - realDt);
      if (this.parryWindowTimer === 0 && this.parrySuccessFlashTimer === 0) {
        this.parryWhiffTimer = GAME_CONSTANTS.PARRY_WHIFF_RECOVERY;
      }
    } else if (this.parryWhiffTimer > 0) {
      this.parryWhiffTimer = Math.max(0, this.parryWhiffTimer - realDt);
    }

    if (this.comboResetTimer > 0) {
      this.comboResetTimer = Math.max(0, this.comboResetTimer - stepDt);
      if (this.comboResetTimer === 0 && this.attackTimer <= 0) {
        this.comboStep = 0;
      }
    }

    // Stamina regeneration after 0.8s delay
    if (this.staminaRegenDelayTimer > 0) {
      this.staminaRegenDelayTimer = Math.max(0, this.staminaRegenDelayTimer - stepDt);
    } else {
      this.stamina = Math.min(
        GAME_CONSTANTS.PLAYER_MAX_STAMINA,
        this.stamina + GAME_CONSTANTS.STAMINA_REGEN_RATE * stepDt,
      );
    }

    // Potion use (always responsive unless wire-flying)
    if (input.potionPressed && !this.wireActive && this.potions > 0 && this.hp < GAME_CONSTANTS.PLAYER_MAX_HP) {
      this.potions -= 1;
      const before = this.hp;
      this.hp = Math.min(GAME_CONSTANTS.PLAYER_MAX_HP, this.hp + GAME_CONSTANTS.POTION_HEAL);
      this.callbacks.onHeal(this.hp - before);
    }

    // Wire grapple takes priority over normal locomotion
    if (this.wireActive) {
      this.wireTimer += stepDt;
      const t = Math.min(1, this.wireTimer / GAME_CONSTANTS.WIRE_DURATION);
      const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;

      this.position.lerpVectors(this.wireStartPos, this.wireEndPos, ease);
      // Parabolic arc peaking cleanly around y = 4.6m near the anchor
      const arc = Math.sin(t * Math.PI) * 4.4;
      this.position.y = THREE.MathUtils.lerp(this.wireStartPos.y, this.wireEndPos.y, ease) + arc;

      const dir = this.wireEndPos.clone().sub(this.wireStartPos);
      dir.y = 0;
      if (dir.lengthSq() > 0.001) {
        this.facingYaw = Math.atan2(-dir.x, -dir.z);
      }

      // Position & orient sharp 3D wire line between player's right hand and anchor
      const handOffset = new THREE.Vector3(0.32, 1.05, -0.25).applyAxisAngle(
        new THREE.Vector3(0, 1, 0),
        this.facingYaw,
      );
      const handWorld = this.position.clone().add(handOffset);
      const beamVec = stage.wireAnchorPos.clone().sub(handWorld);
      const len = beamVec.length();
      if (len > 0.05) {
        this.wireBeamMesh.visible = true;
        this.wireBeamMesh.position.copy(handWorld).addScaledVector(beamVec, 0.5);
        this.wireBeamMesh.scale.set(1, len, 1);
        this.wireBeamMesh.quaternion.setFromUnitVectors(
          new THREE.Vector3(0, 1, 0),
          beamVec.normalize(),
        );
      }

      if (t >= 1) {
        this.wireActive = false;
        this.wireBeamMesh.visible = false;
        this.position.copy(this.wireEndPos);
        this.velocityY = 0;
        this.grounded = true;
      }

      this.updateProceduralVisuals(stepDt, 0, false);
      this.syncTransform();
      return hitBox;
    }

    // Trigger Wire if locked on
    if (input.wirePressed && this.canLockWire(stage, camera)) {
      this.wireActive = true;
      this.wireTimer = 0;
      this.attackTimer = 0;
      this.dodgeTimer = 0;
      this.wireStartPos.copy(this.position);
      if (this.position.z > -26) {
        this.wireEndPos.set(0, 0, -36.2);
      } else {
        this.wireEndPos.set(0, 0, -15.8);
      }
      this.callbacks.onWireShoot();
      this.syncTransform();
      return hitBox;
    }

    // Compute camera-relative desired move vector on XZ
    const forward = new THREE.Vector3(-Math.sin(this.cameraYaw), 0, -Math.cos(this.cameraYaw));
    const right = new THREE.Vector3(Math.cos(this.cameraYaw), 0, -Math.sin(this.cameraYaw));
    const moveWorld = new THREE.Vector3()
      .addScaledVector(right, input.moveX)
      .addScaledVector(forward, -input.moveY);
    const hasMove = moveWorld.lengthSq() > 0.01;
    if (hasMove) moveWorld.normalize();

    // Parry input (can cancel attack recovery immediately for crisp Just Parry!)
    if (input.parryPressed && this.parryCooldownTimer <= 0 && this.dodgeTimer <= 0) {
      this.parryWindowTimer = GAME_CONSTANTS.PARRY_WINDOW;
      this.parryCooldownTimer = GAME_CONSTANTS.PARRY_COOLDOWN;
      this.parryWhiffTimer = 0;
      this.attackTimer = 0;
      this.attackBuffered = false;
      if (enemyPos && this.position.distanceTo(enemyPos) < 8) {
        this.facingYaw = Math.atan2(-(enemyPos.x - this.position.x), -(enemyPos.z - this.position.z));
      } else {
        this.facingYaw = this.cameraYaw;
      }
      this.callbacks.onParryStart();
    }

    // Dodge input
    if (
      input.dodgePressed &&
      this.dodgeTimer <= 0 &&
      this.parryWindowTimer <= 0 &&
      this.stamina >= GAME_CONSTANTS.DODGE_STAMINA_COST
    ) {
      this.stamina -= GAME_CONSTANTS.DODGE_STAMINA_COST;
      this.staminaRegenDelayTimer = GAME_CONSTANTS.STAMINA_REGEN_DELAY;
      this.dodgeTimer = GAME_CONSTANTS.DODGE_DURATION;
      this.invulnTimer = Math.max(this.invulnTimer, GAME_CONSTANTS.DODGE_IFRAMES);
      this.attackTimer = 0;
      this.attackBuffered = false;
      this.parryWhiffTimer = 0;
      if (hasMove) {
        this.dodgeDir.copy(moveWorld);
        this.facingYaw = Math.atan2(-moveWorld.x, -moveWorld.z);
      } else {
        this.dodgeDir.set(-Math.sin(this.facingYaw), 0, -Math.cos(this.facingYaw));
      }
      this.callbacks.onDodge();
    }

    // Attack input & combo buffering
    if (input.attackPressed && this.dodgeTimer <= 0 && this.parryWindowTimer <= 0 && this.parryWhiffTimer <= 0) {
      if (this.attackTimer <= 0) {
        this.startAttack(enemyPos);
      } else if (this.attackTimer < this.attackDuration * 0.58) {
        this.attackBuffered = true;
      }
    }

    // Locomotion & horizontal velocity
    let moveSpeedNorm = 0;
    let dashing = false;

    if (this.dodgeTimer > 0) {
      this.dodgeTimer = Math.max(0, this.dodgeTimer - stepDt);
      this.position.x += this.dodgeDir.x * GAME_CONSTANTS.DODGE_SPEED * stepDt;
      this.position.z += this.dodgeDir.z * GAME_CONSTANTS.DODGE_SPEED * stepDt;
      moveSpeedNorm = 1.4;
    } else if (this.attackTimer > 0) {
      this.attackTimer = Math.max(0, this.attackTimer - stepDt);
      // Pronounced forward lunge at start of swing
      const elapsedAttack = this.attackDuration - this.attackTimer;
      if (elapsedAttack < 0.16) {
        const lunge = 4.0 * stepDt;
        this.position.x += -Math.sin(this.facingYaw) * lunge;
        this.position.z += -Math.cos(this.facingYaw) * lunge;
      }
      if (elapsedAttack >= this.attackWindowStart && elapsedAttack <= this.attackWindowEnd) {
        hitBox.active = true;
        hitBox.hitId = this.currentAttackHitId;
        hitBox.damage = GAME_CONSTANTS.COMBO_DAMAGES[this.comboStep];
        hitBox.comboStep = this.comboStep;
      }
      if (this.attackTimer === 0 && this.attackBuffered) {
        this.attackBuffered = false;
        this.comboStep = (this.comboStep + 1) % 3;
        this.startAttack(enemyPos);
      }
    } else if (this.parryWindowTimer > 0 || this.parryWhiffTimer > 0) {
      // Rooted briefly during guard/whiff
      moveSpeedNorm = 0;
    } else if (hasMove) {
      const wantsDash = input.dashHeld && this.stamina > 1;
      if (wantsDash) {
        dashing = true;
        this.stamina = Math.max(0, this.stamina - GAME_CONSTANTS.DASH_STAMINA_COST * stepDt);
        this.staminaRegenDelayTimer = GAME_CONSTANTS.STAMINA_REGEN_DELAY;
      }
      const speed = dashing ? GAME_CONSTANTS.DASH_SPEED : GAME_CONSTANTS.WALK_SPEED;
      this.position.x += moveWorld.x * speed * stepDt;
      this.position.z += moveWorld.z * speed * stepDt;
      moveSpeedNorm = dashing ? 1.5 : 1.0;

      const targetYaw = Math.atan2(-moveWorld.x, -moveWorld.z);
      this.facingYaw = this.lerpAngle(this.facingYaw, targetYaw, 14 * stepDt);
    }

    // Jump
    if (input.jumpPressed && this.grounded && this.dodgeTimer <= 0) {
      this.velocityY = GAME_CONSTANTS.JUMP_SPEED;
      this.grounded = false;
      this.callbacks.onJump();
    }

    // Resolve horizontal stage wall collisions
    stage.resolveHorizontalCollisions(this.position, GAME_CONSTANTS.PLAYER_RADIUS);

    // Vertical gravity & ground clamp
    const groundY = stage.getGroundHeight(this.position.x, this.position.z);
    this.velocityY += GAME_CONSTANTS.GRAVITY * stepDt;
    this.position.y += this.velocityY * stepDt;

    if (Number.isFinite(groundY) && this.position.y <= groundY && this.velocityY <= 0) {
      this.position.y = groundY;
      this.velocityY = 0;
      this.grounded = true;
      // Record safe respawn spot near bridge edge
      if (this.position.z > -18) {
        this.lastSafeGroundPos.set(...GAME_CONSTANTS.AREA1_SAFE_POS);
      } else if (this.position.z < -34) {
        this.lastSafeGroundPos.set(...GAME_CONSTANTS.AREA3_SAFE_POS);
      }
    } else if (!Number.isFinite(groundY) || this.position.y > groundY + 0.05) {
      this.grounded = false;
    }

    // Chasm fall penalty-free recovery
    if (this.position.y < GAME_CONSTANTS.CHASM_FALL_Y) {
      this.velocityY = 0;
      this.grounded = true;
      this.callbacks.onChasmFall(this.lastSafeGroundPos.clone());
    }

    // Shadow blob stays grounded when over platform
    this.shadowBlob.visible = Number.isFinite(groundY);
    if (Number.isFinite(groundY)) {
      this.shadowBlob.position.y = groundY - this.position.y + 0.025;
      const heightRatio = Math.max(0.4, 1 - (this.position.y - groundY) * 0.14);
      this.shadowBlob.scale.setScalar(heightRatio);
    }

    this.updateProceduralVisuals(stepDt, moveSpeedNorm, dashing);
    this.syncTransform();
    return hitBox;
  }

  private createSlashTrailTexture(): THREE.CanvasTexture {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, size, size);

    const cx = 128;
    const cy = 128;
    // Draw a thin, razor-sharp crescent arc along the outer blade-tip radius
    const steps = 48;
    const startA = -Math.PI * 0.72;
    const endA = Math.PI * 0.22;
    for (let i = 0; i < steps; i++) {
      const t0 = i / steps;
      const t1 = (i + 1) / steps;
      const a0 = THREE.MathUtils.lerp(startA, endA, t0);
      const a1 = THREE.MathUtils.lerp(startA, endA, t1);
      // Taper width from razor tail to bright leading edge
      const alpha = Math.pow(t0, 1.8) * Math.sin(t0 * Math.PI) * 1.15;
      const width = 2 + Math.sin(t0 * Math.PI) * 16;

      ctx.strokeStyle = `rgba(110, 248, 255, ${Math.min(1, alpha).toFixed(3)})`;
      ctx.lineWidth = width;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(cx, cy, 102, a0, a1);
      ctx.stroke();

      // Thin white-hot inner core
      ctx.strokeStyle = `rgba(255, 255, 255, ${Math.min(0.95, alpha * 0.85).toFixed(3)})`;
      ctx.lineWidth = Math.max(1, width * 0.35);
      ctx.beginPath();
      ctx.arc(cx, cy, 104, a0, a1);
      ctx.stroke();
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private startAttack(enemyPos: THREE.Vector3 | null): void {
    this.attackDuration = this.comboStep === 2 ? 0.48 : 0.36;
    this.attackWindowStart = 0.08;
    this.attackWindowEnd = this.attackDuration * 0.65;
    this.attackTimer = this.attackDuration;
    this.comboResetTimer = 0.95;
    this.currentAttackHitId += 1;
    this.slashAnimTimer = 0.16;

    // Soft target assist toward nearby Goblin
    if (enemyPos && this.position.distanceTo(enemyPos) < 5.5) {
      this.facingYaw = Math.atan2(-(enemyPos.x - this.position.x), -(enemyPos.z - this.position.z));
    }

    // Configure crescent slash arc (y=1.15, z=-0.85, rotZ = -0.45 / +0.45 / 0)
    this.slashArcMesh.visible = true;
    if (this.comboStep === 0) {
      this.slashArcMesh.rotation.set(-Math.PI * 0.48, 0, -0.45);
      this.slashArcMesh.scale.set(1.0, 1.0, 1.0);
    } else if (this.comboStep === 1) {
      this.slashArcMesh.rotation.set(-Math.PI * 0.48, 0, 0.45);
      this.slashArcMesh.scale.set(1.0, 1.0, 1.0);
    } else {
      this.slashArcMesh.rotation.set(-Math.PI * 0.48, 0, 0);
      this.slashArcMesh.scale.set(1.18, 1.18, 1.18);
    }

    this.callbacks.onAttackSwing(this.comboStep);
    if (!this.attackBuffered) {
      this.comboResetTimer = 1.05;
    }
  }

  private updateProceduralVisuals(dt: number, moveSpeedNorm: number, dashing: boolean): void {
    if (this.mixer) this.mixer.update(dt);

    // Floating cyan companion orb at (-0.55, 1.55, 0.12)
    this.wispGroup.position.set(
      -0.55 + Math.sin(this.animTime * 2.2) * 0.035,
      1.55 + Math.sin(this.animTime * 3.1) * 0.055,
      0.12 + Math.cos(this.animTime * 1.9) * 0.035,
    );
    this.wispRing1.rotation.z += dt * 2.0;
    this.wispRing2.rotation.x -= dt * 2.5;

    // Sharp crescent slash trail fade (0.16s)
    if (this.slashAnimTimer > 0) {
      this.slashAnimTimer = Math.max(0, this.slashAnimTimer - dt);
      const p = this.slashAnimTimer / 0.16;
      this.slashArcMat.opacity = p * 0.9;
      if (this.slashAnimTimer === 0) this.slashArcMesh.visible = false;
    }

    // Parry shield ring fade
    const parryVis = this.parryWindowTimer > 0 || this.parrySuccessFlashTimer > 0;
    this.parryShieldMesh.visible = parryVis;
    if (parryVis) {
      this.parryShieldMat.opacity = this.parrySuccessFlashTimer > 0 ? 0.95 : 0.72;
      const sc = this.parrySuccessFlashTimer > 0 ? 1.45 : 1.0;
      this.parryShieldMesh.scale.setScalar(sc);
      this.parryShieldMesh.rotation.z += dt * 4.5;
    }

    // Procedural body & weapon motion
    let targetBodyY = 0;
    let targetPitch = 0;
    let targetRoll = 0;
    let targetBodyYaw = 0;

    let swordPos = this.swordDefaultPos.clone();
    let swordRot = this.swordDefaultRot.clone();

    if (this.wireActive) {
      targetPitch = -0.35;
      swordRot.set(-0.2, 0.2, -0.35);
    } else if (this.dodgeTimer > 0) {
      targetPitch = -0.32;
      targetBodyY = -0.08;
      swordRot.set(-0.15, 0.25, -0.4);
    } else if (this.parryWindowTimer > 0 || this.parrySuccessFlashTimer > 0) {
      // Diagonal chest parry guard
      targetBodyYaw = 0.22;
      swordPos.set(0.1, 1.15, -0.38);
      swordRot.set(0.1, 0.35, 1.15);
    } else if (this.attackTimer > 0) {
      const t = 1 - this.attackTimer / this.attackDuration;
      const swing = Math.sin(Math.min(1, t * 1.25) * Math.PI);
      if (this.comboStep === 0) {
        targetBodyYaw = THREE.MathUtils.lerp(-0.68, 0.72, t);
        targetPitch = -0.22 * swing;
        targetRoll = -0.1 * swing;
        swordPos.set(0.36 - t * 0.56, 1.1, -0.36 - swing * 0.2);
        swordRot.set(-0.45, THREE.MathUtils.lerp(-1.1, 1.25, t), 0.85);
      } else if (this.comboStep === 1) {
        targetBodyYaw = THREE.MathUtils.lerp(0.68, -0.72, t);
        targetPitch = -0.22 * swing;
        targetRoll = 0.1 * swing;
        swordPos.set(-0.18 + t * 0.62, 1.12, -0.38 - swing * 0.2);
        swordRot.set(-0.45, THREE.MathUtils.lerp(1.15, -1.15, t), -0.85);
      } else {
        targetBodyYaw = THREE.MathUtils.lerp(-0.82, 0.88, t);
        targetPitch = -0.3 * swing;
        swordPos.set(0.32 - t * 0.5, 1.2 - t * 0.26, -0.42);
        swordRot.set(-0.65, THREE.MathUtils.lerp(-1.3, 1.35, t), 0.52);
      }
    } else if (this.hurtAnimTimer > 0) {
      targetPitch = 0.26;
      targetRoll = -0.14;
    } else if (!this.grounded) {
      targetPitch = -0.1;
      swordRot.set(-0.1, 0.08, -0.12);
    } else if (moveSpeedNorm > 0.1) {
      const freq = dashing ? 14 : 10.5;
      const bob = Math.abs(Math.sin(this.animTime * freq)) * (dashing ? 0.12 : 0.08);
      const sway = Math.sin(this.animTime * freq * 0.5);
      targetBodyY = bob;
      targetPitch = dashing ? -0.24 : -0.14;
      targetRoll = sway * 0.075;
      swordRot.x = 0.12 + sway * 0.18;
      swordRot.z = sway * 0.1;
    } else {
      // Idle breathing
      targetBodyY = Math.sin(this.animTime * 2.2) * 0.025;
    }

    const lerpRate = Math.min(1, 18 * dt);
    this.bodyPivot.position.y = THREE.MathUtils.lerp(this.bodyPivot.position.y, targetBodyY, lerpRate);
    this.bodyPivot.rotation.x = THREE.MathUtils.lerp(this.bodyPivot.rotation.x, targetPitch, lerpRate);
    this.bodyPivot.rotation.z = THREE.MathUtils.lerp(this.bodyPivot.rotation.z, targetRoll, lerpRate);
    this.bodyPivot.rotation.y = THREE.MathUtils.lerp(this.bodyPivot.rotation.y, targetBodyYaw, lerpRate);

    if (this.weaponAnchor) {
      this.weaponAnchor.position.lerp(swordPos, lerpRate);
      this.weaponAnchor.rotation.x = THREE.MathUtils.lerp(this.weaponAnchor.rotation.x, swordRot.x, lerpRate);
      this.weaponAnchor.rotation.y = THREE.MathUtils.lerp(this.weaponAnchor.rotation.y, swordRot.y, lerpRate);
      this.weaponAnchor.rotation.z = THREE.MathUtils.lerp(this.weaponAnchor.rotation.z, swordRot.z, lerpRate);
    }
  }

  private lerpAngle(a: number, b: number, t: number): number {
    let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
    if (diff < -Math.PI) diff += Math.PI * 2;
    return a + diff * Math.min(1, t);
  }

  private syncTransform(): void {
    this.group.position.copy(this.position);
    this.group.rotation.y = this.facingYaw;
  }

  dispose(): void {
    for (const g of this.ownedGeos) g.dispose();
    for (const m of this.ownedMats) m.dispose();
  }
}
