import { api } from '../api.js';
import { h, render, loading, pageHeader, formatDate, errorBox } from '../ui.js';
import { loadOrError, partyName } from './common.js';
import { renderContract } from './contract-text.js';
import { signatureImages } from './sign.js';

/** Who opened, changed or signed what, and when. */
export async function logView(id) {
  render(loading());
  const doc = await loadOrError(id);
  if (!doc) return;
  let entries;
  try {
    entries = await api.auditLog(id);
  } catch (err) {
    render(pageHeader('Activity log', `#/d/${id}`), errorBox(err));
    return;
  }
  const who = (partyId) => {
    if (partyId == null) return 'System:';
    if (partyId === doc.myPartyId) return 'You';
    const p = doc.parties.find((x) => x.id === partyId);
    return p ? partyName(doc, p) : 'A removed person';
  };

  render(
    pageHeader('Activity log', `#/d/${id}`),
    h('p', { class: 'muted small' }, 'Every time someone opens, changes or checks this contract, it is recorded here. Everyone in the contract sees the same log.'),
    h(
      'ol',
      { class: 'log' },
      entries
        .slice()
        .reverse()
        .map((e) => h('li', {}, h('span', { class: 'muted small' }, formatDate(e.at, { seconds: true })), h('span', {}, `${who(e.partyId)} ${e.action}`))),
    ),
  );
}

/** A clean page to print or save as PDF (the browser's print dialog can "Save as PDF"). */
export async function printView(id) {
  render(loading());
  const doc = await loadOrError(id);
  if (!doc) return;
  render(
    h('div', { class: 'no-print stack' }, pageHeader('Print or save as PDF', `#/d/${id}`), h('button', { class: 'primary', onclick: () => window.print() }, 'Print / Save as PDF')),
    doc.status !== 'locked' && h('p', { class: 'card note' }, 'Draft: not signed by everyone yet.'),
    renderContract(doc),
    await signatureImages(doc),
    doc.lockHash && h('p', { class: 'small muted' }, 'Locked fingerprint: ', h('span', { class: 'mono break' }, doc.lockHash)),
  );
}
