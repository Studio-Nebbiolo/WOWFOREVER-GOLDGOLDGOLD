// 가진 약초를 어떤 물약 몇 개에 나눠 쓸지 정하는 정수 계획. 브라우저와 Node 양쪽에서 쓴다.
(function (root) {
  const EPS = 1e-9;

  // max c·x, Ax <= b, 0 <= x <= u (b, u >= 0). 상한은 제약식으로 넣고 단체법으로 푼다.
  function simplex(c, A, b, u) {
    const n = c.length;
    const rows = A.map((r, i) => [...r, b[i]]);
    for (let j = 0; j < n; j++) {
      if (A.some((r, i) => r[j] > 0 && b[i] / r[j] <= u[j])) continue; // 다른 제약식이 이미 더 좁게 막는 상한은 넣지 않아도 답이 같다
      const r = new Array(n + 1).fill(0); r[j] = 1; r[n] = u[j]; rows.push(r);
    }
    const basis = rows.map((_, i) => n + i), out = c.map((_, j) => j);
    const z = [...c.map((v) => -v), 0];
    for (let iter = 0; iter < 5000; iter++) {
      let col = -1; // 처음엔 가장 크게 느는 열, 오래 돌면 순환을 막으려고 번호가 가장 작은 열(Bland)
      for (let j = 0; j < n; j++) {
        if (z[j] >= -EPS) continue;
        if (col < 0 || (iter < 500 ? z[j] < z[col] : out[j] < out[col])) col = j;
      }
      if (col < 0) break;
      let row = -1, best = Infinity;
      for (let i = 0; i < rows.length; i++) {
        if (rows[i][col] <= EPS) continue;
        const q = rows[i][n] / rows[i][col];
        if (q < best - EPS || (q < best + EPS && basis[i] < basis[row])) { best = q; row = i; }
      }
      if (row < 0) break;
      const R = rows[row], p = R[col];
      for (let j = 0; j <= n; j++) R[j] = j === col ? 1 / p : R[j] / p;
      for (const S of [...rows, z]) {
        if (S === R) continue;
        const f = S[col];
        if (f === 0) continue;
        for (let j = 0; j <= n; j++) S[j] = j === col ? -f * R[j] : S[j] - f * R[j];
      }
      [basis[row], out[col]] = [out[col], basis[row]];
    }
    const x = new Array(n).fill(0);
    basis.forEach((v, i) => { if (v < n) x[v] = rows[i][n]; });
    return x;
  }

  /* items: [{ gain, use: {재료 id: 1회 수량}, cap }]
     gain은 재료 약초를 그냥 파는 대신 1회 만들 때 더 버는 금액이다.
     stock: {재료 id: 가진 수량}. 반환: 각 item의 제작 횟수(정수)와 늘어난 금액. */
  function plan(items, stock, maxNodes = 50) {
    const idx = items.map((_, i) => i).filter((i) => items[i].gain > EPS && items[i].cap >= 1);
    const ids = [...new Set(idx.flatMap((i) => Object.keys(items[i].use)))];
    const c = idx.map((i) => items[i].gain);
    const A = ids.map((id) => idx.map((i) => items[i].use[id] || 0));
    const b = ids.map((id) => Math.max(0, Math.floor(stock[id] || 0)));
    const n = idx.length, dot = (x) => x.reduce((s, v, j) => s + v * c[j], 0);
    const full = items.map(() => 0);
    if (!n) return { counts: full, gain: 0, exact: true };

    // 소수 해를 내림한 뒤, 남은 약초로 이득이 큰 것부터 채워 쓸 만한 정수 해를 얻는다.
    const fill = (x, hi) => {
      const y = x.map((v) => Math.floor(v + 1e-6));
      const left = b.map((v, i) => v - A[i].reduce((s, a, j) => s + a * y[j], 0));
      for (const j of c.map((_, k) => k).sort((p, q) => c[q] - c[p])) {
        let k = hi[j] - y[j];
        for (let i = 0; i < b.length; i++) if (A[i][j]) k = Math.min(k, Math.floor(left[i] / A[i][j]));
        if (k > 0) { y[j] += k; for (let i = 0; i < b.length; i++) left[i] -= k * A[i][j]; }
      }
      return y;
    };

    const top = idx.map((i) => Math.floor(items[i].cap));
    let best = new Array(n).fill(0), bestV = 0, nodes = 0;
    const stack = [{ lo: new Array(n).fill(0), hi: top, bound: Infinity }];
    while (stack.length && nodes < maxNodes) {
      const { lo, hi, bound } = stack.pop();
      if (bound <= bestV + 0.5) continue; // 1쿠퍼 미만 차이는 같은 답으로 본다
      const rest = b.map((v, i) => v - A[i].reduce((s, a, j) => s + a * lo[j], 0));
      if (rest.some((v) => v < 0)) continue;
      nodes++;
      const x = simplex(c, A, rest, hi.map((h, j) => h - lo[j])).map((v, j) => v + lo[j]);
      const v = dot(x);
      if (v <= bestV + 0.5) continue;
      const y = fill(x, hi), yv = dot(y);
      if (yv > bestV) { best = y; bestV = yv; }
      let k = -1, far = 1e-6;
      x.forEach((t, j) => { const f = Math.abs(t - Math.round(t)); if (f > far) { far = f; k = j; } });
      if (k < 0) continue;
      const down = hi.slice(), up = lo.slice();
      down[k] = Math.floor(x[k]); up[k] = Math.floor(x[k]) + 1;
      stack.push({ lo, hi: down, bound: v }, { lo: up, hi, bound: v });
    }
    const exact = !stack.some((s) => s.bound > bestV + 0.5);
    idx.forEach((i, j) => { full[i] = best[j]; });
    return { counts: full, gain: bestV, exact };
  }

  /* (base + 물약 이익) / (hours + 제조 시간)이 가장 큰 조합. items에는 1회 제조 시간 time(시간 단위)이 더 있다.
     제조에 쓴 시간을 못 캔 값으로 쳐서 빼고, 나온 시간당 수익을 다시 넣어 값이 멈출 때까지 푼다(Dinkelbach).
     from은 답에 가까울 것 같은 시간당 수익이다. 어디서 시작해도 답은 같고, 가까우면 빨리 끝난다. */
  function planRate(items, stock, base, hours, from) {
    const sum = (n, k) => items.reduce((s, x, i) => s + n[i] * x[k], 0);
    let rate = hours ? from ?? base / hours : 0, res = null;
    for (let turn = 0; turn < 20; turn++) {
      const on = items.map((x, i) => i).filter((i) => items[i].gain - rate * items[i].time > 0);
      const p = plan(on.map((i) => ({ ...items[i], gain: items[i].gain - rate * items[i].time })), stock);
      const counts = new Array(items.length).fill(0);
      on.forEach((i, k) => { counts[i] = p.counts[k]; });
      const gain = sum(counts, 'gain'), craft = sum(counts, 'time'), next = hours ? (base + gain) / (hours + craft) : 0;
      if (res && next <= res.rate + 1e-9) break;
      res = { counts, gain, craft, rate: next, exact: p.exact };
      if (!hours) break;
      rate = next;
    }
    return res;
  }

  /* 제작품마다 재료를 사고 올리는 시간 setup(시간 단위)이 따로 드는 조합. 같은 제작품은 item.group이 같다.
     그 시간에 캐서 버는 것보다 적게 남는 제작품을 하나씩 빼고, 남은 것도 하나씩 빼 보며 시간당 수익이 오르면 뺀다. */
  function planSetup(items, stock, base, hours, setup) {
    if (!hours || !setup) return { ...planRate(items, stock, base, hours), setup: 0 };
    const solve = (ban, from) => {
      const on = items.map((_, i) => i).filter((i) => !ban.has(items[i].group)), sub = on.map((i) => items[i]);
      const tally = (r) => { const by = new Map(); r.counts.forEach((n, k) => { if (n) { const e = by.get(sub[k].group) || { gain: 0, time: setup }; e.gain += n * sub[k].gain; e.time += n * sub[k].time; by.set(sub[k].group, e); } }); return by; };
      let r = planRate(sub, stock, base, hours, from), by = tally(r);
      if (by.size) { r = planRate(sub, stock, base, hours + setup * by.size, from ?? r.rate); by = tally(r); }
      const counts = new Array(items.length).fill(0);
      on.forEach((i, k) => { counts[i] = r.counts[k]; });
      return { ...r, counts, by, setup: setup * by.size, rate: (base + r.gain) / (hours + r.craft + setup * by.size) };
    };
    let ban = new Set(), now = solve(ban);
    for (;;) {
      let worst = null, low = 0;
      for (const [g, e] of now.by) { const v = e.gain - now.rate * e.time; if (v < low) { low = v; worst = g; } }
      if (worst != null) { ban = new Set([...ban, worst]); now = solve(ban, now.rate); continue; }
      let better = null;
      for (const g of now.by.keys()) { const b = new Set([...ban, g]), r = solve(b, now.rate); if (r.rate > (better?.r.rate ?? now.rate) + 0.5) better = { b, r }; }
      if (!better) return now;
      ban = better.b; now = better.r;
    }
  }

  /* planSetup의 시간당 수익만 빠르게 어림한다. 캘 약초를 고르려고 여러 조합을 견줄 때 쓴다. 정수 해를 끝까지 찾지 않고
     소수 해를 내림해 채우며, 준비 시간만큼도 남지 않는 제작품을 하나씩 뺀다. */
  function quick(items, stock, base, hours, setup) {
    const ban = new Set();
    let rate = base / hours, top = rate;
    for (let turn = 0; turn < 24; turn++) {
      const on = items.filter((x) => !ban.has(x.group) && x.gain - rate * x.time > 0);
      const { counts } = plan(on.map((x) => ({ ...x, gain: x.gain - rate * x.time })), stock, 1), by = new Map();
      counts.forEach((n, k) => { if (n) { const e = by.get(on[k].group) || { gain: 0, time: setup }; e.gain += n * on[k].gain; e.time += n * on[k].time; by.set(on[k].group, e); } });
      let worst = null, low = 0, gain = 0, time = 0;
      for (const [g, e] of by) { const v = e.gain - rate * e.time; gain += e.gain; time += e.time; if (v < low) { low = v; worst = g; } }
      if (worst != null) { ban.add(worst); continue; }
      const now = (base + gain) / (hours + time);
      top = Math.max(top, now);
      if (now <= rate * 1.0001) break;
      rate = now;
    }
    return top;
  }

  const api = { plan, planRate, planSetup, quick, simplex };
  if (typeof module !== 'undefined') module.exports = api; else root.PotionPlanner = api;
})(typeof window === 'undefined' ? globalThis : window);
