"""요리를 상인에게 팔 때 받는 값(cook.js)을 만든다. 사용: python -I -X utf8 build_cook.py <wago DB2 CSV 폴더>
CSV: https://wago.tools/db2/ItemSparse/csv?build=1.60.1.71619 의 SellPrice. 요리 목록은 made.js에서 읽는다.
"""
import sys, re, csv, json, pathlib
here = pathlib.Path(__file__).parent; csv.field_size_limit(10**8)
made = json.loads(re.search(r'window\.MADE = (\{.*?\});', (here/'made.js').read_text(encoding='utf8'))[1])
ids = {i for i, rows in made.items() if any(r[0] == '요리' for r in rows)}
sell = {int(r['ID']): int(r['SellPrice']) for r in csv.DictReader(open(pathlib.Path(sys.argv[1])/'sparse.csv', encoding='utf8')) if r['ID'] in ids and int(r['SellPrice'])}
(here/'cook.js').write_text('// 요리 id: 상인이 1개를 사 주는 값(코퍼). build_cook.py가 만든다. 출처: 와우 포에버 클라이언트 1.60.1.71619\n'
    f'window.SHOP_SELL = {json.dumps(dict(sorted(sell.items())), separators=(",", ":"))};\n', encoding='utf8', newline='\n')
print(len(ids), '개 가운데 상인이 사 주는 것', len(sell), '개. 사 주지 않는 것:', sorted(ids - {str(i) for i in sell}))
