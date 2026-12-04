# Calm royalty-free background bed, synthesised here (no samples): soft pad + gentle arpeggio.
import numpy as np, wave, sys
dur=float(sys.argv[1]); out=sys.argv[2]; sr=44100
n=int(dur*sr); t=np.arange(n)/sr
def note(m): return 440*2**((m-69)/12)
prog=[[60,64,67,71],[57,60,64,67],[53,57,60,64],[55,59,62,65]]  # Cmaj7 Am7 Fmaj7 G7(sus-ish)
bar=4.0
L=np.zeros(n); R=np.zeros(n)
for k in range(int(dur/bar)+1):
    ch=prog[k%4]; s=int(k*bar*sr); e=min(n,int((k+1)*bar*sr+sr)); 
    if s>=n: break
    tt=np.arange(e-s)/sr
    env=np.minimum(1,tt/1.2)*np.minimum(1,np.maximum(0,(bar+1-tt)/1.0))
    for j,m in enumerate(ch):
        f=note(m-12)
        v=(np.sin(2*np.pi*f*tt)+0.3*np.sin(2*np.pi*2*f*tt+0.5))*env*0.06
        det=np.sin(2*np.pi*f*1.003*tt)*env*0.04
        L[s:e]+=v+det*(j%2); R[s:e]+=v+det*((j+1)%2)
    # arpeggio, 8th notes
    for q in range(8):
        m=ch[[0,1,2,3,2,1,2,3][q]]+12; st=s+int(q*bar/8*sr); ln=int(0.9*sr)
        if st>=n: break
        en=min(n,st+ln); tt=np.arange(en-st)/sr
        a=np.exp(-tt*3.5)*np.minimum(1,tt/0.01)*0.05
        v=np.sin(2*np.pi*note(m)*tt)*a
        pan=0.35+0.3*(q%2)
        L[st:en]+=v*(1-pan); R[st:en]+=v*pan
    # soft bass
    f=note(ch[0]-24); e2=min(n,s+int(bar*sr)); tt=np.arange(e2-s)/sr
    b=np.sin(2*np.pi*f*tt)*np.exp(-tt*0.6)*0.08; L[s:e2]+=b; R[s:e2]+=b
fade=np.minimum(1,t/3)*np.minimum(1,(dur-t)/4)
st=np.stack([L*fade,R*fade],1); st/=np.max(np.abs(st))*1.05
w=wave.open(out,'wb'); w.setnchannels(2); w.setsampwidth(2); w.setframerate(sr); w.writeframes((st*32767).astype('<i2').tobytes()); w.close()
