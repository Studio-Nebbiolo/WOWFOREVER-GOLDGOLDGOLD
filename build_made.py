"""아이콘 툴팁에 쓰는 제작법 목록(made.js)을 만든다. 사용: python -I -X utf8 build_made.py <받은 자료를 둘 폴더>
제작법은 AHledger의 제작 자료(한국 양 진영)에서 재료와 개수만 가져온다. 시세는 넣지 않는다.
다른 자료 파일에 이름이나 아이콘이 없는 것은 Wowhead 한국어 툴팁에서 받는다.
"""
import re, sys, json, pathlib, urllib.request, urllib.parse, concurrent.futures as cf
work = pathlib.Path(sys.argv[1]); work.mkdir(parents=True, exist_ok=True); here = pathlib.Path(__file__).parent
PROF = {'Alchemy': '연금술', 'Blacksmithing': '대장기술', 'Engineering': '기계공학', 'Leatherworking': '가죽세공', 'Tailoring': '재봉술', 'Enchanting': '마법부여', 'Cooking': '요리', 'First Aid': '응급치료', 'Mining': '제련'}

def load(job):
    prof, side = job; p = work/f'{prof}_{side}.json'
    if not p.exists():
        u = f'https://api.ahledger.com/v1/crafting/forever.pvp.{side}.kr?profession={urllib.parse.quote(prof)}'
        p.write_bytes(urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'Mozilla/5.0'}), timeout=40).read())
    return prof, json.loads(p.read_bytes())['recipes']

made = {}
with cf.ThreadPoolExecutor(4) as ex:
    for prof, recipes in ex.map(load, [(p, s) for p in PROF for s in ('alliance', 'horde')]):
        for r in recipes:
            n = (r['result']['qtyMin'] + r['result']['qtyMax'])/2 or 1
            row = [PROF[prof], int(n) if n == int(n) else n, sorted([x['id'], x['qty']] for x in r['reagents']), r['recipe'].get('skillRequired') or 0]
            if row not in made.setdefault(r['result']['id'], []): made[r['result']['id']].append(row)
ids = {str(i) for i in made} | {str(x[0]) for rows in made.values() for r in rows for x in r[2]}
def have(name):
    d = {}
    for f in here.glob('*.js'):
        if f.name != 'made.js':
            for m in re.finditer(name + r'(?: = |, )(\{.*?\})', f.read_text(encoding='utf8')): d.update(json.loads(m[1]))
    return d
names, icons = have('ITEM_NAMES'), have('HERB_ICONS')
def tip(i):
    p = work/f'tip{i}.json'
    if not p.exists(): p.write_bytes(urllib.request.urlopen(urllib.request.Request(f'https://nether.wowhead.com/forever/tooltip/item/{i}?locale=ko', headers={'User-Agent': 'Mozilla/5.0'}), timeout=20).read())
    return i, json.loads(p.read_bytes())
with cf.ThreadPoolExecutor(5) as ex: got = dict(ex.map(tip, sorted(i for i in ids if i not in names or i not in icons)))
js = lambda d: json.dumps(d, ensure_ascii=False, separators=(',', ':'))
extra = ''.join(f'Object.assign(window.{v}, {js(d)});\n' for v, d in (
    ('ITEM_NAMES', {i: t['name'] for i, t in got.items() if i not in names}), ('HERB_ICONS', {i: t['icon'] for i, t in got.items() if i not in icons})) if d)
text = json.dumps(dict(sorted(made.items())), ensure_ascii=False, separators=(',', ':'))
(here/'made.js').write_text('// 제작품 id: [[전문기술, 나오는 개수, [[재료 id, 개수], ...], 어림한 숙련도], ...]. build_made.py가 만든다. 출처: AHledger\nwindow.MADE = ' + text + ';\n' + extra, encoding='utf8', newline='\n')
print('제작품', len(made), 'KB', len(text)//1024)
