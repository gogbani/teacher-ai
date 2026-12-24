import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import katex from 'katex';
import { readFileSync } from 'node:fs';

const js = file => readFileSync('site/js/'+file+'.js','utf8');
class Element {
  constructor(tag) {
    this.tag=tag;this.attrs={};this.children=[];this.classList={add(){}};
    this.dataset={};this.style={};
  }
  setAttribute(key,value){this.attrs[key]=String(value);}
  appendChild(el){this.children.push(el);el.parentNode=this;return el;}
  all(){return [this,...this.children.flatMap(e=>e.all())];}
}
const document={documentElement:{dir:'rtl'},createElement:tag=>new Element(tag),createElementNS:(_,tag)=>new Element(tag)};
const ink={window:{},document};
vm.runInNewContext(js('whiteboard-ink-v1').replace('window.LysnaInk = {','window.LysnaInk = { renderDiagram, appendMath,'),ink);
const draw = d=>ink.window.LysnaInk.renderDiagram(d,v=>String(v??''),true,{}).all();
const labels = nodes=>nodes.filter(n=>n.tag==='text').map(n=>n.textContent);
test('negative x samples on Cartesian axes are distinct from complex numbers',()=>{
  const nodes=draw({kind:'graph',title:'المستوى الإقليدي',xValues:[-2,0,2],values:[4,0,4]});
  const curve=nodes.find(n=>n.tag==='path' && n.attrs.class.includes('ink-blue'));
  assert.ok(Number(/^M([\d.]+)/.exec(curve.attrs.d)[1])<180);
  assert.match(curve.attrs.d,/L180 145/);
  assert.ok(labels(nodes).includes('x'));
  assert.ok(labels(draw({kind:'complex_plane',values:[-3,4]})).includes('Re'));
});
test('invalid graph cannot silently use sample indices',()=>{
  assert.ok(!draw({kind:'graph',xValues:[0,1],values:[1]}).some(n=>n.tag==='svg'));
});
test('vector, bond, projected solid and unsupported molecule',()=>{
  assert.ok(labels(draw({kind:'vector',values:[-2,1,3,-4]})).includes('(-2, 1) → (3, -4)'));
  assert.equal(draw({kind:'molecule',labels:['CO2']}).filter(n=>n.tag==='path').length,4);
  assert.equal(draw({kind:'cuboid',values:[3,4,2]}).filter(n=>n.tag==='path').length,12);
  assert.ok(!draw({kind:'molecule',labels:['C6H6']}).some(n=>n.tag==='svg'));
});
test('audio preload is consumed once and stop cancels stale audio',async()=>{
  const events=[],pending=[];
  class Audio {
    play(){events.push(this);this.onplaying();}
    pause(){}
  }
  const context={window:{},Audio,AbortController,URL:{createObjectURL(){return 'blob:test';},revokeObjectURL(){}},
    fetch:async(_,opts)=>{pending.push(opts);return new Response('audio');}};
  vm.runInNewContext(js('tts-gemini-v1'),context);
  const player=context.window.LysnaGeminiTts;
  const tick=()=>new Promise(resolve=>setImmediate(resolve));
  player.speak('eins',{lang:'de',preload:'zwei'});
  await tick();assert.equal(pending.length,2);events[0].onended();
  player.speak('zwei',{lang:'de',preload:'drei'});
  await tick();assert.equal(pending.length,3);
  assert.equal(JSON.parse(pending[2].body).lang,'de');
  player.stop();assert.equal(pending[2].signal.aborted,true);assert.equal(pending[1].signal.aborted,true);
});
test('UTF-8 SSE split inside a character displays only the approved reply',async()=>{
  const wire=new TextEncoder().encode('event: status\ndata: {"phase":"generating"}\n\nevent: reply\ndata: {"text":"أهلاً"}\n\nevent: done\ndata: {"ok":true,"reply":"أهلاً"}\n\n');
  const ctx={window:{},TextDecoder,fetch:async()=>new Response(new ReadableStream({start(c){
    for (const byte of wire) c.enqueue(Uint8Array.of(byte));c.close();
  }}),{headers:{'content-type':'text/event-stream'}})};
  vm.runInNewContext(js('api-client-v2'),ctx);
  const received=[];
  const result=await ctx.window.LysnaApi.sendChat({},undefined,{onReply:e=>received.push(e.text)});
  assert.deepEqual(received,['أهلاً']);assert.equal(result.data.reply,'أهلاً');
});
test('practice gives two hints locally, then grades each submitted line',async()=>{
  const board=js('chat-settings-board-v7'),calls=[];
  const context={AbortController,sessionState:{subjectPath:'book',lessonIndex:4},narrationCopy:a=>a,lang:()=> 'ar',
    window:{LysnaApi:{practice:async data=>{
      calls.push(data);
      return {ok:true,data:{ok:true,source:{lessonPageName:'الجمع'},lessonIndex:4,
        reviewQueue:[3,2],problems:[{problem:'2+2',hint:'أ',secondHint:'ب'}],feedback:'صحيح',steps:[{status:'correct',feedback:'جيد'}],score:100}};
    }}}};
  vm.runInNewContext(board.slice(board.indexOf('  var drill ='),board.indexOf('  function dispatchAiChat(')),context);
  const send=message=>context.runDrill({...context.sessionState,message,lang:'ar'});
  assert.match((await send('اختبرني')).data.reply,/2\+2/);
  assert.equal((await send('تلميح')).data.reply,'أ');assert.equal((await send('تلميح')).data.reply,'ب');
  assert.equal(calls.length,1);
  assert.match((await send('2+2\n4')).data.reply,/100\/100/);
  assert.equal(calls[1].studentSteps.length,2);assert.equal(calls[1].expectedAnswer,undefined);
  await send('مراجعة تراكمية');assert.equal(calls[2].cumulative,true);
  await send('التالي');assert.equal(calls[3].lessonIndex,3);
  await send('التالي');assert.equal(calls[4].lessonIndex,2);
});

test('the board passes nested roots, Arabic digits and fractions to the actual KaTeX parser',()=>{
  const results=[];
  ink.window.katex={render(tex,_el,opts){results.push(katex.renderToString(tex,opts));}};
  for (const formula of ['SQRT(١٦)','\\frac{1}{\\sqrt{x^2+1}}','$cbrt(8)+sqrt(4)$','1/2','√(sqrt(16))']) {
    ink.window.LysnaInk.appendMath(new Element('p'),formula);
  }
  assert.equal(results.length,5);
  for (const i of [0,1,2,4]) assert.match(results[i],/<msqrt>/);
  for (const i of [1,3]) assert.match(results[i],/<mfrac>/);
  assert.match(results[4],/\\sqrt\{\\sqrt\{16\}\}/);
  const html=readFileSync('site/chat.html','utf8');
  assert.ok(html.includes('vendor/katex/katex.min.css'));
  assert.ok(html.indexOf('vendor/katex/katex.min.js')>=0 && html.indexOf('vendor/katex/katex.min.js')<html.indexOf('js/whiteboard-ink-v1.js'));
});

test('molecule renderers draw the right number of schematic bonds',()=>{
  for(const [formula,n] of [['N2',3],['HCl',1],['NH3',3],['CH4',4]]){
    assert.equal(draw({kind:'molecule',labels:[formula]}).filter(node=>node.tag==='path').length,n);
  }
});

test('refresh restores only this pupil’s pending exercise, including used hints and review queue',()=>{
  const board=js('chat-settings-board-v7'),store=new Map(),seen=[];
  const context={accountState:{id:'a'},sessionLoadRequest:0,sel:null,tutorMode:0,
    sessionState:{sessionId:'s',subjectPath:'book',lessonIndex:4,lessonTopic:'الجمع'},
    showChat(){},showLessonZoneChip(){},addMsg:(_,t)=>seen.push(t),
    window:{sessionStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)}}};
  vm.runInNewContext(board.slice(board.indexOf('  var drill ='),board.indexOf('  function dispatchAiChat(')),context);
  context.drill={zone:context.drillZone(),lesson:4,hints:1,problem:{exerciseId:'ex1',problem:'2+2'}};
  context.reviewQueue=[3];context.storeExercise();
  context.sessionState={};context.drill=null;context.reviewQueue=[];
  context.accountState.id='b';context.resumeExercise();assert.equal(context.drill,null);
  context.accountState.id='a';context.resumeExercise();
  assert.deepEqual(seen,['2+2']);assert.equal(context.drill.hints,1);assert.equal(context.reviewQueue[0],3);
  assert.equal(context.tutorMode,2);context.resetDrill();assert.equal(store.size,0);
});

test('unavailable narration requests the fallback once, without starting another preload',async()=>{
  let failed=0,requests=0;
  const ctx={window:{},AbortController,fetch:async()=>{requests++;return new Response(null,{status:403});}};
  vm.runInNewContext(js('tts-gemini-v1'),ctx);
  ctx.window.LysnaGeminiTts.speak('مرحبا',{preload:'ثانيا',onerror(){failed++}});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(failed,1);assert.equal(requests,1);
});

test('slow Gemini TTS replies are not aborted by the old short timer',()=>{
  let abortMs=0;
  const ctx={window:{setTimeout(fn,ms){abortMs=ms;return 1;},clearTimeout(){}},AbortController,fetch:()=>new Promise(()=>{})};
  vm.runInNewContext(js('tts-gemini-v1'),ctx);
  ctx.window.LysnaGeminiTts.speak('مرحبا');
  assert.ok(abortMs>=26000,String(abortMs));
});
test('board narration waits for the slow TTS reply before falling back to browser speech',()=>{
  const board=js('chat-settings-board-v7');
  const idx=board.indexOf("if (narrationAudioToken === ttsToken && narrationState === 'starting')");
  assert.ok(idx>0);
  assert.match(board.slice(idx,idx+400),/\}, 30000\);/);
});

function streamApi(wire,keepOpen=false){
  const ctx={window:{setTimeout,clearTimeout},TextDecoder,AbortController,fetch:async(_,opts)=>new Response(
    new ReadableStream({start(c){
      c.enqueue(new TextEncoder().encode(wire));
      if(!keepOpen)c.close();
      else opts.signal.addEventListener('abort',()=>c.error(Error('aborted')));
    }}),{headers:{'content-type':'text/event-stream'}})};
  vm.runInNewContext(js('api-client-v2'),ctx);
  return ctx.window.LysnaApi;
}
test('a terminal SSE event settles immediately on an open CRLF connection',{timeout:1500},async()=>{
  const wire='event: done\r\ndata: {"ok":true,"reply":"تم"}\r\n\r\n';
  const response=await streamApi(wire,true).startLesson({});
  assert.equal(response.data.reply,'تم');
  const err=await streamApi('event: error\ndata: {"quota":true}\n\n',true).sendChat({});
  assert.equal(err.ok,false); assert.equal(err.data.quota,true);
});
test('a broken connection retains only verified text and never replays a cancelled request',async()=>{
  const draft='event: meta\ndata: {"sessionId":"abc"}\n\nevent: delta\ndata: {"text":"draft"}\n\n';
  assert.equal((await streamApi(draft).sendChat({})).ok,false);
  const wire=draft+'event: reply\ndata: {"text":"verified"}\n\n';
  const result=await streamApi(wire).sendChat({});
  assert.equal(result.data.partial,true);assert.equal(result.data.reply,'verified');assert.equal(result.data.sessionId,'abc');
  const controller=new AbortController();
  const cancelled=await streamApi(wire,true).sendChat({},controller.signal,{onReply:()=>controller.abort()});
  assert.equal(cancelled.ok,false);
});
test('tap to resume, volume, pause and replay use the same audio download until cleared',async()=>{
  let current,downloads=0,plays=0,blocked=0;
  class Audio{
    constructor(){current=this;}
    play(){
      if(++plays===1)return Promise.reject({name:'NotAllowedError'});
      this.onplaying();
    }
    pause(){}
  }
  const ctx={window:{},Audio,AbortController,URL:{createObjectURL:()=> 'blob:test',revokeObjectURL(){}},
    fetch:async()=>{downloads++;return new Response('fixture');}};
  const tick=()=>new Promise(r=>setImmediate(r));
  vm.runInNewContext(js('tts-gemini-v1'),ctx);
  const player=ctx.window.LysnaGeminiTts;
  player.speak('hello',{onblocked(){blocked++;}});await tick();
  assert.equal(blocked,1);assert.ok(player.resume());assert.ok(player.pause());
  player.adjust(.35,1.15);assert.equal(current.volume,.35);assert.equal(current.playbackRate,1.15);
  assert.ok(player.resume());current.onended();player.speak('hello');await tick();assert.equal(downloads,1);
  player.clear();player.speak('hello');await tick();assert.equal(downloads,2);
});

test('pausing during an in-flight clip keeps its download for resume',async()=>{
  let resolveAudio,downloads=0,plays=0;
  const ctx={window:{},Audio:class{play(){plays++;}pause(){}},AbortController,
    URL:{createObjectURL:()=> 'blob:test',revokeObjectURL(){}},
    fetch:async()=>{downloads++;return new Promise(resolve=>{resolveAudio=resolve;});}};
  vm.runInNewContext(js('tts-gemini-v1'),ctx);
  const player=ctx.window.LysnaGeminiTts;
  player.speak('hello');assert.ok(player.pause());resolveAudio(new Response('fixture'));
  await new Promise(r=>setImmediate(r));assert.equal(plays,0);assert.ok(player.resume());
  assert.equal(plays,1);assert.equal(downloads,1);
});

test('catalog loads on demand, keeps the two sixth branches distinct and permits retry',async()=>{
  const classes=[{id:'high-6-lit',className:'السادس أدبي'},{id:'high-6-sci',className:'السادس علمي'}];
  const path='الإعدادية/السادس أدبي/التاريخ';
  const tree={locked:{stage:'الإعدادية',className:classes[0].className},
    stages:[{stage:'الإعدادية',classes:[{...classes[1],subjects:[{subject:'الفيزياء'}]},
      {...classes[0],subjects:[{subject:'التاريخ'}]}]}]};
  const requests=[],responses=[null,{classes},tree,null,{subjectPath:path,lessons:[{index:40003}]}];
  const ctx={window:{},setTimeout,clearTimeout,AbortController,fetch:async url=>{
    requests.push(url);const data=responses.shift();return {ok:!!data,json:async()=>({ok:true,...data})};
  }};
  vm.runInNewContext(js('lessons'),ctx);
  const client=ctx.window.LysnaLessons;
  assert.equal(requests.length,0);
  assert.equal((await client.loadClasses()).length,0);
  await Promise.all([client.loadClasses(),client.loadClasses()]);
  assert.equal(requests.length,2);
  assert.equal(client.gradeById('high-6'),undefined);
  assert.equal(client.gradeById('high-6-lit').className,'السادس أدبي');
  assert.equal(client.gradeById('high-6-sci').className,'السادس علمي');
  const result=await client.loadCurriculum();
  assert.equal(result.stages[0].classes.length,1);
  assert.equal(result.stages[0].classes[0].subjects[0].subject,'التاريخ');
  assert.equal(await client.loadSubject(path),null);
  assert.equal((await client.loadSubject(path)).lessons[0].index,40003);
  assert.ok(requests.every(url=>url.startsWith('/api/curriculum')));
});
