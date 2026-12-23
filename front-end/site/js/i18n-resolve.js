/* ==========================================================================
   LYSNA i18n-resolve.js
   Shared language resolution for all pages.

   Priority: ?lang= → saved preference → Arabic (default).

   First-ever visit ALWAYS shows Arabic, regardless of browser language,
   Accept-Language, or country. Browser language is never used to override
   that first paint. Visitors change language only via the UI (?lang=) or a
   previously saved preference.
   ========================================================================== */
(function (global) {
  'use strict';

  var STORAGE_KEY = 'lysna-lang';
  var SEEN_KEY = 'lysna-lang-seen';
  var DEFAULT_LANG = 'ar';
  var SUPPORTED = ['ar', 'en', 'de'];
  var RTL_LANGS = ['ar', 'he', 'fa', 'ur'];

  function normalize(code) {
    if (!code || typeof code !== 'string') return null;
    var raw = code.trim().toLowerCase().replace(/_/g, '-');
    if (!raw) return null;
    var primary = raw.split('-')[0];
    if (SUPPORTED.indexOf(raw) !== -1) return raw;
    if (SUPPORTED.indexOf(primary) !== -1) return primary;
    return null;
  }

  function readStored() {
    try {
      return normalize(global.localStorage.getItem(STORAGE_KEY));
    } catch (e) {
      return null;
    }
  }

  function writeStored(lang) {
    var normalized = normalize(lang);
    if (!normalized) return;
    try {
      global.localStorage.setItem(STORAGE_KEY, normalized);
      global.localStorage.setItem(SEEN_KEY, '1');
    } catch (e) {}
  }

  function hasSeenArabicDefault() {
    try {
      return global.localStorage.getItem(SEEN_KEY) === '1' || readStored() !== null;
    } catch (e) {
      return false;
    }
  }

  function browserLanguages() {
    var list = [];
    if (global.navigator) {
      if (Array.isArray(global.navigator.languages)) {
        list = list.concat(global.navigator.languages);
      }
      if (global.navigator.language) list.push(global.navigator.language);
      if (global.navigator.userLanguage) list.push(global.navigator.userLanguage);
    }
    return list;
  }

  /** Kept for diagnostics / future use — not used to pick the first-visit UI language. */
  function detectBrowserLang() {
    var langs = browserLanguages();
    for (var i = 0; i < langs.length; i++) {
      var hit = normalize(langs[i]);
      if (hit) return hit;
    }
    return null;
  }

  /**
   * Resolve UI language.
   * 1) Explicit ?lang= (persisted)
   * 2) Saved preference (after the visitor has chosen or seen Arabic once)
   * 3) Arabic default — always on first visit
   */
  function resolve(search) {
    var params;
    try {
      params = new URLSearchParams(
        typeof search === 'string'
          ? search
          : (global.location && global.location.search) || ''
      );
    } catch (e) {
      params = new URLSearchParams('');
    }

    var fromUrl = normalize(params.get('lang'));
    if (fromUrl) {
      writeStored(fromUrl);
      return fromUrl;
    }

    var stored = readStored();
    if (stored && hasSeenArabicDefault()) {
      return stored;
    }

    /* First visit (or no preference yet): always Arabic. Never use
       navigator.language / Accept-Language to override this. */
    writeStored(DEFAULT_LANG);
    return DEFAULT_LANG;
  }

  function isRtl(lang) {
    return RTL_LANGS.indexOf(normalize(lang) || DEFAULT_LANG) !== -1;
  }

  /** Apply lang/dir on <html> early to avoid English/LTR flash. */
  function applyDocumentLang(search) {
    var lang = resolve(search);
    var root = global.document && global.document.documentElement;
    if (!root) return lang;
    root.lang = lang;
    root.dir = isRtl(lang) ? 'rtl' : 'ltr';
    return lang;
  }

  global.LysnaI18nResolve = {
    STORAGE_KEY: STORAGE_KEY,
    SEEN_KEY: SEEN_KEY,
    DEFAULT_LANG: DEFAULT_LANG,
    SUPPORTED: SUPPORTED.slice(),
    normalize: normalize,
    resolve: resolve,
    persist: writeStored,
    detectBrowserLang: detectBrowserLang,
    isRtl: isRtl,
    applyDocumentLang: applyDocumentLang
  };
})(window);
