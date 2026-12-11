import { api } from '../api.js';
import { h, render, navigate, toast, loading, pageHeader, errorBox, confirmDialog } from '../ui.js';
import { WITNESS_ROLE } from '../templates.js';
import { loadOrError, templateOf, isCreator, partyName, roleOf } from './common.js';

/** Everyone in the contract, and inviting more people. */
export async function peopleView(id) {
  render(loading());
  const doc = await loadOrError(id);
  if (!doc) return;
  const t = templateOf(doc);
  const draft = doc.status === 'draft';

  const status = (p) => {
    if (p.signature) return '✓ signed';
    if (!p.joined) return 'invited, hasn’t joined yet';
    if (!p.done) return 'joined, filling in their part';
    return 'ready';
  };

  const remove = async (p) => {
    const msg = p.joined ? `Remove ${partyName(doc, p)} from the contract? Their key stops working.` : `Cancel the invite for ${partyName(doc, p)}?`;
    if (!(await confirmDialog(msg, 'Remove'))) return;
    try {
      await api.removeParty(id, p.id);
      peopleView(id);
    } catch (err) {
      toast(err.message);
    }
  };

  const roleSelect = h(
    'select',
    { name: 'role' },
    [...t.roles, WITNESS_ROLE].map((r) => h('option', { value: r.id }, r.label)),
  );
  // Suggest the role nobody has yet (e.g. Buyer when there's only a Seller).
  const missingRole = t.roles.find((r) => !doc.parties.some((p) => p.role === r.id));
  if (missingRole) roleSelect.value = missingRole.id;
  const nameInput = h('input', { type: 'text', name: 'name', maxLength: 80, placeholder: 'e.g. Mikko (so you know who it’s for)' });

  const addForm = h(
    'form',
    {
      class: 'card stack',
      onsubmit: async (e) => {
        e.preventDefault();
        try {
          const invite = await api.invite(id, roleSelect.value, nameInput.value);
          try {
            sessionStorage.setItem(`invite:${invite.partyId}`, JSON.stringify(invite));
          } catch {
            /* storage blocked: the invite page will make a fresh link */
          }
          navigate(`/d/${id}/invite/${invite.partyId}`);
        } catch (err) {
          toast(err.message);
        }
      },
    },
    h('h2', {}, 'Invite someone'),
    h('label', { class: 'field' }, h('span', {}, 'As'), roleSelect),
    h('label', { class: 'field' }, h('span', {}, 'Their name (optional)'), nameInput),
    h('button', { class: 'primary', type: 'submit' }, 'Make invite QR code'),
  );

  render(
    pageHeader('People', `#/d/${id}`),
    h(
      'div',
      { class: 'stack' },
      doc.parties.map((p) =>
        h(
          'div',
          { class: 'card row between wrap' },
          h(
            'div',
            {},
            h('strong', {}, partyName(doc, p), p.id === doc.myPartyId ? ' (you)' : ''),
            h('p', { class: 'muted small' }, `${roleOf(doc, p)} · ${status(p)}`),
          ),
          h(
            'div',
            { class: 'row' },
            draft && !p.joined && h('a', { class: 'button secondary small', href: `#/d/${id}/invite/${p.id}` }, 'Show QR'),
            draft && isCreator(doc) && p.id !== doc.createdBy && h('button', { class: 'secondary small', onclick: () => remove(p) }, p.joined ? 'Remove' : 'Cancel'),
          ),
        ),
      ),
    ),
    draft ? addForm : h('p', { class: 'muted' }, 'People can’t be added once signing has started.'),
  );
}

/** QR code + link for one invited person. */
export async function inviteView(id, partyId) {
  render(loading());
  let invite;
  try {
    // Fresh from the People page, or make a new link (the old one stops working).
    let fresh = null;
    try {
      fresh = sessionStorage.getItem(`invite:${partyId}`);
      sessionStorage.removeItem(`invite:${partyId}`);
    } catch {
      /* storage blocked */
    }
    invite = fresh ? JSON.parse(fresh) : await api.reinvite(id, partyId);
  } catch (err) {
    render(pageHeader('Invite', `#/d/${id}/people`), errorBox(err));
    return;
  }

  const qr = h('div', { class: 'qr', role: 'img', 'aria-label': 'QR code with the invite link' });
  qr.innerHTML = invite.qrSvg; // SVG made by our own server

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(invite.joinUrl);
      toast('Link copied. Send it only to the person you are inviting.');
    } catch {
      toast('Could not copy. Long-press the link to copy it.');
    }
  };

  render(
    pageHeader('Invite', `#/d/${id}/people`),
    h('p', { class: 'center' }, 'Let them point their phone’s camera at this code and open the link.'),
    qr,
    h('p', { class: 'muted small center' }, 'This code works once, for one person.'),
    h(
      'details',
      { class: 'card' },
      h('summary', {}, 'Send the link instead'),
      h('p', { class: 'mono small break' }, invite.joinUrl),
      h('button', { class: 'secondary', onclick: copy }, 'Copy link'),
    ),
    h(
      'details',
      { class: 'card' },
      h('summary', {}, 'They don’t have a phone with them'),
      h('p', {}, 'Hand them this device. They join on it and fill in their part. On the contract page you can switch between the people using this device.'),
      h('button', { class: 'secondary', onclick: () => navigate(new URL(invite.joinUrl).hash.slice(1)) }, 'Let them use this device'),
    ),
    h('a', { class: 'button secondary', href: `#/d/${id}` }, 'Done'),
  );
}
