export interface ResultModalCallbacks {
  onRetry: () => void;
  onFreeRoam: () => void;
  onTitle: () => void;
}

export class ResultModal {
  readonly element: HTMLElement;
  private titleEl: HTMLElement;
  private descEl: HTMLElement;
  private statsEl: HTMLElement;
  private timeValEl: HTMLElement;
  private parryValEl: HTMLElement;
  private retryBtn: HTMLButtonElement;
  private freeRoamBtn: HTMLButtonElement;
  private titleBtn: HTMLButtonElement;

  constructor(parent: HTMLElement, callbacks: ResultModalCallbacks) {
    this.element = document.createElement('div');
    this.element.className = 'modal-backdrop hidden';
    this.element.innerHTML = `
      <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="result-title">
        <h2 class="modal-title" id="result-title">STEP 1 CLEAR</h2>
        <p class="result-desc" id="result-desc"></p>
        <div class="result-stats" id="result-stats">
          <div class="stat-cell">
            <span class="stat-k">CLEAR TIME</span>
            <span class="stat-v" id="result-time">00:00.0</span>
          </div>
          <div class="stat-cell">
            <span class="stat-k">JUST PARRY</span>
            <span class="stat-v" id="result-parries">0</span>
          </div>
        </div>
        <div class="modal-actions">
          <button type="button" class="modal-btn primary" id="res-retry-btn">RETRY</button>
          <button type="button" class="modal-btn" id="res-freeroam-btn">FREE ROAM</button>
          <button type="button" class="modal-btn" id="res-title-btn">TITLE</button>
        </div>
      </div>
    `;

    this.titleEl = this.element.querySelector('#result-title') as HTMLElement;
    this.descEl = this.element.querySelector('#result-desc') as HTMLElement;
    this.statsEl = this.element.querySelector('#result-stats') as HTMLElement;
    this.timeValEl = this.element.querySelector('#result-time') as HTMLElement;
    this.parryValEl = this.element.querySelector('#result-parries') as HTMLElement;
    this.retryBtn = this.element.querySelector('#res-retry-btn') as HTMLButtonElement;
    this.freeRoamBtn = this.element.querySelector('#res-freeroam-btn') as HTMLButtonElement;
    this.titleBtn = this.element.querySelector('#res-title-btn') as HTMLButtonElement;

    this.retryBtn.addEventListener('click', () => callbacks.onRetry());
    this.freeRoamBtn.addEventListener('click', () => callbacks.onFreeRoam());
    this.titleBtn.addEventListener('click', () => callbacks.onTitle());

    parent.appendChild(this.element);
  }

  showDefeat(): void {
    this.titleEl.textContent = 'FALLEN IN BATTLE';
    this.titleEl.className = 'modal-title defeat-title';
    this.descEl.textContent = 'ゴブリンの一撃に倒れた。エリア3手前から体勢を立て直して再挑戦しよう。';
    this.statsEl.classList.add('hidden');
    this.freeRoamBtn.classList.add('hidden');
    this.element.classList.remove('hidden');
  }

  showClear(clearTimeSec: number, parryCount: number): void {
    this.titleEl.textContent = 'STEP 1 CLEAR';
    this.titleEl.className = 'modal-title clear-title';
    this.descEl.textContent = '森の遺跡のゴブリンを撃破し、クリアゲートを開放した！';
    this.statsEl.classList.remove('hidden');
    this.freeRoamBtn.classList.remove('hidden');
    this.timeValEl.textContent = this.formatTime(clearTimeSec);
    this.parryValEl.textContent = `${parryCount} 回`;
    this.element.classList.remove('hidden');
  }

  private formatTime(sec: number): string {
    const mins = Math.floor(sec / 60);
    const rem = sec % 60;
    const mm = String(mins).padStart(2, '0');
    const ss = rem.toFixed(1).padStart(4, '0');
    return `${mm}:${ss}`;
  }

  hide(): void {
    this.element.classList.add('hidden');
  }

  dispose(): void {
    this.element.remove();
  }
}
