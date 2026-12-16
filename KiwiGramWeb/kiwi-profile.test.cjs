const ts=require('typescript'),assert=require('node:assert/strict'),fs=require('fs');
const dir='src/components/common/profile/';
const load=(name,env,ret)=>{
 const src=fs.readFileSync(dir+name+'.ts','utf8').replace(/^import .*$/gm,'').replaceAll('export ','');
 return new Function(...Object.keys(env),ts.transpile(src,{target:ts.ScriptTarget.ES2022})+';return '+ret)(...Object.values(env));
};
let level=0,play=true,viewer='123';
const audio={currentTime:0,paused:false,readyState:4,playbackRate:1};
const analyser={fftSize:2048,context:{sampleRate:48000},getFloatTimeDomainData(x){
 for(let i=0;i<x.length;i++) x[i]=level*Math.sin(2*Math.PI*70*(audio.currentTime+i/48000));
}};
const opts=JSON.parse(fs.readFileSync(dir+'kiwiOptions.json'));
const store=new Map();
const prefs=load('kiwiOptions',{options:opts,localStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)},window:{dispatchEvent(){}},useState:()=>[0],useMemo:f=>f(),useEffect(){},getGlobal:()=>({currentUserId:viewer})},'useProfileOptions');
let cfg=prefs().config;
assert.equal(Object.keys(cfg).length,32);
assert(!('av_pulse' in cfg));
const beat=load('profileBeat',{window:{addEventListener(){}},peek:()=>audio,ensureAudioContext(){},getState:()=>({trackKey:'song',isPlaying:play,mediaType:'audio'}),getCurrentTrackAnalyser:()=>analyser},'sampleBeat');
for(let ms=0;ms<=3000;ms+=10){
 audio.currentTime=ms/1000;
 level=ms>=500&&ms%500<180?.45:.025;
 const value=beat(ms,cfg);
 if(ms>=500&&ms%500===0) assert(value>.8,'missed kick '+ms);
 if(ms%500>280) assert(value<.1,'false beat '+ms);
}
play=false;assert.equal(beat(3010,cfg),0);
prefs().update('music_dance',0);assert.equal(prefs().config.music_dance,0);viewer='456';assert.deepEqual(prefs().config,cfg);
console.log('PASS NFT only, 6 timed PCM kicks, viewer isolation, bass attacks, decay, pause');
{
const ts=require('typescript'),a=require('node:assert/strict'),fs=require('fs');
let src=fs.readFileSync('src/components/common/profile/useProfileBubbles.ts','utf8').trim().replace(/^import .*$/gm,'').replaceAll('export default ','').replaceAll('export ','');
let tick,time=0,halo,cleanup;
const h={},obs=class {observe(){}disconnect(){}};
const parentElement={querySelector:()=>({getBoundingClientRect:()=>({top:220})}),getBoundingClientRect:()=>({top:0,bottom:288}),style:{setProperty:(k,v)=>halo=v,removeProperty:()=>halo=null}};
const xy=()=>g.style.transform.split('translate3d(')[1].split(',').slice(0,2).map(parseFloat);
const g={contains:()=>true,style:{setProperty:(k,v)=>g.matrix=v,removeProperty:()=>{},getPropertyValue:()=>'#7857de'},setPointerCapture(){},getBoundingClientRect:()=>({left:144+xy()[0],top:91+xy()[1],width:32,height:32})};
const layer={parentElement,children:[g],childElementCount:1,getBoundingClientRect:()=>({width:320,top:107,left:0}),addEventListener:(k,v)=>h[k]=v,removeEventListener:k=>delete h[k]};
let pulse=0;const env={createGlass:()=>((phase,energy,tug)=>g.tug=tug),sampleBeat:()=>pulse,styles:{title:"title"},useRef:()=>({current:layer}),useEffect:f=>cleanup=f(),clamp:(n,l,r)=>Math.max(l,Math.min(n,r)),window:{clearTimeout(){},setTimeout(){return 1},matchMedia:()=>({matches:false,addEventListener(){},removeEventListener(){}})},ResizeObserver:obs,IntersectionObserver:obs,requestAnimationFrame:f=>tick=f,cancelAnimationFrame(){},performance:{now:()=>time}};
new Function(...Object.keys(env),ts.transpile(src,{target:ts.ScriptTarget.ES2022})+';useProfileBubbles("one")')(...Object.values(env));
a(halo.includes('#7857de'));
const start=xy();
a(Math.abs(start[0]-24.5)<1 && Math.abs(start[1]+46)<2);
a.equal(g.style.zIndex,'2');
pulse=1;tick(time=16);a(xy()[1]<start[1]-14);pulse=0;
const e=(type,x,y)=>h[type]({type,button:0,pointerId:1,isPrimary:true,clientX:x,clientY:y,stopPropagation(){}});
function drag(x,y){e('pointerdown',160+xy()[0],107+xy()[1]);e('pointermove',x,y);e('pointerup',x,y)}
function advance(n){for(let i=0;i<n;i++){time+=16;tick(time)}}
// No song playing. Sample all four quadrants, then check the full 32-second revolution.
advance(500);a(xy()[0]>76 && xy()[1]>-15);
advance(500);a(xy()[1]>36);a.equal(g.style.zIndex,'4');
advance(500);a(xy()[0]<-76);
advance(500);a(Math.hypot(xy()[0]-start[0],xy()[1]-start[1])<9);a.equal(g.style.zIndex,'2');
console.log('PASS silent 32-second orbit and front/back layers');
advance(2);e('pointerdown',160+xy()[0],107+xy()[1]);time+=16;e('pointermove',150,260);
a(g.tug>0);
const outline=load('giftGlass',{},'dropOutline');
const idle=outline(0,0,0,0,false);
const pulled=outline(0,0,.55,0,true);
a.equal(idle.length,40);
a(Math.abs(idle[0].x+idle[20].x)>0.1);
a(pulled[0].x>idle[0].x+4);
a(pulled[10].y<idle[10].y);
a.notDeepEqual(idle,outline(1,0,0,0,false));
e('pointerup',150,260);a(Math.abs(xy()[1]-153)<0.01);
// The fast downward throw first hits the lower edge, then rebounds.
advance(1);a(xy()[1]<=158 && xy()[1]>130);
advance(4);a(xy()[1]<153);
advance(300);a(Math.hypot(...xy())<120);
for(let i=0;i<22;i++){
 drag(60+i*8,254);
 for(let f=0;f<95;f++){
  const [x,y]=xy();advance(1);
  a(Math.hypot(xy()[0]-x,xy()[1]-y)<25);
  a(Math.abs(xy()[0])<=137 && xy()[1]>=-84 && xy()[1]<=158);
 }
}
cleanup();a(!halo);console.log('PASS plugin anchor, depth, beat lift, stretch, spring return, bounds and cleanup');
}

// Exercise the full painting path without needing a Telegram session.
{
  const calls = [];
  const ctx = new Proxy({}, { get(_, key) {
    if (String(key).startsWith('create')) return () => ({ addColorStop() {} });
    return (...args) => calls.push([key, ...args]);
  } });
  const canvas = { getContext: () => ctx };
  const draw = load('giftGlass', {}, 'createGlass')({
    querySelector: () => canvas, style: { getPropertyValue: () => '#9676ad' }
  });
  draw(0.3, 0.6, 0.45, 1, true, 16);
  assert.equal(calls.filter(([name]) => name === 'quadraticCurveTo').length, 40);
  assert.equal(calls.filter(([name]) => name === 'stroke').length, 3);
  assert(calls.flat().every(v => typeof v !== 'number' || Number.isFinite(v)));
  console.log('PASS liquid contour, two reflections and rim');
}
