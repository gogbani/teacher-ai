import {decodeGuide} from './teacherGuide';
import type { LessonCatalogItem, PromptFilesIndex, PromptIndexEntry } from '../types';
import type { LoadedSubjectBundle } from './curriculum';

type Grade = { id:string; level:string; stage:string; class_name:string; label_ar:string; label_en:string; label_de:string };
type SubjectRow = Grade & { subject_id:number; subject_name:string; lesson_count:number; book_count:number };
type Row = { book_id:number; title:string; storage_key:string; etag:string; page_count:number;
  class_guide:string|null; book_guide:string|null; entries:string };

export const bookUrl=(id:number)=>'/api/books/'+id+'/pdf';
export function gradeLabels(g:Grade){
  return {id:g.id,level:g.level,stage:g.stage,className:g.class_name,labels:{ar:g.label_ar,en:g.label_en,de:g.label_de}};
}
export async function availableClasses(db:D1Database){
  const rows=await db.prepare(`SELECT c.* FROM school_classes c WHERE EXISTS (
    SELECT 1 FROM school_subjects s JOIN school_books b ON b.subject_id=s.id
    JOIN school_lessons l ON l.book_id=b.id WHERE s.class_id=c.id AND b.enabled=1
    AND l.end_page<=b.page_count) ORDER BY c.sort_order`).all<Grade>();
  return rows.results.map(gradeLabels);
}

// Classroom metadata comes from D1 alone. The subject path is a logical
// account selection, never a file prefix or a key supplied by the browser.
export async function catalogIndex(db:D1Database):Promise<PromptFilesIndex>{
  const rows=await db.prepare(`SELECT c.*,s.id AS subject_id,s.name AS subject_name,
    count(l.start_page) AS lesson_count,count(DISTINCT b.id) AS book_count
    FROM school_classes c JOIN school_subjects s ON s.class_id=c.id
    JOIN school_books b ON b.subject_id=s.id AND b.enabled=1
    JOIN school_lessons l ON l.book_id=b.id AND l.end_page<=b.page_count
    GROUP BY s.id ORDER BY c.sort_order,s.name`).all<SubjectRow>();
  const files=rows.results.map(r=>({
    subjectPath:[r.stage,r.class_name,r.subject_name].join('/'),r2Key:'',
    subject:r.subject_name,subjectId:r.subject_id,grade:gradeLabels(r),
    lessonCount:r.lesson_count,bookCount:r.book_count
  }));
  if(!files.length)throw Error('The D1 school catalog is empty');
  return {version:10,count:files.length,updatedAt:new Date().toISOString(),files};
}

export async function schoolBundle(db:D1Database,entry:PromptIndexEntry):Promise<LoadedSubjectBundle>{
  const rows=await db.prepare(`SELECT b.id book_id,b.title,b.storage_key,b.etag,b.page_count,
    cg.guide_json AS class_guide,bg.guide_json AS book_guide,
    (SELECT json_group_array(json_array(start_page,end_page,title,source))
       FROM (SELECT l.start_page,l.end_page,l.title,l.source FROM school_lessons l
          WHERE l.book_id=b.id AND l.end_page<=b.page_count ORDER BY l.start_page)) AS entries
    FROM school_books b JOIN school_subjects s ON b.subject_id=s.id
    LEFT JOIN school_class_guides cg ON cg.class_id=s.class_id
    LEFT JOIN school_book_guides bg ON bg.book_id=b.id AND bg.edition_etag=b.etag
    WHERE b.subject_id=? AND b.enabled=1 ORDER BY b.id`).bind(entry.subjectId).all<Row>();
  const books=new Map<number,Row>();
  const lessons:LessonCatalogItem[]=rows.results.flatMap(r=>{
    const entries:[number,number,string,string][]=JSON.parse(r.entries);
    if(!entries.length)return [];
    books.set(r.book_id,r);
    const guide=decodeGuide(r.class_guide,r.book_guide);
    return entries.map(([start,end,title,source])=>({
      index:r.book_id*10000+start,bookId:r.book_id,bookDisplayName:r.title,
      part:r.title,lessonPageName:title,sourcePdfPage:start,
      sourcePages:Array.from({length:end-start+1},(_,i)=>start+i),
      pageOnly:source==='page',pdfKey:r.storage_key,bookEtag:r.etag,guide
    }));
  });
  if(!lessons.length)throw Error('No active D1 lessons for this subject');
  const [stage,className,subject]=entry.subjectPath.split('/');
  return {entry,pack:{label:{stage,className,subject},lessonCatalog:lessons,
    sourceDependencies:{books:[...books.values()].map(r=>({bookId:r.book_id,pdfPageCount:r.page_count,authority:'وزارة التربية العراقية'}))}},
    pdfKey:lessons[0].pdfKey!,markdownText:'',markdownChunks:[],csvText:'',loadedAt:Date.now()};
}

export async function bookForAccount(db:D1Database,id:number,stage:string,grade:string) {
  return db.prepare(`SELECT b.storage_key,b.etag,b.title FROM school_books b
    JOIN school_subjects s ON s.id=b.subject_id JOIN school_classes c ON c.id=s.class_id
    WHERE b.id=? AND b.enabled=1 AND c.stage=? AND c.class_name=?`)
    .bind(id,stage,grade).first<{storage_key:string,etag:string,title:string}>();
}

// Old chats may contain names of removed files. Preserve messages and
// verified citations, but never return historical storage addresses.
export function cleanMessageMetadata(raw:string|null|undefined):string|null {
  if(!raw)return null;
  try {
    return JSON.stringify(JSON.parse(raw),(k,v)=>{
      if(['pdfKey','imagePath','image_key','r2Key','storage_key','imageUrl'].includes(k))return undefined;
      if(k==='pdfUrl' && !/^\/api\/books\/\d+\/pdf$/.test(String(v)))return undefined;
      return v;
    });
  } catch {return null;}
}
