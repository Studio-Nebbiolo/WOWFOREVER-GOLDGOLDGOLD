"""아이콘 툴팁에 쓰는 제작법 목록(made.js)을 만든다. 사용: python -I -X utf8 build_made.py <받은 자료를 둘 폴더> <wago DB2 CSV 폴더>
제작법은 AHledger의 제작 자료(한국·북미·유럽·중국 양 진영)에서 재료와 개수만 가져온다. 시세는 넣지 않는다.
제작 시간과 대기시간은 https://wago.tools/db2/{SpellMisc,SpellCastTimes,SpellCooldowns}/csv?build=1.60.1.71619 에서 읽는다.
다른 자료 파일에 이름이나 아이콘이 없는 것은 Wowhead 한국어 툴팁에서 받는다.
"""
import re, sys, csv, time, json, pathlib, urllib.request, urllib.parse, concurrent.futures as cf
work = pathlib.Path(sys.argv[1]); work.mkdir(parents=True, exist_ok=True); here = pathlib.Path(__file__).parent
PROF = {'Alchemy': '연금술', 'Blacksmithing': '대장기술', 'Engineering': '기계공학', 'Leatherworking': '가죽세공', 'Tailoring': '재봉술', 'Enchanting': '마법부여', 'Cooking': '요리', 'First Aid': '응급치료', 'Mining': '제련'}

def load(job):
    prof, side, region = job; p = work/(f'{prof}_{side}.json' if region == 'kr' else f'{prof}_{side}_{region}.json')
    for wait in (15, 30, 60, 0): # 요청이 잦으면 429로 막으므로 하나씩, 2초 간격으로 받는다
        if p.exists(): break
        time.sleep(2)
        u = f'https://api.ahledger.com/v1/crafting/forever.pvp.{side}.{region}?profession={urllib.parse.quote(prof)}'
        try: body = urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'Mozilla/5.0'}), timeout=40).read()
        except OSError:
            if not wait: raise
            time.sleep(wait); continue
        if 'recipes' in json.loads(body): p.write_bytes(body)
        else: time.sleep(wait)
    return prof, json.loads(p.read_bytes())['recipes']

made, spells = {}, set()
for job in [(p, s, g) for g in ('kr', 'us', 'eu', 'cn') for p in PROF for s in ('alliance', 'horde')]:
    prof, recipes = load(job)
    for r in recipes:
        spells.add(str(r['recipe']['spellId']))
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
# 포에버에서 새로 그린 장비는 render.worldofwarcraft.com에 아이콘이 없어 부위와 재질이 같은 그림으로 대신한다
PLAIN = {'belt': ('inv_belt_08', 'inv_belt_03', 'inv_belt_29', 'inv_belt_34'), 'boot': ('inv_boots_cloth_05', 'inv_boots_05', 'inv_boots_chain_01', 'inv_boots_plate_01'),
         'bracer': ('inv_bracer_07', 'inv_bracer_02', 'inv_bracer_16', 'inv_bracer_19'), 'chest': ('inv_chest_cloth_17', 'inv_chest_leather_08', 'inv_chest_chain', 'inv_chest_plate16'),
         'glove': ('inv_gauntlets_17', 'inv_gauntlets_05', 'inv_gauntlets_11', 'inv_gauntlets_31'), 'helm': ('inv_helmet_30', 'inv_helmet_41', 'inv_helmet_35', 'inv_helmet_25'),
         'pant': ('inv_pants_08', 'inv_pants_06', 'inv_pants_03', 'inv_pants_04'), 'shoulder': ('inv_shoulder_09', 'inv_shoulder_08', 'inv_shoulder_29', 'inv_shoulder_30')}
def plain(icon):
    if icon == 'inv_helm_armor_buckledhat_b_01_blue': return 'inv_helmet_30'
    if icon == 'inv_enchanting_modifiedcraftingreagent_indigo': return 'trade_engraving'
    m = re.match(r'inv_(belt|boot|bracer|chest|glove|helm|pant|shoulder).*_(cloth|leather|mail|plate)_\w+c60_', icon)
    return PLAIN[m[1]][('cloth', 'leather', 'mail', 'plate').index(m[2])] if m else icon
js = lambda d: json.dumps(d, ensure_ascii=False, separators=(',', ':'))
extra = ''.join(f'Object.assign(window.{v}, {js(d)});\n' for v, d in (
    ('ITEM_NAMES', {i: t['name'] for i, t in got.items() if i not in names}), ('HERB_ICONS', {i: plain(t['icon']) for i, t in got.items() if i not in icons} | {i: plain(v) for i, v in icons.items() if plain(v) != v})) if d)
csv.field_size_limit(10**8)
rows = lambda f: csv.DictReader(open(pathlib.Path(sys.argv[2])/f, encoding='utf8'))
base = {r['ID']: int(r['Base'])/1000 for r in rows('SpellCastTimes.csv')}
num = lambda x: int(x) if x == int(x) else x
cast = {r['SpellID']: num(base[r['CastingTimeIndex']]) for r in rows('SpellMisc.csv') if r['SpellID'] in spells}
wait = {r['SpellID']: num(round(max(int(r['RecoveryTime']), int(r['CategoryRecoveryTime']))/3.6e6, 2)) for r in rows('SpellCooldowns.csv') if r['SpellID'] in spells}
extra += '// 제작 시간(초, 3초인 것은 뺐다)과 다시 만들 때까지의 대기시간(시간). 주문 id 기준. 출처: 와우 포에버 클라이언트(wago.tools)\n'
extra += f'Object.assign(window.HERB_CAST, {js({k: v for k, v in sorted(cast.items()) if v != 3})});\nwindow.CRAFT_WAIT = {js({k: v for k, v in sorted(wait.items()) if v > 0.02})};\n'
text = json.dumps(dict(sorted(made.items())), ensure_ascii=False, separators=(',', ':'))
(here/'made.js').write_text('// 제작품 id: [[전문기술, 나오는 개수, [[재료 id, 개수], ...], 어림한 숙련도], ...]. build_made.py가 만든다. 출처: AHledger\nwindow.MADE = ' + text + ';\n' + extra, encoding='utf8', newline='\n')
print('제작품', len(made), 'KB', len(text)//1024)
