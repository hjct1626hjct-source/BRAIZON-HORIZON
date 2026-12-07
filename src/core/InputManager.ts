export type TouchActionId =
  | 'attack'
  | 'parry'
  | 'dodge'
  | 'wire'
  | 'jump'
  | 'potion'
  | 'burst'
  | 'settings';

export class InputManager {
  private canvas: HTMLCanvasElement;
  private onUnlockAudio: () => void;

  // Keyboard state
  private keys = new Set<string>();

  // Multi-touch strict pointerId isolation
  private joystickPointerId: number | null = null;
  private joystickElement: HTMLElement | null = null;
  private joystickKnob: HTMLElement | null = null;
  private joyX = 0;
  private joyY = 0;

  private cameraPointerId: number | null = null;
  private lastCamX = 0;
  private lastCamY = 0;

  private buttonPointers = new Map<number, TouchActionId>();
  private heldTouchDodge = false;

  // Camera deltas accumulated per frame
  private lookDeltaX = 0;
  private lookDeltaY = 0;

  // Edge-triggered action queues
  private attackQueued = false;
  private parryQueued = false;
  private dodgeQueued = false;
  private wireQueued = false;
  private jumpQueued = false;
  private potionQueued = false;
  private pauseQueued = false;
  private burstTapped = false;

  // Pointer lock state
  private gameplayActive = false;
  private pointerLocked = false;
  private suppressNextPointerLockPause = false;

  // Touch detection
  private touchActive = false;
  private touchListeners: Array<() => void> = [];

  // Stored bound listeners for clean disposal
  private boundKeyDown: (e: KeyboardEvent) => void;
  private boundKeyUp: (e: KeyboardEvent) => void;
  private boundBlur: () => void;
  private boundCanvasPointerDown: (e: PointerEvent) => void;
  private boundWindowPointerMove: (e: PointerEvent) => void;
  private boundWindowPointerUp: (e: PointerEvent) => void;
  private boundMouseMove: (e: MouseEvent) => void;
  private boundPointerLockChange: () => void;
  private boundContextMenu: (e: MouseEvent) => void;

  constructor(canvas: HTMLCanvasElement, onUnlockAudio: () => void) {
    this.canvas = canvas;
    this.onUnlockAudio = onUnlockAudio;

    this.touchActive =
      window.matchMedia('(pointer: coarse)').matches ||
      navigator.maxTouchPoints > 0;

    this.boundKeyDown = (e) => this.handleKeyDown(e);
    this.boundKeyUp = (e) => this.handleKeyUp(e);
    this.boundBlur = () => this.clearAllInputs();
    this.boundCanvasPointerDown = (e) => this.handleCanvasPointerDown(e);
    this.boundWindowPointerMove = (e) => this.handleWindowPointerMove(e);
    this.boundWindowPointerUp = (e) => this.handleWindowPointerUp(e);
    this.boundMouseMove = (e) => this.handlePointerLockedMouseMove(e);
    this.boundPointerLockChange = () => this.handlePointerLockChange();
    this.boundContextMenu = (e) => e.preventDefault();

    window.addEventListener('keydown', this.boundKeyDown);
    window.addEventListener('keyup', this.boundKeyUp);
    window.addEventListener('blur', this.boundBlur);
    this.canvas.addEventListener('pointerdown', this.boundCanvasPointerDown);
    window.addEventListener('pointermove', this.boundWindowPointerMove);
    window.addEventListener('pointerup', this.boundWindowPointerUp);
    window.addEventListener('pointercancel', this.boundWindowPointerUp);
    document.addEventListener('mousemove', this.boundMouseMove);
    document.addEventListener('pointerlockchange', this.boundPointerLockChange);
    window.addEventListener('contextmenu', this.boundContextMenu);
  }

  setGameplayActive(active: boolean): void {
    this.gameplayActive = active;
    if (!active) {
      this.releasePointerLock();
      this.clearFrameQueues();
      this.heldTouchDodge = false;
      this.cameraPointerId = null;
      this.resetJoystick();
    }
  }

  releasePointerLock(): void {
    if (document.pointerLockElement === this.canvas) {
      this.suppressNextPointerLockPause = true;
      try {
        document.exitPointerLock();
      } catch {
        this.suppressNextPointerLockPause = false;
      }
    }
  }

  isTouchDevice(): boolean {
    return this.touchActive;
  }

  onTouchActivated(cb: () => void): void {
    if (this.touchActive) {
      cb();
    } else {
      this.touchListeners.push(cb);
    }
  }

  private markTouchActivated(): void {
    if (this.touchActive) return;
    this.touchActive = true;
    for (const cb of this.touchListeners) cb();
    this.touchListeners.length = 0;
  }

  bindJoystick(zone: HTMLElement, knob: HTMLElement): void {
    this.joystickElement = zone;
    this.joystickKnob = knob;

    zone.addEventListener(
      'touchstart',
      (e: TouchEvent) => {
        e.preventDefault();
      },
      { passive: false },
    );

    zone.addEventListener('pointerdown', (e: PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      this.onUnlockAudio();
      if (e.pointerType === 'touch') this.markTouchActivated();
      if (this.joystickPointerId !== null) return;
      this.joystickPointerId = e.pointerId;
      try {
        zone.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if capture is unsupported
      }
      this.updateJoystickFromClient(e.clientX, e.clientY);
    });
  }

  bindActionButton(button: HTMLElement, action: TouchActionId): void {
    let lastPointerDownAt = -Infinity;

    button.addEventListener(
      'touchstart',
      (e: TouchEvent) => {
        e.preventDefault();
      },
      { passive: false },
    );

    const dispatchAction = () => {
      if (action === 'settings') {
        this.pauseQueued = true;
        return;
      }
      if (!this.gameplayActive) return;

      switch (action) {
        case 'attack':
          this.attackQueued = true;
          break;
        case 'parry':
          this.parryQueued = true;
          break;
        case 'dodge':
          this.dodgeQueued = true;
          this.heldTouchDodge = true;
          break;
        case 'wire':
          this.wireQueued = true;
          break;
        case 'jump':
          this.jumpQueued = true;
          break;
        case 'potion':
          this.potionQueued = true;
          break;
        case 'burst':
          this.burstTapped = true;
          break;
      }
    };

    button.addEventListener('pointerdown', (e: PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      lastPointerDownAt = performance.now();
      this.onUnlockAudio();
      if (e.pointerType === 'touch') this.markTouchActivated();

      if (this.buttonPointers.has(e.pointerId)) return;
      this.buttonPointers.set(e.pointerId, action);
      button.classList.add('is-pressed');

      try {
        button.setPointerCapture(e.pointerId);
      } catch {
        // Ignore
      }

      dispatchAction();
    });

    button.addEventListener('click', (e: MouseEvent) => {
      if (performance.now() - lastPointerDownAt > 250) {
        e.stopPropagation();
        this.onUnlockAudio();
        dispatchAction();
        if (action === 'dodge') {
          this.heldTouchDodge = false;
        }
      }
    });

    const releaseButton = (e: PointerEvent) => {
      if (this.buttonPointers.get(e.pointerId) === action) {
        this.buttonPointers.delete(e.pointerId);
        button.classList.remove('is-pressed');
        if (action === 'dodge') {
          this.heldTouchDodge = false;
        }
      }
    };

    button.addEventListener('pointerup', releaseButton);
    button.addEventListener('pointercancel', releaseButton);
  }

  private handleCanvasPointerDown(e: PointerEvent): void {
    this.onUnlockAudio();
    if (e.pointerType === 'touch') this.markTouchActivated();
    if (!this.gameplayActive) return;

    // Ignore any pointer already owned by joystick or action buttons
    if (e.pointerId === this.joystickPointerId || this.buttonPointers.has(e.pointerId)) {
      return;
    }

    if (e.pointerType === 'mouse') {
      if (e.button === 2) {
        e.preventDefault();
        this.parryQueued = true;
        return;
      }
      if (e.button === 0) {
        this.attackQueued = true;
        if (
          document.pointerLockElement !== this.canvas &&
          typeof this.canvas.requestPointerLock === 'function'
        ) {
          try {
            const req = this.canvas.requestPointerLock() as unknown as Promise<void> | undefined;
            if (req && typeof req.catch === 'function') {
              req.catch(() => {});
            }
          } catch {
            // Pointer lock blocked/declined: drag fallback remains active
          }
        }
      }
    }

    // Track camera drag pointer when pointer lock is not active
    if (!this.pointerLocked && this.cameraPointerId === null) {
      this.cameraPointerId = e.pointerId;
      this.lastCamX = e.clientX;
      this.lastCamY = e.clientY;
    }
  }

  private handleWindowPointerMove(e: PointerEvent): void {
    if (e.pointerId === this.joystickPointerId) {
      this.updateJoystickFromClient(e.clientX, e.clientY);
      return;
    }

    if (e.pointerId === this.cameraPointerId && !this.pointerLocked) {
      if (this.gameplayActive) {
        const dx = e.clientX - this.lastCamX;
        const dy = e.clientY - this.lastCamY;
        this.lookDeltaX += dx;
        this.lookDeltaY += dy;
      }
      this.lastCamX = e.clientX;
      this.lastCamY = e.clientY;
    }
  }

  private handleWindowPointerUp(e: PointerEvent): void {
    if (e.pointerId === this.joystickPointerId) {
      this.resetJoystick();
    }
    if (e.pointerId === this.cameraPointerId) {
      this.cameraPointerId = null;
    }
    const act = this.buttonPointers.get(e.pointerId);
    if (act !== undefined) {
      this.buttonPointers.delete(e.pointerId);
      if (act === 'dodge') {
        this.heldTouchDodge = false;
      }
    }
  }

  private handlePointerLockedMouseMove(e: MouseEvent): void {
    if (!this.gameplayActive || !this.pointerLocked) return;
    this.lookDeltaX += e.movementX;
    this.lookDeltaY += e.movementY;
  }

  private handlePointerLockChange(): void {
    const wasLocked = this.pointerLocked;
    this.pointerLocked = document.pointerLockElement === this.canvas;
    if (wasLocked && !this.pointerLocked) {
      if (this.suppressNextPointerLockPause) {
        this.suppressNextPointerLockPause = false;
      } else if (this.gameplayActive) {
        // User pressed Escape while pointer-locked -> open Settings cleanly
        this.pauseQueued = true;
      }
    }
  }

  private updateJoystickFromClient(clientX: number, clientY: number): void {
    if (!this.joystickElement || !this.joystickKnob) return;
    const rect = this.joystickElement.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    const maxRadius = Math.max(28, rect.width * 0.34);

    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxRadius) {
      dx = (dx / dist) * maxRadius;
      dy = (dy / dist) * maxRadius;
    }

    this.joystickKnob.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)`;

    const normDist = Math.min(1, dist / maxRadius);
    if (normDist < 0.12) {
      this.joyX = 0;
      this.joyY = 0;
    } else {
      this.joyX = dx / maxRadius;
      this.joyY = dy / maxRadius;
    }
  }

  private resetJoystick(): void {
    this.joystickPointerId = null;
    this.joyX = 0;
    this.joyY = 0;
    if (this.joystickKnob) {
      this.joystickKnob.style.transform = 'translate3d(0px, 0px, 0)';
    }
  }

  private handleKeyDown(e: KeyboardEvent): void {
    this.onUnlockAudio();
    if (e.repeat) {
      this.keys.add(e.code);
      return;
    }
    this.keys.add(e.code);

    if (e.code === 'Escape') {
      e.preventDefault();
      this.pauseQueued = true;
      return;
    }

    if (!this.gameplayActive) return;

    switch (e.code) {
      case 'Space':
        e.preventDefault();
        this.jumpQueued = true;
        break;
      case 'ShiftLeft':
      case 'ShiftRight':
        this.dodgeQueued = true;
        break;
      case 'KeyQ':
        this.parryQueued = true;
        break;
      case 'KeyE':
      case 'KeyF':
        this.wireQueued = true;
        break;
      case 'Digit1':
      case 'Numpad1':
        this.potionQueued = true;
        break;
      case 'KeyJ':
        this.attackQueued = true;
        break;
    }
  }

  private handleKeyUp(e: KeyboardEvent): void {
    this.keys.delete(e.code);
  }

  private clearFrameQueues(): void {
    this.lookDeltaX = 0;
    this.lookDeltaY = 0;
    this.attackQueued = false;
    this.parryQueued = false;
    this.dodgeQueued = false;
    this.wireQueued = false;
    this.jumpQueued = false;
    this.potionQueued = false;
    this.burstTapped = false;
  }

  private clearAllInputs(): void {
    this.keys.clear();
    this.heldTouchDodge = false;
    this.cameraPointerId = null;
    this.buttonPointers.clear();
    this.resetJoystick();
    this.clearFrameQueues();
    this.pauseQueued = false;
  }

  getMoveVector(): { x: number; y: number } {
    let kx = 0;
    let ky = 0;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) kx -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) kx += 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) ky -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) ky += 1;

    let x = kx + this.joyX;
    let y = ky + this.joyY;
    const len = Math.hypot(x, y);
    if (len > 1) {
      x /= len;
      y /= len;
    }
    return { x, y };
  }

  isDashHeld(): boolean {
    return (
      this.keys.has('ShiftLeft') ||
      this.keys.has('ShiftRight') ||
      this.heldTouchDodge
    );
  }

  consumeLookDelta(): { x: number; y: number } {
    const res = { x: this.lookDeltaX, y: this.lookDeltaY };
    this.lookDeltaX = 0;
    this.lookDeltaY = 0;
    return res;
  }

  consumeAttack(): boolean {
    const v = this.attackQueued;
    this.attackQueued = false;
    return v;
  }

  consumeParry(): boolean {
    const v = this.parryQueued;
    this.parryQueued = false;
    return v;
  }

  consumeDodge(): boolean {
    const v = this.dodgeQueued;
    this.dodgeQueued = false;
    return v;
  }

  consumeWire(): boolean {
    const v = this.wireQueued;
    this.wireQueued = false;
    return v;
  }

  consumeJump(): boolean {
    const v = this.jumpQueued;
    this.jumpQueued = false;
    return v;
  }

  consumePotion(): boolean {
    const v = this.potionQueued;
    this.potionQueued = false;
    return v;
  }

  consumePause(): boolean {
    const v = this.pauseQueued;
    this.pauseQueued = false;
    return v;
  }

  consumeBurstTapped(): boolean {
    const v = this.burstTapped;
    this.burstTapped = false;
    return v;
  }

  dispose(): void {
    window.removeEventListener('keydown', this.boundKeyDown);
    window.removeEventListener('keyup', this.boundKeyUp);
    window.removeEventListener('blur', this.boundBlur);
    this.canvas.removeEventListener('pointerdown', this.boundCanvasPointerDown);
    window.removeEventListener('pointermove', this.boundWindowPointerMove);
    window.removeEventListener('pointerup', this.boundWindowPointerUp);
    window.removeEventListener('pointercancel', this.boundWindowPointerUp);
    document.removeEventListener('mousemove', this.boundMouseMove);
    document.removeEventListener('pointerlockchange', this.boundPointerLockChange);
    window.removeEventListener('contextmenu', this.boundContextMenu);
  }
}
