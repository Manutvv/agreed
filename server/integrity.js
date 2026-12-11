import { createHash, randomBytes, randomInt } from 'node:crypto';

export const sha256 = (data) => createHash('sha256').update(data).digest('hex');

/** A long random secret, safe to put in a URL. */
export const newSecret = () => randomBytes(32).toString('base64url');

/** A short, readable document code like "K7P2-QX9M" (no 0/O or 1/I mix-ups). */
export function newDocumentId() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const part = () => Array.from({ length: 4 }, () => alphabet[randomInt(alphabet.length)]).join('');
  return `${part()}-${part()}`;
}

/**
 * Turns a value into JSON with object keys sorted, so the same data
 * always gives exactly the same text, and therefore the same fingerprint.
 */
export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

/** A short id for a person in a contract. */
export const newPartyId = () => randomBytes(6).toString('base64url');

/**
 * Everything the parties agree to when they sign: the template and its
 * version, the agreed facts, the extra terms, who everyone is, and the
 * fingerprint of every photo. Signatures are left out, so everyone signs
 * exactly the same thing.
 */
export function contentOf(doc) {
  return {
    id: doc.id,
    type: doc.type,
    templateVersion: doc.templateVersion,
    title: doc.title,
    createdAt: doc.createdAt,
    fields: doc.fields,
    terms: doc.terms,
    parties: doc.parties.map((p) => ({ id: p.id, role: p.role, contact: p.contact, fields: p.fields })),
    photos: doc.photos.map((p) => ({
      sha256: p.sha256,
      capturedAt: p.capturedAt,
      receivedAt: p.receivedAt,
      location: p.location,
      takenBy: p.takenBy,
    })),
  };
}

export const contentHash = (doc) => sha256(canonicalJson(contentOf(doc)));

/** Fingerprint of the content plus every signature: sealed when the document locks. */
export function lockHash(doc) {
  const signatures = doc.parties.map((p) => [p.id, p.signature?.sha256 ?? null]);
  return sha256(canonicalJson({ content: contentOf(doc), signatures }));
}
