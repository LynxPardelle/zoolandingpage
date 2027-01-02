export type QaPin = Readonly<{ target: string; x: number; y: number; width: number; height: number }>;
type Box = Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>;

/** The shell can scroll its full-height body instead of the document element. */
export function documentBox(win: Window): Box {
  const { body, documentElement: root } = win.document;
  return {
    left: -win.scrollX - body.scrollLeft, top: -win.scrollY - body.scrollTop,
    width: Math.max(root.scrollWidth, body.scrollWidth),
    height: Math.max(root.scrollHeight, body.scrollHeight),
  };
}

const between = (n: number, low: number, high: number) => Number.isInteger(n) && n >= low && n <= high;

export function validPin(pin: QaPin): boolean {
  return /^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(pin.target)
    && between(pin.x, 0, 10000) && between(pin.y, 0, 10000)
    && between(pin.width, 1, 10000) && between(pin.height, 1, 200000);
}

// Deliberately avoid decoding arbitrary fragments or accepting alternate numeric spellings.
export function readPin(hash: string): QaPin | null {
  const match = /^#pin=([a-zA-Z][a-zA-Z0-9_-]{0,63}),(0|[1-9]\d{0,4}),(0|[1-9]\d{0,4}),([1-9]\d{0,4}),([1-9]\d{0,5})$/.exec(hash);
  if (!match) return null;
  const [, target, x, y, width, height] = match;
  const pin = { target, x: Number(x), y: Number(y), width: Number(width), height: Number(height) };
  return validPin(pin) ? pin : null;
}

export function placePin(target: string, box: Box, clientX: number, clientY: number): QaPin | null {
  const pin = {
    target,
    x: Math.round((clientX - box.left) * 10000 / box.width),
    y: Math.round((clientY - box.top) * 10000 / box.height),
    width: Math.round(box.width),
    height: Math.round(box.height),
  };
  return validPin(pin) ? pin : null;
}

export function pinLocation(pin: Pick<QaPin, 'x' | 'y'>, box: Box) {
  return { x: box.left + box.width * pin.x / 10000, y: box.top + box.height * pin.y / 10000 };
}
