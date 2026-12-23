import type { Env, LessonCatalogItem, MatchedLessonSource } from '../types';
import { buildImageApiUrl, imageR2KeyForLesson, type LoadedSubjectBundle } from './curriculum';
import { evidenceConfidence, type EvidenceItem } from './hybrid';

// Never attach an unrelated image, an unchecked upload, or a CSV heading
// as the sole authority for the teacher's answer.
export async function lessonSources(env: Env, bundle: LoadedSubjectBundle, lesson: LessonCatalogItem,
  evidence: EvidenceItem[], visual: boolean, encode: (s: Uint8Array)=>string) {
  const passages = evidence.filter(e=>e.kind!=='csv').map(e=>e.text.normalize('NFKC').trim().slice(0,1100));
  const weak = evidenceConfidence(evidence)!=='strong';
  const extraImages: string[] = [];
  let documentDataUrl: string | undefined;
  const key = imageR2KeyForLesson(bundle.entry,lesson.imagePath);
  if (key && (visual || weak)) {
    try {
      const image = await env.LESSONS_BUCKET.get(key);
      if (image && image.size<=1_500_000) {
        const mime=image.httpMetadata?.contentType || 'image/jpeg';
        extraImages.push('data:'+mime+';base64,'+encode(new Uint8Array(await image.arrayBuffer())));
      }
    } catch { /* Text or an official PDF may still be sufficient. */ }
  }
  const mode = (env.PDF_INLINE_MODE || 'weak').trim().toLowerCase();
  if (bundle.pdfKey && (mode==='always' || (mode!=='off' && weak && !extraImages.length))) {
    try {
      const pdf = await env.LESSONS_BUCKET.get(bundle.pdfKey);
      if (pdf && pdf.size <= Number(env.PDF_INLINE_MAX_BYTES || 6_000_000)) {
        documentDataUrl = 'data:application/pdf;base64,'+encode(new Uint8Array(await pdf.arrayBuffer()));
      }
    } catch { /* Fall through to the evidence gate. */ }
  }
  const pages = lesson.sourcePages || (lesson.sourcePdfPage ? [lesson.sourcePdfPage] : []);
  const page = pages.length===1 ? pages[0] : undefined;
  const matched: MatchedLessonSource = {
    index:lesson.index,lessonPageName:lesson.lessonPageName,sourcePdfPage:page,
    sourcePages:pages,imagePage:extraImages.length ? lesson.imagePage : undefined,
    imagePath: extraImages.length ? lesson.imagePath : undefined,
    imageUrl: extraImages.length && key ? buildImageApiUrl(key) : undefined,
    bookDisplayName:lesson.bookDisplayName,score:evidence[0]?.finalScore
  };
  return { matched, passages, page, extraImages, documentDataUrl,
    available:Boolean(passages.length || extraImages.length || documentDataUrl) };
}
