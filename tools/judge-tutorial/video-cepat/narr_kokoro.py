import json, sys, soundfile as sf, numpy as np
from kokoro_onnx import Kokoro
K=Kokoro('/tmp/claude-0/kokoro/kokoro-v1.0.onnx','/tmp/claude-0/kokoro/voices-v1.0.bin')
VOICE=sys.argv[1] if len(sys.argv)>1 else 'af_heart'
S=json.load(open('/tmp/claude-0/pw/fast/script.json'))
def spoken(t):
    for a,b in [('5-minute','five-minute'),('all 8','all eight'),('out of 100','out of a hundred'),('"',''),('CendekiAwan','Chendekiawan')]: t=t.replace(a,b)
    return t
out={}
for s in S:
    a,sr=K.create(spoken(s['text']),voice=VOICE,speed=1.0,lang='en-us')
    nz=np.where(np.abs(a)>0.01)[0]; a=a[max(0,nz[0]-int(.05*sr)):nz[-1]+int(.1*sr)]
    f=f"/tmp/claude-0/pw/fast/narr/k_{s['id']}.wav"; sf.write(f,a,sr,subtype='PCM_16')
    out[s['id']]={'file':f,'dur':round(len(a)/sr,2)}; print(s['id'],out[s['id']]['dur'])
json.dump(out,open('/tmp/claude-0/pw/fast/narr/lines.json','w'),indent=1)
