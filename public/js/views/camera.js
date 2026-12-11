import { api } from '../api.js';
import { h, render, pageHeader, sha256Hex } from '../ui.js';
import { loadOrError } from './common.js';

/**
 * Live camera inside the page. A photo is taken straight from the video
 * stream, fingerprinted in the browser, and uploaded with time and GPS.
 */
export async function cameraView(id) {
  const doc = await loadOrError(id);
  if (!doc) return;

  const video = h('video', { autoplay: true, playsinline: true, muted: true, class: 'camera-video' });
  const status = h('p', { class: 'muted center' }, 'Starting camera…');
  const gps = h('p', { class: 'muted small center' }, 'Finding location…');
  const counter = h('span', {}, '');
  const shutter = h('button', { class: 'shutter', 'aria-label': 'Take photo', disabled: true });
  let taken = 0;
  let stream = null;
  let watchId = null;
  let location = null;

  render(
    pageHeader('Take photos', `#/d/${id}/photos`),
    h('div', { class: 'camera' }, video, status),
    gps,
    h('div', { class: 'camera-controls' }, counter, shutter, h('a', { class: 'button secondary', href: `#/d/${id}/photos` }, 'Done')),
  );

  // Camera access only works on https:// (or localhost).
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    status.textContent = 'The camera only works over a secure (https://) connection.';
    return;
  }

  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1440 } },
      audio: false,
    });
    video.srcObject = stream;
    await video.play();
    status.remove();
    shutter.disabled = false;
  } catch (err) {
    status.textContent =
      err.name === 'NotAllowedError'
        ? 'Camera access was blocked. Allow it in your browser’s site settings, then reload the page.'
        : `Could not start the camera (${err.name}).`;
  }

  if ('geolocation' in navigator) {
    watchId = navigator.geolocation.watchPosition(
      (pos) => {
        location = pos.coords;
        gps.textContent = `📍 Location ±${Math.round(pos.coords.accuracy)} m`;
      },
      () => (gps.textContent = 'No location: photos will be saved without GPS.'),
      { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 },
    );
  }

  shutter.addEventListener('click', async () => {
    if (!video.videoWidth) return;
    shutter.disabled = true;
    const capturedAt = new Date().toISOString();
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d').drawImage(video, 0, 0);
    video.classList.add('flash');
    setTimeout(() => video.classList.remove('flash'), 150);
    try {
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
      const headers = { 'X-Captured-At': capturedAt, 'X-Sha256': await sha256Hex(blob) };
      if (location) {
        headers['X-Lat'] = location.latitude;
        headers['X-Lng'] = location.longitude;
        headers['X-Accuracy'] = location.accuracy;
      }
      await api.uploadPhoto(id, blob, headers);
      taken += 1;
      counter.textContent = `${taken} saved ✓`;
    } catch (err) {
      counter.textContent = `Not saved: ${err.message}`;
    } finally {
      shutter.disabled = false;
    }
  });

  // Turn the camera and GPS off when leaving the page.
  return () => {
    stream?.getTracks().forEach((t) => t.stop());
    if (watchId != null) navigator.geolocation.clearWatch(watchId);
  };
}
