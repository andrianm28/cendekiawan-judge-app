import glob, json, subprocess, sys, wave, numpy as np
from PIL import Image, ImageChops, ImageStat
O='/tmp/claude-0/pw/fast/out'
subprocess.run(['rm','-rf',f'{O}/bar']); subprocess.run(['mkdir','-p',f'{O}/bar'])
subprocess.run(['ffmpeg','-loglevel','error','-i',f'{O}/judge-raw.webm','-vf','fps=10,crop=1180:140:0:820,scale=295:35,format=gray',f'{O}/bar/%05d.png'],check=True)
fs=sorted(glob.glob(f'{O}/bar/*.png')); ims=[Image.open(f) for f in fs]; ch=[]
D=lambda a,b: ImageStat.Stat(ImageChops.difference(a,b)).mean[0]
for i in range(1,len(ims)-4):
    if D(ims[i],ims[i-1])>2 and D(ims[i+4],ims[i-1])>2: ch.append(i/10)
caps=json.load(open(f'{O}/captions.json'))['caps']
L=json.load(open('/tmp/claude-0/pw/fast/narr/lines.json'))
# optional external voice (ElevenLabs): dir with <id>.wav/mp3 per line
EXT=sys.argv[1] if len(sys.argv)>1 else None
def src(i):
    if EXT:
        g=glob.glob(f'{EXT}/{i}.*'); 
        if g: return g[0]
    return L[i]['file']
T=round(L['intro']['dur']+1.6,2)
last=-1; place=[]
for c in caps:
    v=next(x for x in ch if x>=c['t']-0.3 and x>last+0.5); last=v; place.append((v,c['id']))
json.dump({'T':T,'place':place},open(f'{O}/place.json','w'),indent=1)
print('title',T); [print(round(v,1),i) for v,i in place]
SR=44100
def rd(f):
    raw=subprocess.check_output(['ffmpeg','-loglevel','error','-i',f,'-ac','1','-ar',str(SR),'-f','s16le','-']); return np.frombuffer(raw,'<i2').astype(np.float32)/32768
body=float(subprocess.check_output(['ffprobe','-v','error','-show_entries','format=duration','-of','csv=p=0',f'{O}/judge-raw.webm']))
total=T+body; voice=np.zeros(int((total+2)*SR))
def put(at,f):
    a=rd(f); s=int(at*SR); voice[s:s+len(a)]+=a[:len(voice)-s]; return len(a)/SR
put(0.8,src('intro'))
ends=[]
for v,i in place: ends.append((i,T+v+0.15,T+v+0.15+put(T+v+0.15,src(i))))
for a,b in zip(ends,ends[1:]):
    if a[2]>b[1]: print('OVERLAP',a[0],round(a[2]-b[1],2))
voice=voice/np.max(np.abs(voice))*0.89
w=wave.open(f'{O}/voice.wav','wb'); w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes((voice*32767).astype('<i2').tobytes()); w.close()
subprocess.run(['python3','/tmp/claude-0/pw/music.py',str(total+1),f'{O}/music.wav'],check=True)
r=lambda *a: subprocess.run(list(a),check=True)
r('ffmpeg','-loglevel','error','-y','-loop','1','-t',str(T),'-i',f'{O}/title.png','-vf',f'format=yuv420p,fade=out:st={T-0.5}:d=0.5','-r','30','-c:v','libx264','-crf','20',f'{O}/title.mp4')
r('ffmpeg','-loglevel','error','-y','-i',f'{O}/judge-raw.webm','-vf','format=yuv420p','-c:v','libx264','-preset','medium','-crf','23','-r','30',f'{O}/judge-body.mp4')
open(f'{O}/list.txt','w').write("file title.mp4\nfile judge-body.mp4\n")
r('ffmpeg','-loglevel','error','-y','-f','concat','-i',f'{O}/list.txt','-c','copy',f'{O}/silent.mp4')
r('ffmpeg','-loglevel','error','-y','-i',f'{O}/silent.mp4','-i',f'{O}/music.wav','-filter_complex','[1:a]volume=0.25,loudnorm=I=-20:TP=-1.5[a]','-map','0:v','-map','[a]','-c:v','copy','-c:a','aac','-ar','48000','-b:a','160k','-shortest','-movflags','+faststart',f'{O}/music-only.mp4')
r('ffmpeg','-loglevel','error','-y','-i',f'{O}/silent.mp4','-i',f'{O}/voice.wav','-i',f'{O}/music.wav','-filter_complex',
  '[1:a]aresample=44100,aformat=channel_layouts=stereo,asplit=2[v1][v2];[2:a]volume=0.10[m];[m][v2]sidechaincompress=threshold=0.02:ratio=8:attack=20:release=400[md];[v1][md]amix=inputs=2:duration=first:normalize=0,loudnorm=I=-16:TP=-1.5:LRA=11[a]',
  '-map','0:v','-map','[a]','-c:v','copy','-c:a','aac','-ar','48000','-b:a','160k','-shortest','-movflags','+faststart',f'{O}/brief-vo.mp4')
print('built',round(total,2))
