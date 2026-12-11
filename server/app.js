import express from 'express';
import QRCode from 'qrcode';
import { mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { openDatabase } from './db.js';
import { contentHash, lockHash, newDocumentId, newPartyId, newSecret, sha256 } from './integrity.js';
import { TEMPLATES, CONTACT_FIELDS, WITNESS_ROLE, cleanFields, missingFields, roleLabel } from '../public/js/templates.js';

const PUBLIC_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');

/** An error that becomes an HTTP response with a message for the user. */
class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const now = () => new Date().toISOString();

export function createApp({ dataDir }) {
  const db = openDatabase(dataDir);
  const filesDir = (docId) => join(dataDir, 'files', docId);
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 'loopback'); // correct https:// links behind a local reverse proxy

  // ---------------------------------------------------------------- security
  app.use((req, res, next) => {
    res.set({
      'Content-Security-Policy':
        "default-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; " +
        "style-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer', // never leak contract links to other sites
      'Permissions-Policy': 'camera=(self), geolocation=(self), microphone=()',
    });
    next();
  });

  // ------------------------------------------------------------ data helpers
  const audit = (docId, partyId, action) =>
    db.prepare('INSERT INTO audit (document_id, party_id, action, at) VALUES (?, ?, ?, ?)').run(docId, partyId, action, now());

  function loadDocument(id) {
    const row = db.prepare('SELECT * FROM documents WHERE id = ?').get(id);
    if (!row) return null;
    const parties = db
      .prepare('SELECT * FROM parties WHERE document_id = ? ORDER BY position')
      .all(id)
      .map((p) => ({
        id: p.id,
        role: p.role,
        inviteName: p.invite_name,
        joined: Boolean(p.token_hash),
        contact: JSON.parse(p.contact),
        fields: JSON.parse(p.fields),
        done: Boolean(p.done),
        signature: p.signed_at
          ? { sha256: p.signature_sha256, signedAt: p.signed_at, signedContent: p.signed_content, file: p.signature_file }
          : null,
      }));
    const photos = db
      .prepare('SELECT * FROM photos WHERE document_id = ? ORDER BY id')
      .all(id)
      .map((p) => ({
        id: p.id,
        takenBy: p.taken_by,
        fileName: p.file_name,
        sha256: p.sha256,
        capturedAt: p.captured_at,
        receivedAt: p.received_at,
        location: p.lat == null ? null : { lat: p.lat, lng: p.lng, accuracy: p.accuracy },
      }));
    return {
      id: row.id,
      type: row.type,
      templateVersion: row.template_version,
      title: row.title,
      fields: JSON.parse(row.fields),
      terms: row.terms,
      createdAt: row.created_at,
      createdBy: row.created_by,
      lockedAt: row.locked_at,
      lockHash: row.lock_hash,
      parties,
      photos,
    };
  }

  const templateOf = (doc) => TEMPLATES[doc.type];
  const displayName = (doc, p) => p.contact.name || p.inviteName || roleLabel(templateOf(doc), p.role);

  function statusOf(doc) {
    if (doc.lockHash) return 'locked';
    if (doc.parties.some((p) => p.signature)) return 'signing';
    return 'draft';
  }

  /** What still has to happen before anyone can sign, in plain words. */
  function missingForSigning(doc) {
    const t = templateOf(doc);
    const missing = [];
    for (const label of missingFields(t.fields, doc.fields)) missing.push(`Contract: fill in “${label}”`);
    if (doc.type === 'blank' && !doc.terms.trim()) missing.push('Contract: write the terms');
    if (doc.type === 'blank' && !doc.title.trim()) missing.push('Contract: give it a title');
    const principals = doc.parties.filter((p) => p.role !== WITNESS_ROLE.id);
    if (principals.length < 2) missing.push('Invite at least one other person');
    for (const p of doc.parties) {
      const name = displayName(doc, p);
      if (!p.joined) missing.push(`${name} hasn’t joined yet`);
      else if (!p.done || missingFields([...CONTACT_FIELDS, ...partyFieldsFor(t, p)], { ...p.contact, ...p.fields }).length) {
        missing.push(`${name} hasn’t finished their part`);
      }
    }
    if (doc.photos.length < t.minPhotos) missing.push(`Add at least ${t.minPhotos} photo${t.minPhotos > 1 ? 's' : ''}`);
    return missing;
  }

  // Witnesses only give their contact details, not e.g. a license plate.
  const partyFieldsFor = (template, party) => (party.role === WITNESS_ROLE.id ? [] : template.partyFields);

  /** The document as the browser sees it. Secrets and file names stay on the server. */
  function present(doc, myPartyId) {
    const missing = missingForSigning(doc);
    return {
      id: doc.id,
      type: doc.type,
      title: doc.title,
      fields: doc.fields,
      terms: doc.terms,
      createdAt: doc.createdAt,
      createdBy: doc.createdBy,
      myPartyId,
      status: statusOf(doc),
      missing,
      readyToSign: missing.length === 0,
      contentHash: contentHash(doc),
      lockedAt: doc.lockedAt,
      lockHash: doc.lockHash,
      parties: doc.parties.map((p) => ({
        ...p,
        signature: p.signature && { sha256: p.signature.sha256, signedAt: p.signature.signedAt },
      })),
      photos: doc.photos.map(({ fileName, ...p }) => p),
    };
  }

  function requireDraft(doc) {
    const status = statusOf(doc);
    if (status === 'locked') throw new HttpError(409, 'This contract is signed and locked. It can no longer be changed.');
    if (status === 'signing') {
      throw new HttpError(409, 'Signing has started, so nothing can change. Withdraw the signatures first if something must change.');
    }
  }

  /**
   * Checks the access key ("Authorization: Bearer <key>"). A wrong key and a
   * missing document give the same answer, so nobody can find out which
   * document codes exist by guessing.
   */
  function auth(req, res, next) {
    const token = (req.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
    const row = token
      ? db.prepare('SELECT id FROM parties WHERE document_id = ? AND token_hash = ?').get(req.params.id, sha256(token))
      : null;
    if (!row) throw new HttpError(404, 'Contract not found, or you don’t have access to it.');
    req.partyId = row.id;
    req.doc = loadDocument(req.params.id);
    req.me = req.doc.parties.find((p) => p.id === row.id);
    next();
  }

  const respond = (res, req, status = 200) => res.status(status).json(present(loadDocument(req.doc.id), req.partyId));

  async function inviteFor(req, partyId) {
    const secret = newSecret();
    db.prepare('UPDATE parties SET invite_hash = ? WHERE id = ?').run(sha256(secret), partyId);
    // The secret goes after "#": browsers never send that part to any server.
    const joinUrl = `${req.protocol}://${req.get('host')}/#/join/${req.doc.id}/${partyId}/${secret}`;
    const qrSvg = await QRCode.toString(joinUrl, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
    return { partyId, joinUrl, qrSvg };
  }

  // ------------------------------------------------------------------ routes
  const api = express.Router();
  api.use(express.json({ limit: '100kb' }));

  // Start a new contract. The creator picks their own role.
  api.post('/documents', (req, res) => {
    const { type, role } = req.body ?? {};
    const template = TEMPLATES[type];
    if (!template) throw new HttpError(400, 'Unknown contract type.');
    if (!template.roles.some((r) => r.id === role)) throw new HttpError(400, 'Unknown role for this contract type.');
    const id = newDocumentId();
    const partyId = newPartyId();
    const token = newSecret();
    db.prepare(
      'INSERT INTO documents (id, type, template_version, created_at, created_by) VALUES (?, ?, ?, ?, ?)',
    ).run(id, type, template.version, now(), partyId);
    db.prepare(
      'INSERT INTO parties (id, document_id, position, role, token_hash, joined_at) VALUES (?, ?, 0, ?, ?, ?)',
    ).run(partyId, id, role, sha256(token), now());
    audit(id, partyId, `created the contract (${template.name})`);
    res.status(201).json({ id, partyId, token });
  });

  api.get('/documents/:id', auth, (req, res) => {
    if (req.query.view) audit(req.doc.id, req.partyId, 'opened the contract');
    res.json(present(req.doc, req.partyId));
  });

  // The shared facts: anyone in the contract can edit them until signing starts.
  // Every change is logged with the names of the changed fields.
  api.put('/documents/:id', auth, (req, res) => {
    requireDraft(req.doc);
    const t = templateOf(req.doc);
    const body = req.body ?? {};
    const fields = { ...req.doc.fields, ...cleanFields(t.fields, body.fields ?? {}) };
    const title = body.title !== undefined ? String(body.title).trim().slice(0, 120) : req.doc.title;
    const terms = body.terms !== undefined ? String(body.terms).slice(0, 20000) : req.doc.terms;

    const changed = t.fields.filter((f) => JSON.stringify(fields[f.id]) !== JSON.stringify(req.doc.fields[f.id])).map((f) => f.label);
    if (title !== req.doc.title) changed.push('title');
    if (terms !== req.doc.terms) changed.push('extra terms');
    db.prepare('UPDATE documents SET fields = ?, title = ?, terms = ? WHERE id = ?').run(JSON.stringify(fields), title, terms, req.doc.id);
    if (changed.length) audit(req.doc.id, req.partyId, `changed ${changed.join(', ')}`);
    respond(res, req);
  });

  // Your own part: contact details and template fields like a license plate.
  // Nobody can edit anyone else's part.
  api.put('/documents/:id/me', auth, (req, res) => {
    requireDraft(req.doc);
    const t = templateOf(req.doc);
    const body = req.body ?? {};
    const contact = { ...req.me.contact, ...cleanFields(CONTACT_FIELDS, body.contact ?? {}) };
    const fields = { ...req.me.fields, ...cleanFields(partyFieldsFor(t, req.me), body.fields ?? {}) };
    const done = body.done !== undefined ? Boolean(body.done) : req.me.done;
    db.prepare('UPDATE parties SET contact = ?, fields = ?, done = ? WHERE id = ?').run(
      JSON.stringify(contact),
      JSON.stringify(fields),
      done ? 1 : 0,
      req.partyId,
    );
    audit(req.doc.id, req.partyId, 'updated their own details');
    respond(res, req);
  });

  // Invite another person. Returns a one-time link + QR code.
  api.post('/documents/:id/parties', auth, async (req, res) => {
    requireDraft(req.doc);
    const t = templateOf(req.doc);
    const { role, name } = req.body ?? {};
    if (role !== WITNESS_ROLE.id && !t.roles.some((r) => r.id === role)) throw new HttpError(400, 'Unknown role.');
    if (req.doc.parties.length >= 20) throw new HttpError(400, 'A contract can have at most 20 people.');
    const partyId = newPartyId();
    const { next } = db.prepare('SELECT MAX(position) + 1 AS next FROM parties WHERE document_id = ?').get(req.doc.id);
    db.prepare('INSERT INTO parties (id, document_id, position, role, invite_name) VALUES (?, ?, ?, ?, ?)').run(
      partyId,
      req.doc.id,
      next,
      role,
      String(name ?? '').trim().slice(0, 80),
    );
    audit(req.doc.id, req.partyId, `invited ${String(name ?? '').trim() || 'someone'} as ${roleLabel(t, role)}`);
    res.status(201).json(await inviteFor(req, partyId));
  });

  // A fresh link for someone who hasn't joined yet (old links stop working).
  api.post('/documents/:id/parties/:partyId/invite', auth, async (req, res) => {
    requireDraft(req.doc);
    const party = req.doc.parties.find((p) => p.id === req.params.partyId);
    if (!party) throw new HttpError(404, 'Person not found.');
    if (party.joined) throw new HttpError(409, 'They have already joined.');
    res.json(await inviteFor(req, party.id));
  });

  // Remove someone (or cancel an invite). Only the creator can, and never themselves.
  api.delete('/documents/:id/parties/:partyId', auth, (req, res) => {
    requireDraft(req.doc);
    if (req.partyId !== req.doc.createdBy) throw new HttpError(403, 'Only the person who started the contract can remove people.');
    const party = req.doc.parties.find((p) => p.id === req.params.partyId);
    if (!party) throw new HttpError(404, 'Person not found.');
    if (party.id === req.doc.createdBy) throw new HttpError(400, 'You can’t remove yourself.');
    db.prepare('DELETE FROM parties WHERE id = ?').run(party.id);
    audit(req.doc.id, req.partyId, `removed ${displayName(req.doc, party)}`);
    respond(res, req);
  });

  // Join with the secret from the invite link.
  api.post('/documents/:id/join', (req, res) => {
    const { partyId, secret } = req.body ?? {};
    const row = db.prepare('SELECT * FROM parties WHERE id = ? AND document_id = ?').get(String(partyId), req.params.id);
    if (!row || !row.invite_hash || typeof secret !== 'string' || sha256(secret) !== row.invite_hash) {
      throw new HttpError(404, 'This invite link is not valid. Ask for a new QR code.');
    }
    if (row.token_hash) throw new HttpError(409, 'Someone has already used this invite.');
    const doc = loadDocument(req.params.id);
    if (doc.lockHash) throw new HttpError(409, 'This contract is already locked.');
    const token = newSecret();
    db.prepare('UPDATE parties SET token_hash = ?, invite_hash = NULL, joined_at = ? WHERE id = ?').run(sha256(token), now(), row.id);
    audit(doc.id, row.id, 'joined the contract');
    res.status(201).json({ id: doc.id, partyId: row.id, token });
  });

  // ------------------------------------------------------------------ photos
  // Taken with the in-page camera. The browser sends the fingerprint it
  // computed; if the server receives different bytes, the photo is refused.
  api.post('/documents/:id/photos', auth, express.raw({ type: 'image/jpeg', limit: '15mb' }), (req, res) => {
    requireDraft(req.doc);
    const bytes = req.body;
    if (!Buffer.isBuffer(bytes) || bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
      throw new HttpError(400, 'That is not a JPEG photo.');
    }
    const hash = sha256(bytes);
    const claimed = req.get('x-sha256');
    if (claimed && claimed !== hash) throw new HttpError(400, 'The photo was damaged on the way. Please try again.');

    const capturedAt = new Date(req.get('x-captured-at') ?? '');
    const num = (h) => (req.get(h) == null || req.get(h) === '' ? null : Number(req.get(h)));
    const [lat, lng, accuracy] = [num('x-lat'), num('x-lng'), num('x-accuracy')];
    const hasLocation = [lat, lng, accuracy].every(Number.isFinite);

    const fileName = `photo-${Date.now()}-${hash.slice(0, 8)}.jpg`;
    mkdirSync(filesDir(req.doc.id), { recursive: true });
    writeFileSync(join(filesDir(req.doc.id), fileName), bytes);
    db.prepare(
      `INSERT INTO photos (document_id, taken_by, file_name, sha256, captured_at, received_at, lat, lng, accuracy)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      req.doc.id,
      req.partyId,
      fileName,
      hash,
      Number.isNaN(capturedAt.getTime()) ? now() : capturedAt.toISOString(),
      now(),
      hasLocation ? lat : null,
      hasLocation ? lng : null,
      hasLocation ? accuracy : null,
    );
    audit(req.doc.id, req.partyId, 'added a photo');
    respond(res, req, 201);
  });

  const findPhoto = (doc, photoId) => {
    const photo = doc.photos.find((p) => p.id === Number(photoId));
    if (!photo) throw new HttpError(404, 'Photo not found.');
    return photo;
  };

  // Photos are only sent to people in the contract, and never cached.
  api.get('/documents/:id/photos/:photoId', auth, (req, res) => {
    const photo = findPhoto(req.doc, req.params.photoId);
    audit(req.doc.id, req.partyId, `viewed photo ${req.doc.photos.indexOf(photo) + 1}`);
    res.set({ 'Cache-Control': 'no-store', 'Content-Type': 'image/jpeg' });
    res.send(readFileSync(join(filesDir(req.doc.id), photo.fileName)));
  });

  api.delete('/documents/:id/photos/:photoId', auth, (req, res) => {
    requireDraft(req.doc);
    const photo = findPhoto(req.doc, req.params.photoId);
    if (photo.takenBy !== req.partyId) throw new HttpError(403, 'You can only delete photos you took yourself.');
    db.prepare('DELETE FROM photos WHERE id = ?').run(photo.id);
    rmSync(join(filesDir(req.doc.id), photo.fileName), { force: true });
    audit(req.doc.id, req.partyId, 'deleted a photo');
    respond(res, req);
  });

  // ----------------------------------------------------------------- signing
  // Your signature is tied to the exact content you saw (its fingerprint).
  // When everyone has signed the same content, the contract locks for good.
  api.post('/documents/:id/sign', auth, express.raw({ type: 'image/png', limit: '2mb' }), (req, res) => {
    const doc = req.doc;
    if (doc.lockHash) throw new HttpError(409, 'This contract is already locked.');
    if (missingForSigning(doc).length) throw new HttpError(409, 'The contract is not complete yet.');
    if (req.me.signature) throw new HttpError(409, 'You have already signed.');
    const current = contentHash(doc);
    if (req.get('x-content-hash') !== current) {
      throw new HttpError(409, 'The contract changed while you were reading it. Please check it again before signing.');
    }
    const png = req.body;
    if (!Buffer.isBuffer(png) || png.length < 8 || png.readUInt32BE(0) !== 0x89504e47) {
      throw new HttpError(400, 'That is not a signature image.');
    }
    const fileName = `signature-${req.partyId}.png`;
    mkdirSync(filesDir(doc.id), { recursive: true });
    writeFileSync(join(filesDir(doc.id), fileName), png);
    db.prepare(
      'UPDATE parties SET signature_file = ?, signature_sha256 = ?, signed_content = ?, signed_at = ? WHERE id = ?',
    ).run(fileName, sha256(png), current, now(), req.partyId);
    audit(doc.id, req.partyId, 'signed');

    const updated = loadDocument(doc.id);
    if (updated.parties.every((p) => p.signature?.signedContent === current)) {
      db.prepare('UPDATE documents SET locked_at = ?, lock_hash = ? WHERE id = ?').run(now(), lockHash(updated), doc.id);
      audit(doc.id, null, 'contract locked: everyone has signed');
    }
    respond(res, req);
  });

  api.delete('/documents/:id/sign', auth, (req, res) => {
    if (req.doc.lockHash) throw new HttpError(409, 'This contract is locked. Signatures can no longer be withdrawn.');
    const sig = req.me.signature;
    if (!sig) throw new HttpError(409, 'You have not signed.');
    rmSync(join(filesDir(req.doc.id), sig.file), { force: true });
    db.prepare(
      'UPDATE parties SET signature_file = NULL, signature_sha256 = NULL, signed_content = NULL, signed_at = NULL WHERE id = ?',
    ).run(req.partyId);
    audit(req.doc.id, req.partyId, 'withdrew their signature');
    respond(res, req);
  });

  api.get('/documents/:id/signatures/:partyId', auth, (req, res) => {
    const sig = req.doc.parties.find((p) => p.id === req.params.partyId)?.signature;
    if (!sig) throw new HttpError(404, 'No signature.');
    res.set({ 'Cache-Control': 'no-store', 'Content-Type': 'image/png' });
    res.send(readFileSync(join(filesDir(req.doc.id), sig.file)));
  });

  // Recompute every fingerprint and compare with what was recorded.
  api.get('/documents/:id/verify', auth, (req, res) => {
    const doc = req.doc;
    const problems = [];
    doc.photos.forEach((photo, i) => {
      const path = join(filesDir(doc.id), photo.fileName);
      if (!existsSync(path)) problems.push(`Photo ${i + 1} is missing.`);
      else if (sha256(readFileSync(path)) !== photo.sha256) problems.push(`Photo ${i + 1} has been changed after it was taken.`);
    });
    const current = contentHash(doc);
    for (const p of doc.parties) {
      if (!p.signature) continue;
      const who = p.id === req.partyId ? 'your' : `${displayName(doc, p)}’s`;
      const path = join(filesDir(doc.id), p.signature.file);
      if (!existsSync(path) || sha256(readFileSync(path)) !== p.signature.sha256) problems.push(`The signature (${who}) has been changed.`);
      if (p.signature.signedContent !== current) problems.push(`The contract changed after ${who} signature.`);
    }
    if (doc.lockHash && lockHash(doc) !== doc.lockHash) problems.push('The contract has been changed after it was locked.');
    audit(doc.id, req.partyId, problems.length ? 'ran the integrity check: PROBLEMS FOUND' : 'ran the integrity check: intact');
    res.json({ ok: problems.length === 0, problems, checkedAt: now() });
  });

  api.get('/documents/:id/audit', auth, (req, res) => {
    res.json(db.prepare('SELECT party_id AS partyId, action, at FROM audit WHERE document_id = ? ORDER BY id').all(req.doc.id));
  });

  // Drafts can be deleted by whoever started them. Signed contracts are evidence and stay.
  api.delete('/documents/:id', auth, (req, res) => {
    if (req.partyId !== req.doc.createdBy) throw new HttpError(403, 'Only the person who started the contract can delete it.');
    if (req.doc.lockHash) throw new HttpError(409, 'Signed contracts can’t be deleted.');
    db.prepare('DELETE FROM documents WHERE id = ?').run(req.doc.id);
    rmSync(filesDir(req.doc.id), { recursive: true, force: true });
    res.status(204).end();
  });

  api.use((req, res) => res.status(404).json({ error: 'Not found' }));

  app.use('/api', api);
  app.use(express.static(PUBLIC_DIR, { index: 'index.html' }));

  app.use((err, req, res, next) => {
    const status = err.status ?? err.statusCode ?? 500;
    if (status >= 500) console.error(err);
    res.status(status).json({ error: status >= 500 ? 'Something went wrong on the server.' : err.message });
  });

  return { app, db };
}
