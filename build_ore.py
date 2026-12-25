"""MetaBot 광맥 지도 페이지(HTML)를 ore.js 로 변환한다.
사용: python -I -X utf8 build_ore.py <광석 HTML 폴더> <worldmap.html> <출력 ore.js>
"""
import sys, re, json, math, pathlib

src, wm, out = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2]), pathlib.Path(sys.argv[3])
TAPS, ORE, RARE, RICH = 3, 4, 0.1, 0.5  # 광맥 하나당 채굴 횟수와 광석 수, 희귀 광맥 비율, 토륨 중 풍부한 광맥 비율(가정)
RARES = {'silver': 2775, 'gold': 2776, 'truesilver': 7911}
# 희귀 광맥은 바탕 광맥과 같은 자리에 대신 나온다. gems: 채굴 1회당 기대 수량(MetaBot, 클래식 데이터)
ORES = {
 'copper': (2770, 1, '구리 광석', [], {2835: .45*1.5, 774: .01, 1210: .01, 818: .01}),
 'tin': (2771, 65, '주석 광석', ['silver'], {2836: .41*1.5, 1529: .01, 1210: .01, 1705: .01, 1206: .01}),
 'iron': (2772, 125, '철 광석', ['silver', 'gold'], {2838: .4*2, 1529: .013, 1705: .01}),
 'mithril': (3858, 175, '미스릴 광석', ['gold', 'truesilver'], {7912: .4*2.5, 9262: .01}),
 'thorium': (10620, 245, '토륨 광석', ['truesilver'], {12365: .4*2, 12363: .029*RICH, 12364: .0075, 12799: .0075, 12361: .0075, 12800: .007}),
}
ASPECT = 2/3

def unescape(raw): return ''.join(json.loads('"'+p+'"') for p in re.findall(r'self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)', raw))
def dist(a, b): return math.hypot(a[0]-b[0], (a[1]-b[1])*ASPECT)

zones, scale = {}, {}
for slug in ORES:
    raw = (src/f'{slug}.html').read_text(encoding='utf8'); text = unescape(raw)
    lv = dict(re.findall(r'zones/([a-z-]+)"><bdi>[^<]*</bdi></a></th><td><span>([\d–]+)</span>', raw))
    for z in json.JSONDecoder().raw_decode(text, text.index('"zones":[{"slug"') + 8)[0]:
        pins = [[z['pins'][k], z['pins'][k+1]] for k in range(0, len(z['pins']), 2)]
        zz = zones.setdefault(z['slug'], {'slug': z['slug'], 'name': z['name'], 'img': z['img'], 'level': '', 'herbs': {}})
        zz['level'] = lv.get(z['slug'], zz['level'])
        zz['herbs'][slug] = {'pins': pins, 'up': int(re.search(r'\d+', z['up'].replace(',', ''))[0]) if re.search(r'\d', z.get('up') or '') else 1}
        m = re.search(r'([\d,]+)', z.get('loopShort') or '')
        if m and len(z.get('route') or []) == len(pins) > 5:
            r = z['route']; L = sum(dist(pins[r[k]], pins[r[(k+1) % len(r)]]) for k in range(len(r)))
            scale.setdefault(z['slug'], []).append(int(m[1].replace(',', ''))/L*100)
w = wm.read_text(encoding='utf8').replace('\\"', '"')
views = json.JSONDecoder().raw_decode(w[w.index('"views":[{') + 8:])[0]
by_id, by_img = {v['id']: v for v in views}, {v['img']: v for v in views}
for s, z in list(zones.items()):
    v = sorted(scale.get(s, []))
    if not v or z['img'] not in by_img: print('제외', z['name'], {h: len(d['pins']) for h, d in z['herbs'].items()}); del zones[s]; continue
    z['width'] = round(v[len(v)//2])
    z['tour'] = [[h, k] for h, d in z['herbs'].items() for k in range(len(d['pins']))]
    v = by_img[z['img']]; b, c = v['box'], by_id[v['parent']]['box']
    f = lambda p, lo, hi: round(lo + p / 100 * (hi - lo), 3)
    z['box'] = [f(b[0], c[0], c[2]), f(b[1], c[1], c[3]), f(b[2], c[0], c[2]), f(b[3], c[1], c[3])]
herbs = {}
for s, (i, skill, name, rares, gems) in ORES.items():
    keep = 1 - (RARE if rares else 0)
    extra = [[RARES[r], round(ORE*RARE/len(rares), 4)] for r in rares] + [[g, round(q*TAPS*keep, 4)] for g, q in gems.items() if q]
    herbs[s] = {'id': i, 'skill': skill, 'name': name, 'respawn': 1650, 'per': round(ORE*keep, 3), 'extra': extra}
out.write_text('// 광맥 좌표와 광맥 하나당 기대 수량. build_ore.py가 만든다. 출처: MetaBot.GG\nwindow.ORE_DATA = '+json.dumps({'herbs': herbs, 'zones': list(zones.values())}, ensure_ascii=False, separators=(',', ':'))+';\n', encoding='utf8')
print(len(zones), '지역', sum(len(d['pins']) for z in zones.values() for d in z['herbs'].values()), '지점')
print(json.dumps(herbs, ensure_ascii=False))
