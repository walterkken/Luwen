import {state,project,render,matches,go} from './store.js';
import {esc,icon,toast} from './util.js';
import {openReader,paperMenu,importDialog} from './actions.js';
import * as classic from './network-tree.js';
let graph=null,watch=null,serial=0,tree=false,kind='all',selected='',ego='',area='',lastKey='';
const names={all:'全库网络',ref:'引用',similar:'文献相似度',key:'共同关键词',author:'共同作者'};
const colors={ref:'#126d70',similar:'#7c80ba',key:'#b58243',author:'#a55783'};
const palette=['#1666b5','#008b81','#bc6926','#8159b8','#a65069','#6b849c','#448d50'];
const title=p=>p.titleZh||p.title||p.pdfName||'未命名';
const norm=t=>String(t||'').normalize('NFKC').toLowerCase().replace(/[\s、，,.-]/g,'');
const projectOf=p=>(p.projects||[]).map(project).find(q=>q&&q.areaId)||project((p.projects||[])[0])||{id:'other',name:'其他'};
const areaOf=p=>projectOf(p).areaId||'other';
const chip=(c,t)=>'<i style="background:'+c+'"></i>'+esc(t);
export function mapToolbar(){
 if(tree)return '<button id="rnBack" class="btn">关系网络</button>'+classic.mapToolbar();
 const pr=project(state.route.id);
 return '<h1>文献关系网络图</h1><span class="sub">'+esc(pr?.name||'全库')+'</span><span class="spacer"></span><div class="seg" id="rnMode">'+Object.entries(names).map(([k,n])=>'<button data-k="'+k+'" class="'+(kind===k?'on':'')+'">'+n+'</button>').join('')+'</div><button class="btn" id="rnTree">分类树</button>'+(pr?'<button id="rnCards" class="btn">卡片</button>':'')+'<button class="icon-btn" id="rnImport" title="导入 PDF">'+icon('plus')+'</button>';
}
export function bindMapToolbar(tb){
 const $=s=>tb.querySelector(s);
 if(tree){classic.bindMapToolbar(tb);$('#rnBack').onclick=()=>{tree=false;render()};return}
 $('#rnTree').onclick=()=>{tree=true;render()};
 $('#rnMode').onclick=e=>{const b=e.target.closest('[data-k]');if(b){kind=b.dataset.k;ego='';selected='';render()}};
 $('#rnImport').onclick=()=>importDialog(null);
 if($('#rnCards'))$('#rnCards').onclick=()=>{localStorage.setItem('projectView','cards');go({view:'project',id:state.route.id})};
}
let motionFX=null,hoverScale=1.7;
try{const n=Number(localStorage.getItem('lw.map.scale'));if(n>=1.2&&n<=2.3)hoverScale=n}catch{}
const motionPref=matchMedia('(prefers-reduced-motion: reduce)');
let animateMap=!motionPref.matches;
try{const v=localStorage.getItem('lw.map.motion');if(v!==null)animateMap=v==='on'}catch{}
function networkMotion(g,host,nodes,edges,links,adj,previous,describe,byId,showPaper){
 const canvas=host.nextElementSibling,ctx=canvas.getContext('2d'),signal=new AbortController();
 const layout=new Map(nodes.map(({id,style:s})=>[id,{x:s.x,y:s.y,r:s.size/2,color:s.fill}]));
 const refs=edges.filter(e=>e.type==='ref'),sample=refs.filter((_,i)=>i%Math.max(1,Math.ceil(refs.length/18))===0);
 let w=0,h=0,frame=0,started=0,opening=false,hovered='',leave=0,focus='',since=0,last=-100,disposed=false;
 const limit=v=>Math.max(0,Math.min(1,v)),ease=t=>1-(1-limit(t))**3;
 const duration=previous?.size?480:860;
 function resize(){
  const d=Math.min(devicePixelRatio||1,2);w=host.clientWidth;h=host.clientHeight;
  canvas.width=Math.round(w*d);canvas.height=Math.round(h*d);ctx.setTransform(d,0,0,d,0,0);
 }
 function project(){
  const [x,y]=g.getViewportByCanvas([0,0]),z=g.getZoom();
  return id=>{const p=layout.get(id);return {x:x+z*p.x,y:y+z*p.y,r:z*p.r,color:p.color}}
 }
 function snapshot(){
  const pos=project();return new Map(nodes.map(n=>[n.id,pos(n.id)]))
 }
 function circle(x,y,r,fill,stroke,width=1){
  ctx.beginPath();ctx.arc(x,y,r,0,2*Math.PI);
  if(fill){ctx.fillStyle=fill;ctx.fill()}
  if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=width;ctx.stroke()}
 }
 function line(a,b,c,width){
  ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.lineWidth=width;ctx.strokeStyle=c;ctx.stroke()
 }
 function intro(t,pos){
  const now=new Map(),fade=limit((t-.72)/.28);
  host.style.opacity=String(fade);
  for(const {id} of nodes){
   const p=pos(id),dx=p.x-w/2,dy=p.y-h/2;
   const delay=previous?.size?0:Math.min(.26,.42*Math.hypot(dx,dy)/Math.hypot(w,h));
   const f=ease((t-delay)/(.85-delay)),from=previous?.get(id);
   p.x+=(from?from.x-p.x:-dx*.56)*(1-f);p.y+=(from?from.y-p.y:-dy*.56)*(1-f);
   p.r+=(from?from.r-p.r:-p.r*.86)*(1-f);p.a=from?1:f;now.set(id,p);
  }
  const alpha=(1-fade)*ease((t-.07)/.62);
  for(let j=0;j<edges.length;j++){
   const e=edges[j],a=now.get(e.source),b=now.get(e.target);
   ctx.globalAlpha=alpha*a.a*b.a*links[j].style.opacity;
   line(a,b,colors[e.type],1)
  }
  for(const p of now.values()){
   ctx.globalAlpha=.9*p.a*(1-fade);circle(p.x,p.y,p.r,p.color,'white')
  }
 }
 function flow(a,b,i,time,active,alpha){
  const dx=b.x-a.x,dy=b.y-a.y,d=Math.hypot(dx,dy),len=d-a.r-b.r-3;
  if(len<10)return;
  const t=(time/Math.max(1250,Math.min(4800,len*(active?12:21)))+i*.618034)%1;
  const head=a.r+1+len*t,tail=Math.max(a.r,head-Math.min(len*.3,active?19:13));
  const at=l=>({x:a.x+dx*l/d,y:a.y+dy*l/d}),p=at(head);
  ctx.globalAlpha=alpha*Math.min(1,t*7,(1-t)*6);
  ctx.lineCap='round';line(at(tail),p,active?'#31d3bba8':'#22b8aa80',active?3:2);
  circle(p.x,p.y,active?2.65:2,active?'#008f80':'#108a82','#f4fffe',1)
 }
 function paint(time,pos){
  step(time,pos);
  if(lens){drawLens(time);return}
  const id=hovered||selected;
  if(focus!==id){focus=id;since=time}
  if(!id){sample.forEach((e,i)=>flow(pos(e.source),pos(e.target),i,time,false,.88));return}
  const center=pos(id),rel=adj.get(id)||[],t=time-since,opacity=leave?limit(1-(time-leave)/230):1,progress=ease(t/430),pulse=(t%2150)/2150;
  let refs=0;
  for(const e of rel){
   const p=pos(e.to),c=colors[e.type],dx=p.x-center.x,dy=p.y-center.y,dist=Math.hypot(dx,dy);
   if(dist<=center.r+p.r)continue;
   const point=r=>({x:center.x+dx*r/dist,y:center.y+dy*r/dist});
   ctx.globalAlpha=opacity*progress*(id===selected?.28:.88);
   if(e.type==='author'||e.type==='key')ctx.setLineDash([4,3]);
   line(point(center.r),point(center.r+progress*(dist-center.r-p.r)),c,1.7);
   ctx.setLineDash([]);
   if(progress>.85&&id!==selected){ctx.globalAlpha=opacity*limit((progress-.85)/.15);circle(p.x,p.y,p.r+1.6,p.color,'white',2.6);circle(p.x,p.y,p.r+2.5,null,c,1.25)}
   if(e.type==='ref'&&refs++<18&&progress>.8)flow(e.out?center:p,e.out?p:center,refs,time,true,opacity*(progress-.8)*5);
  }
  const c=id===selected?'#c85b3b':'#048f83';
  ctx.globalAlpha=opacity*.85*progress;circle(center.x,center.y,center.r+4,null,c,1.8);
  ctx.globalAlpha=opacity*.35*progress*(1-pulse)**2;circle(center.x,center.y,center.r+5+20*pulse,c,c,1.5);
 }
 function schedule(){
  if(!frame&&!disposed&&animateMap&&!document.hidden)frame=requestAnimationFrame(tick)
 }
 function tick(time){
  frame=0;if(disposed||!animateMap||document.hidden||g.destroyed)return;
  if(!opening&&!dirty&&!armed&&!leave&&!hovered&&time-last<31){schedule();return}
  last=time;ctx.clearRect(0,0,w,h);ctx.globalAlpha=1;
  if(opening&&time-started<duration)intro((time-started)/duration,project());
  else{
   if(opening){opening=false;previous=null;host.style.opacity='1'}
   paint(time,project());
   if(!hovered&&!armed&&!dirty&&!selected&&!sample.length)return;
  }
  schedule()
 }
 function finish(){
  resetMagnet();
  opening=false;previous=null;host.style.opacity='1';ctx.clearRect(0,0,w,h);
  cancelAnimationFrame(frame);frame=0;schedule()
 }
 // 使用屏幕坐标做临时动效，拖动和持久布局由 G6 管理。
 const tip=canvas.nextElementSibling;
 let pointer=null,dirty=false,armed='',deadline=0,lastStep=0,pressed=null,hit='',tipId='',tw=0,th=0;
 const spring={x:0,y:0,r:0,vx:0,vy:0,vr:0};
 function nearest(m){
  const [ox,oy]=g.getViewportByCanvas([0,0]),z=g.getZoom();
  let id='',best=Infinity;
  for(const [key,p] of layout){
   const dx=ox+p.x*z-m.x,dy=oy+p.y*z-m.y,r=p.r*z,keep=key===hovered&&!leave;
   if(Math.abs(dx)>r+19||Math.abs(dy)>r+19)continue;
   const dist=Math.hypot(dx,dy),gap=dist-r;
   if(gap>(keep?18:14))continue;
   // 优先命中鼠标正下方的节点，保留少量余量以避免来回切换。
   const score=gap<=0?-50+dist/r:gap-(keep?3:0);
   if(score<best){best=score;id=key}
  }
  return id
 }
 // 聚拢视图只使用临时屏幕坐标。
 let lens=null,aim='',grace=0;
 const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
 // 先为节点群和悬浮提示留出空间，再给标题分配独立的行。
 const labels=document.createElement('div');
 labels.id='rnTitles';host.parentNode.append(labels);
 function clearTitles(){
  labels.replaceChildren();labels.style.opacity='0';
  tip.style.removeProperty('width');tip.style.removeProperty('max-height')
 }
 function placeTitles(l,cx){
  const {dest,id,members}=l,c=dest.get(id),pad=9;
  const papers=Array.from(members,key=>({key,p:dest.get(key),title:title(byId.get(key)),c:colors[l.rel.find(e=>e.to===key).type]}));
  let left=c.x-c.r-22,right=c.x+c.r+22,top=c.y-c.r-22,bottom=c.y+c.r+22;
  for(const {p} of papers){
   left=Math.min(left,p.x-p.r-14);right=Math.max(right,p.x+p.r+14);
   top=Math.min(top,p.y-p.r-14);bottom=Math.max(bottom,p.y+p.r+14)
  }
  const tw=Math.floor(Math.min(320,w*.9,w-16)),th=Math.min(98,Math.floor(.32*h));
  const tx=Math.round(clamp(cx-tw/2,7,w-tw-7));
  const above=top>th+8||top>h-bottom;
  const ty=Math.round(clamp(above?top-th:bottom,7,h-th-7));
  l.tipBox={tx,ty,tw,th,above};
  tip.style.width=tw+'px';tip.style.maxHeight=th+'px';
  const blocks=[{x:left,y:top,end:right,low:bottom},{x:tx-6,y:ty-6,end:tx+tw+6,low:ty+th+6}];
  function slots(pitch,minimum,split){
   const cells=[],total=Math.floor((h-2*pad)/pitch),start=Math.round((h-total*pitch)/2);
   for(let row=0;row<total;row++){
    const y=start+pitch*row,high=y+pitch-4;
    let lo=c.x-17,hi=c.x+17;
    for(const b of blocks)if(b.y<high&&b.low>y){lo=Math.min(lo,b.x);hi=Math.max(hi,b.end)}
    for(const side of [-1,1]){
     const edge=side<0?Math.floor(lo):Math.ceil(hi);
     const space=side<0?edge-pad:w-pad-edge;
     if(space<minimum)continue;
     const cols=split?Math.max(1,Math.floor(space/(minimum+7))):1;
     const width=Math.floor(Math.min(364,(space-(cols-1)*7)/cols));
     for(let j=0;j<cols;j++){
      const x=side<0?edge-width-j*(width+7):edge+j*(width+7);
      const port=side<0?x+width:x;
      const score=Math.abs(y+pitch/2-c.y)+Math.max(0,235-width)*.7+j*160;
      cells.push({x,y,side,width,height:pitch-4,port,score,j})
     }
    }
   }
   return cells
  }
  let cells=[],pitch=0;
  for(const [step,min,split] of [[49,189,false],[43,164,false],[40,152,false],[28,168,false],[25,137,false],[24,145,true],[22,108,true],[20,85,true]]){
   pitch=step;cells=slots(step,min,split);if(cells.length>=papers.length)break
  }
  const list=[];
  if(cells.length>=papers.length){
   const sides=[-1,1].map(side=>cells.filter(r=>r.side===side).sort((a,b)=>a.score-b.score));
   papers.sort((a,b)=>(a.p.x-c.x)/Math.max(1,Math.abs(a.p.y-c.y))-(b.p.x-c.x)/Math.max(1,Math.abs(b.p.y-c.y)));
   const preferred=papers.filter(q=>q.p.x<c.x).length;
   const cut=clamp(Math.round(preferred*.68+papers.length*.16),Math.max(0,papers.length-sides[1].length),sides[0].length);
   sides.forEach((pool,i)=>{
    const group=(i?papers.slice(cut):papers.slice(0,cut)).sort((a,b)=>a.p.y-b.p.y);
    const used=pool.slice(0,group.length).sort((a,b)=>a.y-b.y||a.j-b.j);
    if(used.length&&!used.some(u=>u.j)){
     const edge=i?Math.max(...used.map(u=>u.port)):Math.min(...used.map(u=>u.port));
     const width=Math.floor(Math.min(364,i?w-pad-edge:edge-pad));
     if(width>=185||used.length<=5){
      for(const cell of used){cell.width=width;cell.port=edge;cell.x=i?edge:edge-width}
     }else{
      for(const cell of used){
       cell.width=Math.min(364,cell.width);
       cell.x=i?Math.min(w-pad-cell.width,Math.max(edge,cell.port)):Math.max(pad,Math.min(edge,cell.port)-cell.width);
       cell.port=i?cell.x:cell.x+cell.width
      }
     }
    }
    group.forEach((q,k)=>list.push({...q,...used[k]}))
   })
  }else{
   // 小窗口或大倍率下，改在详情栏内显示可滚动的标题列表。
   return compactTitles(l,papers)
  }
  l.titles=list;l.byKey=new Map();
  const frag=document.createDocumentFragment();
  list.forEach((q,i)=>{
   q.num=i+1;q.el=caption(q,pitch>=40);
   q.el.style.cssText+=';left:'+q.x+'px;top:'+q.y+'px;width:'+q.width+'px;height:'+q.height+'px';
   l.byKey.set(q.key,q);frag.append(q.el)
  });
  labels.replaceChildren(frag)
 }
 function caption(q,two){
  const el=document.createElement('div');el.className='rn-caption'+(two?' rn-wrap':'')+(q.side<0?' rn-west':'');
  el.dataset.id=q.key;el.style.setProperty('--tint',q.c);
  const badge=document.createElement('b'),name=document.createElement('span');
  badge.textContent=String(q.num);name.textContent=q.title;
  el.append(badge,name);return el
 }
 function compactTitles(l,papers){
  l.titles=[];l.byKey=new Map();
  const tray=document.createElement('div');tray.className='rn-overflow';
  const pane=host.closest('.rn').querySelector('#rnInfo');
  papers.sort((a,b)=>a.p.y-b.p.y).forEach((q,i)=>{
   q.num=i+1;q.el=caption(q,true);l.byKey.set(q.key,q);tray.append(q.el)
  });
    tray.style.width=pane.offsetWidth+'px';l.tray=tray;
  tray.style.pointerEvents='auto';
  tray.onpointermove=e=>{
   const key=e.target.closest('.rn-caption')?.dataset.id;
   if(lens===l&&key){grace=0;aim=key;dirty=false;pointer=null;schedule()}
  };
  tray.onclick=e=>{const key=e.target.closest('.rn-caption')?.dataset.id;if(key)showPaper(key)};
  tray.ondblclick=e=>{const key=e.target.closest('.rn-caption')?.dataset.id;if(key)openReader(key)};
  tray.onpointerleave=e=>{if(!host.contains(e.relatedTarget)&&lens===l)release()};
  host.closest('.rn').append(tray)
 }
 function titleHit(m){
  if(!m||!lens?.titles||leave||lens.level<.965)return '';
  for(const q of lens.titles)if(m.x>=q.x&&m.x<=q.x+q.width&&m.y>=q.y&&m.y<=q.y+q.height)return q.key;
  return ''
 }
 function titleLines(l,k){
  if(!l.titles||leave)return;
  const a=limit((k-.965)/.035);labels.style.opacity=String(a);
  if(l.tray)l.tray.style.opacity=String(a);
  if(!a)return;
  ctx.save();ctx.setLineDash([]);
  for(const q of l.titles){
   const p=l.current.get(q.key),active=q.key===aim;
   const y=q.y+q.height/2,dx=q.port-p.x;
   ctx.globalAlpha=a*(active?.95:aim!==l.id?.12:.39);
   ctx.strokeStyle=q.c;ctx.lineWidth=active?2:1;
   ctx.beginPath();ctx.moveTo(p.x,p.y);
   ctx.bezierCurveTo(p.x+dx*.46,p.y,q.port-dx*.22,y,q.port,y);ctx.stroke()
  }
  ctx.restore()
 }
 function titleNumbers(l,k){
  if(!l.byKey||k<.965||leave)return;
  ctx.save();ctx.textAlign='center';ctx.textBaseline='middle';ctx.globalAlpha=limit((k-.965)/.035);
  for(const q of l.byKey.values()){
   const p=l.current.get(q.key);
   if(p.r<6.6){ctx.fillStyle=q.c;ctx.beginPath();ctx.arc(p.x,p.y,Math.max(p.r,Math.min(p.r+1.7,6.55)),0,2*Math.PI);ctx.fill()}
   const size=Math.min(12,Math.max(8,Math.round(p.r*(q.num>9?1.12:1.45))));
   ctx.font='600 '+size+'px "Segoe UI",sans-serif';
   const rgb=p.color.match(/\d+/g)?.map(Number)||[0,0,0];
   ctx.fillStyle=p.r<6.6||rgb.length===3&&rgb[0]*.3+rgb[1]*.6+rgb[2]*.1<139?'white':'#10393d';
   ctx.fillText(String(q.num),p.x,p.y+.5,Math.max(6,p.r*2+1))
  }
  ctx.restore()
 }
 function syncTitle(l){
  const {tx,ty,th,above}=l.tipBox;
  tip.style.left=tx+'px';tip.style.top=(ty+(above?th-tip.offsetHeight:0))+'px';
  if(l.active)l.active.classList.remove('rn-lit');
  l.active=l.byKey.get(aim)?.el;l.active?.classList.add('rn-lit');
  if(l.tray&&l.active)l.active.scrollIntoView({block:'nearest'})
 }




 function makeLens(time,id){
  const base=snapshot(),current=new Map(),dest=new Map(),c=base.get(id);
  const rel=adj.get(id)||[],members=new Set(rel.map(e=>e.to));
  const mag=hoverScale,amount=(mag-1)/1.3;
  const radius=c.r*mag,density=limit((members.size-6)/21);
  const near=Array.from(members,key=>{
   const p=base.get(key),x=p.x-c.x,y=p.y-c.y;
   return {key,r:p.r*(1+(.55-.34*density)*(mag-1)),angle:Math.atan2(y,x),dist:Math.hypot(x,y)}
  }).sort((a,b)=>a.dist-b.dist);
  const space=Math.min(w,h),R=Math.min(space*.3,Math.max(76,52+Math.sqrt(near.length)*14)*(.88+amount*.22));
  const placed=[],extra=radius+14;
  let bound=radius+8;
  // 尽量保留原方位，密集区域优先寻找附近的空位。
  for(const q of near){
   const min=extra+q.r,ideal=Math.max(min,Math.min(R,q.dist*(.6-.23*amount)));
   const px=c.x+ideal*Math.cos(q.angle),py=c.y+ideal*Math.sin(q.angle);
   let best=null,score=Infinity;
   for(let k=0;k<420;k++){
    const a=q.angle+k*2.39996323,dr=k===0?ideal:Math.sqrt(min*min+((k*47)%421)/420*(Math.max(R+30,min+20)**2-min*min));
    const x=c.x+dr*Math.cos(a),y=c.y+dr*Math.sin(a);
    const clip=Math.max(0,q.r+5-x,x+q.r+5-w,q.r+5-y,y+q.r+5-h);
    const cost=(x-px)**2+(y-py)**2+clip*clip*32;
    if(cost>=score)continue;
    let overlap=0;
    for(const p of placed){
     const delta=p.r+q.r+7-Math.hypot(p.x-x,p.y-y);
     if(delta>0)overlap+=delta*delta*130;
    }
    if(cost+overlap<score){best={x,y,r:q.r};score=cost+overlap}
    if(score===0)break
   }
   placed.push(best);dest.set(q.key,best);
   bound=Math.max(bound,Math.hypot(best.x-c.x,best.y-c.y)+q.r+6)
  }
  // 切换焦点时一次性调整密集区域的间距，避免逐帧计算。
  for(let pass=0;pass<62;pass++){
   for(let i=0;i<placed.length;i++){
    const p=placed[i],q=near[i];
    if(pass<35){
     const wanted=Math.min(q.dist*.38,R*.58),force=.03*density;
     p.x+=(c.x+wanted*Math.cos(q.angle)-p.x)*force;
     p.y+=(c.y+wanted*Math.sin(q.angle)-p.y)*force;
    }
    for(let j=0;j<i;j++){
     const b=placed[j],dx=p.x-b.x,dy=p.y-b.y,d=Math.max(.001,Math.hypot(dx,dy));
     const gap=(p.r+b.r+5.6-d)*.51/d;
     if(gap>0){p.x+=dx*gap;p.y+=dy*gap;b.x-=dx*gap;b.y-=dy*gap}
    }
    const dx=p.x-c.x,dy=p.y-c.y,d=Math.max(.001,Math.hypot(dx,dy));
    const gap=Math.max(0,radius+p.r+11-d)/d;
    p.x=clamp(p.x+dx*gap,p.r+3,w-p.r-3);
    p.y=clamp(p.y+dy*gap,p.r+3,h-p.r-3)
   }
  }
  bound=placed.reduce((m,p)=>Math.max(m,Math.hypot(p.x-c.x,p.y-c.y)+p.r+6),radius+8);
  dest.set(id,{x:c.x,y:c.y,r:radius});
  const zone=Math.min(space*.38,bound+10);
  for(const [key,p] of base){
   current.set(key,{...p});
   if(dest.has(key))continue;
   const dx=p.x-c.x,dy=p.y-c.y,d=Math.max(.001,Math.hypot(dx,dy));
   const weight=Math.exp(-d/Math.max(125,zone*1.5));
   const out=Math.max(0,Math.hypot(d,zone)-d)*(.5+.55*weight)+weight*6;
   const r=p.r*(1-(.09+.31*amount)*(.65+.35*weight));
   const x=p.x+dx/d*out,y=p.y+dy/d*out;
   const pad=r+2;
   dest.set(key,{x:clamp(x,Math.min(p.x,pad),Math.max(p.x,w-pad)),y:clamp(y,Math.min(p.y,pad),Math.max(p.y,h-pad)),r})
  }
  lens={base,dest,current,id,members,rel,bound,level:0,born:time,exit:0,cache:null,z:g.getZoom()};
  hovered=id;aim=id;leave=0;grace=0;armed='';focus='';
  for(const k in spring)spring[k]=0;
 }
 function lensHit(m,any=false){
  if(!lens||!m)return '';
  const tag=titleHit(m);if(tag)return tag;
  const {id,base,current,members}=lens;
  const c=base.get(id);
  let best=Infinity,result='';
  for(const [key,p] of current){
   if(!any&&key!==id&&!members.has(key))continue;
   const distance=Math.hypot(p.x-m.x,p.y-m.y);
   const gap=distance-p.r;
   if(gap>(key===id?12:5))continue;
   const score=gap<0?distance/p.r-2:gap-(key===aim?1.5:0);
   if(score<best){result=key;best=score}
  }
  if(!result&&Math.hypot(c.x-m.x,c.y-m.y)<=c.r+16)return id;
  return result
 }
 function backdrop(out,l){
  const {current,id,members,level}=l;
  const picked=selected&&adj.has(selected)?new Set([selected,...adj.get(selected).map(e=>e.to)]):null;
  out.lineCap='round';
  for(let j=0;j<edges.length;j++){
   const e=edges[j],a=current.get(e.source),b=current.get(e.target);
   if(e.source===id||e.target===id)continue;
   if((a.x<0&&b.x<0)||(a.x>w&&b.x>w)||(a.y<0&&b.y<0)||(a.y>h&&b.y>h))continue;
   const strength=picked?(e.source===selected||e.target===selected?1:.016):links[j].style.opacity;
   out.globalAlpha=strength*(1-level)+.052*level;
   out.lineWidth=Math.min(2,Math.max(.65,l.z))*links[j].style.lineWidth;
   out.strokeStyle=colors[e.type];
   if(e.type==='key'||e.type==='author')out.setLineDash([4,3]);
   out.beginPath();out.moveTo(a.x,a.y);out.lineTo(b.x,b.y);out.stroke();
   if(e.type==='key'||e.type==='author')out.setLineDash([])
  }
  for(const {id:key,style:s} of nodes){
   if(key===id||members.has(key))continue;
   const p=current.get(key);
   if(p.x<-p.r||p.x>w+p.r||p.y<-p.r||p.y>h+p.r)continue;
   const opacity=picked&&!picked.has(key)?.12:.89;
   out.globalAlpha=opacity*(1-level)+(picked?.13:.28)*level;
   out.fillStyle=p.color;out.strokeStyle='#fff';out.lineWidth=1;
   out.beginPath();out.arc(p.x,p.y,p.r,0,Math.PI*2);out.fill();out.stroke();
   if(s.labelText&&level<.92){
    out.globalAlpha=opacity*(1-level);out.fillStyle='#294e4e';out.textAlign='center';
    out.font='500 '+13*l.z+'px sans-serif';out.fillText(s.labelText,p.x,p.y+(s.labelOffsetY+4)*l.z)
   }
  }
  out.globalAlpha=1
 }
 function drawLens(time){
  const l=lens,{base,dest,current,id,rel,members}=l;
  const t=limit((time-l.born)/395),v=limit((time-leave)/340);
  const k=l.level=leave?l.exit*(1-v*v*(3-2*v)):1-(1-t)**3*(1+2.4*t);
  host.style.opacity=String(1-limit(k*10));
  const alpha=limit(k*12);
  if(!l.cache||k!==1){
   for(const [key,a] of base){
    const b=dest.get(key),p=current.get(key);
    p.x=a.x+(b.x-a.x)*k;p.y=a.y+(b.y-a.y)*k;p.r=a.r+(b.r-a.r)*k
   }
  }
  const a=current.get(id),original=base.get(id);
  a.x=original.x+spring.x*k;a.y=original.y+spring.y*k;
  if(k===1){
   if(!l.cache||l.pick!==selected){
    const sheet=document.createElement('canvas');sheet.width=canvas.width;sheet.height=canvas.height;
    const c=sheet.getContext('2d');c.setTransform(ctx.getTransform());backdrop(c,l);
    l.cache=sheet;l.pick=selected
   }
   ctx.drawImage(l.cache,0,0,w,h)
  }else{backdrop(ctx,l)}
  titleLines(l,k);
  const accent=id===selected?'#d46a42':'#008777';
  const pulse=(time-l.born)%1950/1950;
  ctx.globalAlpha=.075*k;circle(a.x,a.y,a.r+15,accent);
  ctx.globalAlpha=.35*k*(1-pulse);circle(a.x,a.y,a.r+5+18*pulse,null,accent,1.6);
  let n=0;
  for(const e of rel){
   const b=current.get(e.to),dx=b.x-a.x,dy=b.y-a.y,d=Math.hypot(dx,dy),color=colors[e.type];
   if(d<=a.r+b.r)continue;
   const start={x:a.x+dx*a.r/d,y:a.y+dy*a.r/d},end={x:b.x-dx*b.r/d,y:b.y-dy*b.r/d};
   const active=aim===e.to,dim=aim&&aim!==id&&!active;
   ctx.globalAlpha=alpha*(active?1:dim?.32:.45+.36*k);
   if(e.type==='key'||e.type==='author')ctx.setLineDash([4,3]);
   line(start,end,color,active?2.6:1.4);
   ctx.setLineDash([]);
   if(e.type==='ref'&&d>a.r+b.r+8){
    const q=e.out?end:start,angle=Math.atan2(dy,dx)+(e.out?0:Math.PI);
    ctx.beginPath();ctx.moveTo(q.x,q.y);
    for(const dir of [-1,1])ctx.lineTo(q.x-6*Math.cos(angle+.42*dir),q.y-6*Math.sin(angle+.42*dir));
    ctx.fillStyle=color;ctx.fill();
    if(!dim)flow(e.out?a:b,e.out?b:a,++n,time,true,k)
   }
  }
  for(const e of rel){
   const p=current.get(e.to),active=aim===e.to;
   ctx.globalAlpha=alpha;
   circle(p.x,p.y,p.r,p.color,'white',2.6);
   ctx.globalAlpha=k;circle(p.x,p.y,p.r+1.8,null,colors[e.type],active?2.8:1.3);
   if(active){ctx.globalAlpha=.17*k;circle(p.x,p.y,p.r+7,colors[e.type])}
  }
  ctx.globalAlpha=alpha;
  ctx.shadowColor='#06363455';ctx.shadowBlur=9;ctx.shadowOffsetY=3;
  circle(a.x,a.y,a.r,a.color,'white',3);
  ctx.shadowColor='transparent';ctx.shadowBlur=0;ctx.shadowOffsetY=0;
  ctx.globalAlpha=k;circle(a.x,a.y,a.r+3,null,accent,2);
  titleNumbers(l,k);
  if(!leave&&aim){
   if(tipId!==aim){
    tipId=aim;describe(aim);host.classList.add('rn-magnet');
    if(!l.tipBox){
     const pull=pointer?clamp((pointer.x-original.x)*.67,-10,10):0;
     placeTitles(l,original.x+pull)
    }
    syncTitle(l)
   }
  }
 }

 function release(){
  armed='';tipId='';tip.hidden=true;host.classList.remove('rn-magnet');grace=0;aim='';
  if(lens&&!leave){
   lens.exit=lens.level;leave=performance.now();
   labels.style.opacity='0';lens.tray?.remove();
  }
 }
 function resetMagnet(){
  pointer=null;dirty=false;pressed=null;hit='';release();hovered='';leave=0;lens=null;clearTitles();
  if(!opening)host.style.opacity='1';
  for(const k in spring)spring[k]=0
 }
 function step(time,pos){
  const dt=Math.max(1,Math.min(42,time-lastStep));lastStep=time;
  if(lens){
   if(leave){
    if(time-leave>=340||lens.exit<.01){
     host.style.opacity='1';hovered='';leave=0;lens=null;clearTitles();
     if(dirty&&pointer){
      const next=nearest(pointer);if(next&&next!==focus){armed=next;deadline=time+70}
      dirty=false
     }
    }
    return
   }
   if(dirty&&pointer){
    dirty=false;
    const target=lensHit(pointer);
    if(target){aim=target;grace=0}
    else{
     const c=lens.base.get(hovered);
     const far=Math.hypot(pointer.x-c.x,pointer.y-c.y)>lens.bound+20;
     if(!grace)grace=time+(lens.titles?.length||lens.tray?330:155);
     if(far&&(!lens.titles?.length&&!lens.tray||pointer.y<3||pointer.x<3)){release();dirty=true;return}
    }
   }
   if(grace&&time>=grace){const pending=nearest(pointer);release();dirty=!!pending&&pending!==hovered;return}
  }else{
   if(dirty&&pointer){
    dirty=false;
    const next=nearest(pointer);
    if(armed!==next){armed=next;deadline=time+78}
   }
   if(armed&&time>=deadline)makeLens(time,armed);
  }
  if(!lens||!pointer)return;
  const base=lens.base.get(hovered),dx=pointer.x-base.x,dy=pointer.y-base.y;
  const d=Math.hypot(dx,dy),pull=aim===hovered&&!grace?Math.min(.67,10/Math.max(1,d)):0,s=spring;
  for(let ms=dt;ms>0;ms-=8){
   const sec=Math.min(ms,8)/1000;
   s.vx+=((dx*pull-s.x)*590-s.vx*37)*sec;
   s.vy+=((dy*pull-s.y)*590-s.vy*37)*sec;
   s.x+=s.vx*sec;s.y+=s.vy*sec
  }
 }

 function coordsOf(e){
  const b=host.getBoundingClientRect();return {x:e.clientX-b.left,y:e.clientY-b.top}
 }
 const events={passive:true,capture:true,signal:signal.signal};
 host.addEventListener('pointermove',e=>{
  if(!animateMap||e.pointerType==='touch')return;
  if(e.buttons){
   if(pressed&&Math.hypot(e.clientX-pressed.x,e.clientY-pressed.y)>4)resetMagnet();
   return
  }
  pointer=coordsOf(e);dirty=true;schedule()
 },events);
 host.addEventListener('pointerdown',e=>{
  hit='';if(opening)finish();
  if(!animateMap||e.pointerType==='touch')return;
  pressed={x:e.clientX,y:e.clientY};
  const m=coordsOf(e);
  if(lens)hit=lensHit(m,true)||'-';
  else if(armed){armed=''}
 },events);
 for(const event of ['pointerleave','pointercancel','wheel']){
  host.addEventListener(event,e=>{
   if(event==='pointerleave'&&lens?.tray?.contains(e.relatedTarget)){grace=0;dirty=false;return}
   if(event==='wheel'){finish();return}
   pointer=null;dirty=false;pressed=null;hit='';release();schedule()
  },events)
 }
 function snapped(fallback=''){
  if(!animateMap||!hit)return fallback;
  return hit==='-'?'':hit
 }


 function destroy(){lens?.tray?.remove();labels.remove();disposed=true;signal.abort();cancelAnimationFrame(frame)}
 document.addEventListener('visibilitychange',finish,{signal:signal.signal});
 const update=e=>{
  const id=e.target.id,p=layout.get(id);if(!p)return;
  const [x,y]=g.getElementPosition(id);p.x=x;p.y=y;schedule()
 };
 g.on('node:drag',update);g.on('node:dragend',update);
 resize();opening=animateMap&&!document.hidden;started=performance.now();host.style.opacity=opening?'0':'1';schedule();
 return {destroy,snapshot,snapped,schedule,finish,resize,display:()=>lens?.current||snapshot()}
}


export function cleanupNetwork(){
 motionFX?.destroy();motionFX=null;
 ++serial;watch?.disconnect();watch=null;const g=graph;graph=null;
 if(g&&!g.destroyed){try{g.destroy()}catch{}}
}
function connections(list){
 const ids=new Set(list.map(p=>p.id)),links=[],known=new Set(),index=new Map(),pairs=new Map();
 function add(a,b,type,why){
   const key=[a,b].sort().join('|');if(a===b||known.has(key)&&type!=='ref')return;
   known.add(key);links.push({source:a,target:b,type,why});
 }
 // 只把库内明确记录的引用画成有向边。
 if(kind==='all'||kind==='ref')for(const p of list)for(const r of p.localReferences||[])if(r&&ids.has(r.id))add(p.id,r.id,'ref',r.via?'参考文献 · '+r.via:'参考文献');
 if(kind==='ref')return links;
 if(kind==='all'||kind==='similar'){
   const incoming=new Map(),outgoing=new Map(),pairs=new Map();
   for(const p of state.lib.papers){
    const refs=[...new Set((p.localReferences||[]).filter(Boolean).map(r=>r.id))];
    outgoing.set(p.id,refs);
    for(const id of refs){if(!incoming.has(id))incoming.set(id,[]);incoming.get(id).push(p.id)}
   }
   function addPairs(index,bucket){
    for(const [k,group] of index){
     const members=group.filter(x=>ids.has(x)).sort();
     for(let i=0;i<members.length;i++)for(let j=0;j<i;j++){
      const a=members[j],b=members[i],key=a+'|'+b;
      if(!pairs.has(key))pairs.set(key,{a,b,s:[],c:[]});
      pairs.get(key)[bucket].push(k)
     }
    }
   }
   addPairs(incoming,'s');addPairs(outgoing,'c');
   const counts={};
   function sim(t){const norm=(group,index)=>group.length/Math.sqrt(((index.get(t.a)||[]).length+1)*((index.get(t.b)||[]).length+1));return norm(t.s,outgoing)+norm(t.c,incoming)}
   const ordered=[...pairs.values()].map(t=>({...t,w:sim(t)})).sort((a,b)=>b.w-a.w);
   for(const {a,b,s,c} of ordered){
    const max=kind==='all'?2:5;
    if(known.has([a,b].sort().join('|'))||((counts[a]||0)>=max&&(counts[b]||0)>=max)||Math.max(counts[a]||0,counts[b]||0)>=max*3)continue;
    const why=[s.length?'共同参考 '+s.length+' 篇':'',c.length?'同时被 '+c.length+' 篇引用':''].filter(Boolean).join(' · ');
    add(a,b,'similar',why);counts[a]=(counts[a]||0)+1;counts[b]=(counts[b]||0)+1
   }
   if(kind==='similar')return links;
 }
 for(const p of list){
   const terms=new Map();
   function put(type,items){
    if(kind!==type&&kind!=='all')return;
    for(let t of items||[]){
     t=String(t).trim();const k=norm(t);
     if(k.length<2||k.length>58||/年月日|unknown|匿名|manuscript|authorone|^作者|^et al|^佚名|^综述|^期刊论文|^学位论文/i.test(k))continue;
     if(type==='author'&&!/[一-龥]/.test(t)&&(!/\s/.test(t)||k.length<5))continue;
     if(type==='key'&&state.lib.projects.some(q=>q.name===t))continue;
     terms.set(type+'|'+k,{t,type});
    }
   }
   put('author',p.authors);put('key',[...(p.keywords||[]),...(p.keywordsZh||[])]);
   for(const [k,v] of terms){if(!index.has(k))index.set(k,{...v,ids:[]});index.get(k).ids.push(p.id)}
 }
 for(const {t,type,ids:group} of index.values()){
   if(group.length<2)continue;
   const n=group.length,weight=(type==='author'?2:1)/Math.log2(n+1);
   for(let i=0;i<n;i++)for(let j=i+1;j<Math.min(n,i+(n>80?6:n));j++){
     const a=group[i],b=group[j],k=type+a+'|'+b;
     if(!pairs.has(k))pairs.set(k,{a,b,type,w:0,terms:[]});const r=pairs.get(k);r.w+=weight;r.terms.push(t)
   }
 }
 const deg={};
 for(const {a,b,type,terms} of [...pairs.values()].sort((a,b)=>b.w-a.w)){
  const limit=kind==='all'?1:4;
  if((deg[a]||0)>=limit&&(deg[b]||0)>=limit)continue;
  if(known.has([a,b].sort().join('|')))continue;
  add(a,b,type,terms.slice(0,4).join('、'));deg[a]=(deg[a]||0)+1;deg[b]=(deg[b]||0)+1;
 }
 return links;
}
function arrange(list,adj,W,H){
 const coords=new Map(),labels=[],count=list.length;
 const ps=list.map((p,i)=>({id:p.id,p,i,n:adj.get(p.id).length,group:projectOf(p).id}));
 const pos=new Map(ps.map(q=>[q.id,q]));
 const ids=[...new Set(ps.map(q=>q.group))].sort((a,b)=>state.lib.projects.findIndex(q=>q.id===a)-state.lib.projects.findIndex(q=>q.id===b));
 const size=q=>Math.min(33,6+3.8*Math.sqrt(q.n))*(count<55?1.5:1);
 const springs=[];
 for(const q of ps){
   const a=2*Math.PI*(ids.indexOf(q.group)+.35)/ids.length;
   const t=2.399963*q.i,rad=Math.sqrt((q.i+1)/count),r=ids.length===1||count<45?0:.30;
   q.ax=W*(.5+r*Math.cos(a));q.ay=H*(.5+r*Math.sin(a));
   q.x=q.ax+W*.2*rad*Math.cos(t);q.y=q.ay+H*.2*rad*Math.sin(t);
   q.s=size(q);
   for(const e of adj.get(q.id))if(e.out)springs.push([q,pos.get(e.to),e.type==='ref'?1:e.type==='similar'?.78:.47])
 }
 const C=Math.min(W,H),length=Math.min(C*.26,Math.sqrt(W*H/count)*1.7);
 for(let it=0;it<135;it++){
  const temp=1-.83*it/135;
  for(const q of ps){
   q.dx=.013*(q.ax-q.x)+.003*(W*.5-q.x);
   q.dy=.013*(q.ay-q.y)+.003*(H*.5-q.y);
  }
  for(let i=0;i<count;i++){
   const a=ps[i];
   for(let j=0;j<i;j++){
    const b=ps[j],x=a.x-b.x,y=a.y-b.y,d2=x*x+y*y+.05;
    if(d2>length*length*18)continue;
    const d=Math.sqrt(d2),overlap=(a.s+b.s)*.5+5-d;
    const z=(Math.min(7,length*length*.14/d2)+Math.max(0,overlap)*.44)/d;
    a.dx+=x*z;a.dy+=y*z;b.dx-=x*z;b.dy-=y*z;
   }
  }
  for(const [a,b,w] of springs){
   const x=b.x-a.x,y=b.y-a.y,d=Math.sqrt(x*x+y*y+.1);
   const f=(1-length/d)*w*.043/Math.sqrt(Math.max(1,a.n,b.n));
   a.dx+=x*f;a.dy+=y*f;b.dx-=x*f;b.dy-=y*f;
  }
  for(const q of ps){
   if(ego===q.id){q.x=W/2;q.y=H/2;continue}
   q.x+=temp*Math.max(-21,Math.min(21,q.dx));q.y+=temp*Math.max(-21,Math.min(21,q.dy));
  }
 }
 for(const [k,extent] of [['x',W],['y',H]]){
   const lo=Math.min(...ps.map(q=>q[k])),hi=Math.max(...ps.map(q=>q[k]));
   for(const q of ps)q[k]=hi===lo?extent/2:45+(q[k]-lo)*(extent-90)/(hi-lo)
 }
 for(let pass=0;pass<23;pass++)for(let i=1;i<count;i++){
  const a=ps[i];
  for(let j=0;j<i;j++){
   const b=ps[j],t=(a.s+b.s)*.5+3.5,x=a.x-b.x,y=a.y-b.y;
   if(Math.abs(x)>t||Math.abs(y)>t)continue;
   const d=Math.sqrt(x*x+y*y+.001);if(d>=t)continue;
   const z=(t-d)*.52/d;a.x+=x*z;b.x-=x*z;a.y+=y*z;b.y-=y*z;
  }
 }
 const boxes=[];
 for(const q of ps.sort((a,b)=>b.n-a.n)){
  const p=q.p;let label={};
  const name=(p.authors?.[0]||'').replace(/,?\s*(FELLOW|Member|Senior Member|IEEE).*$/i,'').split(' ').pop()||title(p).slice(0,5);
  const txt=name.slice(0,13)+' '+(p.year||''),w=txt.length*7+10;
  if(boxes.length<Math.min(30,Math.max(12,count*.055)))for(const sign of [-1,1]){
   const dy=sign*(q.s*.5+12),x=q.x,y=q.y+dy;
   if(boxes.some(b=>Math.abs(b.x-x)<(b.w+w)*.5+7&&Math.abs(b.y-y)<23)||ps.some(b=>b!==q&&Math.abs(b.x-x)<(w+b.s)*.5&&Math.abs(b.y-y)<8+b.s*.5))continue;
   boxes.push({x,y,w});label={labelText:txt,labelPlacement:'center',labelOffsetY:dy,labelFontSize:13,labelFill:'#294e4e',labelFontWeight:500,labelBackground:true,labelBackgroundFill:'#ffffff',labelBackgroundFillOpacity:.9,labelPadding:[2,4],labelBackgroundRadius:4};break;
  }
  coords.set(q.id,[q.x,q.y,q.s,label])
 }
 return {coords,labels}
}

export function renderMap(view,fresh){
 const previous=animateMap?motionFX?.snapshot():null;
 cleanupNetwork();
 if(tree){classic.renderMap(view,fresh);return}
 const key=state.route.id||'all';if(lastKey!==key){lastKey=key;selected='';ego='';area=''}
 const version=serial;
 const list=state.lib.papers.filter(p=>(key==='all'||(p.projects||[]).includes(key))&&matches(p,state.search)&&(!area||areaOf(p)===area));
 const all=connections(list),byId=new Map(list.map(p=>[p.id,p]));
 if(!byId.has(ego))ego='';
 const edges=ego?all.filter(e=>[e.source,e.target].includes(ego)):all;
 const near=new Set(edges.flatMap(e=>[e.source,e.target]));
 const papers=list.filter(p=>ego?p.id===ego||near.has(p.id):kind==='all'||near.has(p.id));
 const adj=new Map(papers.map(p=>[p.id,[]]));
 for(const e of edges){adj.get(e.source).push({...e,to:e.target,out:true});adj.get(e.target).push({...e,to:e.source,out:false})}
 const areas=state.lib.areas;
 const years=papers.map(p=>Number(p.year)).filter(n=>n>=1900&&n<2100).sort((a,b)=>a-b);
 const lo=years[0]||0,hi=years.at(-1)||0;
 const color=p=>{
   if(!Number(p.year))return '#a5b1b8';
   const v=Math.pow(Math.max(0,Math.min(1,(Number(p.year)-lo)/Math.max(1,hi-lo))),Math.max(1,(hi-lo)/10));
   return 'rgb('+[174-168*v,207-107*v,203-104*v].map(Math.round).join(',')+')';
 };
 const ranking=papers.slice().sort((a,b)=>adj.get(b.id).length-adj.get(a.id).length);
 if(!adj.has(selected))selected='';
 view.innerHTML='<div class="rn"><div class="rn-main"><div class="rn-bar"><strong>'+papers.length+' 篇</strong><span>'+edges.length+' 条关系</span><select id="rnArea"><option value="">全部领域</option>'+areas.map(a=>'<option value="'+esc(a.id)+'" '+(area===a.id?'selected':'')+'>'+esc(a.name)+'</option>').join('')+'</select>'+(ego?'<button id="rnAll">返回全图</button>':'')+'<span class="spacer"></span><label id="rnStrength" title="调节悬停时的节点大小，关联论文同步放大，其他论文缩小"><span>悬停倍率</span><input id="rnScale" type="range" min="1.2" max="2.3" step="0.1" aria-label="悬停倍率"><output id="rnRatio" for="rnScale"></output></label><button id="rnMotion" title="悬停聚拢并显示关联论文标题，点击标题查看详情，双击阅读"></button><button id="rnMinus">−</button><button id="rnPlus">＋</button><button id="rnFit">适应窗口</button></div><div class="rn-plane"><div id="rnCanvas"></div><canvas id="rnFx" aria-hidden="true"></canvas><div id="rnTip" hidden></div></div><div class="rn-foot">'+Object.entries(colors).filter(([k])=>k===kind||kind==='all').map(([k,c])=>'<span>'+chip(c,k==='ref'?'引用 → 被引':k==='similar'?'共同参考或共同被引':names[k])+'</span>').join('')+'<span class="spacer"></span><span id="rnGuide">滚轮缩放 · 双击阅读</span></div></div><aside id="rnInfo"></aside></div>';
 const $=s=>view.querySelector(s),panel=$('#rnInfo'),host=$('#rnCanvas'),tip=$('#rnTip');
 const button=$('#rnMotion');
 const slider=$('#rnScale'),ratio=$('#rnRatio');
 slider.value=hoverScale;ratio.textContent=hoverScale.toFixed(1)+'×';
 slider.oninput=()=>{
  hoverScale=Number(slider.value);ratio.textContent=hoverScale.toFixed(1)+'×';motionFX?.finish();
  try{localStorage.setItem('lw.map.scale',slider.value)}catch{}
 };
 function syncMotion(){
  slider.disabled=!animateMap;
  $('#rnGuide').textContent=animateMap?'悬停聚拢 · 滚轮缩放 · 双击阅读':'滚轮缩放 · 双击阅读';button.textContent=animateMap?'动效开':'动效关';
  button.setAttribute('aria-pressed',String(animateMap));
  $('.rn').classList.toggle('rn-moving',animateMap);
 }
 syncMotion();
 button.onclick=()=>{
  animateMap=!animateMap;syncMotion();motionFX?.finish();
  try{localStorage.setItem('lw.map.motion',animateMap?'on':'off')}catch{}
 };
 $('#rnArea').onchange=e=>{area=e.target.value;ego='';selected='';render()};
 if(ego)$('#rnAll').onclick=()=>{ego='';selected='';render()};
 const more=p=>esc(title(p));
 function show(id){
  selected=id||'';const p=byId.get(id);
  if(!p){
    panel.innerHTML='<div class="rn-cap">文献关系概览</div><div class="rn-year">'+(lo?lo+'<i></i>'+hi:'年份未知')+'</div><p>颜色越深，发表年份越近。灰色表示年份未知。节点越大，当前显示的连线越多。</p><h3>研究领域</h3>'+areas.map((a,i)=>{const n=papers.filter(p=>areaOf(p)===a.id).length;return n?'<button class="rn-row" data-areaid="'+esc(a.id)+'">'+esc(a.name)+'<b>'+n+'</b></button>':''}).join('')+'<p>箭头表示库内直接引用，光点沿箭头方向移动。相似度依据共同参考文献或共同被引计算，虚线表示共同关键词或同名作者。默认保留较强关联，未匹配的论文单独显示。</p><h3>关联较多的文献</h3>'+ranking.slice(0,10).map(q=>'<button class="rn-entry" data-id="'+esc(q.id)+'"><small>'+esc(q.year||'年份未知')+'　·　'+adj.get(q.id).length+' 条关系</small>'+more(q)+'</button>').join('');
  }else{
   const rel=adj.get(id)||[];
   panel.innerHTML='<button id="rnClose">‹ 关系概览</button><h3>'+more(p)+'</h3><p>'+esc([p.authors?.slice(0,3).join('、'),p.year,p.journal].filter(Boolean).join(' · '))+'</p><div class="rn-act"><button id="rnRead">打开阅读</button><button id="rnFocus">'+(ego===id?'返回全图':'只看一阶关系')+'</button></div><details><summary>中文摘要</summary><p>'+esc(p.abstractZh||p.abstract||'暂缺')+'</p></details><h3>相关文献 · '+rel.length+'</h3>'+rel.map(r=>'<button class="rn-entry" data-id="'+esc(r.to)+'"><small>'+chip(colors[r.type],r.type==='ref'?(r.out?'引用了':'被引用于'):names[r.type])+' · '+esc(r.why)+'</small>'+more(byId.get(r.to))+'</button>').join('');
   $('#rnRead').onclick=()=>openReader(id);$('#rnClose').onclick=()=>show('');$('#rnFocus').onclick=()=>{ego=ego===id?'':id;render()};
  }
  panel.scrollTop=0;
  if(animateMap&&graph?.rendered)panel.animate([{opacity:.55,transform:'translateX(8px)'},{opacity:1,transform:'none'}],{duration:225,easing:'ease-out'});
  motionFX?.schedule();
  if(graph&&graph.rendered){
   const n=new Set([id,...(adj.get(id)||[]).map(r=>r.to)]),states={};
   papers.forEach(q=>states[q.id]=!id?[]:q.id===id?['chosen']:n.has(q.id)?['near']:['dim']);
   edges.forEach((e,j)=>states['r'+j]=!id?[]:[e.source,e.target].includes(id)?['strong']:['dim']);
   graph.setElementState(states,false);
  }
 }
 panel.onclick=e=>{const b=e.target.closest('[data-id],[data-areaid]');if(!b)return;if(b.dataset.areaid){area=b.dataset.areaid;render()}else {const id=b.dataset.id;if(!adj.has(id)){ego=id;selected=id;render()}else show(id)}};
 show(selected);
 if(!papers.length){host.innerHTML='<div class="rn-empty">当前条件下没有可显示的文献关系，请更换筛选条件。</div>';return}
 const W=host.clientWidth||900,H=host.clientHeight||600,scale=Math.max(1,Math.sqrt(papers.length*1290/(W*H)));
 const {coords,labels}=arrange(papers,adj,W*scale,H*scale);
 const nodes=papers.map(p=>{const [x,y,size,label]=coords.get(p.id),n=adj.get(p.id).length;
  return {id:p.id,style:{x,y,size,fill:color(p),stroke:n?'#fff':'#829b9b',lineWidth:n?1.1:1,fillOpacity:.88,cursor:'pointer',...label}}
 });
 const links=edges.map((e,j)=>({id:'r'+j,source:e.source,target:e.target,style:{stroke:colors[e.type],lineWidth:e.type==='ref'?1.3:1.05,lineDash:['key','author'].includes(e.type)?[4,3]:undefined,opacity:papers.length>120?(e.type==='ref'?.37:e.type==='similar'?.23:.19):.57,endArrow:e.type==='ref',endArrowSize:5}}));
 try{
  const g=graph=new window.G6.Graph({container:host,width:W,height:H,animation:false,zoomRange:[.08,12],padding:18,data:{nodes:[...nodes,...labels],edges:links},node:{type:'circle',state:{chosen:{stroke:'#c86550',lineWidth:4,opacity:1},near:{stroke:'#075e62',lineWidth:1.7,opacity:1},dim:{opacity:.12}}},edge:{type:'line',state:{dim:{opacity:.015},strong:{opacity:1,lineWidth:2.4}}},behaviors:['drag-canvas','zoom-canvas',{type:'drag-element',enable:e=>!motionFX||motionFX.snapped(e.target?.id)===e.target?.id}]});
  const tween=ms=>animateMap?{duration:ms,easing:'ease-out'}:false;
  const fit=(smooth=false)=>g.fitView({when:'always',direction:'both'},smooth?tween(320):false);
  const zoom=k=>{motionFX?.finish();g.zoomBy(k,tween(240))};
  $('#rnFit').onclick=()=>{motionFX?.finish();fit(true)};$('#rnPlus').onclick=()=>zoom(1.25);$('#rnMinus').onclick=()=>zoom(.8);
  g.on('node:click',e=>{const id=motionFX?.snapped(e.target.id)??e.target.id;show(adj.has(id)?id:'')});
  g.on('canvas:click',()=>show(motionFX?.snapped()||''));
  g.on('edge:click',()=>{const id=motionFX?.snapped();if(id)show(id)});
  for(const ev of ['canvas:dblclick','edge:dblclick'])g.on(ev,()=>{const id=motionFX?.snapped();if(id)openReader(id)});
  g.on('node:dblclick',e=>{const id=motionFX?.snapped(e.target.id)??e.target.id;if(adj.has(id))openReader(id)});
  g.on('node:contextmenu',e=>{const id=motionFX?.snapped(e.target.id)??e.target.id;if(adj.has(id)){e.preventDefault?.();paperMenu(id,e.client.x,e.client.y)}});
  function describe(id){const p=byId.get(id);if(!p)return;tip.hidden=false;tip.textContent=title(p)+' · '+(p.year||'年份未知')+' · '+adj.get(p.id).length+' 条关系'}
  g.on('node:pointerenter',e=>{if(!animateMap||!motionFX)describe(e.target.id)});
  g.on('node:pointerleave',()=>{if(!animateMap||!motionFX)tip.hidden=true});
  if(animateMap)host.style.opacity=0;
  g.render().then(async()=>{if(serial!==version)return;await fit();if(serial!==version)return;if(selected)show(selected);
   try{motionFX=networkMotion(g,host,nodes,edges,links,adj,previous,describe,byId,show)}catch(e){host.style.opacity=1;console.error(e)}
   let width=W,height=H;
   watch=new ResizeObserver(()=>{
    if(!host.clientWidth||!host.clientHeight||serial!==version||(host.clientWidth===width&&host.clientHeight===height))return;
    g.setSize(width=host.clientWidth,height=host.clientHeight);motionFX?.resize();motionFX?.finish();fit()
   });watch.observe(host)}).catch(err=>{if(serial===version){console.error(err);toast('网络图绘制失败，请切换到分类树',{error:true})}});
 }catch(err){console.error(err);host.textContent='网络图未能载入，可切换到分类树。'}
}

