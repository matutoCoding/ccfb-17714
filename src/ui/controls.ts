export type Child = Node | string | number | false | null | undefined;

export function el<T extends HTMLElement = HTMLDivElement>(
  tag: string,
  attrs: Record<string, unknown> = {},
  ...children: Child[]
): T {
  const [tagBase, ...classes] = tag.split('.');
  const [name, id] = tagBase.split('#');
  const node = document.createElement(name || 'div') as T;
  if (id) node.id = id;
  if (classes.length) node.className = classes.join(' ');

  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class' || key === 'className') {
      node.className = `${node.className} ${String(value)}`.trim();
    } else if (key === 'html') {
      node.innerHTML = String(value);
    } else if (key.startsWith('on') && typeof value === 'function') {
      node.addEventListener(key.slice(2).toLowerCase(), value as EventListener);
    } else if (key === 'dataset') {
      Object.assign(node.dataset, value);
    } else if (key in node && key !== 'list') {
      try {
        (node as unknown as Record<string, unknown>)[key] = value;
      } catch {
        node.setAttribute(key, String(value));
      }
    } else {
      node.setAttribute(key, String(value));
    }
  }

  for (const child of children) {
    if (child === false || child === null || child === undefined) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

export function card(title: string, ...children: Child[]) {
  return el('section.ui-card', {}, el('h3', {}, title), ...children);
}

export function hint(text: string) {
  return el('p.hint', {}, text);
}

interface NumberFieldOptions {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  hint?: string;
  onChange: (value: number) => void;
}

export function numberField(o: NumberFieldOptions) {
  const input = el<HTMLInputElement>('input', {
    type: 'number',
    value: String(o.value),
    min: o.min,
    max: o.max,
    step: o.step ?? 0.01,
    onInput: () => {
      const v = Number(input.value);
      if (Number.isFinite(v)) o.onChange(v);
    }
  });
  return el(
    'label.field',
    {},
    el('span.field-label', {}, o.label, o.unit ? el('em', {}, o.unit) : null),
    input,
    o.hint ? hint(o.hint) : null
  );
}

interface RangeFieldOptions extends NumberFieldOptions {
  format?: (v: number) => string;
}

export function rangeField(o: RangeFieldOptions) {
  const valueLabel = el('b', {}, o.format ? o.format(o.value) : String(o.value));
  const range = el<HTMLInputElement>('input', {
    type: 'range',
    value: String(o.value),
    min: o.min ?? 0,
    max: o.max ?? 100,
    step: o.step ?? 1,
    onInput: () => {
      const v = Number(range.value);
      valueLabel.textContent = o.format ? o.format(v) : String(v);
      number.value = String(v);
      o.onChange(v);
    }
  });
  const number = el<HTMLInputElement>('input', {
    type: 'number',
    value: String(o.value),
    min: o.min,
    max: o.max,
    step: o.step ?? 0.01,
    onInput: () => {
      const v = Number(number.value);
      if (!Number.isFinite(v)) return;
      range.value = String(v);
      valueLabel.textContent = o.format ? o.format(v) : String(v);
      o.onChange(v);
    }
  });
  return el(
    'label.field.range-field',
    {},
    el('span.field-label', {}, o.label, valueLabel),
    el('span.range-row', {}, range, number),
    o.hint ? hint(o.hint) : null
  );
}

export function selectField<T extends string>(
  label: string,
  value: T,
  options: { value: T; label: string }[],
  onChange: (value: T) => void
) {
  const select = el<HTMLSelectElement>(
    'select',
    {
      onChange: () => onChange(select.value as T)
    },
    ...options.map((op) => el('option', { value: op.value, selected: op.value === value }, op.label))
  );
  return el('label.field', {}, el('span.field-label', {}, label), select);
}

export function checkField(label: string, value: boolean, onChange: (v: boolean) => void, desc?: string) {
  const input = el<HTMLInputElement>('input', {
    type: 'checkbox',
    checked: value,
    onChange: () => onChange(input.checked)
  });
  return el(
    'label.check-field',
    {},
    input,
    el('span', {}, label, desc ? el('small', {}, desc) : null)
  );
}

export function button(label: string, onClick: () => void, variant = '') {
  return el<HTMLButtonElement>('button.btn' + (variant ? '.' + variant : ''), { type: 'button', onClick }, label);
}

export function badge(text: string, tone: 'pass' | 'warn' | 'info' = 'info') {
  return el(`span.badge.${tone}`, {}, text);
}

export function metricGrid(items: { label: string; value: string; sub?: string }[]) {
  return el(
    'div.metric-grid',
    {},
    ...items.map((it) =>
      el('div.metric', {}, el('strong', {}, it.value), el('span', {}, it.label), it.sub ? el('small', {}, it.sub) : null)
    )
  );
}

export function table(headers: string[], rows: Child[][]) {
  return el(
    'div.table-wrap',
    {},
    el(
      'table.data-table',
      {},
      el('thead', {}, el('tr', {}, ...headers.map((h) => el('th', {}, h)))),
      el('tbody', {}, ...rows.map((r) => el('tr', {}, ...r.map((c) => el('td', {}, c)))))
    )
  );
}

export function toast(message: string, type: 'ok' | 'error' = 'ok') {
  const host = document.getElementById('toast-host') ?? el('div#toast-host');
  if (!host.parentElement) document.body.appendChild(host);
  const node = el(`div.toast.${type}`, {}, message);
  host.appendChild(node);
  setTimeout(() => {
    node.classList.add('hide');
    setTimeout(() => node.remove(), 260);
  }, 2600);
}

export function downloadText(filename: string, text: string, mime = 'text/csv;charset=utf-8') {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
