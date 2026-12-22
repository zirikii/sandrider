/** One-button input from keyboard, pointer and gamepad. */
export class InputState {
  onPress: () => void = () => undefined;
  private key = false;
  private pointer = false;
  private pad = false;

  constructor() {
    addEventListener('keydown', (e) => {
      if (e.code !== 'Space') return;
      e.preventDefault();
      if (!e.repeat) this.set('key', true);
    });
    addEventListener('keyup', (e) => {
      if (e.code === 'Space') this.set('key', false);
    });
    addEventListener('pointerdown', (e) => {
      if (e.button === 0) this.set('pointer', true);
    });
    addEventListener('pointerup', () => this.set('pointer', false));
    addEventListener('pointercancel', () => this.set('pointer', false));
    addEventListener('blur', () => {
      this.key = this.pointer = this.pad = false;
    });
  }

  get held(): boolean {
    return this.key || this.pointer || this.pad;
  }

  private set(source: 'key' | 'pointer' | 'pad', on: boolean): void {
    const was = this.held;
    this[source] = on;
    if (!was && this.held) this.onPress();
  }

  poll(): void {
    const down = navigator.getGamepads().some((g) => g && (g.buttons[0]?.pressed || (g.buttons[7]?.value ?? 0) > 0.3));
    if (down !== this.pad) this.set('pad', down);
  }
}
