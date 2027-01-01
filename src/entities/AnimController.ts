import * as THREE from 'three';

/**
 * Named-clip AnimationMixer wrapper with crossFade.
 * One-shot clips (attack/dodge/react/death...) play once and clamp;
 * locomotion/idle loop. timeScale can be set per play for speed linkage.
 */
export class AnimController {
  private mixer: THREE.AnimationMixer | null = null;
  private actions = new Map<string, THREE.AnimationAction>();
  private current: THREE.AnimationAction | null = null;
  private currentName = '';

  constructor(root: THREE.Object3D, clips: THREE.AnimationClip[]) {
    if (clips.length === 0) return;
    this.mixer = new THREE.AnimationMixer(root);
    for (const clip of clips) {
      this.actions.set(clip.name, this.mixer.clipAction(clip));
    }
  }

  has(name: string): boolean {
    return this.actions.has(name);
  }

  get playing(): string {
    return this.currentName;
  }

  play(
    name: string,
    opts: { fade?: number; timeScale?: number; once?: boolean; restart?: boolean } = {},
  ): void {
    const next = this.actions.get(name);
    if (!next) return;
    const fade = opts.fade ?? 0.15;
    if (this.current === next && !opts.restart) {
      if (opts.timeScale !== undefined) next.timeScale = opts.timeScale;
      return;
    }
    next.reset();
    next.enabled = true;
    next.setEffectiveWeight(1);
    next.timeScale = opts.timeScale ?? 1;
    if (opts.once) {
      next.setLoop(THREE.LoopOnce, 1);
      next.clampWhenFinished = true;
    } else {
      next.setLoop(THREE.LoopRepeat, Infinity);
      next.clampWhenFinished = false;
    }
    next.play();
    if (this.current && this.current !== next) {
      this.current.crossFadeTo(next, fade, false);
    }
    this.current = next;
    this.currentName = name;
  }

  setTimeScale(scale: number): void {
    if (this.current) this.current.timeScale = scale;
  }

  update(dt: number): void {
    this.mixer?.update(dt);
  }

  dispose(): void {
    this.mixer?.stopAllAction();
  }
}
