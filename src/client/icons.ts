/** Small shapes on a 24 x 24 grid, used by both the page and the battle atlas. */
export const TRAIT_ICONS = [
  'M12 1.5l9 3.2v6.5c0 5.6-3.9 9.4-9 11.6-5.1-2.2-9-6-9-11.6V4.7z',
  'M14 1L4 13.5h6L8.5 23 20 9.5h-6.5z',
  'M12 3.5a8.5 8.5 0 1 0 .01 0zM12 6.5a5.5 5.5 0 1 1-.01 0zM10.7 0h2.6v8h-2.6zM10.7 16h2.6v8h-2.6zM0 10.7h8v2.6H0zM16 10.7h8v2.6h-8z',
  'M8 1h8v2.5h-1.2v5.7l6.3 10.3c1 1.8 0 3.5-2 3.5H4.9c-2 0-3-1.7-2-3.5L9.2 9.2V3.5H8z',
  'M8.5 2h7v6.5H22v7h-6.5V22h-7v-6.5H2v-7h6.5z',
  'M1.5 7c7-3 14-3 21 0 .5 6.5-2 11-5.5 11-2.5 0-3.2-2.5-5-2.5S9.5 18 7 18c-3.5 0-6-4.5-5.5-11z',
] as const;
export const CROWN = 'M2 7l5.3 4.2L12 3l4.7 8.2L22 7l-2.2 12H4.2z';
export const HEART = 'M12 21.5C4 15 1.5 11.5 1.5 7.7 1.5 4.5 4 2.5 6.7 2.5c2.2 0 4 1.2 5.3 3.3 1.3-2.1 3.1-3.3 5.3-3.3 2.7 0 5.2 2 5.2 5.2 0 3.8-2.5 7.3-10.5 13.8z';
export const PERSON = 'M12 1a5.5 5.5 0 1 0 .01 0zM1.5 23.5C1.5 16.5 5.5 13.5 12 13.5s10.5 3 10.5 10z';
export const LIST = 'M5 3h4V1h6v2h4c1 0 2 1 2 2v16c0 1-1 2-2 2H5c-1 0-2-1-2-2V5c0-1 1-2 2-2zM7 8v2h10V8zM7 12v2h10v-2zM7 16v2h6v-2z';
export const CHIP = 'M12 1l9.5 5.5v11L12 23l-9.5-5.5v-11zM12 6.5L7.3 9.2v5.6L12 17.5l4.7-2.7V9.2z';

export const SPEAKER = 'M2 8.5h5L13 3v18l-6-5.5H2zM15.5 8c2.5 2 2.5 6 0 8l1.3 1.7c4-3 4-8.4 0-11.4zM18.5 4c5.3 4 5.3 12 0 16l1.2 1.5c6.3-4.8 6.3-14.2 0-19z';
export const QUIET = 'M2 8.5h5L13 3v18l-6-5.5H2zM15.5 9.5l1.5-1.5 2.5 2.5L22 8l1.5 1.5L21 12l2.5 2.5L22 16l-2.5-2.5L17 16l-1.5-1.5L18 12z';

export function icon(path: string, color = 'currentColor'): SVGSVGElement {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS(s.namespaceURI, 'path') as SVGPathElement;
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
  p.setAttribute('d', path); p.setAttribute('fill', color); p.setAttribute('fill-rule', 'evenodd');
  s.append(p);
  return s as SVGSVGElement;
}
