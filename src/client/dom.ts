export const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

export function make<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', cls = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.textContent = text;
  e.className = cls;
  return e;
}

export function button(text: string, run: () => void, cls = ''): HTMLButtonElement {
  const b = make('button', text, cls);
  b.type = 'button';
  b.addEventListener('click', run);
  return b;
}
