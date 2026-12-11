import { api } from '../api.js';
import { h, render, navigate, toast, loading, pageHeader, formatDate, sha256Hex, watermarkedCanvas, confirmDialog } from '../ui.js';
import { loadOrError, myParty, partyName, templateOf } from './common.js';

/** "Viewed by Aino · K7P2-QX9M · 23.11.2026 14:05" burned into every image shown. */
export const watermarkLabel = (doc) => `${partyName(doc, myParty(doc))} · ${doc.id} · ${formatDate(new Date().toISOString())}`;

/** All evidence photos. There's deliberately no "upload from gallery". */
export async function photosView(id) {
  render(loading());
  const doc = await loadOrError(id);
  if (!doc) return;
  const canAdd = doc.status === 'draft';

  const grid = h('div', { class: 'photo-grid' });
  render(
    pageHeader('Photos', `#/d/${id}`),
    canAdd && h('a', { class: 'button primary big', href: `#/d/${id}/camera` }, '📷 Take photos'),
    doc.photos.length === 0
      ? h('p', { class: 'muted center' }, templateOf(doc).photoHint)
      : grid,
    h('p', { class: 'muted small' }, 'Photos can only be taken with the camera in this app, so nobody can add an edited picture.'),
  );

  const label = watermarkLabel(doc);
  for (const [i, photo] of doc.photos.entries()) {
    const tile = h(
      'a',
      { class: 'photo-tile', href: `#/d/${id}/photos/${photo.id}` },
      h('span', { class: 'photo-caption' }, `#${i + 1} · ${formatDate(photo.capturedAt)}${photo.location ? ' · GPS' : ''}`),
    );
    grid.append(tile);
    api
      .photoBlob(id, photo.id)
      .then((blob) => watermarkedCanvas(blob, label, 500))
      .then((canvas) => tile.prepend(canvas))
      .catch(() => tile.prepend(h('div', { class: 'photo-missing' }, 'Could not load')));
  }
}

/** One photo with the evidence recorded when it was taken. */
export async function photoView(id, photoId) {
  render(loading());
  const doc = await loadOrError(id);
  if (!doc) return;
  const index = doc.photos.findIndex((p) => p.id === Number(photoId));
  const photo = doc.photos[index];
  if (!photo) return navigate(`/d/${id}/photos`);

  const imageBox = h('div', { class: 'photo-full' }, loading());
  const check = h('p', { class: 'verify' }, 'Checking fingerprint…');
  const taker = doc.parties.find((p) => p.id === photo.takenBy);
  const takenBy = photo.takenBy === doc.myPartyId ? 'you' : taker ? partyName(doc, taker) : 'a removed person';

  const remove = async () => {
    if (!(await confirmDialog('Delete this photo? It will be removed for everyone.', 'Delete'))) return;
    try {
      await api.deletePhoto(id, photo.id);
      toast('Photo deleted');
      navigate(`/d/${id}/photos`);
    } catch (err) {
      toast(err.message);
    }
  };

  render(
    pageHeader(`Photo ${index + 1}`, `#/d/${id}/photos`),
    imageBox,
    check,
    h(
      'dl',
      { class: 'facts' },
      h('dt', {}, 'Taken by'),
      h('dd', {}, takenBy),
      h('dt', {}, 'Taken at (phone clock)'),
      h('dd', {}, formatDate(photo.capturedAt, { seconds: true })),
      h('dt', {}, 'Received by server'),
      h('dd', {}, formatDate(photo.receivedAt, { seconds: true })),
      h('dt', {}, 'Location'),
      h(
        'dd',
        {},
        photo.location
          ? `${photo.location.lat.toFixed(5)}, ${photo.location.lng.toFixed(5)} (±${Math.round(photo.location.accuracy)} m)`
          : 'No location (GPS off or not allowed)',
      ),
      h('dt', {}, 'SHA-256 fingerprint'),
      h('dd', { class: 'mono small break' }, photo.sha256),
    ),
    photo.takenBy === doc.myPartyId && doc.status === 'draft' && h('button', { class: 'danger', onclick: remove }, 'Delete photo'),
  );

  try {
    const blob = await api.photoBlob(id, photo.id);
    // Re-hash the exact bytes we received and compare with the recorded fingerprint.
    const intact = (await sha256Hex(blob)) === photo.sha256;
    check.className = `verify ${intact ? 'ok' : 'bad'}`;
    check.textContent = intact ? '✓ Unchanged since it was taken' : '✗ This photo has been changed!';
    imageBox.replaceChildren(await watermarkedCanvas(blob, watermarkLabel(doc)));
  } catch (err) {
    imageBox.replaceChildren(h('p', { class: 'muted' }, err.message));
  }
}
