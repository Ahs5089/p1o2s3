/**
 * Phone layout for plain tables: copies each column's header text onto its cells
 * as data-label, so CSS (index.css, under 768px) can show every row as a small
 * labelled card instead of a table that scrolls sideways. Runs once for the whole app.
 */
function label(table: HTMLTableElement) {
  const headRow = table.tHead?.rows[table.tHead.rows.length - 1];
  if (!headRow) return;
  const names: string[] = [];
  for (const th of Array.from(headRow.cells)) {
    const text = (th.textContent ?? '').replace(/[↑↓]/g, '').trim();
    for (let i = 0; i < (th.colSpan || 1); i++) names.push(text);
  }
  const sig = names.join('|');
  for (const body of [...Array.from(table.tBodies), ...(table.tFoot ? [table.tFoot] : [])]) {
    for (const row of Array.from(body.rows)) {
      let col = 0;
      for (const cell of Array.from(row.cells)) {
        const name = cell.colSpan > 1 ? '' : names[col] ?? '';
        if (cell.getAttribute('data-label') !== name) cell.setAttribute('data-label', name);
        col += cell.colSpan || 1;
      }
    }
  }
  table.dataset.stackSig = sig;
}

export function installTableStacking() {
  let queued = false;
  const run = () => {
    queued = false;
    document.querySelectorAll<HTMLTableElement>('table.table:not(.no-stack)').forEach(label);
  };
  const schedule = () => { if (!queued) { queued = true; requestAnimationFrame(run); } };
  new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true, characterData: true });
  schedule();
}
