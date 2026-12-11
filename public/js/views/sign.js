import { api } from '../api.js';
import { h, render, toast, loading, pageHeader, confirmDialog } from '../ui.js';
import { createSignaturePad } from '../signature-pad.js';
import { loadOrError, myParty, partyName } from './common.js';
import { renderContract } from './contract-text.js';

/** Read the whole contract, then sign. Everyone signs on their own device. */
export async function signView(id) {
  render(loading());
  const doc = await loadOrError(id);
  if (!doc) return;
  const me = myParty(doc);

  if (doc.status === 'locked') {
    render(pageHeader('Signed contract', `#/d/${id}`), renderContract(doc), await signatureImages(doc));
    return;
  }

  if (doc.status === 'draft' && !doc.readyToSign) {
    render(
      pageHeader('Sign', `#/d/${id}`),
      h('div', { class: 'card note' }, h('strong', {}, 'Not ready to sign yet:'), h('ul', { class: 'missing' }, doc.missing.map((m) => h('li', {}, m)))),
      renderContract(doc),
    );
    return;
  }

  if (me.signature) {
    const waiting = doc.parties.filter((p) => !p.signature).map((p) => partyName(doc, p));
    const withdraw = async () => {
      if (!(await confirmDialog('Withdraw your signature? The contract can then be edited again, and everyone has to sign again.', 'Withdraw'))) return;
      try {
        await api.withdrawSignature(id);
        toast('Signature withdrawn');
        signView(id);
      } catch (err) {
        toast(err.message);
      }
    };
    render(
      pageHeader('Sign', `#/d/${id}`),
      h('div', { class: 'card note' }, `You have signed. Waiting for: ${waiting.join(', ')}.`),
      renderContract(doc),
      h('button', { class: 'secondary', onclick: withdraw }, 'Withdraw my signature'),
    );
    return;
  }

  const pad = createSignaturePad();
  const confirm = h('input', { type: 'checkbox' });
  const isLast = doc.parties.filter((p) => !p.signature).length === 1;
  const signBtn = h('button', { class: 'primary big', disabled: true }, isLast ? 'Sign and lock' : 'Sign');
  const update = () => (signBtn.disabled = !(confirm.checked && pad.hasSignature()));
  confirm.addEventListener('change', update);
  pad.onChange(update);

  signBtn.addEventListener('click', async () => {
    signBtn.disabled = true;
    try {
      const result = await api.sign(id, await pad.toPng(), doc.contentHash);
      toast(result.status === 'locked' ? 'Everyone has signed: the contract is now locked' : 'Signed. Waiting for the others.');
      location.hash = `#/d/${id}`;
    } catch (err) {
      toast(err.message);
      if (err.status === 409) signView(id); // the contract changed: show the new version
      else update();
    }
  });

  render(
    pageHeader('Read and sign', `#/d/${id}`),
    renderContract(doc),
    h('label', { class: 'check' }, confirm, h('span', {}, 'I have read this contract and agree to it. I know that once everyone has signed, it can never be changed.')),
    h('p', {}, `${me.contact.name}, sign below:`),
    pad.canvas,
    h('div', { class: 'row' }, h('button', { class: 'secondary', onclick: () => { pad.clear(); update(); } }, 'Clear'), signBtn),
  );
  pad.resize();
}

export async function signatureImages(doc) {
  const box = h('div', { class: 'signatures' });
  for (const p of doc.parties) {
    if (!p.signature) continue;
    try {
      const url = URL.createObjectURL(await api.signatureBlob(doc.id, p.id));
      box.append(h('figure', {}, h('img', { src: url, alt: `Signature of ${partyName(doc, p)}` }), h('figcaption', {}, partyName(doc, p))));
    } catch {
      /* skip */
    }
  }
  return box;
}
