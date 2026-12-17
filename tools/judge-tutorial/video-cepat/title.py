from PIL import Image, ImageDraw, ImageFont
import sys
W,H=1180,960
im=Image.new('RGB',(W,H),(15,27,45)); d=ImageDraw.Draw(im)
P='/mnt/project-files/peserta/'
logo=Image.open(P+'cendekiawan-white.png').convert('RGBA'); logo.thumbnail((420,140)); im.paste(logo,((W-logo.width)//2,200),logo)
f=lambda s,w='Bold': ImageFont.truetype(f'/usr/share/fonts/opentype/inter/Inter-{w}.otf',s)
def c(y,t,font,fill):
    w=d.textlength(t,font=font); d.text(((W-w)/2,y),t,font=font,fill=fill)
c(400,'JUDGE VIDEO BRIEF',f(30),(255,153,0))
c(450,'How to score in 3 steps',f(52),(255,255,255))
c(530,'Grand Finale of AWS CendekiAwan Bedrock AI Solution',f(28,'Medium'),(210,220,235))
c(570,'Universiti Malaya · Tuesday, 20 October 2026',f(28,'Medium'),(210,220,235))
c(650,'panel.cendekiawan.eliteacademy.id',f(30,'SemiBold'),(255,153,0))
c(700,'About 80 seconds · demo data, not real scores',f(22,'Regular'),(160,175,195))
x=(W-2*170-40)//2
for i,n in enumerate(['aws-white.png','elitery-white.png']):
    l=Image.open(P+n).convert('RGBA'); l.thumbnail((170,60)); im.paste(l,(x+i*210,820),l)
im.save('/tmp/claude-0/pw/fast/out/title.png')
