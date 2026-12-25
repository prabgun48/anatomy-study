// Small DOM helpers. All content is inserted as text, never as HTML, so an
// imported file cannot run code or inject markup.

/** h('button', { class: 'x', onclick: fn }, 'Label', otherNode) */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style') Object.entries(v).forEach(([p, x]) => el.style.setProperty(p, x));
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function toast(message) {
  const el = document.getElementById('toast');
  el.textContent = message;
  el.classList.add('on');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.remove('on'), 4000);
}

/**
 * Show a dialog. Resolves with the value of the chosen action, or null if closed.
 * Enter goes to the main action, but never to one that deletes something.
 */
export function dialog(title, body, actions) {
  return new Promise((resolve) => {
    let value = null;
    const main = actions.find((a) => a.kind === 'primary') ?? actions.at(-1);
    const box = h('dialog', { 'aria-label': title, onclose: () => { box.remove(); resolve(value); } },
      h('h2', {}, title),
      h('div', { class: 'dialog-body' }, body),
      h('div', { class: 'actions' }, actions.map((a) => h('button', {
        type: 'button', class: a.kind ?? 'secondary', autofocus: a === main, onclick: () => { value = a.value; box.close(); },
      }, a.label))));
    document.body.append(box);
    box.showModal();
    box.scrollTop = 0; // focusing a button at the end would otherwise scroll a long dialog down
  });
}

export function download(name, data) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }));
  h('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
