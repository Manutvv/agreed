/**
 * Small helpers for building the page.
 *
 * h('button', { class: 'primary', onclick: go }, 'Save') creates
 * <button class="primary">Save</button>. Text is always inserted as text,
 * never as HTML, so a driver typing "<script>" as their name is harmless.
 */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value == null || value === false) continue;
    if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key === 'class') el.className = value;
    else if (key === 'dataset') Object.assign(el.dataset, value);
    else if (key === 'value') el.value = value; // also works for <textarea>

    else if (key in el && typeof value !== 'string') el[key] = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  for (const child of children.flat(Infinity)) {
    if (child == null || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}

/** Go to another page, e.g. navigate(`/r/${id}`). */
export const navigate = (path) => (location.hash = `#${path}`);

/** Replace the page content. */
export function render(...nodes) {
  const app = document.getElementById('app');
  // Skip empty slots like `condition && element` that came out false/null.
  app.replaceChildren(...nodes.flat().filter((n) => n != null && n !== false));
  window.scrollTo(0, 0);
}

let toastTimer;
export function toast(message) {
  const el = document.getElementById('toast');
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), 2500);
}

/** A page title with an optional back link. */
export const pageHeader = (title, backHref) =>
  h('div', { class: 'page-header' }, backHref && h('a', { href: backHref, class: 'back', 'aria-label': 'Back' }, '←'), h('h1', {}, title));

export const loading = () => h('p', { class: 'muted center' }, 'Loading…');

export function errorBox(err, retry) {
  return h(
    'div',
    { class: 'card error' },
    h('p', {}, err.message ?? String(err)),
    retry && h('button', { class: 'secondary', onclick: retry }, 'Try again'),
  );
}

/** Finnish-style date, e.g. "23.11.2026 14:05". */
export function formatDate(iso, { seconds = false } = {}) {
  const d = new Date(iso);
  const two = (n) => String(n).padStart(2, '0');
  return `${d.getDate()}.${d.getMonth() + 1}.${d.getFullYear()} ${two(d.getHours())}:${two(d.getMinutes())}${
    seconds ? `:${two(d.getSeconds())}` : ''
  }`;
}

export const shortHash = (hash) => `${hash.slice(0, 8)}…${hash.slice(-8)}`;

/** SHA-256 of a Blob, as hex, computed in the browser. */
export async function sha256Hex(blob) {
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function confirmDialog(message, confirmLabel = 'OK') {
  return new Promise((resolve) => {
    const dialog = h(
      'dialog',
      { class: 'dialog' },
      h('p', {}, message),
      h(
        'div',
        { class: 'row end' },
        h('button', { class: 'secondary', onclick: () => dialog.close('cancel') }, 'Cancel'),
        h('button', { class: 'danger', onclick: () => dialog.close('ok') }, confirmLabel),
      ),
    );
    dialog.addEventListener('close', () => {
      resolve(dialog.returnValue === 'ok');
      dialog.remove();
    });
    document.body.append(dialog);
    dialog.showModal();
  });
}

/**
 * Draws an image onto a canvas with a watermark saying who is viewing it.
 * A website can't block screenshots, but this way any leaked copy shows
 * whose screen it came from.
 */
export async function watermarkedCanvas(blob, label, maxWidth = 1600) {
  const img = await createImageBitmap(blob);
  const scale = Math.min(1, maxWidth / img.width);
  const canvas = h('canvas', { class: 'watermarked' });
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  ctx.save();
  const size = Math.max(14, canvas.width / 28);
  ctx.font = `600 ${size}px system-ui, sans-serif`;
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.strokeStyle = 'rgba(0,0,0,0.25)';
  ctx.lineWidth = 1;
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate(-Math.PI / 7);
  const step = size * 4;
  for (let y = -canvas.height; y < canvas.height; y += step) {
    for (let x = -canvas.width; x < canvas.width; x += ctx.measureText(label).width + size * 3) {
      ctx.fillText(label, x, y);
      ctx.strokeText(label, x, y);
    }
  }
  ctx.restore();
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  return canvas;
}
