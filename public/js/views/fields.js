import { h } from '../ui.js';

/**
 * Draws one form input for a template field definition
 * (see templates.js for the field types).
 */
export function fieldInput(def, value, { readOnly = false } = {}) {
  const label = h('span', {}, def.label, def.required && h('span', { class: 'req' }, ' *'));

  if (def.type === 'checkbox') {
    return h('label', { class: 'check' }, h('input', { type: 'checkbox', name: def.id, checked: Boolean(value), disabled: readOnly }), h('span', {}, def.label));
  }

  if (def.type === 'checklist') {
    const selected = new Set(value ?? []);
    return h(
      'fieldset',
      { class: 'checklist' },
      h('legend', {}, def.label),
      def.options.map((text, i) =>
        h(
          'label',
          { class: 'check' },
          h('input', { type: 'checkbox', name: def.id, value: String(i), checked: selected.has(i), disabled: readOnly }),
          h('span', { class: 'check-num' }, i + 1),
          h('span', {}, text),
        ),
      ),
    );
  }

  const common = { name: def.id, readOnly, required: def.required, placeholder: def.hint ?? '', autocomplete: def.autocomplete };
  let input;
  switch (def.type) {
    case 'textarea':
      input = h('textarea', { ...common, rows: 4, value: value ?? '' });
      break;
    case 'money':
    case 'number':
      input = h('input', { ...common, type: 'text', inputmode: 'decimal', value: value === '' || value == null ? '' : String(value) });
      break;
    case 'date':
      input = h('input', { ...common, type: 'date', value: value ?? '' });
      break;
    case 'datetime':
      input = h('input', { ...common, type: 'datetime-local', value: value ?? '' });
      break;
    default:
      input = h('input', { ...common, type: def.id === 'email' ? 'email' : def.id === 'phone' ? 'tel' : 'text', value: value ?? '' });
  }
  return h(
    'label',
    { class: 'field' },
    label,
    def.type === 'money' ? h('span', { class: 'with-suffix' }, input, h('span', { class: 'suffix' }, '€')) : input,
  );
}

/** Reads the values of `defs` back out of a form. */
export function readFields(defs, form) {
  // namedItem(), not form.elements[id]: a field called "item" or "length"
  // would otherwise hit the collection's own built-in properties.
  const el = (id) => form.elements.namedItem(id);
  const out = {};
  for (const def of defs) {
    if (def.type === 'checkbox') out[def.id] = el(def.id)?.checked ?? false;
    else if (def.type === 'checklist') {
      out[def.id] = [...form.querySelectorAll(`input[name="${def.id}"]:checked`)].map((i) => Number(i.value));
    } else out[def.id] = el(def.id)?.value ?? '';
  }
  return out;
}
