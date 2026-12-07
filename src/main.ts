import './style.css';
import { GameApp } from './core/GameApp';

const root = document.getElementById('app');
if (!root) {
  throw new Error('Root element #app not found');
}

const app = new GameApp(root);

// Prevent iPadOS / iOS Safari pinch-zoom and double-tap zoom completely
const preventGesture = (e: Event) => {
  e.preventDefault();
};
document.addEventListener('gesturestart', preventGesture, { passive: false });
document.addEventListener('gesturechange', preventGesture, { passive: false });
document.addEventListener('gestureend', preventGesture, { passive: false });
document.addEventListener('dblclick', preventGesture, { passive: false });

let lastTouchStartAt = 0;
let lastTouchEndAt = 0;

document.addEventListener(
  'touchstart',
  (e: TouchEvent) => {
    const now = performance.now();
    if (e.touches.length > 1) {
      e.preventDefault();
      return;
    }
    const target = e.target as HTMLElement | null;
    const onInteractive = Boolean(
      target?.closest('button, canvas, .joystick-zone, .hud-circle-slot, .game-hud, .title-screen'),
    );
    if (now - lastTouchStartAt < 350 && onInteractive) {
      e.preventDefault();
    }
    lastTouchStartAt = now;
  },
  { passive: false },
);

document.addEventListener(
  'touchmove',
  (e: TouchEvent) => {
    if (e.touches.length > 1) {
      e.preventDefault();
    }
  },
  { passive: false },
);

document.addEventListener(
  'touchend',
  (e: TouchEvent) => {
    const now = performance.now();
    const target = e.target as HTMLElement | null;
    const isInputControl = Boolean(target?.closest('input, select, textarea'));
    if (!isInputControl && now - lastTouchEndAt < 350) {
      e.preventDefault();
    }
    lastTouchEndAt = now;
  },
  { passive: false },
);

window.addEventListener('beforeunload', () => {
  app.dispose();
});
