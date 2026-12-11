import { api, keys } from '../api.js';
import { h, render, navigate, toast, loading, errorBox, formatDate, shortHash, confirmDialog } from '../ui.js';
import { loadOrError, templateOf, myParty, isCreator, partyName, docTitle, statusPill } from './common.js';

/** The hub of a contract: each part, what's still missing, and the lock status. */
export async function documentView(id) {
  render(loading());
  const doc = await loadOrError(id, { view: true });
  if (!doc) return;
  draw(doc);

  // Pick up the other people's changes every few seconds.
  let last = JSON.stringify(doc);
  const timer = setInterval(async () => {
    try {
      const fresh = await api.get(id);
      const json = JSON.stringify(fresh);
      if (json !== last) {
        last = json;
        draw(fresh);
      }
    } catch {
      /* offline for a moment: try again on the next tick */
    }
  }, 5000);
  return () => clearInterval(timer);
}

function draw(doc) {
  const id = doc.id;
  const t = templateOf(doc);
  const me = myParty(doc);
  const locked = doc.status === 'locked';
  const others = doc.parties.filter((p) => p.id !== me.id);
  const contractMissing = doc.missing.filter((m) => m.startsWith('Contract:'));
  const peopleMissing = doc.missing.filter((m) => m !== `${partyName(doc, me)} hasn’t finished their part` && (m.includes('joined') || m.includes('finished') || m.startsWith('Invite')));
  const signedCount = doc.parties.filter((p) => p.signature).length;

  const step = (n, title, subtitle, done, href) =>
    h(
      'a',
      { class: `card step link-card ${done ? 'done' : ''}`, href },
      h('span', { class: 'step-num', 'aria-hidden': 'true' }, done ? '✓' : n),
      h('div', { class: 'grow' }, h('strong', {}, title), h('p', { class: 'muted small' }, subtitle)),
      h('span', { class: 'chevron', 'aria-hidden': 'true' }, '›'),
    );

  let signSubtitle;
  if (locked) signSubtitle = 'Everyone signed. The contract is locked.';
  else if (doc.status === 'signing') signSubtitle = `${signedCount} of ${doc.parties.length} have signed${me.signature ? '' : '. Your turn.'}`;
  else if (doc.readyToSign) signSubtitle = 'Everything is filled in. Read it through and sign.';
  else signSubtitle = 'Possible once everything is filled in';

  render(
    h(
      'div',
      { class: 'page-header' },
      h('a', { href: '#/', class: 'back', 'aria-label': 'Back' }, '←'),
      h('div', { class: 'grow' }, h('h1', {}, docTitle(doc)), h('p', { class: 'muted small' }, `${t.icon} ${t.name} · `, h('span', { class: 'nowrap' }, id))),
      statusPill(doc.status),
    ),
    deviceSwitcher(doc),
    locked && lockedBanner(doc),
    !locked && doc.missing.length > 0 &&
      h('div', { class: 'card note' }, h('strong', {}, 'Before anyone can sign:'), h('ul', { class: 'missing' }, doc.missing.map((m) => h('li', {}, m)))),
    h(
      'div',
      { class: 'stack' },
      step(1, 'The agreement', contractMissing.length ? 'Fill in what was agreed' : t.summary(doc.fields, namesByRole(doc)) || 'Filled in', contractMissing.length === 0, `#/d/${id}/contract`),
      step(
        2,
        `People (${doc.parties.length})`,
        others.length ? others.map((p) => `${partyName(doc, p)}${p.joined ? '' : ' (invited)'}`).join(', ') : 'Invite the other side',
        peopleMissing.length === 0,
        `#/d/${id}/people`,
      ),
      step(3, 'Your part', me.done ? `${me.contact.name}` : 'Your name and contact details', me.done, `#/d/${id}/me`),
      step(
        4,
        `Photos (${doc.photos.length})`,
        t.minPhotos ? `At least ${t.minPhotos} needed. ${t.photoHint}` : t.photoHint,
        doc.photos.length >= Math.max(1, t.minPhotos),
        `#/d/${id}/photos`,
      ),
      step(5, 'Sign', signSubtitle, locked, `#/d/${id}/sign`),
    ),
    h(
      'div',
      { class: 'row wrap footer-actions' },
      h('a', { class: 'button secondary small', href: `#/d/${id}/print` }, 'Print / PDF'),
      h('a', { class: 'button secondary small', href: `#/d/${id}/log` }, 'Activity log'),
      isCreator(doc) && !locked && h('button', { class: 'secondary small', onclick: () => deleteDraft(id) }, 'Delete draft'),
      h('button', { class: 'secondary small', onclick: () => forget(id) }, 'Remove from this device'),
    ),
  );
}

export function namesByRole(doc) {
  const names = {};
  for (const p of doc.parties) names[p.role] ??= p.contact.name;
  return names;
}

/** Shown when this device holds more than one person's key. */
function deviceSwitcher(doc) {
  const tokens = keys.forDoc(doc.id)?.tokens ?? {};
  const held = doc.parties.filter((p) => tokens[p.id]);
  if (held.length < 2) return null;
  return h(
    'div',
    { class: 'card stack' },
    h('span', {}, 'Who is using this device now?'),
    h(
      'div',
      { class: 'row wrap' },
      held.map((p) =>
        h(
          'button',
          {
            class: p.id === doc.myPartyId ? 'primary small' : 'secondary small',
            onclick: () => {
              keys.setActing(doc.id, p.id);
              documentView(doc.id);
            },
          },
          partyName(doc, p),
        ),
      ),
    ),
  );
}

function lockedBanner(doc) {
  const result = h('div');
  const verify = async () => {
    result.replaceChildren(h('p', { class: 'muted' }, 'Checking every fingerprint…'));
    try {
      const v = await api.verify(doc.id);
      result.replaceChildren(
        h(
          'div',
          { class: `verify ${v.ok ? 'ok' : 'bad'}` },
          h('strong', {}, v.ok ? '✓ Contract is intact' : '✗ Contract has been tampered with'),
          h('p', {}, v.ok ? `Every photo (${doc.photos.length}), every signature and the text match the fingerprints recorded when they were made.` : v.problems.join(' ')),
        ),
      );
    } catch (err) {
      result.replaceChildren(errorBox(err));
    }
  };
  return h(
    'div',
    { class: 'card locked-card' },
    h('strong', {}, '🔒 Signed and locked'),
    h('p', { class: 'small' }, `Locked ${formatDate(doc.lockedAt, { seconds: true })}`),
    h('p', { class: 'small mono' }, `Fingerprint: ${shortHash(doc.lockHash)}`),
    h('button', { class: 'secondary', onclick: verify }, 'Check that nothing was changed'),
    result,
  );
}

async function deleteDraft(id) {
  if (!(await confirmDialog('Delete this draft for everyone? All photos and details will be deleted.', 'Delete'))) return;
  try {
    await api.remove(id);
    keys.forget(id);
    toast('Draft deleted');
    navigate('/');
  } catch (err) {
    toast(err.message);
  }
}

async function forget(id) {
  const msg = 'Remove this contract from this device? It stays on the server and the others keep access. You can only get it back with a new invite.';
  if (!(await confirmDialog(msg, 'Remove'))) return;
  keys.forget(id);
  navigate('/');
}
