import * as THREE from 'three';
import { InputManager } from '../core/InputManager';
import { GAME_CONSTANTS } from '../types/game';

const PORTRAIT_SVG = `
<svg viewBox="0 0 64 64" width="56" height="56" aria-hidden="true">
  <defs>
    <radialGradient id="bgHero" cx="50%" cy="42%" r="60%">
      <stop offset="0%" stop-color="#294c66"/>
      <stop offset="65%" stop-color="#132233"/>
      <stop offset="100%" stop-color="#09101a"/>
    </radialGradient>
    <linearGradient id="skinGrad" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#fce0c4"/>
      <stop offset="100%" stop-color="#dfa67c"/>
    </linearGradient>
    <linearGradient id="hairGrad" x1="0.1" y1="0" x2="0.9" y2="1">
      <stop offset="0%" stop-color="#7c4b2c"/>
      <stop offset="55%" stop-color="#4e2c18"/>
      <stop offset="100%" stop-color="#2d180c"/>
    </linearGradient>
    <linearGradient id="tunicGrad" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#243244"/>
      <stop offset="100%" stop-color="#0f1620"/>
    </linearGradient>
  </defs>
  <rect width="64" height="64" fill="url(#bgHero)"/>
  <!-- Subtle cyan arcane ring behind head -->
  <circle cx="32" cy="30" r="26" fill="none" stroke="#00eaff" stroke-opacity="0.32" stroke-width="1.2"/>
  <circle cx="32" cy="30" r="22" fill="none" stroke="#00eaff" stroke-opacity="0.14" stroke-width="0.8"/>
  <!-- High-collar dark tunic & pauldrons -->
  <path d="M8 64 L15 46 L24 41 L32 45 L40 41 L49 46 L56 64 Z" fill="url(#tunicGrad)" stroke="#090e14" stroke-width="1.2"/>
  <path d="M22 42 L26 49 L32 51 L38 49 L42 42" fill="#182330" stroke="#0a1017" stroke-width="1"/>
  <!-- Glowing cyan rune lines on chest & collar -->
  <path d="M18 48 L26 62 M46 48 L38 62" stroke="#00eaff" stroke-width="2.2" stroke-linecap="round"/>
  <path d="M18 48 L26 62 M46 48 L38 62" stroke="#d0fcff" stroke-width="0.8" stroke-linecap="round"/>
  <!-- Neck & chin shadow -->
  <path d="M28 38 L28 45 L32 48 L36 45 L36 38 Z" fill="#d3966d"/>
  <path d="M27 38 Q32 41 37 38 L36 42 Q32 44 28 42 Z" fill="#b47550" opacity="0.65"/>
  <!-- Anime jawline & face -->
  <path d="M21 24 C21 16, 43 16, 43 24 L42.5 32 C41.5 37.5, 36.5 41.5, 32 42 C27.5 41.5, 22.5 37.5, 21.5 32 Z" fill="url(#skinGrad)" stroke="#7a4c32" stroke-width="0.6"/>
  <!-- Determined brows -->
  <path d="M23 26.2 L29.6 28" stroke="#2c170b" stroke-width="1.8" stroke-linecap="round"/>
  <path d="M41 26.2 L34.4 28" stroke="#2c170b" stroke-width="1.8" stroke-linecap="round"/>
  <!-- Sharp anime eyes -->
  <path d="M23.5 29.2 Q26.8 27.6 29.8 29.5 Q26.8 31.2 23.5 29.2 Z" fill="#ffffff"/>
  <path d="M40.5 29.2 Q37.2 27.6 34.2 29.5 Q37.2 31.2 40.5 29.2 Z" fill="#ffffff"/>
  <circle cx="27" cy="29.4" r="1.55" fill="#17466e"/>
  <circle cx="37" cy="29.4" r="1.55" fill="#17466e"/>
  <circle cx="27" cy="29.4" r="0.7" fill="#091929"/>
  <circle cx="37" cy="29.4" r="0.7" fill="#091929"/>
  <circle cx="27.8" cy="28.7" r="0.55" fill="#ffffff"/>
  <circle cx="37.8" cy="28.7" r="0.55" fill="#ffffff"/>
  <!-- Nose & confident mouth -->
  <path d="M32 30.8 L31.2 33.8" stroke="#ba7d56" stroke-width="1.1" stroke-linecap="round"/>
  <path d="M29 36.8 Q32 37.6 35.5 36.2" stroke="#99563b" stroke-width="1.3" fill="none" stroke-linecap="round"/>
  <!-- Spiky chestnut-brown hair + highlight strands -->
  <path d="M17.5 29 C16 17, 23 9, 32 9 C41 9, 48 17, 46.5 29 L43.5 22 L40.5 26.5 L36.5 19.5 L32 25.5 L27.5 19.5 L23.5 26.5 L20.5 22 Z" fill="url(#hairGrad)"/>
  <path d="M19 19 L12 14.5 L20.5 13.5 L25 6 L31.5 11.5 L38 6 L42.5 13.5 L51 14 L45 20 Z" fill="url(#hairGrad)"/>
  <path d="M24 14 L29 18 M35 12 L38 18" stroke="#9d6642" stroke-width="1.2" stroke-linecap="round" opacity="0.7"/>
</svg>`;

const LOCK_SVG = `
<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
  <rect x="5" y="11" width="14" height="10" rx="2" fill="rgba(180,120,70,0.42)" stroke="#c7a26a"/>
  <path d="M8 11V7a4 4 0 0 1 8 0v4" stroke="#d9c6a3"/>
  <circle cx="12" cy="16" r="1.4" fill="#ffe7bd"/>
</svg>`;

const POTION_SVG = `
<svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">
  <rect x="11" y="3" width="6" height="3.5" rx="1" fill="#c79e61"/>
  <path d="M11 6.5 L17 6.5 L16 10 L21 15.5 C22.5 17.5 21.5 23 17 24 L11 24 C6.5 23 5.5 17.5 7 15.5 L12 10 Z" fill="rgba(220,38,58,0.88)" stroke="#f6c7cc" stroke-width="1.3"/>
  <path d="M9.5 17.5 Q14 15.5 18.5 17.5" stroke="#ff96a3" stroke-width="1.5" fill="none"/>
</svg>`;

const SWORD_ICON_SVG = `
<svg width="34" height="34" viewBox="0 0 36 36" aria-hidden="true">
  <g transform="rotate(42 18 18)">
    <rect x="16.2" y="4" width="3.6" height="19" rx="1" fill="#d9f4ff" stroke="#00eaff" stroke-width="1"/>
    <polygon points="18,1.5 20.2,5 15.8,5" fill="#ffffff"/>
    <rect x="12" y="22.5" width="12" height="2.6" rx="1" fill="#d4b475"/>
    <rect x="16.7" y="25" width="2.6" height="6.5" rx="1" fill="#705832"/>
    <circle cx="18" cy="32.5" r="2" fill="#d4b475"/>
  </g>
</svg>`;

const GEAR_SVG = `
<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <circle cx="12" cy="12" r="3.2"></circle>
  <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"></path>
</svg>`;

const ATTACK_SVG = `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M14.5 17.5L3 6V3h3l11.5 11.5M13 19l6-6M16 16l4 4M19 21l2-2"/></svg>`;
const PARRY_SVG = `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l7 3v5c0 4.5-3 8.2-7 10-4-1.8-7-5.5-7-10V6l7-3z"/><path d="M9 12l2 2 4-4"/></svg>`;
const WIRE_SVG = `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 19L19 5M14 5h5v5"/><path d="M8 16c2 2 5 2 7 0s2-5 0-7"/></svg>`;
const DODGE_SVG = `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M13 4v4l4 2-3 4 3 6M7 13l4-2M4 18h6"/></svg>`;
const JUMP_SVG = `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 19V6M6 12l6-6 6 6"/></svg>`;

export interface HudStateSnapshot {
  playerHp: number;
  playerMaxHp: number;
  playerStamina: number;
  playerMaxStamina: number;
  potions: number;
  playerPos: THREE.Vector3;
  playerYaw: number;
  goblinPos: THREE.Vector3;
  goblinHp: number;
  goblinMaxHp: number;
  goblinAlive: boolean;
  goblinEngaged: boolean;
  wireLocked: boolean;
  wireAnchorPos: THREE.Vector3;
  objectiveText: string;
}

export class GameHUD {
  readonly element: HTMLElement;
  private hpFill: HTMLElement;
  private hpText: HTMLElement;
  private staminaFill: HTMLElement;
  private potionSlot: HTMLButtonElement;
  private potionBadge: HTMLElement;
  private burstSlot: HTMLButtonElement;
  private objectiveEl: HTMLElement;
  private goblinPanel: HTMLElement;
  private goblinHpFill: HTMLElement;
  private goblinHpTrail: HTMLElement;
  private minimapCanvas: HTMLCanvasElement;
  private minimapCtx: CanvasRenderingContext2D;
  private joystickZone: HTMLElement;
  private joystickKnob: HTMLElement;
  private wireBtn: HTMLButtonElement;
  private wireReticle: HTMLElement;
  private parryBanner: HTMLElement;
  private toastStack: HTMLElement;
  private floatLayer: HTMLElement;
  private hurtVignette: HTMLElement;
  private fadeCurtain: HTMLElement;

  private parryBannerTimer = 0;
  private hurtVignetteTimer = 0;
  private fadeCurtainTimer = 0;
  private lastGoblinTrail = 100;

  constructor(parent: HTMLElement, input: InputManager) {
    this.element = document.createElement('div');
    this.element.className = 'game-hud hidden';
    this.element.innerHTML = `
      <div class="hud-vignette-hurt"></div>
      <div class="hud-fade-curtain"></div>

      <div class="hud-top-left">
        <div class="player-bars-row">
          <div class="portrait-frame">${PORTRAIT_SVG}</div>
          <div class="status-bars-col">
            <div class="bar-wrap">
              <div class="bar-label"><span>HP</span><span id="hud-hp-num">100 / 100</span></div>
              <div class="bar-track"><div class="bar-fill hp-fill" id="hud-hp-fill"></div></div>
            </div>
            <div class="bar-wrap">
              <div class="bar-label"><span>STAMINA</span></div>
              <div class="bar-track stamina-track"><div class="bar-fill stamina-fill" id="hud-stamina-fill"></div></div>
            </div>
          </div>
        </div>

        <div class="quick-slots-row">
          <button type="button" class="hud-circle-slot locked" id="hud-burst-btn" aria-label="Burst Gear (Locked)">
            <div class="hud-circle-disc">${LOCK_SVG}</div>
            <span class="hud-slot-caption">Burst Gear</span>
          </button>
          <button type="button" class="hud-circle-slot" id="hud-potion-btn" aria-label="Potion">
            <div class="hud-circle-disc">
              ${POTION_SVG}
              <span class="potion-badge" id="hud-potion-count">x2</span>
            </div>
            <span class="hud-slot-caption">Potion</span>
          </button>
        </div>
      </div>

      <div class="hud-top-center">
        <div class="objective-banner" id="hud-objective">目標: ワイヤーで谷を渡り、ゴブリンを倒せ</div>
        <div class="goblin-bar-panel" id="hud-goblin-panel">
          <div class="goblin-name">GOBLIN</div>
          <div class="goblin-hp-track">
            <div class="goblin-hp-trail" id="hud-goblin-trail"></div>
            <div class="goblin-hp-fill" id="hud-goblin-fill"></div>
          </div>
        </div>
      </div>

      <div class="hud-top-right">
        <div class="minimap-row">
          <button type="button" class="round-ui-btn" id="hud-settings-btn" aria-label="Settings">
            ${GEAR_SVG}
          </button>
          <div class="minimap-bezel">
            <canvas class="minimap-canvas" width="180" height="180"></canvas>
          </div>
        </div>
        <div class="weapon-slot-frame" title="Cyan Rune Broadsword">
          ${SWORD_ICON_SVG}
          <span class="weapon-slot-tag">EQUIP</span>
        </div>
      </div>

      <div class="joystick-zone ${input.isTouchDevice() ? '' : 'desktop-subtle'}" id="hud-joystick-zone">
        <div class="joystick-base">
          <div class="joystick-knob" id="hud-joystick-knob"></div>
        </div>
      </div>

      <div class="action-cluster">
        <button type="button" class="touch-action-btn btn-attack" id="hud-btn-attack">
          <span class="btn-key">LMB</span>
          ${ATTACK_SVG}
          <span class="btn-name">Attack</span>
        </button>
        <button type="button" class="touch-action-btn btn-parry" id="hud-btn-parry">
          <span class="btn-key">RMB / Q</span>
          ${PARRY_SVG}
          <span class="btn-name">Parry</span>
        </button>
        <button type="button" class="touch-action-btn btn-wire" id="hud-btn-wire">
          <span class="btn-key">E</span>
          ${WIRE_SVG}
          <span class="btn-name">Wire</span>
        </button>
        <button type="button" class="touch-action-btn btn-dodge" id="hud-btn-dodge">
          <span class="btn-key">Shift</span>
          ${DODGE_SVG}
          <span class="btn-name">Dodge</span>
        </button>
        <button type="button" class="touch-action-btn btn-jump" id="hud-btn-jump">
          <span class="btn-key">Space</span>
          ${JUMP_SVG}
          <span class="btn-name">Jump</span>
        </button>
      </div>

      <div class="wire-reticle hidden" id="hud-wire-reticle">
        <div class="wire-reticle-ring"><div class="wire-reticle-dot"></div></div>
        <div class="wire-reticle-label">WIRE [E]</div>
      </div>

      <div class="parry-banner" id="hud-parry-banner">PARRY! COUNTER x2.5</div>
      <div class="toast-stack" id="hud-toast-stack"></div>
      <div class="floating-numbers-layer" id="hud-float-layer"></div>
    `;

    this.hpFill = this.element.querySelector('#hud-hp-fill') as HTMLElement;
    this.hpText = this.element.querySelector('#hud-hp-num') as HTMLElement;
    this.staminaFill = this.element.querySelector('#hud-stamina-fill') as HTMLElement;
    this.potionSlot = this.element.querySelector('#hud-potion-btn') as HTMLButtonElement;
    this.potionBadge = this.element.querySelector('#hud-potion-count') as HTMLElement;
    this.burstSlot = this.element.querySelector('#hud-burst-btn') as HTMLButtonElement;
    this.objectiveEl = this.element.querySelector('#hud-objective') as HTMLElement;
    this.goblinPanel = this.element.querySelector('#hud-goblin-panel') as HTMLElement;
    this.goblinHpFill = this.element.querySelector('#hud-goblin-fill') as HTMLElement;
    this.goblinHpTrail = this.element.querySelector('#hud-goblin-trail') as HTMLElement;
    this.minimapCanvas = this.element.querySelector('.minimap-canvas') as HTMLCanvasElement;
    this.minimapCtx = this.minimapCanvas.getContext('2d')!;
    this.joystickZone = this.element.querySelector('#hud-joystick-zone') as HTMLElement;
    this.joystickKnob = this.element.querySelector('#hud-joystick-knob') as HTMLElement;
    this.wireBtn = this.element.querySelector('#hud-btn-wire') as HTMLButtonElement;
    this.wireReticle = this.element.querySelector('#hud-wire-reticle') as HTMLElement;
    this.parryBanner = this.element.querySelector('#hud-parry-banner') as HTMLElement;
    this.toastStack = this.element.querySelector('#hud-toast-stack') as HTMLElement;
    this.floatLayer = this.element.querySelector('#hud-float-layer') as HTMLElement;
    this.hurtVignette = this.element.querySelector('.hud-vignette-hurt') as HTMLElement;
    this.fadeCurtain = this.element.querySelector('.hud-fade-curtain') as HTMLElement;

    // Bind strict pointerId controls
    input.bindJoystick(this.joystickZone, this.joystickKnob);
    input.bindActionButton(this.element.querySelector('#hud-btn-attack') as HTMLElement, 'attack');
    input.bindActionButton(this.element.querySelector('#hud-btn-parry') as HTMLElement, 'parry');
    input.bindActionButton(this.wireBtn, 'wire');
    input.bindActionButton(this.element.querySelector('#hud-btn-dodge') as HTMLElement, 'dodge');
    input.bindActionButton(this.element.querySelector('#hud-btn-jump') as HTMLElement, 'jump');
    input.bindActionButton(this.potionSlot, 'potion');
    input.bindActionButton(this.burstSlot, 'burst');
    input.bindActionButton(this.element.querySelector('#hud-settings-btn') as HTMLElement, 'settings');

    input.onTouchActivated(() => {
      this.joystickZone.classList.remove('desktop-subtle');
      this.element.querySelectorAll('.btn-key').forEach((el) => {
        (el as HTMLElement).style.display = 'none';
      });
    });

    parent.appendChild(this.element);
  }

  setVisible(visible: boolean): void {
    this.element.classList.toggle('hidden', !visible);
  }

  showToast(message: string): void {
    const item = document.createElement('div');
    item.className = 'toast-item';
    item.textContent = message;
    this.toastStack.appendChild(item);
    while (this.toastStack.children.length > 3) {
      this.toastStack.firstElementChild?.remove();
    }
    window.setTimeout(() => item.remove(), 2250);
  }

  triggerParryBanner(): void {
    this.parryBannerTimer = 1.15;
    this.parryBanner.classList.add('show');
  }

  triggerHurtVignette(): void {
    this.hurtVignetteTimer = 0.28;
    this.hurtVignette.style.opacity = '1';
  }

  triggerChasmFade(): void {
    this.fadeCurtainTimer = 0.35;
    this.fadeCurtain.style.opacity = '0.92';
  }

  spawnFloatingNumber(
    worldPos: THREE.Vector3,
    camera: THREE.Camera,
    text: string,
    kind: 'normal' | 'counter' | 'player-hit' | 'heal',
  ): void {
    const proj = worldPos.clone().project(camera);
    if (proj.z > 1) return;
    const x = (proj.x * 0.5 + 0.5) * window.innerWidth;
    const y = (-proj.y * 0.5 + 0.5) * window.innerHeight;

    const el = document.createElement('div');
    el.className = `float-num ${kind}`;
    el.textContent = text;
    el.style.left = `${x.toFixed(1)}px`;
    el.style.top = `${y.toFixed(1)}px`;
    this.floatLayer.appendChild(el);
    window.setTimeout(() => el.remove(), 860);
  }

  update(dt: number, snap: HudStateSnapshot, camera: THREE.Camera): void {
    // Player bars
    const hpPct = Math.max(0, Math.min(100, (snap.playerHp / snap.playerMaxHp) * 100));
    const stamPct = Math.max(0, Math.min(100, (snap.playerStamina / snap.playerMaxStamina) * 100));
    this.hpFill.style.width = `${hpPct.toFixed(1)}%`;
    this.hpText.textContent = `${Math.ceil(snap.playerHp)} / ${snap.playerMaxHp}`;
    this.staminaFill.style.width = `${stamPct.toFixed(1)}%`;

    this.potionBadge.textContent = `x${snap.potions}`;
    this.potionSlot.classList.toggle('empty', snap.potions <= 0);

    // Objective
    this.objectiveEl.textContent = snap.objectiveText;

    // Goblin HP bar
    this.goblinPanel.classList.toggle('visible', snap.goblinEngaged);
    const gobPct = Math.max(0, Math.min(100, (snap.goblinHp / snap.goblinMaxHp) * 100));
    this.goblinHpFill.style.width = `${gobPct.toFixed(1)}%`;
    this.lastGoblinTrail = THREE.MathUtils.lerp(this.lastGoblinTrail, gobPct, Math.min(1, dt * 4));
    this.goblinHpTrail.style.width = `${this.lastGoblinTrail.toFixed(1)}%`;

    // Wire lock-on button glow & screen-projected reticle
    this.wireBtn.classList.toggle('wire-locked', snap.wireLocked);
    if (snap.wireLocked) {
      const p = snap.wireAnchorPos.clone().project(camera);
      if (p.z <= 1) {
        const sx = (p.x * 0.5 + 0.5) * window.innerWidth;
        const sy = (-p.y * 0.5 + 0.5) * window.innerHeight;
        this.wireReticle.style.left = `${sx.toFixed(1)}px`;
        this.wireReticle.style.top = `${sy.toFixed(1)}px`;
        this.wireReticle.classList.remove('hidden');
      } else {
        this.wireReticle.classList.add('hidden');
      }
    } else {
      this.wireReticle.classList.add('hidden');
    }

    // Transient overlay timers
    if (this.parryBannerTimer > 0) {
      this.parryBannerTimer = Math.max(0, this.parryBannerTimer - dt);
      if (this.parryBannerTimer === 0) this.parryBanner.classList.remove('show');
    }
    if (this.hurtVignetteTimer > 0) {
      this.hurtVignetteTimer = Math.max(0, this.hurtVignetteTimer - dt);
      this.hurtVignette.style.opacity = (this.hurtVignetteTimer / 0.28).toFixed(2);
    }
    if (this.fadeCurtainTimer > 0) {
      this.fadeCurtainTimer = Math.max(0, this.fadeCurtainTimer - dt);
      if (this.fadeCurtainTimer === 0) this.fadeCurtain.style.opacity = '0';
    }

    this.drawMinimap(snap);
  }

  private drawMinimap(snap: HudStateSnapshot): void {
    const ctx = this.minimapCtx;
    const w = this.minimapCanvas.width;
    const h = this.minimapCanvas.height;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const scale = 3.2; // pixels per meter

    ctx.clearRect(0, 0, w, h);
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, cx - 2, 0, Math.PI * 2);
    ctx.clip();

    // Canyon abyss background
    ctx.fillStyle = '#141c27';
    ctx.fillRect(0, 0, w, h);

    const toMap = (wx: number, wz: number): [number, number] => [
      cx + (wx - snap.playerPos.x) * scale,
      cy + (wz - snap.playerPos.z) * scale,
    ];

    // Area 1 platform (x: -10..10, z: -18..+4)
    const [a1x, a1y] = toMap(-10, -18);
    ctx.fillStyle = '#485463';
    ctx.fillRect(a1x, a1y, 20 * scale, 22 * scale);

    // Area 3 forest plaza (x: -16..16, z: -66..-34)
    const [a3x, a3y] = toMap(-16, -66);
    ctx.fillStyle = '#3c5e3a';
    ctx.fillRect(a3x, a3y, 32 * scale, 32 * scale);

    // Clear Gate marker (0, -63)
    const [gx, gy] = toMap(GAME_CONSTANTS.CLEAR_GATE_POS[0], GAME_CONSTANTS.CLEAR_GATE_POS[2]);
    ctx.fillStyle = snap.goblinAlive ? '#e88e38' : '#00eaff';
    ctx.fillRect(gx - 5, gy - 3, 10, 6);

    // Wire anchor cyan dot (0, -26)
    const [wx, wy] = toMap(snap.wireAnchorPos.x, snap.wireAnchorPos.z);
    ctx.beginPath();
    ctx.arc(wx, wy, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = '#00eaff';
    ctx.fill();

    // Goblin red marker
    if (snap.goblinAlive) {
      const [ex, ey] = toMap(snap.goblinPos.x, snap.goblinPos.z);
      ctx.beginPath();
      ctx.arc(ex, ey, 5, 0, Math.PI * 2);
      ctx.fillStyle = '#ff4438';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
    }

    // Player directional arrow at center (forward = -Z => top when yaw = 0)
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-snap.playerYaw);
    ctx.beginPath();
    ctx.moveTo(0, -8);
    ctx.lineTo(6, 6);
    ctx.lineTo(0, 3);
    ctx.lineTo(-6, 6);
    ctx.closePath();
    ctx.fillStyle = '#62f5ff';
    ctx.fill();
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = '#06131f';
    ctx.stroke();
    ctx.restore();

    ctx.restore();
  }

  dispose(): void {
    this.element.remove();
  }
}
