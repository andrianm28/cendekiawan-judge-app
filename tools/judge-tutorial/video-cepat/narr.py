import json, subprocess, wave, re
S=json.load(open('/tmp/claude-0/pw/fast/script.json'))
def spoken(t):
    for a,b in [('5-minute','five-minute'),('all 8','all eight'),('out of 100','out of a hundred'),('"',''),('CendekiAwan','Chendekiawan')]: t=t.replace(a,b)
    return t
out={}
for s in S:
    f=f"/tmp/claude-0/pw/fast/narr/{s['id']}.wav"
    subprocess.run(["python3","-m","piper","-m","/tmp/claude-0/voices/en_US-lessac-high.onnx","--sentence-silence","0.2","-f",f],input=spoken(s['text']).encode(),check=True,capture_output=True)
    w=wave.open(f); d=w.getnframes()/w.getframerate(); w.close()
    out[s['id']]={'file':f,'dur':round(d,2)}; print(s['id'],round(d,2))
json.dump(out,open('/tmp/claude-0/pw/fast/narr/lines.json','w'),indent=1)
print('total speech',round(sum(v['dur'] for v in out.values()),1))
