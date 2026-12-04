export interface JoystickState {
  active: boolean;
  originX: number;
  originY: number;
  knobX: number;
  knobY: number;
}

/**
 * Tracks desktop WASD/mouse input and dual-thumb mobile touch controls:
 * - Left screen half: dynamic virtual joystick for inertial airship flight
 * - Right screen half: drag-to-aim ground reticle + auto-fire 20mm autocannon
 * - External triggerHowitzer() hook for desktop RMB or mobile 105mm button
 */
export class InputManager {
  private static readonly JOYSTICK_MAX_RADIUS = 52;

  private readonly keys = new Set<string>();
  public mouseX = window.innerWidth * 0.5;
  public mouseY = window.innerHeight * 0.5;
  public ndcX = 0;
  public ndcY = 0;
  public leftDown = false;
  private howitzerTriggered = false;

  // Mobile dual-touch state
  private joyTouchId: number | null = null;
  private joyOriginX = 0;
  private joyOriginY = 0;
  private joyKnobX = 0;
  private joyKnobY = 0;
  private joyX = 0;
  private joyZ = 0;

  private aimTouchId: number | null = null;
  private aimTouchActive = false;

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
      this.howitzerTriggered = true;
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

  private readonly onTouchStart = (e: TouchEvent): void => {
    e.preventDefault();
    if (!e.changedTouches) return;
    document.body.classList.add('has-touch');

    const rect = this.canvas.getBoundingClientRect();
    const halfWidth = (rect.width || window.innerWidth) * 0.5;

    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      const relX = t.clientX - rect.left;
      const relY = t.clientY - rect.top;

      if (relX < halfWidth && this.joyTouchId === null) {
        this.joyTouchId = t.identifier;
        this.joyOriginX = relX;
        this.joyOriginY = relY;
        this.joyKnobX = relX;
        this.joyKnobY = relY;
        this.joyX = 0;
        this.joyZ = 0;
      } else if (relX >= halfWidth && this.aimTouchId === null) {
        this.aimTouchId = t.identifier;
        this.aimTouchActive = true;
        this.updatePointer(t.clientX, t.clientY);
      }
    }
  };

  private readonly onTouchMove = (e: TouchEvent): void => {
    e.preventDefault();
    if (!e.changedTouches) return;
    const rect = this.canvas.getBoundingClientRect();
    const maxR = InputManager.JOYSTICK_MAX_RADIUS;

    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (t.identifier === this.joyTouchId) {
        const relX = t.clientX - rect.left;
        const relY = t.clientY - rect.top;
        let dx = relX - this.joyOriginX;
        let dy = relY - this.joyOriginY;
        const dist = Math.hypot(dx, dy);
        if (dist > maxR) {
          const scale = maxR / dist;
          dx *= scale;
          dy *= scale;
        }
        this.joyKnobX = this.joyOriginX + dx;
        this.joyKnobY = this.joyOriginY + dy;
        this.joyX = dx / maxR;
        this.joyZ = dy / maxR;
      } else if (t.identifier === this.aimTouchId) {
        this.updatePointer(t.clientX, t.clientY);
      }
    }
  };

  private readonly onTouchEnd = (e: TouchEvent): void => {
    e.preventDefault();
    if (!e.changedTouches) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (t.identifier === this.joyTouchId) {
        this.joyTouchId = null;
        this.joyX = 0;
        this.joyZ = 0;
      } else if (t.identifier === this.aimTouchId) {
        this.aimTouchId = null;
        this.aimTouchActive = false;
      }
    }
  };

  private readonly onBlur = (): void => {
    this.keys.clear();
    this.leftDown = false;
    this.howitzerTriggered = false;
    this.joyTouchId = null;
    this.joyX = 0;
    this.joyZ = 0;
    this.aimTouchId = null;
    this.aimTouchActive = false;
  };

  constructor(private readonly canvas: HTMLCanvasElement) {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    canvas.addEventListener('mousemove', this.onMouseMove);
    canvas.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    canvas.addEventListener('contextmenu', this.onContextMenu);

    canvas.addEventListener('touchstart', this.onTouchStart, { passive: false });
    canvas.addEventListener('touchmove', this.onTouchMove, { passive: false });
    canvas.addEventListener('touchend', this.onTouchEnd, { passive: false });
    canvas.addEventListener('touchcancel', this.onTouchEnd, { passive: false });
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

  public get isAutocannonFiring(): boolean {
    return this.leftDown || this.aimTouchActive;
  }

  public get isTouchAiming(): boolean {
    return this.aimTouchActive;
  }

  public getMoveVector(): { x: number; z: number } {
    let x = this.joyX;
    let z = this.joyZ;

    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) z -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) z += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) x -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) x += 1;

    const len = Math.hypot(x, z);
    if (len > 1) {
      x /= len;
      z /= len;
    }
    return { x, z };
  }

  public triggerHowitzer(): void {
    this.howitzerTriggered = true;
  }

  public consumeHowitzerTrigger(): boolean {
    if (!this.howitzerTriggered) return false;
    this.howitzerTriggered = false;
    return true;
  }

  public clearTriggers(): void {
    this.howitzerTriggered = false;
    this.joyTouchId = null;
    this.joyX = 0;
    this.joyZ = 0;
    this.aimTouchId = null;
    this.aimTouchActive = false;
  }

  public getJoystickState(): JoystickState {
    return {
      active: this.joyTouchId !== null,
      originX: this.joyOriginX,
      originY: this.joyOriginY,
      knobX: this.joyKnobX,
      knobY: this.joyKnobY,
    };
  }

  public destroy(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    this.canvas.removeEventListener('mousemove', this.onMouseMove);
    this.canvas.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mouseup', this.onMouseUp);
    this.canvas.removeEventListener('contextmenu', this.onContextMenu);

    this.canvas.removeEventListener('touchstart', this.onTouchStart);
    this.canvas.removeEventListener('touchmove', this.onTouchMove);
    this.canvas.removeEventListener('touchend', this.onTouchEnd);
    this.canvas.removeEventListener('touchcancel', this.onTouchEnd);
  }
}
