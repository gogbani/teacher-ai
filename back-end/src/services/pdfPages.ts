import { indexedBook } from './pdfIndex';
import { PDFDocument, PDFName } from 'pdf-lib';
import type { Env } from '../types';

// Bound memory per isolate. A busy reader falls back to indexed lesson text
// and page images. Never keep an open R2 stream or a pupil request globally.
const maxBookBytes=64*1024*1024;
let reading=false;
export async function extractPages(book:Uint8Array<ArrayBuffer>,pages:number[],limit:number) {
  // pdf-lib uses .slice on the in-memory source for every image and stream.
  // This private read-only view shares its buffer instead of cloning a book.
  const view = book.subarray(0);
  view.slice = view.subarray;
  const indexed = indexedBook(view);
  const src = indexed ? null : await PDFDocument.load(view,{updateMetadata:false});
  const count=indexed?.count ?? src!.getPageCount();
  const indices=[...new Set(pages)].slice(0,3).map(n=>n-1);
  if (!indices.length || indices.some(i=>!Number.isInteger(i) || i<0 || i>=count)) return;
  // PDF navigation annotations may pull in references to other chapters.
  if (src) for (const i of indices) src.getPage(i).node.delete(PDFName.of('Annots'));
  while (indices.length) {
    const output=await PDFDocument.create({updateMetadata:false});
    if (indexed) indexed.copy(output,indices);
    else for (const page of await output.copyPages(src!,indices)) output.addPage(page);
    const bytes=await output.save({useObjectStreams:false});
    if (bytes.length<=limit) return {bytes,pages:indices.map(i=>i+1)};
    indices.pop();
  }
}

export async function readBookPages(env:Env,key:string,requested:number[],limit:number,expectedEtag?:string) {
  if (!(limit>0)) return;
  const info=expectedEtag ? {etag:expectedEtag} : await env.LESSONS_BUCKET.head(key);
  if(!info) return;
  const pages=[...new Set(requested.filter(n=>Number.isSafeInteger(n)&&n>0))].slice(0,3);
  if (!pages.length) return;
  const cacheKey='pdf-excerpt:v1:'+info.etag+':'+pages.join('-');
  const readCached=async()=>{
    const cached=await env.AI_CACHE?.get(cacheKey,'arrayBuffer').catch(()=>null);
    if (cached && cached.byteLength<=limit) return {bytes:new Uint8Array(cached),pages};
  };
  const hit=await readCached();
  if (hit) return hit;
  const queued=reading;
  // Do not drop a concurrent lesson. Wait briefly for the reader and check KV again.
  const deadline=Date.now()+2500;
  while (reading && Date.now()<deadline) await new Promise<void>(resolve=>setTimeout(resolve,60));
  if (reading) return;
  reading=true;
  try {
    if(queued){
      const ready=await readCached();
      if(ready)return ready;
    }
    const object=await env.LESSONS_BUCKET.get(key,{onlyIf:{etagMatches:info.etag}});
    if (!object || !('body' in object)) return;
    if (!object.size || object.size>maxBookBytes || object.etag!==info.etag) {
      await object.body.cancel();
      return;
    }

    const bytes = new Uint8Array(object.size);
    const reader=object.body.getReader();
    let offset=0;
    try {
      while (true) {
        const chunk=await reader.read();
        if (chunk.done) break;
        bytes.set(chunk.value,offset);
        offset+=chunk.value.length;
      }
    } finally { reader.releaseLock(); }
    if (offset!==object.size) return;
    const extract=await extractPages(bytes,pages,limit);
    if (extract && env.AI_CACHE && extract.pages.length===pages.length) {
      await env.AI_CACHE.put(cacheKey,extract.bytes,{expirationTtl:86400}).catch(()=>{});
    }
    return extract;
  } finally {
    reading=false;
  }
}
