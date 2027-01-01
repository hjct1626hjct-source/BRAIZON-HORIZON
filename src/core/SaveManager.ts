import {
  DEFAULT_SETTINGS,
  GameSettings,
  SaveData,
  ShadowQuality,
  TargetFps,
} from '../types/game';

const STORAGE_KEY = 'blaze_horizon_step1_v1';

export class SaveManager {
  private data: SaveData;

  constructor() {
    this.data = this.load();
  }

  private createDefault(): SaveData {
    return {
      version: 1,
      settings: { ...DEFAULT_SETTINGS },
      checkpoint: null,
      bestClearTimeSec: null,
      cleared: false,
      wireAcquired: false,
    };
  }

  private sanitizeSettings(raw: Partial<GameSettings> | undefined): GameSettings {
    const targetFps: TargetFps = raw?.targetFps === 30 ? 30 : 60;
    const shadows: ShadowQuality =
      raw?.shadows === 'LOW' || raw?.shadows === 'MED' || raw?.shadows === 'HIGH'
        ? raw.shadows
        : DEFAULT_SETTINGS.shadows;
    const sfxVolume =
      typeof raw?.sfxVolume === 'number' && Number.isFinite(raw.sfxVolume)
        ? Math.max(0, Math.min(100, Math.round(raw.sfxVolume)))
        : DEFAULT_SETTINGS.sfxVolume;
    const cameraSensitivity =
      typeof raw?.cameraSensitivity === 'number' && Number.isFinite(raw.cameraSensitivity)
        ? Math.max(0.3, Math.min(2.0, Number(raw.cameraSensitivity.toFixed(2))))
        : DEFAULT_SETTINGS.cameraSensitivity;

    return {
      targetFps,
      shadows,
      sfxVolume,
      cameraSensitivity,
    };
  }

  private load(): SaveData {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return this.createDefault();
      const parsed = JSON.parse(raw) as Partial<SaveData>;
      const checkpoint =
        parsed.checkpoint && typeof parsed.checkpoint.reachedArea3 === 'boolean'
          ? {
              reachedArea3: parsed.checkpoint.reachedArea3,
              savedAt:
                typeof parsed.checkpoint.savedAt === 'number'
                  ? parsed.checkpoint.savedAt
                  : Date.now(),
            }
          : null;
      const bestClearTimeSec =
        typeof parsed.bestClearTimeSec === 'number' &&
        Number.isFinite(parsed.bestClearTimeSec) &&
        parsed.bestClearTimeSec > 0
          ? parsed.bestClearTimeSec
          : null;

      return {
        version: 1,
        settings: this.sanitizeSettings(parsed.settings),
        checkpoint,
        bestClearTimeSec,
        cleared: parsed.cleared === true || bestClearTimeSec !== null,
        // Old saves with an Area3 checkpoint must already own the wire.
        wireAcquired: parsed.wireAcquired === true || Boolean(checkpoint?.reachedArea3),
      };
    } catch {
      return this.createDefault();
    }
  }

  private persist(): void {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.data));
    } catch {
      // Ignore storage quota/private mode failures cleanly
    }
  }

  getSettings(): GameSettings {
    return { ...this.data.settings };
  }

  updateSettings(patch: Partial<GameSettings>): GameSettings {
    this.data.settings = this.sanitizeSettings({ ...this.data.settings, ...patch });
    this.persist();
    return this.getSettings();
  }

  hasCheckpoint(): boolean {
    return Boolean(this.data.checkpoint?.reachedArea3);
  }

  saveArea3Checkpoint(): void {
    this.data.checkpoint = {
      reachedArea3: true,
      savedAt: Date.now(),
    };
    this.persist();
  }

  clearCheckpoint(): void {
    this.data.checkpoint = null;
    this.persist();
  }

  recordClearTime(seconds: number): void {
    this.data.cleared = true;
    if (this.data.bestClearTimeSec === null || seconds < this.data.bestClearTimeSec) {
      this.data.bestClearTimeSec = seconds;
    }
    this.persist();
  }

  hasWire(): boolean {
    return this.data.wireAcquired;
  }

  saveWireAcquired(): void {
    this.data.wireAcquired = true;
    this.persist();
  }

  hasCleared(): boolean {
    return this.data.cleared;
  }

  getBestClearTime(): number | null {
    return this.data.bestClearTimeSec;
  }
}
