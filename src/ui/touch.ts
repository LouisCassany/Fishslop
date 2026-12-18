import { computeStickState } from '../core/touchMath';
import type { Input } from '../input/input';

/** Virtual joystick + multi-touch hold buttons for touchscreens. Writes straight into Input.touch. */
export function bindTouch(input: Input, onPing: () => void): void {
  const stick = document.getElementById('stick');
  const knob = document.getElementById('stick-knob');
  if (!stick || !knob) return;

  let stickPointerId = -1;
  let cx = 0;
  let cy = 0;
  let stickRadius = 52;

  const updateStickMetrics = () => {
    const r = stick.getBoundingClientRect();
    cx = r.left + r.width / 2;
    cy = r.top + r.height / 2;
    stickRadius = Math.max(38, r.width * 0.41);
  };

  const move = (x: number, y: number) => {
    const state = computeStickState(x - cx, y - cy, stickRadius);
    knob.style.transform = `translate(${state.knobX}px, ${state.knobY}px)`;
    input.touch.x = state.x;
    input.touch.y = state.y;
    input.touch.stickBoost = state.boost;
    stick.classList.toggle('boosting', state.boost);
    stick.setAttribute('aria-valuenow', state.y.toFixed(2));
  };

  const endStick = () => {
    stickPointerId = -1;
    knob.style.transform = '';
    input.touch.x = 0;
    input.touch.y = 0;
    input.touch.stickBoost = false;
    stick.classList.remove('active', 'boosting');
    stick.setAttribute('aria-valuenow', '0');
  };

  stick.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    input.onTouchDetected?.();
    stickPointerId = e.pointerId;
    updateStickMetrics();
    stick.classList.add('active');
    try { stick.setPointerCapture(e.pointerId); } catch { /* synthetic or already-released pointer */ }
    move(e.clientX, e.clientY);
  });

  stick.addEventListener('pointermove', (e) => {
    if (e.pointerId === stickPointerId) move(e.clientX, e.clientY);
  });
  stick.addEventListener('pointerup', (e) => {
    if (e.pointerId === stickPointerId) endStick();
  });
  stick.addEventListener('pointercancel', (e) => {
    if (e.pointerId === stickPointerId) endStick();
  });

  const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>('.tbtn'));
  const buttonPointers = new Map<HTMLButtonElement, number>();

  const setHoldState = (btn: HTMLButtonElement, on: boolean) => {
    const hold = btn.dataset.hold;
    btn.classList.toggle('held', on);
    if (hold === 'feed') {
      input.touch.feed = on;
      if (on) input.queueFeed();
    }
    if (hold === 'boost') input.touch.buttonBoost = on;
    if (hold === 'rise') input.touch.riseHeld = on;
    if (hold === 'dive') input.touch.diveHeld = on;
  };

  buttons.forEach((b) => {
    b.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      input.onTouchDetected?.();
      try { b.setPointerCapture(e.pointerId); } catch { /* synthetic or already-released pointer */ }
      if (b.dataset.tap === 'sonar') {
        b.classList.add('held');
        onPing();
        window.setTimeout(() => b.classList.remove('held'), 150);
      } else {
        buttonPointers.set(b, e.pointerId);
        setHoldState(b, true);
      }
    });

    const release = (e: PointerEvent) => {
      if (b.dataset.tap === 'sonar') return;
      const activeId = buttonPointers.get(b);
      if (activeId !== undefined && activeId !== e.pointerId) return;
      buttonPointers.delete(b);
      setHoldState(b, false);
    };

    b.addEventListener('pointerup', release);
    b.addEventListener('pointercancel', release);
  });

  input.onClearTouch = () => {
    endStick();
    buttonPointers.clear();
    buttons.forEach((b) => setHoldState(b, false));
  };
}
