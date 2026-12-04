/**
 * Tracks WASD flight input, mouse screen coordinates, Normalized Device Coordinates (for THREE.Raycaster),
 * and left/right weapon triggers.
 */
export class InputManager {
  private readonly keys = new Set<string>();
  public mouseX = window.innerWidth * 0.5;
  public mouseY = window.innerHeight * 0.5;
  public ndcX = 0;
  public ndcY = 0;
  public leftDown = false;
  private rightTriggered = false;

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    this.keys.add(e.code);
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private readonly onMouseMove = (e: MouseEvent): void => {
    this.updatePointer(e.clientX, e.clientY);
  };

  private readonly onMouseDown = (e: MouseEvent): void => {
    this.updatePointer(e.clientX, e.clientY);
    if (e.button === 0) {
      this.leftDown = true;
    } else if (e.button === 2) {
      this.rightTriggered = true;
    }
  };

  private readonly onMouseUp = (e: MouseEvent): void => {
    if (e.button === 0) {
      this.leftDown = false;
    }
  };

  private readonly onContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  private readonly onBlur = (): void => {
    this.keys.clear();
    this.leftDown = false;
    this.rightTriggered = false;
  };

  constructor(private readonly canvas: HTMLCanvasElement) {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    canvas.addEventListener('mousemove', this.onMouseMove);
    canvas.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    canvas.addEventListener('contextmenu', this.onContextMenu);
  }

  private updatePointer(clientX: number, clientY: number): void {
    const rect = this.canvas.getBoundingClientRect();
    const w = rect.width || window.innerWidth;
    const h = rect.height || window.innerHeight;
    this.mouseX = clientX - rect.left;
    this.mouseY = clientY - rect.top;
    this.ndcX = (this.mouseX / w) * 2 - 1;
    this.ndcY = -(this.mouseY / h) * 2 + 1;
  }

  public getMoveVector(): { x: number; z: number } {
    let x = 0;
    let z = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) z -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) z += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) x -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) x += 1;

    if (x !== 0 && z !== 0) {
      const inv = 1 / Math.SQRT2;
      x *= inv;
      z *= inv;
    }
    return { x, z };
  }

  public consumeRightClick(): boolean {
    if (!this.rightTriggered) return false;
    this.rightTriggered = false;
    return true;
  }

  public clearTriggers(): void {
    this.rightTriggered = false;
  }

  public destroy(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    this.canvas.removeEventListener('mousemove', this.onMouseMove);
    this.canvas.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mouseup', this.onMouseUp);
    this.canvas.removeEventListener('contextmenu', this.onContextMenu);
  }
}
