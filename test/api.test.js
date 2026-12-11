import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readdirSync, appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

import { createApp } from '../server/app.js';

let server, base, dataDir;

before(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'agreed-test-'));
  const { app } = createApp({ dataDir });
  await new Promise((resolve) => (server = app.listen(0, resolve)));
  base = `http://127.0.0.1:${server.address().port}/api`;
});

after(() => {
  server.close();
  rmSync(dataDir, { recursive: true, force: true });
});

const sha = (buf) => createHash('sha256').update(buf).digest('hex');
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 9, 9]);

async function call(method, path, { token, json, body, headers = {} } = {}) {
  const h = { ...headers };
  if (token) h.Authorization = `Bearer ${token}`;
  if (json) {
    h['Content-Type'] = 'application/json';
    body = JSON.stringify(json);
  }
  const res = await fetch(base + path, { method, headers: h, body });
  const data = res.status === 204 ? null : await res.json();
  return { status: res.status, data };
}

/** Creator starts a contract and invites people; each invitee joins. */
async function contract(type, creatorRole, invitees) {
  const c = (await call('POST', '/documents', { json: { type, role: creatorRole } })).data;
  const people = { creator: c.token };
  for (const [key, role] of Object.entries(invitees)) {
    const inv = (await call('POST', `/documents/${c.id}/parties`, { token: c.token, json: { role, name: key } })).data;
    const secret = inv.joinUrl.split('/').pop();
    people[key] = (await call('POST', `/documents/${c.id}/join`, { json: { partyId: inv.partyId, secret } })).data.token;
  }
  return { id: c.id, ...people };
}

const get = (doc, token) => call('GET', `/documents/${doc.id}`, { token }).then((r) => r.data);
const photo = (doc, token) =>
  call('POST', `/documents/${doc.id}/photos`, {
    token,
    body: JPEG,
    headers: { 'Content-Type': 'image/jpeg', 'X-Sha256': sha(JPEG), 'X-Lat': '60.17', 'X-Lng': '24.94', 'X-Accuracy': '5' },
  });
const finishMyPart = (doc, token, name, fields = {}) =>
  call('PUT', `/documents/${doc.id}/me`, { token, json: { contact: { name }, fields, done: true } });
const sign = (doc, token, contentHash) =>
  call('POST', `/documents/${doc.id}/sign`, {
    token,
    body: PNG,
    headers: { 'Content-Type': 'image/png', 'X-Content-Hash': contentHash },
  });

/** A complete sale between Seller and Buyer, ready to sign. */
async function readySale() {
  const doc = await contract('sale', 'seller', { buyer: 'buyer' });
  await call('PUT', `/documents/${doc.id}`, {
    token: doc.creator,
    json: { fields: { item: 'Bike', price: '150,50', handover: '2026-12-01', condition: 'Good' } },
  });
  await photo(doc, doc.creator);
  await finishMyPart(doc, doc.creator, 'Aino');
  await finishMyPart(doc, doc.buyer, 'Mikko');
  return doc;
}

test('unknown contract types and roles are refused', async () => {
  assert.equal((await call('POST', '/documents', { json: { type: 'nope', role: 'x' } })).status, 400);
  assert.equal((await call('POST', '/documents', { json: { type: 'sale', role: 'driver' } })).status, 400);
});

test('a contract can only be opened with a valid key', async () => {
  const doc = await contract('sale', 'seller', { buyer: 'buyer' });
  assert.equal((await call('GET', `/documents/${doc.id}`)).status, 404);
  assert.equal((await call('GET', `/documents/${doc.id}`, { token: 'wrong' })).status, 404);
  const other = await contract('loan', 'lender', {});
  assert.equal((await call('GET', `/documents/${other.id}`, { token: doc.buyer })).status, 404);
});

test('an invite link works only once', async () => {
  const c = (await call('POST', '/documents', { json: { type: 'loan', role: 'lender' } })).data;
  const inv = (await call('POST', `/documents/${c.id}/parties`, { token: c.token, json: { role: 'borrower' } })).data;
  const secret = inv.joinUrl.split('/').pop();
  assert.equal((await call('POST', `/documents/${c.id}/join`, { json: { partyId: inv.partyId, secret: 'guess' } })).status, 404);
  assert.equal((await call('POST', `/documents/${c.id}/join`, { json: { partyId: inv.partyId, secret } })).status, 201);
  assert.notEqual((await call('POST', `/documents/${c.id}/join`, { json: { partyId: inv.partyId, secret } })).status, 201);
});

test('fields are cleaned: unknown fields dropped, money parsed', async () => {
  const doc = await contract('sale', 'seller', {});
  const res = await call('PUT', `/documents/${doc.id}`, {
    token: doc.creator,
    json: { fields: { price: '1 200,5', handover: 'tomorrow', hacker: 'x' } },
  });
  assert.equal(res.data.fields.price, '');
  assert.equal(res.data.fields.handover, '');
  assert.equal('hacker' in res.data.fields, false);
  const ok = await call('PUT', `/documents/${doc.id}`, { token: doc.creator, json: { fields: { price: '1200,5' } } });
  assert.equal(ok.data.fields.price, 1200.5);
});

test('the missing list explains what blocks signing', async () => {
  const doc = await contract('sale', 'seller', { buyer: 'buyer' });
  const { missing, readyToSign } = await get(doc, doc.creator);
  assert.equal(readyToSign, false);
  assert.ok(missing.includes('Contract: fill in “Price”'));
  assert.ok(missing.includes('Add at least 1 photo'));
  assert.ok(missing.some((m) => m.endsWith('hasn’t finished their part')));
});

test('a contract needs someone besides the creator', async () => {
  const doc = await contract('loan', 'lender', {});
  const { missing } = await get(doc, doc.creator);
  assert.ok(missing.includes('Invite at least one other person'));
});

test('each person edits only their own part', async () => {
  const doc = await contract('crash', 'driver', { mikko: 'driver' });
  await call('PUT', `/documents/${doc.id}/me`, {
    token: doc.mikko,
    json: { contact: { name: 'Mikko' }, fields: { plate: 'xyz-789', circumstances: [13, 99, 'x'] } },
  });
  const d = await get(doc, doc.creator);
  const [creator, mikko] = d.parties;
  assert.equal(creator.contact.name, undefined);
  assert.equal(mikko.contact.name, 'Mikko');
  assert.equal(mikko.fields.plate, 'XYZ-789');
  assert.deepEqual(mikko.fields.circumstances, [13]);
});

test('signing is refused until the contract is complete', async () => {
  const doc = await contract('sale', 'seller', { buyer: 'buyer' });
  const d = await get(doc, doc.creator);
  assert.equal((await sign(doc, doc.creator, d.contentHash)).status, 409);
});

test('everyone signing locks the contract, and nothing can change after', async () => {
  const doc = await readySale();
  const d = await get(doc, doc.creator);
  assert.equal(d.readyToSign, true, d.missing.join(', '));

  assert.equal((await sign(doc, doc.creator, 'outdated')).status, 409);
  assert.equal((await sign(doc, doc.creator, d.contentHash)).data.status, 'signing');
  // Once signing starts, nobody can edit, so nobody can change the price behind your back.
  const edit = await call('PUT', `/documents/${doc.id}`, { token: doc.buyer, json: { fields: { price: 1 } } });
  assert.equal(edit.status, 409);

  const locked = (await sign(doc, doc.buyer, d.contentHash)).data;
  assert.equal(locked.status, 'locked');
  assert.equal((await call('DELETE', `/documents/${doc.id}/sign`, { token: doc.creator })).status, 409);
  assert.equal((await call('DELETE', `/documents/${doc.id}`, { token: doc.creator })).status, 409);
  assert.equal((await call('GET', `/documents/${doc.id}/verify`, { token: doc.buyer })).data.ok, true);
});

test('three parties and a witness: locks only when all four have signed', async () => {
  const doc = await contract('blank', 'party', { b: 'party', c: 'party', w: 'witness' });
  await call('PUT', `/documents/${doc.id}`, { token: doc.creator, json: { title: 'Shared car', terms: 'We share the car.' } });
  for (const [key, name] of [['creator', 'A'], ['b', 'B'], ['c', 'C'], ['w', 'Witness W']]) await finishMyPart(doc, doc[key], name);
  const d = await get(doc, doc.creator);
  assert.equal(d.readyToSign, true, d.missing.join(', '));
  for (const key of ['creator', 'b', 'c']) assert.equal((await sign(doc, doc[key], d.contentHash)).data.status, 'signing');
  assert.equal((await sign(doc, doc.w, d.contentHash)).data.status, 'locked');
});

test('only the creator can remove people', async () => {
  const doc = await contract('blank', 'party', { b: 'party', c: 'party' });
  const d = await get(doc, doc.creator);
  const c = d.parties[2];
  assert.equal((await call('DELETE', `/documents/${doc.id}/parties/${c.id}`, { token: doc.b })).status, 403);
  assert.equal((await call('DELETE', `/documents/${doc.id}/parties/${c.id}`, { token: doc.creator })).data.parties.length, 2);
  assert.equal((await call('GET', `/documents/${doc.id}`, { token: doc.c })).status, 404); // their key no longer works
});

test('photos must be JPEGs, arrive undamaged, and only the taker can delete them', async () => {
  const doc = await contract('sale', 'seller', { buyer: 'buyer' });
  const bad = await call('POST', `/documents/${doc.id}/photos`, {
    token: doc.creator, body: JPEG, headers: { 'Content-Type': 'image/jpeg', 'X-Sha256': 'f'.repeat(64) },
  });
  assert.equal(bad.status, 400);
  const ok = await photo(doc, doc.creator);
  const id = ok.data.photos[0].id;
  assert.equal((await call('DELETE', `/documents/${doc.id}/photos/${id}`, { token: doc.buyer })).status, 403);
  assert.equal((await call('DELETE', `/documents/${doc.id}/photos/${id}`, { token: doc.creator })).status, 200);
});

test('the integrity check catches a photo changed on the server', async () => {
  const doc = await readySale();
  const d = await get(doc, doc.creator);
  await sign(doc, doc.creator, d.contentHash);
  await sign(doc, doc.buyer, d.contentHash);
  const dir = join(dataDir, 'files', doc.id);
  appendFileSync(join(dir, readdirSync(dir).find((f) => f.startsWith('photo-'))), 'x');
  const { data } = await call('GET', `/documents/${doc.id}/verify`, { token: doc.creator });
  assert.equal(data.ok, false);
  assert.match(data.problems[0], /Photo 1 has been changed/);
});

test('changes are recorded in the activity log with what changed', async () => {
  const doc = await contract('loan', 'lender', {});
  await call('PUT', `/documents/${doc.id}`, { token: doc.creator, json: { fields: { amount: 500 } } });
  const { data } = await call('GET', `/documents/${doc.id}/audit`, { token: doc.creator });
  assert.deepEqual(
    data.map((e) => e.action),
    ['created the contract (Loan between people)', 'changed Amount'],
  );
});
