"""index.html의 js, css 주소 뒤 ?v= 값을 파일 내용의 해시로 맞춘다. 사용: python bump.py"""
import re, hashlib, pathlib
p = pathlib.Path(__file__).with_name('index.html'); raw = p.read_bytes().decode('utf8')
v = lambda f: hashlib.sha1((p.parent/f).read_bytes().replace(b'\r\n', b'\n')).hexdigest()[:8]
p.write_bytes(re.sub(r'((?:src|href)="([\w.]+\.(?:js|css))\?v=)\w+', lambda m: m[1] + (m[0].split('=')[-1] if m[0].split('=')[-1].startswith(v(m[2])) else v(m[2])), raw).encode('utf8'))
