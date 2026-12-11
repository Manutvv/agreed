import { api } from '../api.js';
import { h, render, errorBox } from '../ui.js';
import { TEMPLATES, roleLabel } from '../templates.js';

export const templateOf = (doc) => TEMPLATES[doc.type];
export const myParty = (doc) => doc.parties.find((p) => p.id === doc.myPartyId);
export const isCreator = (doc) => doc.myPartyId === doc.createdBy;
export const roleOf = (doc, party) => roleLabel(templateOf(doc), party.role);
export const partyName = (doc, party) => party.contact.name || party.inviteName || roleOf(doc, party);
export const docTitle = (doc) => doc.title || templateOf(doc).name;

/** Loads a contract for a view, or shows an error page and returns null. */
export async function loadOrError(id, opts) {
  try {
    return await api.get(id, opts);
  } catch (err) {
    render(errorBox(err), h('a', { class: 'button secondary', href: '#/' }, 'Go to start'));
    return null;
  }
}

export const statusPill = (status) =>
  h('span', { class: `pill ${status}` }, { draft: 'Draft', signing: 'Being signed', locked: 'Signed & locked' }[status]);

/** Shown on edit pages once a contract can no longer change. */
export const readOnlyNote = (doc) =>
  doc.status !== 'draft' &&
  h(
    'p',
    { class: 'card note' },
    doc.status === 'locked'
      ? 'This contract is signed and locked. Nothing can be changed.'
      : 'Signing has started, so nothing can be changed. Withdraw the signatures on the Sign page to edit.',
  );
