/**
 * A canvas you sign on with a finger, pen or mouse.
 * Uses pointer events, so touch, pen and mouse all work the same way.
 */
export function createSignaturePad() {
  const canvas = document.createElement('canvas');
  canvas.className = 'signature-pad';
  canvas.setAttribute('aria-label', 'Signature area: draw your signature here');
  const ctx = canvas.getContext('2d');
  let points = 0;
  let drawing = false;
  const listeners = new Set();

  // Match the canvas pixels to its size on screen (sharp on high-DPI phones).
  function resize() {
    const ratio = window.devicePixelRatio || 1;
    const { width, height } = canvas.getBoundingClientRect();
    if (!width) return;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, width, height);
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#111';
    points = 0;
    listeners.forEach((fn) => fn());
  }

  const pos = (e) => {
    const r = canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };

  canvas.addEventListener('pointerdown', (e) => {
    drawing = true;
    canvas.setPointerCapture(e.pointerId);
    ctx.beginPath();
    ctx.moveTo(...pos(e));
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drawing) return;
    ctx.lineTo(...pos(e));
    ctx.stroke();
    points += 1;
    if (points === 16) listeners.forEach((fn) => fn());
  });
  const stop = () => (drawing = false);
  canvas.addEventListener('pointerup', stop);
  canvas.addEventListener('pointercancel', stop);

  return {
    canvas,
    resize,
    clear: resize,
    /** A few dots aren't a signature: require some actual drawing. */
    hasSignature: () => points >= 16,
    onChange: (fn) => listeners.add(fn),
    toPng: () => new Promise((resolve) => canvas.toBlob(resolve, 'image/png')),
  };
}
