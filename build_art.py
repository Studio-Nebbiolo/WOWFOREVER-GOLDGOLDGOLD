"""화면에 쓰는 그림(img/)과 아이템 등급, 줄파락 아이템 아이콘(art.js)을 만든다. Pillow가 필요하다.
사용: python -I -X utf8 build_art.py <작업 폴더> <wago DB2 CSV 폴더>
로딩 화면: https://wago.tools/api/casc/{번호}?download, 지역 그림: MetaBot.GG 지도. 없으면 작업 폴더에 내려받는다.
"""
import sys, re, csv, json, pathlib, urllib.request, concurrent.futures as cf
from PIL import Image

work, db = (pathlib.Path(p) for p in sys.argv[1:3])
here = pathlib.Path(__file__).parent; out = here/'img'; out.mkdir(exist_ok=True)
csv.field_size_limit(10**8)
rows = lambda f: csv.DictReader(open(db/f, encoding='utf8'))

def load(name, url):
    p = work/name
    if not p.exists():
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'}), timeout=40).read())
    return Image.open(p).convert('RGB')

def screen(i):
    # 새 로딩 화면은 위아래 회색 띠를, 옛 것은 나무 액자와 로고를 잘라 낸다
    im = load(f'blp/{i}.blp', f'https://wago.tools/api/casc/{i}?download'); a, b = (.166, .834) if i > 7000000 else (.262, .765)
    return im.crop((0, int(im.height*a), im.width, int(im.height*b)))

HERO = dict(alliance=7963776, horde=7963779, herb=7963783, alch=7963782, ore=7963781, dungeon=7963741, hunt=7963784, enchant=7963775, craft=7963777, trade=8423398, fish=6213070, aid=7950679)
DUNGEON = {'blackrock-depths': 131824, 'alcaz': 7963734, 'blackmaw': 7963784, 'dire-maul': 131835, 'monastery': 131852, 'maraudon': 131850, 'uldaman': 131876,
           'stockade': 131870, 'sunken-temple': 131872, 'kroldok': 7963780, 'shadowfang': 131869, 'stratholme': 131871, 'zulfarrak': 131885, 'lordaeron': 7963782, 'hyjal': 7963778}
for n, i in HERO.items(): screen(i).resize((1600, 608), Image.LANCZOS).save(out/f'hero-{n}.webp', quality=66, method=6)
for n, i in DUNGEON.items(): screen(i).resize((640, 244), Image.LANCZOS).save(out/f'dg-{n}.webp', quality=68, method=6)

# 지역 지도를 144x96으로 줄여 8칸씩 한 장에 모은다
zones = sorted(set(re.findall(r'maps/(\d+)\.webp', (here/'data.js').read_text(encoding='utf8') + (here/'ore.js').read_text(encoding='utf8'))), key=int)
with cf.ThreadPoolExecutor(6) as ex: maps = list(ex.map(lambda z: load(f'zones/{z}.webp', f'https://metabot.gg/web/wow-forever/maps/{z}.webp'), zones))
sheet = Image.new('RGB', (8*144, -(-len(zones)//8)*96))
for k, im in enumerate(maps): sheet.paste(im.resize((144, 96), Image.LANCZOS), (k % 8*144, k//8*96))
sheet.save(out/'zones.webp', quality=70, method=6)

have = set()
for f in ('items.js', 'crafts.js', 'trade.js'):
    for m in re.finditer(r'HERB_ICONS(?: = |, )(\{.*?\})', (here/f).read_text(encoding='utf8')): have |= {int(k) for k in json.loads(m[1])}
sparse = list(rows('sparse.csv'))
quality = {q: [int(r['ID']) for r in sparse if int(r['ID']) in have and r['OverallQualityID'] == str(q)] for q in (2, 3, 4, 5)}
dump = lambda d: json.dumps(d, ensure_ascii=False, separators=(',', ':'))
(here/'art.js').write_text(f'// 아이템 등급(2 고급, 3 희귀, 4 영웅, 5 전설), 지역 그림 순서. build_art.py가 만든다.\nwindow.ART = {{ quality: {dump(quality)}, zones: {dump(zones)} }};\n', encoding='utf8', newline='\n')
print('지역', len(zones), '등급', {k: len(v) for k, v in quality.items()}, 'KB', sum(p.stat().st_size for p in out.iterdir())//1024)
