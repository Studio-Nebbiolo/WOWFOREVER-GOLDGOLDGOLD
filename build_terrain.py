"""채집 지도의 위성 지형(img/t/)과 놓을 자리(terrain.js)를 만든다. Pillow와 numpy가 필요하다.
사용: python -I -X utf8 build_terrain.py <작업 폴더>
지형 조각: https://wago.tools/api/casc/{번호}?version= (와우 포에버 클라이언트의 미니맵). 약초나 광석이 있는 지역에 걸치는 조각만 받는다.
"""
import csv, io, json, pathlib, re, struct, sys, time, urllib.request, concurrent.futures as cf
import numpy as np
from PIL import Image

V, T, SIDE, FINE, OVER = '1.60.1.71619', 1600/3, 4, 256, 64  # 버전, 조각 한 변(야드), 묶음 크기, 조각당 픽셀(선명/전체)
here, work = pathlib.Path(__file__).parent, pathlib.Path(sys.argv[1]); (work/'t').mkdir(parents=True, exist_ok=True)

def fetch(path, url):
    if path.exists() and path.stat().st_size: return path.read_bytes()
    for k in range(4):
        try: b = urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'}), timeout=40).read(); break
        except OSError:
            if k == 3: raise
            time.sleep(3*(k+1))
    path.write_bytes(b); return b
casc = lambda i: fetch(work/'t'/f'{i}.blp', f'https://wago.tools/api/casc/{i}?version={V}')

boxes = {}
for f, name in (('data.js', 'HERB_DATA'), ('ore.js', 'ORE_DATA')):
    s = (here/f).read_text(encoding='utf8'); d = json.JSONDecoder().raw_decode(s, s.index('{', s.index(name)))[0]
    for z in (d['zones'].values() if isinstance(d['zones'], dict) else d['zones']): boxes[re.findall(r'\d+', z['img'])[-1]] = z['box']
rows = csv.DictReader(io.StringIO(fetch(work/'uma.csv', f'https://wago.tools/db2/UiMapAssignment/csv?version={V}').decode('utf8')))
area = {r['UiMapID']: r for r in rows if r['OrderIndex'] == '0'}

out = here/'img'/'t'; out.mkdir(parents=True, exist_ok=True); made = {'over': [], 'fine': []}
for f in out.glob('*.webp'): f.unlink()
pool = cf.ThreadPoolExecutor(6)
for m, wdt in ((0, 775971), (1, 782779)):
    # 지역마다 게임 좌표와 사이트 지도 자리를 맞대어 조각 번호 → 지도 자리의 직선식을 구한다
    pts, keep = [], set()
    for z, b in boxes.items():
        r = area[z]
        if r['MapID'] != str(m): continue
        x0, y0, x1, y1 = (float(r[f'Region_{k}']) for k in (0, 1, 3, 4)); l, t, rr, bb = 32-y1/T, 32-x1/T, 32-y0/T, 32-x0/T
        pts += [(l, b[0], t, b[1]), (rr, b[2], bb, b[3])]
        keep |= {(x, y) for x in range(int(l), int(rr)+1) for y in range(int(t), int(bb)+1)}
    p = np.array(pts); fx, fy = np.polyfit(p[:, 0], p[:, 1], 1), np.polyfit(p[:, 2], p[:, 3], 1)
    print('대륙', m, '가장 큰 어긋남(지도 %)', abs(np.polyval(fx, p[:, 0])-p[:, 1]).max().round(3), abs(np.polyval(fy, p[:, 2])-p[:, 3]).max().round(3))
    b, o, tex = casc(wdt), 0, {}
    while o < len(b):
        tag, n = b[o:o+4][::-1], struct.unpack('<I', b[o+4:o+8])[0]
        if tag == b'MAID': v = struct.unpack(f'<{n//4}I', b[o+8:o+8+n]); tex = {(i % 64, i//64): v[i*8+7] for i in range(4096) if v[i*8+7]}
        o += 8+n
    tiles = {k: f for k, f in tex.items() if k in keep}
    def tile(kv):
        im = Image.open(io.BytesIO(casc(kv[1]))).convert('RGB'); return kv[0], im.resize((FINE, FINE), Image.LANCZOS)
    with cf.ThreadPoolExecutor(5) as ex: pics = dict(ex.map(tile, tiles.items()))
    def save(kind, name, x, y, w, h, px, q, jobs):
        im = Image.new('RGBA', (w*px, h*px))
        for (tx, ty), pic in pics.items():
            if x <= tx < x+w and y <= ty < y+h: im.paste(pic if px == FINE else pic.resize((px, px), Image.LANCZOS), ((tx-x)*px, (ty-y)*px))
        if not im.getbbox(): return
        jobs.append(pool.submit(im.save, out/f'{name}.webp', quality=q, method=4))
        made[kind].append({'src': f'img/t/{name}.webp', 'box': [round(float(c), 3) for c in (np.polyval(fx, x), np.polyval(fy, y), np.polyval(fx, x+w), np.polyval(fy, y+h))], 'w': w*px, 'h': h*px})
    jobs = []
    x0, y0, x1, y1 = min(k[0] for k in pics), min(k[1] for k in pics), max(k[0] for k in pics)+1, max(k[1] for k in pics)+1
    save('over', f'{m}', x0, y0, x1-x0, y1-y0, OVER, 60, jobs)
    for y in range(y0, y1, SIDE):
        for x in range(x0, x1, SIDE): save('fine', f'{m}-{x}-{y}', x, y, SIDE, SIDE, FINE, 55, jobs)
    for j in jobs: j.result()
(here/'terrain.js').write_text('// 채집 지도의 지형 그림과 놓을 자리(전체 지도의 %). build_terrain.py가 만든다.\nwindow.TERRAIN = '+json.dumps(made, separators=(',', ':'))+';\n', encoding='utf8', newline='\n')
print('선명한 조각', len(made['fine']), '전체 KB', sum(f.stat().st_size for f in out.iterdir())//1024, '큰 그림 KB', [(out/f'{m}.webp').stat().st_size//1024 for m in (0, 1)])
