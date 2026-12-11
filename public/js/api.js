/**
 * Talks to the server, and remembers this browser's access keys.
 *
 * Everyone gets a secret key when they start or join a contract. The key
 * is the only way in, so it's kept in this browser's storage. One browser
 * can hold several people's keys for the same contract, when someone
 * filled in their part on another person's device.
 */

const STORAGE_KEY = 'agreed.keys';
let memoryKeys = {}; // fallback when the browser blocks storage

function loadKeys() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
  } catch {
    return memoryKeys;
  }
}

function saveKeys(all) {
  memoryKeys = all;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
  } catch {
    /* storage blocked: keys live in memory until the tab closes */
  }
}

/** { documentId: { tokens: { partyId: key }, acting: partyId, savedAt } } */
export const keys = {
  all: loadKeys,
  forDoc: (id) => loadKeys()[id] ?? null,
  add(id, partyId, token) {
    const all = loadKeys();
    const entry = all[id] ?? { tokens: {}, savedAt: new Date().toISOString() };
    entry.tokens[partyId] = token;
    entry.acting = partyId;
    all[id] = entry;
    saveKeys(all);
  },
  /** Which person is using this device right now (matters only with several keys). */
  acting(id) {
    const entry = loadKeys()[id];
    if (!entry) return null;
    return entry.tokens[entry.acting] ? entry.acting : Object.keys(entry.tokens)[0];
  },
  setActing(id, partyId) {
    const all = loadKeys();
    if (all[id]?.tokens[partyId]) {
      all[id].acting = partyId;
      saveKeys(all);
    }
  },
  forget(id) {
    const all = loadKeys();
    delete all[id];
    saveKeys(all);
  },
};

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function request(method, path, { docId, json, body, headers = {}, as = 'json' } = {}) {
  const h = { ...headers };
  if (docId) {
    const partyId = keys.acting(docId);
    const token = partyId && keys.forDoc(docId).tokens[partyId];
    if (token) h.Authorization = `Bearer ${token}`;
  }
  if (json !== undefined) {
    h['Content-Type'] = 'application/json';
    body = JSON.stringify(json);
  }
  let res;
  try {
    res = await fetch(`/api${path}`, { method, headers: h, body, cache: 'no-store' });
  } catch {
    throw new ApiError(0, 'No connection to the server. Check your internet and try again.');
  }
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new ApiError(res.status, data.error ?? `Request failed (${res.status})`);
  }
  if (res.status === 204) return null;
  return as === 'blob' ? res.blob() : res.json();
}

const d = (id) => `/documents/${encodeURIComponent(id)}`;

export const api = {
  async create(type, role) {
    const { id, partyId, token } = await request('POST', '/documents', { json: { type, role } });
    keys.add(id, partyId, token);
    return id;
  },
  async join(id, partyId, secret) {
    const res = await request('POST', `${d(id)}/join`, { json: { partyId, secret } });
    keys.add(id, res.partyId, res.token);
    return id;
  },
  get: (id, { view = false } = {}) => request('GET', `${d(id)}${view ? '?view=1' : ''}`, { docId: id }),
  saveContract: (id, data) => request('PUT', d(id), { docId: id, json: data }),
  saveMine: (id, data) => request('PUT', `${d(id)}/me`, { docId: id, json: data }),
  invite: (id, role, name) => request('POST', `${d(id)}/parties`, { docId: id, json: { role, name } }),
  reinvite: (id, partyId) => request('POST', `${d(id)}/parties/${partyId}/invite`, { docId: id }),
  removeParty: (id, partyId) => request('DELETE', `${d(id)}/parties/${partyId}`, { docId: id }),
  uploadPhoto: (id, blob, headers) =>
    request('POST', `${d(id)}/photos`, { docId: id, body: blob, headers: { 'Content-Type': 'image/jpeg', ...headers } }),
  photoBlob: (id, photoId) => request('GET', `${d(id)}/photos/${photoId}`, { docId: id, as: 'blob' }),
  deletePhoto: (id, photoId) => request('DELETE', `${d(id)}/photos/${photoId}`, { docId: id }),
  sign: (id, png, contentHash) =>
    request('POST', `${d(id)}/sign`, {
      docId: id,
      body: png,
      headers: { 'Content-Type': 'image/png', 'X-Content-Hash': contentHash },
    }),
  withdrawSignature: (id) => request('DELETE', `${d(id)}/sign`, { docId: id }),
  signatureBlob: (id, partyId) => request('GET', `${d(id)}/signatures/${partyId}`, { docId: id, as: 'blob' }),
  verify: (id) => request('GET', `${d(id)}/verify`, { docId: id }),
  auditLog: (id) => request('GET', `${d(id)}/audit`, { docId: id }),
  remove: (id) => request('DELETE', d(id), { docId: id }),
};
