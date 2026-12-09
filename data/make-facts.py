#!/usr/bin/env python3
"""Build Quick facts (judge-visible, neutral) and screening notes (operator-only) for the Top 20.

Read-only on the screening folder. Writes two files, mode 600, that must NOT be committed:
  data/r1-facts-20.json  { entryId: [ {label, value}, ... ] }   neutral, checkable facts only
  data/r1-notes-20.json  { entryId: "text" }                    operator only: assessment summary

Usage: python3 data/make-facts.py [--screening DIR] [--top20 CSV] [--out-dir data]

Entry ids follow top20-to-entries.py (slug of "<university> <team>"), so they match the ids on prod.
Facts: category, university, deck pages, video length, whether the app link needs a login.
Login is read from the written per-team review (ev-full/<team>/review.md); when the review does not say, the fact is left out.
"""
import argparse, csv, json, os, re, sys

SCR = '/home/ubuntu/.kiro/crew/workspace/r1-screening'
ap = argparse.ArgumentParser()
ap.add_argument('--screening', default=SCR)
ap.add_argument('--top20', default=None)
ap.add_argument('--out-dir', default=os.path.dirname(os.path.abspath(__file__)))
a = ap.parse_args()
fin = os.path.join(a.screening, 'final')
top20 = a.top20 or os.path.join(fin, 'top20-for-judges.csv')

slug = lambda s: re.sub(r'[^A-Za-z0-9]+', '-', s).strip('-')
norm = lambda s: re.sub(r'[^a-z0-9]+', '', s.lower())
CAT = {'smart education': 'Smart Education', 'digital health': 'Digital Health', 'sustainable environment & climate': 'Sustainable Environment & Climate',
       'financial inclusion & sme empowerment': 'Financial Inclusion & SME Empowerment', 'govtech & social impact': 'GovTech & Social Impact'}

def mmss(sec):
    sec = round(float(sec)); return f'{sec // 60}:{sec % 60:02d}'

# Teams outside teams.json (late submission): neutral values taken by hand from final/thinksync/assessment.md.
MANUAL = {'umsthinksynctaskflow': dict(pages=9, video='4:12', login=False, cat='Smart Education')}

teams = json.load(open(os.path.join(a.screening, 'teams.json')))
dur = {r[0]: float(r[1]) for r in csv.reader(open(os.path.join(fin, 'durations.csv'))) if len(r) == 2}
assess = {norm(r['team']): r for r in csv.DictReader(open(os.path.join(a.screening, 'team-assessments.csv')))}
v7 = {norm(r['tim']): r for r in csv.DictReader(open(os.path.join(fin, 'final-scores-v7.csv')))}

# Checked by hand: final/gate-login-tests.md (Civic Zero needs a Cognito account); UTAR 777 opens a role hub with demo PINs, so the answer is not a plain yes/no and is left out.
LOGIN_OVERRIDE = {'utsuwucialloociviczero': True, 'utar777praklinik': 'skip'}

def login_from_review(key):
    if key in LOGIN_OVERRIDE: return None if LOGIN_OVERRIDE[key] == 'skip' else LOGIN_OVERRIDE[key]
    p = os.path.join(a.screening, 'ev-full', key, 'review.md')
    if not os.path.exists(p): return None
    txt = open(p, encoding='utf-8').read()
    lines = [l for l in txt.splitlines() if re.match(r'^\s*[-|]\s*A\d|^\|\s*(Easy|v2)', l) or 'login' in l.lower()]
    blob = ' '.join(lines).lower()
    no = re.search(r'tanpa (login|daftar|pendaftaran|akun)|tidak (perlu|butuh) (login|akun)|no login|without (a )?login', blob)
    yes = re.search(r'butuh (login|akun|daftar)|perlu (login|akun)|wajib (login|akun)|cognito|daftar akun|login diperlukan|harus (login|daftar)|requires? (a )?(login|account)', blob)
    if no and not yes: return False
    if yes and not no: return True
    return None

facts, notes, problems = {}, {}, []
for row in csv.DictReader(open(top20)):
    name, campus = row['tim'].strip(), row['kampus'].strip()
    key = norm(name)
    parts = [x.strip() for x in name.split(' - ')]
    uni, team = parts[0], (parts[1] if len(parts) > 1 else name)
    eid = slug(uni + ' ' + team)
    f = []
    cat = CAT.get(row['kategori'].strip().lower(), row['kategori'].strip())
    pages = video = login = None
    if key in teams:
        t = teams[key]; cat = CAT.get(t['row'][3].strip().lower(), cat)
        ev = json.load(open(os.path.join(a.screening, 'ev', key, 'ev.json')))
        m = re.search(r'Pages:\s+(\d+)', ev.get('pages', ''))
        pages = int(m.group(1)) if m else None
        sec = dur.get(key) or ev.get('dur')
        video = mmss(sec) if sec else None
        login = login_from_review(key)
    elif key in MANUAL:
        m = MANUAL[key]; pages, video, login, cat = m['pages'], m['video'], m['login'], m['cat']
    else:
        problems.append(f'{name}: no screening data')
    f.append({'label': 'Category', 'value': cat})
    f.append({'label': 'University', 'value': campus or uni})
    if pages: f.append({'label': 'Deck pages', 'value': str(pages)})
    if video: f.append({'label': 'Video length', 'value': video})
    if login is not None: f.append({'label': 'App link needs a login', 'value': 'Yes' if login else 'No'})
    facts[eid] = f

    # Operator-only note: the agent assessment. Never sent to judges.
    s, v = assess.get(key), v7.get(key)
    bits = []
    if v:
        bits.append(f"Screening v7: final rank {v['peringkat_final']}, objective rank {v['peringkat_objektif']}, corrected score {v['skor_terkoreksi']}.")
        crit = ['Clear impact', 'Built on AWS', 'Easy to use', 'Real problem', 'Fresh idea', 'Usable in real life', 'Can grow', 'Clear pitch']
        bits.append('Levels (1-4): ' + ', '.join((f'{c} {float(v[c]):.1f}' if re.fullmatch(r'[\d.]+', v[c]) else f'{c} {v[c]}') for c in crit if v.get(c)) + '.')
    elif key == 'umsthinksynctaskflow':
        bits.append('Screening: placed at final rank 20 by the owner (objective rank 54, score 69.4); see final/thinksync/assessment.md.')
    if s and s.get('flags'): bits.append('Flags: ' + s['flags'] + '.')
    if s and s.get('confidence'): bits.append('Assessor confidence: ' + s['confidence'] + '.')
    notes[eid] = ' '.join(bits)[:1900]

if problems or len(facts) != 20:
    print('PROBLEMS:', problems or f'{len(facts)} teams, expected 20'); sys.exit(1)
for fn, data in (('r1-facts-20.json', facts), ('r1-notes-20.json', notes)):
    p = os.path.join(a.out_dir, fn)
    with open(p, 'w') as fh: json.dump(data, fh, indent=1, ensure_ascii=False)
    os.chmod(p, 0o600)
    print('wrote', p, len(data), 'teams')
