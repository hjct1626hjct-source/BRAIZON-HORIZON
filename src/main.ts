import './style.css';
import { GameApp } from './core/GameApp';

const root = document.getElementById('app');
if (!root) {
  throw new Error('Root element #app not found');
}

const app = new GameApp(root);

// Prevent iPadOS Safari pinch-zoom and double-tap zoom
const preventGesture = (e: Event) => {
  e.preventDefault();
};
document.addEventListener('gesturestart', preventGesture, { passive: false });
document.addEventListener('gesturechange', preventGesture, { passive: false });
document.addEventListener('gestureend', preventGesture, { passive: false });
document.addEventListener('dblclick', preventGesture, { passive: false });

let lastTouchStartAt = 0;
document.addEventListener(
  'touchstart',
  (e: TouchEvent) => {
    const now = performance.now();
    const target = e.target as HTMLElement | null;
    const onInteractive = Boolean(target?.closest('button, canvas, .joystick-zone, .hud-circle-slot'));
    if (e.touches.length > 1 || (now - lastTouchStartAt < 320 && onInteractive)) {
      e.preventDefault();
    }
    lastTouchStartAt = now;
  },
  { passive: false },
);

window.addEventListener('beforeunload', () => {
  app.dispose();
});
