import './style.css';
import { GameController } from './GameController';

function bootstrap(): void {
  const canvas = document.getElementById('game-canvas');
  if (!(canvas instanceof HTMLCanvasElement)) {
    throw new Error('Missing #game-canvas element.');
  }

  const controller = new GameController(canvas);
  controller.startLoop();

  const btnStart = document.getElementById('btn-start');
  const btnRestart = document.getElementById('btn-restart');
  const btnMute = document.getElementById('btn-mute');

  btnStart?.addEventListener('click', () => {
    controller.startGame();
  });

  btnRestart?.addEventListener('click', () => {
    controller.startGame();
  });

  btnMute?.addEventListener('click', () => {
    const muted = controller.toggleMute();
    btnMute.textContent = muted ? '🔇 音效: 关' : '🔊 音效: 开';
  });
}

bootstrap();
