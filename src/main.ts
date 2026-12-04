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
  const btnHowitzerTouch = document.getElementById('btn-howitzer-touch');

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

  let lastTouchFireAt = 0;
  btnHowitzerTouch?.addEventListener(
    'touchstart',
    (e) => {
      e.preventDefault();
      e.stopPropagation();
      lastTouchFireAt = performance.now();
      controller.triggerHowitzer();
    },
    { passive: false },
  );

  btnHowitzerTouch?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (performance.now() - lastTouchFireAt < 350) return;
    controller.triggerHowitzer();
  });
}

bootstrap();
