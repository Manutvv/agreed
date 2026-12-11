import { api } from '../api.js';
import { h, render, navigate, toast, loading, pageHeader } from '../ui.js';
import { CONTACT_FIELDS, WITNESS_ROLE } from '../templates.js';
import { loadOrError, templateOf, myParty, readOnlyNote, roleOf } from './common.js';
import { fieldInput, readFields } from './fields.js';

/** The agreed facts (price, dates…) plus extra terms. Anyone in the contract can edit until signing. */
export async function contractView(id) {
  render(loading());
  const doc = await loadOrError(id);
  if (!doc) return;
  const t = templateOf(doc);
  const readOnly = doc.status !== 'draft';

  const title = h('input', { type: 'text', name: 'title', value: doc.title, readOnly, maxLength: 120, placeholder: t.name, required: doc.type === 'blank' });
  const terms = h('textarea', {
    name: 'terms',
    rows: doc.type === 'blank' ? 10 : 4,
    value: doc.terms,
    readOnly,
    required: doc.type === 'blank',
    placeholder: doc.type === 'blank' ? 'Write what you agree on, in plain words.' : 'Anything else you agree on (optional)',
  });

  const form = h(
    'form',
    {
      class: 'stack',
      onsubmit: async (e) => {
        e.preventDefault();
        try {
          await api.saveContract(id, { title: title.value, fields: readFields(t.fields, form), terms: terms.value });
          toast('Saved. Everyone in the contract sees the change.');
          navigate(`/d/${id}`);
        } catch (err) {
          toast(err.message);
        }
      },
    },
    h('label', { class: 'field' }, h('span', {}, 'Title', doc.type === 'blank' && h('span', { class: 'req' }, ' *')), title),
    t.fields.map((def) => fieldInput(def, doc.fields[def.id], { readOnly })),
    h('label', { class: 'field' }, h('span', {}, doc.type === 'blank' ? 'Terms' : 'Extra terms', doc.type === 'blank' && h('span', { class: 'req' }, ' *')), terms),
    !readOnly && h('button', { class: 'primary big', type: 'submit' }, 'Save'),
  );

  render(
    pageHeader('The agreement', `#/d/${id}`),
    readOnlyNote(doc),
    !readOnly && h('p', { class: 'muted small' }, 'Everyone in the contract can edit this until signing starts. Every change is recorded in the activity log.'),
    form,
  );
}

/** Your own details. Nobody else can change them. */
export async function myPartView(id) {
  render(loading());
  const doc = await loadOrError(id);
  if (!doc) return;
  const t = templateOf(doc);
  const me = myParty(doc);
  const readOnly = doc.status !== 'draft';
  const partyFields = me.role === WITNESS_ROLE.id ? [] : t.partyFields;

  const form = h(
    'form',
    {
      class: 'stack',
      onsubmit: async (e) => {
        e.preventDefault();
        try {
          await api.saveMine(id, { contact: readFields(CONTACT_FIELDS, form), fields: readFields(partyFields, form), done: true });
          toast('Saved');
          navigate(`/d/${id}`);
        } catch (err) {
          toast(err.message);
        }
      },
    },
    h('p', {}, `You are the `, h('strong', {}, roleOf(doc, me).toLowerCase()), ' in this contract.'),
    CONTACT_FIELDS.map((def) => fieldInput(def, me.contact[def.id], { readOnly })),
    partyFields.map((def) => fieldInput(def, me.fields[def.id], { readOnly })),
    !readOnly && h('button', { class: 'primary big', type: 'submit' }, 'Save'),
  );

  render(pageHeader('Your part', `#/d/${id}`), readOnlyNote(doc), form);
}
