const canvas = document.querySelector('#field');
const ctx = canvas.getContext('2d');
const engineCanvas = document.querySelector('#engineViz');
const engineCtx = engineCanvas.getContext('2d');
const enginePanel = document.querySelector('.device-visual');
const ui = {
  file: document.querySelector('#audioFile'), play: document.querySelector('#playButton'), transport: document.querySelector('#transportLabel'),
  status: document.querySelector('#statusText'), name: document.querySelector('#fileName'), time: document.querySelector('#timeLabel'),
  agentTag: document.querySelector('#agentTag'), loop: document.querySelector('#loopReadout'), freeze: document.querySelector('#freezeButton'),
  rec: document.querySelector('#recButton'), tempo: document.querySelector('#tempoInput'), tempoState: document.querySelector('#tempoState'),
  detectBpm: document.querySelector('#detectBpmButton'), gain: document.querySelector('#gainInput'), gainValue: document.querySelector('#gainValue'), outputMeter: document.querySelector('.output-meter')
};

let W=0,H=0,dpr=1,t=0,lastFrame=0,enginePhase=0,playing=false,frozen=false,mode='trace',dragging=false,orbiting=false,wheelHistoryTimer=null,last={x:0,y:0};
let camera={yaw:-0.08,pitch:0.62,zoom:1};
let agent={x:.46,y:.54,z:.58};
let loopRange={start:.18,end:.73};
let params={size:120,density:8.2,scatter:34,pitch:0,feedback:42,drift:16};
let audioCtx,audioBuffer,startAt=0,startedAt=0,grainTimer=null,tempo=150;
let master=null,grainBus=null,feedbackDelay=null,feedbackGain=null,analyser=null,analyserData=null,analyserFreqData=null,meterData=null,ringAnalyser=null,ringAnalyserData=null,recNode=null,recSink=null,recChunks=null,recLength=0,recording=false,recStart=0,recTick=null;
const live={rms:0,low:0,mid:0,high:0,meter:0,previousRms:0,pulse:0,pulseAt:-1};
const ringWave=new Float32Array(97);
function ensureAudio(){audioCtx ||= new AudioContext();if(!master){grainBus=audioCtx.createGain();master=audioCtx.createGain();feedbackDelay=audioCtx.createDelay(2);feedbackGain=audioCtx.createGain();analyser=audioCtx.createAnalyser();ringAnalyser=audioCtx.createAnalyser();feedbackDelay.delayTime.value=60/tempo/2;feedbackGain.gain.value=params.feedback/100;analyser.fftSize=1024;analyser.smoothingTimeConstant=.72;analyser.minDecibels=-90;analyser.maxDecibels=-20;ringAnalyser.fftSize=256;ringAnalyser.smoothingTimeConstant=.78;analyserData=new Uint8Array(analyser.fftSize);analyserFreqData=new Uint8Array(analyser.frequencyBinCount);meterData=new Float32Array(analyser.fftSize);ringAnalyserData=new Uint8Array(ringAnalyser.fftSize);grainBus.connect(ringAnalyser);ringAnalyser.connect(master);grainBus.connect(feedbackDelay);feedbackDelay.connect(feedbackGain);feedbackGain.connect(master);feedbackGain.connect(feedbackDelay);master.connect(analyser);analyser.connect(audioCtx.destination)}}
function bandLevel(from,to){const binHz=audioCtx.sampleRate/analyser.fftSize,start=Math.max(1,Math.floor(from/binHz)),end=Math.min(analyserFreqData.length,Math.ceil(to/binHz));let sum=0;for(let i=start;i<end;i++)sum+=analyserFreqData[i];return end>start?Math.pow(clamp01(sum/(end-start)/190),.8):0}
function updateLiveAudio(){let rms=0,low=0,mid=0,high=0,meter=0,transient=0;if(analyser&&playing){analyser.getByteTimeDomainData(analyserData);analyser.getByteFrequencyData(analyserFreqData);analyser.getFloatTimeDomainData(meterData);let sum=0;for(const sample of meterData)sum+=sample*sample;const rawRms=Math.sqrt(sum/meterData.length);rms=clamp01(rawRms*6);meter=clamp01((20*Math.log10(Math.max(rawRms,1e-5))+60)/60);low=bandLevel(40,250);mid=bandLevel(250,2500);high=bandLevel(2500,12000);transient=clamp01(Math.max(0,rms-live.previousRms-.025)*5);live.previousRms=rms;if(transient>.12){live.pulse=transient;live.pulseAt=t}}else live.previousRms=0;for(const key of ['rms','low','mid','high']){const target={rms,low,mid,high}[key],rate=target>live[key]?.34:.1;live[key]+=(target-live[key])*rate}live.meter+=(meter-live.meter)*(meter>live.meter?.55:.12);ui.outputMeter.style.setProperty('--level',`${(live.meter*100).toFixed(1)}%`)}

function detectBPM(buffer){
  const data=buffer.getChannelData(0),frameSize=1024;
  const frameCount=Math.min(Math.floor(data.length/frameSize),Math.floor(buffer.sampleRate*180/frameSize));
  if(frameCount<32)return 120;
  const onsets=new Float32Array(frameCount);let baseline=0;
  for(let frame=0;frame<frameCount;frame++){
    let energy=0;const offset=frame*frameSize;
    for(let i=0;i<frameSize;i+=4){const sample=data[offset+i]||0;energy+=sample*sample}
    energy=Math.sqrt(energy/(frameSize/4));
    baseline=frame?baseline*.94+energy*.06:energy;
    onsets[frame]=Math.max(0,energy-baseline*1.12);
  }
  const minLag=Math.max(1,Math.floor(60*buffer.sampleRate/(frameSize*220)));
  const maxLag=Math.min(frameCount-1,Math.ceil(60*buffer.sampleRate/(frameSize*55)));
  let bestLag=0,bestScore=-Infinity;
  for(let lag=minLag;lag<=maxLag;lag++){
    let score=0,left=0,right=0;
    for(let i=lag;i<frameCount;i++){const a=onsets[i],b=onsets[i-lag];score+=a*b;left+=a*a;right+=b*b}
    score/=Math.sqrt(left*right)||1;
    const candidate=60*buffer.sampleRate/(frameSize*lag);
    if(candidate>=80&&candidate<=170)score*=1.04;
    if(score>bestScore){bestScore=score;bestLag=lag}
  }
  if(!bestLag||bestScore<=0)return 120;
  let bpm=60*buffer.sampleRate/(frameSize*bestLag);
  while(bpm<75)bpm*=2;while(bpm>190)bpm/=2;
  return Math.round(bpm*100)/100;
}

function grainClockMs(){return Math.max(35,60000/tempo/4)}
function restartGrainClock(){clearInterval(grainTimer);if(playing)grainTimer=setInterval(scheduleGrains,grainClockMs())}
function setTempo(value,source='MANUAL'){
  tempo=Math.max(40,Math.min(240,Number(value)||150));
  ui.tempo.value=tempo.toFixed(2);ui.tempoState.textContent=source;
  if(feedbackDelay)feedbackDelay.delayTime.setTargetAtTime(60/tempo/2,audioCtx.currentTime,.01);
  restartGrainClock();
}
function autoDetectTempo(){
  if(!audioBuffer){ui.tempoState.textContent='LOAD AUDIO';return}
  ui.tempoState.textContent='ANALYZING';
  setTimeout(()=>{const detected=detectBPM(audioBuffer);setTempo(detected,'AUTO');ui.status.textContent=`BPM ${detected.toFixed(2)} DETECTED`;remember()},0);
}

const PROFILE_POINTS=64;
const clamp01=value=>Math.max(0,Math.min(1,value));
function normalizeFeature(values){
  const sorted=[...values].sort((a,b)=>a-b),ceiling=sorted[Math.max(0,Math.ceil(sorted.length*.96)-1)]||Math.max(...values)||1;
  return values.map(value=>Math.pow(clamp01(value/ceiling),.72));
}
function frequencyEnergy(samples,sampleRate,frequencies){
  let total=0,count=0;
  for(const frequency of frequencies){
    if(frequency>=sampleRate*.46)continue;
    let real=0,imaginary=0;
    for(let i=0;i<samples.length;i++){
      const window=.5-.5*Math.cos(Math.PI*2*i/(samples.length-1));
      const phase=Math.PI*2*frequency*i/sampleRate,sample=samples[i]*window;
      real+=sample*Math.cos(phase);imaginary-=sample*Math.sin(phase);
    }
    total+=Math.hypot(real,imaginary)/samples.length;count++;
  }
  return count?total/count:0;
}
function syntheticProfile(){
  const raw=Array.from({length:PROFILE_POINTS},(_,i)=>.22+Math.abs(Math.sin(i*.29)*.48+Math.sin(i*.71)*.3+Math.sin(i*.11)*.2));
  const main=normalizeFeature(raw);
  return main.map((value,i)=>({x:i/(PROFILE_POINTS-1),main:value,peak:clamp01(value*.88+Math.abs(Math.sin(i*.41))*.12),rms:clamp01(value*.82),transient:clamp01(Math.max(0,value-(main[i-1]||value))*2.5),low:clamp01(value*.74+Math.sin(i*.17)*.12+.1),mid:clamp01(value*.62+Math.sin(i*.31+1)*.14+.12),high:clamp01(value*.48+Math.sin(i*.57+2)*.12+.13),y:.48,z:.08+value*.78,energy:value}));
}
let nodes=syntheticProfile();
function buildWaveProfile(buffer){
  const channels=Array.from({length:buffer.numberOfChannels},(_,channel)=>buffer.getChannelData(channel));
  const raw={peak:[],rms:[],low:[],mid:[],high:[]};
  for(let segment=0;segment<PROFILE_POINTS;segment++){
    const start=Math.floor(segment*buffer.length/PROFILE_POINTS),end=Math.max(start+1,Math.floor((segment+1)*buffer.length/PROFILE_POINTS));
    const stride=Math.max(1,Math.floor((end-start)/4096));let peak=0,sumSquares=0,sampleCount=0;
    for(let index=start;index<end;index+=stride){
      let sample=0;for(const channel of channels)sample+=channel[index]||0;sample/=channels.length;
      peak=Math.max(peak,Math.abs(sample));sumSquares+=sample*sample;sampleCount++;
    }
    const spectrumSamples=new Float32Array(256),spectrumStart=Math.max(0,Math.min(buffer.length-spectrumSamples.length,Math.floor((start+end-spectrumSamples.length)/2)));
    for(let i=0;i<spectrumSamples.length;i++){
      const index=Math.min(buffer.length-1,spectrumStart+i);
      let sample=0;for(const channel of channels)sample+=channel[index]||0;spectrumSamples[i]=sample/channels.length;
    }
    raw.peak.push(peak);raw.rms.push(Math.sqrt(sumSquares/Math.max(1,sampleCount)));
    raw.low.push(frequencyEnergy(spectrumSamples,buffer.sampleRate,[70,120,220]));
    raw.mid.push(frequencyEnergy(spectrumSamples,buffer.sampleRate,[450,900,1800]));
    raw.high.push(frequencyEnergy(spectrumSamples,buffer.sampleRate,[3200,5600,9000]));
  }
  const features={peak:normalizeFeature(raw.peak),rms:normalizeFeature(raw.rms),low:normalizeFeature(raw.low),mid:normalizeFeature(raw.mid),high:normalizeFeature(raw.high)};
  const transient=features.rms.map((value,i)=>Math.max(0,value-(features.rms[i-1]||value)));
  features.transient=normalizeFeature(transient);
  const combined=features.rms.map((value,i)=>value*.55+features.peak[i]*.30+features.transient[i]*.15);
  const smoothed=combined.map((value,i)=>Math.max(value*.82,(combined[i-1]??value)*.22+value*.56+(combined[i+1]??value)*.22));
  const main=normalizeFeature(smoothed);
  nodes=main.map((value,i)=>({x:i/(PROFILE_POINTS-1),main:value,peak:features.peak[i],rms:features.rms[i],transient:features.transient[i],low:features.low[i],mid:features.mid[i],high:features.high[i],y:.48,z:.08+value*.78,energy:value}));
  document.querySelector('#nodeCount').textContent=`${PROFILE_POINTS} NODES`;
}
function waveAt(x){const position=clamp01(x)*(nodes.length-1),left=Math.floor(position),right=Math.min(nodes.length-1,left+1),mix=position-left;return{x,y:nodes[left].y+(nodes[right].y-nodes[left].y)*mix,z:nodes[left].z+(nodes[right].z-nodes[left].z)*mix}}
function syncAgentToWave(){Object.assign(agent,waveAt(agent.x))}
function reactivePoint(point){const active=mode==='trace'&&!frozen?1:0;return{x:clamp01(point.x+(playing?Math.sin(t*1.7+point.x*5)*params.drift*.00015*active:0)),y:point.y,z:point.z*(1+live.low*.22*active)+params.pitch/12*.12}}

function resize(){dpr=Math.min(devicePixelRatio,2);const r=canvas.getBoundingClientRect();W=r.width;H=r.height;canvas.width=W*dpr;canvas.height=H*dpr;ctx.setTransform(dpr,0,0,dpr,0,0)}
addEventListener('resize',resize);resize();

function project(p){
  let x=(p.x-.5)*2.2,y=(p.y-.5)*1.5,z=(p.z-.2)*1.4;
  const cy=Math.cos(camera.yaw),sy=Math.sin(camera.yaw);let x1=x*cy-z*sy,z1=x*sy+z*cy;
  const cp=Math.cos(camera.pitch),sp=Math.sin(camera.pitch);let y1=y*cp-z1*sp,z2=y*sp+z1*cp;
  const scale=Math.min(W,H)*1.55*camera.zoom/(2.5+z2*.25);
  return {x:W*.5+x1*scale,y:H*.52+y1*scale,d:z2,s:scale};
}
function line3(points,color,width=1,alpha=1,dash=[]){ctx.beginPath();points.forEach((p,i)=>{const q=project(p);i?ctx.lineTo(q.x,q.y):ctx.moveTo(q.x,q.y)});ctx.strokeStyle=color;ctx.globalAlpha=alpha;ctx.lineWidth=width;ctx.setLineDash(dash);ctx.stroke();ctx.setLineDash([]);ctx.globalAlpha=1}

function drawLuminousField(){
  const cx=W*.5,cy=H*.51,R=Math.min(W,H)*.42;
  ctx.save();
  const wash=ctx.createRadialGradient(cx,cy,0,cx,cy,R*1.45);
  wash.addColorStop(0,'rgba(130,246,231,.16)');wash.addColorStop(.52,'rgba(170,218,255,.055)');wash.addColorStop(1,'rgba(0,0,0,0)');
  ctx.fillStyle=wash;ctx.fillRect(0,0,W,H);
  const flare=ctx.createLinearGradient(cx-R*1.4,cy,cx+R*1.4,cy);
  flare.addColorStop(0,'rgba(158,255,219,0)');flare.addColorStop(.5,'rgba(255,250,211,.34)');flare.addColorStop(1,'rgba(154,234,255,0)');
  ctx.fillStyle=flare;ctx.shadowColor='#d8fff1';ctx.shadowBlur=8;ctx.fillRect(cx-R*1.45,cy-1,cx?R*2.9:0,1);ctx.shadowBlur=0;

  const palette=['#82eadb','#9aeaff','#ffb283','#ffe5a4'];
  palette.forEach((color,index)=>{
    const radius=R*(.94-index*.15);
    ctx.beginPath();
    for(let step=0;step<=180;step++){
      const angle=step/180*Math.PI*2-Math.PI/2;
      const ripple=.78+.22*Math.cos(angle*4);
      const x=cx+Math.cos(angle)*radius*ripple,y=cy+Math.sin(angle)*radius*ripple;
      step?ctx.lineTo(x,y):ctx.moveTo(x,y);
    }
    ctx.closePath();ctx.strokeStyle=color;ctx.lineWidth=index===0?1.6:1.1;ctx.globalAlpha=.36+index*.05;
    ctx.shadowColor=color;ctx.shadowBlur=9;ctx.stroke();
  });
  ctx.shadowBlur=0;

  ctx.beginPath();ctx.arc(cx,cy,R*.76,0,Math.PI*2);ctx.strokeStyle='#f8ffd9';ctx.lineWidth=.6;ctx.globalAlpha=.18;ctx.setLineDash([2,7]);ctx.stroke();ctx.setLineDash([]);
  for(let i=0;i<8;i++){
    const angle=-Math.PI/2+i*Math.PI/4;
    const nx=cx+Math.cos(angle)*R*.94,ny=cy+Math.sin(angle)*R*.94;
    const color=i%2?'#9aeaff':'#ffe5a4';
    ctx.save();ctx.translate(nx,ny);ctx.rotate(Math.PI/4);ctx.strokeStyle=color;ctx.globalAlpha=.62;ctx.lineWidth=1;ctx.shadowColor=color;ctx.shadowBlur=10;ctx.strokeRect(-4,-4,8,8);ctx.restore();
  }
  ctx.shadowBlur=0;ctx.globalAlpha=1;ctx.restore();
}

function drawGrid(){
  for(let i=0;i<=12;i++){const k=i/12;line3([{x:k,y:0,z:0},{x:k,y:1,z:0}],'#555755',.5,.1);line3([{x:0,y:k,z:0},{x:1,y:k,z:0}],'#5d5f5d',.5,.085)}
  const layers=[['main','#6fd7f7',0,.94,1.9],['peak','#ff9fb5',.055,.34,1.25],['rms','#b9e582',.11,.3,1.18],['low','#81dce5',.165,.27,1.12],['mid','#91b5e0',.22,.24,1.05],['high','#d3a4df',.275,.21,1]];
  const reactive=mode==='trace'?1:0,mid=frozen?0:live.mid*reactive;let mainPoints=[];
  layers.forEach(([key,color,depth,alpha,width],index)=>{const energy=key==='main'?live.rms*reactive:(key==='peak'||key==='rms')?mid:0;const pts=nodes.map(n=>({x:n.x,y:.48+depth,z:.08+n[key]*(.78-index*.025)-depth*.2+params.pitch/300}));if(key==='main')mainPoints=pts;if(key==='main'){ctx.shadowColor=color;ctx.shadowBlur=live.rms*14*reactive}line3(pts,color,width*(1+energy*1.15),Math.min(1,alpha+energy*.18));ctx.shadowBlur=0});
  if(playing){const played=mainPoints.filter((_,i)=>nodes[i].x<=agent.x+.001);if(played.length>1)line3(played,'#d9f8ff',1.1+live.rms*.8,.62+live.rms*.25)}
  for(let i=0;i<nodes.length;i+=4){const n=nodes[i],point=mainPoints[i],q=project(point);ctx.beginPath();ctx.arc(q.x,q.y,1.4+n.energy*1.5+live.rms*reactive,0,Math.PI*2);ctx.fillStyle='#6fd7f7';ctx.shadowColor='#6fd7f7';ctx.shadowBlur=5+live.rms*10*reactive;ctx.globalAlpha=.62+n.energy*.22+live.rms*.18*reactive;ctx.fill();ctx.shadowBlur=0;ctx.globalAlpha=1;line3([{x:point.x,y:point.y,z:0},point],'#555755',.5,.13)}
}
function drawLoop(){
  const a=loopRange.start,b=loopRange.end;[{x:a,c:'#6fd7f7'},{x:b,c:'#8edce3'}].forEach(v=>{line3([{x:v.x,y:0,z:0},{x:v.x,y:1,z:0}],v.c,1,.42,[3,5])});
  const p=[{x:a,y:.08,z:.015},{x:b,y:.08,z:.015},{x:b,y:.92,z:.015},{x:a,y:.92,z:.015},{x:a,y:.08,z:.015}];line3(p,'#6fd7f7',1,.3)
}
function drawAgent(){
  const fieldAgent=reactivePoint(agent),p=project(fieldAgent),level=mode==='trace'?live.rms:0,r=9+fieldAgent.z*7+level*3,sr=r+params.scatter*.32;
  const glow=ctx.createRadialGradient(p.x,p.y,0,p.x,p.y,sr*2);glow.addColorStop(0,`rgba(245,143,166,${.24+level*.38})`);glow.addColorStop(.5,`rgba(245,228,48,${.07+level*.2})`);glow.addColorStop(1,'rgba(245,143,166,0)');ctx.fillStyle=glow;ctx.fillRect(p.x-sr*2,p.y-sr*2,sr*4,sr*4);
  ctx.beginPath();ctx.arc(p.x,p.y,sr,0,Math.PI*2);ctx.strokeStyle='rgba(245,143,166,.7)';ctx.setLineDash([3,5]);ctx.stroke();ctx.setLineDash([]);
  line3([{x:fieldAgent.x,y:fieldAgent.y,z:0},fieldAgent],'#f58fa6',1,.78);
  ctx.beginPath();ctx.arc(p.x,p.y,r,0,Math.PI*2);ctx.fillStyle='#f58fa6';ctx.shadowColor='#f5e430';ctx.shadowBlur=10+level*18;ctx.fill();ctx.shadowBlur=0;ctx.beginPath();ctx.arc(p.x-3,p.y-3,r*.28,0,Math.PI*2);ctx.fillStyle='#fff5ce';ctx.fill();
  ui.agentTag.style.transform=`translate(${Math.min(W-130,p.x+20)}px,${Math.max(50,p.y-4)}px)`;
}
function drawParticles(){if(!playing||mode==='trace'&&!audioBuffer)return;const reactive=mode==='trace',count=reactive?Math.max(4,Math.round(params.density*1.2)):20,trail=.08+params.size/500*.3;for(let i=0;i<count;i++){const seed=i*928.13,age=(t*(.2+params.density*.015)+seed)%1,ang=seed+age*5,spread=params.scatter*.004,p=project(reactivePoint({x:agent.x+Math.cos(ang)*spread*age,y:agent.y+Math.sin(ang)*spread*age,z:agent.z+age*trail}));ctx.beginPath();ctx.arc(p.x,p.y,(1.4+params.size/500)*(1-age),0,7);ctx.fillStyle=['#f5e430','#f58fa6','#a8ee14','#21d6e8','#6da8e8','#6fd7f7'][i%6];ctx.shadowColor=ctx.fillStyle;ctx.shadowBlur=4+live.rms*8;ctx.globalAlpha=(reactive?.15+live.rms*.85:1)*(1-age);ctx.fill();ctx.shadowBlur=0}ctx.globalAlpha=1}
function drawSparks(){if(!playing||!audioBuffer||mode!=='trace'||live.high<.08)return;const p=project(reactivePoint(agent)),count=Math.min(12,Math.round(live.high*(3+params.density*.45)));ctx.save();ctx.strokeStyle='#d3a4df';ctx.lineWidth=1;ctx.shadowColor='#d3a4df';ctx.shadowBlur=6;ctx.globalAlpha=.25+live.high*.65;for(let i=0;i<count;i++){const angle=i*2.399+t*7,length=4+live.high*12,start=10+(i%3)*3;ctx.beginPath();ctx.moveTo(p.x+Math.cos(angle)*start,p.y+Math.sin(angle)*start);ctx.lineTo(p.x+Math.cos(angle)*(start+length),p.y+Math.sin(angle)*(start+length));ctx.stroke()}ctx.restore()}
function drawTransient(){if(mode!=='trace'||live.pulseAt<0)return;const age=(t-live.pulseAt)/.38;if(age<0||age>1)return;const p=project(reactivePoint(agent)),radius=14+age*(36+params.size*.04);ctx.beginPath();ctx.arc(p.x,p.y,radius,0,Math.PI*2);ctx.strokeStyle=`rgba(245,228,48,${(1-age)*live.pulse})`;ctx.lineWidth=1.5;ctx.stroke()}
function drawEngineViz(){
  const width=engineCanvas.clientWidth,height=engineCanvas.clientHeight;
  if(!width||!height)return;
  const ratio=Math.min(devicePixelRatio,2),pixelWidth=Math.round(width*ratio),pixelHeight=Math.round(height*ratio);
  if(engineCanvas.width!==pixelWidth||engineCanvas.height!==pixelHeight){engineCanvas.width=pixelWidth;engineCanvas.height=pixelHeight}
  engineCtx.setTransform(ratio,0,0,ratio,0,0);engineCtx.clearRect(0,0,width,height);

  const cx=width*.5,cy=height*.49,radius=Math.min(width,height)*.405;
  const active=playing?1:.28;
  engineCtx.lineCap='round';

  engineCtx.beginPath();engineCtx.arc(cx,cy,radius,0,Math.PI*2);
  engineCtx.strokeStyle='#747674';engineCtx.lineWidth=Math.max(9,radius*.14);engineCtx.stroke();

  const echoCount=Math.max(1,Math.round(params.feedback/18));
  for(let i=echoCount;i>=1;i--){
    const echoRadius=radius*(.31+i*.075)+(playing?Math.sin(t*1.7+i)*1.2:0);
    engineCtx.beginPath();engineCtx.arc(cx,cy,echoRadius,0,Math.PI*2);
    engineCtx.strokeStyle=`rgba(61,63,61,${(.05+i*.022)*active})`;engineCtx.lineWidth=1;engineCtx.stroke();
  }

  let ringScale=0;
  if(ringAnalyser&&playing){ringAnalyser.getByteTimeDomainData(ringAnalyserData);let peak=0;for(let i=0;i<96;i++){const center=Math.floor(i/96*ringAnalyserData.length);let sum=0;for(let j=-2;j<=2;j++)sum+=(ringAnalyserData[(center+j+ringAnalyserData.length)%ringAnalyserData.length]-128)/128;ringWave[i]=sum/5;peak=Math.max(peak,Math.abs(ringWave[i]))}ringWave[96]=ringWave[0];if(peak>.001)ringScale=.21/peak}
  const baseRadius=radius*(.34+Math.min(1,params.size/500)*.18);
  const amplitude=3.5+params.scatter*.075;
  engineCtx.beginPath();
  for(let i=0;i<=96;i++){
    const angle=i/96*Math.PI*2-Math.PI/2;
    const sample=ringAnalyser&&playing?ringWave[i]*ringScale:
      Math.sin(angle*3+t*.9)*.07+Math.sin(angle*5-t*.55)*.035;
    const breathing=playing?Math.sin(t*2.1)*1.2:Math.sin(t*.8)*.55;
    const rr=baseRadius+sample*amplitude*active+breathing;
    const x=cx+Math.cos(angle)*rr,y=cy+Math.sin(angle)*rr;
    i?engineCtx.lineTo(x,y):engineCtx.moveTo(x,y);
  }
  engineCtx.closePath();engineCtx.strokeStyle='#393b39';engineCtx.lineWidth=2.5;engineCtx.stroke();

  const grainCount=Math.max(4,Math.round(params.density*.72));
  for(let i=0;i<grainCount;i++){
    const phase=i/grainCount*Math.PI*2+enginePhase;
    const spread=radius*(.54+params.scatter*.0025)+(playing?Math.sin(i*2.13+t*.7)*params.scatter*.035:0);
    const x=cx+Math.cos(phase)*spread,y=cy+Math.sin(phase)*spread*.92+(playing?0:Math.sin(t*.9+i*1.3)*1.5);
    const grainSize=i===0?Math.max(7,radius*.09):1.3+(i%3)*.45;
    engineCtx.beginPath();engineCtx.arc(x,y,grainSize,0,Math.PI*2);
    engineCtx.fillStyle=i===0?'#3b3d3b':`rgba(59,61,59,${.23+active*.35})`;engineCtx.fill();
  }
}
function updateTransportAgent(){
  if(!playing||frozen)return;
  if(mode==='orbit'){agent.x=.5+Math.cos(t*.3)*.25;agent.y=.5+Math.sin(t*.41)*.22;agent.z=.58;return}
  const sourceDuration=audioBuffer?.duration||8,loopDuration=Math.max(.25,sourceDuration*(loopRange.end-loopRange.start));
  const phase=(startedAt%loopDuration)/loopDuration;agent.x=loopRange.start+phase*(loopRange.end-loopRange.start);syncAgentToWave();
  if(mode==='rain')agent.z=Math.max(.06,agent.z-Math.abs(Math.sin(t*3.4))*.08);
}
function frame(ms){const nextT=ms/1000,dt=Math.min(.05,Math.max(0,nextT-lastFrame));lastFrame=nextT;if(playing){t+=dt;enginePhase+=dt*(tempo/120)*(.42+params.drift*.008)*Math.pow(2,params.pitch/24)}updateLiveAudio();updateTransportAgent();ctx.clearRect(0,0,W,H);drawGrid();drawLoop();drawParticles();drawSparks();drawTransient();drawAgent();drawEngineViz();requestAnimationFrame(frame)}requestAnimationFrame(frame);

// ponytail: 50-step in-memory history, persist snapshots only if cross-session undo is needed.
const history=[],redoHistory=[];
function snapshot(){return JSON.stringify({params,tempo,tempoSource:ui.tempoState.textContent,gain:+ui.gain.value,mode,frozen,agent,camera})}
function remember(){const state=snapshot();if(history.at(-1)===state)return;history.push(state);if(history.length>50)history.shift();redoHistory.length=0}
function restore(serialized){const state=JSON.parse(serialized);params=state.params;agent=state.agent;camera=state.camera;mode=state.mode;frozen=state.frozen;setTempo(state.tempo,state.tempoSource);document.querySelectorAll('.control').forEach(c=>{const input=c.querySelector('input');input.value=params[c.dataset.param];input.dispatchEvent(new Event('input'))});ui.gain.value=state.gain;ui.gain.dispatchEvent(new Event('input'));document.querySelectorAll('[data-mode]').forEach(button=>button.classList.toggle('active',button.dataset.mode===mode));document.querySelector('#deviceMode').textContent=mode.toUpperCase();ui.freeze.classList.toggle('active',frozen);ui.freeze.innerHTML=frozen?'<span>◆</span> TOPOLOGY FROZEN':'<span>◇</span> FREEZE TOPOLOGY'}
function undo(){clearTimeout(wheelHistoryTimer);remember();if(history.length<2)return;redoHistory.push(history.pop());restore(history.at(-1))}
function redo(){clearTimeout(wheelHistoryTimer);const state=redoHistory.pop();if(!state)return;history.push(state);restore(state)}
remember();

function pointerPos(e){const r=canvas.getBoundingClientRect();return{x:(e.clientX-r.left)/r.width,y:(e.clientY-r.top)/r.height}}
canvas.addEventListener('pointerdown',e=>{dragging=true;orbiting=e.shiftKey;last={x:e.clientX,y:e.clientY};canvas.setPointerCapture(e.pointerId)});
canvas.addEventListener('pointermove',e=>{if(!dragging)return;if(orbiting){camera.yaw+=(e.clientX-last.x)*.006;camera.pitch=Math.max(.18,Math.min(1.25,camera.pitch+(e.clientY-last.y)*.006));last={x:e.clientX,y:e.clientY}}else{const p=pointerPos(e);agent.x=Math.max(.02,Math.min(.98,p.x));syncAgentToWave()}});
canvas.addEventListener('pointerup',()=>{if(dragging)remember();dragging=false});canvas.addEventListener('wheel',e=>{e.preventDefault();agent.z=Math.max(.06,Math.min(.95,agent.z-e.deltaY*.001));clearTimeout(wheelHistoryTimer);wheelHistoryTimer=setTimeout(remember,150)},{passive:false});

document.querySelectorAll('.control').forEach(c=>{const key=c.dataset.param,input=c.querySelector('input'),out=c.querySelector('output');input.addEventListener('input',()=>{params[key]=+input.value;if(key==='feedback'&&feedbackGain)feedbackGain.gain.setTargetAtTime(params.feedback/100,audioCtx.currentTime,.01);const units={size:' ms',density:' /s',scatter:' %',pitch:' st',feedback:' %',drift:' %'};let value=key==='pitch'?(+input.value>=0?'+':'')+(+input.value).toFixed(1):key==='density'?(+input.value).toFixed(1):input.value;out.textContent=value+units[key]});input.addEventListener('change',remember)});
document.querySelectorAll('[data-mode]').forEach(b=>b.addEventListener('click',()=>{document.querySelectorAll('[data-mode]').forEach(x=>x.classList.remove('active'));b.classList.add('active');mode=b.dataset.mode;document.querySelector('#deviceMode').textContent=mode.toUpperCase();remember()}));
ui.freeze.addEventListener('click',()=>{frozen=!frozen;ui.freeze.classList.toggle('active',frozen);ui.freeze.innerHTML=frozen?'<span>◆</span> TOPOLOGY FROZEN':'<span>◇</span> FREEZE TOPOLOGY';remember()});
document.querySelector('#resetButton').addEventListener('click',()=>{agent={x:.46,y:.54,z:.58};camera={yaw:-.08,pitch:.62,zoom:1};remember()});
ui.tempo.addEventListener('change',()=>{setTempo(ui.tempo.value,'MANUAL');remember()});
ui.tempo.addEventListener('keydown',e=>{if(e.key==='Enter'){setTempo(ui.tempo.value,'MANUAL');ui.tempo.blur();remember()}});
ui.detectBpm.addEventListener('click',autoDetectTempo);
ui.gain.addEventListener('input',()=>{ensureAudio();const db=+ui.gain.value;master.gain.setTargetAtTime(Math.pow(10,db/20),audioCtx.currentTime,.01);ui.gainValue.textContent=`${db.toFixed(2)} dB`;ui.gain.parentElement.style.setProperty('--gain-angle',`${45+(db+48)/48*270}deg`)});
ui.gain.addEventListener('change',remember);
{
  const knob=ui.gain.parentElement;let startY=0,startValue=0,gainDragging=false;
  knob.addEventListener('pointerdown',e=>{startY=e.clientY;startValue=+ui.gain.value;gainDragging=true;knob.setPointerCapture(e.pointerId)});
  knob.addEventListener('pointermove',e=>{if(!gainDragging||Math.abs(e.clientY-startY)<3)return;ui.gain.value=Math.max(+ui.gain.min,Math.min(+ui.gain.max,startValue+(startY-e.clientY)*.4));ui.gain.dispatchEvent(new Event('input',{bubbles:true}))});
  knob.addEventListener('pointerup',()=>{if(gainDragging)remember();gainDragging=false});knob.addEventListener('pointercancel',()=>gainDragging=false);
}
addEventListener('keydown',e=>{if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='z'){e.preventDefault();e.shiftKey?redo():undo()}});

ui.file.addEventListener('change',async e=>{
  const f=e.target.files[0];if(!f)return;ensureAudio();ui.status.textContent='ANALYZING WAVEFORM';
  try{
    audioBuffer=await audioCtx.decodeAudioData(await f.arrayBuffer());buildWaveProfile(audioBuffer);startedAt=0;agent.x=loopRange.start;syncAgentToWave();
    ui.name.textContent=f.name.slice(0,22).toUpperCase();ui.status.textContent='CORPUS MAPPED';document.querySelector('.status-dot').style.background='#16df3a';autoDetectTempo();
  }catch(error){audioBuffer=null;ui.status.textContent='UNSUPPORTED AUDIO';ui.name.textContent='DECODE FAILED';document.querySelector('.status-dot').style.background='#ffb233';e.target.value=''}
});

function scheduleGrains(){if(!playing||!audioBuffer)return;const now=audioCtx.currentTime;for(let i=0;i<3;i++){const src=audioCtx.createBufferSource(),gain=audioCtx.createGain();src.buffer=audioBuffer;src.playbackRate.value=Math.pow(2,(params.pitch+Math.sin(t*1.7+i*2.1)*params.drift*.03)/12);const dur=params.size/1000;const when=now+i/params.density;const pos=Math.max(0,Math.min(audioBuffer.duration-dur,(agent.x+(Math.random()-.5)*params.scatter/300)*audioBuffer.duration));gain.gain.setValueAtTime(0,when);gain.gain.linearRampToValueAtTime(.22,when+dur*.2);gain.gain.linearRampToValueAtTime(0,when+dur);src.connect(gain).connect(grainBus);src.start(when,pos,dur)} }
ui.play.addEventListener('click',async()=>{ensureAudio();await audioCtx.resume();playing=!playing;ui.play.classList.toggle('playing',playing);enginePanel.classList.toggle('engine-active',playing);ui.transport.textContent=playing?'SCULPTING':'IDLE';ui.status.textContent=playing?'FIELD ACTIVE':audioBuffer?'CORPUS MAPPED':'AWAITING SIGNAL';restartGrainClock()});
setInterval(()=>{if(playing){startedAt+=.05;ui.time.textContent=`${String(Math.floor(startedAt/60)).padStart(2,'0')}:${(startedAt%60).toFixed(2).padStart(5,'0')}`}},50);

function encodeWav(chunks,length,rate){
  const ch=chunks.map(list=>{const flat=new Float32Array(length);let off=0;for(const c of list){flat.set(c,off);off+=c.length}return flat});
  const numCh=ch.length,bytes=length*numCh*2,buf=new ArrayBuffer(44+bytes),v=new DataView(buf);
  const ws=(o,s)=>{for(let i=0;i<s.length;i++)v.setUint8(o+i,s.charCodeAt(i))};
  ws(0,'RIFF');v.setUint32(4,36+bytes,true);ws(8,'WAVE');ws(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,numCh,true);v.setUint32(24,rate,true);v.setUint32(28,rate*numCh*2,true);v.setUint16(32,numCh*2,true);v.setUint16(34,16,true);ws(36,'data');v.setUint32(40,bytes,true);
  let o=44;for(let i=0;i<length;i++){for(let c=0;c<numCh;c++){const s=Math.max(-1,Math.min(1,ch[c][i]));v.setInt16(o,s<0?s*0x8000:s*0x7fff,true);o+=2}}
  return new Blob([buf],{type:'audio/wav'});
}
function startRecording(){
  ensureAudio();audioCtx.resume();
  recChunks=[[],[]];recLength=0;
  recNode=audioCtx.createScriptProcessor(4096,2,2);
  recNode.onaudioprocess=e=>{recChunks[0].push(new Float32Array(e.inputBuffer.getChannelData(0)));recChunks[1].push(new Float32Array(e.inputBuffer.getChannelData(1)));recLength+=e.inputBuffer.length};
  // ScriptProcessorはdestinationに繋がっていないと動かないため、無音のsink経由で接続する
  recSink=audioCtx.createGain();recSink.gain.value=0;
  master.connect(recNode);recNode.connect(recSink);recSink.connect(audioCtx.destination);
  recording=true;recStart=performance.now();
  ui.rec.classList.add('recording');ui.rec.textContent='■';ui.status.textContent='RECORDING 00:00';
  recTick=setInterval(()=>{const s=(performance.now()-recStart)/1000;ui.status.textContent=`RECORDING ${String(Math.floor(s/60)).padStart(2,'0')}:${String(Math.floor(s%60)).padStart(2,'0')}`},250);
}
function stopRecording(){
  recording=false;clearInterval(recTick);
  master.disconnect(recNode);recNode.disconnect();recSink.disconnect();recNode.onaudioprocess=null;recNode=null;recSink=null;
  ui.rec.classList.remove('recording');ui.rec.textContent='●';ui.status.textContent=playing?'FIELD ACTIVE':audioBuffer?'CORPUS MAPPED':'AWAITING SIGNAL';
  if(!recLength){recChunks=null;return}
  const blob=encodeWav(recChunks,recLength,audioCtx.sampleRate);recChunks=null;
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);
  a.download=`isoloop-${new Date().toISOString().replace(/[:.]/g,'-').slice(0,19)}.wav`;
  a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);
}
ui.rec.addEventListener('click',()=>recording?stopRecording():startRecording());
