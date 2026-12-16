from pathlib import Path
from fontTools.fontBuilder import FontBuilder
from fontTools.ttLib import TTFont
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.feaLib.builder import addOpenTypeFeaturesFromString

# Build a single font for styled grapheme clusters. Run from KiwiGramWeb with fonttools and brotli.
dest=Path('src/assets/kiwi-type')
dest.mkdir(exist_ok=True)
glyphs={'.notdef':TTGlyphPen(None).glyph()}
metrics={'.notdef':(500,0)}
cmap={}
licenses=[]
marks={0x308:(0,625),0x20de:(0,340),0x1d1ad:(-60,555),0x1d186:(180,630),0x1d18b:(0,-85),0xecd:(0,685),0xfe27:(-195,-195),0xfe28:(195,-195)}
for family,subset in [('noto-sans-math','latin'),('noto-music','music'),('noto-sans-lao','lao'),('noto-sans','latin-ext')]:
 root=Path('node_modules/@fontsource')/family
 licenses.append((root/'LICENSE').read_text(encoding='utf8'))
 f=TTFont(root/'files'/f'{family}-{subset}-400-normal.woff2')
 gs=f.getGlyphSet()
 for c,name in f.getBestCmap().items():
  if c in cmap or not (0x1d400<=c<=0x1d7ff or 0x1d000<=c<=0x1d1ff or c in marks or c==0x280):continue
  g=f['glyf'][name]
  if not hasattr(g,'xMin'):continue
  scale=0.46 if c==0x1d1ad else 0.66 if c in (0x1d186,0x1d18b,0xecd) else 1
  width=f['hmtx'][name][0]
  dx=dy=0
  if c in marks:
   width=0
   dx=-round((g.xMin+g.xMax)*scale/2)
   dy=-round((g.yMin+g.yMax)*scale/2)
  rec=DecomposingRecordingPen(gs)
  gs[name].draw(rec)
  pen=TTGlyphPen(None)
  rec.replay(TransformPen(pen,(scale,0,0,scale,dx,dy)))
  key='u%05X'%c
  glyphs[key]=pen.glyph()
  metrics[key]=(width,round(g.xMin*scale+dx))
  cmap[c]=key
# Joining halves below the base character, U+FE27 and U+FE28.
for c,sign in [(0xfe27,1),(0xfe28,-1)]:
 pen=TTGlyphPen(None)
 pen.moveTo((-195*sign,48))
 pen.qCurveTo((-195*sign,-48),(195*sign,-48))
 pen.lineTo((195*sign,-10))
 pen.qCurveTo((-155*sign,-10),(-155*sign,48))
 pen.closePath()
 key='u%05X'%c
 glyphs[key]=pen.glyph()
 metrics[key]=(0,-195)
 cmap[c]=key
fb=FontBuilder(1000,isTTF=True)
fb.setupGlyphOrder(list(glyphs))
fb.setupCharacterMap(cmap)
fb.setupGlyf(glyphs)
fb.setupHorizontalMetrics(metrics)
fb.setupHorizontalHeader(ascent=950,descent=-260)
fb.setupOS2(sTypoAscender=950,sTypoDescender=-260,usWinAscent=950,usWinDescent=260)
fb.setupNameTable(dict(familyName='Kiwi Ornaments',styleName='Regular',psName='KiwiOrnaments-Regular',fullName='Kiwi Ornaments Regular',uniqueFontIdentifier='KiwiOrnaments-Regular-1',copyright='Adapted from Noto Music, Noto Sans Math, Noto Sans Lao and Noto Sans. See OFL.txt.',licenseDescription='SIL Open Font License 1.1'))
fb.setupPost()
fb.setupMaxp()
fea=[]
for c in marks:fea.append(f'markClass {cmap[c]} <anchor 0 0> @m{c};')
fea.append('feature mark {')
for code,key in cmap.items():
 width=metrics[key][0]
 if not width:continue
 anchors=' '.join(f'<anchor {width//2+x} {y}> mark @m{c}' for c,(x,y) in marks.items())
 fea.append(f'pos base {key} {anchors};')
fea.append('} mark;')
addOpenTypeFeaturesFromString(fb.font,'\n'.join(fea))
fb.font.flavor='woff2'
fb.save(dest/'kiwi-ornaments.woff2')
(Path('public')/'kiwi-ornaments-OFL.txt').write_text('\n\n'.join(licenses),encoding='utf8')
print('glyphs',len(cmap))

