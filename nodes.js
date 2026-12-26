// 채집 지도 탭: 고른 약초와 광석의 자리를 두 대륙 전체 지도에 한꺼번에 찍는다.
window.NodeMap = () => {
  const { $, el, icon, store, COLORS } = window.App, KINDS = { herb: window.HERB_DATA, ore: window.ORE_DATA };
  // 두 대륙 사이의 빈 바다를 줄이려고 동부 왕국(지도 오른쪽)을 왼쪽으로 당긴다
  const PULL = 21, near = (b) => (b[0] > 55 ? [b[0] - PULL, b[1], b[2] - PULL, b[3]] : b);
  const terrain = { view: { x: 114, y: 94, w: 188, h: 162 }, ...Object.fromEntries(['over', 'fine'].map((k) => [k, window.TERRAIN[k].map((f) => ({ ...f, box: near(f.box) }))])) };
  const zones = new Map(), nodes = new Map(); // nodes: 'herb/blindweed' → { id, name, skill, kind, spots, by: 지역별 개수 }
  for (const [kind, data] of Object.entries(KINDS)) {
    for (const [slug, h] of Object.entries(data.herbs)) nodes.set(`${kind}/${slug}`, { id: h.id, name: h.name, skill: h.skill, kind, spots: [], by: [] });
    for (const raw of Object.values(data.whole || data.zones)) {
      const z = { ...raw, box: near(raw.box) };
      zones.set(z.slug, zones.get(z.slug) || z);
      const [l, t, r, b] = z.box;
      for (const [slug, { pins }] of Object.entries(z.herbs)) {
        const n = nodes.get(`${kind}/${slug}`); if (!n) continue;
        n.by.push([z, pins.length]);
        for (const [x, y] of pins) n.spots.push({ x: (l + (x / 100) * (r - l)) * 3, y: (t + (y / 100) * (b - t)) * 2, label: `${n.name} ${x}, ${y} · ${z.name}` });
      }
    }
  }
  for (const n of nodes.values()) n.by.sort((a, b) => b[1] - a[1]);

  const map = window.WorldMap($('nodes-map'), { onPick: (slug) => map.go(zones.get(slug)), terrain });
  map.places([...zones.values()].map((z) => ({ z, label: `${z.name} ${z.level || ''}` })));
  $('nodes-in').onclick = () => map.zoom(1.6); $('nodes-out').onclick = () => map.zoom(1 / 1.6); $('nodes-all').onclick = () => map.reset();

  // 고른 순서대로 색을 주고, 고른 동안에는 그 색을 지킨다. 열 가지가 넘으면 색상환을 돌며 만든다.
  const TONES = [3, 1, 2, 7, 4, 5, 6, 0, 8, 9].map((i) => COLORS[i]);
  const picked = new Map(store.get('nodes', [['herb/blindweed', TONES[0]]]).filter(([k]) => nodes.has(k)));
  const nextColor = () => { const used = new Set(picked.values()); for (const c of TONES) if (!used.has(c)) return c; for (let i = 0; ; i++) { const c = `hsl(${Math.round(i * 137.5) % 360} 85% ${i % 2 ? 72 : 58}%)`; if (!used.has(c)) return c; } };
  const boxes = new Map(), plain = (s) => s.replace(/\s+/g, '').toLowerCase(), shown = (k) => !boxes.get(k).parentElement.hidden;
  function draw() {
    store.set('nodes', [...picked]);
    for (const [k, box] of boxes) { box.checked = picked.has(k); box.parentElement.style.setProperty('--c', picked.get(k) || 'transparent'); }
    map.scatter([...picked].map(([k, color]) => ({ color, spots: nodes.get(k).spots })));
    $('nodes-sum').replaceChildren(...(picked.size ? [...picked].map(([k, color]) => {
      const n = nodes.get(k), dot = el('span', { className: 'dot' }); dot.style.background = color;
      return el('li', {}, el('span', { className: 'nm' }, dot, icon(n.id), el('strong', { textContent: n.name }), el('span', { className: 'dim', textContent: `${n.spots.length.toLocaleString()}곳` })),
        el('span', { className: 'spots' }, ...n.by.map(([z, c]) => el('button', { type: 'button', textContent: `${z.name} ${c}`, title: `${z.name} 보기`, onclick() { map.go(z); $('nodes-map').scrollIntoView({ block: 'nearest' }); } }))));
    }) : [el('li', { className: 'dim', textContent: '왼쪽에서 약초나 광석을 고르면 자리가 지도에 나옵니다.' })]));
  }
  for (const kind of Object.keys(KINDS)) {
    const list = [...nodes].filter(([, n]) => n.kind === kind && n.spots.length).sort((a, b) => a[1].skill - b[1].skill);
    $(`nodes-${kind}`).replaceChildren(...list.map(([k, n]) => {
      const box = el('input', { type: 'checkbox', onchange() { if (box.checked) picked.set(k, nextColor()); else picked.delete(k); draw(); } });
      boxes.set(k, box);
      return el('label', {}, box, icon(n.id), el('span', { textContent: n.name }), el('span', { className: 'dim', textContent: n.skill }));
    }));
    $(`nodes-${kind}-all`).onclick = () => { const seen = list.filter(([k]) => shown(k)), on = seen.some(([k]) => !picked.has(k)); for (const [k] of seen) { if (!on) picked.delete(k); else if (!picked.has(k)) picked.set(k, nextColor()); } draw(); };
  }
  // 찾기: 이름이나 나오는 지역으로 목록을 줄인다. 엔터를 누르면 첫 번째를 골라 지도에 찍는다.
  function find() {
    const q = plain($('nodes-find').value), hits = [];
    for (const [k, box] of boxes) {
      const n = nodes.get(k), hit = !q || plain(n.name).includes(q) || n.by.some(([z]) => plain(z.name).includes(q));
      box.parentElement.hidden = !hit;
      if (hit) hits.push(k);
    }
    for (const kind of Object.keys(KINDS)) $(`nodes-${kind}-all`).parentElement.hidden = !hits.some((k) => nodes.get(k).kind === kind);
    $('nodes-count').textContent = !q ? '' : hits.length ? `${hits.length}가지. 체크하면 지도에 나옵니다. 엔터는 ${nodes.get(hits[0]).name}` : '찾는 이름이나 지역이 없습니다';
    return q ? hits : [];
  }
  $('nodes-find').oninput = find;
  $('nodes-find').onkeydown = (e) => {
    if (e.key !== 'Enter' || e.isComposing) return; // 한글을 조합하는 중의 엔터는 넘긴다
    const [k] = find();
    if (k && !picked.has(k)) { picked.set(k, nextColor()); draw(); }
  };
  $('nodes-none').onclick = () => { picked.clear(); draw(); };
  draw();
  const first = [...boxes.values()].find((b) => b.checked), list = document.querySelector('.nodes-list'); // 고른 것이 목록에서 바로 보이게
  if (first) list.scrollTop = Math.max(0, first.parentElement.offsetTop - list.clientHeight / 2);
  return map;
};
