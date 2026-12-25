"""제작 전문기술에 나오는 아이템의 한국어 이름과 아이콘을 crafts.js 로 만든다.
사용: python -I -X utf8 build_crafts.py <AHledger crafting JSON 폴더> <wago DB2 CSV 폴더> <items.js> <출력 crafts.js>
CSV: https://wago.tools/db2/{ItemSparse,Item,ManifestInterfaceData}/csv?build=1.60.1.71619 (ItemSparse는 &locale=koKR)
"""
import sys, re, json, csv, pathlib

pro, db, items, out = (pathlib.Path(p) for p in sys.argv[1:5])
csv.field_size_limit(10**8)
rows = lambda f: csv.DictReader(open(db/f, encoding='utf8'))
ko = {int(r['ID']): r['Display_lang'] for r in rows('sparse.csv')}
icon = {int(r['ID']): int(r['IconFileDataID']) for r in rows('item.csv')}
file = {int(r['ID']): r['FileName'].lower().replace('.blp', '') for r in rows('manifest.csv') if 'icons' in r['FilePath'].lower()}
ids = {}
for f in pro.glob('*_*.json'):
    for r in json.loads(f.read_text(encoding='utf8')).get('recipes') or []:
        for x in [r['result'], *r['reagents']]: ids[x['id']] = x['name']
ore = json.loads((out.parent/'ore.js').read_text(encoding='utf8').split('ORE_DATA = ')[1].rstrip(';\n'))
extra = {o['id'] for o in ore['herbs'].values()} | {i for o in ore['herbs'].values() for i, _ in o['extra']}
extra |= {16204, 11176, 11137, 16203, 16202, 11175, 11174, 11177, 20725, 248824, 7080, 12804, 15416, 18512, 15417, 8393, 14256, 8150, 15409, 14342, 12360, 12359, 12363, 11178, 14344, 14343, 8170, 15408, 8154, 4304, 11370}
have = json.loads(re.search(r'HERB_ICONS = (\{.*?\})', items.read_text(encoding='utf8'))[1])
# 도안 아이템 이름은 "도안: 제작품"이다. 거기 적힌 요구 숙련도가 실제 값이고, AHledger의 숙련도는 그보다 25~40 낮다.
PREFIX = {'도안', '도면', '설계도', '주문식', '조제법', '조리법', '설명서'}
kind = {int(r['ID']): r['ClassID'] for r in rows('item.csv')}
book = {}
for r in rows('sparse.csv'):
    a, _, b = r['Display_lang'].partition(':')
    if b and a in PREFIX and kind.get(int(r['ID'])) == '9' and int(r['RequiredSkillRank']): book.setdefault(b.strip(), [int(r['ID']), int(r['RequiredSkillRank'])])
made = set()
for f in pro.glob('*_*.json'):
    if not f.name.startswith('Alchemy'): made |= {r['result']['id'] for r in json.loads(f.read_text(encoding='utf8')).get('recipes') or []}
recipes = {i: book[ko[i]] for i in sorted(made) if ko.get(i) in book}
names = {i: ko[i] for i in sorted(set(ids) | extra) if re.search('[가-힣]', ko.get(i, ''))}
icons = {i: file[icon[i]] for i in sorted(set(ids) | extra) if str(i) not in have and icon.get(i) in file}
dump = lambda d: json.dumps(d, ensure_ascii=False, separators=(',', ':'))
out.write_text(f'// 제작품과 재료의 한국어 이름, 아이콘. build_crafts.py가 만든다. 출처: 와우 포에버 클라이언트(wago.tools)\nwindow.ITEM_NAMES = {dump(names)};\n// 제작품 id: [도안 아이템 id, 필요 숙련도]\nwindow.CRAFT_RECIPES = {dump(recipes)};\nObject.assign(window.HERB_ICONS, {dump(icons)});\n', encoding='utf8')
print('이름', len(names), '아이콘', len(icons), '도안', len(recipes), '이름 없음', len(set(ids) - set(names)))
