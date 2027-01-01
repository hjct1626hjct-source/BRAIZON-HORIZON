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
  private blendA: THREE.AnimationAction | null = null;
  private blendB: THREE.AnimationAction | null = null;
  private blendWeightB = 0;
  private blendTargetB = 0;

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
    const fade0 = opts.fade ?? 0.15;
    if (this.blendA && next !== this.blendA && next !== this.blendB) {
      this.blendA.fadeOut(fade0);
      this.blendB?.fadeOut(fade0);
      this.blendA = null;
      this.blendB = null;
    }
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

  /**
   * Two-clip locomotion blend (Walk <-> Running). Weight is smoothed in
   * update() so accel/decel crossfades instead of popping at a threshold.
   */
  blendPair(nameA: string, nameB: string, weightB: number, tsA: number, tsB: number): void {
    const a = this.actions.get(nameA);
    const b = this.actions.get(nameB);
    if (!a || !b) { this.play(nameB, { fade: 0.16, timeScale: tsB }); return; }
    if (this.blendA !== a || this.blendB !== b) {
      if (this.current && this.current !== a && this.current !== b) this.current.fadeOut(0.16);
      for (const act of [a, b]) {
        act.reset();
        act.enabled = true;
        act.setLoop(THREE.LoopRepeat, Infinity);
        act.clampWhenFinished = false;
        act.play();
      }
      this.blendA = a;
      this.blendB = b;
      this.blendWeightB = weightB;
      this.current = a;
      this.currentName = `${nameA}+${nameB}`;
    }
    a.timeScale = tsA;
    b.timeScale = tsB;
    this.blendTargetB = Math.max(0, Math.min(1, weightB));
  }

  setTimeScale(scale: number): void {
    if (this.current) this.current.timeScale = scale;
  }

  update(dt: number): void {
    if (this.blendA && this.blendB) {
      const k = 1 - Math.exp(-10 * dt);
      this.blendWeightB += (this.blendTargetB - this.blendWeightB) * k;
      this.blendA.setEffectiveWeight(1 - this.blendWeightB);
      this.blendB.setEffectiveWeight(this.blendWeightB);
    }
    this.mixer?.update(dt);
  }

  dispose(): void {
    this.mixer?.stopAllAction();
  }
}
