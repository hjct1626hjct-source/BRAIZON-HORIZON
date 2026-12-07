export interface TitleScreenCallbacks {
  onNewGame: () => void;
  onContinue: () => void;
  onOpenSettings: () => void;
}

const GEAR_SVG = `
<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <circle cx="12" cy="12" r="3.2"></circle>
  <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"></path>
</svg>`;

export class TitleScreen {
  readonly element: HTMLElement;
  private newGameBtn: HTMLButtonElement;
  private continueBtn: HTMLButtonElement;
  private settingsBtn: HTMLButtonElement;
  private fadeTimer: number | null = null;

  constructor(parent: HTMLElement, callbacks: TitleScreenCallbacks) {
    this.element = document.createElement('div');
    this.element.className = 'title-screen hidden';
    this.element.innerHTML = `
      <div class="title-bg-layer" aria-hidden="true">
        <img class="title-bg-img" src="./ui/title_bg.png" alt="" />
        <div class="title-bg-vignette"></div>
        <div class="title-bg-particles">
          <span></span><span></span><span></span><span></span><span></span><span></span>
        </div>
      </div>
      <div class="title-top-row">
        <button type="button" class="round-ui-btn" id="title-settings-btn" aria-label="Settings">
          ${GEAR_SVG}
        </button>
      </div>
      <div class="title-logo-wrap">
        <span class="title-logo-line title-logo-blaze">BLAZE</span>
        <span class="title-logo-line title-logo-horizon">HORIZON</span>
      </div>
      <div class="title-bottom-area">
        <div class="title-btn-group">
          <button type="button" class="title-action-btn" id="title-newgame-btn">NEW GAME</button>
          <button type="button" class="title-action-btn" id="title-continue-btn">CONTINUE</button>
        </div>
        <div class="title-credit">Created by Shun (製作者: 駿)</div>
      </div>
    `;

    this.newGameBtn = this.element.querySelector('#title-newgame-btn') as HTMLButtonElement;
    this.continueBtn = this.element.querySelector('#title-continue-btn') as HTMLButtonElement;
    this.settingsBtn = this.element.querySelector('#title-settings-btn') as HTMLButtonElement;

    this.newGameBtn.addEventListener('click', () => callbacks.onNewGame());
    this.continueBtn.addEventListener('click', () => {
      if (!this.continueBtn.disabled) callbacks.onContinue();
    });
    this.settingsBtn.addEventListener('click', () => callbacks.onOpenSettings());

    parent.appendChild(this.element);
  }

  show(hasCheckpoint: boolean): void {
    if (this.fadeTimer !== null) {
      window.clearTimeout(this.fadeTimer);
      this.fadeTimer = null;
    }
    this.continueBtn.disabled = !hasCheckpoint;
    this.element.classList.remove('hidden', 'fading');
  }

  fadeOutAndHide(durationMs = 650): void {
    this.element.classList.add('fading');
    if (this.fadeTimer !== null) window.clearTimeout(this.fadeTimer);
    this.fadeTimer = window.setTimeout(() => {
      this.element.classList.add('hidden');
      this.fadeTimer = null;
    }, durationMs);
  }

  hideImmediate(): void {
    if (this.fadeTimer !== null) {
      window.clearTimeout(this.fadeTimer);
      this.fadeTimer = null;
    }
    this.element.classList.add('hidden');
    this.element.classList.remove('fading');
  }

  dispose(): void {
    if (this.fadeTimer !== null) window.clearTimeout(this.fadeTimer);
    this.element.remove();
  }
}
