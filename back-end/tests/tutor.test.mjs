import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const bundle = await build({stdin:{contents:[
  "export {default as app,playableWav} from './src/index.ts'",
  ...['teacherGuide','pdfPages','editions','promptOptimizer','quality','science','learning','hybrid','db','curriculum','lessonSources','gemini','sessionAuth','aiCache','vectorize','rateLimit']
    .map(service=>"export * from './src/services/"+service+".ts'")
].join('\n'),resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',write:false});
const api = await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
const quote='يكون الجمع بضم مجموعتين';
const policy={passages:[quote],kind:'tutor',review:true,finalRequired:true,page:8};
const valid = {title:'الجمع',reply:'الناتج أربعة',blocks:[{type:'formula',formula:'2+2=4',speech:'نجمع العددين',isFinal:true}],steps:['نحسب المجموع'],sourceQuote:quote};
const grade = {isCorrect:false,score:20,errorType:'arithmetic',feedback:'راجع الجمع',steps:[{status:'wrong',feedback:'خطأ في الجمع',fix:'2+2=4'}],correctAnswer:'4',sourceQuote:quote};
const answer=(value,finishReason='STOP')=>({content:JSON.stringify(value),promptTokens:12,completionTokens:5,finishReason,model:'test',latencyMs:10});
const request={systemPrompt:'teacher',userTextPrompt:'احسب',maxTokens:2000};
for(const [expression,issue] of [
  ['١+٢×٣=٧',undefined],['-2^2=-4',undefined],['(2+3)*4=15','arithmetic'],
  ['1/0=0','arithmetic'],['2+2=4=7','arithmetic'],['\\frac{1}{2}=0.5',undefined],
  ['90 km/h = 25 m/s',undefined],['1000 g=2 kg','unit conversion'],['1 m = 1 s','unit dimension'],
  ['2H₂ + O₂ → 2H₂O',undefined],['H2 + O2 -> H2O','atom balance'],['x+2=5',undefined]
]) test('check '+expression,()=>assert.equal(api.formulaIssue(expression),issue));
test('understanding separates confusion and complexity',()=>{
  assert.equal(api.understand('ما افتهمت','quick').confused,true);
  assert.equal(api.understand('شنو الجذر؟','quick').difficult,false);
  assert.equal(api.understand('أثبت أن','quick').intent,'proof');
  assert.equal(api.routeModelsForQuestion({GEMINI_MODEL:'a',GEMINI_FALLBACK_MODELS:'b'},{difficult:true,question:'x'})[0],'b');
});
test('source and completion gate',()=>{
  for (const patch of [{sourceQuote:'عبارة من كتاب آخر'},{blocks:[]},{reply:'صفحة ٩'},{reply:'جواب غير مكتمل…'},{steps:[]},
    {blocks:[{type:'diagram',isFinal:true,speech:'دالة',diagram:{kind:'graph',xValues:[0,1],values:[3]}}]}])
    assert.ok(api.validate(JSON.stringify({...valid,...patch}),policy));
  assert.equal(api.validate(JSON.stringify(valid),policy),undefined);
  assert.ok(api.validate('{"title":"partial"',policy));
});
test('grading rejects string booleans and missing steps',()=>{
  const check={...policy,kind:'check',steps:1};
  assert.ok(api.validate(JSON.stringify({...grade,isCorrect:'false'}),check));
  assert.ok(api.validate(JSON.stringify(grade),{...check,steps:2}));
  assert.equal(api.validate(JSON.stringify(grade),check),undefined);
});
test('max tokens regenerates once, charges all calls, reviews only a complete draft',async()=>{
  const results=[answer(valid,'MAX_TOKENS'),answer(valid),answer({valid:true})];
  const got=await api.verifiedCompletion({},request,policy,async()=>results.shift());
  assert.equal(got.repaired,true);
  assert.equal(got.promptTokens+got.completionTokens,51);
  assert.equal(results.length,0);
});
test('a rejected solution requires a second positive verdict',async()=>{
  const results=[answer(valid),answer({valid:false,issue:'math'}),answer(valid),answer({valid:true})];
  const got=await api.verifiedCompletion({},request,policy,async()=>results.shift());
  assert.equal(got.repaired,true);
  assert.equal(results.length,0);
});
test('never retry content blocks or accept two bad drafts',async()=>{
  for(const [stop,count] of [['SAFETY',1],['INTERRUPTED',2],['STOP',2]]) {
    let calls=0;
    await assert.rejects(api.verifiedCompletion({},request,policy,async()=>{calls++;return answer({},stop);}),api.QualityError);
    assert.equal(calls,count);
  }
});
test('spaced review and readiness use evidence only',()=>{
  const row={lesson_index:4,is_correct:1,score:95,error_type:'none',created_at:'2026-01-01T00:00:00Z'};
  assert.equal(api.planFor([],4,[4]).mastery,null);
  const plan=api.planFor([row,row,row],4,[4,5],Date.parse('2026-01-02'));
  assert.equal(plan.ready,true); assert.equal(plan.nextLesson,5);
  const due=api.planFor([{...row,is_correct:0,score:20,error_type:'unit'}],4,[4,5],Date.parse('2026-01-04'));
  assert.deepEqual(due.review,[4]); assert.equal(due.difficulty,'guided');assert.deepEqual(due.mistakes,['unit']);
});
test('locked lesson beyond row 200, title and OCR alone are insufficient',async()=>{
  const catalog=Array.from({length:215},(_,i)=>({index:i+1,lessonPageName:'موضوع '+(i+1)}));
  catalog[213].imagePath='imgs/p.png';
  const b={entry:{r2Key:'a/',subjectPath:'x'},pack:{lessonCatalog:catalog},markdownChunks:[{index:1,title:'موضوع 1',body:quote}]};
  const e=api.buildRerankedEvidence({bundle:b,query:'موضوع',lessonIndex:214});
  assert.equal(e.length,1);assert.equal(e[0].kind,'csv');assert.equal(api.evidenceConfidence(e),'weak');
  assert.equal(api.substantive('تعذر استخراج نص واضح'),false);
  assert.equal((await api.lessonSources({LESSONS_BUCKET:{get:async()=>null}},b,catalog[213],e,true,String)).available,false);
});
test('cache keys separate accounts and reasoning levels',async()=>{
  const a=await api.buildAiCacheKey({},request,'1');
  assert.notEqual(a,await api.buildAiCacheKey({},request,'2'));
  assert.notEqual(a,await api.buildAiCacheKey({},{...request,reasoning:'HIGH'},'1'));
});

test('real Worker routes, in-memory SQLite and simulated R2, KV and Gemini streams',async t=>{
  // node:sqlite ships with recent Node 22+ builds. Older build images still run the pure tests.
  const sqlite=await import('node:sqlite').catch(()=>null);
  if(!sqlite) return t.skip('node:sqlite unavailable');
  const db=new sqlite.DatabaseSync(':memory:');
  t.after(()=>db.close());
  let schemaBatches=0;
  const DB={prepare(sql){
    let params=[];
    return {bind(...xs){params=xs;return this;},async all(){return {results:db.prepare(sql).all(...params)};},
      async first(){return db.prepare(sql).get(...params)??null;},async run(){return {meta:db.prepare(sql).run(...params)};}};
  },async batch(statements){
    schemaBatches++;
    const out=[];
    for(const statement of statements) out.push(await statement.all());
    return out;
  }};
  const {readFileSync}=await import('node:fs');
  db.exec(readFileSync('migrations/0010_school_catalog.sql','utf8'));
  db.exec(readFileSync('migrations/0011_teacher_guides.sql','utf8'));
  db.exec(`
    INSERT INTO school_classes VALUES ('primary-1','primary','الابتدائية','الصف الأول','الأول الابتدائي','Primary 1','Grundschule 1',1),
      ('high-6-sci','high','الإعدادية','السادس علمي','السادس العلمي','Scientific','Naturwissenschaften',2),
      ('high-6-lit','high','الإعدادية','السادس أدبي','السادس الأدبي','Literary','Literatur',3);
    INSERT INTO school_subjects VALUES (1,'primary-1','رياضيات'),(2,'high-6-sci','الفيزياء'),(3,'high-6-lit','الأدب');
    INSERT INTO school_books VALUES (1,1,'رياضيات','private/book.pdf','v1',10,1),
      (2,2,'الفيزياء','private/physics.pdf','v1',10,1),(3,3,'الأدب','private/arts.pdf','v1',10,1);
    INSERT INTO school_class_guides VALUES ('primary-1','{"style":"PRIMARY_STYLE","check":"CHECK_FIRST"}');
    INSERT INTO school_book_guides VALUES (1,'v1','{"locate":"BOOK_RULE","explain":"EXPLAIN","verify":"VERIFY","exercise":"ASK"}');
    INSERT INTO school_lessons VALUES (1,8,9,'الدرس الأول','index'),(1,10,10,'الدرس الثاني','manual'),
      (2,9,9,'صفحة 9','page'),(3,7,7,'النثر','printed');
  `);
  const {PDFDocument}=await import('pdf-lib');
  const pdf=await PDFDocument.create();
  for(let i=0;i<10;i++)pdf.addPage();
  const bytes=await pdf.save();
  const subjectPath='الابتدائية/الصف الأول/رياضيات';
  const kv=new Map();
  let embeddings=0,reads=0;
  const env={DB,VECTORIZE:{},AI:{run(){embeddings++;throw Error('unnecessary remote query');}},GEMINI_API_KEY:'test-only',
    AI_CACHE:{get:async(k,mode)=>mode==='arrayBuffer'?kv.get(k)?.buffer:kv.has(k)?JSON.parse(kv.get(k)):null,put:async(k,v)=>kv.set(k,v)},
    LESSONS_BUCKET:{get:async(key,opts)=>{
      reads++;
      assert.equal(key,'private/book.pdf');
      assert.equal(opts.onlyIf.etagMatches,'v1');
      const partial=opts.range?.get('range')==='bytes=0-3';
      return {size:bytes.length,etag:'v1',range:partial?{offset:0,length:4}:undefined,
        body:new Blob([partial?bytes.slice(0,4):bytes]).stream()};
    }}};
  await api.ensureSchema(DB);
  db.prepare("INSERT INTO accounts(id,email,level,locked_stage,locked_class,locked_at) VALUES (?,?,?,?,?,?)")
    .run('1','pupil@example.invalid','school','الابتدائية','الصف الأول','2026-01-01');
  const cookie=(await api.issueSessionCookie(env,'1')).split(';')[0];
  const post=(path,body)=>api.app.fetch(new Request('https://example.invalid/api/'+path,{method:'POST',headers:{cookie,'content-type':'application/json'},
    body:JSON.stringify({lang:'ar',lessonIndex:10008,subjectPath,...body})}),env,{waitUntil(){}});
  const get=(path,headers={},who=cookie)=>api.app.fetch(new Request('https://example.invalid/api/'+path,
    {headers:{cookie:who,...headers}}),env,{waitUntil(){}});
  const classes=await (await get('curriculum/classes',{},'')).json();
  assert.deepEqual(classes.classes.map(c=>c.id),['primary-1','high-6-sci','high-6-lit']);
  for(const [id,name,sub] of [['high-6-sci','السادس علمي','الفيزياء'],['high-6-lit','السادس أدبي','الأدب']]){
    db.prepare("INSERT INTO accounts(id,email,email_verified) VALUES (?,?,1)").run(id,id+'@example.invalid');
    const branch=(await api.issueSessionCookie(env,id)).split(';')[0];
    const onboard=await api.app.fetch(new Request('https://example.invalid/api/onboarding/curriculum',
      {method:'POST',headers:{cookie:branch,'content-type':'application/json'},body:JSON.stringify({level:'school',classId:id})}),env,{waitUntil(){}});
    assert.equal(onboard.status,200);
    const tree=await (await get('curriculum',{},branch)).json();
    assert.equal(tree.locked.className,name);
    assert.deepEqual(tree.stages[0].classes[0].subjects.map(s=>s.subject),[sub]);
  }
  const detail=await (await get('curriculum/subject?path='+encodeURIComponent(subjectPath))).json();
  assert.equal(detail.lessons[0].pdfUrl,'/api/books/1/pdf');
  assert.doesNotMatch(JSON.stringify(detail),/PRIMARY_STYLE|BOOK_RULE|private|pdfKey|storage_key|etag|r2Key/);
  assert.equal((await get('books/2/pdf')).status,404);
  assert.equal((await get('r2/pdf?key=ignored')).status,404);
  assert.equal(reads,0);
  const peek=await get('books/1/pdf',{range:'bytes=0-3'});
  assert.equal(peek.status,206);
  assert.equal(await peek.text(),'%PDF');
  assert.match(peek.headers.get('cache-control'),/no-store/);
  // A cached clip does not spend a slot or require a provider call.
  const readKv=env.AI_CACHE.get;
  env.AI_CACHE.get=async (key,mode)=>mode==='arrayBuffer' && key.startsWith('tts:v4:')?new ArrayBuffer(64):null;
  const replay=await post('tts',{text:'الجمع'});
  env.AI_CACHE.get=readKv;
  assert.equal(replay.headers.get('x-tts-cache'),'hit');
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM auth_throttle WHERE key IN ('tts:min:1','ai:day:1')").get().n,0);
  for(let i=0;i<12;i++)assert.equal((await api.reserveAiQuota(DB,'speech-test',{narration:true})).allowed,true);
  assert.equal((await api.reserveAiQuota(DB,'speech-test',{narration:true})).allowed,false);
  assert.equal((await api.reserveAiQuota(DB,'speech-test')).allowed,true);
  assert.equal(db.prepare("SELECT failures FROM auth_throttle WHERE key='ai:day:speech-test'").get().failures,13);
  const results=[answer({...valid,reply:'BAD DRAFT',blocks:[{...valid.blocks[0],formula:'2+2=5'}]}),answer(valid),answer({valid:true})];
  const sent=[];
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    sent.push(opts.body);
    const out=results.shift();
    if(!out) throw Error('Unexpected network call');
    const event={candidates:[{content:{parts:[{text:out.content}]},finishReason:out.finishReason}],usageMetadata:{promptTokenCount:12,totalTokenCount:17}};
    return new Response('data: '+JSON.stringify(event)+'\n\n',{headers:{'content-type':'text/event-stream'}});
  });
  assert.equal((await post('chat',{message:'سؤال',lessonIndex:80})).status,400);
  const turn=await post('chat',{message:'احسب 2+2',stream:true});
  const stream=await turn.text();
  assert.match(stream,/event: done/); assert.doesNotMatch(stream,/BAD DRAFT|event: delta/);
  assert.ok([...kv.values()].every(v=>!String(v).includes('BAD DRAFT')));
  assert.doesNotMatch(stream,/private\/|pdfKey|storage_key/);
  assert.ok(sent[0].includes('application/pdf'));
  assert.match(sent[0],/PRIMARY_STYLE/);
  assert.match(sent[0],/BOOK_RULE/);
  const done=JSON.parse(stream.split('event: done\ndata: ')[1].split('\n')[0]);
  assert.deepEqual(done.source.matchedLessons[0].sourcePages,[8,9]);
  assert.equal(done.source.matchedLessons[0].sourcePdfPage,undefined);
  assert.equal(done.usage.promptTokens,36);
  assert.equal(done.timing.vectorize,0);
  assert.equal(embeddings,0);
  assert.equal(schemaBatches,1);
  assert.ok(done.timing.verified_ms<=done.timing.total);
  assert.ok(stream.indexOf('event: reply')<stream.indexOf('event: done'));
  const generation={sourceQuote:quote,problems:[{problem:'2+2',hint:'ضم المجموعتين',secondHint:'استخدم أصابعك',answer:'4'}]};
  results.push(answer(generation),answer({valid:true}));
  const generated=await (await post('practice',{action:'generate',count:1})).json();
  assert.match(sent[3],/BOOK_RULE/);
  assert.equal(generated.ok,true);assert.equal(generated.problems[0].answer,undefined);
  const check={action:'check',exerciseId:generated.problems[0].exerciseId,question:'2+2',studentAnswer:'5',expectedAnswer:'CLIENT_KEY'};
  assert.ok(check.exerciseId);
  assert.equal((await post('practice',{...check,exerciseId:undefined})).status,409);
  assert.equal((await post('practice',{...check,exerciseId:'stale'})).status,409);
  assert.equal((await post('practice',{...check,question:'2+7'})).status,409);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM practice_attempts').get().n,0);
  results.push(answer(grade),answer({valid:true}));
  const graded=await (await post('practice',check)).json();
  assert.equal(graded.isCorrect,false);assert.equal(graded.learning.mastery,20);
  assert.equal(db.prepare('SELECT expected_answer FROM practice_attempts').get().expected_answer,'4');
  assert.ok(sent.every(s=>!s.includes('CLIENT_KEY')));
  assert.equal((await api.learningPlan(DB,'different',subjectPath,1,[1,2])).samples,0);
  assert.equal((await api.learningPlan(DB,'different',subjectPath,1,[1,2])).mastery,null);
  assert.equal((await post('practice',{...check,subjectPath:'other'})).status,400);
  results.push(answer(grade),answer({valid:true}));
  const repeated=await (await post('practice',check)).json();
  assert.equal(repeated.learning.samples,1);
  const again=await (await post('practice',check)).json();
  assert.equal(again.learning.samples,1);
  assert.equal(sent.length,9);
  assert.equal(results.length,0);
  const unavailable=await (await post('chat',{message:'وضح خطوة الجمع',stream:true})).text();
  assert.match(unavailable,/event: error/);
  assert.match(unavailable,/تعذّر الاتصال بخدمة المدرّس/);
  assert.doesNotMatch(unavailable,/حدّد خطوة واحدة|event: reply|event: done/);
});

test('CSV chapter metadata and explicit page markers stay aligned', async()=>{
  const src={
    'book.md':'## الفصل الأول: الجمع\nنستعمل الجمع لمجموعتين\n===== صفحة PDF 007 | موضوع =====\nالعدد سبعة من الدرس الأول\n===== صفحة PDF 008 | موضوع =====\nدليل درس مختلف',
    'book.csv':'رقم,الصفحة,الموضوع,الصورة_المستخرجة,الفصل\n1,7,تدريبات,,الجمع\n2,8,الطرح,,الطرح'
  };
  const bundle=await api.loadSubjectBundle({LESSONS_BUCKET:{get:async k=>({text:async()=>src[k.split('/').pop()]})}},
    {subjectPath:'synthetic/grade/book',r2Key:'grade/book/',markdownFiles:['book.md'],csvFiles:['book.csv']});
  const items=api.buildRerankedEvidence({query:'تدريبات العدد',bundle,lessonIndex:1});
  assert.equal(items.find(i=>i.kind==='lesson').page,7);
  assert.ok(items.some(i=>i.kind==='chapter' && !i.page));
  assert.ok(!items.some(i=>i.text.includes('مختلف')));
});
test('extract only selected PDF pages, preserve order and reject invalid pages',async()=>{
  const {PDFDocument}=await import('pdf-lib');
  const pdf=await PDFDocument.create();
  for(let i=0;i<6;i++) pdf.addPage([300+i,500]);
  const original=await pdf.save({useObjectStreams:false});
  const selected=await api.extractPages(original,[5,2,5],100000);
  const doc=await PDFDocument.load(selected.bytes);
  assert.deepEqual(doc.getPages().map(p=>p.getWidth()),[304,301]);
  assert.equal(await api.extractPages(original,[0],100000),undefined);
  assert.equal(await api.extractPages(original,[8],100000),undefined);
  assert.equal(await api.extractPages(original,[3],1),undefined);
});
test('page cache is scoped to the current R2 object version',async()=>{
  const {PDFDocument}=await import('pdf-lib');
  const pdf=await PDFDocument.create();
  for(let i=0;i<40;i++) pdf.addPage();
  const raw=await pdf.save({useObjectStreams:false});
  const cache=new Map();let reads=0;
  const info={size:raw.byteLength,etag:'one'};
  const env={LESSONS_BUCKET:{head:async()=>info,get:async()=>{reads++;return {...info,body:new Blob([raw]).stream()};}},
    AI_CACHE:{get:async k=>cache.get(k),put:async(k,v)=>cache.set(k,v.buffer)}};
  const result=await api.readBookPages(env,'book',[3],2200);
  assert.deepEqual(result.pages,[3]);
  await api.readBookPages(env,'book',[3],2200);
  assert.equal(reads,1);
  info.etag='two';
  await api.readBookPages(env,'book',[3],2200);
  assert.equal(reads,2);
});

test('large tagged textbooks read selected page resources without loading all document objects',async()=>{
  const {PDFDocument,PDFNumber,StandardFonts}=await import('pdf-lib');
  const pdf=await PDFDocument.create();
  const font=await pdf.embedFont(StandardFonts.Helvetica);
  for(let i=0;i<16000;i++) pdf.context.register(PDFNumber.of(i));
  for(let i=0;i<4;i++) pdf.addPage([450+i,600]).drawText('Lesson '+i,{font});
  const input=await pdf.save();
  const part=await api.extractPages(input,[3,1],50000);
  const result=await PDFDocument.load(part.bytes);
  assert.deepEqual(result.getPages().map(p=>p.getWidth()),[452,450]);
  assert.ok(result.getPages().every(page=>page.node.Contents() && page.node.Resources()));
  assert.ok(part.bytes.length<input.length);
});

test('printed ministry contents replace the unrelated science files and recover three PDF-only books',async()=>{
  for(const book of api.editions) {
    const env={LESSONS_BUCKET:{get:async()=>{throw Error('old material must not be used')}}};
    const bundle=await api.loadSubjectBundle(env,{subjectPath:'test/manual/'+book.pdf,r2Key:'folder/book/',pdfFiles:[book.pdf],
      markdownFiles:['science.md'],csvFiles:['plants.csv']});
    const items=bundle.pack.lessonCatalog;
    assert.equal(items.length,book.titles.length);
    assert.deepEqual(items.map(x=>x.sourcePdfPage),book.starts);
    assert.ok(items.every(x=>x.sourcePages.length>0 && x.pdfKey.endsWith(book.pdf)));
    assert.ok(items.every(x=>!x.lessonPageName.includes('النبات')));
  }
  assert.equal(api.editions[0].starts[api.editions[0].titles.indexOf('مساحة المثلث')],170);
  assert.ok(api.retiredSource('كتب الخامس الابتدائي/الرياضيات/subjects_old.csv'));
  assert.equal(api.retiredSource('كتب الخامس الابتدائي/الرياضيات/lysna-v5-198.csv'),false);
});
test('two volumes with the same page and heading never share evidence and keep original IDs',async()=>{
  const files={};
  for(const i of [1,2]){
    files['book'+i+'.md']='### عنوان مشترك\nهذه معلومات تخص الجزء رقم '+i+' فقط';
    files['subjects_book'+i+'.csv']='رقم,الصفحة,الموضوع,الصورة\n1,5,عنوان مشترك,\n2,6,درس مختلف '+i+',';
  }
  const env={LESSONS_BUCKET:{get:async k=>({text:async()=>files[k.split('/').pop()]})}};
  const b=await api.loadSubjectBundle(env,{subjectPath:'test/books/multi',r2Key:'books/a/',markdownFiles:['book1.md','book2.md'],
    csvFiles:['subjects_book1.csv','subjects_book2.csv'],pdfFiles:['book1.pdf','book2.pdf']});
  assert.deepEqual(b.pack.lessonCatalog.map(l=>l.index),[1,2,4,3]);
  const l=b.pack.lessonCatalog[2], view=api.forLesson(b,l);
  const ev=api.buildRerankedEvidence({query:l.lessonPageName,lessonIndex:l.index,bundle:view});
  assert.equal(view.pdfKey,'books/a/book2.pdf');
  assert.ok(ev.some(e=>e.text.includes('رقم 2')));
  assert.ok(!ev.some(e=>e.text.includes('رقم 1')));
  assert.equal((await api.lessonSources(env,view,l,ev,false,String,'الصفحة ٩')).available,false);
});
test('biology keeps scan image numbering separate from the 136-page reader',async()=>{
  const env={LESSONS_BUCKET:{get:async k=>({text:async()=>k.endsWith('.csv')?'رقم,الصفحة,الموضوع,الصورة\n1,7,المقدمة,imgs/start.jpg\n2,25,الهيكل الطرفي,':'---\nsource_pdf: كتاب الاحياء المنقح 2025.pdf\n---'})}};
  const b=await api.loadSubjectBundle(env,{subjectPath:'test/grade/biology',r2Key:'g/s/',markdownFiles:['bio.md'],csvFiles:['bio.csv'],pdfFiles:['كتاب الاحياء المنقح 2025.pdf',api.bioReader]});
  const [a,c]=b.pack.lessonCatalog;
  assert.equal(a.imagePage,7);
  assert.equal(c.sourcePdfPage,23);
  assert.equal(api.forLesson(b,c).pdfKey,'g/s/'+api.bioReader);
});
for(const [expr,reason] of [
 ['الناتج هو ٢+٢=٥','arithmetic'],['√٩=٤','arithmetic'],['\\sqrt{\\frac{1}{4}}=0.5',undefined],
 ['\\sqrt[3]{27}=4','arithmetic'],['2x+3=9 ⇒ x=4','algebra substitution'],['٢س+٣=٩ ⇒ س=٣',undefined],
 ['١ متر = ٢٠ سم','unit conversion'],['١ كم = ١٠٠٠ متر',undefined],
 ['Ca(OH)2 + HCl → CaCl2 + H2O','atom balance'],['Ca(OH)2 + 2HCl → CaCl2 + 2H2O',undefined]
])test('verified classroom math '+expr,()=>assert.equal(api.formulaIssue(expr),reason));
test('board prose, tables, narration and actual submitted steps are validated',()=>{
  for(const block of [{type:'text',text:'٢+٢=٥'},{type:'formula',formula:'2+2=4',speech:'الناتج خمسة يساوي 5'},
    {type:'diagram',diagram:{kind:'timeline'}},{type:'table',table:{headers:['x'],rows:[['1+1=5']]}}])
    assert.ok(api.validate(JSON.stringify({...valid,blocks:[{isFinal:true,speech:'نحسب',...block}]}),policy));
  const g={...grade,isCorrect:true,score:100,errorType:'none',steps:[{status:'correct',feedback:'جيد'}]};
  assert.ok(api.validate(JSON.stringify(g),{...policy,kind:'check',submitted:['2+2=5']}));
});
test('reject a numeric or spelled-out answer hidden in a hint',()=>{
  for(const hint of ['الجواب ٤','الناتج أربعة','4']){
    assert.ok(api.validate(JSON.stringify({sourceQuote:quote,problems:[{problem:'٢+٢',answer:'4',hint,secondHint:'استعمل أصابعك'}]}),{...policy,kind:'generate',count:1}));
  }
});
test('Iraqi clarification, hints and multi-step operations',()=>{
  for(const q of ['ما دا أفهم','ما استوعبت','ممكن تعيدها بطريقة ثانية؟'])assert.ok(api.understand(q,'quick').confused);
  assert.equal(api.understand('انطيني تلميح','quick').intent,'hint');
  for(const q of ['أوجد قيمة س','بسّط المقدار'])assert.equal(api.understand(q,'quick').intent,'calculation');
});
test('Arabic, history and English all require actual supporting passages',()=>{
  for(const q of ['نص من كتاب البلاغة','درس التاريخ عن العراق','An English paragraph on reading']){
    assert.ok(api.validate(JSON.stringify(valid),{...policy,passages:[q]}));
    assert.equal(api.validate(JSON.stringify({...valid,sourceQuote:q}),{...policy,passages:[q]}),undefined);
  }
});

test('a request for one page excludes evidence from neighbouring pages and chapter labels',async()=>{
  const b={entry:{r2Key:'grade/book/'}},l={index:5,lessonPageName:'المطالعة',sourcePages:[4,5,6]};
  const e=[{kind:'lesson',page:4,text:'شاهد من الصفحة الرابعة'},{kind:'chapter',page:5,text:'مجرد عنوان'}];
  const run=q=>api.lessonSources({PDF_INLINE_MODE:'off'},b,l,e,false,String,q);
  assert.equal((await run('الصفحة ٥')).available,false);
  e.push({kind:'lesson',page:5,text:'شاهد من الصفحة الخامسة'});
  const part=await run('ص. ٥');
  assert.deepEqual(part.passages,['شاهد من الصفحة الخامسة']);
  assert.deepEqual(part.matched.sourcePages,[5]);
  assert.equal((await run('صفحة ٧')).available,false);
  assert.equal((await run('ناقص ٩')).available,true);
});

test('a shared heading opens the selected volume throughout the prompt',async()=>{
  const l={index:2,part:'two',sourceMarkdown:'two.md',pdfKey:'a/b/two.pdf'};
  const scoped=api.forLesson({entry:{pdfFiles:['one.pdf','two.pdf'],csvFiles:['subjects_one.csv','subjects_two.csv']},
    pack:{systemPrompt:'guide\nالملفات: one.md',lessonCatalog:[{part:'one'},l],sourceDependencies:{books:[{pdfSource:'one.pdf'},{pdfSource:'two.pdf'}]}},
    markdownChunks:[{file:'one.md'},{file:'two.md'}]},l);
  assert.deepEqual(scoped.entry.pdfFiles,['two.pdf']);
  assert.deepEqual(scoped.entry.csvFiles,['subjects_two.csv']);
  assert.deepEqual(scoped.pack.lessonCatalog,[l]);
  assert.ok(!scoped.pack.systemPrompt.includes('one.md'));
  assert.equal(scoped.pack.sourceDependencies.books[0].pdfSource,'two.pdf');
});

test('production lesson routing avoids the failing alias; review remains an independent inference',async()=>{
  const env={GEMINI_MODEL:'primary',GEMINI_COMPLEX_MODEL:'primary',GEMINI_FALLBACK_MODEL:'secondary',GEMINI_FALLBACK_MODELS:'last'};
  const order=api.routeModelsForQuestion(env,{question:'اشرح',hasPdf:true});
  assert.deepEqual(order.slice(0,3),['primary','secondary','last']);
  const calls=[];
  await api.verifiedCompletion(env,{...request,modelPreference:order},policy,async(_,r)=>{
    calls.push(r);return answer(calls.length===1?valid:{valid:true});
  });
  assert.equal(calls.length,2);
  assert.equal(calls[1].modelPreference,undefined);
  assert.ok(calls[1].systemPrompt.includes(quote));
  assert.equal(calls[1].onChunk,undefined);
});

test('a rate-limited route is skipped by the independent check instead of being tried twice',async t=>{
  const urls=[];
  const env={GEMINI_API_KEY:'test-only',GEMINI_MODEL:'slow',GEMINI_FALLBACK_MODEL:'backup',GEMINI_BASE_URL:'https://example.invalid/v1beta'};
  t.mock.method(globalThis,'fetch',async url=>{
    urls.push(url);
    if(url.includes('/slow:'))return Response.json({error:{message:'busy'}},{status:429,headers:{'retry-after':'20'}});
    const content=JSON.stringify(urls.length===2?valid:{valid:true});
    return new Response('data: '+JSON.stringify({candidates:[{content:{parts:[{text:content}]},finishReason:'STOP'}]})+'\n\n');
  });
  const result=await api.verifiedCompletion(env,request,policy);
  assert.equal(result.model,'backup');
  assert.equal(urls.length,3);assert.equal(urls.filter(u=>u.includes('/slow:')).length,1);
});

test('archiving is deferred without bypassing review or storing a rejected draft',async t=>{
  const jobs=[], saved=[];
  let release;
  const gate=new Promise(resolve=>{release=resolve;});
  t.after(()=>release());
  const env={GEMINI_API_KEY:'test-only',AI_RESPONSES:{async put(_,data){await gate;saved.push(JSON.parse(data));}}};
  const replies=[valid,{valid:true}];
  t.mock.method(globalThis,'fetch',async()=>{
    const chunk={candidates:[{content:{parts:[{text:JSON.stringify(replies.shift())}]},finishReason:'STOP'}]};
    return new Response('data: '+JSON.stringify(chunk)+'\n\n');
  });
  const result=await api.callGeminiCached(env,request,{endpoint:'/api/lesson',accountId:'demo',quality:policy,waitUntil:job=>jobs.push(job)});
  assert.equal(replies.length,0);assert.equal(saved.length,0);assert.equal(jobs.length,1);
  release();await Promise.all(jobs);
  assert.equal(saved[0].response.content,result.content);
});

test('the compact prompt keeps the lesson, source quote, page, notation and comprehension check',()=>{
  const input={lang:'ar',mode:'quick',userMessage:'اجمع',topic:'الجمع',lessonIndex:1,history:[],retrieved:null,
    bundle:{entry:{},pack:{label:{subject:'الرياضيات'}}},evidence:[{kind:'lesson',text:quote,page:8,finalScore:1}]};
  const {systemPrompt}=api.buildOptimizedTutorPrompt(input);
  for(const term of [quote,'الجمع','p.8','implicit_question','\\sqrt','\\frac','unavailable'])assert.ok(systemPrompt.includes(term),term);
  assert.ok(systemPrompt.length<6500,systemPrompt.length);
});

test('production routes lesson, independent review and voice through the authenticated gateway',async t=>{
  const env={ENVIRONMENT:'production',CLOUDFLARE_ACCOUNT_ID:'local',AI_GATEWAY_ID:'lysna',
    GEMINI_API_KEY:'test-only',AI_GATEWAY_TOKEN:'test-token',GEMINI_MODEL:'gemini-3.5-flash-lite',
    GEMINI_COMPLEX_MODEL:'gemini-3.5-flash-lite',GEMINI_TTS_MODEL:'gemini-3.8-flash-lite-tts'};
  const base='https://gateway.ai.cloudflare.com/v1/local/lysna/google-ai-studio/v1beta/models/';
  const calls=[];
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    calls.push([url,options.headers['cf-aig-authorization'],options.redirect]);
    if(url.endsWith(':generateContent'))return Response.json({error:{message:'mock'}},{status:403});
    const text=JSON.stringify(calls.length===1?valid:{valid:true});
    return new Response('data: '+JSON.stringify({candidates:[{content:{parts:[{text}]},finishReason:'STOP'}]})+'\n\n');
  });
  assert.equal(api.gatewayReady(env),true);
  const modelPreference=api.routeModelsForQuestion(env,{hasPdf:true,question:'احسب'});
  await api.verifiedCompletion(env,{...request,modelPreference},policy);
  await assert.rejects(api.callGeminiTts(env,{text:'الجمع'}),/mock/);
  const streamed=base+'gemini-3.5-flash-lite:streamGenerateContent?alt=sse';
  assert.deepEqual(calls,[streamed,streamed,base+'gemini-3.8-flash-lite-tts:generateContent'].map(url=>[url,'Bearer test-token','manual']));
  for(const config of [{...env,GEMINI_BASE_URL:'https://example.invalid/v1beta'},{...env,AI_GATEWAY_TOKEN:''}]){
    assert.equal(api.gatewayReady(config),false);
    await assert.rejects(api.callGemini(config,request),/Gateway/);
    await assert.rejects(api.callGeminiTts(config,{text:'x'}),/Gateway/);
  }
  assert.equal(calls.length,3);
});

test('voice keeps a long Gemini TTS deadline and retries with a fresh signal',async t=>{
  const signals=[];
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    signals.push(opts.signal);
    assert.ok(url.endsWith('/gemini-3.8-flash-lite-tts:generateContent'));
    const body=JSON.parse(opts.body);
    assert.deepEqual(body.generationConfig.speechConfig.voiceConfig,{voice:'Kore'});
    assert.equal(body.contents[0].parts[0].text,'الجمع');
    assert.match(body.contents[0].parts[0].speechMetadata.style,/Iraqi Arabic/);
    assert.equal(body.generationConfig.speechConfig.languageCode,signals.length===1?'ar-IQ':undefined);
    if(signals.length===1)return Response.json({error:{message:'languageCode is not supported'}},{status:400});
    return Response.json({candidates:[{content:{parts:[{inlineData:{data:'AAAA',mimeType:'audio/L16;codec=pcm;rate=24000'}}]}}]});
  });
  const env={ENVIRONMENT:'production',CLOUDFLARE_ACCOUNT_ID:'local',AI_GATEWAY_ID:'lysna',
    GEMINI_API_KEY:'test-only',AI_GATEWAY_TOKEN:'test-token',GEMINI_TTS_MODEL:'gemini-3.8-flash-lite-tts'};
  assert.equal(api.ttsTimeoutMs(env),25000);
  assert.equal(api.ttsTimeoutMs({...env,GEMINI_TTS_TIMEOUT_MS:'18000'}),18000);
  const result=await api.callGeminiTts(env,{text:'الجمع'});
  assert.equal(result.data,'AAAA');
  assert.equal(signals.length,2);
  assert.ok(signals.every(signal=>signal instanceof AbortSignal && !signal.aborted));
  assert.notEqual(signals[0],signals[1]);
});

test('a gateway redirect never forwards either request to another host',async t=>{
  const env={ENVIRONMENT:'production',CLOUDFLARE_ACCOUNT_ID:'local',AI_GATEWAY_ID:'lysna',
    GEMINI_API_KEY:'test-only',AI_GATEWAY_TOKEN:'test-token',GEMINI_MODEL:'gemini-3.5-flash-lite'};
  const calls=[];
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    calls.push([new URL(url).origin,init.redirect]);
    return new Response(null,{status:307,headers:{location:'https://example.invalid/redirect'}});
  });
  await assert.rejects(api.callGemini(env,request),/HTTP 307/);
  await assert.rejects(api.callGeminiTts(env,{text:'test'}),/HTTP 307/);
  assert.ok(calls.length>=2);
  for(const call of calls) assert.deepEqual(call,['https://gateway.ai.cloudflare.com','manual']);
});

test('a board caption with an invented file name keeps its text for independent verification',async()=>{
  const block={type:'image_key',text:'انظر إلى الصفحة ٨',image_key:'page1.png',order:1};
  const draft={...valid,blocks:[block,...valid.blocks]};
  const runs=[];
  const result=await api.verifiedCompletion({},request,policy,async(_,req)=>{
    runs.push(req);return answer(runs.length===1?draft:{valid:true});
  });
  assert.equal(runs.length,2);
  assert.equal(runs[0].responseJsonSchema.properties.blocks.items.properties.type.enum.includes('image_key'),false);
  assert.equal(runs[1].responseJsonSchema,undefined);
  const normalized=JSON.parse(result.content).blocks[0];
  assert.deepEqual(normalized,{type:'text',text:block.text,speech:block.text,order:1});
  assert.deepEqual(JSON.parse(runs[1].userTextPrompt).draft.blocks[0],normalized);
  for(const patch of [{text:'صفحة ٩'},{text:'2+2=5'},{text:''}]){
    const body={...draft,blocks:[{...block,...patch},...valid.blocks]};
    assert.ok(api.validate(api.normalizeLessonDraft(JSON.stringify(body)),policy));
  }
  const supported=api.normalizeLessonDraft(JSON.stringify(draft),'page1.png');
  assert.equal(JSON.parse(supported).blocks[0].image_key,'page1.png');
  assert.ok(api.validate(api.normalizeLessonDraft('{"title":"partial"'),policy));
});

test('nonproduction gateway fallback handles a retired test model across cold starts',async t=>{
  const keys=new Map(),calls=[];
  const env={ENVIRONMENT:'test',CLOUDFLARE_ACCOUNT_ID:'test-retired',AI_GATEWAY_ID:'lysna',
    GEMINI_API_KEY:'test-only',AI_GATEWAY_TOKEN:'test-token',GEMINI_MODEL:'retired-fixture',
    AI_CACHE:{get:async k=>keys.get(k),put:async(k,v,o)=>{keys.set(k,v);assert.equal(o.expirationTtl,21600);}}};
  t.mock.method(globalThis,'fetch',async url=>{
    calls.push(url);
    if(url.includes('retired-fixture:'))return Response.json({error:{message:'Model no longer available'}},{status:404});
    const text=JSON.stringify(calls.length%2===0?valid:{valid:true});
    return new Response('data: '+JSON.stringify({candidates:[{content:{parts:[{text}]},finishReason:'STOP'}]})+'\n\n');
  });
  await api.verifiedCompletion(env,request,policy);
  assert.equal(keys.size,1);
  const [key,until]=keys.entries().next().value;
  const cold={...env,CLOUDFLARE_ACCOUNT_ID:'test-cold'};
  keys.set(key.replace('test-retired','test-cold'),until);
  await api.verifiedCompletion(cold,request,policy);
  assert.equal(calls.length,5);assert.equal(calls.filter(url=>url.includes('retired-fixture:')).length,1);
  assert.ok(calls.every(url=>url.startsWith('https://gateway.ai.cloudflare.com/')));
});

test('a gateway that rejects schema constraints can still return a fully verified lesson',async t=>{
  const bodies=[];
  t.mock.method(globalThis,'fetch',async(_,opts)=>{
    const config=JSON.parse(opts.body).generationConfig;
    bodies.push(config);
    if(config.responseJsonSchema)return Response.json({error:{message:'schema too complex'}},{status:400});
    const text=JSON.stringify(bodies.length===2?valid:{valid:true});
    return new Response('data: '+JSON.stringify({candidates:[{content:{parts:[{text}]},finishReason:'STOP'}]})+'\n\n');
  });
  const result=await api.verifiedCompletion({GEMINI_API_KEY:'test-only',GEMINI_MODEL:'primary'},request,policy);
  assert.equal(bodies.length,3);assert.equal(JSON.parse(result.content).reply,valid.reply);
  assert.ok(bodies[0].responseJsonSchema);assert.equal(bodies[1].responseJsonSchema,undefined);
  assert.equal(bodies[2].responseJsonSchema,undefined);
});

test('book guidance distinguishes exercise numbers from pages and never crosses volumes',()=>{
  const plan={locate:'source',explain:'explain',verify:'check',exercise:'match Q'};
  const g=api.decodeGuide('{"style":"simple","check":"one step"}',JSON.stringify(plan));
  assert.equal(api.decodeGuide('{}','{"disabled":true}'),undefined);
  const l={bookId:1,index:10003,guide:g,lessonPageName:'مقدمة',sourcePdfPage:3};
  assert.match(api.teachingFromGuide(l,'حل السؤال ٧ من صفحة ٣','calculation'),/exercise 7 /);
  assert.doesNotMatch(api.teachingFromGuide(l,'اشرح الصفحة ٣','explanation'),/exercise 3 /);
  assert.match(api.teachingFromGuide(l,'تمرين ۲','hint'),/clue only/);
  const topic={...l,index:10009,lessonPageName:'الأعداد المركبة',sourcePdfPage:9};
  const query='اشرح الأعداد المركبة';
  assert.equal(api.suggestedPage(l,[l,topic],query),9);
  assert.equal(api.suggestedPage(l,[l,{...topic,bookId:2}],query),undefined);
  assert.equal(api.suggestedPage(l,[l,topic,{...topic,sourcePdfPage:19}],query),undefined);
});

test('production pins text, complex PDF and review to 3.5 despite stale settings and caller hints',async t=>{
  const env={ENVIRONMENT:'production',CLOUDFLARE_ACCOUNT_ID:'pinned',AI_GATEWAY_ID:'lysna',
    GEMINI_API_KEY:'test-only',AI_GATEWAY_TOKEN:'test',GEMINI_MODEL:'obsolete',
    GEMINI_COMPLEX_MODEL:'obsolete',GEMINI_FALLBACK_MODEL:'obsolete',GEMINI_FALLBACK_MODELS:'unversioned'};
  for(const options of [{question:'مرحبا'},{question:'برهن',hasPdf:true,difficult:true},{question:'صف',hasImage:true}]){
    assert.deepEqual(api.routeModelsForQuestion(env,options),['gemini-3.5-flash-lite']);
  }
  const attempts=[];
  t.mock.method(globalThis,'fetch',async url=>{attempts.push(url);return new Response('',{status:503});});
  await assert.rejects(api.callGemini(env,{...request,modelPreference:['unversioned']}),/503/);
  assert.deepEqual(attempts,['https://gateway.ai.cloudflare.com/v1/pinned/lysna/google-ai-studio/v1beta/models/gemini-3.5-flash-lite:streamGenerateContent?alt=sse']);
});

test('a WAV from speech generation keeps one header and malformed responses fail closed',()=>{
  const bytes=new Uint8Array(48);
  bytes.set(new TextEncoder().encode('RIFF'));
  bytes.set(new TextEncoder().encode('WAVE'),8);
  assert.equal(api.playableWav(bytes,'audio/wav'),bytes);
  assert.throws(()=>api.playableWav(bytes.slice(0,15),'audio/wav'),/Invalid WAV/);
  assert.throws(()=>api.playableWav(new Uint8Array(12),'audio/wav'),/Unexpected/);
});

test('JSON files share the exact PDF folder, basename and class-relative links',async t=>{
  const {exportGuides}=await import('../scripts/teacher-guides.mjs');
  const {mkdtempSync,readFileSync,rmSync}=await import('node:fs');
  const {join}=await import('node:path');
  const {tmpdir}=await import('node:os');
  const temp=mkdtempSync(join(tmpdir(),'school-guides-'));
  t.after(()=>rmSync(temp,{recursive:true,force:true}));
  const grade={id:'high-6-sci',class_name:'السادس علمي',level:'high'};
  const books=[1,2].map(id=>({id,subject:'اللغة العربية',class_id:grade.id,enabled:1,etag:'edition',page_count:1,
    title:'الجزء '+id,storage_key:'الصف  السادس/اللغة العربية/اللغة العربية ج'+id+'.pdf'}));
  const lessons=books.map(b=>({book_id:b.id,start_page:1,end_page:1,title:'عنوان',source:'index'}));
  const out=join(temp,'export');
  exportGuides([grade],books,lessons,out);
  const manifest=JSON.parse(readFileSync(join(out,'الصف  السادس/class.json'),'utf8'));
  for(const b of books){
    const path=join(out,b.storage_key.replace(/\.pdf$/,'.json'));
    assert.equal(join(out,'الصف  السادس',manifest.books[b.id-1].file),path);
    const guide=JSON.parse(readFileSync(path,'utf8'));
    assert.equal(guide.bookId,b.id);
    assert.ok(!JSON.stringify(guide).includes(b.storage_key));
  }
  assert.throws(()=>exportGuides([grade],[{...books[0],storage_key:'a/../outside.pdf'}],lessons,join(temp,'bad')),/Invalid PDF/);
});
