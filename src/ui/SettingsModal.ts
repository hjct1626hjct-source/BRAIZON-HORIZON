import { GameSettings, ShadowQuality, TargetFps } from '../types/game';

export interface SettingsModalCallbacks {
  onChange: (patch: Partial<GameSettings>) => void;
  onReturnToTitle: () => void;
  onClose: () => void;
}

export class SettingsModal {
  readonly element: HTMLElement;
  private fpsButtons: HTMLButtonElement[];
  private shadowButtons: HTMLButtonElement[];
  private volumeSlider: HTMLInputElement;
  private volumeVal: HTMLElement;
  private sensSlider: HTMLInputElement;
  private sensVal: HTMLElement;
  private returnTitleBtn: HTMLButtonElement;
  private closeBtn: HTMLButtonElement;

  constructor(
    parent: HTMLElement,
    initialSettings: GameSettings,
    callbacks: SettingsModalCallbacks,
  ) {
    this.element = document.createElement('div');
    this.element.className = 'modal-backdrop hidden';
    this.element.innerHTML = `
      <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="settings-title">
        <h2 class="modal-title" id="settings-title">SETTINGS</h2>

        <div class="setting-row">
          <span class="setting-label">TARGET FPS</span>
          <div class="segmented-group">
            <button type="button" class="seg-btn" data-fps="30">30</button>
            <button type="button" class="seg-btn" data-fps="60">60</button>
          </div>
        </div>

        <div class="setting-row">
          <span class="setting-label">SHADOWS</span>
          <div class="segmented-group">
            <button type="button" class="seg-btn" data-shadow="LOW">LOW</button>
            <button type="button" class="seg-btn" data-shadow="MED">MED</button>
            <button type="button" class="seg-btn" data-shadow="HIGH">HIGH</button>
          </div>
        </div>

        <div class="setting-row">
          <span class="setting-label">SFX VOLUME</span>
          <div class="setting-range-wrap">
            <input type="range" id="set-vol" min="0" max="100" step="1" />
            <span class="setting-val" id="set-vol-val">80%</span>
          </div>
        </div>

        <div class="setting-row">
          <span class="setting-label">CAMERA SENSITIVITY</span>
          <div class="setting-range-wrap">
            <input type="range" id="set-sens" min="0.3" max="2.0" step="0.05" />
            <span class="setting-val" id="set-sens-val">1.00</span>
          </div>
        </div>

        <div class="modal-actions">
          <button type="button" class="modal-btn" id="set-title-btn">RETURN TO TITLE</button>
          <button type="button" class="modal-btn primary" id="set-close-btn">CLOSE</button>
        </div>
      </div>
    `;

    this.fpsButtons = Array.from(this.element.querySelectorAll('[data-fps]'));
    this.shadowButtons = Array.from(this.element.querySelectorAll('[data-shadow]'));
    this.volumeSlider = this.element.querySelector('#set-vol') as HTMLInputElement;
    this.volumeVal = this.element.querySelector('#set-vol-val') as HTMLElement;
    this.sensSlider = this.element.querySelector('#set-sens') as HTMLInputElement;
    this.sensVal = this.element.querySelector('#set-sens-val') as HTMLElement;
    this.returnTitleBtn = this.element.querySelector('#set-title-btn') as HTMLButtonElement;
    this.closeBtn = this.element.querySelector('#set-close-btn') as HTMLButtonElement;

    for (const btn of this.fpsButtons) {
      btn.addEventListener('click', () => {
        const fps = Number(btn.dataset.fps) as TargetFps;
        this.syncUI({ ...this.readCurrentFromUI(), targetFps: fps });
        callbacks.onChange({ targetFps: fps });
      });
    }

    for (const btn of this.shadowButtons) {
      btn.addEventListener('click', () => {
        const shadows = btn.dataset.shadow as ShadowQuality;
        this.syncUI({ ...this.readCurrentFromUI(), shadows });
        callbacks.onChange({ shadows });
      });
    }

    this.volumeSlider.addEventListener('input', () => {
      const sfxVolume = Number(this.volumeSlider.value);
      this.volumeVal.textContent = `${sfxVolume}%`;
      callbacks.onChange({ sfxVolume });
    });

    this.sensSlider.addEventListener('input', () => {
      const cameraSensitivity = Number(this.sensSlider.value);
      this.sensVal.textContent = cameraSensitivity.toFixed(2);
      callbacks.onChange({ cameraSensitivity });
    });

    this.returnTitleBtn.addEventListener('click', () => callbacks.onReturnToTitle());
    this.closeBtn.addEventListener('click', () => callbacks.onClose());

    this.syncUI(initialSettings);
    parent.appendChild(this.element);
  }

  private readCurrentFromUI(): GameSettings {
    const activeFps = this.fpsButtons.find((b) => b.classList.contains('active'));
    const activeShadow = this.shadowButtons.find((b) => b.classList.contains('active'));
    return {
      targetFps: Number(activeFps?.dataset.fps) === 30 ? 30 : 60,
      shadows: (activeShadow?.dataset.shadow as ShadowQuality) || 'MED',
      sfxVolume: Number(this.volumeSlider.value),
      cameraSensitivity: Number(this.sensSlider.value),
    };
  }

  private syncUI(settings: GameSettings): void {
    for (const btn of this.fpsButtons) {
      btn.classList.toggle('active', Number(btn.dataset.fps) === settings.targetFps);
    }
    for (const btn of this.shadowButtons) {
      btn.classList.toggle('active', btn.dataset.shadow === settings.shadows);
    }
    this.volumeSlider.value = String(settings.sfxVolume);
    this.volumeVal.textContent = `${settings.sfxVolume}%`;
    this.sensSlider.value = String(settings.cameraSensitivity);
    this.sensVal.textContent = settings.cameraSensitivity.toFixed(2);
  }

  open(settings: GameSettings, showReturnToTitle: boolean): void {
    this.syncUI(settings);
    this.returnTitleBtn.classList.toggle('hidden', !showReturnToTitle);
    this.element.classList.remove('hidden');
  }

  close(): void {
    this.element.classList.add('hidden');
  }

  isOpen(): boolean {
    return !this.element.classList.contains('hidden');
  }

  dispose(): void {
    this.element.remove();
  }
}
