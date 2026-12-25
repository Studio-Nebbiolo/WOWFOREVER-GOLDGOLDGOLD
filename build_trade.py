"""장인의 계약서, 상인 물건, 보급품 상자 자료를 trade.js 로 만든다.
사용: python -I -X utf8 build_trade.py <CraftsmansWrits.lua와 WaylaidCrates.lua 폴더> <wago DB2 CSV 폴더> <출력 trade.js>
Lua: https://github.com/kjhickman/Arbitrage (MIT, src 폴더). CSV는 build_crafts.py와 같다.
"""
import sys, re, json, csv, pathlib

lua, db, out = (pathlib.Path(p) for p in sys.argv[1:4])
csv.field_size_limit(10**8)
rows = lambda f: csv.DictReader(open(db/f, encoding='utf8'))
ko = {int(r['ID']): r['Display_lang'] for r in rows('sparse.csv')}
icon = {int(r['ID']): int(r['IconFileDataID']) for r in rows('item.csv')}
file = {int(r['ID']): r['FileName'].lower().replace('.blp', '') for r in rows('manifest.csv') if 'icons' in r['FilePath'].lower()}
tier = {'journeyman': 0, 'expert': 1, 'artisan': 2}
writs = [[int(a), tier[t], int(i), int(q)] for a, t, i, q in re.findall(r'\[(\d+)\]\s*=\s*\{\s*tier\s*=\s*"(\w+)",\s*itemID\s*=\s*(\d+),\s*quantity\s*=\s*(\d+)', (lua/'CraftsmansWrits.lua').read_text(encoding='utf8'))]
crates = [[int(m[1]), int(m[2]), [[int(a), int(b)] for a, b in re.findall(r'\{\s*(\d+),\s*(\d+)\s*\}', m[3])]] for m in re.finditer(r'\[(\d+)\]\s*=\s*\{\s*favor\s*=\s*(\d+),\s*bundles\s*=\s*\{(.*?)\}\s*,?\s*\}\s*,?\s*(?:\n|--)', (lua/'WaylaidCrates.lua').read_text(encoding='utf8'), re.S)]
assert len(writs) == 150 and len(crates) == 30
# [아이템, 상인 가격(코퍼), 상인, 곳, 한 번에 파는 수(0은 무제한), 호드 전용, 조건]
D = '다크문 유랑단이 열렸을 때만'
flips = [
    [16221, 16000, 'Qia', '여명의 설원 눈망루 마을', 1, 0], [16224, 20000, 'Lorelae Wintersong', '달의 숲', 1, 0],
    [18949, 2105, 'Joseph Moore', '언더시티', 1, 1], [13287, 2631, 'Tunkk', '아라시 고원', 1, 1], [6346, 421, 'Kithas', '오그리마', 1, 1],
    [12239, 7000, "Ogg'marr", '먼지진흙 습지대', 0, 1], [12251, 53800, 'Lhara', '다크문 유랑단', 1, 0, D], [12248, 32000, 'Lhara', '다크문 유랑단', 1, 0, D],
    [12810, 2000, 'Lhara', '다크문 유랑단', 2, 0, D], [13463, 400, 'Lhara', '다크문 유랑단', 2, 0, D], [11303, 3184, 'Lhara', '다크문 유랑단', 1, 0, D],
    [11027, 10000, 'Flik', '다크문 유랑단', 1, 0, D], [11026, 10000, 'Flik', '다크문 유랑단', 0, 0, D], [13311, 10000, 'Gnaz Blunderflame', '가시덤불 골짜기', 1, 0],
    [20754, 10000, 'Kania', '실리더스', 0, 0], [20755, 20000, 'Kania', '실리더스', 0, 0], [22308, 20000, 'Kania', '실리더스', 0, 0],
    [14635, 3000, 'Vendor-Tron 1000', '잊혀진 땅', 1, 0], [5643, 2000, 'Vendor-Tron 1000', '잊혀진 땅', 0, 0],
    [13941, 16000, 'Kelsey Yance', '가시덤불 골짜기 무법항', 0, 0], [8957, 842, 'Gikkix', '타나리스 가젯잔', 0, 0], [5483, 147, 'Grimtak', '듀로타', 0, 1],
]
favors = [[264206, 45], [264204, 45], [264202, 45], [264201, 45], [264205, 45], [264203, 45], [264211, 180], [264209, 180]]
crafts = (out.parent/'crafts.js').read_text(encoding='utf8')
have = json.loads(re.search(r'ITEM_NAMES = (\{.*?\});', crafts)[1])
pics = json.loads(re.search(r'HERB_ICONS, (\{.*?\})\)', crafts)[1]) | json.loads(re.search(r'HERB_ICONS = (\{.*?\})', (out.parent/'items.js').read_text(encoding='utf8'))[1])
ids = sorted({w[0] for w in writs} | {w[2] for w in writs} | {f[0] for f in flips} | {f[0] for f in favors} | {c[0] for c in crates} | {i for c in crates for i, _ in c[2]})
dump = lambda d: json.dumps(d, ensure_ascii=False, separators=(',', ':'))
out.write_text(f'''// 거래로 버는 방법의 자료. build_trade.py가 만든다. 계약서와 상자: kjhickman/Arbitrage(MIT). 이름과 아이콘: 와우 포에버 클라이언트(wago.tools).
Object.assign(window.ITEM_NAMES, {dump({i: ko[i] for i in ids if str(i) not in have})});
Object.assign(window.HERB_ICONS, {dump({i: file[icon[i]] for i in ids if str(i) not in pics and icon.get(i) in file})});
window.TRADE_DATA = {{
  // 등급별 [이름, 필요 레벨, 보상 평균 추정, 보상 상한] 코퍼. 상한은 12/8 공식 핫픽스, 평균은 핫픽스 전 평균을 상한 비율로 늘린 추정.
  tiers: [['수습', 10, 7000, 10000], ['숙련', 20, 18700, 25000], ['전문', 35, 45100, 60000]],
  // [계약서, 등급, 낼 물건, 개수]
  writs: {dump(writs)},
  // [아이템, 상인 가격, 상인, 곳, 한 번에 파는 수(0은 무제한), 호드 전용, 조건]
  flips: {dump(flips)},
  // [상자, 받는 호의, [[재료, 개수], ...]] 재료는 한 묶음만 채우면 된다
  crates: {dump(crates)},
  // [설계도, 필요한 호의]
  favors: {dump(favors)},
}};
''', encoding='utf8', newline='\n')
print('이름 없음', [i for i in ids if i not in ko], '아이콘 없음', [i for i in ids if str(i) not in pics and icon.get(i) not in file])
