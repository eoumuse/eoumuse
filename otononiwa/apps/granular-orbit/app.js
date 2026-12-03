const $ = (q) => document.querySelector(q);
const audioState = { context:null, buffer:null, master:null, bodyEq:null, compressor:null, analyser:null, capture:null,captureSink:null,running:false,timer:null,nextGrain:0,recording:false,recorded:[[],[]],recordFrames:0,recordStarted:0,recordClock:null };
let wavePeaks=[],waveEnvelope={min:[],max:[]},audioMap={energy:[],roughness:[],novelty:[],centers:[]},particles=[],lastVisualFrame=0;
const sequence={enabled:false,current:0,timer:null,mode:'step',targetPosition:null,targetPitch:null,steps:Array.from({length:16},(_,i)=>({on:[0,3,6,10,12,14].includes(i),hit:false,probability:100,ratchet:1,saved:false,position:.23,pitch:-3}))};
const harmony={enabled:false,detectedMidi:null,detectedRoot:null,pitchMap:[]};
const looper={state:'idle',layers:[],active:[],start:0,duration:0,captureTimer:null,playStart:0,lastCycle:-1,smoothed:null,head:null};
const undoState={stack:[],pending:null,restoring:false,max:48};
const noteNames=['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
const scales={major:[0,2,4,5,7,9,11],minor:[0,2,3,5,7,8,10],dorian:[0,2,3,5,7,9,10],phrygian:[0,1,3,5,7,8,10],pentatonic:[0,3,5,7,10],chromatic:[0,1,2,3,4,5,6,7,8,9,10,11]};
const BPM_BASE=97;

const definitions = [
  ['grainSize','GRAIN SIZE',3,1000,92,'ms'],
  ['density','DENSITY',1,96,17,'/s'],
  ['softness','ENVELOPE',1,99,62,'%'],
  ['body','BODY',0,100,58,'%'],
  ['pitch','PITCH',-24,24,-16,'st'],
  ['pitchJitter','PITCH JITTER',0,12,1.2,'st'],
  ['filter','LOW PASS',80,20000,6100,'Hz'],
  ['spread','STEREO SPREAD',0,100,64,'%'],
  ['feedback','FEEDBACK',0,88,24,'%'],
  ['space','SPACE',0,100,31,'%'],
  ['finePosition','POSITION FINE',-2000,2000,0,'ms'],
  ['jitter','POSITION JITTER',0,20000,850,'ms'],
  ['reverse','REVERSE CHANCE',0,100,18,'%'],
  ['drift','DRIFT',0,100,16,'%'],
];

const presets = {
  mudpie:{grainSize:114,density:15,jitter:735,pitch:-16,pitchJitter:.35,reverse:20,spread:61,softness:50,filter:5150,feedback:27,space:28,drift:14,body:65},
  silt:{grainSize:210,density:23,jitter:1800,pitch:-7,pitchJitter:3.4,reverse:38,spread:76,softness:69,filter:2800,feedback:44,space:52,drift:31,body:86},
  ruten:{grainSize:620,density:11,jitter:7200,pitch:-12,pitchJitter:5.5,reverse:53,spread:92,softness:88,filter:7600,feedback:57,space:78,drift:64,body:49}
};

function buildControls(){
  const host=$('#controls');
  definitions.forEach(([id,label,min,max,value,unit])=>{
    const groups={grainSize:'grain',density:'grain',softness:'grain',body:'grain',finePosition:'motion',jitter:'motion',drift:'motion',reverse:'motion',pitch:'pitch',pitchJitter:'pitch',filter:'pitch',spread:'space',feedback:'space',space:'space'};
    const group=groups[id];
    const starts={grainSize:'GRAIN',finePosition:'MOTION',pitch:'PITCH',spread:'SPACE'};
    const box=document.createElement('div'); box.className='control'; box.dataset.group=group;
    if(starts[id]){box.classList.add('group-start');box.dataset.clusterLabel=starts[id]}
    box.innerHTML=`<label for="${id}"><span>${label}</span><output id="${id}Out">${format(value,unit)}</output></label><input id="${id}" type="range" min="${min}" max="${max}" value="${value}" step="${id==='pitch'?'1':max<=24?'0.1':'1'}">`;
    host.append(box);
    box.querySelector('input').addEventListener('input',e=>{$('#'+id+'Out').value=format(+e.target.value,unit);if(id==='body')updateBody()});
  });
}
function format(v,u){return `${Number.isInteger(v)?v:v.toFixed(1)} ${u}`}
function value(id){return +$('#'+id).value}
function controlValue(id){const el=$('#'+id);return el?.type==='checkbox'?el.checked:el?.value}
function setControlValue(id,v){const el=$('#'+id);if(!el)return;if(el.type==='checkbox')el.checked=!!v;else el.value=v}
function bpmFactor(){const bpm=Math.max(20,Math.min(240,Number($('#bpm')?.value)||BPM_BASE));return $('#bpmSync')?.checked?Math.max(.25,Math.min(4,bpm/BPM_BASE)):1}
function effectiveDensity(){return Math.max(1,Math.min(160,value('density')*bpmFactor()))}
function snapshotState(){
  const ranges={};
  definitions.forEach(([id])=>{const v=controlValue(id);if(v!==undefined)ranges[id]=v});
  ['position','output','tuneAmount','pitchStability','harmonyMix','bpm','bpmSync','loopBars','loopMutation','loopMemory','loopDecay','rootNote','scale','voicing'].forEach(id=>{const v=controlValue(id);if(v!==undefined)ranges[id]=v});
  const preset=document.querySelector('[data-preset].selected')?.dataset.preset || '';
  return {ranges,preset,quantize:harmony.enabled,loopState:looper.state};
}
function updateUndoButton(){
  const button=$('#undo');
  if(button){button.disabled=!undoState.stack.length;button.textContent=undoState.stack.length?'↩ UNDO':'↩ UNDO'}
}
function pushUndo(snapshot=undoState.pending){
  if(undoState.restoring||!snapshot)return;
  const current=JSON.stringify(snapshotState());
  const previous=JSON.stringify(snapshot);
  undoState.pending=null;
  if(current===previous)return;
  undoState.stack.push(snapshot);
  if(undoState.stack.length>undoState.max)undoState.stack.shift();
  updateUndoButton();
}
function beginUndoable(){
  if(undoState.restoring||undoState.pending)return;
  undoState.pending=snapshotState();
}
function refreshOutputs(){
  definitions.forEach(([id,,,,,unit])=>{const el=$('#'+id),out=$('#'+id+'Out');if(el&&out)out.value=format(+el.value,unit)});
  $('#quantize').textContent=harmony.enabled?'QUANTIZE ON':'QUANTIZE OFF';
  $('#quantize').classList.toggle('on',harmony.enabled);
  if(audioState.master&&$('#output'))audioState.master.gain.setTargetAtTime(+$('#output').value/100,audioState.context.currentTime,.03);
  updateBody();
  updateReadout();
}
function restoreState(state){
  if(!state)return;
  undoState.restoring=true;
  Object.entries(state.ranges).forEach(([id,v])=>setControlValue(id,v));
  harmony.enabled=!!state.quantize;
  document.querySelectorAll('[data-preset]').forEach(b=>b.classList.toggle('selected',b.dataset.preset===state.preset));
  if(state.loopState==='idle'&&looper.state!=='idle')clearLoop();
  refreshOutputs();
  undoState.restoring=false;
}
function undoLast(){
  const state=undoState.stack.pop();
  restoreState(state);
  updateUndoButton();
}
function wireUndo(){
  const tracked=[
    ...definitions.map(([id])=>id),
    'position','output','tuneAmount','pitchStability','harmonyMix','bpm','bpmSync','loopBars','loopMutation','loopMemory','loopDecay','rootNote','scale','voicing'
  ];
  tracked.forEach(id=>{
    const el=$('#'+id); if(!el)return;
    el.addEventListener('pointerdown',beginUndoable);
    el.addEventListener('keydown',e=>{if(!['Meta','Control','Shift','Alt','Tab'].includes(e.key))beginUndoable()});
    el.addEventListener('change',()=>pushUndo());
    el.addEventListener('pointerup',()=>pushUndo());
  });
  $('#undo').onclick=undoLast;
  document.addEventListener('keydown',e=>{if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='z'&&!e.shiftKey){e.preventDefault();undoLast()}});
  updateUndoButton();
}
function ensureAudio(){
  if(audioState.context)return;
  const ac=new AudioContext({latencyHint:'interactive'}),master=ac.createGain(),bodyEq=ac.createBiquadFilter(),compressor=ac.createDynamicsCompressor(),analyser=ac.createAnalyser(),capture=ac.createScriptProcessor(4096,2,2),captureSink=ac.createGain();
  analyser.fftSize=256;master.gain.value=.72;bodyEq.type='lowshelf';bodyEq.frequency.value=180;compressor.knee.value=18;compressor.ratio.value=3.5;compressor.attack.value=.008;compressor.release.value=.18;master.connect(bodyEq).connect(compressor).connect(analyser).connect(ac.destination);
  captureSink.gain.value=0;compressor.connect(capture).connect(captureSink).connect(ac.destination);capture.onaudioprocess=recordAudio;
  Object.assign(audioState,{context:ac,master,bodyEq,compressor,analyser,capture,captureSink});updateBody();
  const engineState=$('#engineState'); if(engineState){engineState.textContent='ENGINE READY'; engineState.classList.add('on')} meterLoop();
}
function updateBody(){if(!audioState.context)return;const amount=value('body')/100,now=audioState.context.currentTime;audioState.bodyEq.gain.setTargetAtTime(-2+amount*10,now,.04);audioState.compressor.threshold.setTargetAtTime(-8-amount*18,now,.04)}
async function loadFile(file){
  if(!file)return; ensureAudio();
  $('#fileName').textContent='DECODING…';
  try{
    const data=await file.arrayBuffer(); audioState.buffer=await audioState.context.decodeAudioData(data);
    const b=audioState.buffer, m=Math.floor(b.duration/60), s=(b.duration%60).toFixed(1).padStart(4,'0');
    $('#fileName').textContent=file.name.toUpperCase(); $('#fileMeta').textContent=`${m}:${s} / ${(b.sampleRate/1000).toFixed(1)} KHZ / ${b.numberOfChannels} CH`;
    $('#dropZone').classList.add('loaded'); $('#play').disabled=false;$('#record').disabled=false; buildWaveform(); updateReadout();
    detectPitch();detectBpm();
  }catch(error){$('#fileName').textContent='COULD NOT DECODE'; $('#fileMeta').textContent=error.message.toUpperCase()}
}
function estimateMidi(data,sampleRate,position){const size=1024,start=Math.max(0,Math.min(data.length-size,Math.floor(position*data.length))),segment=data.subarray(start,start+size);let rms=0;for(let i=0;i<size;i+=2)rms+=segment[i]*segment[i];if(Math.sqrt(rms/(size/2))<.008)return null;let bestLag=0,best=.2;const minLag=Math.floor(sampleRate/1000),maxLag=Math.min(size/2,Math.floor(sampleRate/70));for(let lag=minLag;lag<maxLag;lag++){let corr=0,a=0,b=0;for(let i=0;i<size-lag;i+=2){const x=segment[i],y=segment[i+lag];corr+=x*y;a+=x*x;b+=y*y}const normalized=corr/Math.sqrt(a*b+.0000001);if(normalized>best){best=normalized;bestLag=lag}}return bestLag&&best>.3?69+12*Math.log2(sampleRate/bestLag/440):null}
function detectPitch(){const buffer=audioState.buffer,data=buffer.getChannelData(0),map=[];for(let i=0;i<36;i++){const position=(i+.5)/36,midi=estimateMidi(data,buffer.sampleRate,position);if(midi!==null)map.push({position,midi})}harmony.pitchMap=map;if(map.length){const histogram=Array(12).fill(0);map.forEach(point=>histogram[((Math.round(point.midi)%12)+12)%12]++);harmony.detectedRoot=histogram.indexOf(Math.max(...histogram));harmony.detectedMidi=map[Math.floor(map.length/2)].midi;$('#detectedRoot').value=`${noteNames[harmony.detectedRoot]} · ${map.length} ZONES`}else{$('#detectedRoot').value='?' }}
function localMidi(){if(!harmony.pitchMap.length)return harmony.detectedMidi;const position=+$('#position').value/1000;let nearest=harmony.pitchMap[0];for(const point of harmony.pitchMap)if(Math.abs(point.position-position)<Math.abs(nearest.position-position))nearest=point;let local=nearest.midi;while(local-harmony.detectedMidi>6)local-=12;while(harmony.detectedMidi-local>6)local+=12;const stability=+$('#pitchStability').value/100;return local*(1-stability)+harmony.detectedMidi*stability}
function quantizePitch(semitones){const sourceMidi=localMidi();if(!harmony.enabled||sourceMidi===null)return semitones;const selected=$('#rootNote').value,root=selected==='auto'?harmony.detectedRoot:+selected,allowed=scales[$('#scale').value],midi=sourceMidi+semitones;let best=midi,distance=99;for(let candidate=Math.floor(midi)-12;candidate<=Math.ceil(midi)+12;candidate++){const pc=((candidate-root)%12+12)%12;if(allowed.includes(pc)&&Math.abs(candidate-midi)<distance){best=candidate;distance=Math.abs(candidate-midi)}}return semitones+(best-midi)*(+$('#tuneAmount').value/100)}
function voiceIntervals(){const mode=$('#voicing').value;if(mode==='fifth')return[0,7];if(mode==='triad')return $('#scale').value==='major'?[0,4,7]:[0,3,7];if(mode==='open')return[0,7,12,19];return[0]}
function detectBpm(){if(!audioState.buffer)return;$('#detectedBpm').value='…';const buffer=audioState.buffer,data=buffer.getChannelData(0),sampleRate=buffer.sampleRate,hop=1024,maxSamples=Math.min(data.length,sampleRate*180),frames=Math.floor(maxSamples/hop),energy=new Float32Array(frames);for(let frame=0;frame<frames;frame++){let sum=0;const start=frame*hop;for(let i=0;i<hop;i+=4){const sample=data[start+i]||0;sum+=sample*sample}energy[frame]=Math.sqrt(sum/(hop/4))}const onset=new Float32Array(frames);let mean=0;for(let i=2;i<frames;i++){onset[i]=Math.max(0,energy[i]-energy[i-2]);mean+=onset[i]}mean/=Math.max(1,frames);for(let i=0;i<frames;i++)onset[i]=Math.max(0,onset[i]-mean*.7);let bestBpm=97,bestScore=-1;for(let bpm=60;bpm<=200;bpm+=.25){const lag=Math.round(60*sampleRate/(bpm*hop));let score=0,normA=0,normB=0;for(let i=lag;i<frames;i++){const a=onset[i],b=onset[i-lag];score+=a*b;normA+=a*a;normB+=b*b}score/=Math.sqrt(normA*normB+.0000001);const preference=1-Math.abs(bpm-110)/900;score*=preference;if(score>bestScore){bestScore=score;bestBpm=bpm}}if(bestBpm>160)bestBpm/=2;if(bestBpm<70)bestBpm*=2;bestBpm=Math.round(bestBpm*10)/10;$('#bpm').value=bestBpm;$('#detectedBpm').value=`${bestBpm}`}
function buildWaveform(){
  const channels=Array.from({length:audioState.buffer.numberOfChannels},(_,i)=>audioState.buffer.getChannelData(i)),data=channels[0],bins=2048,stride=Math.floor(data.length/bins),energy=[],roughness=[],mins=[],maxs=[];
  wavePeaks=Array.from({length:bins},(_,i)=>{
    let peak=0,low=1,high=-1,sum=0,crossings=0,last=0,count=0;
    const step=Math.max(1,Math.floor(stride/1200));
    for(let j=0;j<stride;j+=step){let mid=0;for(const channel of channels){const sample=channel[i*stride+j]||0;low=Math.min(low,sample);high=Math.max(high,sample);mid+=sample}mid/=channels.length;peak=Math.max(peak,Math.abs(low),Math.abs(high));sum+=mid*mid;if(count&&Math.sign(mid)!==Math.sign(last))crossings++;last=mid;count++}
    mins.push(low);maxs.push(high);
    energy.push(Math.sqrt(sum/Math.max(1,count)));roughness.push(crossings/Math.max(1,count));return peak;
  });
  waveEnvelope={min:mins,max:maxs};
  const maxEnergy=Math.max(...energy,.0001),maxRough=Math.max(...roughness,.0001);
  energy.forEach((v,i)=>energy[i]=v/maxEnergy);roughness.forEach((v,i)=>roughness[i]=v/maxRough);
  const novelty=energy.map((v,i)=>i?Math.min(1,Math.abs(v-energy[i-1])*2.8+roughness[i]*.18):0);
  const candidates=energy.map((v,i)=>({i,score:v*.62+novelty[i]*.38})).sort((a,b)=>b.score-a.score),chosen=[];
  for(const candidate of candidates){if(chosen.every(other=>Math.abs(other.i-candidate.i)>150))chosen.push(candidate);if(chosen.length===8)break}
  const centers=chosen.map(({i})=>[i/(bins-1),.2+roughness[i]*.62,.65+energy[i]*.75,.45+novelty[i]*.55,i]);
  audioMap={energy,roughness,novelty,centers};
  $('#fileMeta').textContent+=` / ${centers.length} PEAKS MAPPED`;
}
function drawScene(){
  const canvas=$('#waveform'),d=devicePixelRatio||1,r=canvas.getBoundingClientRect();
  if(canvas.width!==Math.floor(r.width*d)||canvas.height!==Math.floor(r.height*d)){canvas.width=Math.floor(r.width*d);canvas.height=Math.floor(r.height*d)}
  const c=canvas.getContext('2d'),w=r.width,h=r.height,t=performance.now()/1000;
  if(t-lastVisualFrame<1/30){requestAnimationFrame(drawScene);return}lastVisualFrame=t;
  c.setTransform(d,0,0,d,0,0);c.clearRect(0,0,w,h);
  const field=c.createLinearGradient(0,0,w,h);field.addColorStop(0,'#f7f36b');field.addColorStop(.24,'#b9df30');field.addColorStop(.48,'#ffb34a');field.addColorStop(.72,'#ff75a9');field.addColorStop(1,'#34a83a');
  c.strokeStyle=field;c.lineWidth=1.45;c.globalAlpha=.94;c.shadowColor='rgba(245,255,132,.38)';c.shadowBlur=3;
  const topologyScale=Math.max(.95,Math.min(1.3,w/900,h/420));
  const centers=audioMap.centers.slice(0,4);
  const contourLayout=[[.18,.28],[.76,.3],[.28,.76],[.78,.8]];
  if(!centers.length){
    c.globalAlpha=.8;c.fillStyle='#303638';c.font='11px ui-monospace, monospace';c.textAlign='center';
    c.fillText('DROP AUDIO TO GENERATE TOPOLOGY',w/2,h/2);
  }
  centers.forEach((center,group)=>{
    for(let ring=2;ring<24;ring++){
      c.beginPath();
      for(let point=0;point<=72;point++){
        const featureIndex=Math.max(0,Math.min(wavePeaks.length-1,Math.round(center[4]+Math.cos(point/72*Math.PI*2)*ring*.7)));
        const energy=audioMap.energy[featureIndex]??.45,rough=audioMap.roughness[featureIndex]??.35,novelty=audioMap.novelty[featureIndex]??.2;
        const a=point/72*Math.PI*2,flutter=Math.sin(a*(3+Math.round(rough*5))+group*1.7+t*.08)*(3+rough*8)+Math.sin(a*5-group)*2;
        const rx=(ring*(14+energy*8)+flutter)*center[2]*topologyScale*1.45,ry=(ring*(7+novelty*5)+flutter*.35)*center[3]*topologyScale;
        const centerX=contourLayout[group][0]*w,centerY=contourLayout[group][1]*h;
        const x=centerX+Math.cos(a)*rx,y=centerY+Math.sin(a)*ry;
        point?c.lineTo(x,y):c.moveTo(x,y);
      }
      c.closePath();c.stroke();
    }
  });
  c.shadowBlur=0;
  if(centers.length){c.globalAlpha=.95;centers.forEach((center,i)=>{const x=contourLayout[i][0]*w,y=contourLayout[i][1]*h;for(let dot=0;dot<4;dot++){c.fillStyle=['#f7f36b','#b9df30','#ff75a9','#34a83a'][(i+dot)%4];c.shadowColor=c.fillStyle;c.shadowBlur=8;c.beginPath();c.arc(x+(dot-1.5)*11+Math.sin(i*7+dot)*8,y-18-Math.cos(i*3+dot)*15,2.5+dot%2,0,Math.PI*2);c.fill()}});c.shadowBlur=0}
  drawLoopPath(c,w,h);updateLooper(performance.now());
  if(wavePeaks.length){const middle=h*.5,amplitude=Math.min(82,h*.18),waveGradient=c.createLinearGradient(0,middle-amplitude,w,middle+amplitude);waveGradient.addColorStop(0,'#70f4ed99');waveGradient.addColorStop(.5,'#ffffffcc');waveGradient.addColorStop(1,'#ff9bc899');c.globalAlpha=.62;c.fillStyle=waveGradient;c.beginPath();waveEnvelope.max.forEach((v,i)=>{const x=i/(waveEnvelope.max.length-1)*w,y=middle-v*amplitude;i?c.lineTo(x,y):c.moveTo(x,y)});for(let i=waveEnvelope.min.length-1;i>=0;i--){const x=i/(waveEnvelope.min.length-1)*w,y=middle-waveEnvelope.min[i]*amplitude;c.lineTo(x,y)}c.closePath();c.fill();c.globalAlpha=.85;c.strokeStyle='#fff';c.lineWidth=.7;c.stroke()}
  c.globalAlpha=.22;c.strokeStyle='#e7f06f';c.lineWidth=1;c.setLineDash([5,9]);c.beginPath();c.moveTo(0,h*.5);c.lineTo(w,h*.5);c.stroke();c.setLineDash([]);
  const px=(+$('#position').value/1000)*w,py=h*.5-value('pitch')/48*h*.5,orb=7+Math.sqrt(value('grainSize'))*.5;
  const orbitRings=[
    {angle:-.34,rx:4.05,ry:.66,alpha:.58,speed:.05},
    {angle:.31,rx:2.8,ry:.48,alpha:.42,speed:.068},
    {angle:Math.PI*.5,rx:3.45,ry:.36,alpha:.48,speed:.038}
  ];
  c.save();c.strokeStyle='#ffd900';c.lineWidth=1.8;c.shadowColor='#ffd900';c.shadowBlur=7;
  orbitRings.forEach(ring=>{c.globalAlpha=ring.alpha;c.beginPath();c.ellipse(px,py,orb*(ring.rx+value('density')/34),orb*ring.ry,ring.angle+t*ring.speed,0,Math.PI*2);c.stroke()});
  c.restore();
  c.globalAlpha=1;c.fillStyle='#ffd900';c.shadowColor='#fff';c.shadowBlur=20;c.beginPath();c.arc(px,py,orb,0,Math.PI*2);c.fill();c.shadowBlur=0;
  particles=particles.filter(p=>t-p.t<1.4);particles.forEach(p=>{const age=t-p.t;c.globalAlpha=1-age/1.4;c.fillStyle=p.reverse?'#ff765f':['#fff','#70f4ed','#ffd900','#ff9bc8'][p.color];c.fillRect(p.x+Math.cos(p.a)*age*100,p.y+Math.sin(p.a)*age*60,3,3)});
  c.globalAlpha=1;requestAnimationFrame(drawScene);
}
function createGrain(at,voiceOffset=0,voiceGain=1){
  const {context:ac,buffer,master}=audioState;if(!buffer)return;
  if(sequence.enabled&&sequence.mode==='flow'&&sequence.targetPosition!==null){const nextPos=+$('#position').value+(sequence.targetPosition*1000-+$('#position').value)*.09,nextPitch=value('pitch')+(sequence.targetPitch-value('pitch'))*.09;$('#position').value=nextPos;$('#pitch').value=nextPitch;$('#pitchOut').value=format(+nextPitch.toFixed(1),'st');updateReadout()}
  const source=ac.createBufferSource(), envelope=ac.createGain(), pan=ac.createStereoPanner(), filter=ac.createBiquadFilter(), wet=ac.createGain(), delay=ac.createDelay(2), feedback=ac.createGain();
  const duration=value('grainSize')/1000, center=(+$('#position').value/1000)*buffer.duration+value('finePosition')/1000;
  const drift=Math.sin(performance.now()/7000)*value('drift')/100*buffer.duration*.08;
  const jitter=(Math.random()*2-1)*value('jitter')/1000;
  const offset=Math.max(0,Math.min(buffer.duration-duration-0.01,center+drift+jitter));
  const rawJitter=(Math.random()*2-1)*value('pitchJitter'),basePitch=value('pitch')+voiceOffset,semitones=quantizePitch(basePitch)+rawJitter*(harmony.enabled?0.12:1);
  source.playbackRate.value=Math.pow(2,semitones/12);source.loop=false;
  pan.pan.value=(Math.random()*2-1)*value('spread')/100;filter.type='lowpass';filter.frequency.value=value('filter');filter.Q.value=1.2;
  const norm=.5/Math.sqrt(Math.max(1,value('density')/8))*voiceGain;
  const softness=value('softness')/100, attack=duration*(.02+softness*.4), release=duration*(.15+softness*.7);
  envelope.gain.setValueAtTime(.0001,at);envelope.gain.exponentialRampToValueAtTime(norm,at+attack);envelope.gain.setValueAtTime(norm,Math.max(at+attack,at+duration-release));envelope.gain.exponentialRampToValueAtTime(.0001,at+duration);
  wet.gain.value=value('space')/100*.34;delay.delayTime.value=.11+Math.random()*.19;feedback.gain.value=value('feedback')/100;
  source.connect(filter).connect(envelope).connect(pan).connect(master);pan.connect(wet).connect(delay).connect(master);delay.connect(feedback).connect(delay);
  const reverse=Math.random()*100<value('reverse');
  if(reverse){const length=Math.max(1,Math.floor(duration*buffer.sampleRate));const reversed=ac.createBuffer(buffer.numberOfChannels,length,buffer.sampleRate);for(let ch=0;ch<buffer.numberOfChannels;ch++){const src=buffer.getChannelData(ch),dst=reversed.getChannelData(ch),start=Math.floor(offset*buffer.sampleRate);for(let i=0;i<length;i++)dst[i]=src[Math.min(src.length-1,start+length-i-1)]}source.buffer=reversed;source.start(at,0,duration)}else{source.buffer=buffer;source.start(at,offset,duration)}
  const rect=$('#waveform').getBoundingClientRect();particles.push({x:(+$('#position').value/1000)*rect.width,y:rect.height*.5-value('pitch')/48*rect.height*.5,a:Math.random()*Math.PI*2,t:performance.now()/1000,reverse,color:Math.floor(Math.random()*4)});
  source.stop(at+duration+.02);
  window.setTimeout(()=>{source.disconnect();filter.disconnect();envelope.disconnect();pan.disconnect();wet.disconnect();delay.disconnect();feedback.disconnect()},(duration+4)*1000);
}
function scheduler(){
  if(!audioState.running)return;const ac=audioState.context;
  while(audioState.nextGrain<ac.currentTime+.12){if(!sequence.enabled||sequence.steps[sequence.current].hit){const voices=voiceIntervals(),mix=+$('#harmonyMix').value/100,norm=1/Math.sqrt(1+(voices.length-1)*mix*mix);voices.forEach((interval,i)=>createGrain(audioState.nextGrain+i*.006,interval,i?mix*norm:norm))}const base=1/effectiveDensity(),human=(Math.random()-.5)*base*.28;audioState.nextGrain+=Math.max(.008,base+human)}
  audioState.timer=setTimeout(scheduler,25);
}
function updateSequenceDisplay(){const running=sequence.enabled&&audioState.running;$('#currentStep').value=String(sequence.current+1).padStart(2,'0');$('#seqProgress').style.transform=`translateX(${sequence.current*100}%)`;$('#seqStatus').textContent=running?'RUNNING':sequence.enabled?'ARMED':'IDLE';$('#seqStatus').classList.toggle('running',running)}
function buildSequence(){const host=$('#steps');host.innerHTML='';sequence.steps.forEach((step,i)=>{const button=document.createElement('button');button.className=`step${step.on?' on':''}${step.saved?' saved':''}${i===sequence.current?' current':''}`;button.innerHTML=`${String(i+1).padStart(2,'0')}<em>${step.probability}% · ×${step.ratchet}</em>`;button.onclick=()=>{step.on=!step.on;buildSequence()};button.ondblclick=e=>{e.preventDefault();step.probability=step.probability===100?75:step.probability===75?50:step.probability===50?25:100;step.on=true;buildSequence()};host.append(button)});updateSequenceDisplay()}
function advanceSequence(){if(!audioState.running||!sequence.enabled)return;const length=Math.max(1,Math.min(16,+$('#patternLength').value||16));sequence.current=(sequence.current+1)%length;const step=sequence.steps[sequence.current];step.hit=step.on&&Math.random()*100<step.probability;if(step.saved){sequence.targetPosition=step.position;sequence.targetPitch=step.pitch;if(sequence.mode==='step'){$('#position').value=step.position*1000;$('#pitch').value=step.pitch;$('#pitchOut').value=format(step.pitch,'st');updateReadout()}}const straight=60000/Math.max(20,+$('#bpm').value)/4,swing=+$('#swing').value/100,interval=straight*(sequence.current%2?1+swing:1-swing);if(step.hit&&step.ratchet>1){for(let i=1;i<step.ratchet;i++)createGrain(audioState.context.currentTime+i*(interval/1000)/step.ratchet)}buildSequence();sequence.timer=setTimeout(advanceSequence,interval)}
function setSequenceEnabled(enabled){sequence.enabled=enabled;$('#seqToggle').textContent=enabled?'SEQ ON':'SEQ OFF';$('#seqToggle').classList.toggle('on',enabled);clearTimeout(sequence.timer);if(enabled&&audioState.running){sequence.current=15;advanceSequence()}else buildSequence()}
function captureCurrentStep(){const step=sequence.steps[sequence.current];step.position=+$('#position').value/1000;step.pitch=value('pitch');step.saved=true;step.on=true;buildSequence()}
async function toggle(){
  ensureAudio();await audioState.context.resume();audioState.running=!audioState.running;
  $('#play').textContent=audioState.running?'STOP':'START';$('#play').classList.toggle('playing',audioState.running);
  if(audioState.running){audioState.nextGrain=audioState.context.currentTime+.03;scheduler();if(sequence.enabled){sequence.current=15;advanceSequence()}else updateSequenceDisplay()}else{clearTimeout(audioState.timer);clearTimeout(sequence.timer);updateSequenceDisplay()}
}
function applyPreset(name){beginUndoable();const preset=presets[name];Object.entries(preset).forEach(([id,v])=>{$('#'+id).value=v;const def=definitions.find(d=>d[0]===id);$('#'+id+'Out').value=format(v,def[5])});document.querySelectorAll('[data-preset]').forEach(b=>b.classList.toggle('selected',b.dataset.preset===name));pushUndo()}
function mutate(){beginUndoable();definitions.forEach(([id,,min,max,,unit])=>{const old=value(id),range=max-min,amount=id==='filter'?.28:.16;let v=Math.max(min,Math.min(max,old+(Math.random()*2-1)*range*amount));if(id==='pitch')v=Math.round(v);$('#'+id).value=v;$('#'+id+'Out').value=format(+$('#'+id).value,unit)});document.querySelectorAll('[data-preset]').forEach(b=>b.classList.remove('selected'));pushUndo()}
function updateReadout(){if(!audioState.buffer)return;const sec=(+$('#position').value/1000)*audioState.buffer.duration,m=Math.floor(sec/60),s=(sec%60).toFixed(3).padStart(6,'0');$('#readout').textContent=`${String(m).padStart(2,'0')}:${s}`}
function meterLoop(){const data=new Uint8Array(audioState.analyser.frequencyBinCount);const tick=()=>{audioState.analyser.getByteFrequencyData(data);const peak=Math.max(...data)/255;$('#meter').style.width=`${Math.min(100,peak*135)}%`;requestAnimationFrame(tick)};tick()}
function loopDuration(){return +$('#loopBars').value*4*60/Math.max(20,+$('#bpm').value)*1000}
function captureMotion(){looper.active.push({t:performance.now()-looper.start,position:+$('#position').value/1000,pitch:value('pitch'),density:value('density'),fine:value('finePosition'),grain:value('grainSize'),spread:value('spread')})}
function setLoopState(state){looper.state=state;const out=$('#loopState');out.value=state.toUpperCase();out.className=state==='recording'||state==='overdub'?'recording':state==='playing'?'playing':''}
function startLoopRecord(overdub=false){if(!audioState.buffer)return;looper.duration=loopDuration();looper.active=[];looper.start=performance.now();if(!overdub)looper.layers=[];setLoopState(overdub?'overdub':'recording');clearInterval(looper.captureTimer);captureMotion();looper.captureTimer=setInterval(captureMotion,30);setTimeout(()=>finishLoopRecord(),looper.duration)}
function finishLoopRecord(){if(!['recording','overdub'].includes(looper.state))return;clearInterval(looper.captureTimer);captureMotion();if(looper.active.length>1)looper.layers.push(looper.active);looper.active=[];looper.playStart=performance.now();looper.lastCycle=-1;setLoopState('playing')}
function curve(a,b,c,d,t,key){const p0=a[key],p1=b[key],p2=c[key],p3=d[key],t2=t*t,t3=t2*t;return .5*((2*p1)+(-p0+p2)*t+(2*p0-5*p1+4*p2-p3)*t2+(-p0+3*p1-3*p2+p3)*t3)}
function sampleLayer(layer,time){if(!layer.length)return null;let next=layer.findIndex(point=>point.t>=time);if(next<0)return layer[layer.length-1];if(next===0)return layer[0];const i1=next-1,i2=next,a=layer[Math.max(0,i1-1)],b=layer[i1],c=layer[i2],d=layer[Math.min(layer.length-1,i2+1)],mix=(time-b.t)/Math.max(1,c.t-b.t),result={};for(const key of ['position','pitch','density','fine','grain','spread'])result[key]=curve(a,b,c,d,mix,key);return result}
function updateLooper(now){if(looper.state!=='playing'||!looper.layers.length)return;const elapsed=now-looper.playStart,cycle=Math.floor(elapsed/looper.duration),time=elapsed%looper.duration,mutation=+$('#loopMutation').value/100*(1-+$('#loopMemory').value/100),decay=+$('#loopDecay').value/100;let total=0,target={position:0,pitch:0,density:0,fine:0,grain:0,spread:0};looper.layers.forEach((layer,i)=>{const point=sampleLayer(layer,time),age=looper.layers.length-1-i,weight=Math.pow(1-decay,age);if(point){total+=weight;for(const key in target)target[key]+=point[key]*weight}});if(!total)return;for(const key in target)target[key]/=total;const wander=(Math.sin(cycle*2.17+time/2100)+Math.sin(cycle*.71+time/4700)*.45)*mutation;target.position+=wander*.025;target.pitch+=wander*.8;target.density+=wander*3.5;target.fine+=wander*180;if(!looper.smoothed)looper.smoothed={...target};for(const key in target)looper.smoothed[key]+=(target[key]-looper.smoothed[key])*.16;const s=looper.smoothed;$('#position').value=Math.max(0,Math.min(1000,s.position*1000));$('#pitch').value=Math.round(Math.max(-24,Math.min(24,s.pitch)));$('#density').value=Math.max(1,Math.min(96,s.density));$('#finePosition').value=Math.max(-2000,Math.min(2000,s.fine));$('#grainSize').value=Math.max(3,Math.min(1000,s.grain));$('#spread').value=Math.max(0,Math.min(100,s.spread));$('#pitchOut').value=format(value('pitch'),'st');$('#densityOut').value=format(value('density'),'/s');$('#finePositionOut').value=format(value('finePosition'),'ms');$('#grainSizeOut').value=format(value('grainSize'),'ms');looper.head={...s,pitch:value('pitch')};updateReadout();$('#loopProgress').style.width=`${time/looper.duration*100}%`}
function drawLoopPath(c,w,h){if(!looper.layers.length)return;const layer=looper.layers[looper.layers.length-1],points=[];for(let i=0;i<180;i++)points.push(sampleLayer(layer,i/179*looper.duration));c.save();for(let ribbon=3;ribbon>=0;ribbon--){c.beginPath();points.forEach((point,i)=>{if(!point)return;const depth=point.density/96,x=w*.5+(point.position-.5)*w*(.72+depth*.28),y=h*.5-point.pitch/48*h*.5+ribbon*2.2;i?c.lineTo(x,y):c.moveTo(x,y)});c.globalAlpha=.13+ribbon*.1;c.strokeStyle=['#d88a9e','#dce86b','#f5f5f2','#9ca29b'][ribbon];c.lineWidth=1+ribbon*.8;c.shadowColor='#fff';c.shadowBlur=7;c.stroke()}if(looper.head){const depth=looper.head.density/96,x=w*.5+(looper.head.position-.5)*w*(.72+depth*.28),y=h*.5-looper.head.pitch/48*h*.5,radius=7+Math.sqrt(looper.head.grain)*.35;c.globalAlpha=.9;c.strokeStyle='#f5f5f2';for(let i=1;i<4;i++){c.beginPath();c.ellipse(x,y,radius*i,radius*i*.38,performance.now()/1800,0,Math.PI*2);c.stroke()}c.fillStyle='#dce86b';c.shadowBlur=18;c.beginPath();c.arc(x,y,radius*.55,0,Math.PI*2);c.fill()}c.restore()}
function clearLoop(){clearInterval(looper.captureTimer);looper.layers=[];looper.active=[];looper.smoothed=null;looper.head=null;$('#loopProgress').style.width='0';setLoopState('idle')}
function recordAudio(event){if(!audioState.recording)return;for(let channel=0;channel<2;channel++){const input=event.inputBuffer.getChannelData(Math.min(channel,event.inputBuffer.numberOfChannels-1));audioState.recorded[channel].push(new Float32Array(input))}audioState.recordFrames+=event.inputBuffer.length}
function toggleRecording(){ensureAudio();if(!audioState.recording){audioState.recording=true;audioState.recorded=[[],[]];audioState.recordFrames=0;audioState.recordStarted=performance.now();$('#record').textContent='■ STOP';$('#record').classList.add('recording');audioState.recordClock=setInterval(()=>{const seconds=Math.floor((performance.now()-audioState.recordStarted)/1000);$('#recordTime').textContent=`${String(Math.floor(seconds/60)).padStart(2,'0')}:${String(seconds%60).padStart(2,'0')}`},250)}else{audioState.recording=false;clearInterval(audioState.recordClock);$('#record').textContent='● REC';$('#record').classList.remove('recording');exportWav()}}
function exportWav(){const frames=audioState.recordFrames;if(!frames)return;const buffer=new ArrayBuffer(44+frames*4),view=new DataView(buffer),write=(offset,text)=>{for(let i=0;i<text.length;i++)view.setUint8(offset+i,text.charCodeAt(i))};write(0,'RIFF');view.setUint32(4,36+frames*4,true);write(8,'WAVE');write(12,'fmt ');view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,2,true);view.setUint32(24,audioState.context.sampleRate,true);view.setUint32(28,audioState.context.sampleRate*4,true);view.setUint16(32,4,true);view.setUint16(34,16,true);write(36,'data');view.setUint32(40,frames*4,true);let offset=44,index=0;for(let chunk=0;chunk<audioState.recorded[0].length;chunk++){const left=audioState.recorded[0][chunk],right=audioState.recorded[1][chunk];for(let i=0;i<left.length&&index<frames;i++,index++){for(const sample of [left[i],right[i]]){const clipped=Math.max(-1,Math.min(1,sample));view.setInt16(offset,clipped<0?clipped*32768:clipped*32767,true);offset+=2}}}const url=URL.createObjectURL(new Blob([buffer],{type:'audio/wav'})),link=document.createElement('a');link.href=url;link.download=`granular-orbit-${new Date().toISOString().replace(/[:.]/g,'-')}.wav`;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}

buildControls();applyPreset('mudpie');undoState.stack=[];undoState.pending=null;wireUndo();
$('#load').onclick=()=>$('#file').click();$('#file').onchange=e=>loadFile(e.target.files[0]);$('#play').onclick=toggle;$('#position').oninput=updateReadout;$('#output').oninput=e=>{ensureAudio();audioState.master.gain.setTargetAtTime(+e.target.value/100,audioState.context.currentTime,.03)};document.querySelectorAll('[data-preset]').forEach(b=>b.onclick=()=>applyPreset(b.dataset.preset));$('#randomize').onclick=mutate;
$('#waveform').onpointerdown=beginUndoable;
$('#waveform').onpointerup=()=>pushUndo();
$('#waveform').onpointermove=e=>{if(!(e.buttons&1))return;beginUndoable();const r=e.currentTarget.getBoundingClientRect(),x=(e.clientX-r.left)/r.width;if(e.shiftKey){$('#finePosition').value=Math.max(-2000,Math.min(2000,(x-.5)*4000));$('#finePositionOut').value=format(value('finePosition'),'ms')}else{$('#position').value=Math.max(0,Math.min(1000,x*1000));$('#pitch').value=Math.round(Math.max(-24,Math.min(24,(1-(e.clientY-r.top)/r.height)*48-24)));$('#pitchOut').value=format(value('pitch'),'st')}updateReadout()};
$('#waveform').onwheel=e=>{e.preventDefault();beginUndoable();$('#density').value=Math.max(1,Math.min(96,value('density')-Math.sign(e.deltaY)*2));$('#densityOut').value=format(value('density'),'/s');pushUndo()};
$('#record').onclick=toggleRecording;
$('#quantize').onclick=()=>{beginUndoable();harmony.enabled=!harmony.enabled;$('#quantize').textContent=harmony.enabled?'QUANTIZE ON':'QUANTIZE OFF';$('#quantize').classList.toggle('on',harmony.enabled);pushUndo()};
$('#detectBpm').onclick=()=>{beginUndoable();detectBpm();pushUndo()};$('#loopRecord').onclick=()=>looper.state==='recording'?finishLoopRecord():startLoopRecord(false);$('#loopOverdub').onclick=()=>startLoopRecord(true);$('#loopClear').onclick=()=>{beginUndoable();clearLoop();pushUndo()};
for(const name of ['dragenter','dragover'])$('#dropZone').addEventListener(name,e=>{e.preventDefault();$('#dropZone').classList.add('drag')});$('#dropZone').ondragleave=()=>$('#dropZone').classList.remove('drag');$('#dropZone').ondrop=e=>{e.preventDefault();$('#dropZone').classList.remove('drag');loadFile(e.dataTransfer.files[0])};drawScene();
