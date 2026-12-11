/**
 * Contract templates. Used by both the browser (to draw forms) and the
 * server (to check what's saved), so there's one source of truth.
 *
 * Each template has:
 *   roles        the sides of the contract, e.g. Seller and Buyer
 *   fields       facts about the deal that all parties agree on
 *   partyFields  what each person fills in about themselves
 *   minPhotos    photos required before signing
 *   summary(doc) a sentence describing the deal, built from the fields
 *
 * Field types: text, textarea, money, number, date, datetime, checkbox, checklist.
 * Changing a template's meaning? Bump its `version`: it's part of every
 * signed fingerprint, so old contracts stay verifiable.
 */
import { CIRCUMSTANCES } from './circumstances.js';

const money = (v) => (v === '' || v == null ? '…' : `${Number(v).toLocaleString('fi-FI', { minimumFractionDigits: 2 })} €`);
const or = (v, fallback = '…') => (v === '' || v == null ? fallback : v);
/** "2026-11-25" → "25.11.2026", "2026-11-25T14:05" → "25.11.2026 14:05" */
const fiDate = (v) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}:\d{2}))?$/.exec(v ?? '');
  return m ? `${Number(m[3])}.${Number(m[2])}.${m[1]}${m[4] ? ` ${m[4]}` : ''}` : v;
};

/** Every person in every contract gives these. */
export const CONTACT_FIELDS = [
  { id: 'name', label: 'Full name', type: 'text', required: true, autocomplete: 'name' },
  { id: 'phone', label: 'Phone number', type: 'text', autocomplete: 'tel' },
  { id: 'email', label: 'Email', type: 'text', autocomplete: 'email' },
];

export const WITNESS_ROLE = { id: 'witness', label: 'Witness' };

export const TEMPLATES = {
  sale: {
    version: 1,
    name: 'Sale of an item',
    icon: '🏷️',
    description: 'Selling a car, phone, bike or anything else.',
    roles: [
      { id: 'seller', label: 'Seller' },
      { id: 'buyer', label: 'Buyer' },
    ],
    fields: [
      { id: 'item', label: 'What is being sold', type: 'text', required: true, hint: 'e.g. Toyota Corolla 2015' },
      { id: 'identifier', label: 'Serial number / registration', type: 'text', hint: 'Plate, IMEI, frame number…' },
      { id: 'price', label: 'Price', type: 'money', required: true },
      { id: 'payment', label: 'How it is paid', type: 'text', hint: 'Bank transfer, cash…' },
      { id: 'handover', label: 'Handover date', type: 'date', required: true },
      { id: 'condition', label: 'Condition and known faults', type: 'textarea', required: true },
      { id: 'asIs', label: 'Sold as it is: the buyer has inspected the item', type: 'checkbox' },
    ],
    partyFields: [],
    minPhotos: 1,
    photoHint: 'Photograph the item from all sides, any damage, and the serial number or plate.',
    summary: (f, names) =>
      `${or(names.seller, 'The seller')} sells ${or(f.item, 'the item')} to ${or(names.buyer, 'the buyer')} for ${money(f.price)}, ` +
      `handed over on ${or(fiDate(f.handover))}.`,
  },

  rental: {
    version: 1,
    name: 'Rental / handover',
    icon: '🔑',
    description: 'Renting an apartment, car, tool… and recording its condition.',
    roles: [
      { id: 'owner', label: 'Owner' },
      { id: 'renter', label: 'Renter' },
    ],
    fields: [
      { id: 'what', label: 'What is rented', type: 'text', required: true, hint: 'Address, or the item' },
      { id: 'start', label: 'From', type: 'date', required: true },
      { id: 'end', label: 'Until', type: 'date', hint: 'Leave empty if it continues until cancelled' },
      { id: 'rent', label: 'Rent', type: 'money', required: true },
      { id: 'rentPeriod', label: 'Rent is paid', type: 'text', hint: 'per month, per day, once…' },
      { id: 'deposit', label: 'Deposit', type: 'money' },
      { id: 'condition', label: 'Condition at handover', type: 'textarea', required: true },
    ],
    partyFields: [],
    minPhotos: 1,
    photoHint: 'Photograph every room or side, and anything already damaged, so nobody argues about it later.',
    summary: (f, names) =>
      `${or(names.owner, 'The owner')} rents ${or(f.what, 'the property')} to ${or(names.renter, 'the renter')} ` +
      `from ${or(fiDate(f.start))}${f.end ? ` until ${fiDate(f.end)}` : ' until further notice'} for ${money(f.rent)}${f.rentPeriod ? ` ${f.rentPeriod}` : ''}.`,
  },

  loan: {
    version: 1,
    name: 'Loan between people',
    icon: '💶',
    description: 'Lending money to a friend or family member.',
    roles: [
      { id: 'lender', label: 'Lender' },
      { id: 'borrower', label: 'Borrower' },
    ],
    fields: [
      { id: 'amount', label: 'Amount', type: 'money', required: true },
      { id: 'paidOn', label: 'Money handed over on', type: 'date', required: true },
      { id: 'dueDate', label: 'To be paid back by', type: 'date', required: true },
      { id: 'interest', label: 'Interest (% per year)', type: 'number', hint: '0 if none' },
      { id: 'schedule', label: 'How it is paid back', type: 'textarea', hint: 'e.g. 100 € on the 1st of every month' },
    ],
    partyFields: [],
    minPhotos: 0,
    photoHint: 'Optional: a receipt of the bank transfer.',
    summary: (f, names) =>
      `${or(names.lender, 'The lender')} lends ${money(f.amount)} to ${or(names.borrower, 'the borrower')} on ${or(fiDate(f.paidOn))}, ` +
      `to be paid back by ${or(fiDate(f.dueDate))}${Number(f.interest) > 0 ? ` with ${f.interest} % yearly interest` : ' without interest'}.`,
  },

  service: {
    version: 1,
    name: 'Service / job',
    icon: '🛠️',
    description: 'Hiring someone: cleaning, repairs, design, tutoring…',
    roles: [
      { id: 'client', label: 'Client' },
      { id: 'provider', label: 'Service provider' },
    ],
    fields: [
      { id: 'work', label: 'What work is done', type: 'textarea', required: true },
      { id: 'price', label: 'Price', type: 'money', required: true },
      { id: 'priceType', label: 'Price is', type: 'text', hint: 'fixed, per hour…' },
      { id: 'deadline', label: 'Ready by', type: 'date' },
      { id: 'paymentTerms', label: 'Payment terms', type: 'text', hint: 'e.g. 14 days after the work is done' },
    ],
    partyFields: [],
    minPhotos: 0,
    photoHint: 'Optional: the situation before the work starts.',
    summary: (f, names) =>
      `${or(names.provider, 'The service provider')} does the following work for ${or(names.client, 'the client')} ` +
      `for ${money(f.price)}${f.priceType ? ` (${f.priceType})` : ''}${f.deadline ? `, ready by ${fiDate(f.deadline)}` : ''}.`,
  },

  crash: {
    version: 1,
    name: 'Car accident report',
    icon: '🚗',
    description: 'Two or more cars collided. Replaces the paper accident report form.',
    safetyCheck: true,
    roles: [{ id: 'driver', label: 'Driver' }],
    fields: [
      { id: 'when', label: 'Date and time of the accident', type: 'datetime', required: true },
      { id: 'where', label: 'Place', type: 'text', required: true, hint: 'Street and town' },
      { id: 'injuries', label: 'Someone was injured', type: 'checkbox' },
    ],
    partyFields: [
      { id: 'plate', label: 'License plate', type: 'text', required: true, uppercase: true, hint: 'ABC-123' },
      { id: 'car', label: 'Car make and model', type: 'text' },
      { id: 'insurer', label: 'Insurance company', type: 'text', required: true, hint: 'If, LähiTapiola, OP…' },
      { id: 'policyNumber', label: 'Policy number', type: 'text' },
      {
        id: 'circumstances',
        label: 'Tick everything that was true for YOUR car',
        type: 'checklist',
        options: CIRCUMSTANCES,
      },
      { id: 'description', label: 'What happened, in your own words', type: 'textarea' },
    ],
    minPhotos: 1,
    photoHint: 'Photograph the damage on every car, all license plates, and the whole scene from a few steps back.',
    summary: (f) => `Accident on ${or(fiDate(f.when))} at ${or(f.where)}${f.injuries ? '. Someone was injured.' : '.'}`,
  },

  blank: {
    version: 1,
    name: 'Blank contract',
    icon: '📝',
    description: 'Anything else: write your own terms.',
    roles: [{ id: 'party', label: 'Party' }],
    fields: [],
    partyFields: [],
    minPhotos: 0,
    photoHint: 'Optional: anything that helps show what was agreed.',
    summary: () => '',
  },
};

export const roleLabel = (template, roleId) =>
  roleId === WITNESS_ROLE.id ? WITNESS_ROLE.label : template.roles.find((r) => r.id === roleId)?.label ?? roleId;

const isEmpty = (v) => v == null || v === '' || v === false || (Array.isArray(v) && v.length === 0);

/**
 * Cleans values coming from a form: unknown fields are dropped, text is
 * trimmed and length-limited, numbers are numbers. Used by the server.
 */
export function cleanFields(defs, input = {}) {
  const out = {};
  for (const def of defs) {
    if (!(def.id in input)) continue;
    const v = input[def.id];
    switch (def.type) {
      case 'checkbox':
        out[def.id] = Boolean(v);
        break;
      case 'checklist':
        out[def.id] = Array.isArray(v)
          ? [...new Set(v.map(Number))].filter((n) => Number.isInteger(n) && n >= 0 && n < def.options.length).sort((a, b) => a - b)
          : [];
        break;
      case 'money':
      case 'number': {
        const s = String(v ?? '').replace(',', '.').trim();
        const n = Number(s);
        out[def.id] = s === '' || !Number.isFinite(n) || n < 0 ? '' : Math.round(n * 100) / 100;
        break;
      }
      case 'date':
        out[def.id] = /^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? String(v) : '';
        break;
      case 'datetime':
        out[def.id] = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(String(v)) ? String(v) : '';
        break;
      default: {
        let s = String(v ?? '').trim().slice(0, def.type === 'textarea' ? 4000 : 200);
        if (def.uppercase) s = s.toUpperCase();
        out[def.id] = s;
      }
    }
  }
  return out;
}

/** Labels of required fields that are still empty. */
export const missingFields = (defs, values = {}) => defs.filter((d) => d.required && isEmpty(values[d.id])).map((d) => d.label);

/** Human-readable value, for the contract text. */
export function displayValue(def, v) {
  if (isEmpty(v)) return def.type === 'checkbox' ? 'No' : '—';
  switch (def.type) {
    case 'money':
      return money(v);
    case 'checkbox':
      return 'Yes';
    case 'checklist':
      return v.map((i) => def.options[i]).join('; ');
    case 'date':
    case 'datetime':
      return fiDate(v);
    default:
      return String(v);
  }
}
