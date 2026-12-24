import type { Env, LessonCatalogItem, MatchedLessonSource } from '../types';
import { buildPdfApiUrl, buildImageApiUrl, imageR2KeyForLesson, type LoadedSubjectBundle } from './curriculum';
import { readBookPages } from './pdfPages';
import { evidenceConfidence, type EvidenceItem } from './hybrid';

// Never attach an unrelated image, an unchecked upload, or a CSV heading
// as the sole authority for the teacher's answer.
export async function lessonSources(env: Env, bundle: LoadedSubjectBundle, lesson: LessonCatalogItem,
  evidence: EvidenceItem[], visual: boolean, encode: (s: Uint8Array)=>string,question='') {
  const pdfKey=lesson.pdfKey || bundle.pdfKey;
  const pages = lesson.sourcePages?.length ? lesson.sourcePages : lesson.sourcePdfPage ? [lesson.sourcePdfPage] : [];
  const pageMatch=/(?:(?:ال)?صفح[ةه]|(?:^|[\s(،])ص\.?|\bpage\b|\bSeite\b)\s*[:#]?\s*(?:رقم\s*)?([0-9٠-٩۰-۹]+)/iu.exec(question);
  const focus=pageMatch ? Number(pageMatch[1].replace(/[٠-٩۰-۹]/g,c=>String(c.charCodeAt(0)&15))) : 0;
  const outside=!!focus && !pages.includes(focus);
  // A page request is narrower than a lesson. A locator, a chapter summary
  // or a quote from a neighbouring page cannot establish its contents.
  if (focus) evidence=evidence.filter(e=>e.page===focus && !outside);
  const passages = evidence.filter(e=>e.kind!=='csv' && e.kind!=='chapter').map(e=>e.text.normalize('NFKC').trim().slice(0,1100));
  const weak = evidenceConfidence(evidence)!=='strong';
  const extraImages: string[] = [];
  let documentDataUrl: string | undefined;
  const key = imageR2KeyForLesson(bundle.entry,lesson.imagePath);
  if (key && (!focus || focus===lesson.imagePage) && (visual || weak || !!focus)) {
    try {
      const image = await env.LESSONS_BUCKET.get(key);
      if (image && image.size<=1_500_000) {
        const mime=image.httpMetadata?.contentType || 'image/jpeg';
        extraImages.push('data:'+mime+';base64,'+encode(new Uint8Array(await image.arrayBuffer())));
      }
    } catch { /* Text or an official PDF may still be sufficient. */ }
  }
  const mode = (env.PDF_INLINE_MODE || 'weak').trim().toLowerCase();

  const ranked = evidence.filter(e=>e.kind!=='csv' && e.kind!=='chapter' && e.page && pages.includes(e.page)).map(e=>e.page!);
  const requested = focus ? pages.filter(p=>p===focus) : [...new Set([...ranked,...pages])];
  let attachedPages:number[]=[];
  if (!outside && pdfKey && (mode==='always' || (mode!=='off' && (focus || visual || weak || !passages.length) && !extraImages.length))) {
    try {
      const pdf=await readBookPages(env,pdfKey,requested,Math.min(6000000,Number(env.PDF_INLINE_MAX_BYTES || 6000000)));
      if (pdf) {
        documentDataUrl='data:application/pdf;base64,'+encode(pdf.bytes);
        attachedPages=pdf.pages;
      }
    } catch { /* No verified page extract. Use direct lesson passages if available. */ }
  }
  const page = focus && !outside ? focus : pages.length===1 ? pages[0] : undefined;
  const attachmentNote=attachedPages.length
    ? 'The official attachment is an excerpt. Its pages in order correspond to original PDF pages '+attachedPages.join(', ')+'. Never treat excerpt numbering as book numbering.'
    : '';
  const citedPages = [...new Set([...attachedPages,...(extraImages.length && lesson.imagePage ? [lesson.imagePage] : []),...ranked.filter(n=>!focus||n===focus)])];
  const matched: MatchedLessonSource = {
    pdfUrl:pdfKey ? buildPdfApiUrl(pdfKey) : undefined,
    index:lesson.index,lessonPageName:lesson.lessonPageName,sourcePdfPage:page,
    sourcePages:citedPages.length ? citedPages : pages,imagePage:extraImages.length ? lesson.imagePage : undefined,
    imagePath: extraImages.length ? lesson.imagePath : undefined,
    imageUrl: extraImages.length && key ? buildImageApiUrl(key) : undefined,
    bookDisplayName:lesson.bookDisplayName,score:evidence[0]?.finalScore
  };
  return { matched, evidence, passages, page, attachmentNote, extraImages, documentDataUrl,
    available:!outside && Boolean((focus?ranked.includes(focus) && passages.length:passages.length) || extraImages.length || documentDataUrl) };
}
