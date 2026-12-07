import './style.css';
import { GameApp } from './core/GameApp';

const root = document.getElementById('app');
if (!root) {
  throw new Error('Root element #app not found');
}

const app = new GameApp(root);

window.addEventListener('beforeunload', () => {
  app.dispose();
});
