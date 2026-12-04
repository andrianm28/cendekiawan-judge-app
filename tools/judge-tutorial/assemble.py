import glob, json, subprocess
from PIL import Image, ImageChops, ImageStat
O='/tmp/claude-0/pw/out'
fs=sorted(glob.glob(f'{O}/bar/*.png')); ims=[Image.open(f) for f in fs]; ch=[]
D=lambda a,b: ImageStat.Stat(ImageChops.difference(a,b)).mean[0]
for i in range(1,len(ims)-4):
    if D(ims[i],ims[i-1])>2 and D(ims[i+4],ims[i-1])>2: ch.append(i/10)
caps=json.load(open(f'{O}/captions.json'))['caps']
lines=json.load(open('/tmp/claude-0/pw/narr/lines.json'))
INTRO=[k for k in lines if k.startswith('Welcome')][0]
T=round(lines[INTRO]['dur']+1.6,2)  # title card length
last=-1; place=[]
for c in caps:
    v=next(x for x in ch if x>=c['t']-0.3 and x>last+0.5); last=v
    place.append((v, lines[c['text']]['file'], lines[c['text']]['dur'], c['text']))
for a,b in zip(place,place[1:]):
    if a[0]+0.2+a[2] > b[0]: print('OVERLAP', a[3][:40], round(a[0]+a[2]-b[0],2))
json.dump({'T':T,'place':place},open(f'{O}/place.json','w'),indent=1)
print('title',T, 'n',len(place)); [print(round(p[0],1),p[3][:50]) for p in place]

# ---- build audio + final video
import numpy as np, wave
def rd(f):
    w=wave.open(f); sr=w.getframerate(); a=np.frombuffer(w.readframes(w.getnframes()),'<i2').astype(np.float32)/32768; w.close(); return sr,a
body=float(subprocess.check_output(['ffprobe','-v','error','-show_entries','format=duration','-of','csv=p=0',f'{O}/judge-raw.webm']))
total=T+body
sr,_=rd(lines[INTRO]['file']); voice=np.zeros(int(total*sr)+sr)
def put(at,f):
    _,a=rd(f); s=int(at*sr); voice[s:s+len(a)]+=a
put(0.8, lines[INTRO]['file'])
for v,f,d,txt in place: put(T+v+0.15,f)
voice=voice/np.max(np.abs(voice))*0.89
w=wave.open(f'{O}/voice.wav','wb'); w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr); w.writeframes((voice*32767).astype('<i2').tobytes()); w.close()
subprocess.run(['python3','/tmp/claude-0/pw/music.py',str(total+1),f'{O}/music.wav'],check=True)
r=lambda *a: subprocess.run(list(a),check=True)
r('ffmpeg','-loglevel','error','-y','-loop','1','-t',str(T),'-i',f'{O}/title.png','-vf',f'format=yuv420p,fade=out:st={T-0.5}:d=0.5','-r','30','-c:v','libx264','-crf','20',f'{O}/title.mp4')
r('ffmpeg','-loglevel','error','-y','-i',f'{O}/judge-raw.webm','-vf','format=yuv420p','-c:v','libx264','-preset','medium','-crf','23','-r','30',f'{O}/judge-body.mp4')
open(f'{O}/list.txt','w').write("file title.mp4\nfile judge-body.mp4\n")
r('ffmpeg','-loglevel','error','-y','-f','concat','-i',f'{O}/list.txt','-c','copy',f'{O}/silent.mp4')
r('ffmpeg','-loglevel','error','-y','-i',f'{O}/silent.mp4','-i',f'{O}/voice.wav','-i',f'{O}/music.wav','-filter_complex',
  '[1:a]aresample=44100,aformat=channel_layouts=stereo,asplit=2[v1][v2];[2:a]volume=0.10[m];[m][v2]sidechaincompress=threshold=0.02:ratio=8:attack=20:release=400[md];[v1][md]amix=inputs=2:duration=first:normalize=0,loudnorm=I=-16:TP=-1.5:LRA=11[a]',
  '-map','0:v','-map','[a]','-c:v','copy','-c:a','aac','-ar','48000','-b:a','160k','-shortest','-movflags','+faststart',f'{O}/tutorial-vo.mp4')
print('built', total)
