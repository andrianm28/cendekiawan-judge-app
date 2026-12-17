"""Build the door prize wheel: finalists + optional public sign-ups -> index.html (offline + web).
Usage: python3 build.py   (run from any dir; paths are relative to this file)"""
import base64, json, pathlib, time
here = pathlib.Path(__file__).resolve().parent
root = here  # put daftar-peserta-finalis.tsv / peserta-umum.tsv next to this file (not committed: personal data)
t = (here/'template.html').read_text()
t = t.replace('''  return txt.split(/\\r?\\n/).map(l => l.split(/\\t|\\s*,\\s*(?=[^,]*,[^,]*$)|;/)).map(c => c.map(s => (s||"").trim()))''','''  return txt.split(/\\r?\\n/).map(l => l.includes("\\t") ? l.split("\\t") : l.split(/[,;]/)).map(c => c.map(s => (s||"").trim()))''')
t = t.replace('''  if(!$("overlay").hidden){ if(e.key === "Enter"){ e.preventDefault(); closeWinner(true) } return }''','''  if(!$("overlay").hidden){ if(e.code === "Space") e.preventDefault(); if(e.key === "Enter" && !e.target.matches("button")){ e.preventDefault(); closeWinner(true) } return }''')
assert 'l.includes' in t and 'e.code === "Space") e.preventDefault()' in t
def uri(f): return 'data:image/png;base64,' + base64.b64encode((here.parent.parent/'docs'/'materi'/f'{f}-white.png').read_bytes()).decode()
t = t.replace('__LOGO_CK__', uri('cendekiawan')).replace('__LOGO_EL__', uri('elitery')).replace('__LOGO_AWS__', uri('aws'))
def read(p, default_campus):
    out = []
    if not p.exists(): return out
    for line in p.read_text().splitlines():
        if not line.strip() or line.startswith('#'): continue
        c = [x.strip() for x in (line.split('\t') if '\t' in line else line.split(','))] + ['', '']
        out.append({'name': ' '.join(c[0].split()), 'campus': c[1] or default_campus, 'team': c[2]})
    return out
ppl, seen = [], set()
umum = [{'name': p['name'], 'campus': 'Public', 'team': p['team'] if p['campus'] == 'Public' else p['campus']} for p in read(root/'peserta-umum.tsv', 'Public')]
for p in read(root/'daftar-peserta-finalis.tsv', '') + umum:
    k = (p['name'].lower(), p['campus'], p['team'])
    if k in seen: continue
    seen.add(k); ppl.append(p)
t = t.replace('__DATA__', json.dumps(ppl, ensure_ascii=False)).replace('__DATA_VERSION__', str(int(time.time())))
full = '<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n' + t.replace('<div class="app">', '</head>\n<body>\n<div class="app">', 1) + '\n</body>\n</html>\n'
(root/'doorprize-wheel-offline.html').write_text(full)
from collections import Counter
print(len(ppl), 'names', dict(Counter(p['campus'] for p in ppl)))
