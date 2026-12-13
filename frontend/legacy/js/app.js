const $=id=>document.getElementById(id);
const RULES=["Treat every weapon as loaded.","Keep the muzzle pointed in a safe direction at all times.","Keep your finger off the trigger until your sights are on the target and you decide to fire.","Know your target and what is beyond it.","Clear the weapon (magazine out, chamber checked) before any disassembly or assembly.","Obey all range commands immediately."];
$("rules").innerHTML=RULES.map(r=>"<li>"+r+"</li>").join("");
const COL=[0x2e7d32,0x1565c0,0xf9a825,0xc62828,0x6a1b9a];

// ===== WEAPON DATA: add weapons here. parts = [name, colour, instruction] in DISASSEMBLY order. ok:false = placeholder =====
const ph=(name,cd,mag,spread,reload,names)=>({name,cd,mag,spread,reload,ok:false,parts:names.map((n,i)=>[n,COL[i],"Placeholder step: replace with the official procedure."])});
const W={
 ak47:{name:"AK-47",cd:.1,mag:30,spread:.012,reload:2.5,ok:true,parts:[
  ["Magazine",COL[0],"Remove the magazine, lock the bolt back and visually check that the chamber is empty."],
  ["Dust cover",COL[1],"Press the recoil spring guide forward and lift off the dust cover."],
  ["Recoil spring & guide",COL[2],"Remove the recoil spring and guide rod."],
  ["Bolt carrier & bolt",COL[3],"Slide the carrier to the rear and lift it out with the bolt."],
  ["Gas tube & handguard",COL[4],"Release the gas tube lock and lift off the gas tube and upper handguard."]]},
 smg:ph("SMG",.08,30,.02,2.5,["Magazine","Top cover","Return spring","Bolt group","Barrel / handguard"]),
 mmg:ph("MMG",.07,100,.03,5,["Ammunition box / belt","Top cover","Bolt & return spring","Barrel","Bipod / mount"]),
 faz:ph("FAZ",.15,20,.008,2.5,["Magazine","Top cover","Recoil spring","Bolt carrier","Gas parts / handguard"]),
 mortar:ph("81 mm (aiming drill)",3,1,.004,4,["Sight","Barrel (tube)","Bipod","Base plate","Accessories"])
};
W.mortar.far=true;
// Firing positions: eye height (m) and steadiness multiplier (lower = steadier)
const POS={standing:{n:"Standing",h:1.6,s:1},kneeling:{n:"Kneeling",h:1.15,s:.75},sitting:{n:"Sitting",h:.95,s:.65},prone:{n:"Prone",h:.4,s:.4}};
// Weapon model sizes: [receiver, barrel, stock, magazine, bipod, ammo box]
const GS={ak47:[.45,.35,.25,1,0,0],smg:[.35,.15,.15,1,0,0],mmg:[.6,.45,.3,0,1,1],faz:[.55,.3,.28,1,0,0]};
// Bench part shapes: [type, a, b, c]
const SH=[["b",.12,.2,.1],["b",.4,.05,.14],["c",.03,.3],["b",.36,.08,.12],["c",.025,.4]];

// ===== Sound and range officer voice =====
let AC;
const snd=(f,d,k,v)=>{try{AC=AC||new(window.AudioContext||window.webkitAudioContext)();const o=AC.createOscillator(),g=AC.createGain();o.type=k||"square";o.frequency.value=f;g.gain.setValueAtTime(v||.12,AC.currentTime);g.gain.exponentialRampToValueAtTime(.001,AC.currentTime+d);o.connect(g);g.connect(AC.destination);o.start();o.stop(AC.currentTime+d)}catch(e){}};
const say=t=>{snd(700,.12);try{speechSynthesis.cancel();speechSynthesis.speak(new SpeechSynthesisUtterance(t))}catch(e){}};

// ===== Scene =====
const R=new THREE.WebGLRenderer({antialias:true});
R.setPixelRatio(Math.min(devicePixelRatio,2));R.setSize(innerWidth,innerHeight);R.xr.enabled=true;
R.domElement.style.cssText="position:fixed;inset:0";document.body.prepend(R.domElement);
const S=new THREE.Scene();S.background=new THREE.Color(0xa9c8e0);S.fog=new THREE.Fog(0xa9c8e0,60,220);
const rig=new THREE.Group();S.add(rig);
const cam=new THREE.PerspectiveCamera(70,innerWidth/innerHeight,.05,300);cam.position.y=1.6;rig.add(cam);
S.add(new THREE.HemisphereLight(0xffffff,0x56644a,1));
const sun=new THREE.DirectionalLight(0xffffff,.8);sun.position.set(5,10,5);S.add(sun);
const gnd=new THREE.Mesh(new THREE.PlaneGeometry(400,400),new THREE.MeshLambertMaterial({color:0x6f8f52}));gnd.rotation.x=-Math.PI/2;S.add(gnd);
const range=new THREE.Group(),bench=new THREE.Group(),rack=new THREE.Group();S.add(range,bench,rack);
const RC=new THREE.Raycaster(),v1=new THREE.Vector3(),v2=new THREE.Vector3(),q=new THREE.Quaternion(),clock=new THREE.Clock();
let w=W.ak47,held=null,hv=null,pos="standing",mode="arm",acked=false,ammo=0,rel=0,cool=0,shots=0,hits=0,score=0,yaw=0,pitch=0,step=0,mist=0,t0=0,tEnd=0,msg="",tg=[],tm=[],parts=[],tp=-1,tt=0,res="",wasVR=false,hudT=0;
const keys={};

// ===== FIBUA town: obstacles [cx,cz,w,d,h,colour] (h>3 = building, else cover wall); enemy firing points [x,z,floorHeight] =====
const OB=[[-15,-14,12,10,7,0x8d8d86],[0,-19.85,10,.3,3.2,0x9a8f7a],[-4.85,-16,.3,8,3.2,0x9a8f7a],[4.85,-16,.3,8,3.2,0x9a8f7a],[-2.9,-12.15,4.2,.3,3.2,0x9a8f7a],[2.9,-12.15,4.2,.3,3.2,0x9a8f7a],[-1.4,-16,7.2,.3,3.2,0x9a8f7a],[4.4,-16,1.2,.3,3.2,0x9a8f7a],[15,-14,12,10,6,0x8a8f94],[-15,2,10,12,6,0x9a8f7a],[14,4,10,12,8,0x8d8d86],[0,-5.85,6,.3,3.2,0x8a8f94],[-2.85,-3,.3,6,3.2,0x8a8f94],[2.85,-3,.3,6,3.2,0x8a8f94],[-1.9,-.15,2.2,.3,3.2,0x8a8f94],[1.9,-.15,2.2,.3,3.2,0x8a8f94],
 [-5,12,6,.5,1.2,0x6d6d66],[6,13,6,.5,1.2,0x6d6d66],[-3,20,6,.5,1.2,0x6d6d66],[7,18,5,.5,1.2,0x6d6d66],[-10,15,.5,4,1.2,0x6d6d66]];
const EN=[[-8,-11,0,-8,-6],[6.5,-13,0,6.5,-8],[-8.5,5,0,-8.5,9],[7.5,4,0,7.5,9],[4,-2,0,4,-6],[14,4,8,11,2],[-5,10.6,0,-1,10.6],[7,11.4,0,11,12],[1.5,-4.5,0,-1.5,-4.5],[-3.5,-13.5,0,-1.5,-13.5],[-2,-18,0,2,-18]];
const CV=[[-12,10,0],[8,-5,0],[-2,3,0],[-2,-2,0],[3.5,-18.5,0]];
const SPD={standing:3.2,kneeling:1.6,sitting:.8,prone:.7},POSF={standing:1,kneeling:.7,sitting:.7,prone:.45};
const town=new THREE.Group();town.visible=false;S.add(town);
let hp=100,taken=0,civ=0,over=false,flash=0,mmT=0,zoom=false,heldT=0,moving=false,en=[],obs=[],obM=[];
const P=new THREE.Vector3(),mc=$("mm").getContext("2d");
let follow=true,ml=[],pb=[];
function mkMate(i){
  const g=new THREE.Group(),add=(geo,c,y,z)=>{const m=new THREE.Mesh(geo,new THREE.MeshLambertMaterial({color:c}));m.position.set(0,y,z||0);g.add(m)};
  add(new THREE.BoxGeometry(.45,.9,.28),0x2e5d34,.95);add(new THREE.BoxGeometry(.4,.5,.25),0x3b4a2b,.25);add(new THREE.SphereGeometry(.14,10,10),0xd2a67a,1.55);add(new THREE.BoxGeometry(.08,.08,.55),0x111111,1.1,.35);
  g.position.set(i?2:-2,0,28);g.userData={f:1+i*.5};town.add(g);return g;
}
function los(a,b){const d=b.clone().sub(a),n=d.length();RC.set(a,d.normalize());RC.far=n;const x=RC.intersectObjects(obM).length;RC.far=Infinity;return !x}
function teamUpdate(dt,yw){   // teammates follow you (F = hold/follow) and shoot visible enemies they can see
  ml.forEach((g,i)=>{
    const u=g.userData,sd=i?1.8:-1.8;
    if(follow){
      const dx=P.x+Math.sin(yw)*3+Math.cos(yw)*sd-g.position.x,dz=P.z+Math.cos(yw)*3-Math.sin(yw)*sd-g.position.z,dl=Math.hypot(dx,dz);
      if(dl>1){const k=Math.min(3.2*dt,dl)/dl,nx=g.position.x+dx*k,nz=g.position.z+dz*k;
        if(!blocked(nx,g.position.z))g.position.x=nx;if(!blocked(g.position.x,nz))g.position.z=nz;g.rotation.y=Math.atan2(dx,dz)}
    }
    u.f-=dt;
    if(u.f<=0){u.f=1+Math.random()*.6;
      const h=new THREE.Vector3(g.position.x,1.5,g.position.z);let best=null,bd=45;
      en.forEach(e=>{if(e.visible&&!e.userData.civ&&e.userData.st==="exp"){const c=new THREE.Vector3(e.position.x,e.position.y+1.2,e.position.z),dd=c.distanceTo(h);if(dd<bd&&los(h,c)){bd=dd;best=e}}});
      if(best){g.rotation.y=Math.atan2(best.position.x-g.position.x,best.position.z-g.position.z);snd(140,.06,"sawtooth",.05);if(Math.random()<.35)hurt(best,1)}
    }
  });
}
const left=()=>en.filter(g=>g.userData.st!=="dead"&&!g.userData.civ).length;
const blocked=(x,z)=>obs.some(([a,b,c,d])=>x>a-.35&&x<b+.35&&z>c-.35&&z<d+.35);
const tgts=()=>en.filter(g=>g.visible).flatMap(g=>g.userData.meshes).concat(obM);
function mkEnemy(x,z,y,civ,alt){
  const g=new THREE.Group(),M=c=>new THREE.MeshLambertMaterial({color:c}),
  part=(geo,c,py,hd)=>{const m=new THREE.Mesh(geo,M(c));m.position.y=py;m.userData={en:g,head:hd};g.add(m);return m};
  const ms=[part(new THREE.BoxGeometry(.45,.9,.28),(civ?0x2b5d8a:0x6b2b2b),.95),part(new THREE.BoxGeometry(.4,.5,.25),(civ?0xdddddd:0x3b3b2b),.25),part(new THREE.SphereGeometry(.14,10,10),0xd2a67a,1.55,1),part(new THREE.BoxGeometry(.08,.08,.55),0x111111,1.1)];
  ms[3].position.z=.35;if(civ){g.remove(ms[3]);ms.pop()}g.position.set(x,y,z);g.visible=false;
  g.userData={hp:2,st:"hid",t:1+Math.random()*4,f:0,meshes:ms,civ,alt};town.add(g);return g;
}
function buildTown(){
  town.clear();obs=[];obM=[];
  OB.forEach(([x,z,bw,d,h,c])=>{const m=new THREE.Mesh(new THREE.BoxGeometry(bw,h,d),new THREE.MeshLambertMaterial({color:c}));m.position.set(x,h/2,z);town.add(m);obM.push(m);obs.push([x-bw/2,x+bw/2,z-d/2,z+d/2])});
  en=EN.map(([x,z,y,ax,az])=>mkEnemy(x,z,y,0,[ax,az])).concat(CV.map(([x,z,y])=>mkEnemy(x,z,y,1)));ml=[mkMate(0),mkMate(1)];
}
function startFibua(){buildTown();hp=100;taken=0;civ=0;over=false;res="";rig.position.set(0,rig.position.y,26)}
function reportFibua(outcome){
  TacAPI.save({soldier:name(),weapon:w.name,mode:"fibua",position:POS[pos].n,score:Math.max(0,(EN.length-left())*100-taken*10-civ*50),shots,hits,
    duration_s:Math.round((performance.now()-t0)/1000),details:{outcome,hits_taken:taken,civilians_hit:civ,enemies_left:left()}});
}
function hurt(g,d){
  const u=g.userData;
  if(u.civ){civ++;u.st="dead";g.visible=false;snd(120,.4,"sawtooth",.25);say("Civilian casualty");if(civ>=2){over=true;res="<b>Mission failed: civilian casualties.</b> Identify your target before you fire.";task();reportFibua("civilian_casualties")}hud();return}
  u.hp-=d;snd(700,.05,"square",.1);
  if(u.hp<=0){u.st="dead";g.visible=false;snd(250,.2,"triangle");
    if(!left()){over=true;res="<b>Area cleared in "+Math.round((performance.now()-t0)/1000)+" s.</b> Hits taken: "+taken+". Civilians hit: "+civ+". Shots: "+shots+", hits: "+hits+".";say("Area clear");task();reportFibua("cleared")}}
}
function shootAt(g){   // enemy fires only if no building or wall blocks the line to your head
  const h=new THREE.Vector3(g.position.x,g.position.y+1.5,g.position.z),d=P.clone().sub(h),dist=d.length();
  snd(160,.07,"sawtooth",.06);
  RC.set(h,d.normalize());RC.far=dist;const b=RC.intersectObjects(obM).length;RC.far=Infinity;
  if(b)return;
  if(Math.random()<Math.max(.1,.32*(1-dist/70))*POSF[pos]*(moving?.8:1)){
    hp-=10;taken++;flash=.5;snd(110,.25,"sawtooth",.25);
    if(hp<=0){over=true;res="<b>You were hit: mission failed.</b> Enemies left: "+left()+".";say("Casualty");task();reportFibua("casualty")}
  }
}
function enemies(dt){
  en.forEach(g=>{const u=g.userData;if(u.st==="dead")return;u.t-=dt;
    if(u.st==="hid"){if(u.t<=0){if(u.alt&&Math.random()<.5){const a=u.alt;u.alt=[g.position.x,g.position.z];g.position.x=a[0];g.position.z=a[1]}u.st="exp";u.t=2.5+Math.random()*2;u.f=.8;g.visible=true;g.rotation.y=Math.atan2(P.x-g.position.x,P.z-g.position.z)}}
    else if(u.t<=0){u.st="hid";u.t=2+Math.random()*3;g.visible=false}
    else{u.f-=dt;if(u.f<=0){u.f=.9;if(!u.civ)shootAt(g)}}});
}
function drawMM(){
  const X=x=>(x+30)*2.5;
  mc.fillStyle="#1d2618cc";mc.fillRect(0,0,150,150);
  obs.forEach(([a,b,c,d],i)=>{mc.fillStyle=OB[i][4]>3?"#8a8f94":"#6f8f52";mc.fillRect(X(a),X(c),(b-a)*2.5,(d-c)*2.5)});
  en.forEach(g=>{if(g.visible){mc.fillStyle=g.userData.civ?"#ffd54f":"#ff5252";mc.beginPath();mc.arc(X(g.position.x),X(g.position.z),3,0,7);mc.fill()}});
  ml.forEach(g=>{mc.fillStyle="#7cfc00";mc.fillRect(X(g.position.x)-2,X(g.position.z)-2,4,4)});
  cam.getWorldPosition(v1);cam.getWorldDirection(v2);const l=Math.hypot(v2.x,v2.z)||1;
  mc.strokeStyle=mc.fillStyle="#58a6ff";mc.beginPath();mc.arc(X(v1.x),X(v1.z),3.5,0,7);mc.fill();
  mc.beginPath();mc.moveTo(X(v1.x),X(v1.z));mc.lineTo(X(v1.x)+v2.x/l*12,X(v1.z)+v2.z/l*12);mc.stroke();
}

function label(txt,wd,ht,bg){
  const c=document.createElement("canvas");c.width=256;c.height=Math.round(256*ht/wd);
  const x=c.getContext("2d");if(bg){x.fillStyle=bg;x.fillRect(0,0,c.width,c.height)}
  x.fillStyle="#fff";x.font="bold "+Math.round(c.height*.45)+"px sans-serif";x.textAlign="center";x.textBaseline="middle";x.fillText(txt,c.width/2,c.height/2);
  return new THREE.Mesh(new THREE.PlaneGeometry(wd,ht),new THREE.MeshBasicMaterial({map:new THREE.CanvasTexture(c),transparent:true}));
}
function gun(id){
  const g=new THREE.Group(),B=(a,b,c)=>new THREE.BoxGeometry(a,b,c),C=(r,l)=>new THREE.CylinderGeometry(r,r,l,12),
  add=(geo,c,x,y,z,rx)=>{const o=new THREE.Mesh(geo,new THREE.MeshStandardMaterial({color:c,roughness:.6,metalness:.3}));o.position.set(x,y,z);if(rx)o.rotation.x=rx;g.add(o)};
  if(id==="mortar"){
    add(B(.3,.02,.3),0x37474f,0,-.35,0);add(C(.04,.8),0x455a64,0,0,0,.25);
    add(B(.02,.02,.4),0x37474f,.12,-.1,-.05,-.3);add(B(.02,.02,.4),0x37474f,-.12,-.1,-.05,-.3);return g;
  }
  const [L,Bl,St,mag,bip,box]=GS[id];
  add(B(.06,.08,L),0x30363a,0,0,0);
  add(C(.012,Bl),0x1c1f21,0,.01,-(L/2+Bl/2),Math.PI/2);
  add(B(.07,.06,L*.45),0x6d4c41,0,-.005,-L*.3);
  add(B(.05,.09,St),0x6d4c41,0,-.015,L/2+St/2);
  add(B(.04,.1,.05),0x222222,0,-.085,L*.2,.3);
  if(mag)add(B(.035,.16,.06),0x3b3b3b,0,-.12,-.03,.25);
  if(box)add(B(.1,.12,.16),0x4e5d3a,-.09,-.05,0);
  if(bip){add(B(.01,.18,.01),0x222222,.04,-.1,-L/2-.05,.35);add(B(.01,.18,.01),0x222222,-.04,-.1,-L/2-.05,.35)}
  return g;
}

// ===== Armoury rack =====
function buildRack(){
  rack.clear();
  const wall=new THREE.Mesh(new THREE.BoxGeometry(3.8,1.7,.08),new THREE.MeshLambertMaterial({color:0x4b5443}));wall.position.set(0,1.3,-2.3);rack.add(wall);
  Object.keys(W).forEach((id,i)=>{
    if(held===id)return;
    const g=gun(id);g.userData.id=id;g.scale.setScalar(.8);g.rotation.y=Math.PI/2;
    g.position.set(-1.25+(i%3)*1.25,1.55-Math.floor(i/3)*.7,-2.2);rack.add(g);
    const hb=new THREE.Mesh(new THREE.BoxGeometry(.45,.45,1.2),new THREE.MeshBasicMaterial({visible:false}));g.add(hb);
    const l=label((i+1)+". "+W[id].name,.8,.14);l.userData.id=id;l.position.set(g.position.x,g.position.y-.27,-2.25);rack.add(l);
  });
}
function take(id){
  held=id;w=W[id];if(hv&&hv.parent)hv.parent.remove(hv);
  hv=gun(id);hv.scale.setScalar(.6);attach();buildRack();snd(300,.1,"triangle");
  msg="Weapon taken. Choose a position and a mode.";
}
function giveBack(){if(hv&&hv.parent)hv.parent.remove(hv);hv=null;held=null;buildRack();msg="Weapon returned to the rack."}
const ctrl=[R.xr.getController(0),R.xr.getController(1)];
function attach(){
  if(!hv)return;
  if(R.xr.isPresenting){ctrl[0].add(hv);hv.position.set(0,-.03,-.08);hv.rotation.set(0,0,0)}
  else{cam.add(hv);hv.position.set(.17,-.2,-.4);hv.rotation.set(0,-.05,0)}
  hv.visible=range.visible;
}

// ===== Range =====
function buildRange(){
  range.clear();tg=[];tm=[];
  const k=w.far?3:1;
  [[-4,-15],[0,-25],[4,-35]].forEach(([x,z],i)=>{
    const g=new THREE.Group();
    [[.5,0xffffff,1],[.33,0x1e88e5,5],[.17,0xd32f2f,10]].forEach(([r,c,p],j)=>{
      const m=new THREE.Mesh(new THREE.CircleGeometry(r,32),new THREE.MeshBasicMaterial({color:c,side:THREE.DoubleSide}));
      m.position.z=j*.002;m.userData.pts=p;g.add(m);tm.push(m);
    });
    const pole=new THREE.Mesh(new THREE.BoxGeometry(.06,1.3,.06),new THREE.MeshLambertMaterial({color:0x5d4037}));pole.position.y=-.95;g.add(pole);
    g.scale.setScalar(k);g.position.set(x*k,1.5*k,z*k);
    g.userData={x0:x*k,sp:.4+i*.15,ph:i*2,amp:7*k};range.add(g);tg.push(g);
  });
  const line=new THREE.Mesh(new THREE.BoxGeometry(14,.02,.1),new THREE.MeshBasicMaterial({color:0xd32f2f}));line.position.set(0,.01,-2);range.add(line);
}
function fire(o,d){
  if(!held||!range.visible||cool>0||rel>0)return;
  if(mode==="test"&&tp!==2){score-=5;cool=.4;msg="Fired without command: -5";snd(200,.2,"sawtooth");hud();return}
  if(ammo<=0){hud();return}
  ammo--;shots++;cool=w.cd;snd(90,.15,"sawtooth",.2);snd(900,.04,"square",.08);
  const sp=w.spread*POS[pos].s*(moving?2:1),dir=d.clone();dir.x+=(Math.random()-.5)*sp*2;dir.y+=(Math.random()-.5)*sp*2;
  RC.set(o,dir.normalize());
  if(mode==="fibua"){
    if(over)return;
    const f=RC.intersectObjects(tgts())[0];   // walls and buildings stop your shots too
    if(f&&f.object.userData.en){hits++;hurt(f.object.userData.en,f.object.userData.head?2:1)}
    hud();return;
  }
  const h=RC.intersectObjects(tm);
  if(h.length){
    hits++;score+=Math.max(...h.map(i=>i.object.userData.pts));
    const par=h[0].object.parent,mk=new THREE.Mesh(new THREE.SphereGeometry(.035,8,8),new THREE.MeshBasicMaterial({color:0x111111}));
    mk.position.copy(par.worldToLocal(h[0].point.clone()));mk.position.z+=.01;par.add(mk);
  }
  hud();
}
function reload(){if(held&&range.visible&&rel<=0&&ammo<w.mag&&mode!=="test"){rel=w.reload;hud()}}

// ===== Test with range commands and per-soldier scores =====
const PH=[["Load",4],["Ready",3],["Fire",30],["Cease fire",0]],LS="wt_scores";
let DB=null,shared=[],srv=[];
function refreshSrv(){TacAPI.leaderboard().then(a=>{srv=a;if(mode==="test")task()})}
const name=()=>($("sn").value.trim()||"Soldier").replace(/[<>&"]/g,"");
const loadS=()=>{try{return JSON.parse(localStorage.getItem(LS))||[]}catch(e){return[]}};
function saveS(r){TacAPI.save({soldier:r.n,weapon:r.w,mode:"test",position:r.p,score:r.s,shots:r.sh||0,hits:r.hi||0,duration_s:30}).then(refreshSrv);if(DB)DB.collection("scores").add(r).catch(()=>{});try{const a=loadS();a.push(r);a.sort((x,y)=>y.s-x.s);localStorage.setItem(LS,JSON.stringify(a.slice(0,50)))}catch(e){}}
function startTest(){tp=0;tt=PH[0][1];ammo=0;score=shots=hits=0;res="";say("Load")}
function nextPhase(){
  tp++;say(PH[tp][0]);tt=PH[tp][1];
  if(tp===1)ammo=w.mag;
  if(tp===3){
    const acc=shots?Math.round(hits/shots*100):0;
    res="<b>Result: "+score+" points, "+hits+"/"+shots+" hits, "+acc+"% accuracy.</b>";
    saveS({n:name(),w:w.name,p:POS[pos].n,s:score,a:acc,sh:shots,hi:hits});task();
  }
}
function board(){
  const a=(DB?shared:srv.length?srv:loadS()).slice(0,5),E=t=>String(t).replace(/[<>&"']/g,"");if(!a.length)return "";
  return "<table><tr><th>"+(DB||srv.length?"Unit scoreboard":"Best scores (this device)")+"</th></tr>"+a.map((r,i)=>"<tr><td>"+(i+1)+". "+E(r.n)+"</td><td>"+E(r.w)+"</td><td>"+E(r.p)+"</td><td>"+E(r.s)+" pts</td><td>"+E(r.a)+"%</td></tr>").join("")+"</table>";
}

// ===== Bench =====
const benchPos=m=>{const n=w.parts.length,x=m.userData.i-(n-1)/2;return m.userData.out?new THREE.Vector3(x*.55,.99,-.85):new THREE.Vector3(x*.42,1.15,-1.7)};
function buildBench(){
  bench.clear();parts=[];
  const t=new THREE.Mesh(new THREE.BoxGeometry(3.2,.06,1.4),new THREE.MeshLambertMaterial({color:0x6d4c41}));t.position.set(0,.9,-1.25);bench.add(t);
  w.parts.forEach((p,i)=>{
    const s=SH[i],geo=s[0]==="b"?new THREE.BoxGeometry(s[1],s[2],s[3]):new THREE.CylinderGeometry(s[1],s[1],s[2],14),
    m=new THREE.Mesh(geo,new THREE.MeshStandardMaterial({color:p[1]}));
    if(s[0]==="c")m.rotation.z=Math.PI/2;
    m.userData={i,out:mode==="asm"};m.position.copy(benchPos(m));bench.add(m);parts.push(m);
  });
}
function pick(o,d){
  RC.set(o,d);const h=RC.intersectObjects(parts),n=w.parts.length;
  if(!h.length||step>=n)return;
  const i=h[0].object.userData.i,need=mode==="dis"?step:n-1-step;
  if(i===need){h[0].object.userData.out=mode==="dis";step++;msg="Correct.";snd(500,.06,"triangle");if(step>=n)tEnd=performance.now()}
  else{mist++;msg='<span style="color:var(--bad)">Wrong part. Follow the sequence.</span>';snd(150,.15,"sawtooth")}
  task();
}

// ===== Modes, HUD, panel =====
function setMode(m){
  mode=m;step=0;mist=0;msg="";t0=performance.now();tEnd=0;tp=-1;res="";
  const isR=m==="stand"||m==="move"||m==="test"||m==="fibua",isB=m==="dis"||m==="asm";
  range.visible=isR;bench.visible=isB;rack.visible=m==="arm";town.visible=m==="fibua";$("mm").style.display=m==="fibua"?"block":"none";zoom=false;cam.fov=70;cam.updateProjectionMatrix();rig.position.x=rig.position.z=0;flash=0;$("fl").style.opacity=0;$("cross").style.display=isR?"block":"none";
  if(hv)hv.visible=isR;
  if(isR){if(m==="fibua"){range.clear();tg=[];tm=[];startFibua()}else buildRange()}if(isB)buildBench();if(m==="arm")buildRack();
  ammo=w.mag;rel=0;shots=hits=score=0;yaw=0;pitch=isB?-.35:0;
  if(m==="test")startTest();
  document.querySelectorAll("[data-a]").forEach(b=>b.classList.toggle("on",b.dataset.a===m));
  task();hud();
}
function act(a){
  if(a.startsWith("p:")){pos=a.slice(2);$("pos").value=pos;snd(500,.05);hud();return}
  if(a==="ret"){giveBack();setMode("arm");msg="Weapon returned to the rack.";task();return}
  if(a!=="arm"&&!held){setMode("arm");msg="Take a weapon from the rack first.";task();return}
  if(a==="fibua"&&w.far){setMode("arm");msg="FIBUA needs a small arm. Return the 81 mm and take another weapon.";task();return}
  setMode(a);
}
function hud(){
  if(!range.visible){$("hud").innerHTML="";return}
  const c=mode==="fibua"?"<b>HP "+hp+" | Enemies left "+left()+" | Civilians hit "+civ+" | Team "+(follow?"follow":"hold (F)")+"</b><br>":mode==="test"&&tp>=0?"<b>"+(tp<3?PH[tp][0].toUpperCase()+" "+Math.ceil(tt)+" s":"CEASE FIRE")+"</b><br>":"";
  $("hud").innerHTML=c+"<b>"+w.name+"</b> | "+POS[pos].n+" | Ammo "+ammo+"/"+w.mag+(rel>0?" | Reloading...":ammo===0&&mode!=="test"?" | Press R":"")+
    "<br>Shots "+shots+" | Hits "+hits+" | Score "+score+" | Accuracy "+(shots?Math.round(hits/shots*100):0)+"%"+"<br>Arrows aim (tap = small step, hold = faster) | C fine aim | Z zoom | Shift steady"+(mode==="fibua"?" | WASD move":"");
}
function task(){
  const t=$("task"),n=w.parts.length;let h="";
  if(range.visible&&mode!=="test"&&mode!=="fibua"){t.style.display="none";return}
  t.style.display="block";
  if(mode==="arm")h=held?"<b>Holding: "+w.name+"</b><br>Choose a firing position and a mode, or return the weapon.":"<b>Armoury</b><br>Click a weapon on the rack, or press its number (1 to 5), to take it. VR: aim and pull the trigger.";
  else if(mode==="fibua")h="<b>FIBUA: clear the town</b><br>"+(res||"WASD move, arrows aim, Space fire. Cross open streets quickly and use buildings and walls as cover. Lower positions are harder to hit. Enemies (armed, red) pop up, change position and fire only when they have a clear line to you. Do not shoot civilians (blue, unarmed): two civilian casualties fail the mission. Two buildings have rooms: clear them from the doorways. Your two teammates follow you and shoot visible enemies; press F to make them hold or follow. VR: thumbstick moves.");else if(mode==="test")h="<b>Test: "+name()+" | "+w.name+" | "+POS[pos].n+"</b><br>"+(res||"Follow the range commands. Fire only on FIRE (-5 for each early shot).")+board();
  else{
    h=w.ok?"":'<div class="warn">Placeholder sequence: replace it with the official manual before real training.</div>';
    if(step>=n)h+="<b>Completed</b> in "+Math.round((tEnd-t0)/1000)+" s with "+mist+" mistake(s).";
    else{const p=w.parts[mode==="dis"?step:n-1-step];
      h+="<b>"+(mode==="dis"?"Disassemble":"Assemble")+" "+w.name+": step "+(step+1)+" of "+n+'</b><br><span class="sw" style="background:#'+p[1].toString(16).padStart(6,"0")+'"></span><b>'+p[0]+"</b>: "+p[2]}
  }
  t.innerHTML=h+(mode!=="test"&&msg?"<div>"+msg+"</div>":"");
}

// ===== VR menu (visible only inside the headset) =====
const MENU=[["Armoury","arm"],["Return weapon","ret"],["Standing targets","stand"],["Moving targets","move"],["Disassemble","dis"],["Assemble","asm"],["Test","test"],["FIBUA","fibua"],["Stand","p:standing"],["Kneel","p:kneeling"],["Sit","p:sitting"],["Prone","p:prone"]];
const menu=new THREE.Group();menu.position.set(-1.5,1.5,-1.6);menu.rotation.y=.75;menu.visible=false;rig.add(menu);
MENU.forEach(([t,a],i)=>{const b=label(t,.5,.12,"#3f6b2a");b.position.set((i%2)*.55,-(i>>1)*.15,0);b.userData.a=a;menu.add(b)});

// ===== Input =====
function trigger(o,d){
  RC.set(o,d);
  if(menu.visible){const h=RC.intersectObjects(menu.children);if(h.length){act(h[0].object.userData.a);return}}
  if(rack.visible){
    for(const x of RC.intersectObjects(rack.children,true)){
      let ob=x.object;while(ob&&!ob.userData.id)ob=ob.parent;
      if(ob){if(!held){take(ob.userData.id)}else msg="Return your current weapon first.";task();return}
    }
    return;
  }
  bench.visible?pick(o,d):fire(o,d);
}
addEventListener("keydown",e=>{
  if(e.target.tagName==="INPUT"&&e.target.type==="text")return;
  keys[e.code]=true;
  if(["ArrowUp","ArrowDown","ArrowLeft","ArrowRight","Space"].includes(e.code))e.preventDefault();
  if(e.code==="KeyR")reload();
  if(e.code==="KeyF"&&mode==="fibua"){follow=!follow;say(follow?"Team follow":"Team hold");hud()}
  if(e.code==="KeyZ"&&!R.xr.isPresenting&&range.visible){zoom=!zoom;cam.fov=zoom?28:70;cam.updateProjectionMatrix()}
  const i=["Digit1","Digit2","Digit3","Digit4","Digit5"].indexOf(e.code);
  if(i>=0&&e.target.tagName!=="INPUT"){if(mode==="arm"){const id=Object.keys(W)[i];if(id&&!held){take(id);task()}}else if(i<4)act("p:"+Object.keys(POS)[i])}
});
addEventListener("keyup",e=>keys[e.code]=false);
R.domElement.addEventListener("pointerdown",e=>{
  snd(1,.01);
  if(range.visible){cam.getWorldPosition(v1);cam.getWorldDirection(v2);trigger(v1.clone(),v2.clone())}
  else{RC.setFromCamera({x:e.clientX/innerWidth*2-1,y:-e.clientY/innerHeight*2+1},cam);trigger(RC.ray.origin.clone(),RC.ray.direction.clone())}
});
ctrl.forEach((c,i)=>{
  rig.add(c);c.addEventListener("connected",e=>{c.userData.src=e.data});
  c.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(),new THREE.Vector3(0,0,-3)]),new THREE.LineBasicMaterial({color:0xff4444})));
  c.addEventListener("selectstart",()=>{c.getWorldPosition(v1);v2.set(0,0,-1).applyQuaternion(c.getWorldQuaternion(q));trigger(v1.clone(),v2.clone())});
  c.addEventListener("squeezestart",reload);
});
const vr=$("vr");
if(navigator.xr){navigator.xr.isSessionSupported("immersive-vr").then(ok=>{vr.disabled=!ok;if(!ok)vr.title="No VR headset detected"}).catch(()=>vr.disabled=true)}else{vr.disabled=true;vr.title="WebXR not available"}
vr.onclick=async()=>{
  try{const s=await navigator.xr.requestSession("immersive-vr",{optionalFeatures:["local-floor"]});R.xr.setReferenceSpaceType("local-floor");await R.xr.setSession(s)}
  catch(err){alert("Could not start VR: "+err.message)}
};
document.querySelectorAll("[data-a]").forEach(b=>b.onclick=()=>act(b.dataset.a));
$("pos").onchange=e=>act("p:"+e.target.value);
$("sn").oninput=()=>{if(mode==="test")task()};
$("saf").onclick=()=>{$("gate").style.display="flex"};
$("ok").onclick=()=>{acked=true;$("gate").style.display="none"};
addEventListener("resize",()=>{cam.aspect=innerWidth/innerHeight;cam.updateProjectionMatrix();R.setSize(innerWidth,innerHeight)});

// ===== Main loop =====
R.setAnimationLoop(()=>{
  const dt=Math.min(clock.getDelta(),.1),t=clock.elapsedTime,n=w.parts.length,vp=R.xr.isPresenting;
  if(vp!==wasVR){wasVR=vp;attach();menu.visible=vp}
  const pad=(navigator.getGamepads?[...navigator.getGamepads()]:[]).find(g=>g&&g.axes.length>=4),   // gamepad: sticks aim/move, RT fire, LT zoom, X reload, LB/RB position, Y team
  dzn=v=>Math.abs(v)>.15?v*Math.abs(v):0,B=i=>!!(pad&&pad.buttons[i]&&pad.buttons[i].pressed),
  edge=i=>{const c=B(i),o=pb[i];pb[i]=c;return c&&!o},
  cyc=d=>{const ks=Object.keys(POS);act("p:"+ks[(ks.indexOf(pos)+d+ks.length)%ks.length])};
  if(pad&&!vp){
    const zf=cam.fov/70;yaw-=dzn(pad.axes[2])*dt*1.3*zf;pitch=Math.max(-.7,Math.min(.7,pitch-dzn(pad.axes[3])*dt*zf));
    const tf=(zoom||B(6))?28:70;if(cam.fov!==tf){cam.fov=tf;cam.updateProjectionMatrix()}
    if(edge(2))reload();if(edge(4))cyc(-1);if(edge(5))cyc(1);
    if(edge(3)&&mode==="fibua"){follow=!follow;say(follow?"Team follow":"Team hold");hud()}
  }
  if(!vp){
    const ax=(keys.ArrowLeft?1:0)-(keys.ArrowRight?1:0),ay=(keys.ArrowUp?1:0)-(keys.ArrowDown?1:0);
    heldT=(ax||ay)?heldT+dt:0;   // a tap moves the weapon a tiny step; holding speeds it up
    const spd=(.04+Math.min(heldT,1.2)*.9)*(keys.KeyC?.25:1)*(cam.fov/70);
    yaw+=ax*spd*dt;pitch=Math.max(-.7,Math.min(.7,pitch+ay*spd*dt*.9));
    const sw=range.visible?POS[pos].s*.004*(keys.ShiftLeft?.3:1):0;   // hold Shift to steady your breathing
    cam.rotation.set(pitch+Math.sin(t*1.3)*sw,yaw+Math.cos(t*.9)*sw,0,"YXZ");
  }
  const th=range.visible?POS[pos].h-1.6:0;rig.position.y+=(th-rig.position.y)*Math.min(1,dt*6);
  cool-=dt;moving=false;
  if(mode==="fibua"&&!over){
    let mx=(keys.KeyD?1:0)-(keys.KeyA?1:0),mz=(keys.KeyS?1:0)-(keys.KeyW?1:0);
    if(pad&&!vp){mx+=dzn(pad.axes[0]);mz+=dzn(pad.axes[1])}
    if(vp)ctrl.forEach(c=>{const g=c.userData.src&&c.userData.src.gamepad;if(g&&g.axes.length>3){mx+=g.axes[2];mz+=g.axes[3]}});
    const l=Math.hypot(mx,mz);
    if(l>.15){
      moving=true;cam.getWorldDirection(v2);
      const yw=Math.atan2(-v2.x,-v2.z),k=SPD[pos]*dt/Math.max(1,l),
      nx=rig.position.x+(Math.cos(yw)*mx+Math.sin(yw)*mz)*k,nz=rig.position.z+(-Math.sin(yw)*mx+Math.cos(yw)*mz)*k;
      if(!blocked(nx,rig.position.z)&&Math.abs(nx)<28)rig.position.x=nx;
      if(!blocked(rig.position.x,nz)&&nz>-27&&nz<29)rig.position.z=nz;
    }
    cam.getWorldPosition(P);enemies(dt);cam.getWorldDirection(v2);teamUpdate(dt,Math.atan2(-v2.x,-v2.z));
    flash=Math.max(0,flash-dt);$("fl").style.opacity=flash;
    mmT-=dt;if(mmT<=0){mmT=.2;drawMM();hud()}
  }
  if(rel>0){rel-=dt;if(rel<=0){ammo=w.mag;hud()}}
  if(mode==="test"&&tp>=0&&tp<3){tt-=dt;if(tt<=0)nextPhase();hudT-=dt;if(hudT<=0){hudT=.25;hud()}}
  if((keys.Space||B(7))&&range.visible&&acked){cam.getWorldPosition(v1);cam.getWorldDirection(v2);fire(v1,v2)}
  if(mode==="move"||mode==="test")tg.forEach(g=>g.position.x=Math.sin(t*g.userData.sp+g.userData.ph)*g.userData.amp);
  const need=step>=n?-1:(mode==="dis"?step:n-1-step),hint=$("hint").checked;
  parts.forEach(m=>{
    m.position.lerp(benchPos(m),Math.min(1,dt*8));
    const on=hint&&m.userData.i===need;
    m.material.emissive.setHex(on?0xffffff:0);m.material.emissiveIntensity=on?.25+.25*Math.sin(t*5):0;
  });
  R.render(S,cam);
});
try{if(window.claude&&claude.use)claude.use("db").then(d=>{DB=d;if(d)d.collection("scores").orderBy("s","desc").limit(5).onSnapshot(sn=>{shared=sn.docs.map(x=>x.data());if(mode==="test")task()},()=>{})}).catch(()=>{})}catch(e){}
refreshSrv();setMode("arm");
