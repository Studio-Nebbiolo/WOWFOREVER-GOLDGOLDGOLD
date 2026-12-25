"""MetaBot 약초 지도 페이지(HTML)를 herb-calc/data.js 로 변환한다.
사용: python -I -X utf8 build_data.py <html 폴더> <출력 data.js>
"""
import sys, re, json, html, math, pathlib

src, out = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])
# slug: (Blizzard item id, 필요 숙련, 한국어 이름, 보너스 검은 연꽃 대상 여부)
HERBS = {
 'peacebloom':(2447,1,'평온초',0),'silverleaf':(765,1,'은엽수잎',0),'earthroot':(2449,15,'뱀뿌리',0),
 'mageroyal':(785,50,'마법초',0),'briarthorn':(2450,70,'찔레가시',0),'stranglekelp':(3820,85,'갈래물풀',0),
 'bruiseweed':(2453,100,'생채기풀',0),'wild-steelbloom':(3355,115,'야생 철쭉',0),'grave-moss':(3369,120,'무덤이끼',0),
 'kingsblood':(3356,125,'왕꽃잎풀',0),'liferoot':(3357,150,'생명의 뿌리',0),'fadeleaf':(3818,160,'미명초잎',0),
 'goldthorn':(3821,170,'황금가시',0),'khadgars-whisker':(3358,185,'카드가의 수염',0),'wintersbite':(3819,195,'겨울서리풀',0),
 'firebloom':(4625,205,'화염초',0),'purple-lotus':(8831,210,'보라 연꽃',0),'arthas-tears':(8836,220,'아서스의 눈물',0),
 'sungrass':(8838,230,'태양풀',0),'blindweed':(8839,235,'실명초',0),'ghost-mushroom':(8845,245,'유령버섯',0),
 'gromsblood':(8846,250,'그롬의 피',1),'golden-sansam':(13464,260,'황금 산삼',1),'dreamfoil':(13463,270,'꿈풀',1),
 'mountain-silversage':(13465,280,'은초롱이',1),'plaguebloom':(13466,285,'역병초',1),'icecap':(13467,290,'얼음송이',1),
 'black-lotus':(13468,300,'검은 연꽃',0)}
ASPECT = 2/3  # 지역 지도 높이/너비

def unescape(raw):
    parts = re.findall(r'self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)', raw)
    return ''.join(json.loads('"'+p+'"') for p in parts)

def balanced(s, i):
    depth = 0; q = False; k = i
    while True:
        c = s[k]
        if q:
            if c == '\\': k += 1
            elif c == '"': q = False
        elif c == '"': q = True
        elif c == '[': depth += 1
        elif c == ']':
            depth -= 1
            if depth == 0: return s[i:k+1]
        k += 1

def dist(a, b): return math.hypot(a[0]-b[0], (a[1]-b[1])*ASPECT)

def tour(P):
    n = len(P)
    if n < 4: return list(range(n))
    D = [[dist(a, b) for b in P] for a in P]
    left = set(range(1, n)); T = [0]
    while left:
        j = min(left, key=D[T[-1]].__getitem__); left.remove(j); T.append(j)
    better = True; rounds = 0
    while better and rounds < 12:
        better = False; rounds += 1
        for i in range(n-1):
            a, b = T[i], T[i+1]; dab = D[a][b]
            for j in range(i+2, n - (i == 0)):
                c, d = T[j], T[(j+1) % n]
                if D[a][c] + D[b][d] < dab + D[c][d] - 1e-9:
                    T[i+1:j+1] = T[i+1:j+1][::-1]; b = T[i+1]; dab = D[a][b]; better = True
    return T

zones, scale = {}, {}
for slug in HERBS:
    raw = (src/f'{slug}.html').read_text(encoding='utf8')
    text = unescape(raw)
    i = text.index('"zones":[{"slug"') + 8
    lv = dict(re.findall(r'zones/([a-z-]+)"><bdi>[^<]*</bdi></a></th><td><span>([\d–]+)</span>', raw))
    for z in json.loads(balanced(text, i)):
        pins = [[z['pins'][k], z['pins'][k+1]] for k in range(0, len(z['pins']), 2)]
        zz = zones.setdefault(z['slug'], {'slug':z['slug'],'name':z['name'],'img':z['img'],'level':'','herbs':{}})
        zz['level'] = lv.get(z['slug'], zz['level'])
        zz['herbs'][slug] = {'pins':pins,'up':int(re.search(r'(\d+)', z['up'].replace(',','')).group(1)) if re.search(r'\d', z.get('up') or '') else 1}
        m = re.search(r'([\d,]+)', z.get('loopShort') or '')
        if m and len(z.get('route') or []) == len(pins) > 5:
            r = z['route']; L = sum(dist(pins[r[k]], pins[r[(k+1)%len(r)]]) for k in range(len(r)))
            scale.setdefault(z['slug'], []).append((len(pins), int(m.group(1).replace(',',''))/L*100))
for s, z in zones.items():
    v = sorted(x[1] for x in scale.get(s, [])); z['width'] = round(v[len(v)//2]) if v else None
    z['spread'] = round((v[-1]-v[0])/v[0]*100, 1) if v else None
    flat = [(h, k) for h, d in z['herbs'].items() for k in range(len(d['pins']))]
    T = tour([z['herbs'][h]['pins'][k] for h, k in flat])
    z['tour'] = [list(flat[t]) for t in T]

ko = {}
a = (src/'alchemy.html').read_text(encoding='utf8')
for slug, name in re.findall(r'href="/ko_KR/wow-forever/items/([a-z0-9-]+)"[^>]*>(?:(?!</a>).)*?<bdi[^>]*>([^<]+)</bdi>', a, flags=re.S): ko[slug] = html.unescape(name)
for slug, name in re.findall(r'"href":"/ko_KR/wow-forever/items/([a-z0-9-]+)"[^{}]{0,200}?"name":"([^"]+)"', unescape(a)): ko.setdefault(slug, name)
for s, h in HERBS.items(): ko[s] = h[2]

print('zones', len(zones), 'pins', sum(len(d['pins']) for z in zones.values() for d in z['herbs'].values()), 'names', len(ko))
for z in zones.values(): print(z['name'], z['slug'], z['level'], 'width', z['width'], 'spread%', z['spread'], {h:(len(d['pins']), d['up']) for h, d in z['herbs'].items()})
for z in zones.values(): z.pop('spread')
# 전체 지도에서의 지역 위치(왼쪽, 위, 오른쪽, 아래 %). 지역 상자는 대륙 지도 기준이라 전체 지도 기준으로 바꾼다.
wm = (src/'worldmap.html').read_text(encoding='utf8').replace('\\"', '"')
views = json.JSONDecoder().raw_decode(wm[wm.index('"views":[{') + 8:])[0]
by_id, by_img = {v['id']: v for v in views}, {v['img']: v for v in views}
for z in zones.values():
    v = by_img[z['img']]; b, c = v['box'], by_id[v['parent']]['box']
    f = lambda p, lo, hi: round(lo + p / 100 * (hi - lo), 3)
    z['box'] = [f(b[0], c[0], c[2]), f(b[1], c[1], c[3]), f(b[2], c[0], c[2]), f(b[3], c[1], c[3])]
data = {'fetched':'2026-12-25','herbs':{s:{'id':v[0],'skill':v[1],'name':v[2],'bonusLotus':bool(v[3]),'respawn':3600 if s=='black-lotus' else 300} for s, v in HERBS.items()},'zones':list(zones.values()),'ko':ko}
out.write_text('window.HERB_DATA = '+json.dumps(data, ensure_ascii=False, separators=(',',':'))+';\n', encoding='utf8')
