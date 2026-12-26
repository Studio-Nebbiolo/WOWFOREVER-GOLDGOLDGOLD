// 전체 지도: 휠·끌기·두 손가락 조작, 지역으로 부드럽게 이동. 좌표는 전체 지도(가로 300, 세로 200) 기준이다.
// terrain을 주면 양피지 지도 대신 위성 지형을 깔고, scatter로 여러 지역의 점을 한꺼번에 찍는다.
window.WorldMap = (host, { onPick, terrain }) => {
  const NS = 'http://www.w3.org/2000/svg', IMG = 'https://metabot.gg/web/wow-forever/maps/';
  const W = 300, H = 200, MIN_W = terrain ? 12 : 2.2;
  const ratio = () => (terrain && host.clientWidth ? host.clientHeight / host.clientWidth : H / W);
  // 대륙 지도는 [왼쪽, 위, 폭, 높이]로 놓고, 테두리 장식이 보이지 않게 땅 부분만 흐리게 오려 겹친다.
  const LANDS = [
    { id: 1414, box: [-18.6, 6.8, 63.4, 88.8], cut: [6, 11, 40, 86] },
    { id: 1415, box: [37.1, 8.2, 115.9, 86.9], cut: [63, 11, 93, 84] },
  ];
  const node = (t, a = {}, ...kids) => { const n = document.createElementNS(NS, t); for (const k in a) n.setAttribute(k, a[k]); n.append(...kids); return n; };
  // 지도 그림은 원본 크기의 <img>를 GPU 변환으로만 옮기고 키운다. SVG로 그리면 이동할 때 매번 다시 그려 끊긴다.
  const IW = 1002, IH = 668, pics = new Set();
  const place = (p) => {
    const k = host.clientWidth / view.w, [l, t, r, b] = p.box;
    p.el.style.transform = `translate(${(l * 3 - view.x + view.w / 2) * k}px, ${(t * 2 - view.y + (view.w * ratio()) / 2) * k}px) scale(${((r - l) * 3 * k) / p.w}, ${((b - t) * 2 * k) / p.h})`;
  };
  const image = (id, box, cls = '', w = IW, h = IH) => {
    const p = { box, w, h, el: Object.assign(new Image(w, h), { alt: '', className: `pic ${cls}`, referrerPolicy: 'no-referrer', draggable: false }) };
    p.drop = () => { pics.delete(p); p.el.remove(); };
    p.el.addEventListener('error', p.drop); p.el.src = typeof id === 'string' && id.includes('/') ? id : `${IMG}${id}.webp`; pics.add(p); return p;
  };
  const base = document.createElement('div'), zonePics = document.createElement('div'), shade = document.createElement('div');
  shade.className = 'shade';
  // 지형은 흐린 전체 그림을 먼저 깔고, 가까이 가면 보이는 곳의 선명한 조각만 받는다
  const fine = (terrain?.fine || []).map((f) => ({ ...f, pic: null })), canvas = terrain && document.createElement('canvas'), tip = terrain && document.createElement('div');
  let dots = [], sprites = new Map();
  if (terrain) for (const f of terrain.over) base.append(image(f.src, f.box, '', f.w, f.h).el);
  else base.append(image(947, [0, 0, 100, 100]).el);
  for (const { id, box, cut } of terrain ? [] : LANDS) {
    const p = image(id, box), f = (v, a, b) => ((v - a) / (b - a)) * 100;
    const fade = (dir, from, to) => `linear-gradient(${dir}, transparent ${from}%, #000 ${from + 5}%, #000 ${to - 5}%, transparent ${to}%)`;
    p.el.style.maskImage = `${fade('to right', f(cut[0], box[0], box[2]), f(cut[2], box[0], box[2]))}, ${fade('to bottom', f(cut[1], box[1], box[3]), f(cut[3], box[1], box[3]))}`;
    p.el.style.maskComposite = 'intersect'; base.append(p.el);
  }
  const places = node('g'), route = node('path', { class: 'route' }), pins = node('g');
  const svg = node('svg', { role: 'group', tabindex: 0, 'aria-label': '전체 지도. 방향키로 옮기고 더하기와 빼기로 확대, 축소합니다.' }, places, route, pins);
  host.replaceChildren(base, zonePics, ...(terrain ? [canvas, svg, tip] : [shade, svg]));
  if (terrain) { host.classList.add('terrain'); tip.className = 'map-tip'; tip.hidden = true; }

  const whole = () => (terrain ? { ...terrain.view, w: Math.max(terrain.view.w, terrain.view.h / ratio()) } : { x: W / 2, y: H / 2, w: W }); // 처음에 보이는 범위
  let view = whole(), zone = null, zonePic = null, raf = 0, marks = [];
  const px = () => host.clientWidth || 600;
  const clamp = (v) => {
    const w = Math.min(W, Math.max(MIN_W, v.w)), h = w * ratio();
    return { w, x: Math.min(W - w / 2, Math.max(w / 2, v.x)), y: h >= H ? H / 2 : Math.min(H - h / 2, Math.max(h / 2, v.y)) };
  };
  function set(v) {
    view = clamp(v);
    const h = view.w * ratio(), u = view.w / px();
    if (terrain) { sharpen(h, u); plot(h, u); tip.hidden = true; }
    svg.setAttribute('viewBox', `${view.x - view.w / 2} ${view.y - h / 2} ${view.w} ${h}`);
    svg.style.setProperty('--u', u);
    pics.forEach(place);
    const taken = []; // 이름이 겹치면 수익이 높은 지역 것만 남긴다
    for (const m of marks) {
      const box = { x: m.x / u, y: m.y / u, w: m.text.textContent.length * 6.5 + 4 };
      const free = m.width / u > (terrain ? 26 : 50) && !taken.some((o) => Math.abs(o.x - box.x) < o.w + box.w && Math.abs(o.y - box.y) < 17);
      if (free) taken.push(box);
      m.el.classList.toggle('named', free);
      m.el.classList.toggle('near', m.slug === zone?.slug && m.width / u > 200); // 가까이 가면 약초 점을 가리지 않게 숨긴다
      m.text.setAttribute('y', terrain ? m.y : m.y - 9 * u);
    }
    const close = zone && (zone.box[2] - zone.box[0]) * 3 / u > 120;
    route.style.display = pins.style.display = close ? '' : 'none';
  }

  function sharpen(h, u) {
    if ((3.57 / u) * devicePixelRatio < 90) return; // 지형 한 칸이 전체 그림의 해상도(64px)보다 꽤 크게 보일 때만
    for (const f of fine) {
      const [l, t, r, b] = f.box;
      if (f.pic || r * 3 < view.x - view.w / 2 || l * 3 > view.x + view.w / 2 || b * 2 < view.y - h / 2 || t * 2 > view.y + h / 2) continue;
      const p = f.pic = image(f.src, f.box, 'zone-pic', f.w, f.h);
      p.el.addEventListener('load', () => p.el.classList.add('on'));
      p.el.addEventListener('error', () => { f.pic = null; });
      zonePics.append(p.el);
    }
  }
  const radius = (u) => Math.min(6, Math.max(2.6, 2.2 + 0.5 / u));
  function plot(h, u) {
    const q = devicePixelRatio || 1, w = host.clientWidth, tall = host.clientHeight, g = canvas.getContext('2d'), R = radius(u);
    if (canvas.width !== Math.round(w * q) || canvas.height !== Math.round(tall * q)) { canvas.width = Math.round(w * q); canvas.height = Math.round(tall * q); }
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, canvas.width, canvas.height);
    for (const { color, spots } of dots) {
      const key = `${color}|${R.toFixed(1)}|${q}`; let s = sprites.get(key);
      if (!s) {
        if (sprites.size > 400) sprites.clear();
        s = document.createElement('canvas'); s.width = s.height = Math.ceil((R + 2) * 2 * q);
        const c = s.getContext('2d'); c.beginPath(); c.arc(s.width / 2, s.width / 2, R * q, 0, 7); c.fillStyle = color; c.fill(); c.lineWidth = 1.2 * q; c.strokeStyle = '#10160c'; c.stroke(); sprites.set(key, s);
      }
      for (const p of spots) {
        const x = (p.x - view.x + view.w / 2) / u, y = (p.y - view.y + h / 2) / u;
        if (x > -9 && y > -9 && x < w + 9 && y < tall + 9) g.drawImage(s, Math.round(x * q - s.width / 2), Math.round(y * q - s.width / 2));
      }
    }
  }
  // 가장 가까운 점의 이름과 좌표를 보여준다
  function hint(e) {
    const b = svg.getBoundingClientRect(), at = point(e), u = view.w / px(), reach = (radius(u) + (e.pointerType === 'mouse' ? 3 : 12)) * u;
    let best = null, near = reach;
    for (const { spots } of dots) for (const p of spots) { const d = Math.hypot(p.x - at.x, p.y - at.y); if (d <= near) { near = d; best = p; } }
    tip.hidden = !best; if (!best) return;
    tip.textContent = best.label;
    const x = (best.x - view.x) / u + b.width / 2, y = (best.y - view.y) / u + b.height / 2, half = tip.offsetWidth / 2;
    tip.style.left = `${Math.min(b.width - half - 4, Math.max(half + 4, x))}px`; tip.style.top = `${y < 46 ? y + 14 : y - 14 - tip.offsetHeight}px`;
  }
  if (terrain) {
    svg.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' && !e.buttons) hint(e); });
    svg.addEventListener('pointerleave', () => { tip.hidden = true; });
    svg.addEventListener('click', (e) => { if (moved <= 4) hint(e); });
  }

  // 멀리 갈 때는 물러났다가 다가가는 경로(van Wijk, Nuij 2003)
  function fly(to) {
    cancelAnimationFrame(raf); to = clamp(to);
    const a = view, dx = to.x - a.x, dy = to.y - a.y, d = Math.hypot(dx, dy), rho = 1.3;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || document.hidden) return set(to);
    let at, S;
    if (d < 1e-3) {
      S = Math.abs(Math.log(to.w / a.w)) / rho; if (S < 1e-4) return set(to);
      at = (s) => ({ x: to.x, y: to.y, w: a.w * Math.exp((Math.sign(to.w - a.w)) * rho * s) });
    } else {
      const r2 = rho * rho, b0 = (to.w ** 2 - a.w ** 2 + r2 * r2 * d * d) / (2 * a.w * r2 * d), b1 = (to.w ** 2 - a.w ** 2 - r2 * r2 * d * d) / (2 * to.w * r2 * d);
      const r0 = -Math.asinh(b0), r1 = -Math.asinh(b1); S = (r1 - r0) / rho;
      at = (s) => { const k = (a.w / (r2 * d)) * (Math.cosh(r0) * Math.tanh(rho * s + r0) - Math.sinh(r0)); return { x: a.x + k * dx, y: a.y + k * dy, w: (a.w * Math.cosh(r0)) / Math.cosh(rho * s + r0) }; };
    }
    const ms = Math.min(1600, Math.max(350, S * 420)), t0 = performance.now();
    const step = (now) => {
      const t = Math.min(1, Math.max(0, (now - t0) / ms)), e = t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2;
      if (t < 1) { set(at(e * S)); raf = requestAnimationFrame(step); } else set(to);
    };
    raf = requestAnimationFrame(step);
  }
  // 비출 범위. 구역으로 나눈 지역은 그 구역만
  const frame = ({ box: [l, t, r, b], focus: f }) => (f ? [l + (f[0] / 100) * (r - l), t + (f[1] / 100) * (b - t), l + (f[2] / 100) * (r - l), t + (f[3] / 100) * (b - t)] : [l, t, r, b]);
  const home = (z) => { const [l, t, r, b] = frame(z); return { x: ((l + r) / 2) * 3, y: t + b, w: (r - l) * 3 * 1.06 }; };
  const about = (p, k) => { const w = Math.min(W, Math.max(MIN_W, view.w / k)), q = w / view.w; return { w, x: p.x + (view.x - p.x) * q, y: p.y + (view.y - p.y) * q }; };
  const point = (e) => { const b = svg.getBoundingClientRect(), h = view.w * ratio(); return { x: view.x + ((e.clientX - b.left) / b.width - 0.5) * view.w, y: view.y + ((e.clientY - b.top) / b.height - 0.5) * h }; };

  svg.addEventListener('wheel', (e) => {
    if (e.deltaY > 0 && view.w >= W - 1e-6) return; // 끝까지 줄였으면 페이지가 스크롤되게 둔다
    e.preventDefault(); cancelAnimationFrame(raf);
    const dy = e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY;
    set(about(point(e), Math.exp(-Math.max(-150, Math.min(150, dy)) * 0.0022)));
  }, { passive: false });

  const touch = new Map(); let moved = 0;
  svg.addEventListener('pointerdown', (e) => { if (e.button) return; cancelAnimationFrame(raf); if (!touch.size) moved = 0; touch.set(e.pointerId, e); });
  window.addEventListener('pointermove', (e) => {
    const old = touch.get(e.pointerId); if (!old) return;
    const other = [...touch.values()].find((p) => p.pointerId !== e.pointerId), u = view.w / px();
    moved += Math.hypot(e.clientX - old.clientX, e.clientY - old.clientY);
    if (moved > 4) svg.classList.add('drag');
    if (other) {
      const gap = (p) => Math.hypot(p.clientX - other.clientX, p.clientY - other.clientY);
      const mid = { clientX: (e.clientX + other.clientX) / 2, clientY: (e.clientY + other.clientY) / 2 };
      set(about(point(mid), gap(e) / Math.max(1, gap(old))));
    }
    const share = other ? 0.5 : 1;
    if (moved > 4) set({ ...view, x: view.x - (e.clientX - old.clientX) * u * share, y: view.y - (e.clientY - old.clientY) * u * share });
    touch.set(e.pointerId, e);
  });
  for (const n of ['pointerup', 'pointercancel']) window.addEventListener(n, (e) => { touch.delete(e.pointerId); if (!touch.size) svg.classList.remove('drag'); });
  svg.addEventListener('dblclick', (e) => fly(about(point(e), 2)));
  svg.addEventListener('keydown', (e) => {
    const s = view.w * 0.15, go = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, -s], ArrowDown: [0, s] }[e.key];
    if (go) set({ ...view, x: view.x + go[0], y: view.y + go[1] });
    else if (e.key === '+' || e.key === '=') fly(about(view, 1.6)); else if (e.key === '-') fly(about(view, 1 / 1.6)); else return;
    e.preventDefault();
  });
  new ResizeObserver(() => set(view)).observe(host);
  set(view);

  return {
    // list: [{ z, label }] 지도에 표시할 지역
    places(list) {
      marks = list.map(({ z, label }) => {
        const h = home(z), text = node('text', { x: h.x }), tip = node('title'); text.textContent = z.name; tip.textContent = label;
        const g = node('g', { class: 'place' }, tip, node('circle', { cx: h.x, cy: h.y }), text);
        g.addEventListener('click', () => { if (moved <= 4) onPick(z.slug); });
        return { el: g, text, slug: z.slug, x: h.x, y: h.y, width: (frame(z)[2] - frame(z)[0]) * 3 };
      });
      places.replaceChildren(...marks.map((m) => m.el)); set(view);
    },
    show(z, dots) {
      const fresh = zone?.slug !== z.slug; zone = z;
      const at = (p) => [(z.box[0] + (p.x / 100) * (z.box[2] - z.box[0])) * 3, (z.box[1] + (p.y / 100) * (z.box[3] - z.box[1])) * 2];
      route.setAttribute('d', dots.length > 1 ? 'M' + dots.map((p) => at(p).map((v) => v.toFixed(3)).join(' ')).join('L') + 'Z' : '');
      pins.replaceChildren(...dots.map((p) => {
        const [cx, cy] = at(p), tip = node('title'); tip.textContent = p.label;
        return node('circle', { class: p.big ? 'pin big' : 'pin', cx, cy, fill: p.color }, tip);
      }));
      for (const m of marks) m.el.classList.toggle('on', m.slug === z.slug);
      if (!fresh) return set(view);
      if (zonePic) { const old = zonePic; old.el.classList.remove('on'); setTimeout(old.drop, 1700); }
      const pic = zonePic = image(z.img.match(/(\d+)\.webp/)[1], z.box, 'zone-pic');
      pic.el.addEventListener('load', () => { if (zonePic === pic) pic.el.classList.add('on'); });
      zonePics.append(pic.el); place(pic); fly(home(z));
    },
    clear() { zone = null; route.setAttribute('d', ''); pins.replaceChildren(); zonePic?.drop(); zonePic = null; fly({ x: W / 2, y: H / 2, w: W }); },
    scatter(list) { dots = list; set(view); },
    go(z) { fly(home(z)); },
    focus() { if (zone) fly(home(zone)); },
    reset() { fly(whole()); },
    zoom(k) { fly(about(view, k)); },
  };
};
