import { api, keys } from '../api.js';
import { h, render, navigate, toast, formatDate, errorBox, pageHeader } from '../ui.js';
import { TEMPLATES } from '../templates.js';
import { statusPill, docTitle } from './common.js';

/** Home: start or join a contract, and see the contracts saved in this browser. */
export async function homeView() {
  const list = h('div', { class: 'stack' });
  render(
    h('section', { class: 'hero' }, h('h1', {}, 'Agreed'), h('p', {}, 'Write down an agreement together, add photos as evidence, and sign it. Locked, private and tamper-proof.')),
    h(
      'div',
      { class: 'stack' },
      h('a', { class: 'button primary big', href: '#/new' }, '+ New contract'),
      h(
        'details',
        { class: 'card' },
        h('summary', {}, 'Join a contract someone else started'),
        h('p', {}, 'Scan their QR code with your phone’s camera. Or paste the link they sent you:'),
        joinByLinkForm(),
      ),
    ),
    h('h2', {}, 'Your contracts'),
    list,
  );

  const saved = Object.entries(keys.all()).sort(([, x], [, y]) => (y.savedAt ?? '').localeCompare(x.savedAt ?? ''));
  if (!saved.length) {
    list.append(h('p', { class: 'muted' }, 'No contracts on this device yet.'));
    return;
  }
  list.append(h('p', { class: 'muted' }, 'Loading…'));
  const results = await Promise.allSettled(saved.map(([id]) => api.get(id)));
  list.replaceChildren(
    ...saved.map(([id], i) => {
      const result = results[i];
      if (result.status === 'rejected') {
        return h(
          'div',
          { class: 'card row between' },
          h('div', {}, h('strong', {}, id), h('p', { class: 'muted small' }, result.reason.message)),
          h('button', { class: 'secondary small', onclick: () => { keys.forget(id); homeView(); } }, 'Remove'),
        );
      }
      const doc = result.value;
      const t = TEMPLATES[doc.type];
      const names = doc.parties.map((p) => p.contact.name).filter(Boolean).join(', ');
      return h(
        'a',
        { class: 'card link-card', href: `#/d/${id}` },
        h('span', { class: 'type-icon', 'aria-hidden': 'true' }, t.icon),
        h('div', { class: 'grow' }, h('strong', {}, docTitle(doc)), h('p', { class: 'muted small' }, [formatDate(doc.createdAt), names].filter(Boolean).join(' · '))),
        statusPill(doc.status),
      );
    }),
  );
}

function joinByLinkForm() {
  const input = h('input', { type: 'url', placeholder: 'https://…/#/join/…', 'aria-label': 'Invite link' });
  return h(
    'form',
    {
      class: 'row',
      onsubmit: (e) => {
        e.preventDefault();
        const match = input.value.match(/#\/join\/([^/]+)\/([^/]+)\/([^/\s]+)/);
        if (!match) return toast('That doesn’t look like an invite link.');
        navigate(`/join/${match[1]}/${match[2]}/${match[3]}`);
      },
    },
    input,
    h('button', { class: 'secondary', type: 'submit' }, 'Join'),
  );
}

/** Pick what kind of contract to make. */
export function newView() {
  render(
    pageHeader('What kind of agreement?', '#/'),
    h(
      'div',
      { class: 'type-grid' },
      Object.entries(TEMPLATES).map(([id, t]) =>
        h(
          'a',
          { class: 'card type-card', href: `#/new/${id}` },
          h('span', { class: 'type-icon', 'aria-hidden': 'true' }, t.icon),
          h('strong', {}, t.name),
          h('span', { class: 'muted small' }, t.description),
        ),
      ),
    ),
  );
}

/** Safety check (accidents only), then "which side are you?", then create. */
export function startView(type) {
  const t = TEMPLATES[type];
  if (!t) return navigate('/new');

  const create = async (role, button) => {
    button.disabled = true;
    try {
      navigate(`/d/${await api.create(type, role)}`);
    } catch (err) {
      button.disabled = false;
      toast(err.message);
    }
  };

  const chooseRole = () => {
    if (t.roles.length === 1) {
      const btn = h('button', { class: 'primary big' }, `Start: ${t.name}`);
      btn.addEventListener('click', () => create(t.roles[0].id, btn));
      render(pageHeader(t.name, '#/new'), h('p', {}, t.description), btn);
      return;
    }
    render(
      pageHeader(t.name, '#/new'),
      h('p', {}, 'Which side are you on?'),
      h(
        'div',
        { class: 'stack' },
        t.roles.map((r) => {
          const btn = h('button', { class: 'secondary big' }, `I am the ${r.label.toLowerCase()}`);
          btn.addEventListener('click', () => create(r.id, btn));
          return btn;
        }),
      ),
    );
  };

  if (!t.safetyCheck) return chooseRole();

  const emergency = h(
    'div',
    { class: 'card danger-card', hidden: true },
    h('h2', {}, 'Call 112 now'),
    h('p', {}, 'If anyone is hurt, or the cars block traffic dangerously, call the emergency number 112 first. Turn on your hazard lights and put out the warning triangle. The report can wait.'),
    h('a', { class: 'button danger big', href: 'tel:112' }, 'Call 112'),
  );
  render(
    h('section', { class: 'hero' }, h('h1', {}, 'Is everyone okay?'), h('p', {}, 'Nobody injured, and you are standing somewhere safe?')),
    h(
      'div',
      { class: 'stack' },
      h('button', { class: 'primary big', onclick: chooseRole }, '✓ Yes, everyone is safe'),
      h('button', { class: 'danger big', onclick: () => (emergency.hidden = false) }, 'Someone is hurt'),
      emergency,
    ),
  );
}

/** Opened from an invite QR code or link. */
export function joinView(id, partyId, secret) {
  const entry = keys.forDoc(id);
  if (entry?.tokens[partyId]) {
    keys.setActing(id, partyId);
    return navigate(`/d/${id}`);
  }
  const join = async (e) => {
    e.target.disabled = true;
    try {
      await api.join(id, partyId, secret);
      history.replaceState(null, '', '#/'); // don't keep the secret in the history
      navigate(`/d/${id}`);
    } catch (err) {
      e.target.disabled = false;
      render(errorBox(err), h('a', { class: 'button secondary', href: '#/' }, 'Go to start'));
    }
  };
  render(
    h('section', { class: 'hero' }, h('h1', {}, 'You’re invited'), h('p', {}, `Someone invited you to agreement ${id}.`)),
    h(
      'div',
      { class: 'card stack' },
      entry
        ? h('p', {}, 'Someone else is already in this contract on this device. Continue only if the invited person is now using this device.')
        : h('p', {}, 'After joining you can read the agreement, add your own details, and sign it. Only the people in the contract can open it.'),
      h('button', { class: 'primary big', onclick: join }, 'Join'),
    ),
  );
}
