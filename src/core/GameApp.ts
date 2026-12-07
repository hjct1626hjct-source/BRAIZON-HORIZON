import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GoblinEnemy } from '../entities/GoblinEnemy';
import { Player } from '../entities/Player';
import {
  GAME_CONSTANTS,
  GameSettings,
  GameState,
  SHADOW_MAP_SIZES,
} from '../types/game';
import { GameHUD } from '../ui/GameHUD';
import { LoadingOverlay } from '../ui/LoadingOverlay';
import { ResultModal } from '../ui/ResultModal';
import { SettingsModal } from '../ui/SettingsModal';
import { TitleScreen } from '../ui/TitleScreen';
import { ModelLoader, Step1Assets } from '../world/ModelLoader';
import { Step1Stage } from '../world/Step1Stage';
import { AudioManager } from './AudioManager';
import { InputManager } from './InputManager';
import { SaveManager } from './SaveManager';

interface TransientEffect {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  age: number;
  maxAge: number;
  growSpeed: number;
}

export class GameApp {
  private container: HTMLElement;
  private saveManager: SaveManager;
  private audio: AudioManager;

  // Three.js core
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private hemiLight: THREE.HemisphereLight;
  private dirLight: THREE.DirectionalLight;
  private envRenderTarget: THREE.WebGLRenderTarget | null = null;

  // Dynamic resolution scaling state
  private currentPixelRatio = 1;
  private emaFrameMs = 16.6;
  private lastDrsUpdateMs = 0;

  // Game world & entities
  private stage!: Step1Stage;
  private assets: Step1Assets | null = null;
  private player!: Player;
  private goblin!: GoblinEnemy;

  // Input & UI
  private input: InputManager;
  private loadingUI: LoadingOverlay;
  private titleUI: TitleScreen;
  private hudUI: GameHUD;
  private settingsModal: SettingsModal;
  private resultModal: ResultModal;

  // State machine & timers
  private state: GameState = 'LOADING';
  private stateBeforePause: GameState = 'TITLE';
  private settings: GameSettings;
  private rafId: number | null = null;
  private lastFrameTimestamp = 0;
  private elapsedTime = 0;
  private runTimerSec = 0;
  private parryCount = 0;
  private checkpointSavedThisRun = false;
  private waitForGateExitInFreeRoam = false;

  // Transition & juice timers
  private transitionElapsed = 0;
  private transitionFromPos = new THREE.Vector3();
  private transitionFromLook = new THREE.Vector3();
  private transitionToPos = new THREE.Vector3();
  private transitionToLook = new THREE.Vector3();

  private hitStopTimer = 0;
  private parrySlowMoTimer = 0;
  private transientEffects: TransientEffect[] = [];
  private sharedRingGeo = new THREE.RingGeometry(0.45, 0.78, 32);
  private sharedSparkGeo = new THREE.OctahedronGeometry(0.14, 0);

  private boundResize: () => void;
  private disposed = false;

  constructor(container: HTMLElement) {
    this.container = container;
    this.saveManager = new SaveManager();
    this.settings = this.saveManager.getSettings();
    this.audio = new AudioManager(this.settings.sfxVolume);

    // Initialize Renderer with 60fps & iPad Safari optimizations
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.currentPixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(this.currentPixelRatio);
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.domElement.className = 'game-canvas';
    this.container.appendChild(this.renderer.domElement);

    // Scene & Camera
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x98c9e4, 0.0055);

    this.camera = new THREE.PerspectiveCamera(
      55,
      window.innerWidth / Math.max(1, window.innerHeight),
      0.15,
      360,
    );

    // One-time PMREM environment for metallic PBR highlights (zero per-frame cost)
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const roomEnv = new RoomEnvironment();
    this.envRenderTarget = pmrem.fromScene(roomEnv, 0.04);
    this.scene.environment = this.envRenderTarget.texture;
    this.scene.environmentIntensity = 0.65;
    roomEnv.dispose();
    pmrem.dispose();

    // Strictly 1 HemisphereLight + 1 DirectionalLight
    this.hemiLight = new THREE.HemisphereLight(0xbbe4ff, 0x3b4d38, 1.05);
    this.scene.add(this.hemiLight);

    this.dirLight = new THREE.DirectionalLight(0xfff1d6, 2.1);
    this.dirLight.position.set(14, 26, 10);
    this.dirLight.target.position.set(0, 0, -4);
    this.dirLight.castShadow = true;
    const shadowSize = SHADOW_MAP_SIZES[this.settings.shadows];
    this.dirLight.shadow.mapSize.set(shadowSize, shadowSize);
    this.dirLight.shadow.camera.left = -18;
    this.dirLight.shadow.camera.right = 18;
    this.dirLight.shadow.camera.top = 22;
    this.dirLight.shadow.camera.bottom = -22;
    this.dirLight.shadow.camera.near = 2;
    this.dirLight.shadow.camera.far = 72;
    this.dirLight.shadow.bias = -0.0005;
    this.dirLight.shadow.normalBias = 0.025;
    this.scene.add(this.dirLight);
    this.scene.add(this.dirLight.target);

    // Input & UI setup
    this.input = new InputManager(this.renderer.domElement, () => this.audio.unlock());
    this.loadingUI = new LoadingOverlay(this.container);

    this.titleUI = new TitleScreen(this.container, {
      onNewGame: () => this.startNewGame(),
      onContinue: () => this.continueFromCheckpoint(),
      onOpenSettings: () => this.openSettings(),
    });

    this.hudUI = new GameHUD(this.container, this.input);

    this.settingsModal = new SettingsModal(this.container, this.settings, {
      onChange: (patch) => this.applySettings(patch),
      onReturnToTitle: () => {
        this.audio.playButton();
        this.settingsModal.close();
        this.enterTitleState();
      },
      onClose: () => {
        this.audio.playButton();
        this.closeSettings();
      },
    });

    this.resultModal = new ResultModal(this.container, {
      onRetry: () => {
        this.audio.playButton();
        this.handleRetry();
      },
      onFreeRoam: () => {
        this.audio.playButton();
        this.handleFreeRoam();
      },
      onTitle: () => {
        this.audio.playButton();
        this.resultModal.hide();
        this.enterTitleState();
      },
    });

    this.boundResize = () => this.handleResize();
    window.addEventListener('resize', this.boundResize);

    void this.bootstrap();
  }

  private async bootstrap(): Promise<void> {
    this.stage = new Step1Stage();
    this.scene.add(this.stage.group);

    const loader = new ModelLoader();
    this.assets = await loader.loadAll((progress) => {
      this.loadingUI.setProgress(progress);
    });
    if (this.disposed) return;

    this.player = new Player(this.assets.player, {
      onAttackSwing: (step) => this.audio.playSwordSwing(step),
      onParryStart: () => this.audio.playParryStart(),
      onDodge: () => this.audio.playDodge(),
      onJump: () => this.audio.playJump(),
      onWireShoot: () => this.audio.playWireShoot(),
      onHeal: (healed) => {
        this.audio.playHeal();
        if (healed > 0) {
          this.hudUI.spawnFloatingNumber(
            this.player.position.clone().add(new THREE.Vector3(0, 1.8, 0)),
            this.camera,
            `+${Math.round(healed)}`,
            'heal',
          );
        }
      },
      onHurt: (amount, pos) => {
        this.audio.playPlayerHurt();
        this.hudUI.triggerHurtVignette();
        this.hudUI.spawnFloatingNumber(pos, this.camera, `-${amount}`, 'player-hit');
      },
      onDefeat: () => {
        this.audio.playDefeat();
        this.state = 'DEFEAT';
        this.input.setGameplayActive(false);
        this.hudUI.setVisible(false);
        this.resultModal.showDefeat();
      },
      onChasmFall: (safePos) => {
        this.hudUI.triggerChasmFade();
        this.player.position.copy(safePos);
        this.player.snapFollowCamera(this.camera);
        this.hudUI.showToast('崖下から復帰した');
      },
    });

    this.goblin = new GoblinEnemy(this.assets.goblin, {
      onTelegraphStart: () => this.audio.playEnemyWarning(),
      onParryTriggered: () => {
        this.audio.playParrySuccess();
        this.parryCount += 1;
        this.parrySlowMoTimer = GAME_CONSTANTS.PARRY_SLOWMO_DURATION;
        this.hudUI.triggerParryBanner();
        this.spawnParryShockwave(
          this.player.position.clone().add(new THREE.Vector3(0, 1.1, -0.5)),
        );
      },
      onHitTarget: (damage, worldPos, isCounter) => {
        this.audio.playSwordHit(isCounter);
        this.hitStopTimer = GAME_CONSTANTS.HITSTOP_DURATION;
        this.player.triggerCameraShake(isCounter ? 0.22 : 0.11, 0.12);
        this.hudUI.spawnFloatingNumber(
          worldPos,
          this.camera,
          `${damage}${isCounter ? '!' : ''}`,
          isCounter ? 'counter' : 'normal',
        );
        this.spawnHitSparks(worldPos, isCounter);
      },
      onDefeated: () => {
        this.stage.setClearGateOpen(true);
        this.audio.playClear();
        this.saveManager.recordClearTime(this.runTimerSec);
        this.state = 'CLEAR';
        this.input.setGameplayActive(false);
        this.hudUI.setVisible(false);
        this.resultModal.showClear(this.runTimerSec, this.parryCount);
      },
    });

    this.scene.add(this.player.group);
    this.scene.add(this.player.getWireBeamObject());
    this.scene.add(this.goblin.group);

    this.loadingUI.hide();
    this.enterTitleState();

    this.lastFrameTimestamp = performance.now();
    this.rafId = window.requestAnimationFrame((ts) => this.loop(ts));
  }

  private enterTitleState(): void {
    this.state = 'TITLE';
    this.input.setGameplayActive(false);
    this.hudUI.setVisible(false);
    this.resultModal.hide();
    this.settingsModal.close();

    this.player.resetForNewGame();
    this.goblin.reset();
    this.stage.setClearGateOpen(false);

    this.camera.position.set(...GAME_CONSTANTS.TITLE_CAM_POS);
    this.camera.lookAt(...GAME_CONSTANTS.TITLE_CAM_LOOK);

    this.titleUI.show(this.saveManager.hasCheckpoint());
  }

  private startNewGame(): void {
    this.audio.unlock();
    this.audio.playButton();
    this.beginPlayTransition(false);
  }

  private continueFromCheckpoint(): void {
    this.audio.unlock();
    this.audio.playButton();
    this.beginPlayTransition(this.saveManager.hasCheckpoint());
  }

  private beginPlayTransition(fromCheckpoint: boolean): void {
    this.runTimerSec = 0;
    this.parryCount = 0;
    this.hitStopTimer = 0;
    this.parrySlowMoTimer = 0;
    this.waitForGateExitInFreeRoam = false;
    this.stage.setClearGateOpen(false);
    this.goblin.reset();

    if (fromCheckpoint) {
      this.player.resetAtArea3Checkpoint();
      this.checkpointSavedThisRun = true;
    } else {
      this.player.resetForNewGame();
      this.checkpointSavedThisRun = false;
    }

    this.transitionFromPos.copy(this.camera.position);
    this.transitionFromLook.set(...GAME_CONSTANTS.TITLE_CAM_LOOK);
    const snap = this.player.getFollowCameraSnapshot();
    this.transitionToPos.copy(snap.pos);
    this.transitionToLook.copy(snap.look);
    this.transitionElapsed = 0;

    this.state = 'TRANSITION';
    this.titleUI.fadeOutAndHide(650);
  }

  private openSettings(): void {
    if (this.state === 'LOADING' || this.state === 'TRANSITION') return;
    this.audio.unlock();
    this.audio.playButton();
    this.stateBeforePause = this.state;
    this.state = 'PAUSED';
    this.input.setGameplayActive(false);
    this.settingsModal.open(this.settings, this.stateBeforePause === 'PLAYING');
  }

  private closeSettings(): void {
    this.settingsModal.close();
    this.state = this.stateBeforePause;
    if (this.state === 'PLAYING') {
      this.input.setGameplayActive(true);
    }
  }

  private applySettings(patch: Partial<GameSettings>): void {
    this.settings = this.saveManager.updateSettings(patch);
    this.audio.setVolume(this.settings.sfxVolume);

    if (patch.shadows !== undefined) {
      const size = SHADOW_MAP_SIZES[this.settings.shadows];
      this.dirLight.shadow.mapSize.set(size, size);
      if (this.dirLight.shadow.map) {
        this.dirLight.shadow.map.dispose();
        this.dirLight.shadow.map = null;
      }
    }
  }

  private handleRetry(): void {
    this.resultModal.hide();
    this.hitStopTimer = 0;
    this.parrySlowMoTimer = 0;
    this.waitForGateExitInFreeRoam = false;
    this.stage.setClearGateOpen(false);
    this.goblin.reset();

    if (this.state === 'DEFEAT') {
      // Respawn directly before Area 3 with full HP & Potions
      this.player.resetAtArea3Checkpoint();
      this.checkpointSavedThisRun = true;
    } else {
      // Full Step 1 restart from Area 1 after clearing
      this.runTimerSec = 0;
      this.parryCount = 0;
      this.player.resetForNewGame();
      this.checkpointSavedThisRun = false;
    }

    this.player.snapFollowCamera(this.camera);
    this.state = 'PLAYING';
    this.hudUI.setVisible(true);
    this.input.setGameplayActive(true);
  }

  private handleFreeRoam(): void {
    this.resultModal.hide();
    this.waitForGateExitInFreeRoam = true;
    this.stage.setClearGateOpen(true);
    this.state = 'PLAYING';
    this.hudUI.setVisible(true);
    this.input.setGameplayActive(true);
  }

  private spawnParryShockwave(center: THREE.Vector3): void {
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x52f4ff,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(this.sharedRingGeo, ringMat);
    ring.position.copy(center);
    ring.quaternion.copy(this.camera.quaternion);
    this.scene.add(ring);
    this.transientEffects.push({
      mesh: ring,
      mat: ringMat,
      age: 0,
      maxAge: 0.42,
      growSpeed: 9.5,
    });
  }

  private spawnHitSparks(center: THREE.Vector3, isCounter: boolean): void {
    const sparkMat = new THREE.MeshBasicMaterial({
      color: isCounter ? 0x45f2ff : 0xffdf7a,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const burst = new THREE.Mesh(this.sharedSparkGeo, sparkMat);
    burst.position.copy(center);
    burst.scale.setScalar(isCounter ? 2.2 : 1.4);
    this.scene.add(burst);
    this.transientEffects.push({
      mesh: burst,
      mat: sparkMat,
      age: 0,
      maxAge: 0.22,
      growSpeed: 5.5,
    });
  }

  private updateTransientEffects(dt: number): void {
    for (let i = this.transientEffects.length - 1; i >= 0; i--) {
      const fx = this.transientEffects[i];
      fx.age += dt;
      if (fx.age >= fx.maxAge) {
        this.scene.remove(fx.mesh);
        fx.mat.dispose();
        this.transientEffects.splice(i, 1);
      } else {
        const p = fx.age / fx.maxAge;
        fx.mesh.scale.addScalar(fx.growSpeed * dt);
        fx.mat.opacity = 1 - p;
      }
    }
  }

  private updateDynamicResolution(rawMs: number, timestamp: number): void {
    const clampedMs = Math.min(250, Math.max(4, rawMs));
    this.emaFrameMs = this.emaFrameMs * 0.85 + clampedMs * 0.15;
    if (timestamp - this.lastDrsUpdateMs < 500) return;

    const maxDpr = Math.min(window.devicePixelRatio || 1, 2);
    let nextRatio = this.currentPixelRatio;
    if (this.emaFrameMs > 55 && this.currentPixelRatio > 0.5) {
      nextRatio = Math.max(0.5, Number((this.currentPixelRatio - 0.25).toFixed(2)));
    } else if (this.emaFrameMs < 14 && this.currentPixelRatio < maxDpr) {
      nextRatio = Math.min(maxDpr, Number((this.currentPixelRatio + 0.25).toFixed(2)));
    }

    if (nextRatio !== this.currentPixelRatio) {
      this.currentPixelRatio = nextRatio;
      this.lastDrsUpdateMs = timestamp;
      this.renderer.setPixelRatio(nextRatio);
      this.renderer.setSize(window.innerWidth, Math.max(1, window.innerHeight));
    }
  }

  private loop(timestamp: number): void {
    if (this.disposed) return;
    this.rafId = window.requestAnimationFrame((ts) => this.loop(ts));

    const minFrameMs = this.settings.targetFps === 30 ? 1000 / 30 - 1 : 0;
    const rawMs = timestamp - this.lastFrameTimestamp;
    if (minFrameMs > 0 && rawMs < minFrameMs) {
      return;
    }
    this.lastFrameTimestamp = timestamp;
    this.updateDynamicResolution(rawMs, timestamp);

    const realDt = Math.min(Math.max(0.001, rawMs / 1000), GAME_CONSTANTS.MAX_DT);
    this.elapsedTime += realDt;

    this.stepFrame(realDt);
    this.renderer.render(this.scene, this.camera);
  }

  private stepFrame(realDt: number): void {
    // Handle pause/settings toggle shortcut (Esc or Settings button)
    if (this.input.consumePause()) {
      if (this.state === 'PLAYING') {
        this.openSettings();
        return;
      }
      if (this.state === 'PAUSED' && this.settingsModal.isOpen()) {
        this.audio.playButton();
        this.closeSettings();
        return;
      }
    }

    if (this.state === 'TITLE') {
      this.stage.update(realDt, this.elapsedTime);
      this.player.updateTitleIdle(realDt, this.elapsedTime);
      this.dirLight.position.set(this.player.position.x + 14, 26, this.player.position.z + 12);
      this.dirLight.target.position.set(this.player.position.x, 0, this.player.position.z - 4);
      this.dirLight.target.updateMatrixWorld();
      return;
    }

    if (this.state === 'TRANSITION') {
      this.stage.update(realDt, this.elapsedTime);
      this.player.updateTitleIdle(realDt, this.elapsedTime);
      this.transitionElapsed += realDt;
      const t = Math.min(1, this.transitionElapsed / GAME_CONSTANTS.TITLE_TRANSITION_SEC);
      // Cubic ease in-out
      const ease = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

      this.camera.position.lerpVectors(this.transitionFromPos, this.transitionToPos, ease);
      const look = new THREE.Vector3().lerpVectors(
        this.transitionFromLook,
        this.transitionToLook,
        ease,
      );
      this.camera.lookAt(look);

      if (t >= 1) {
        this.player.snapFollowCamera(this.camera);
        this.state = 'PLAYING';
        this.hudUI.setVisible(true);
        this.input.setGameplayActive(true);
      }
      return;
    }

    if (this.state !== 'PLAYING') {
      // Keep gentle sky/world animation in pause/result background
      this.stage.update(realDt * 0.25, this.elapsedTime);
      return;
    }

    // Check locked Burst Gear feedback
    if (this.input.consumeBurstTapped()) {
      this.audio.playLocked();
      this.hudUI.showToast('まだ解放されていません');
    }

    // Apply camera look deltas even during hitstop/slowmo for responsive feel
    const look = this.input.consumeLookDelta();
    if (look.x !== 0 || look.y !== 0) {
      this.player.applyLookDelta(look.x, look.y, this.settings.cameraSensitivity);
    }

    // Time scaling (hitstop & Just Parry slow-motion)
    let simScale = 1.0;
    if (this.hitStopTimer > 0) {
      this.hitStopTimer = Math.max(0, this.hitStopTimer - realDt);
      simScale = 0.02;
    } else if (this.parrySlowMoTimer > 0) {
      this.parrySlowMoTimer = Math.max(0, this.parrySlowMoTimer - realDt);
      simScale = GAME_CONSTANTS.PARRY_TIMESCALE;
    }
    const simDt = realDt * simScale;

    if (this.goblin.state !== 'DEAD') {
      this.runTimerSec += realDt;
    }

    this.stage.update(simDt, this.elapsedTime);
    this.updateTransientEffects(realDt);

    const moveVec = this.input.getMoveVector();
    const enemyTarget = this.goblin.state !== 'DEAD' ? this.goblin.position : null;

    const attackHitbox = this.player.update(simDt, realDt, this.stage, this.camera, enemyTarget, {
      moveX: moveVec.x,
      moveY: moveVec.y,
      dashHeld: this.input.isDashHeld(),
      attackPressed: this.input.consumeAttack(),
      parryPressed: this.input.consumeParry(),
      dodgePressed: this.input.consumeDodge(),
      wirePressed: this.input.consumeWire(),
      jumpPressed: this.input.consumeJump(),
      potionPressed: this.input.consumePotion(),
    });

    this.goblin.update(simDt, this.player, this.stage, attackHitbox, this.camera);
    this.player.updateCamera(this.camera, realDt);

    // Keep tight directional shadow frustum centered around Leonis
    const px = this.player.position.x;
    const pz = this.player.position.z;
    this.dirLight.position.set(px + 14, 26, pz + 12);
    this.dirLight.target.position.set(px, 0, pz - 4);
    this.dirLight.target.updateMatrixWorld();

    // Checkpoint trigger upon crossing to Area 3 (z < -36)
    if (!this.checkpointSavedThisRun && this.player.position.z < GAME_CONSTANTS.AREA3_CHECKPOINT_Z) {
      this.checkpointSavedThisRun = true;
      this.saveManager.saveArea3Checkpoint();
      this.hudUI.showToast('チェックポイント保存：森の遺跡広場');
    }

    // Optional Clear Gate re-trigger when walking into portal in Free Roam (only after walking past z > -59)
    if (this.goblin.state === 'DEAD') {
      const insideGate = this.stage.isInsideClearGate(this.player.position);
      if (this.waitForGateExitInFreeRoam) {
        if (this.player.position.z > -59) {
          this.waitForGateExitInFreeRoam = false;
        }
      } else if (insideGate) {
        this.state = 'CLEAR';
        this.input.setGameplayActive(false);
        this.hudUI.setVisible(false);
        this.resultModal.showClear(this.runTimerSec, this.parryCount);
        return;
      }
    }

    // Update HUD
    const goblinAlive = this.goblin.state !== 'DEAD';
    const parryHint = this.input.isTouchDevice()
      ? 'Parryボタンでジャストパリィ'
      : '右クリック / Q でジャストパリィ';
    const objectiveText = !goblinAlive
      ? 'クリアゲートが開いた！（奥の青い光へ進むか自由に探索）'
      : this.player.position.z < -34
        ? `目標: ゴブリンを倒せ（${parryHint}）`
        : '目標: ワイヤーで谷を渡り、ゴブリンを倒せ';

    this.hudUI.update(realDt, {
      playerHp: this.player.hp,
      playerMaxHp: GAME_CONSTANTS.PLAYER_MAX_HP,
      playerStamina: this.player.stamina,
      playerMaxStamina: GAME_CONSTANTS.PLAYER_MAX_STAMINA,
      potions: this.player.potions,
      playerPos: this.player.position,
      playerYaw: this.player.group.rotation.y,
      goblinPos: this.goblin.position,
      goblinHp: this.goblin.hp,
      goblinMaxHp: GAME_CONSTANTS.GOBLIN_MAX_HP,
      goblinAlive,
      goblinEngaged: this.goblin.isEngaged(this.player.position),
      wireLocked: this.player.canLockWire(this.stage, this.camera),
      wireAnchorPos: this.stage.wireAnchorPos,
      objectiveText,
    }, this.camera);
  }

  private handleResize(): void {
    const w = window.innerWidth;
    const h = Math.max(1, window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.currentPixelRatio = Math.min(this.currentPixelRatio, Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setPixelRatio(this.currentPixelRatio);
    this.renderer.setSize(w, h);
  }

  dispose(): void {
    this.disposed = true;
    if (this.rafId !== null) window.cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.boundResize);

    this.input.dispose();
    this.loadingUI.dispose();
    this.titleUI.dispose();
    this.hudUI.dispose();
    this.settingsModal.dispose();
    this.resultModal.dispose();

    this.player?.dispose();
    this.goblin?.dispose();
    this.stage?.dispose();
    this.assets?.dispose();

    for (const fx of this.transientEffects) {
      this.scene.remove(fx.mesh);
      fx.mat.dispose();
    }
    this.sharedRingGeo.dispose();
    this.sharedSparkGeo.dispose();

    this.envRenderTarget?.dispose();
    this.dirLight.shadow.map?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
    this.audio.dispose();
  }
}
