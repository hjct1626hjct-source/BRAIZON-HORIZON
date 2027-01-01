export class LoadingOverlay {
  readonly element: HTMLElement;
  private fillEl: HTMLElement;
  private percentEl: HTMLElement;

  constructor(parent: HTMLElement) {
    this.element = document.createElement('div');
    this.element.className = 'loading-overlay';
    this.element.innerHTML = `
      <div class="loading-logo">BLAZE HORIZON</div>
      <div class="loading-sub">STEP 1 — LOADING WORLD</div>
      <div class="loading-bar-frame">
        <div class="loading-bar-fill"></div>
      </div>
      <div class="loading-percent">0%</div>
    `;
    this.fillEl = this.element.querySelector('.loading-bar-fill') as HTMLElement;
    this.percentEl = this.element.querySelector('.loading-percent') as HTMLElement;
    parent.appendChild(this.element);
  }

  setProgress(fraction: number): void {
    const pct = Math.max(0, Math.min(100, Math.round(fraction * 100)));
    this.fillEl.style.width = `${pct}%`;
    this.percentEl.textContent = `${pct}%`;
  }

  showError(): void {
    this.element.classList.remove('fade-out', 'hidden');
    this.percentEl.textContent = '読み込みに失敗しました';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = '再読み込み';
    btn.style.cssText =
      'margin-top:16px;padding:10px 28px;font-size:15px;font-weight:700;' +
      'color:#0b1220;background:#7dd3fc;border:none;border-radius:999px;cursor:pointer;';
    btn.addEventListener('click', () => window.location.reload());
    this.element.appendChild(btn);
  }

  hide(): void {
    this.setProgress(1);
    this.element.classList.add('fade-out');
    window.setTimeout(() => {
      this.element.classList.add('hidden');
    }, 460);
  }

  dispose(): void {
    this.element.remove();
  }
}
