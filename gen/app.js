// search, sortable tables and the large/small grid filter
(() => {
  let index = null;
  const load = () => index ? Promise.resolve(index) : fetch('/search.json').then(r => r.json()).then(j => (index = j));
  const q = document.getElementById('q'), box = document.getElementById('results'), big = document.getElementById('bigq');
  let sel = 0, hits = [];
  const norm = s => s.toLowerCase().replace(/[\s_:()-]+/g, '');
  function score(e, t) {
    const n = norm(e.n), i = norm(e.i);
    let s = n === t || i === t ? 100 : n.startsWith(t) ? 80 : i.startsWith(t) ? 70 : n.includes(t) ? 50 : i.includes(t) ? 40 : 0;
    if (!s) { let k = 0; for (const c of n) if (c === t[k]) k++; if (k === t.length) s = 15; }
    return s ? s - e.h * 30 - n.length * 0.1 : 0;
  }
  const escHtml = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function render() {
    box.innerHTML = hits.map((e, k) => `<a href="${e.u}" class="${k === sel ? 'sel' : ''} ${e.h ? 'hid' : ''}"><span>${escHtml(e.n)}</span><span class="t">${escHtml(e.t)}</span></a>`).join('');
    box.classList.toggle('open', hits.length > 0);
  }
  async function search(v) {
    const t = norm(v);
    if (!t) { hits = []; return render(); }
    const idx = await load();
    hits = idx.map(e => [score(e, t), e]).filter(x => x[0] > 0).sort((a, b) => b[0] - a[0]).slice(0, 14).map(x => x[1]);
    sel = 0; render();
  }
  function keys(ev) {
    if (ev.key === 'ArrowDown') { sel = Math.min(sel + 1, hits.length - 1); render(); ev.preventDefault(); }
    else if (ev.key === 'ArrowUp') { sel = Math.max(sel - 1, 0); render(); ev.preventDefault(); }
    else if (ev.key === 'Enter' && hits[sel]) location.href = hits[sel].u;
    else if (ev.key === 'Escape') { hits = []; render(); ev.target.blur(); }
  }
  q.addEventListener('input', () => search(q.value));
  q.addEventListener('keydown', keys);
  q.addEventListener('focus', load);
  if (big) { big.addEventListener('input', () => { q.value = big.value; search(big.value); }); big.addEventListener('keydown', keys); }
  document.addEventListener('click', ev => { if (!ev.target.closest('.search') && ev.target !== big) box.classList.remove('open'); });
  document.addEventListener('keydown', ev => { if (ev.key === '/' && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) { ev.preventDefault(); q.focus(); } });

  for (const table of document.querySelectorAll('table.sortable')) {
    table.querySelectorAll('th').forEach((th, col) => th.addEventListener('click', () => {
      const num = th.hasAttribute('data-num');
      const dir = th.classList.contains('asc') ? -1 : 1;
      table.querySelectorAll('th').forEach(h => h.classList.remove('asc', 'desc'));
      th.classList.add(dir === 1 ? 'asc' : 'desc');
      const body = table.tBodies[0], rows = [...body.rows];
      const val = r => { const c = r.cells[col]; if (num) { const v = c.dataset.v; return v === '' || v === undefined ? -Infinity : +v; } return c.textContent.trim().toLowerCase(); };
      rows.sort((a, b) => { const x = val(a), y = val(b); return (x > y ? 1 : x < y ? -1 : 0) * dir; });
      rows.forEach(r => body.appendChild(r));
    }));
  }

  // Grid filter: every [data-gridfilter] bar toggles rows tagged data-grid; the choice is kept for the session.
  const bars = document.querySelectorAll('[data-gridfilter]');
  function applyGrid(g) {
    bars.forEach(bar => bar.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.grid === g)));
    document.querySelectorAll('tr[data-grid]').forEach(r => { r.hidden = !!g && r.dataset.grid !== g; });
    try { sessionStorage.setItem('grid', g); } catch {}
  }
  if (bars.length) {
    bars.forEach(bar => bar.addEventListener('click', ev => { const b = ev.target.closest('button[data-grid]'); if (b) applyGrid(b.dataset.grid); }));
    let saved = ''; try { saved = sessionStorage.getItem('grid') || ''; } catch {}
    if (saved) applyGrid(saved);
  }
})();
