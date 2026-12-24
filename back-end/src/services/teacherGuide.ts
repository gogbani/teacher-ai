import type { LessonCatalogItem } from '../types';
import {expandStudentQuery,normalizeText} from '../utils/arabic';

// A guide describes how to read the selected evidence. It never supplies facts,
// answer keys, book locations or student text to the system instruction.
export interface TeacherGuide {
  style:string;
  check:string;
  locate:string;
  explain:string;
  verify:string;
  exercise:string;
  workbook:boolean;
}
export function decodeGuide(grade:string|null,book:string|null):TeacherGuide|undefined {
  if(!grade || !book) return;
  try {
    const g=JSON.parse(grade), b=JSON.parse(book);
    if(b.disabled || ![g.style,g.check,b.locate,b.explain,b.verify,b.exercise]
      .every(v=>typeof v==='string' && v.length && v.length<=350))return;
    return {style:g.style,check:g.check,locate:b.locate,explain:b.explain,
      verify:b.verify,exercise:b.exercise,workbook:b.kind==='workbook'};
  } catch { return; }
}

export function teachingFromGuide(lesson:LessonCatalogItem,question:string,intent:string) {
  const g=lesson.guide;
  if(!g) return '';
  const normalized=normalizeText(question).replace(/[۰-۹]/g,c=>String(c.charCodeAt(0)&15));
  const number=/(?:^|\s)(?:السوال|سوال|س|التمرين|تمرين|نشاط|question|exercise|aufgabe)\s*(?:رقم\s*)?([0-9]{1,4})(?![0-9])/.exec(normalized)?.[1];
  const task=intent==='hint'?'Give a clue only. Do not reveal the result.'
    :intent==='comparison'?'Compare the two items against the same criterion.'
    :intent==='definition'?'Give the exact meaning in context before a short illustration.'
    :intent==='correction'?'Identify the first unsupported step and justify the fix.'
    :intent==='proof'?'Identify the assumptions and justify each inference.'
    :intent==='clarification'?'Explain the first difficult point another way.'
    :'';
  return [
    'Use the following teaching method in the learner’s requested language. Only the attached evidence supports facts.',
    g.style,'Locate in the excerpt: '+g.locate+'.',g.explain,g.verify,
    g.workbook || number ? g.exercise : '',
    number ? 'Find exercise '+number+' and the requested subpart in the excerpt. This is not a page number. Never substitute a different exercise.' : '',
    task, ['hint','practice','check','generate'].includes(intent)?'':g.check
  ].filter(Boolean).join('\n');
}

// Suggest a different location only after a verified lack of support. A title
// match can never widen the lesson, change the book or become an answer.
export function suggestedPage(lesson:LessonCatalogItem,catalog:LessonCatalogItem[],question:string) {
  if(!lesson.bookId)return;
  const q=expandStudentQuery(question.slice(0,450)).tokens
    .filter(t=>t.length>=3&&!/^\d+$/.test(t)&&!['السوال','سوال','مثال','المثال','تمرين','التمرين','الفصل','الوحده','الدرس'].includes(t));
  if(!q.length || q.length>12)return;
  const ranked=catalog.filter(l=>l.bookId===lesson.bookId && !l.pageOnly && l.sourcePdfPage).map(l=>{
    const title=normalizeText(l.lessonPageName);
    const hits=q.filter(t=>title.split(' ').includes(t)).length;
    return {l,hits};
  }).filter(r=>r.hits>=Math.max(1,Math.ceil(q.length*.6))).sort((a,b)=>b.hits-a.hits);
  if(!ranked.length || ranked[0].l.index===lesson.index || ranked[1]?.hits===ranked[0].hits)return;
  return ranked[0].l.sourcePdfPage;
}
