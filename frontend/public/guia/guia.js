/* Guia de uso: tabelas em cartões no celular */
new MutationObserver(()=>{for(const c of document.querySelectorAll('.stack td:not([data-l])')){let i=0,p=c;while(p=p.previousElementSibling)i+=p.colSpan;c.dataset.l=c.closest('table').rows[0].cells[i]?.textContent||''}}).observe(document,{childList:true,subtree:true})

/* Navegação, busca e ampliação de imagens */
{
  const pages = [...document.querySelectorAll('section.pg')];
  const links = [...document.querySelectorAll('nav.side .grp a')];
  const toc = document.getElementById('toc'), pn = document.getElementById('pn');
  const q = document.getElementById('q'), nores = document.getElementById('nores');
  const lb = document.getElementById('lb'), lbImg = lb.querySelector('img');
  const esc = s => s.replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const order = links.map(a => a.getAttribute('href').slice(1));
  pages.forEach(p => p.querySelectorAll('h2').forEach((h, i) => { h.id = p.id + '-s' + (i + 1); }));
  function show(id) {
    const page = pages.find(p => p.id === id) || pages[0];
    pages.forEach(p => p.classList.toggle('on', p === page));
    links.forEach(a => { const on = a.getAttribute('href') === '#' + page.id; a.classList.toggle('on', on); if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    const hs = [...page.querySelectorAll('h2')];
    toc.innerHTML = hs.length ? '<b>Nesta página</b>' + hs.map(h => '<a href="#' + page.id + '" data-to="' + h.id + '">' + esc(h.textContent) + '</a>').join('') : '';
    const i = order.indexOf(page.id), prev = order[i - 1], next = order[i + 1];
    const title = id => esc(document.getElementById(id).dataset.t);
    pn.innerHTML = (prev ? '<a href="#' + prev + '"><small>Anterior</small>' + title(prev) + '</a>' : '') + (next ? '<a class="nx" href="#' + next + '"><small>Próximo</small>' + title(next) + '</a>' : '');
    document.title = page.dataset.t + ' · Guia de uso SecurePlay';
    document.body.classList.remove('menu'); document.getElementById('menuBtn').setAttribute('aria-expanded', 'false');
    window.scrollTo(0, 0);
    const cur = links.find(a => a.classList.contains('on')); if (cur) cur.scrollIntoView({ block: 'nearest' });
  }
  toc.addEventListener('click', e => { const a = e.target.closest('a[data-to]'); if (!a) return; e.preventDefault(); document.getElementById(a.dataset.to).scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); });
  window.addEventListener('hashchange', () => { const id = location.hash.slice(1), cur = document.querySelector('section.pg.on'); if (!cur || cur.id !== id) show(id); });
  show(location.hash.slice(1) || 'inicio');
  const norm = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const sr = document.getElementById('sr');
  const groupOf = {}; document.querySelectorAll('nav.side .grp').forEach(g => { const n = g.querySelector('h3').textContent.trim(); g.querySelectorAll('a').forEach(a => groupOf[a.getAttribute('href').slice(1)] = n); });
  const idx = [];
  pages.forEach(p => {
    idx.push({ page: p.id, el: null, head: '', text: p.dataset.t, kind: 3 });
    let head = '';
    p.querySelectorAll('h2,h4,p,li,figcaption,tr,.note,.warn').forEach((el, i) => {
      if (el.matches('h2')) { head = el.textContent.trim(); idx.push({ page: p.id, el, head, text: head, kind: 2 }); return; }
      if (el.closest('.note,.warn') && !el.matches('.note,.warn')) return;
      if (el.matches('li') && el.querySelector('li')) return;
      if (el.matches('tr') && el.querySelector('th')) return;
      if (el.matches('p.crumb')) return;
      const t = el.textContent.replace(/\s+/g, ' ').trim(); if (!t) return;
      idx.push({ page: p.id, el, head: el.matches('h4') ? t : head, text: t, kind: el.matches('h4') ? 2 : 1 });
    });
  });
  idx.forEach(e => { e.n = norm(e.text); e.nh = norm(e.head + ' ' + document.getElementById(e.page).dataset.t); });
  const texts = Object.fromEntries(pages.map(p => [p.id, norm(p.dataset.t + ' ' + p.textContent)]));
  function snippet(text, words) {
    const n = norm(text); let pos = n.indexOf(words.join(' ')); if (pos < 0) pos = Math.min(...words.map(w => { const i = n.indexOf(w); return i < 0 ? 1e9 : i; }));
    let a = Math.max(0, pos - 60), b = Math.min(text.length, pos + 140);
    let out = (a > 0 ? '…' : '') + text.slice(a, b) + (b < text.length ? '…' : '');
    let html = '', on = norm(out), i = 0;
    const marks = [];
    words.forEach(w => { let k = on.indexOf(w); while (k >= 0) { marks.push([k, k + w.length]); k = on.indexOf(w, k + w.length); } });
    marks.sort((x, y) => x[0] - y[0]);
    for (const [m0, m1] of marks) { if (m0 < i) continue; html += esc(out.slice(i, m0)) + '<mark>' + esc(out.slice(m0, m1)) + '</mark>'; i = m1; }
    return html + esc(out.slice(i));
  }
  let res = [], sel = -1;
  function render(t) {
    if (!t) { sr.classList.remove('on'); q.setAttribute('aria-expanded', 'false'); return; }
    const stop = new Set(['de','da','do','das','dos','a','o','as','os','e','em','no','na','um','uma','para','por','com','que','como']);
    const stem = w => { let x = w.replace(/(ar|er|ir|es|s)$/, ''); return x.length >= 4 ? x : w.slice(0, Math.max(4, Math.min(w.length, 4))); };
    const raw = t.split(/\s+/).filter(Boolean), phrase = raw.join(' ');
    let words = raw.filter(w => !stop.has(w)); if (!words.length) words = raw;
    words = [...new Set(words.map(stem))];
    const scored = idx.map(e => {
      const inText = words.filter(w => e.n.includes(w)).length, inAll = words.filter(w => e.n.includes(w) || e.nh.includes(w)).length;
      if (!inText) return null;
      const full = inAll === words.length;
      return { e, full, score: (full ? 100 : 0) + inText * 6 + (e.n.includes(phrase) ? 30 : 0) + e.kind * 3 + (norm(document.getElementById(e.page).dataset.t).includes(phrase) ? 4 : 0) - e.text.length / 400 };
    }).filter(Boolean).filter(r => r.full || words.length > 1).sort((x, y) => y.score - x.score);
    res = scored;
    const seen = new Set(); res = res.filter(r => { const k = r.e.page + '|' + r.e.n; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 25);
    sel = res.length ? 0 : -1;
    sr.innerHTML = res.length ? '<div class="cnt">' + res.length + (res.length === 25 ? '+' : '') + ' resultado' + (res.length > 1 ? 's' : '') + '</div>' + res.map((r, i) => {
      const pg = document.getElementById(r.e.page);
      const where = esc(groupOf[r.e.page] || '') + ' › ' + esc(pg.dataset.t);
      const h = r.e.kind === 3 ? '' : '<span class="h">' + (r.e.head ? esc(r.e.head) : esc(pg.dataset.t)) + '</span>';
      return '<a href="#' + r.e.page + '" role="option" data-i="' + i + '"' + (i === 0 ? ' class="sel" aria-selected="true"' : '') + '><span class="w">' + where + '</span>' + h + '<span class="x">' + snippet(r.e.text, words) + '</span></a>';
    }).join('') : '<div class="vazio">Nada encontrado para essa busca. Tente outra palavra.</div>';
    sr.classList.add('on'); q.setAttribute('aria-expanded', 'true');
  }
  function go(i) {
    const r = res[i]; if (!r) return;
    sr.classList.remove('on'); q.setAttribute('aria-expanded', 'false'); q.blur();
    if (location.hash !== '#' + r.e.page) { location.hash = r.e.page; show(r.e.page); }
    const el = r.e.el; if (!el) return;
    setTimeout(() => { el.scrollIntoView({ block: 'center' }); el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); }, 30);
  }
  function mark(i) { sel = i; sr.querySelectorAll('a').forEach((a, k) => { a.classList.toggle('sel', k === i); a.setAttribute('aria-selected', String(k === i)); if (k === i) a.scrollIntoView({ block: 'nearest' }); }); }
  q.addEventListener('input', () => {
    const t = norm(q.value.trim()); let n = 0;
    links.forEach(a => { const hit = !t || texts[a.getAttribute('href').slice(1)].includes(t); a.classList.toggle('hide', !hit); if (hit) n++; });
    document.querySelectorAll('nav.side .grp').forEach(g => { g.style.display = g.querySelector('a:not(.hide)') ? '' : 'none'; });
    nores.style.display = n ? 'none' : 'block';
    render(t);
  });
  q.addEventListener('focus', () => { if (q.value.trim()) render(norm(q.value.trim())); });
  q.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' && res.length) { e.preventDefault(); mark((sel + 1) % res.length); }
    else if (e.key === 'ArrowUp' && res.length) { e.preventDefault(); mark((sel - 1 + res.length) % res.length); }
    else if (e.key === 'Enter') { e.preventDefault(); go(sel); }
    else if (e.key === 'Escape') { sr.classList.remove('on'); q.setAttribute('aria-expanded', 'false'); }
  });
  sr.addEventListener('mousedown', e => e.preventDefault());
  sr.addEventListener('click', e => { const a = e.target.closest('a[data-i]'); if (!a) return; e.preventDefault(); go(+a.dataset.i); });
  document.addEventListener('click', e => { if (!e.target.closest('.search')) { sr.classList.remove('on'); q.setAttribute('aria-expanded', 'false'); } });
  document.getElementById('menuBtn').addEventListener('click', e => { const on = document.body.classList.toggle('menu'); e.currentTarget.setAttribute('aria-expanded', String(on)); });
  document.getElementById('main').addEventListener('click', e => { const img = e.target.closest('figure img'); if (!img) return; lbImg.src = img.src; lbImg.alt = img.alt; lb.classList.add('on'); });
  lb.addEventListener('click', () => lb.classList.remove('on'));
  document.addEventListener('keydown', e => { if (e.key === 'Escape') { lb.classList.remove('on'); document.body.classList.remove('menu'); } });
}

/* O script carrega depois da página: rotula também as tabelas que já existem. */
for (const c of document.querySelectorAll('.stack td:not([data-l])')) { let i = 0, p = c; while ((p = p.previousElementSibling)) i += p.colSpan; c.dataset.l = c.closest('table').rows[0].cells[i]?.textContent || ''; }
