/** Local stand-in for '@devvit/web/client': opens the entry as a page. */
export function requestExpandedMode(_event: MouseEvent, entry: string): void { location.href = `/${entry}.html`; }
