/* Lysna Gemini Flash TTS player (Kore voice, Iraqi Arabic).
   Plays audio from POST /api/tts and exposes simple callbacks.
   Callers keep their browser speechSynthesis path as a fallback
   whenever this reports an error. */
(function (global) {
  'use strict';
  var current = null, queued = null;
  // Keep replays local to this classroom tab. Never store audio in localStorage.
  var clips=new Map(), bytes=0;
  function remember(body,blob) {
    if(!blob || !blob.size || blob.size>8000000 || clips.has(body))return;
    while(clips.size && (clips.size>=18 || bytes+blob.size>8000000)){
      var oldest=clips.keys().next().value;
      bytes-=clips.get(oldest).size;clips.delete(oldest);
    }
    clips.set(body,blob);bytes+=blob.size;
  }
  function requestAudio(body) {
    var controller = new AbortController();
    if(clips.has(body))return {body:body,controller:controller,audio:Promise.resolve(clips.get(body))};
    var timeout=global.setTimeout && global.setTimeout(function(){controller.abort();},13000);
    var audio = fetch('/api/tts', {
      method:'POST',signal:controller.signal,headers:{'content-type':'application/json'},
      credentials:'same-origin',body:body
    }).then(function(res){
      if(res.status===429)disabledUntil=Date.now()+Math.max(1,Number(res.headers.get('retry-after'))||15)*1000;
      if(!res.ok)return null;
      return res.blob();
    }).then(function(blob){
      if(!controller.signal.aborted)remember(body,blob);
      return blob;
    }).catch(function(){return null;}).finally(function(){if(timeout)global.clearTimeout(timeout);});
    return {body:body,controller:controller,audio:audio};
  }
  function discardQueued() {
    if (queued) queued.controller.abort();
    queued=null;
  }
  var failCount = 0, disabledUntil = 0;

  function stop() {
    discardQueued();
    var active = current;
    current = null;
    if (!active) return;
    if (active.controller) active.controller.abort();
    try {
      if (active.audio) {
        active.audio.pause();
        active.audio.src = '';
      }
    } catch (e) {}
    try {
      if (active.url) URL.revokeObjectURL(active.url);
    } catch (e) {}
  }

  function speak(text, opts) {
    opts = opts || {};

    var clean = String(text || '').replace(/\s+/g, ' ').trim();
    if (!clean) {
      if (opts.onerror) opts.onerror();
      return null;
    }
    var token = { audio: null, url: null, controller: null, paused:false, volume:opts.volume, rate:opts.rate || 1 };

    function fail() {
      if (current !== token) return;
      if (token.paused) { token.play=fail; return; }
      current = null;
      discardQueued();
      failCount++;
      if (failCount >= 2) { disabledUntil = Math.max(disabledUntil,Date.now()+15000); failCount = 0; }
      if (token.url) {
        try { URL.revokeObjectURL(token.url); } catch (e) {}
      }
      if (opts.onerror) opts.onerror();
    }

    function done() {
      if (current !== token) return;
      current = null;
      if (token.url) {
        try { URL.revokeObjectURL(token.url); } catch (e) {}
      }
      if (opts.onend) opts.onend();
    }

    var gender = opts.gender;
    if (!gender) {
      try { gender = window.localStorage.getItem('lysna-tutor') === 'girl' ? 'female' : 'male'; } catch (e) { gender = 'female'; }
    }
    function bodyFor(value) {
      return JSON.stringify({text:value.replace(/\s+/g,' ').trim(),lang:opts.lang || 'ar',gender:gender});
    }
    var body=bodyFor(clean);
    if (Date.now()<disabledUntil && !clips.has(body) && (!queued || queued.body!==body)) {
      stop();
      if(opts.onerror)opts.onerror();
      return null;
    }
    var next=queued && queued.body===body ? queued : null;
    if (next) queued=null;
    stop();
    current=token;
    var active=next || requestAudio(body);
    token.controller=active.controller;
    active.audio.then(function(blob){
        if (current !== token) return;
        if (!blob || !blob.size) { fail(); return; }
        token.url = URL.createObjectURL(blob);
        var audio = new Audio(token.url);
        token.audio = audio;
        audio.preload = 'auto';
        audio.volume = Math.max(0,Math.min(1,token.volume==null ? 1 : token.volume));
        audio.playbackRate=token.rate;
        audio.onplaying = function () {
          if (current !== token) return;
          failCount = 0;
          if (opts.preload && !queued && Date.now()>=disabledUntil) queued = requestAudio(bodyFor(opts.preload));
          if (opts.onstart) opts.onstart();
        };
        audio.ontimeupdate = function () {
          if (current !== token || !isFinite(audio.duration) || audio.duration <= 0) return;
          if (opts.onprogress) opts.onprogress(Math.min(1, audio.currentTime / audio.duration));
        };
        audio.onended = done;
        audio.onerror = fail;
        token.play=function(){
          try{
            var p=audio.play();
            if(p && p.catch)p.catch(function(err){
              if(token.paused || current!==token)return;
              if(err && err.name==='NotAllowedError' && opts.onblocked){
                token.paused=true;opts.onblocked();return;
              }
              fail();
            });
          }catch(e){fail();}
        };
        if(!token.paused)token.play();
      })
      .catch(fail);
    return token;
  }

  function pause(){
    if(!current)return false;
    current.paused=true;
    if(current.audio)current.audio.pause();
    return true;
  }
  function resume(){
    if(!current || !current.paused)return false;
    current.paused=false;
    if(current.play)current.play();
    return true;
  }
  function adjust(volume,rate){
    if(!current)return;
    current.volume=Math.max(0,Math.min(1,volume));
    current.rate=rate;
    if(current.audio){current.audio.volume=current.volume;current.audio.playbackRate=rate;}
  }
  function clear(){stop();clips.clear();bytes=failCount=disabledUntil=0;}
  global.LysnaGeminiTts = { speak:speak,stop:stop,pause:pause,resume:resume,adjust:adjust,clear:clear };
})(window);
