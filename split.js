// 한 지역 안에서 캘 곳이 두 군데로 멀리 떨어져 있으면 구역으로 나눠 따로 계산한다. 자리는 가까운 중심 쪽에 속한다.
(() => {
  // 지역: [[주소에 붙는 이름, 표시 이름, 중심 x, 중심 y], ...]
  const SPLIT = { desolace: [['west', '서쪽', 31, 62], ['east', '동쪽', 52, 78]] };
  const nearest = (parts, [x, y]) => parts.reduce((a, b) => (Math.hypot(x - b[2], ((y - b[3]) * 2) / 3) < Math.hypot(x - a[2], ((y - a[3]) * 2) / 3) ? b : a));

  function split(zones) {
    return zones.flatMap((z) => {
      const parts = SPLIT[z.slug];
      return !parts ? [z] : parts.map((part) => {
        const herbs = {}, at = {}; // at: 원래 자리 번호 -> 구역 안의 번호
        for (const [h, v] of Object.entries(z.herbs)) {
          const pins = v.pins.filter((p) => nearest(parts, p) === part);
          if (!pins.length) continue;
          // 동시에 나와 있는 개수는 자리 수에 비례해 나눈다
          herbs[h] = { ...v, pins, up: Math.round((v.up * pins.length * 100) / v.pins.length) / 100 };
          at[h] = new Map(v.pins.map((p, i) => [i, pins.indexOf(p)]).filter(([, i]) => i >= 0));
        }
        const all = Object.values(herbs).flatMap((v) => v.pins), side = (k) => { const v = all.map((p) => p[k]); return [Math.min(...v), Math.max(...v)]; };
        const [l, r] = side(0), [t, b] = side(1), half = Math.max(r - l, b - t) / 2 + 4, x = (l + r) / 2, y = (t + b) / 2;
        return { ...z, slug: `${z.slug}-${part[0]}`, whole: z.slug, name: `${z.name} ${part[1]}`, part: part[1], center: [part[2], part[3]], herbs,
          focus: [x - half, y - half, x + half, y + half], // 지도에서 비출 범위(지역 그림의 %)
          ...(z.tour ? { tour: z.tour.filter(([h, k]) => at[h]?.has(k)).map(([h, k]) => [h, at[h].get(k)]) } : {}) };
      });
    });
  }

  if (typeof module !== 'undefined') module.exports = { split };
  else { const H = window.HERB_DATA; H.whole = H.zones; H.zones = split(H.zones); } // 채집 지도 탭은 나누지 않은 whole을 쓴다
})();
