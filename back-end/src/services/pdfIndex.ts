import {
  PDFArray, PDFContext, PDFDict, PDFDocument, PDFName, PDFNumber, PDFObject,
  PDFObjectCopier, PDFObjectParser, PDFPage, PDFPageLeaf, PDFRawStream, PDFRef, decodePDFRawStream
} from 'pdf-lib';

const name=PDFName.of;
const decoder=new TextDecoder();
const bad=():never=>{ throw new Error('Unsupported textbook page index'); };

// Some tagged books have over 150,000 logical structure entries. Loading
// their entire object graph would exceed a Worker isolate's memory.
// Read only a complete cross-reference stream and the selected page resources.
// Incremental, encrypted or unrecognized layouts are never guessed.
export function indexedBook(source:Uint8Array) {
  const tail=decoder.decode(source.subarray(-2048));
  const start=/startxref\s+(\d+)\s+%%EOF\s*$/.exec(tail);
  if (!start) return;
  const offset=Number(start[1]);
  const header=decoder.decode(source.subarray(offset,offset+2048));
  const size=Number(/\/Size\s*(\d+)/.exec(header)?.[1] || 0);
  if (size<16000) return;
  if (size>500000) return bad();
  const ctx=PDFContext.create();
  function at(pos:number,expected?:number) {
    const prefix=/^(\d+)\s+(\d+)\s+obj\b/.exec(decoder.decode(source.subarray(pos,pos+48)));
    if (!prefix || (expected!==undefined && Number(prefix[1])!==expected)) return bad();
    return PDFObjectParser.forBytes(source.subarray(pos+prefix[0].length),ctx).parseObject();
  }
  const xref=at(offset);
  if (!(xref instanceof PDFRawStream)) return bad();
  const d=xref.dict;
  if (d.get(name('Type'))!==name('XRef') || ['Encrypt','Prev'].some(k=>d.has(name(k)))) return bad();
  const sections=d.get(name('Index'));
  if (sections && (!(sections instanceof PDFArray) || sections.size()!==2 ||
      sections.lookup(0,PDFNumber).asNumber()!==0 || sections.lookup(1,PDFNumber).asNumber()!==size)) return bad();
  const widths=d.lookup(name('W'),PDFArray).asArray().map(n=>n instanceof PDFNumber?n.asNumber():-1);
  if (widths.length!==3 || widths.some(w=>!Number.isInteger(w)||w<1||w>4)) return bad();
  const width=widths[0]+widths[1]+widths[2];
  const dp=d.get(name('DecodeParms'));
  const predictor=dp instanceof PDFDict ? dp.lookup(name('Predictor'),PDFNumber).asNumber() : 1;
  if (predictor!==1 && predictor!==12) return bad();
  const stride=width+(predictor===12?1:0);
  const table=decodePDFRawStream(xref).decode();
  if (table.length!==size*stride) return bad();
  if (predictor===12) {
    // PNG Up predictor in a PDF cross-reference stream.
    for(let p=0;p<table.length;p+=stride) {
      if (table[p]===0) continue;
      if (table[p]!==2) return bad();
      if (p) for(let k=1;k<stride;k++) table[p+k]+=table[p+k-stride];
    }
  }
  function entry(id:number) {
    if (id<=0 || id>=size) return bad();
    let p=id*stride+(stride-width);
    return widths.map(w=>{
      let value=0;
      for (let i=0;i<w;i++) value=256*value+table[p++];
      return value;
    });
  }
  const streams=new Map<number,{data:Uint8Array;first:number;refs:number[]}>();
  let resolved=0;
  function resolve(obj:PDFObject|undefined):PDFObject {
    if (!obj) return bad();
    if (!(obj instanceof PDFRef)) return obj;
    const known=ctx.lookup(obj);
    if (known) return known;
    if (++resolved>6000) return bad();
    const [kind,where,index]=entry(obj.objectNumber);
    let result:PDFObject;
    if (kind===1 && index===obj.generationNumber) {
      result=at(where,obj.objectNumber);
    } else if (kind===2 && !obj.generationNumber) {
      let stream=streams.get(where);
      if (!stream) {
        const [type,position]=entry(where);
        if(type!==1) return bad();
        const raw=at(position,where);
        if (!(raw instanceof PDFRawStream) || raw.dict.get(name('Type'))!==name('ObjStm')) return bad();
        const first=raw.dict.lookup(name('First'),PDFNumber).asNumber();
        const data=decodePDFRawStream(raw).decode();
        const refs=decoder.decode(data.subarray(0,first)).trim().split(/\s+/).map(Number);
        stream={data,first,refs};
        if(streams.size>=12) streams.clear();
        streams.set(where,stream);
      }
      if (stream.refs[index*2]!==obj.objectNumber) return bad();
      const pos=stream.first+stream.refs[index*2+1];
      result=PDFObjectParser.forBytes(stream.data.subarray(pos),ctx).parseObject();
    } else return bad();
    ctx.assign(obj,result);
    return result;
  }
  const catalog=resolve(d.get(name('Root')));
  if (!(catalog instanceof PDFDict)) return bad();
  const root=resolve(catalog.get(name('Pages')));
  if (!(root instanceof PDFDict)) return bad();
  const count=root.lookup(name('Count'),PDFNumber).asNumber();
  function find(node:PDFDict,index:number,depth=0):PDFPageLeaf {
    if(depth>24) return bad();
    if(node instanceof PDFPageLeaf) return index===0 ? node : bad();
    const kids=resolve(node.get(name('Kids')));
    if (!(kids instanceof PDFArray)) return bad();
    for (const ref of kids.asArray()) {
      const kid=resolve(ref);
      if (!(kid instanceof PDFDict)) return bad();
      const n=kid instanceof PDFPageLeaf ? 1 : kid.lookup(name('Count'),PDFNumber).asNumber();
      if (index<n) return find(kid,index,depth+1);
      index-=n;
    }
    return bad();
  }
  const seen=new Set<PDFObject>();
  function include(obj:PDFObject,depth=0) {
    if (seen.has(obj)) return;
    if (depth>48 || seen.size>45000) return bad();
    seen.add(obj);
    if (obj instanceof PDFRef) include(resolve(obj),depth+1);
    else if (obj instanceof PDFRawStream) include(obj.dict,depth+1);
    else if (obj instanceof PDFDict) for (const value of obj.values()) include(value,depth+1);
    else if (obj instanceof PDFArray) for (const value of obj.asArray()) include(value,depth+1);
  }
  return {count,copy(output:PDFDocument,indices:number[]) {
    const copier=PDFObjectCopier.for(ctx,output.context);
    for(const i of indices) {
      const leaf=find(root,i);
      const display=PDFPageLeaf.withContextAndParent(ctx,PDFRef.of(0));
      for(const key of ['Resources','MediaBox','CropBox','Rotate','Contents','Group','UserUnit']) {
        const value=leaf.getInheritableAttribute(name(key));
        if (value) { include(value); display.set(name(key),value); }
      }
      if (!display.has(name('Contents')) || !display.has(name('MediaBox'))) return bad();
      const page=copier.copy(display);
      output.addPage(PDFPage.of(page,output.context.register(page),output));
    }
  }};
}
