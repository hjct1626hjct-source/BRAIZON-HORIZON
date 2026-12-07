import * as THREE from 'three';
import { GAME_CONSTANTS } from '../types/game';
import { LoadedCharacterAsset } from '../world/ModelLoader';
import { Step1Stage } from '../world/Step1Stage';
import { Player, PlayerAttackHitbox } from './Player';

export type GoblinState =
  | 'PATROL'
  | 'CHASE'
  | 'TELEGRAPH'
  | 'ATTACK'
  | 'RECOVER'
  | 'STAGGER'
  | 'DEAD';

export interface GoblinCallbacks {
  onTelegraphStart: () => void;
  onParryTriggered: () => void;
  onHitTarget: (damage: number, worldPos: THREE.Vector3, isCounter: boolean) => void;
  onDefeated: () => void;
}

export class GoblinEnemy {
  readonly group: THREE.Group;
  private bodyPivot: THREE.Group;
  private mixer: THREE.AnimationMixer | null = null;

  readonly spawnPos = new THREE.Vector3(...GAME_CONSTANTS.GOBLIN_SPAWN_POS);
  readonly position = new THREE.Vector3(...GAME_CONSTANTS.GOBLIN_SPAWN_POS);
  private facingYaw = 0; // faces +Z or toward player

  hp: number = GAME_CONSTANTS.GOBLIN_MAX_HP;
  state: GoblinState = 'PATROL';
  private stateTimer = 0;
  private patrolAngle = 0;
  private animTime = 0;

  private attackDealtHit = false;
  private lastPlayerHitId = -1;
  private hurtFlashTimer = 0;
  private deathDoneNotified = false;

  // VFX
  private shadowBlob: THREE.Mesh;
  private telegraphClubGlow: THREE.Mesh;
  private telegraphClubMat: THREE.MeshBasicMaterial;
  private telegraphRing: THREE.Mesh;
  private telegraphRingMat: THREE.MeshBasicMaterial;
  private staggerStarsGroup: THREE.Group;
  private ownedGeos: THREE.BufferGeometry[] = [];
  private ownedMats: THREE.Material[] = [];

  private callbacks: GoblinCallbacks;

  constructor(asset: LoadedCharacterAsset, callbacks: GoblinCallbacks) {
    this.callbacks = callbacks;
    this.group = asset.root;
    this.bodyPivot = asset.bodyPivot;

    if (asset.clips.length > 0) {
      this.mixer = new THREE.AnimationMixer(this.group);
      const action = this.mixer.clipAction(asset.clips[0]);
      action.play();
    }

    // Soft radial-gradient ground contact shadow
    const blobGeo = new THREE.PlaneGeometry(1.25, 1.25);
    const shadowCanvas = document.createElement('canvas');
    shadowCanvas.width = 128;
    shadowCanvas.height = 128;
    const sctx = shadowCanvas.getContext('2d')!;
    const sg = sctx.createRadialGradient(64, 64, 6, 64, 64, 60);
    sg.addColorStop(0.0, 'rgba(6, 12, 10, 0.48)');
    sg.addColorStop(0.5, 'rgba(6, 12, 10, 0.22)');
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

    // Telegraph red flash glow near Goblin's raised right-hand club (verified at (0.42, 1.24, -0.20))
    const glowGeo = new THREE.SphereGeometry(0.28, 12, 10);
    this.telegraphClubMat = new THREE.MeshBasicMaterial({
      color: 0xff2b2b,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.ownedGeos.push(glowGeo);
    this.ownedMats.push(this.telegraphClubMat);
    this.telegraphClubGlow = new THREE.Mesh(glowGeo, this.telegraphClubMat);
    this.telegraphClubGlow.position.set(0.42, 1.24, -0.2);
    this.telegraphClubGlow.visible = false;
    this.bodyPivot.add(this.telegraphClubGlow);

    // Overhead warning ring
    const warnGeo = new THREE.RingGeometry(0.22, 0.34, 24);
    this.telegraphRingMat = new THREE.MeshBasicMaterial({
      color: 0xff453a,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.ownedGeos.push(warnGeo);
    this.ownedMats.push(this.telegraphRingMat);
    this.telegraphRing = new THREE.Mesh(warnGeo, this.telegraphRingMat);
    this.telegraphRing.position.set(0, 1.62, 0);
    this.telegraphRing.visible = false;
    this.group.add(this.telegraphRing);

    // Stagger orbiting stars
    this.staggerStarsGroup = new THREE.Group();
    this.staggerStarsGroup.position.set(0, 1.56, 0);
    const starGeo = new THREE.OctahedronGeometry(0.085, 0);
    const starYellowMat = new THREE.MeshBasicMaterial({ color: 0xffe048 });
    const starCyanMat = new THREE.MeshBasicMaterial({ color: 0x45f2ff });
    this.ownedGeos.push(starGeo);
    this.ownedMats.push(starYellowMat, starCyanMat);

    for (let i = 0; i < 4; i++) {
      const star = new THREE.Mesh(starGeo, i % 2 === 0 ? starYellowMat : starCyanMat);
      const a = (i / 4) * Math.PI * 2;
      star.position.set(Math.cos(a) * 0.38, 0, Math.sin(a) * 0.38);
      this.staggerStarsGroup.add(star);
    }
    this.staggerStarsGroup.visible = false;
    this.group.add(this.staggerStarsGroup);

    this.reset();
  }

  reset(): void {
    this.hp = GAME_CONSTANTS.GOBLIN_MAX_HP;
    this.position.copy(this.spawnPos);
    this.facingYaw = Math.PI; // facing toward +Z (toward approaching player)
    this.state = 'PATROL';
    this.stateTimer = 0;
    this.patrolAngle = 0;
    this.attackDealtHit = false;
    this.lastPlayerHitId = -1;
    this.hurtFlashTimer = 0;
    this.deathDoneNotified = false;
    this.group.visible = true;
    this.bodyPivot.position.set(0, 0, 0);
    this.bodyPivot.rotation.set(0, 0, 0);
    this.telegraphClubGlow.visible = false;
    this.telegraphRing.visible = false;
    this.staggerStarsGroup.visible = false;
    this.syncTransform();
  }

  isEngaged(playerPos: THREE.Vector3): boolean {
    if (this.state === 'DEAD') return false;
    if (playerPos.z > -32) return false;
    return (
      this.state !== 'PATROL' ||
      this.position.distanceTo(playerPos) <= GAME_CONSTANTS.GOBLIN_DETECT_RANGE
    );
  }

  update(
    dt: number,
    player: Player,
    stage: Step1Stage,
    playerHitbox: PlayerAttackHitbox,
    camera: THREE.Camera,
  ): void {
    this.animTime += dt;
    if (this.mixer) this.mixer.update(dt);
    if (this.hurtFlashTimer > 0) this.hurtFlashTimer = Math.max(0, this.hurtFlashTimer - dt);

    // Check incoming player sword hit
    if (
      this.state !== 'DEAD' &&
      playerHitbox.active &&
      playerHitbox.hitId !== this.lastPlayerHitId
    ) {
      const toGoblin = this.position.clone().sub(playerHitbox.origin);
      toGoblin.y = 0;
      const dist = toGoblin.length();
      const cosHalfAngle = Math.cos(THREE.MathUtils.degToRad(GAME_CONSTANTS.ATTACK_ANGLE_DEG * 0.5));
      const dot = dist > 0.001 ? toGoblin.normalize().dot(playerHitbox.forward) : 1;

      if (dist <= GAME_CONSTANTS.ATTACK_RANGE + GAME_CONSTANTS.GOBLIN_RADIUS && dot >= cosHalfAngle) {
        this.lastPlayerHitId = playerHitbox.hitId;
        const isCounter = this.state === 'STAGGER';
        const dmg = isCounter
          ? Math.round(playerHitbox.damage * GAME_CONSTANTS.PARRY_COUNTER_MULT)
          : playerHitbox.damage;
        this.hp = Math.max(0, this.hp - dmg);
        this.hurtFlashTimer = 0.22;

        // Slight knockback
        const pushDir = this.position.clone().sub(player.position);
        pushDir.y = 0;
        if (pushDir.lengthSq() > 0.001) {
          pushDir.normalize();
          this.position.x += pushDir.x * (isCounter ? 0.65 : 0.35);
          this.position.z += pushDir.z * (isCounter ? 0.65 : 0.35);
        }

        this.callbacks.onHitTarget(
          dmg,
          this.position.clone().add(new THREE.Vector3(0, 1.35, 0)),
          isCounter,
        );

        if (this.hp <= 0) {
          this.enterDead();
        }
      }
    }

    // AI State Machine
    const toPlayer = player.position.clone().sub(this.position);
    toPlayer.y = 0;
    const distToPlayer = toPlayer.length();
    const playerInArena = player.position.z <= -33.2 && player.position.y > -2;

    this.telegraphClubGlow.visible = false;
    this.telegraphRing.visible = false;
    this.staggerStarsGroup.visible = false;

    let movingSpeed = 0;

    switch (this.state) {
      case 'PATROL': {
        this.patrolAngle += dt * 0.45;
        const tx = this.spawnPos.x + Math.cos(this.patrolAngle) * GAME_CONSTANTS.GOBLIN_PATROL_RADIUS;
        const tz = this.spawnPos.z + Math.sin(this.patrolAngle) * GAME_CONSTANTS.GOBLIN_PATROL_RADIUS;
        const dx = tx - this.position.x;
        const dz = tz - this.position.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.1) {
          const spd = GAME_CONSTANTS.GOBLIN_SPEED * 0.45;
          this.position.x += (dx / d) * spd * dt;
          this.position.z += (dz / d) * spd * dt;
          this.facingYaw = this.lerpAngle(this.facingYaw, Math.atan2(-dx, -dz), 6 * dt);
          movingSpeed = spd;
        }
        if (playerInArena && distToPlayer <= GAME_CONSTANTS.GOBLIN_DETECT_RANGE) {
          this.state = 'CHASE';
        }
        break;
      }

      case 'CHASE': {
        if (!playerInArena) {
          this.state = 'PATROL';
          break;
        }
        const desiredYaw = Math.atan2(-toPlayer.x, -toPlayer.z);
        this.facingYaw = this.lerpAngle(this.facingYaw, desiredYaw, 10 * dt);

        if (distToPlayer > GAME_CONSTANTS.GOBLIN_STOP_RANGE) {
          const dir = toPlayer.clone().normalize();
          this.position.x += dir.x * GAME_CONSTANTS.GOBLIN_SPEED * dt;
          this.position.z += dir.z * GAME_CONSTANTS.GOBLIN_SPEED * dt;
          movingSpeed = GAME_CONSTANTS.GOBLIN_SPEED;
        } else {
          this.state = 'TELEGRAPH';
          this.stateTimer = GAME_CONSTANTS.GOBLIN_TELEGRAPH_SEC;
          this.callbacks.onTelegraphStart();
        }
        break;
      }

      case 'TELEGRAPH': {
        this.stateTimer -= dt;
        // Track player lightly during early wind-up
        if (this.stateTimer > GAME_CONSTANTS.GOBLIN_TELEGRAPH_SEC * 0.45 && distToPlayer > 0.1) {
          const desiredYaw = Math.atan2(-toPlayer.x, -toPlayer.z);
          this.facingYaw = this.lerpAngle(this.facingYaw, desiredYaw, 8 * dt);
        }

        // Red flash visual cues + converging red parry-timing ring in final 0.25s
        const p = 1 - Math.max(0, this.stateTimer) / GAME_CONSTANTS.GOBLIN_TELEGRAPH_SEC;
        this.telegraphClubGlow.visible = true;
        this.telegraphClubMat.opacity = 0.5 + Math.sin(p * Math.PI * 7) * 0.45;
        this.telegraphClubGlow.scale.setScalar(0.9 + p * 0.75);

        if (this.stateTimer <= 0.25) {
          const ringP = 1 - Math.max(0, this.stateTimer) / 0.25;
          this.telegraphRing.visible = true;
          this.telegraphRing.quaternion.copy(camera.quaternion);
          this.telegraphRingMat.opacity = 0.95;
          this.telegraphRing.scale.setScalar(THREE.MathUtils.lerp(2.1, 0.55, ringP));
        } else {
          this.telegraphRing.visible = false;
        }

        // Wind-up posture
        this.bodyPivot.rotation.x = THREE.MathUtils.lerp(this.bodyPivot.rotation.x, 0.28, 12 * dt);
        this.bodyPivot.rotation.z = THREE.MathUtils.lerp(this.bodyPivot.rotation.z, -0.18, 12 * dt);

        if (this.stateTimer <= 0) {
          this.state = 'ATTACK';
          this.stateTimer = GAME_CONSTANTS.GOBLIN_ATTACK_SEC;
          this.attackDealtHit = false;
        }
        break;
      }

      case 'ATTACK': {
        this.stateTimer -= dt;
        // Forward club lunge
        const fwd = new THREE.Vector3(-Math.sin(this.facingYaw), 0, -Math.cos(this.facingYaw));
        this.position.x += fwd.x * 2.5 * dt;
        this.position.z += fwd.z * 2.5 * dt;
        this.bodyPivot.rotation.x = -0.38;
        this.bodyPivot.rotation.z = 0.22;

        if (!this.attackDealtHit) {
          const checkVec = player.position.clone().sub(this.position);
          checkVec.y = 0;
          const d = checkVec.length();
          const dot = d > 0.001 ? checkVec.normalize().dot(fwd) : 1;

          if (d <= GAME_CONSTANTS.GOBLIN_ATTACK_RANGE + GAME_CONSTANTS.PLAYER_RADIUS && dot >= 0.25) {
            if (player.isParryWindowActive()) {
              // Just Parry!
              this.attackDealtHit = true;
              this.state = 'STAGGER';
              this.stateTimer = GAME_CONSTANTS.PARRY_STAGGER_DURATION;
              player.onJustParrySuccess();
              this.callbacks.onParryTriggered();
              break;
            }
            if (!player.isInvulnerable()) {
              this.attackDealtHit = true;
              player.receiveDamage(GAME_CONSTANTS.GOBLIN_DAMAGE, this.position);
            }
          }
        }

        if (this.stateTimer <= 0) {
          this.state = 'RECOVER';
          this.stateTimer = GAME_CONSTANTS.GOBLIN_RECOVER_SEC;
        }
        break;
      }

      case 'RECOVER': {
        this.stateTimer -= dt;
        this.bodyPivot.rotation.x = THREE.MathUtils.lerp(this.bodyPivot.rotation.x, 0, 8 * dt);
        this.bodyPivot.rotation.z = THREE.MathUtils.lerp(this.bodyPivot.rotation.z, 0, 8 * dt);
        if (this.stateTimer <= 0) {
          this.state = playerInArena ? 'CHASE' : 'PATROL';
        }
        break;
      }

      case 'STAGGER': {
        this.stateTimer -= dt;
        this.staggerStarsGroup.visible = true;
        this.staggerStarsGroup.rotation.y += dt * 4.5;
        this.bodyPivot.rotation.x = 0.24;
        this.bodyPivot.rotation.z = Math.sin(this.animTime * 14) * 0.14;
        if (this.stateTimer <= 0) {
          this.state = 'CHASE';
        }
        break;
      }

      case 'DEAD': {
        this.stateTimer += dt;
        const p = Math.min(1, this.stateTimer / 0.8);
        this.bodyPivot.rotation.x = THREE.MathUtils.lerp(0, Math.PI * 0.48, p);
        this.bodyPivot.position.y = THREE.MathUtils.lerp(0, -0.25, p);
        if (p >= 1 && !this.deathDoneNotified) {
          this.deathDoneNotified = true;
          this.callbacks.onDefeated();
        }
        this.syncTransform();
        return;
      }
    }

    // Keep Goblin inside Area 3 arena and resolve stage collisions + player separation
    this.position.x = Math.max(-13.8, Math.min(13.8, this.position.x));
    this.position.z = Math.max(-62.5, Math.min(-36.2, this.position.z));
    stage.resolveHorizontalCollisions(this.position, GAME_CONSTANTS.GOBLIN_RADIUS);

    // Player-Goblin horizontal separation so meshes never clip
    if (player.position.y > -1.0) {
      const sep = this.position.clone().sub(player.position);
      sep.y = 0;
      const minDist = GAME_CONSTANTS.PLAYER_RADIUS + GAME_CONSTANTS.GOBLIN_RADIUS;
      const d = sep.length();
      if (d < minDist && d > 0.0001) {
        sep.normalize();
        const push = (minDist - d) * 0.5;
        this.position.x += sep.x * push;
        this.position.z += sep.z * push;
        player.position.x -= sep.x * push;
        player.position.z -= sep.z * push;
        stage.resolveHorizontalCollisions(player.position, GAME_CONSTANTS.PLAYER_RADIUS);
      }
    }

    // Procedural walk / idle / hurt flinch visuals
    if (this.state === 'PATROL' || this.state === 'CHASE' || this.state === 'RECOVER') {
      const bob =
        movingSpeed > 0.1
          ? Math.abs(Math.sin(this.animTime * 10.5)) * 0.095
          : Math.sin(this.animTime * 2.5) * 0.025;
      const hurtTilt = this.hurtFlashTimer > 0 ? 0.25 : 0;
      this.bodyPivot.position.y = bob;
      this.bodyPivot.rotation.x = THREE.MathUtils.lerp(
        this.bodyPivot.rotation.x,
        (movingSpeed > 0.1 ? -0.15 : 0) + hurtTilt,
        12 * dt,
      );
      this.bodyPivot.rotation.z = THREE.MathUtils.lerp(
        this.bodyPivot.rotation.z,
        movingSpeed > 0.1 ? Math.sin(this.animTime * 5.25) * 0.09 : 0,
        12 * dt,
      );
    }

    this.syncTransform();
  }

  private enterDead(): void {
    this.state = 'DEAD';
    this.stateTimer = 0;
    this.telegraphClubGlow.visible = false;
    this.telegraphRing.visible = false;
    this.staggerStarsGroup.visible = false;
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
