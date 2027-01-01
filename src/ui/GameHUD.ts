import * as THREE from 'three';
import { InputManager } from '../core/InputManager';
import { GAME_CONSTANTS } from '../types/game';

const LOCK_SVG = `
<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
  <rect x="5" y="11" width="14" height="10" rx="2" fill="rgba(180,120,70,0.42)" stroke="#d4b475"/>
  <path d="M8 11V7a4 4 0 0 1 8 0v4" stroke="#e2e8f0"/>
  <circle cx="12" cy="16" r="1.4" fill="#ffe7bd"/>
</svg>`;

const GEAR_SVG = `
<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <circle cx="12" cy="12" r="3.2"></circle>
  <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"></path>
</svg>`;

const ATTACK_SVG = `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M14.5 17.5L3 6V3h3l11.5 11.5M13 19l6-6M16 16l4 4M19 21l2-2"/></svg>`;
const PARRY_SVG = `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l7 3v5c0 4.5-3 8.2-7 10-4-1.8-7-5.5-7-10V6l7-3z"/><path d="M9 12l2 2 4-4"/></svg>`;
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
  hasWire: boolean;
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
  private abilityBanner: HTMLElement;
  private abilityBannerTimer = 0;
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
          <div class="portrait-frame">
            <img class="portrait-img" src="./ui/ui_hero_portrait.png" alt="Leonis" onerror="this.style.display='none'; this.parentElement.classList.add('img-fallback');" />
          </div>
          <div class="status-bars-col">
            <div class="bar-row">
              <span class="bar-inline-label">HP</span>
              <div class="bar-track-wrap">
                <div class="bar-track"><div class="bar-fill hp-fill" id="hud-hp-fill"></div></div>
                <span class="bar-inline-num" id="hud-hp-num">100 / 100</span>
              </div>
            </div>
            <div class="bar-row">
              <span class="bar-inline-label">STAMINA</span>
              <div class="bar-track-wrap stamina-wrap">
                <div class="bar-track stamina-track"><div class="bar-fill stamina-fill" id="hud-stamina-fill"></div></div>
              </div>
            </div>
          </div>
        </div>

        <div class="quick-slots-row">
          <button type="button" class="hud-circle-slot locked" id="hud-burst-btn" aria-label="Burst Gear (Locked)">
            <div class="hud-circle-disc burst-disc">${LOCK_SVG}</div>
            <span class="hud-slot-caption">Burst Gear</span>
          </button>
          <button type="button" class="hud-circle-slot" id="hud-potion-btn" aria-label="Potion">
            <div class="hud-circle-disc-wrap">
              <div class="hud-circle-disc potion-disc">
                <img class="potion-img" src="./ui/ui_potion_icon.png" alt="Potion" onerror="this.style.display='none'; this.parentElement.classList.add('potion-fallback');" />
              </div>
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
            <div class="goblin-hp-dividers"><span></span><span></span><span></span><span></span></div>
          </div>
        </div>
      </div>

      <div class="hud-top-right">
        <div class="minimap-row">
          <button type="button" class="round-ui-btn" id="hud-settings-btn" aria-label="Settings">
            ${GEAR_SVG}
          </button>
          <div class="minimap-bezel">
            <canvas class="minimap-canvas" width="200" height="200"></canvas>
          </div>
        </div>
        <div class="weapon-bar-3" aria-label="Weapon Slots">
          <div class="weapon-slot-box active" title="Cyan Rune Broadsword">
            <img class="weapon-slot-img" src="./ui/ui_sword_icon.png" alt="Cyan Rune Broadsword" onerror="this.style.display='none';" />
          </div>
          <div class="weapon-slot-box locked-empty"></div>
          <div class="weapon-slot-box locked-empty"></div>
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
        <div class="wire-reticle-label">WIRE</div>
      </div>

      <div class="parry-banner" id="hud-parry-banner">PARRY! COUNTER x2.5</div>
      <div class="ability-banner" id="hud-ability-banner" aria-live="polite">
        <div class="ability-banner-kicker">遺跡の力</div>
        <div class="ability-banner-title">ワイヤーを手に入れた</div>
        <div class="ability-banner-sub">青いアンカーに狙いを合わせ、Wireで掴んで渡ろう</div>
      </div>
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
    this.abilityBanner = this.element.querySelector('#hud-ability-banner') as HTMLElement;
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

    if (input.isTouchDevice()) {
      this.element.classList.add('touch-mode');
    }
    input.onTouchActivated(() => {
      this.joystickZone.classList.remove('desktop-subtle');
      this.element.classList.add('touch-mode');
    });

    parent.appendChild(this.element);
  }

  setVisible(visible: boolean): void {
    this.element.classList.toggle('hidden', !visible);
    if (!visible) {
      // Never carry a stale parry banner into the next run.
      this.parryBannerTimer = 0;
      this.parryBanner.classList.remove('show');
      this.abilityBannerTimer = 0;
      this.abilityBanner.classList.remove('show');
    }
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

  /** Zelda-style ability-grant banner: cyan glow, holds, then fades. */
  showAbilityBanner(): void {
    this.abilityBannerTimer = 3.0;
    this.abilityBanner.classList.remove('show');
    // Restart the CSS animation even on repeat grants.
    void this.abilityBanner.offsetWidth;
    this.abilityBanner.classList.add('show');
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
    const hpPct = Math.max(0, Math.min(100, (snap.playerHp / snap.playerMaxHp) * 100));
    const stamPct = Math.max(0, Math.min(100, (snap.playerStamina / snap.playerMaxStamina) * 100));
    this.hpFill.style.width = `${hpPct.toFixed(1)}%`;
    this.hpText.textContent = `${Math.ceil(snap.playerHp)} / ${snap.playerMaxHp}`;
    this.staminaFill.style.width = `${stamPct.toFixed(1)}%`;

    this.potionBadge.textContent = `x${snap.potions}`;
    this.potionSlot.classList.toggle('empty', snap.potions <= 0);

    this.objectiveEl.textContent = snap.objectiveText;

    this.goblinPanel.classList.toggle('visible', snap.goblinEngaged);
    const gobPct = Math.max(0, Math.min(100, (snap.goblinHp / snap.goblinMaxHp) * 100));
    this.goblinHpFill.style.width = `${gobPct.toFixed(1)}%`;
    this.lastGoblinTrail = THREE.MathUtils.lerp(this.lastGoblinTrail, gobPct, Math.min(1, dt * 4));
    this.goblinHpTrail.style.width = `${this.lastGoblinTrail.toFixed(1)}%`;

    this.wireBtn.classList.toggle('hidden', !snap.hasWire);
    this.wireBtn.disabled = !snap.hasWire;
    this.wireBtn.classList.toggle('wire-locked', snap.wireLocked && snap.hasWire);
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

    if (this.abilityBannerTimer > 0) {
      this.abilityBannerTimer = Math.max(0, this.abilityBannerTimer - dt);
      if (this.abilityBannerTimer === 0) this.abilityBanner.classList.remove('show');
    }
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
    const scale = 3.2;

    ctx.clearRect(0, 0, w, h);
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, cx - 2, 0, Math.PI * 2);
    ctx.clip();

    ctx.fillStyle = '#2d4e29';
    ctx.fillRect(0, 0, w, h);

    const toMap = (wx: number, wz: number): [number, number] => [
      cx + (wx - snap.playerPos.x) * scale,
      cy + (wz - snap.playerPos.z) * scale,
    ];

    // River canyon strip (#1f7a99)
    const [rx, ry] = toMap(-60, -34);
    ctx.fillStyle = '#1f7a99';
    ctx.fillRect(rx, ry, 120 * scale, 16 * scale);

    // Area 1 plateau (#4b5563)
    const [a1x, a1y] = toMap(-10, -18);
    ctx.fillStyle = '#4b5563';
    ctx.fillRect(a1x, a1y, 20 * scale, 22 * scale);

    // Area 3 forest clearing (#2d4e29) & stone plaza (#4b5563)
    const [a3x, a3y] = toMap(-16, -66);
    ctx.fillStyle = '#2d4e29';
    ctx.fillRect(a3x, a3y, 32 * scale, 32 * scale);

    const [px, py] = toMap(0, -51);
    ctx.beginPath();
    ctx.arc(px, py, 8.7 * scale, 0, Math.PI * 2);
    ctx.fillStyle = '#4b5563';
    ctx.fill();

    // Stone paths (#6b553b)
    const [p1x, p1y] = toMap(-2.8, -18);
    ctx.fillStyle = '#6b553b';
    ctx.fillRect(p1x, p1y, 5.6 * scale, 22 * scale);
    const [p3x, p3y] = toMap(-2.8, -63);
    ctx.fillRect(p3x, p3y, 5.6 * scale, 29 * scale);

    // Clear Gate marker
    const [gx, gy] = toMap(GAME_CONSTANTS.CLEAR_GATE_POS[0], GAME_CONSTANTS.CLEAR_GATE_POS[2]);
    ctx.fillStyle = snap.goblinAlive ? '#e88e38' : '#38bdf8';
    ctx.fillRect(gx - 5, gy - 3, 10, 6);

    // Wire anchor cyan dot
    const [wx, wy] = toMap(snap.wireAnchorPos.x, snap.wireAnchorPos.z);
    ctx.beginPath();
    ctx.arc(wx, wy, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = '#38bdf8';
    ctx.fill();

    // Goblin red marker (#ef4444)
    if (snap.goblinAlive) {
      const [ex, ey] = toMap(snap.goblinPos.x, snap.goblinPos.z);
      ctx.beginPath();
      ctx.arc(ex, ey, 5.5, 0, Math.PI * 2);
      ctx.fillStyle = '#ef4444';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
    }

    // Player directional arrow (#38bdf8)
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-snap.playerYaw);
    ctx.beginPath();
    ctx.moveTo(0, -8);
    ctx.lineTo(6, 6);
    ctx.lineTo(0, 3);
    ctx.lineTo(-6, 6);
    ctx.closePath();
    ctx.fillStyle = '#38bdf8';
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
