/**
 * The page router. The part of the address after "#" decides which view is
 * shown, e.g. "#/d/K7P2-QX9M/photos". Each view is a function that draws
 * the page and may return a cleanup function (to stop a camera or timer).
 */
import { render, errorBox } from './ui.js';
import { homeView, newView, startView, joinView } from './views/home.js';
import { documentView } from './views/document.js';
import { contractView, myPartView } from './views/edit.js';
import { peopleView, inviteView } from './views/people.js';
import { photosView, photoView } from './views/photos.js';
import { cameraView } from './views/camera.js';
import { signView } from './views/sign.js';
import { logView, printView } from './views/log.js';

const routes = [
  [/^\/?$/, homeView],
  [/^\/new$/, newView],
  [/^\/new\/([a-z]+)$/, startView],
  [/^\/join\/([^/]+)\/([^/]+)\/([^/]+)$/, joinView],
  [/^\/d\/([^/]+)$/, documentView],
  [/^\/d\/([^/]+)\/contract$/, contractView],
  [/^\/d\/([^/]+)\/me$/, myPartView],
  [/^\/d\/([^/]+)\/people$/, peopleView],
  [/^\/d\/([^/]+)\/invite\/([^/]+)$/, inviteView],
  [/^\/d\/([^/]+)\/photos$/, photosView],
  [/^\/d\/([^/]+)\/photos\/(\d+)$/, photoView],
  [/^\/d\/([^/]+)\/camera$/, cameraView],
  [/^\/d\/([^/]+)\/sign$/, signView],
  [/^\/d\/([^/]+)\/log$/, logView],
  [/^\/d\/([^/]+)\/print$/, printView],
];

let cleanup = null;

async function route() {
  if (typeof cleanup === 'function') cleanup();
  cleanup = null;
  const path = decodeURIComponent(location.hash.replace(/^#/, ''));
  for (const [pattern, view] of routes) {
    const match = path.match(pattern);
    if (!match) continue;
    try {
      cleanup = await view(...match.slice(1));
    } catch (err) {
      console.error(err);
      render(errorBox(err));
    }
    return;
  }
  location.hash = '#/';
}

window.addEventListener('hashchange', route);
route();
