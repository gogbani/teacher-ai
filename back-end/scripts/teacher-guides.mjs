// Run from back-end with Node 22+. Default reads local D1. Writes files only.
// The generated SQL is applied separately after reviewing the plans.
import {execFileSync} from 'node:child_process';
import {mkdirSync,writeFileSync,existsSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';

const policies={
  'الرياضيات':['المعطيات والمطلوب والشرط والمثال المحلول','فسّر اختيار القاعدة، ثم اكتب التعويض والتحويلات بالتسلسل.','افحص الإشارة والمجال بالتعويض عند الإمكان.','ليش استعملنا هذا القانون؟'],
  'الفيزياء':['الرسم والرموز والقيم ووحدات الكميات','اشرح معنى العلاقة في الرسم، وحّد الوحدات ثم عوّض خطوة خطوة.','راجع الأبعاد والاتجاه ووحدة الناتج.','شلون تتغيّر الكمية إذا غيّرنا عاملاً واحداً؟'],
  'الكيمياء':['الصيغة والشحنة والمعامل والحالة وشروط التفاعل','ميّز العدد السفلي عن المعامل واشرح التحول المبيّن في الصفحة.','راجع حفظ الذرات والشحنة ولا تضف شروطاً من عندك.','شلون أتأكد من موازنة المعادلة؟'],
  'الأحياء':['التسمية في الشكل والجزء والوظيفة وترتيب المراحل','اربط كل تركيب بوظيفته واتبع الأسهم حسب تسلسل الكتاب.','طابق كل تسمية مع موضعها وميّز العملية عن نتيجتها.','شنو وظيفة الجزء المؤشّر؟'],
  'العلوم':['سؤال النشاط والمواد والملاحظة والنتيجة','ابدأ بما يراه الطالب في الصورة ثم اربط الملاحظة بتفسير واحد.','افصل المشاهدة عن التوقع.','شنو نلاحظ بهذا النشاط؟'],
  'اللغة العربية':['عبارة السؤال والنص الأصلي وموقع الشاهد','اقرأ الشاهد القصير وفسّر المعنى من السياق ثم بيّن وجه الاستدلال.','طابق الضبط والمتكلم وعلامات الإعراب مع النص.','شنو الدليل من النص؟'],
  'اللغة الفرنسية':['نص التعليمة والعبارة الفرنسية والفاعل والزمن','حافظ على العبارة الفرنسية وفسّرها بلغة الطالب ثم وضّح الاستعمال.','راجع تطابق الفعل والفاعل والجنس والعدد.','ليش تغيّرت صيغة الفعل؟'],
  'التربية الإسلامية':['النص المحدد والمفردة وشرح الكتاب','انقل الضروري بدقّة وافصل بين النص ومعناه والتطبيق المذكور.','تجنب نسبة قول أو حكم أو رقم آية بلا شاهد واضح.','شنو معنى المفردة حسب الكتاب؟'],
  'التربية الأخلاقية':['الموقف والشخصيات والسلوك والنتيجة','اسأل عن الاختيار وفسّر أثره على الآخرين كما ورد في الموقف.','ميّز سلوك الشخص عن الحكم على شخصيته.','شنو التصرف المناسب بهالموقف؟'],
  'الحاسوب':['اسم الأداة والأمر وتسلسل الواجهة والنتيجة','اشرح وظيفة كل أمر قبل الخطوة التالية واذكر النتيجة المرئية.','التزم بالإصدار والصورة في الكتاب.','وين ألقى الأمر وشنو يصير بعده؟'],
  'الاجتماعيات':['عنوان الخريطة والمفتاح والموقع والحدث','حدّد المكان أو الزمن أولاً ثم اربط السبب بالنتيجة المذكورة.','لا تخلط بين دلالة اللون والحدود أو بين تاريخين.','شلون أقرأ مفتاح الخريطة؟'],
  'الجغرافية':['الموقع والاتجاه والمفتاح ومقياس الرسم وبيانات الجدول','اقرأ الدليل البصري ثم فسّر التوزيع بعوامل الصفحة.','تحقق من اتجاه المقارنة والسنة والوحدة.','شنو سبب اختلاف التوزيع بين المنطقتين؟'],
  'التاريخ':['الفترة والتاريخ والأطراف والسبب والنتيجة','رتّب الوقائع زمنياً واربط الأسباب بالنتائج بدليل من الفقرة.','فرّق بين التعاقب الزمني والعلاقة السببية.','ما أسباب الحدث وما نتائجه؟'],
  'جرائم حزب البعث':['الحدث والوثيقة والفترة وآثار الانتهاك','استخدم لغة تاريخية دقيقة تراعي عمر الطالب وكرامة المتضررين.','انسب الادعاء إلى مصدره وتجنب التفاصيل المؤذية غير اللازمة.','شنو توضح الوثيقة عن آثار الحدث؟'],
  'الاقتصاد':['تعريف المصطلح والمتغيّرات ووحدات الجدول ومحاور المنحنى','فسّر العلاقة بمثال الكتاب مع توضيح العوامل الثابتة.','راجع اتجاه العلاقة ونوع التغير والوحدات.','شلون نفسّر تغيّر المنحنى؟'],
  'الفلسفة وعلم النفس':['المفهوم وصاحب الرأي والحجة والمثال','عرّف المفهوم ثم اربط المقدمة بالنتيجة وقارن حسب معيار محدد.','انسب كل رأي لصاحبه وميّز التعريف عن المثال.','شنو الفرق بين الرأيين؟'],
  'علم الاجتماع':['المصطلح والظاهرة والعوامل والمثال','ميّز وصف الظاهرة عن تفسيرها وطبّق المفهوم على حالة الكتاب.','تجنب التعميم خارج الشاهد.','شلون يفسّر الكتاب هذي الظاهرة؟']
};
function bookPolicy(subject,title) {
  let p=policies[subject==='أسس الجغرافية'?'الجغرافية':subject];
  if(title.includes('قواعد'))p=['الكلمة والجملة والحركة والعامل','عيّن موقع الكلمة، اذكر حكمها وعلّل علامتها من القاعدة.','راجع العامل والعلامة الأصلية أو الفرعية.','ليش انرفعت هذي الكلمة؟'];
  if(/قراءتي|القراءة/.test(title))p=['الكلمة والسطر والصورة الموافقة','جزّئ الكلمة عند الحاجة ثم اقرأها داخل جملة قصيرة من الصفحة.','طابق الحروف والحركات قبل شرح المعنى.','شلون نقرأ هذي الكلمة؟'];
  if(!p)throw Error('Missing subject policy: '+subject);
  const [locate,explain,verify,exampleQuestion]=p;
  const workbook=/تمرينات|نشاط/.test(title);
  return {kind:workbook?'workbook':'textbook',locate,explain,verify,exampleQuestion,
    exercise:workbook?'طابق رقم النشاط والفرع. ابدأ بتلميح واسأل عن محاولة الطالب قبل الحل الكامل.':'طابق رقم السؤال والفرع قبل الحل. إذا تعددت المطابقات فاطلب أول كلمات السؤال.'};
}

function classPolicy(g) {
  const stage=g.level, n=Number(g.id.split('-')[1]);
  const style=stage==='primary'?(n<=3?'فكرة واحدة بكلمات قصيرة. ابدأ بصورة أو شيء محسوس من الصفحة.':'فسّر المصطلح قبل استخدامه واعمل مثالاً واحداً من الكتاب على خطوتين.')
    :stage==='middle'?'اربط الفكرة بمعلومة سابقة ظاهرة في الدرس، ثم اطلب من الطالب تفسير خطوة واحدة.'
    :g.id.endsWith('-lit')?'اعرض الفكرة والشاهد ووجه الاستدلال، وميّز بين الرأي والنص. في الحساب علّل كل تحويل.'
    :'حدّد الفرضيات والرموز أولاً، ثم اشرح العلاقات واستدل من الصفحة وتحقّق من النتيجة.';
  const check=stage==='high'&&n===6?'اختم عند الحاجة بسؤال تطبيقي قصير. لا تنسبه لامتحان وزاري دون دليل.':stage==='primary'?'اطلب إكمال كلمة أو خطوة قصيرة.':'اسأل عن سبب أو تطبيق واحد من الدرس.';
  return {style,check,scope:'التزم بمادة الصف والفرع والكتاب والجزء المختار. لا تستعِر نصاً من صف آخر.',
    language:'أجب بلغة الطالب. استخدم عراقية بسيطة عند السؤال باللهجة وحافظ على مصطلحات الكتاب.'};
}

const lookup={
  evidence:'المرجع هو محتوى صفحات PDF المرفقة بعد مطابقة الطبعة. العنوان يساعد في البحث فقط.',
  numbering:'رقم PDF يبدأ من 1 وقد يختلف عن الرقم المطبوع. رقم السؤال أو التمرين لا يدل على رقم الصفحة.',
  steps:['طابق الصف والفرع والمادة ومعرّف الكتاب مع حساب الطالب.','حدّد نوع السؤال والكلمات الأساسية ورقم التمرين والفرع إن وُجدا.','طابق رقم صفحة PDF أو عنوان الدرس داخل الكتاب المحدد. اطلب توضيحاً عند تعدّد النتائج.','اقرأ الصفحات المحددة من الخادم وراجع نص السؤال والشكل والجدول قبل الإجابة.','اذكر الكتاب والجزء والصفحات التي تمّت قراءتها فقط.'],
  missing:'عند غياب الدليل اطلب رقم الصفحة أو أول كلمات السؤال. لا تختلق إجابة أو عنواناً.',
  examplesAreEvidence:false,
  headingsAreEvidence:false
};
const quote=v=>"'"+String(v).replaceAll("'","''")+"'";
export function exportGuides(classes,books,lessons,out) {
  if(!classes.length||!books.length||!lessons.length) throw Error('Empty catalog');
  if(existsSync(out)) throw Error('Choose a fresh private output directory');
  // Preserve the literal PDF paths, including spelling and repeated spaces.
  // Each grade manifest refers only to files inside its existing grade folder.
  const folders=new Map(),targets=new Set();
  for(const b of books){
    const key=b.storage_key;
    if(typeof key!=='string'||!key.toLowerCase().endsWith('.pdf')||key.includes('\\')||
       key.split('/').length<3||key.split('/').some(p=>!p||p==='.'||p==='..'||p.includes('\0')))
      throw Error('Invalid PDF path for book '+b.id);
    const folder=key.split('/')[0];
    if(folders.has(b.class_id)&&folders.get(b.class_id)!==folder)throw Error('Ambiguous grade folder');
    folders.set(b.class_id,folder);
    const sidecar=key.slice(0,-4)+'.json';
    if(targets.has(sidecar))throw Error('Duplicate JSON destination');
    targets.add(sidecar);
  }
  if(new Set(folders.values()).size!==folders.size || classes.some(g=>!folders.has(g.id)))
    throw Error('Missing or shared grade folder');
  mkdirSync(out,{recursive:true});
  const write=(file,value)=>writeFileSync(join(out,file),JSON.stringify(value,null,2)+'\n');
  const sql=[],entries=new Map(),ids=new Set();
  for(const l of lessons){
    if(!entries.has(l.book_id))entries.set(l.book_id,[]);
    entries.get(l.book_id).push({lessonId:l.book_id*10000+l.start_page,title:l.title,source:l.source,
      pdfPages:Array.from({length:l.end_page-l.start_page+1},(_,i)=>l.start_page+i)});
  }
  for(const g of classes){
    if(!/^[a-z0-9-]+$/.test(g.id))throw Error('Invalid class ID');
    const grade={id:g.id,level:g.level,stage:g.stage,className:g.class_name,labels:{ar:g.label_ar,en:g.label_en,de:g.label_de}};
    const plan=classPolicy(g);
    const dir=folders.get(g.id);
    const library=[];
    for(const b of books.filter(b=>b.class_id===g.id)){
      if(ids.has(b.id)||!Number.isSafeInteger(b.id))throw Error('Invalid book ID');
      ids.add(b.id);
      const file=b.storage_key.slice(dir.length+1,-4)+'.json';
      mkdirSync(join(out,dir,file.slice(0,file.lastIndexOf('/'))),{recursive:true});
      const ref={bookId:b.id,subjectId:b.subject_id,subject:b.subject,title:b.title,pageCount:b.page_count,enabled:!!b.enabled};
      const list=b.enabled?entries.get(b.id)||[]:[];
      const pages=list.flatMap(e=>e.pdfPages);
      if(b.enabled&&(pages.length!==b.page_count||pages.some((p,i)=>p!==i+1)))throw Error('Incomplete coverage '+b.id);
      const teaching=b.enabled?bookPolicy(b.subject,b.title):{disabled:true,reason:'النسخة موقوفة. تحقّق من الكتاب والطبعة والصف قبل التفعيل.'};
      const mode=!b.enabled?'disabled':list.some(e=>e.source!=='page')?'title_and_page':'page_only';
      library.push({...ref,mode,file});
      write(dir+'/'+file,{schema:'lysna.book.v1',grade,...ref,mode,teaching,style:plan.style,
        lookup:b.enabled?lookup:null,entries:list});
      sql.push('INSERT INTO school_book_guides(book_id,edition_etag,guide_json) SELECT id,etag,'+quote(JSON.stringify(teaching))+
        ' FROM school_books WHERE id='+b.id+' AND etag='+quote(b.etag)+' AND enabled='+Number(b.enabled)+
        ' ON CONFLICT(book_id) DO UPDATE SET guide_json=excluded.guide_json,edition_etag=excluded.edition_etag;');
    }
    write(dir+'/class.json',{schema:'lysna.class.v1',grade,teaching:plan,lookup,books:library});
    sql.push('INSERT INTO school_class_guides(class_id,guide_json) VALUES('+quote(g.id)+','+quote(JSON.stringify(plan))+') ON CONFLICT(class_id) DO UPDATE SET guide_json=excluded.guide_json;');
  }
  if(ids.size!==books.length)throw Error('Unassigned book');
  writeFileSync(join(out,'guides.sql'),sql.join('\n')+'\n');
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  if(!process.argv[2]||process.argv[2].startsWith('-'))throw Error('Provide a new private output directory');
  const target=process.argv.includes('--remote')?'--remote':'--local';
  const query=sql=>JSON.parse(execFileSync('npx',['wrangler','d1','execute','ai-teacher-db',target,'--json','--command',sql],
    {encoding:'utf8',maxBuffer:32*1024*1024}))[0].results;
  const classes=query('SELECT * FROM school_classes ORDER BY sort_order');
  const books=query('SELECT b.id,b.storage_key,b.title,b.etag,b.enabled,b.page_count,b.subject_id,s.name subject,s.class_id FROM school_books b JOIN school_subjects s ON s.id=b.subject_id ORDER BY b.id');
  const lessons=[];
  for(const g of classes){
    if(!/^[a-z0-9-]+$/.test(g.id))throw Error('Invalid class ID');
    lessons.push(...query('SELECT l.* FROM school_lessons l JOIN school_books b ON b.id=l.book_id JOIN school_subjects s ON b.subject_id=s.id WHERE s.class_id='+quote(g.id)+' ORDER BY l.book_id,l.start_page'));
  }
  exportGuides(classes,books,lessons,resolve(process.argv[2]));
}
