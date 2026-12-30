/* 京都OW 人物システム(仮モデル) PlayCanvas 2.7.4 / グローバル KyotoCharacter */
(function (g) {
'use strict';
// 骨: [名前, 親, バインド位置(身長1.70m)]
const BONES = [['hips',null,[0,.95,0]],['spine','hips',[0,1.08,0]],['chest','spine',[0,1.27,0]],['neck','chest',[0,1.47,0]],['head','neck',[0,1.55,0]]];
for (const [s,x] of [['L',1],['R',-1]]) BONES.push(
  ['arm'+s,'chest',[.19*x,1.42,0]],['fore'+s,'arm'+s,[.215*x,1.13,0]],['hand'+s,'fore'+s,[.23*x,.87,0]],
  ['thigh'+s,'hips',[.095*x,.92,0]],['shin'+s,'thigh'+s,[.095*x,.50,0]],['foot'+s,'shin'+s,[.095*x,.09,0]]);
const ID = {}; BONES.forEach((b,i)=>ID[b[0]]=i);
const P = n => BONES[ID[n]][2];

class Builder {
  constructor(seg){this.seg=seg;this.p=[];this.i=[];this.bi=[];this.bw=[];}
  // rings: [x,y,z,rx,rz,boneA,boneB,boneBの重み]
  tube(rings, cap=true){
    const n=this.seg, base=this.p.length/3;
    const add=(x,y,z,r)=>{this.p.push(x,y,z);this.bi.push(ID[r[5]],ID[r[6]||r[5]],0,0);const w=r[7]||0;this.bw.push(1-w,w,0,0);};
    for(const r of rings) for(let k=0;k<n;k++){const a=k/n*Math.PI*2;add(r[0]+Math.cos(a)*r[3],r[1],r[2]+Math.sin(a)*r[4],r);}
    const down = rings[rings.length-1][1] < rings[0][1];
    const tri=(a,b,c)=>down?this.i.push(a,b,c):this.i.push(a,c,b);
    for(let j=0;j<rings.length-1;j++) for(let k=0;k<n;k++){
      const a=base+j*n+k,b=base+j*n+(k+1)%n,c=a+n,d=b+n; tri(a,b,c);tri(b,d,c);}
    if(cap) for(const [j,first] of [[0,true],[rings.length-1,false]]){
      const r=rings[j],c=this.p.length/3;add(r[0],r[1],r[2],r);
      for(let k=0;k<n;k++){const a=base+j*n+k,b=base+j*n+(k+1)%n;first?tri(c,b,a):tri(c,a,b);}
    }
  }
  ball(x,y,z,rx,ry,rz,bone,from=-1,to=1){
    const R=[],N=this.seg>8?7:4;
    for(let j=0;j<=N;j++){const t=from+(to-from)*j/N,c=Math.sqrt(Math.max(0,1-t*t));R.push([x,y+ry*t,z,rx*c+.002,rz*c+.002,bone]);}
    this.tube(R);
  }
}
const mix=(a,b,t)=>a+(b-a)*t;

// ---- 体と服の形状 ----
function torso(B,o,pad,yLo,yHi){
  const f=o.female;
  const prof=[[.86,f?.165:.15,.11,'hips'],[.95,f?.17:.152,.115,'hips'],[1.07,f?.118:.135,.09,'spine','hips',.4],[1.2,f?.135:.155,f?.11:.1,'spine','chest',.5],[1.33,f?.15:.175,f?.12:.11,'chest'],[1.43,f?.17:.2,.09,'chest'],[1.48,.06,.055,'chest','neck',.5]];
  B.tube(prof.filter(r=>r[0]>=yLo&&r[0]<=yHi).map(r=>[0,r[0],0,r[1]+pad,r[2]+pad,r[3],r[4],r[5]]));
}
function limb(B,a,b,c,r0,r1,r2,len,pad){ // 2関節の筒。len=覆う割合
  const A=P(a),M=P(b),E=P(c),R=[];
  for(const t of [0,.12,.25,.4,.47,.5,.53,.6,.75,.88,1]){
    if(t>len+.001) break;
    const up=t<=.5,u=up?t*2:t*2-1,S=up?A:M,T=up?M:E;
    const r=(up?mix(r0,r1,u):mix(r1,r2,u))+pad;
    const w=Math.max(0,Math.min(1,(t-.4)*5));
    R.push([mix(S[0],T[0],u),mix(S[1],T[1],u),0,r,r,a,b,w]);
  }
  if(R.length>1) B.tube(R);
}
const arms=(B,len,pad,f)=>{for(const s of 'LR') limb(B,'arm'+s,'fore'+s,'hand'+s,f?.043:.052,f?.033:.039,.025,len,pad);};
const legs=(B,len,pad,flare,f)=>{for(const s of 'LR') limb(B,'thigh'+s,'shin'+s,'foot'+s,f?.082:.08,.052+flare*.5,.036+flare,len,pad);};

// ---- 服カタログ: [id, 名前, パラメータ] s=袖丈 p=厚み h=裾の高さ l=脚丈 w=裾幅 ----
const list=(rows)=>rows.map(([id,name,o])=>Object.assign({id,name},o));
const CATALOG={
 tops:list([['tee','無地Tシャツ',{s:.35}],['print','プリントTシャツ',{s:.35,print:1}],['polo','ポロシャツ',{s:.35,collar:1}],['ssshirt','半袖シャツ',{s:.4,collar:1,open:1}],['shirt','長袖シャツ',{s:.96,collar:1,open:1}],['big','オーバーサイズT',{s:.48,p:.028,h:.9}],['long','ロンT',{s:.96}],['hoodie','パーカー',{s:.98,p:.022,hood:1}],['zip','ジップパーカー',{s:.98,p:.022,hood:1,open:1}],['sweat','スウェット',{s:.98,p:.02}],['trainer','トレーナー',{s:.98,p:.017}],['knit','ニット',{s:.98,p:.018,rough:1}],['cardi','カーディガン',{s:.98,p:.02,open:1,rough:1}],['sweater','厚手セーター',{s:.98,p:.028,rough:1}],['turtle','タートルネック',{s:.98,p:.013,turtle:1}],['vest','ベスト',{s:0,p:.022}]]),
 outer:list([['none','なし',{}],['denim','デニムジャケット',{p:.032,h:.95,collar:1}],['ma1','MA-1',{p:.045,h:.95}],['down','ダウンジャケット',{p:.065,h:.9,quilt:1}],['padded','中綿ジャケット',{p:.05,h:.9}],['mountain','マウンテンパーカー',{p:.042,h:.86,hood:1}],['coach','コーチジャケット',{p:.032,h:.9,collar:1}],['tailored','テーラード',{p:.03,h:.86,collar:1}],['blouson','ブルゾン',{p:.038,h:.95}],['stadium','スタジャン',{p:.042,h:.95,sleeve2:1}],['trench','トレンチコート',{p:.038,hem:.52,collar:1}],['chester','チェスターコート',{p:.038,hem:.55,collar:1}],['longcoat','ロングコート',{p:.044,hem:.38}],['riding','ライディングジャケット',{p:.04,h:.93,collar:1,pads:1}]]),
 bottoms:list([['skinny','スキニー',{l:.96,p:.006}],['straight','ストレート',{l:.96,p:.015,w:.016}],['wide','ワイドパンツ',{l:.96,p:.028,w:.045}],['slacks','スラックス',{l:.97,p:.014,w:.01}],['chino','チノパン',{l:.94,p:.015,w:.008}],['cargo','カーゴパンツ',{l:.95,p:.024,w:.02,pocket:1}],['jeans','ジーンズ',{l:.96,p:.012,w:.01}],['sweatp','スウェットパンツ',{l:.94,p:.024}],['half','ハーフパンツ',{l:.52,p:.022}],['short','ショートパンツ',{l:.3,p:.02}],['ridingp','ライディングパンツ',{l:.97,p:.022,w:.012,pads:1}]]),
 shoes:list([['sneaker','スニーカー',{t:.11}],['high','ハイカット',{t:.17}],['low','ローカット',{t:.09}],['leather','革靴',{t:.09,gloss:1}],['loafer','ローファー',{t:.075,gloss:1}],['boots','ブーツ',{t:.23}],['sandal','サンダル',{t:.04}],['rboots','ライディングブーツ',{t:.3,p:.008}]]),
 head:list([['none','なし',{}],['cap','キャップ',{}],['beanie','ニット帽',{}],['hat','ハット',{}],['full','フルフェイス',{}],['jet','ジェットヘル',{}]]),
 eyes:list([['none','なし',{}],['glasses','メガネ',{}],['sun','サングラス',{}]]),
 bag:list([['none','なし',{}],['ruck','リュック',{}],['shoulder','ショルダー',{}],['tote','トート',{}]]),
 neck:list([['none','なし',{}],['muffler','マフラー',{}],['necklace','ネックレス',{}]]),
 wrist:list([['none','なし',{}],['watch','腕時計',{}],['glove','ライディンググローブ',{}]])
};
const COLORS={黒:'#1c1c1e',白:'#eeeee8',グレー:'#85868a',ネイビー:'#1f2a47',ベージュ:'#c6ad88',赤:'#a92f2f',青:'#2f62b0',緑:'#3f6b4a',黄:'#d9b23a'};
const SLOTS=Object.keys(CATALOG);
const mk=(tops,outer,bottoms,shoes,c,extra)=>{const d={tops,outer,bottoms,shoes,head:'none',eyes:'none',bag:'none',neck:'none',wrist:'none'};Object.assign(d,extra);const col={};SLOTS.forEach((s,i)=>col[s]=c[i]||'黒');return{items:d,colors:col};};
const PRESETS={
 '春1':mk('shirt','coach','chino','sneaker',['白','ネイビー','ベージュ','白']),'春2':mk('hoodie','none','jeans','low',['グレー','黒','青','白']),
 '夏1':mk('tee','none','half','sandal',['白','黒','ベージュ','黒'],{head:'cap'}),'夏2':mk('polo','none','short','low',['青','黒','白','白'],{eyes:'sun'}),
 '秋1':mk('sweat','denim','chino','sneaker',['ベージュ','青','黒','白']),'秋2':mk('knit','blouson','slacks','loafer',['緑','黒','グレー','黒']),
 '冬1':mk('sweater','down','jeans','boots',['白','黒','ネイビー','黒'],{neck:'muffler'}),'冬2':mk('turtle','chester','slacks','leather',['黒','グレー','黒','黒']),
 'ライディング':mk('long','riding','ridingp','rboots',['グレー','黒','黒','黒'],{head:'full',wrist:'glove'})
};

function buildSlot(slot,it,o,seg){ // 返り値: [[Builder, 色指定]]
  const B=new Builder(seg),C=new Builder(seg),f=o.female,out=[[B,null]];
  if(slot==='tops'){const p=it.p||.008;torso(B,o,p,it.h||.95,1.5);arms(B,it.s,p,f);
    if(it.hood)B.ball(0,1.46,-.11,.11,.09,.07,'chest');
    if(it.turtle)B.tube([[0,1.46,0,.062,.062,'neck'],[0,1.54,0,.056,.056,'neck']],false);}
  if(slot==='outer'&&it.id!=='none'){torso(B,o,it.p,it.h||.95,1.5);arms(B,.97,it.p*.8,f);
    if(it.hem){const h=it.hem;for(const [s,x] of [['L',1],['R',-1]])B.tube([[.078*x,.98,0,.1+it.p*.6,.14+it.p*.6,'hips'],[.095*x,(1+h)/2,0,.095+it.p*.5,.135,'hips','thigh'+s,.6],[.1*x,h,0,.09+it.p*.5,.14,'thigh'+s]],false);}
    if(it.hood)B.ball(0,1.47,-.13,.12,.1,.08,'chest');
    if(it.quilt)for(const y of [1.07,1.2,1.33])C.tube([[0,y,0,.17+it.p,.11+it.p,'chest'],[0,y+.008,0,.17+it.p,.11+it.p,'chest']],false);
    if(it.quilt)out.push([C,'#55565c']);
    if(it.pads){for(const x of [1,-1]){const s=x>0?'L':'R';C.ball(.21*x,1.41,0,.082,.06,.082,'arm'+s);C.ball(.215*x,1.13,-.04,.055,.065,.045,'fore'+s);}out.push([C,'#3a3b40']);}}
  if(slot==='outer'&&it.id==='none')return[];
  if(slot==='bottoms'){const p=it.p;torso(B,o,p*.7+.004,.86,1.07);legs(B,it.l,p,it.w||0,f);
    if(it.pocket)for(const x of [1,-1])B.ball(.17*x,.66,0,.035,.09,.06,'thigh'+(x>0?'L':'R'));
    if(it.pads){for(const x of [1,-1])C.ball(.095*x,.5,.06,.055,.08,.035,'shin'+(x>0?'L':'R'));out.push([C,'#3a3b40']);}}
  if(slot==='shoes')for(const [s,x] of [['L',1],['R',-1]]){const X=.095*x,p=it.p||0;
    B.ball(X,.045,.045,.058+p,.045,.13+p,'foot'+s);C.ball(X,.012,.045,.062+p,.014,.137+p,'foot'+s);
    if(it.t>.1)B.tube([[X,.06,0,.052+p,.058+p,'foot'+s],[X,it.t+.04,0,.05+p,.052+p,'shin'+s]],false);
    out[1]=[C,'#d8d5cc'];}
  if(slot==='head'){
    if(it.id==='cap'){B.ball(0,1.66,0,.108,.085,.115,'head',0,1);B.ball(0,1.665,.13,.07,.008,.06,'head');}
    if(it.id==='beanie')B.ball(0,1.65,-.005,.11,.12,.118,'head',0,1);
    if(it.id==='hat'){B.ball(0,1.69,0,.1,.09,.108,'head',0,1);B.ball(0,1.69,0,.19,.008,.19,'head');}
    if(it.id==='full'){B.ball(0,1.635,0,.138,.15,.152,'head');C.ball(0,1.645,.095,.11,.04,.065,'head');out.push([C,'#27333d']);}
    if(it.id==='jet'){B.ball(0,1.645,-.01,.135,.14,.145,'head',-.1,1);for(const x of [1,-1])B.ball(.11*x,1.6,-.02,.035,.08,.08,'head');}
    if(it.id==='none')return[];}
  if(slot==='eyes'){if(it.id==='none')return[];for(const x of [1,-1])B.ball(.036*x,1.635,.103,.028,.016,.005,'head');B.ball(0,1.64,.108,.012,.003,.003,'head');}
  if(slot==='bag'){if(it.id==='none')return[];
    if(it.id==='ruck')B.ball(0,1.25,-.19,.14,.19,.09,'chest');
    if(it.id==='shoulder'){B.ball(.22,.98,0,.05,.09,.13,'hips');B.tube([[.2,1.03,.09,.012,.012,'hips'],[-.1,1.45,.11,.012,.012,'chest']]);}
    if(it.id==='tote'){B.ball(-.29,.66,0,.04,.14,.15,'handR');B.tube([[-.23,.86,0,.008,.008,'handR'],[-.29,.78,0,.008,.008,'handR']]);}}
  if(slot==='neck'){if(it.id==='none')return[];const t=it.id==='muffler';B.tube([[0,1.46,0,t?.095:.052,t?.095:.052,'neck'],[0,t?1.53:1.468,0,t?.078:.052,t?.078:.052,'neck']],false);}
  if(slot==='wrist'){if(it.id==='none')return[];for(const [s,x] of (it.id==='watch'?[['L',1]]:[['L',1],['R',-1]])){
    if(it.id==='watch')B.tube([[.229*x,.89,0,.031,.031,'fore'+s],[.229*x,.915,0,.032,.032,'fore'+s]]);
    else{B.ball(.232*x,.815,0,.033,.066,.046,'hand'+s);B.tube([[.229*x,.85,0,.034,.036,'hand'+s],[.227*x,.93,0,.04,.04,'fore'+s]],false);}}}
  return out;
}
function body(o,seg){
  const S=new Builder(seg),H=new Builder(seg),E=new Builder(seg),f=o.female;
  torso(S,o,0,.86,1.5);arms(S,1,0,f);legs(S,1,0,0,f);
  S.tube([[0,1.45,0,f?.043:.052,.047,'neck'],[0,1.56,0,f?.04:.047,.045,'neck','head',.7]]);
  S.ball(0,1.63,.005,f?.088:.095,.115,.102,'head');S.ball(0,1.615,.105,.014,.026,.018,'head');
  for(const [s,x] of [['L',1],['R',-1]]){S.ball(.095*x,1.625,0,.012,.028,.018,'head');
    S.ball(.232*x,.82,0,.022,.058,.036,'hand'+s);S.ball(.212*x,.84,.032,.012,.035,.012,'hand'+s);
    S.ball(.095*x,.045,.04,.045,.04,.11,'foot'+s);
    E.ball(.035*x,1.637,.095,.011,.006,.006,'head');H.ball(.036*x,1.66,.096,.022,.004,.006,'head');}
  E.ball(0,1.575,.092,.023,.005,.008,'head');
  H.ball(0,1.645,-.012,.104,.118,.112,'head',.25,1);H.ball(0,f?1.58:1.625,-.05,.092,f?.13:.08,.065,'head');
  return[[S,'#d9a786'],[H,'#241a16'],[E,'#4a2a26']];
}

class Character {
  constructor(app,opt={}){
    this.app=app;this.o=Object.assign({female:false,height:1.7,light:false},opt);
    this.root=new pc.Entity('character');this.model=new pc.Entity('model');this.root.addChild(this.model);
    this.bones=BONES.map(b=>new pc.Entity(b[0]));
    BONES.forEach(([n,par,p],i)=>{const q=par?P(par):[0,0,0];this.bones[i].setLocalPosition(p[0]-q[0],p[1]-q[1],p[2]-q[2]);(par?this.bones[ID[par]]:this.model).addChild(this.bones[i]);});
    this.skin=new pc.Skin(app.graphicsDevice,BONES.map(b=>new pc.Mat4().setTranslate(-b[2][0],-b[2][1],-b[2][2])),BONES.map(b=>b[0]));
    this.parts={};this.mats={};this.items={};this.colors={};this.anim='idle';this.t=0;this.ride=0;this.cur={};
    // 実車に合わせて変更する接続点(人物ローカル座標)
    this.anchors={seat:[0,.82,-.12],grip:[.27,.93,.43],peg:[.2,.36,-.02]};
    this.apply(PRESETS['春1']);this.setHeight(this.o.height);
  }
  material(hex,rough,gloss){const k=hex+rough+gloss;if(!this.mats[k]){const m=new pc.StandardMaterial();m.diffuse=new pc.Color().fromString(hex);m.gloss=gloss?.75:rough?.1:.28;m.useMetalness=true;m.metalness=0;m.update();this.mats[k]=m;}return this.mats[k];}
  setSlot(key,list){
    const old=this.parts[key];if(old){old.entity.destroy();delete this.parts[key];}
    const mis=[],meshes=[];
    for(const [B,hex,rough,gloss] of list){if(!B.i.length)continue;
      const d=this.app.graphicsDevice,m=new pc.Mesh(d),n=B.p.length/3;m.skin=this.skin;
      m.setPositions(B.p);m.setNormals(pc.calculateNormals(B.p,B.i));m.setIndices(B.i);
      m.setVertexStream(pc.SEMANTIC_BLENDINDICES,new Uint8Array(B.bi),4,n,pc.TYPE_UINT8);
      m.setVertexStream(pc.SEMANTIC_BLENDWEIGHT,new Float32Array(B.bw),4,n,pc.TYPE_FLOAT32);
      m.update();
      const mi=new pc.MeshInstance(m,this.material(hex,rough,gloss),this.model);
      const si=new pc.SkinInstance(this.skin);si.bones=this.bones;si.rootBone=this.bones[0];mi.skinInstance=si;mi.cull=false;
      mis.push(mi);meshes.push(m);}
    if(!mis.length)return;
    const e=new pc.Entity(key);this.model.addChild(e);e.addComponent('render',{meshInstances:mis});this.parts[key]={entity:e,meshes};
  }
  get seg(){return this.o.light?7:14;}
  wear(slot,id,color){
    const it=CATALOG[slot].find(x=>x.id===id);if(!it)return;
    this.items[slot]=id;if(color)this.colors[slot]=color;
    const hex=COLORS[this.colors[slot]]||COLORS['黒'];
    const L=buildSlot(slot,it,this.o,this.seg).map(([B,c])=>[B,c||hex,it.rough,it.gloss]);
    if(slot==='tops'&&(it.print||it.open||it.collar)){const D=new Builder(this.seg),z=(this.o.female?.12:.11)+(it.p||.008);
      if(it.print)D.ball(0,1.3,z,.065,.055,.006,'chest');
      if(it.open)D.tube([[0,.98,z-.012,.006,.006,'hips'],[0,1.2,z-.004,.006,.006,'spine'],[0,1.4,z-.01,.006,.006,'chest']]);
      if(it.collar)for(const x of [1,-1])D.ball(.045*x,1.455,.075,.038,.014,.03,'chest');
      L.push([D,this.colors[slot]==='白'?'#85868a':'#eeeee8']);}
    this.setSlot(slot,L);
  }
  apply(set){Object.assign(this.colors,set.colors);for(const s of SLOTS)this.wear(s,set.items[s]);this.rebuildBody();}
  rebuildBody(){this.setSlot('body',body(this.o,this.seg));}
  setOptions(o){Object.assign(this.o,o);this.apply(this.getOutfit());this.setHeight(this.o.height);}
  getOutfit(){return JSON.parse(JSON.stringify({items:this.items,colors:this.colors}));}
  setHeight(h){this.o.height=h;const s=h/1.7;this.model.setLocalScale(s,s,s);}
  play(name){
    if(name==='helmet'){this.wear('head',this.items.head==='full'?'none':'full');name='reach';}
    if(name==='gloves'){this.wear('wrist',this.items.wrist==='glove'?'none':'glove');name='hands';}
    if(name==='ride'){if(this.anim==='ride')return;this.ride=0;}
    if(name==='dismount'&&this.anim!=='ride')return;
    this.anim=name;this.t=0;
  }
  pose(){ // 各骨の目標回転(度)と腰の位置
    const t=this.t,a=this.anim,r={},set=(n,x,y=0,z=0)=>r[n]=[x,y,z];let hy=.95,hz=0,mx=0,yaw=0;
    set('armL',0,0,5);set('armR',0,0,-5);set('foreL',-8);set('foreR',-8);
    set('chest',Math.sin(t*1.8)*1.2);
    if(a==='walk'||a==='run'){const run=a==='run',w=t*(run?10:5.6),A=run?48:28;
      for(const [s,k] of [['L',0],['R',Math.PI]]){const q=Math.sin(w+k),c=Math.cos(w+k);
        set('thigh'+s,-q*A);set('shin'+s,Math.max(0,c)*(run?95:50)+4);set('foot'+s,q*8);
        set('arm'+s,q*A*.8,0,s==='L'?5:-5);set('fore'+s,run?-80:-18);}
      set('spine',run?12:3);hy=.93+Math.abs(Math.cos(w))*(run?.06:.025);}
    if(a==='wave'){set('armR',0,0,-150);set('foreR',0,0,-25+Math.sin(t*9)*28);}
    if(a==='arms'){const q=Math.sin(t*3)*60;set('armL',-60-q*.5,0,15);set('armR',-60+q*.5,0,-15);}
    if(a==='turn'){yaw=Math.min(1,t/.9)*180;set('head',0,Math.sin(Math.min(1,t/.9)*Math.PI)*40);}
    if(a==='crouch'){hy=.52;hz=-.12;set('spine',28);for(const s of 'LR'){set('thigh'+s,-105);set('shin'+s,128);set('foot'+s,-23);set('arm'+s,-45);}}
    if(a==='sit'){hy=.55;hz=-.2;for(const s of 'LR'){set('thigh'+s,-88);set('shin'+s,88);set('arm'+s,-30);set('fore'+s,-50);}}
    if(a==='reach'&&t<1.4)for(const [s,z] of [['L',1],['R',-1]]){set('arm'+s,-105,0,20*z);set('fore'+s,-125,0,-15*z);}
    if(a==='hands'&&t<1.4)for(const [s,z] of [['L',1],['R',-1]]){set('arm'+s,-30,0,-8*z);set('fore'+s,-90,0,-28*z);}
    if((a==='reach'||a==='hands')&&t>1.4)this.anim='idle';
    let w=0;
    if(a==='ride'||a==='dismount'){
      // k: 0=バイク脇の手前, 1=脇に立つ, 2=またぐ, 3=乗車姿勢
      const k=a==='ride'?Math.min(3,t*1.1):Math.max(0,3-t*1.1),u=Math.max(0,Math.min(1,k-1)),v=Math.max(0,Math.min(1,k-2));
      mx=k<1?mix(1.3,.55,k):mix(.55,0,u);
      if(k<1){const q=Math.sin(t*7);set('thighL',-q*22);set('thighR',q*22);set('shinL',20);set('shinR',20);}
      else{const lift=Math.sin(u*Math.PI);set('thighR',-30*lift,0,-70*lift);set('shinR',65*lift);set('spine',22*lift);hy=.95+.07*lift;}
      hy=mix(hy,this.anchors.seat[1]+.08,v);hz=this.anchors.seat[2]*u;
      w=v;if(v>0){set('spine',24*v);set('chest',14*v);set('neck',-14*v);set('head',-16*v);}
      if(a==='dismount'&&k<=0)this.anim='idle';}
    return{r,hy,hz,mx,yaw,w};
  }
  update(dt){
    this.t+=dt;const p=this.pose(),k=1-Math.exp(-dt*12),c=this.cur;
    const sm=(n,v)=>c[n]=c[n]===undefined?v:c[n]+(v-c[n])*k;
    BONES.forEach(([n],i)=>{if(n==='hips')return;const v=p.r[n]||[0,0,0];this.bones[i].setLocalEulerAngles(sm(n+0,v[0]),sm(n+1,v[1]),sm(n+2,v[2]));});
    this.bones[0].setLocalPosition(sm('mx',p.mx),sm('hy',p.hy),sm('hz',p.hz));
    this.model.setLocalEulerAngles(0,this.anim==='turn'?p.yaw:sm('yaw',p.yaw),0);
    if(p.w>0){const A=this.anchors;for(const [s,x] of [['L',1],['R',-1]]){
      this.ik('arm'+s,'fore'+s,'hand'+s,[A.grip[0]*x,A.grip[1],A.grip[2]],[x*.5,-.5,-.3],p.w);
      this.ik('thigh'+s,'shin'+s,'foot'+s,[A.peg[0]*x,A.peg[1],A.peg[2]],[x*.15,.2,1],p.w);}}
  }
  ik(a,b,c,target,pole,w){ // 2ボーンIK
    const E=n=>this.bones[ID[n]],wt=this.model.getWorldTransform();
    const T=wt.transformPoint(new pc.Vec3(...target)),A=E(a).getPosition().clone(),s=this.o.height/1.7;
    const l1=new pc.Vec3(...P(a)).distance(new pc.Vec3(...P(b)))*s,l2=new pc.Vec3(...P(b)).distance(new pc.Vec3(...P(c)))*s;
    const d=new pc.Vec3().sub2(T,A),L=Math.min(d.length(),(l1+l2)*.999);d.normalize();
    const h=this.model.getRotation().transformVector(new pc.Vec3(...pole));h.sub(d.clone().mulScalar(h.dot(d))).normalize();
    const cs=Math.max(-1,Math.min(1,(l1*l1+L*L-l2*l2)/(2*l1*L)));
    const J=A.clone().add(d.clone().mulScalar(cs*l1)).add(h.mulScalar(Math.sqrt(1-cs*cs)*l1));
    const aim=(n,child,to)=>{const bone=E(n),from=new pc.Vec3(...P(child)).sub(new pc.Vec3(...P(n))).normalize();
      this.model.getRotation().transformVector(from,from);
      const dir=to.clone().sub(bone.getPosition()).normalize(),x=new pc.Vec3().cross(from,dir);
      const q=new pc.Quat(x.x,x.y,x.z,1+from.dot(dir)).normalize().mul(this.model.getRotation());
      bone.setRotation(new pc.Quat().slerp(bone.getRotation().clone(),q,w));};
    aim(a,b,J);aim(b,c,A.clone().add(d.mulScalar(L)));
  }
  triangles(){let n=0;for(const k in this.parts)this.parts[k].entity.render.meshInstances.forEach(m=>n+=m.mesh.primitive[0].count/3);return n;}
  destroy(){Object.keys(this.parts).forEach(k=>this.setSlot(k,[]));Object.values(this.mats).forEach(m=>m.destroy());this.root.destroy();}
}
g.KyotoCharacter={Character,CATALOG,COLORS,PRESETS,SLOTS};
})(window);
