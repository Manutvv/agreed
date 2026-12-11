import { h, formatDate, shortHash } from '../ui.js';
import { CONTACT_FIELDS, displayValue } from '../templates.js';
import { templateOf, partyName, roleOf, docTitle } from './common.js';

/**
 * The full contract as people read and sign it: the deal, the extra
 * terms, who everyone is, and the evidence. Used on the Sign and Print pages.
 */
export function renderContract(doc) {
  const t = templateOf(doc);
  const namesByRole = {};
  for (const p of doc.parties) namesByRole[p.role] ??= p.contact.name;
  const summary = t.summary(doc.fields, namesByRole);

  const facts = t.fields.length
    ? h('dl', { class: 'facts' }, t.fields.flatMap((def) => [h('dt', {}, def.label), h('dd', {}, displayValue(def, doc.fields[def.id]))]))
    : null;

  const partyFieldDefs = (p) => (p.role === 'witness' ? [] : t.partyFields);

  return h(
    'article',
    { class: 'contract' },
    h('header', {}, h('h2', {}, docTitle(doc)), h('p', { class: 'muted small' }, `${t.name} · ${doc.id} · started ${formatDate(doc.createdAt)}`)),
    summary && h('p', { class: 'summary' }, summary),
    facts && h('section', {}, h('h3', {}, 'Agreed details'), facts),
    doc.terms && h('section', {}, h('h3', {}, doc.type === 'blank' ? 'Terms' : 'Extra terms'), h('p', { class: 'terms' }, doc.terms)),
    h(
      'section',
      {},
      h('h3', {}, 'People'),
      doc.parties.map((p) =>
        h(
          'div',
          { class: 'contract-party' },
          h('strong', {}, `${roleOf(doc, p)}: ${partyName(doc, p)}`),
          h(
            'dl',
            { class: 'facts small' },
            [...CONTACT_FIELDS.slice(1), ...partyFieldDefs(p)]
              .filter((def) => def.type === 'checklist' || (p.fields[def.id] ?? p.contact[def.id]))
              .flatMap((def) => [h('dt', {}, def.label), h('dd', {}, displayValue(def, p.fields[def.id] ?? p.contact[def.id]))]),
          ),
          p.signature
            ? h('p', { class: 'signed small' }, `✓ Signed ${formatDate(p.signature.signedAt)}`)
            : h('p', { class: 'muted small' }, 'Not signed yet'),
        ),
      ),
    ),
    h(
      'section',
      {},
      h('h3', {}, `Evidence: ${doc.photos.length} photo${doc.photos.length === 1 ? '' : 's'}`),
      doc.photos.length > 0 &&
        h(
          'ol',
          { class: 'small evidence' },
          doc.photos.map((ph) =>
            h(
              'li',
              {},
              `${formatDate(ph.capturedAt, { seconds: true })}${ph.location ? ` · ${ph.location.lat.toFixed(4)}, ${ph.location.lng.toFixed(4)}` : ''} · `,
              h('span', { class: 'mono' }, shortHash(ph.sha256)),
            ),
          ),
        ),
    ),
    h('footer', { class: 'muted small' }, 'Fingerprint of this content: ', h('span', { class: 'mono break' }, doc.contentHash)),
  );
}
