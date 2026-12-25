// 여러 지점을 모두 도는 짧은 순환 동선(외판원 문제)의 근사 해. 브라우저와 Node 양쪽에서 쓴다.
(function (root) {
  /* 가까운 이웃만 보는 2-opt와 Or-opt로 다듬고, 이웃한 두 구간을 맞바꿔 흔든 뒤 다시 다듬기를 rounds번 되풀이한다.
     짧아졌을 때만 남긴다. 난수 씨앗을 고정해 같은 입력에는 늘 같은 동선이 나온다. dist(a, b)는 두 지점 사이 거리다. */
  function route(points, dist, rounds) {
    const n = points.length;
    if (n < 4) return points.slice();
    const D = new Float64Array(n * n);
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) D[i * n + j] = D[j * n + i] = dist(points[i], points[j]);
    const near = points.map((_, i) => { // 가장 가까운 지점 8개, 가까운 순서
      const best = [];
      for (let j = 0; j < n; j++) {
        if (j === i || (best.length === 8 && D[i * n + j] >= D[i * n + best[7]])) continue;
        let k = Math.min(best.length, 7);
        for (; k > 0 && D[i * n + best[k - 1]] > D[i * n + j]; k--) best[k] = best[k - 1];
        best[k] = j;
      }
      return best;
    });
    let seed = 20261225;
    const rnd = (m) => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return Math.floor((seed / 4294967296) * m); };

    let tour = Int32Array.from({ length: n }, (_, i) => i), spare = new Int32Array(n);
    const pos = Int32Array.from(tour), keep = new Int32Array(n);
    const next = (c) => tour[pos[c] + 1 === n ? 0 : pos[c] + 1], prev = (c) => tour[pos[c] === 0 ? n - 1 : pos[c] - 1];
    const queue = [], queued = new Uint8Array(n);
    const push = (...cs) => { for (const c of cs) if (!queued[c]) { queued[c] = 1; queue.push(c); } };

    function reverse(i, j) {
      for (; i < j; i++, j--) { const a = tour[i], b = tour[j]; tour[i] = b; pos[b] = i; tour[j] = a; pos[a] = j; }
    }
    // 묶음 seg(이동 방향 순서)를 빼서 이웃한 u -> v 사이에 u, seg..., v 순서로 넣는다.
    function move(seg, u) {
      const out = new Set(seg); let k = 0;
      for (let i = 0; i < n; i++) {
        const c = tour[i];
        if (out.has(c)) continue;
        spare[k++] = c;
        if (c === u) for (const s of seg) spare[k++] = s;
      }
      [tour, spare] = [spare, tour];
      for (let i = 0; i < n; i++) pos[tour[i]] = i;
    }

    // a에서 시작하는 줄어드는 이동 하나를 적용하고 줄어든 거리를 돌려준다. 없으면 0.
    function improve(a) {
      for (const fwd of [true, false]) {
        const b = fwd ? next(a) : prev(a), ab = D[a * n + b];
        for (const c of near[a]) { // 2-opt: a-b, c-d를 a-c, b-d로 바꾼다
          const g = ab - D[a * n + c];
          if (g <= 1e-9) break;
          const d = fwd ? next(c) : prev(c), gain = g + D[c * n + d] - D[b * n + d];
          if (gain <= 1e-9) continue;
          const [x, y] = fwd ? [a, c] : [b, d], i = Math.min(pos[x], pos[y]), j = Math.max(pos[x], pos[y]);
          reverse(i + 1, j); push(a, b, c, d);
          return gain;
        }
      }
      for (const fwd of [true, false]) { // Or-opt: a에서 시작하는 1~3개 묶음을 옮겨 a가 c와 붙게 한다
        const seg = [a];
        for (let len = 1; len <= 3 && len <= n - 3; len++) {
          if (len > 1) seg.push(fwd ? next(seg[len - 2]) : prev(seg[len - 2]));
          const e = seg[len - 1], p = fwd ? prev(a) : next(a), q = fwd ? next(e) : prev(e);
          const cut = D[p * n + a] + D[e * n + q] - D[p * n + q];
          for (const c of near[a]) {
            const ac = D[a * n + c];
            if (cut - ac <= 1e-9) break;
            if (seg.includes(c)) continue;
            // 묶음을 뺀 순환에서 c의 다음과 이전
            const after = next(c) === (fwd ? a : e) ? (fwd ? q : p) : next(c), before = prev(c) === (fwd ? e : a) ? (fwd ? p : q) : prev(c);
            for (const d of [after, before]) {
              const gain = cut - ac - D[e * n + d] + D[c * n + d];
              if (gain <= 1e-9) continue;
              if (d === after) move(seg, c); else move(seg.slice().reverse(), d);
              push(p, q, a, e, c, d);
              return gain;
            }
          }
        }
      }
      return 0;
    }
    const settle = () => {
      let sum = 0;
      while (queue.length) { const c = queue.pop(); queued[c] = 0; const g = improve(c); if (g) { sum += g; push(c); } }
      return sum;
    };

    for (let i = n - 1; i >= 0; i--) push(tour[i]);
    settle();
    if (n >= 8) for (let r = 0; r < rounds; r++) {
      keep.set(tour);
      const L = Math.min(30, (n - 2) >> 1), l1 = 1 + rnd(L), l2 = 1 + rnd(L), i = rnd(n - l1 - l2);
      const A = tour.slice(i, i + l1), B = tour.slice(i + l1, i + l1 + l2), p = tour[i === 0 ? n - 1 : i - 1], q = tour[(i + l1 + l2) % n];
      const [a, b, c, d] = [A[0], A[l1 - 1], B[0], B[l2 - 1]];
      const added = D[p * n + c] + D[d * n + a] + D[b * n + q] - D[p * n + a] - D[b * n + c] - D[d * n + q];
      tour.set(B, i); tour.set(A, i + l2);
      for (let k = i; k < i + l1 + l2; k++) pos[tour[k]] = k;
      push(p, a, b, c, d, q);
      if (settle() < added - 1e-9) { tour.set(keep); for (let k = 0; k < n; k++) pos[tour[k]] = k; }
    }
    return Array.from(tour, (i) => points[i]);
  }

  if (typeof module !== 'undefined') module.exports = { route }; else root.HerbRoute = { route };
})(typeof window === 'undefined' ? globalThis : window);
