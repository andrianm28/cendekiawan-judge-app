import re, json, subprocess, wave, hashlib, sys, numpy as np, soundfile as sf
from kokoro_onnx import Kokoro
K=Kokoro('/tmp/claude-0/kokoro/kokoro-v1.0.onnx','/tmp/claude-0/kokoro/voices-v1.0.bin')
s=open('/tmp/claude-0/pw/record.mjs').read()
caps=re.findall(r"(?:setCap|cap)\('((?:[^'\\]|\\.)*)'", s)
caps+= [m for m in re.findall(r"\[\d, \d, '((?:[^'\\]|\\.)*)'\]", s)]
caps=[c.replace("\\'", "'") for c in caps]
INTRO="Welcome, judges. This short video shows how to score on the judging app for the Grand Finale of the AWS CendekiAwan Bedrock AI Solution."
FIX={
"You score all 20 teams. Your own category is shown at the top: you break its tie if the top two are exactly equal.":"You score all twenty teams. Your own category is shown at the top. If its top two teams are exactly equal, you break the tie.",
"Score the whole 5 minutes (slides + demo video). Give the highest level whose whole description is met.":"Score the whole five minutes, slides and demo video together. Give the highest level whose whole description is met.",
"If the operator pauses the slot (e.g. a video glitch), your timer pauses too.":"If the operator pauses the slot, for example when a video glitches, your timer pauses too.",
"Optional: a short private note to help you in deliberation.":"Optionally, add a short private note to help you in deliberation.",
"Behind? No problem: your unfinished sheet stays open. Finish and submit it; the next team opens after.":"Running behind? No problem. Your unfinished sheet stays open. Finish and submit it, and the next team opens after.",
"Submitted. The sheet is now locked; it can only be changed during the judges' deliberation.":"Submitted. The sheet is now locked. It can only be changed during the judges' deliberation.",
"Wi-Fi down? Keep scoring. Every tap is saved on the tablet first (\"Offline · saved on tablet\").":"Wi-Fi down? Keep scoring. Every tap is saved on the tablet first.",
"After the last team, the operator may open deliberation: you can then change a submitted score.":"After the last team, the operator may open deliberation. You can then change a submitted score.",
"Criterion 1 Real problem: is it a real problem for real people?":"Criterion one, Real problem. Is it a real problem for real people?",
"Criterion 2 Fresh idea: does it really need AI, and is it different from what people use today?":"Criterion two, Fresh idea. Does it really need AI, and is it different from what people use today?",
"Criterion 3 Built on AWS (13.5%): what does Amazon Bedrock do in the app?":"Criterion three, Built on AWS. What does Amazon Bedrock do in the app?",
"Criterion 4 Easy to use (13.5%): judged from the pre-recorded demo video (max 2 min).":"Criterion four, Easy to use. This is judged from the pre-recorded demo video, up to two minutes long.",
"Criterion 5 Clear impact (18.9%, the biggest): how does it help a real user? Judged from the pitch.":"Criterion five, Clear impact, has the biggest weight. How does it help a real user? This is judged from the pitch.",
"Criterion 6 Usable in real life: who could start using it?":"Criterion six, Usable in real life. Who could start using it?",
"Criterion 7 Can grow: who else, how many users, rough cost?":"Criterion seven, Can grow. Who else could use it, how many users, and at what rough cost?",
"Criterion 8 Clear pitch: easy to follow within 5:00. Any order is fine.":"Criterion eight, Clear pitch. Easy to follow, within five minutes. Any order is fine.",
}
def spoken(t):
    if t in FIX: return FIX[t]
    r=t
    for a,b in [("panel.cendekiawan.eliteacademy.id","panel dot cendekiawan dot elite academy dot I D"),("5:00","five-minute"),("(e.g. a video glitch)","for example, when a video glitches"),
                ("(13.5%)",""),("(18.9%, the biggest)",", the biggest weight,"),("(max 2 min)","of up to two minutes"),("(slides + demo video)","slides and demo video together"),
                ("(\"Offline · saved on tablet\")",""),("(or your own device before the event)","or on your own device before the event"),("Criterion ","Criterion "),
                ("Wi-Fi","Wi-Fi"),("YOUR","your"),("Submit score","Submit score"),("out of 100","out of a hundred"),("all 20","all twenty"),("8 criteria","eight criteria")]:
        r=r.replace(a,b)
    r=re.sub(r"Criterion (\d) ([A-Za-z ]+?)( ?,| ?:)", lambda m: f"Criterion {m.group(1)}, {m.group(2)}.", r)
    r=r.replace("five-minute timer","five-minute timer").replace(": ",". ").replace("  "," ")
    return r
out={}; lines={}
for i,t in enumerate([INTRO]+caps):
    sp=(spoken(t) if t!=INTRO else t).replace("CendekiAwan","Chendekiawan").replace("cendekiawan","chendekiawan")
    f=f"/tmp/claude-0/pw/narr/{hashlib.md5(t.encode()).hexdigest()[:10]}.wav"
    a,sr=K.create(sp,voice='af_heart',speed=1.0,lang='en-us')
    nz=np.where(np.abs(a)>0.01)[0]; a=a[max(0,nz[0]-int(.05*sr)):nz[-1]+int(.1*sr)]
    sf.write(f,a,sr,subtype='PCM_16'); d=len(a)/sr
    out[t]=round(d,2); lines[t]={"file":f,"spoken":sp,"dur":round(d,2)}
json.dump(out,open('/tmp/claude-0/pw/narr/durations.json','w'),indent=1)
json.dump(lines,open('/tmp/claude-0/pw/narr/lines.json','w'),indent=1)
for t,v in lines.items(): print(v['dur'], v['spoken'])
