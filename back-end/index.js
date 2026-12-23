var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// node_modules/hono/dist/request/constants.js
var GET_MATCH_RESULT = /* @__PURE__ */ Symbol();

// node_modules/hono/dist/utils/buffer.js
var bufferToFormData = /* @__PURE__ */ __name((arrayBuffer, contentType) => {
  return new Response(arrayBuffer, { headers: { "Content-Type": contentType.replace(/^[^;]+/, (mediaType) => mediaType.toLowerCase()) } }).formData();
}, "bufferToFormData");

// node_modules/hono/dist/utils/body.js
var MAX_NESTED_OBJECTS = 1e4;
var isRawRequest = /* @__PURE__ */ __name((request) => "headers" in request, "isRawRequest");
var parseBody = /* @__PURE__ */ __name(async (request, options = /* @__PURE__ */ Object.create(null)) => {
  const { all = false, dot = false } = options;
  const mediaType = (isRawRequest(request) ? request.headers : request.raw.headers).get("Content-Type")?.split(";")[0].trim().toLowerCase();
  if (mediaType === "multipart/form-data" || mediaType === "application/x-www-form-urlencoded") return parseFormData(request, {
    all,
    dot
  });
  return {};
}, "parseBody");
async function parseFormData(request, options) {
  if (!isRawRequest(request) && request.bodyCache.formData) return convertFormDataToBodyData(await request.bodyCache.formData, options);
  const headers = isRawRequest(request) ? request.headers : request.raw.headers;
  const arrayBuffer = await request.arrayBuffer();
  const formDataPromise = bufferToFormData(arrayBuffer, headers.get("Content-Type") || "");
  if (!isRawRequest(request)) request.bodyCache.formData = formDataPromise;
  const formData = await formDataPromise;
  if (formData) return convertFormDataToBodyData(formData, options);
  return {};
}
__name(parseFormData, "parseFormData");
function convertFormDataToBodyData(formData, options) {
  const form = /* @__PURE__ */ Object.create(null);
  const nestingState = { count: 0 };
  formData.forEach((value, key) => {
    if (!(options.all || key.endsWith("[]"))) form[key] = value;
    else handleParsingAllValues(form, key, value);
  });
  if (options.dot) Object.entries(form).forEach(([key, value]) => {
    if (key.includes(".")) {
      handleParsingNestedValues(form, key, value, nestingState);
      delete form[key];
    }
  });
  return form;
}
__name(convertFormDataToBodyData, "convertFormDataToBodyData");
var handleParsingAllValues = /* @__PURE__ */ __name((form, key, value) => {
  if (form[key] !== void 0) {
    if (Array.isArray(form[key])) form[key].push(value);
    else form[key] = [form[key], value];
  } else if (!key.endsWith("[]")) form[key] = value;
  else form[key] = [value];
}, "handleParsingAllValues");
var handleParsingNestedValues = /* @__PURE__ */ __name((form, key, value, state) => {
  if (/(?:^|\.)(?:__proto__|constructor\.prototype)\./.test(key)) return;
  let nestedForm = form;
  const keys = key.split(".", 34);
  if (keys.length > 33) throwNestingLimitExceeded();
  keys.forEach((key2, index) => {
    if (index === keys.length - 1) nestedForm[key2] = value;
    else {
      if (!nestedForm[key2] || typeof nestedForm[key2] !== "object" || Array.isArray(nestedForm[key2]) || nestedForm[key2] instanceof File) {
        if (state.count++ >= MAX_NESTED_OBJECTS) throwNestingLimitExceeded();
        nestedForm[key2] = /* @__PURE__ */ Object.create(null);
      }
      nestedForm = nestedForm[key2];
    }
  });
}, "handleParsingNestedValues");
var throwNestingLimitExceeded = /* @__PURE__ */ __name(() => {
  throw new Error("Nesting limit exceeded");
}, "throwNestingLimitExceeded");

// node_modules/hono/dist/utils/url.js
var splitPath = /* @__PURE__ */ __name((path) => {
  const paths = path.split("/");
  if (paths[0] === "") paths.shift();
  return paths;
}, "splitPath");
var splitRoutingPath = /* @__PURE__ */ __name((routePath) => {
  const { groups, path } = extractGroupsFromPath(routePath);
  const paths = splitPath(path);
  return replaceGroupMarks(paths, groups);
}, "splitRoutingPath");
var extractGroupsFromPath = /* @__PURE__ */ __name((path) => {
  const groups = [];
  path = path.replace(/\{(?:\{[\d,]+\}|[^}])+\}/g, (match2, index) => {
    const mark = `@${index}`;
    groups.push([mark, match2]);
    return mark;
  });
  return {
    groups,
    path
  };
}, "extractGroupsFromPath");
var replaceGroupMarks = /* @__PURE__ */ __name((paths, groups) => {
  for (let i = groups.length - 1; i >= 0; i--) {
    const [mark] = groups[i];
    for (let j = paths.length - 1; j >= 0; j--) if (paths[j].includes(mark)) {
      paths[j] = paths[j].replace(mark, groups[i][1]);
      break;
    }
  }
  return paths;
}, "replaceGroupMarks");
var patternCache = {};
var getPattern = /* @__PURE__ */ __name((label, next) => {
  if (label === "*") return "*";
  const match2 = label.match(/^\:([^\{\}]+)(?:\{(.+)\})?$/);
  if (match2) {
    const cacheKey = `${label}#${next}`;
    if (!patternCache[cacheKey]) {
      if (match2[2]) patternCache[cacheKey] = next && next[0] !== ":" && next[0] !== "*" ? [
        cacheKey,
        match2[1],
        new RegExp(`^(?:${match2[2]})(?=/${next})`)
      ] : [
        label,
        match2[1],
        new RegExp(`^(?:${match2[2]})$`)
      ];
      else patternCache[cacheKey] = [
        label,
        match2[1],
        true
      ];
    }
    return patternCache[cacheKey];
  }
  return null;
}, "getPattern");
var tryDecode = /* @__PURE__ */ __name((str, decoder) => {
  try {
    return decoder(str);
  } catch {
    return str.replace(/(?:%[0-9A-Fa-f]{2})+/g, (match2) => {
      try {
        return decoder(match2);
      } catch {
        return match2;
      }
    });
  }
}, "tryDecode");
var decodeURIWithPreservedPercent = /* @__PURE__ */ __name((value) => decodeURI(value.includes("%25") ? value.replace(/%25/g, "%2525") : value), "decodeURIWithPreservedPercent");
var getPath = /* @__PURE__ */ __name((request) => {
  const url = request.url;
  const start = url.charCodeAt(0) === 47 ? 0 : url.indexOf("/", url.indexOf(":") + 4);
  let i = start;
  for (; i < url.length; i++) {
    const charCode = url.charCodeAt(i);
    if (charCode === 37) {
      const queryIndex = url.indexOf("?", i);
      const hashIndex = url.indexOf("#", i);
      const end = queryIndex === -1 ? hashIndex === -1 ? void 0 : hashIndex : hashIndex === -1 ? queryIndex : Math.min(queryIndex, hashIndex);
      const path = url.slice(start, end);
      const decoded = tryDecode(path, decodeURIWithPreservedPercent);
      if (/%(?![0-9A-Fa-f]{2})/.test(path)) {
        const rewritten = new URL("http://localhost");
        rewritten.pathname = decoded.replace(/[\\\t\n\r]/g, encodeURIComponent);
        if (tryDecode(rewritten.pathname, decodeURIWithPreservedPercent) !== decoded) return tryDecode(path.replace(/%(?![0-9A-Fa-f]{2})/g, "%25"), decodeURIWithPreservedPercent);
      }
      return decoded;
    } else if (charCode === 63 || charCode === 35) break;
  }
  return url.slice(start, i);
}, "getPath");
var getPathNoStrict = /* @__PURE__ */ __name((request) => {
  const result = getPath(request);
  return result.length > 1 && result.at(-1) === "/" ? result.slice(0, -1) : result;
}, "getPathNoStrict");
var mergePath = /* @__PURE__ */ __name((base, sub, ...rest) => {
  if (rest.length) sub = mergePath(sub, ...rest);
  return `${base?.[0] === "/" ? "" : "/"}${base}${sub === "/" ? "" : `${base?.at(-1) === "/" ? "" : "/"}${sub?.[0] === "/" ? sub.slice(1) : sub}`}`;
}, "mergePath");
var tryDecodeURIComponent = /* @__PURE__ */ __name((str) => str.indexOf("%") !== -1 ? tryDecode(str, decodeURIComponent_) : str, "tryDecodeURIComponent");
var _decodeURI = /* @__PURE__ */ __name((value) => {
  if (value.indexOf("+") !== -1) value = value.replace(/\+/g, " ");
  return tryDecodeURIComponent(value);
}, "_decodeURI");
var _getQueryParam = /* @__PURE__ */ __name((url, key, multiple) => {
  const hashIndex = url.indexOf("#", 8);
  if (hashIndex !== -1) url = url.slice(0, hashIndex);
  let encoded;
  if (!multiple && key && !/[%+&=]/.test(key)) {
    const queryIndex = url.indexOf("?", 8);
    let keyIndex2 = queryIndex;
    if (keyIndex2 === -1) return;
    if (!url.startsWith(key, keyIndex2 + 1)) keyIndex2 = url.indexOf(`&${key}`, keyIndex2 + 1);
    while (keyIndex2 !== -1) {
      const trailingKeyCode = url.charCodeAt(keyIndex2 + key.length + 1);
      if (trailingKeyCode === 61 || trailingKeyCode === 38 || isNaN(trailingKeyCode)) {
        if (keyIndex2 > queryIndex && /(?:^|&)[^=&]*[%+]/.test(url.slice(queryIndex + 1, keyIndex2))) break;
        if (trailingKeyCode === 61) {
          const valueIndex = keyIndex2 + key.length + 2;
          const endIndex = url.indexOf("&", valueIndex);
          return _decodeURI(url.slice(valueIndex, endIndex === -1 ? void 0 : endIndex));
        }
        return "";
      }
      keyIndex2 = url.indexOf(`&${key}`, keyIndex2 + 1);
    }
    encoded = /[%+]/.test(url);
    if (!encoded) return;
  }
  const results = /* @__PURE__ */ Object.create(null);
  encoded ??= /[%+]/.test(url);
  let keyIndex = url.indexOf("?", 8);
  while (keyIndex !== -1) {
    const nextKeyIndex = url.indexOf("&", keyIndex + 1);
    let valueIndex = url.indexOf("=", keyIndex);
    if (valueIndex > nextKeyIndex && nextKeyIndex !== -1) valueIndex = -1;
    let name = url.slice(keyIndex + 1, valueIndex === -1 ? nextKeyIndex === -1 ? void 0 : nextKeyIndex : valueIndex);
    if (encoded) name = _decodeURI(name);
    keyIndex = nextKeyIndex;
    if (name === "") continue;
    let value;
    if (valueIndex === -1) value = "";
    else {
      value = url.slice(valueIndex + 1, nextKeyIndex === -1 ? void 0 : nextKeyIndex);
      if (encoded) value = _decodeURI(value);
    }
    if (multiple) {
      if (!(results[name] && Array.isArray(results[name]))) results[name] = [];
      results[name].push(value);
    } else results[name] ??= value;
  }
  return key ? results[key] : results;
}, "_getQueryParam");
var getQueryParam = _getQueryParam;
var getQueryParams = /* @__PURE__ */ __name((url, key) => {
  return _getQueryParam(url, key, true);
}, "getQueryParams");
var decodeURIComponent_ = decodeURIComponent;

// node_modules/hono/dist/request.js
var utf8TextRegex = /^(?:text\/|application\/(?:[\w.-]+\+)?json|application\/x-www-form-urlencoded)(?!.*charset=(?!utf-?8\b))/i;
var HonoRequest = class {
  static {
    __name(this, "HonoRequest");
  }
  raw;
  #validatedData;
  #matchResult;
  routeIndex = 0;
  path;
  bodyCache = {};
  constructor(request, path = "/", matchResult = [[]]) {
    this.raw = request;
    this.path = path;
    this.#matchResult = matchResult;
  }
  param(key) {
    return key ? this.#getDecodedParam(key) : this.#getAllDecodedParams();
  }
  #getDecodedParam(key) {
    const paramKey = this.#matchResult[0][this.routeIndex]?.[1][key];
    const param = this.#getParamValue(paramKey);
    return param && tryDecodeURIComponent(param);
  }
  #getAllDecodedParams() {
    const decoded = {};
    const keys = Object.keys(this.#matchResult[0][this.routeIndex]?.[1] ?? {});
    for (const key of keys) {
      const value = this.#getParamValue(this.#matchResult[0][this.routeIndex][1][key]);
      if (value !== void 0) decoded[key] = tryDecodeURIComponent(value);
    }
    return decoded;
  }
  #getParamValue(paramKey) {
    return this.#matchResult[1] ? this.#matchResult[1][paramKey] : paramKey;
  }
  query(key) {
    return getQueryParam(this.url, key);
  }
  queries(key) {
    return getQueryParams(this.url, key);
  }
  header(name) {
    if (name) return this.raw.headers.get(name) ?? void 0;
    const headerData = /* @__PURE__ */ Object.create(null);
    this.raw.headers.forEach((value, key) => {
      headerData[key] = value;
    });
    return headerData;
  }
  async parseBody(options) {
    return parseBody(this, options);
  }
  #cachedBody = /* @__PURE__ */ __name((key) => {
    const { bodyCache, raw: raw2 } = this;
    const cached = bodyCache[key];
    if (cached) return cached;
    const contentType = raw2.headers.get("content-type");
    if (key === "text") return bodyCache.text ??= !bodyCache.arrayBuffer && contentType && utf8TextRegex.test(contentType) ? raw2.text() : this.#cachedBody("arrayBuffer").then((buffer) => new TextDecoder().decode(buffer));
    const bytes = bodyCache.arrayBuffer ??= bodyCache.text ? bodyCache.text.then((text) => new TextEncoder().encode(text).buffer) : raw2.arrayBuffer();
    if (key === "arrayBuffer") return bytes;
    return bodyCache[key] ??= bytes.then((buffer) => new Response(buffer, { headers: contentType ? { "Content-Type": contentType } : void 0 })[key]());
  }, "#cachedBody");
  json() {
    return this.#cachedBody("text").then((text) => JSON.parse(text));
  }
  text() {
    return this.#cachedBody("text");
  }
  arrayBuffer() {
    return this.#cachedBody("arrayBuffer");
  }
  bytes() {
    return this.#cachedBody("arrayBuffer").then((buffer) => new Uint8Array(buffer));
  }
  blob() {
    return this.#cachedBody("blob");
  }
  formData() {
    return this.#cachedBody("formData");
  }
  addValidatedData(target, data) {
    (this.#validatedData ??= {})[target] = data;
  }
  valid(target) {
    return this.#validatedData?.[target];
  }
  get url() {
    return this.raw.url;
  }
  get method() {
    return this.raw.method;
  }
  get [GET_MATCH_RESULT]() {
    return this.#matchResult;
  }
};

// node_modules/hono/dist/utils/html.js
var HtmlEscapedCallbackPhase = {
  Stringify: 1,
  BeforeStream: 2,
  Stream: 3
};
var raw = /* @__PURE__ */ __name((value, callbacks) => {
  const escapedString = new String(value);
  escapedString.isEscaped = true;
  escapedString.callbacks = callbacks;
  return escapedString;
}, "raw");
var resolveCallback = /* @__PURE__ */ __name(async (str, phase, preserveCallbacks, context, buffer) => {
  if (typeof str === "object" && !(str instanceof String)) {
    if (!(str instanceof Promise)) str = str.toString();
    if (str instanceof Promise) str = await str;
  }
  const callbacks = str.callbacks;
  if (!callbacks?.length) return Promise.resolve(str);
  if (buffer) buffer[0] += str;
  else buffer = [str];
  const resStr = Promise.all(callbacks.map((c) => c({
    phase,
    buffer,
    context
  }))).then((res) => Promise.all(res.filter(Boolean).map((str2) => resolveCallback(str2, phase, false, context, buffer))).then(() => buffer[0]));
  if (preserveCallbacks) return raw(await resStr, callbacks);
  else return resStr;
}, "resolveCallback");

// node_modules/hono/dist/context.js
var TEXT_PLAIN = "text/plain; charset=UTF-8";
var setDefaultContentType = /* @__PURE__ */ __name((contentType, headers) => {
  return {
    "Content-Type": contentType,
    ...headers
  };
}, "setDefaultContentType");
var createResponseInstance = /* @__PURE__ */ __name((body, init) => new Response(body, init), "createResponseInstance");
var Context = class {
  static {
    __name(this, "Context");
  }
  #rawRequest;
  #req;
  errorHandler;
  env = {};
  #var;
  finalized = false;
  error;
  #status;
  #executionCtx;
  #res;
  #layout;
  #renderer;
  #notFoundHandler;
  #preparedHeaders;
  #matchResult;
  #path;
  constructor(req, options) {
    this.#rawRequest = req;
    if (options) {
      this.#executionCtx = options.executionCtx;
      this.env = options.env;
      this.#notFoundHandler = options.notFoundHandler;
      this.errorHandler = options.errorHandler;
      this.#path = options.path;
      this.#matchResult = options.matchResult;
    }
  }
  get req() {
    this.#req ??= new HonoRequest(this.#rawRequest, this.#path, this.#matchResult);
    return this.#req;
  }
  get event() {
    if (this.#executionCtx && "respondWith" in this.#executionCtx) return this.#executionCtx;
    else throw Error("This context has no FetchEvent");
  }
  get executionCtx() {
    if (this.#executionCtx) return this.#executionCtx;
    else throw Error("This context has no ExecutionContext");
  }
  get res() {
    return this.#res ||= createResponseInstance(null, { headers: this.#preparedHeaders ??= new Headers() });
  }
  set res(_res) {
    if (this.#res && _res) {
      _res = createResponseInstance(_res.body, _res);
      for (const [k, v] of this.#res.headers.entries()) {
        if (k === "content-type") continue;
        if (k === "set-cookie") {
          const cookies = this.#res.headers.getSetCookie();
          _res.headers.delete("set-cookie");
          for (const cookie of cookies) _res.headers.append("set-cookie", cookie);
        } else _res.headers.set(k, v);
      }
    }
    this.#res = _res;
    this.finalized = true;
  }
  get render() {
    return (...args) => {
      this.#renderer ??= (content) => this.html(content);
      return this.#renderer(...args);
    };
  }
  get setLayout() {
    return (layout) => this.#layout = layout;
  }
  get getLayout() {
    return () => this.#layout;
  }
  get setRenderer() {
    return (renderer) => {
      this.#renderer = renderer;
    };
  }
  get header() {
    return (name, value, options) => {
      if (this.finalized && !this.#res.bodyUsed) this.#res = createResponseInstance(this.#res.body, this.#res);
      const headers = this.#res ? this.#res.headers : this.#preparedHeaders ??= new Headers();
      if (value === void 0) headers.delete(name);
      else if (options?.append) headers.append(name, value);
      else headers.set(name, value);
    };
  }
  get status() {
    return (status) => {
      this.#status = status;
    };
  }
  get set() {
    return (key, value) => {
      this.#var ??= /* @__PURE__ */ new Map();
      this.#var.set(key, value);
    };
  }
  get get() {
    return (key) => {
      return this.#var ? this.#var.get(key) : void 0;
    };
  }
  get var() {
    if (!this.#var) return {};
    return Object.fromEntries(this.#var);
  }
  #newResponse(data, arg, headers) {
    let responseHeaders = this.#res ? new Headers(this.#res.headers) : this.#preparedHeaders;
    if (typeof arg === "object" && arg.headers) {
      responseHeaders ??= new Headers();
      for (const [key, value] of new Headers(arg.headers)) if (key === "set-cookie") responseHeaders.append(key, value);
      else responseHeaders.set(key, value);
    }
    if (headers) {
      if (!responseHeaders) {
        let count = 0;
        for (const k in headers) if (++count > 1 || typeof headers[k] !== "string") {
          responseHeaders = new Headers();
          break;
        }
      }
      if (responseHeaders) for (const k in headers) {
        const v = headers[k];
        if (typeof v === "string") responseHeaders.set(k, v);
        else {
          responseHeaders.delete(k);
          for (const v2 of v) responseHeaders.append(k, v2);
        }
      }
    }
    const status = typeof arg === "number" ? arg : arg?.status ?? this.#status;
    return createResponseInstance(data, {
      status,
      headers: responseHeaders ?? headers
    });
  }
  get newResponse() {
    return (...args) => this.#newResponse(...args);
  }
  get body() {
    return (data, arg, headers) => this.#newResponse(data, arg, headers);
  }
  get text() {
    return (text, arg, headers) => {
      return !this.#preparedHeaders && !this.#status && !arg && !headers && !this.finalized ? new Response(text) : this.#newResponse(text, arg, setDefaultContentType(TEXT_PLAIN, headers));
    };
  }
  get json() {
    return (object, arg, headers) => {
      const body = JSON.stringify(object);
      if (body === void 0) throw new TypeError("Value is not JSON serializable");
      return this.#newResponse(body, arg, setDefaultContentType("application/json", headers));
    };
  }
  get html() {
    return (html, arg, headers) => {
      const res = /* @__PURE__ */ __name((html2) => this.#newResponse(html2, arg, setDefaultContentType("text/html; charset=UTF-8", headers)), "res");
      return typeof html === "object" ? resolveCallback(html, HtmlEscapedCallbackPhase.Stringify, false, {}).then(res) : res(html);
    };
  }
  get redirect() {
    return (location, status) => {
      const locationString = String(location);
      this.header("Location", !/[^\x00-\xFF]/.test(locationString) ? locationString : encodeURI(locationString));
      return this.newResponse(null, status ?? 302);
    };
  }
  get notFound() {
    return () => {
      this.#notFoundHandler ??= () => createResponseInstance();
      return this.#notFoundHandler(this);
    };
  }
};

// node_modules/hono/dist/compose.js
var toError = /* @__PURE__ */ __name((err) => err instanceof Error ? err : new Error(typeof err === "string" ? err : void 0, { cause: err }), "toError");
var compose = /* @__PURE__ */ __name((middleware, onError, onNotFound) => {
  return (context, next) => {
    let index = -1;
    return dispatch(0);
    async function dispatch(i) {
      if (i <= index) throw new Error("next() called multiple times");
      index = i;
      let res;
      let isError = false;
      let handler;
      if (middleware[i]) {
        handler = middleware[i][0][0];
        context.req.routeIndex = i;
      } else handler = i === middleware.length && next || void 0;
      if (handler) try {
        res = await handler(context, () => {
          const routeIndex = context.req.routeIndex;
          return dispatch(i + 1).finally(() => context.req.routeIndex = routeIndex);
        });
      } catch (err) {
        if (onError) {
          const error = toError(err);
          context.error = error;
          res = await onError(error, context);
          isError = true;
        } else throw err;
      }
      else if (context.finalized === false && onNotFound) res = await onNotFound(context);
      if (res && (context.finalized === false || isError)) context.res = res;
      return context;
    }
    __name(dispatch, "dispatch");
  };
}, "compose");

// node_modules/hono/dist/router.js
var METHODS = [
  "get",
  "post",
  "put",
  "delete",
  "options",
  "patch",
  "query"
];
var MESSAGE_MATCHER_IS_ALREADY_BUILT = "Can not add a route since the matcher is already built.";
var UnsupportedPathError = class extends Error {
  static {
    __name(this, "UnsupportedPathError");
  }
};

// node_modules/hono/dist/utils/constants.js
var COMPOSED_HANDLER = "__COMPOSED_HANDLER";
var HANDLER_PARTS = /* @__PURE__ */ Symbol.for("hono.handlerParts");

// node_modules/hono/dist/hono-base.js
var notFoundHandler = /* @__PURE__ */ __name((c) => {
  return c.text("404 Not Found", 404);
}, "notFoundHandler");
var errorHandler = /* @__PURE__ */ __name((err, c) => {
  if ("getResponse" in err) {
    const res = err.getResponse();
    return c.newResponse(res.body, res);
  }
  console.error(err);
  return c.text("Internal Server Error", 500);
}, "errorHandler");
var Hono = class Hono2 {
  static {
    __name(this, "Hono");
  }
  get;
  post;
  put;
  delete;
  options;
  patch;
  query;
  all;
  on;
  use;
  router;
  getPath;
  _basePath = "/";
  #path = "/";
  routes = [];
  constructor(options = {}) {
    [...METHODS, "all"].forEach((method) => {
      this[method] = (args1, ...args) => {
        const methodName = method.toUpperCase();
        if (typeof args1 === "string") this.#path = args1;
        else this.#addRoute(methodName, this.#path, args1);
        args.forEach((handler) => {
          this.#addRoute(methodName, this.#path, handler);
        });
        return this;
      };
    });
    this.on = (method, path, ...handlers) => {
      for (const p of [path].flat()) {
        this.#path = p;
        for (const m of [method].flat()) {
          const methodName = m.toUpperCase();
          for (const handler of handlers) this.#addRoute(methodName, this.#path, handler);
        }
      }
      return this;
    };
    this.use = (arg1, ...handlers) => {
      if (typeof arg1 === "string") this.#path = arg1;
      else {
        this.#path = "*";
        handlers.unshift(arg1);
      }
      handlers.forEach((handler) => {
        this.#addRoute("ALL", this.#path, handler);
      });
      return this;
    };
    const { strict, ...optionsWithoutStrict } = options;
    Object.assign(this, optionsWithoutStrict);
    this.getPath = strict ?? true ? options.getPath ?? getPath : getPathNoStrict;
  }
  #clone() {
    const clone = new Hono2({
      router: this.router,
      getPath: this.getPath
    });
    clone.errorHandler = this.errorHandler;
    clone.#notFoundHandler = this.#notFoundHandler;
    clone.routes = this.routes;
    return clone;
  }
  #notFoundHandler = notFoundHandler;
  errorHandler = errorHandler;
  route(path, app2) {
    const subApp = this.basePath(path);
    app2.routes.map((r) => {
      let handler;
      if (app2.errorHandler === errorHandler) handler = r.handler;
      else {
        handler = /* @__PURE__ */ __name(async (c, next) => {
          const writable = c;
          const outer = c.errorHandler;
          writable.errorHandler = app2.errorHandler;
          try {
            return (await compose([], app2.errorHandler)(c, () => r.handler(c, next))).res;
          } finally {
            writable.errorHandler = outer;
          }
        }, "handler");
        handler[COMPOSED_HANDLER] = r.handler;
      }
      subApp.#addRoute(r.method, r.path, handler, r.basePath);
    });
    return this;
  }
  basePath(path) {
    const subApp = this.#clone();
    subApp._basePath = mergePath(this._basePath, path);
    return subApp;
  }
  onError = /* @__PURE__ */ __name((handler) => {
    this.errorHandler = handler;
    return this;
  }, "onError");
  notFound = /* @__PURE__ */ __name((handler) => {
    this.#notFoundHandler = handler;
    return this;
  }, "notFound");
  #addRoute(method, path, handler, baseRoutePath) {
    const parts = handler[HANDLER_PARTS];
    if (parts) {
      parts.forEach((part) => this.#addRoute(method, path, part, baseRoutePath));
      return;
    }
    path = mergePath(this._basePath, path);
    const r = {
      basePath: baseRoutePath !== void 0 ? mergePath(this._basePath, baseRoutePath) : this._basePath,
      path,
      method,
      handler
    };
    this.router.add(method, path, [handler, r]);
    this.routes.push(r);
  }
  #handleError(err, c) {
    const error = toError(err);
    c.error = error;
    return this.errorHandler(error, c);
  }
  #dispatch(request, executionCtx, env, method) {
    if (method === "HEAD") return (async () => new Response(null, await this.#dispatch(request, executionCtx, env, "GET")))();
    const path = this.getPath(request, { env });
    const matchResult = this.router.match(method, path);
    const c = new Context(request, {
      path,
      matchResult,
      env,
      executionCtx,
      notFoundHandler: this.#notFoundHandler,
      errorHandler: this.errorHandler
    });
    if (matchResult[0].length === 1) {
      let res;
      try {
        res = matchResult[0][0][0][0](c, async () => {
          c.res = await this.#notFoundHandler(c);
        });
      } catch (err) {
        return this.#handleError(err, c);
      }
      return res instanceof Promise ? res.then((resolved) => resolved || (c.finalized ? c.res : this.#notFoundHandler(c))).catch((err) => this.#handleError(err, c)) : res ?? this.#notFoundHandler(c);
    }
    const composed = compose(matchResult[0], this.errorHandler, this.#notFoundHandler);
    return (async () => {
      try {
        const context = await composed(c);
        if (!context.finalized) throw new Error("Context is not finalized. Did you forget to return a Response object or `await next()`?");
        return context.res;
      } catch (err) {
        return this.#handleError(err, c);
      }
    })();
  }
  fetch = /* @__PURE__ */ __name((request, ...rest) => {
    return this.#dispatch(request, rest[1], rest[0], request.method);
  }, "fetch");
  request = /* @__PURE__ */ __name((input, requestInit, Env, executionCtx) => {
    if (input instanceof Request) return this.fetch(requestInit ? new Request(input, requestInit) : input, Env, executionCtx);
    input = input.toString();
    return this.fetch(new Request(/^https?:\/\//.test(input) ? input : `http://localhost${mergePath("/", input)}`, requestInit), Env, executionCtx);
  }, "request");
};

// node_modules/hono/dist/router/utils.js
var createNullObject = /* @__PURE__ */ __name(() => /* @__PURE__ */ Object.create(null), "createNullObject");
var checkOptionalParameter = /* @__PURE__ */ __name((path) => {
  if (path.charCodeAt(path.length - 1) !== 63 || !path.includes(":")) return null;
  const segments = path.split("/");
  const results = [];
  let basePath = "";
  segments.forEach((segment) => {
    if (segment !== "" && !/\:/.test(segment)) basePath += "/" + segment;
    else if (/\:/.test(segment)) {
      if (segment.charCodeAt(segment.length - 1) === 63) {
        if (basePath.endsWith("*")) throw new UnsupportedPathError(path);
        if (results.length === 0 && basePath === "") results.push("/");
        else results.push(basePath);
        const optionalSegment = segment.slice(0, -1);
        basePath += "/" + optionalSegment;
        results.push(basePath);
      } else basePath += "/" + segment;
    }
  });
  return results.filter((v, i, a) => a.indexOf(v) === i);
}, "checkOptionalParameter");

// node_modules/hono/dist/router/reg-exp-router/matcher.js
var emptyParam = [];
function match(method, path) {
  const matchers = this.buildAllMatchers();
  const match2 = /* @__PURE__ */ __name(((method2, path2) => {
    const matcher = matchers[method2] || matchers["ALL"];
    const staticMatch = matcher[2][path2];
    if (staticMatch) return staticMatch;
    const match3 = path2.match(matcher[0]);
    if (!match3) return [[], emptyParam];
    const index = match3.indexOf("", 1);
    return [matcher[1][index], match3];
  }), "match");
  this.match = match2;
  return match2(method, path);
}
__name(match, "match");

// node_modules/hono/dist/router/reg-exp-router/node.js
var LABEL_REG_EXP_STR = "[^/]+";
var ONLY_WILDCARD_REG_EXP_STR = "[^]*";
var PREFIXED_WILDCARD_REG_EXP_STR = "[^/]*";
var TAIL_WILDCARD_REG_EXP_STR = "(?:|/[^]*)";
var PATH_ERROR = /* @__PURE__ */ Symbol();
var regExpMetaChars = /* @__PURE__ */ new Set(".\\+*[^]$()");
function compareKey(a, b) {
  if (a.length === 1) return b.length === 1 ? a < b ? -1 : 1 : -1;
  if (b.length === 1) return 1;
  if (a === "[^]*" || a === "(?:|/[^]*)") return b === "[^]*" ? -1 : 1;
  else if (b === "[^]*" || b === "(?:|/[^]*)") return -1;
  if (a === "[^/]+") return 1;
  else if (b === "[^/]+") return -1;
  return a.length === b.length ? a < b ? -1 : 1 : b.length - a.length;
}
__name(compareKey, "compareKey");
var Node = class Node2 {
  static {
    __name(this, "Node");
  }
  #index;
  #varIndex;
  #children = createNullObject();
  insert(tokens, index, paramMap, context, keys) {
    let node = this;
    for (let i = 0, len = tokens.length; i < len; i++) {
      const token = tokens[i];
      const pattern = token.length === 1 ? token === "*" ? i === len - 1 ? [
        "",
        "",
        ONLY_WILDCARD_REG_EXP_STR
      ] : tokens[i + 1][0] !== "/" ? null : tokens[i - 1] === "/" ? [
        "",
        "",
        LABEL_REG_EXP_STR
      ] : [
        "",
        "",
        PREFIXED_WILDCARD_REG_EXP_STR
      ] : null : token === "/*" ? [
        "",
        "",
        TAIL_WILDCARD_REG_EXP_STR
      ] : token.match(/^\:([^\{\}]+)(?:\{(.+)\})?$/);
      let nextNode;
      if (pattern) {
        const name = pattern[1];
        let regexpStr = pattern[2] || "[^/]+";
        if (name && pattern[2]) {
          if (regexpStr.startsWith("^")) throw PATH_ERROR;
          if (new RegExp(regexpStr).test("")) throw PATH_ERROR;
          regexpStr = regexpStr.replace(/^\((?!\?:)(?=[^)]+\)$)/, "(?:");
          if (/\((?!\?:)/.test(regexpStr)) throw PATH_ERROR;
          if (regexpStr.length === 1 && regExpMetaChars.has(regexpStr)) throw PATH_ERROR;
        }
        keys.push(regexpStr);
        nextNode = node.#children[regexpStr];
        if (!nextNode) {
          if (regexpStr !== "[^]*" && (regexpStr !== "(?:|/[^]*)" || node.#children["[^/]*"])) {
            for (const k in node.#children) if ((regexpStr.length > 1 || k.length > 1) && k !== "[^]*" && (k !== "(?:|/[^]*)" || regexpStr === "[^/]*")) throw PATH_ERROR;
          }
          nextNode = node.#children[regexpStr] = new Node2();
        }
        if (name !== "") {
          nextNode.#varIndex ??= context.varIndex++;
          paramMap.push([name, nextNode.#varIndex]);
        }
      } else {
        keys.push(token);
        nextNode = node.#children[token];
        if (!nextNode) {
          for (const k in node.#children) if (k.length > 1 && k !== "[^]*" && k !== "(?:|/[^]*)") throw PATH_ERROR;
          nextNode = node.#children[token] = new Node2();
        }
      }
      node = nextNode;
    }
    if (node.#index !== void 0) throw PATH_ERROR;
    node.#index = index;
  }
  buildRegExpStr() {
    const strList = Object.keys(this.#children).sort(compareKey).map((k) => {
      const c = this.#children[k];
      const childStr = c.buildRegExpStr();
      return childStr === "" ? "" : (typeof c.#varIndex === "number" ? `(${k})@${c.#varIndex}` : regExpMetaChars.has(k) ? `\\${k}` : k) + childStr;
    }).filter(Boolean);
    if (typeof this.#index === "number" && this.#index !== -1) strList.unshift(`#${this.#index}`);
    if (strList.length === 0) return "";
    if (strList.length === 1) return strList[0];
    return "(?:" + strList.join("|") + ")";
  }
};

// node_modules/hono/dist/router/reg-exp-router/trie.js
var Trie = class {
  static {
    __name(this, "Trie");
  }
  #context = { varIndex: 0 };
  #root = new Node();
  #index = 0;
  paths = createNullObject();
  insert(path, isStatic) {
    const keys = [];
    if (isStatic) {
      this.#root.insert(path.split(""), -1, [], this.#context, keys);
      this.paths[path] = [
        -1,
        [],
        keys
      ];
      return;
    }
    const paramAssoc = [];
    const groups = [];
    let markedPath = path;
    for (let i = 0; ; ) {
      let replaced = false;
      markedPath = markedPath.replace(/\{(?:\{[\d,]+\}|[^}])+\}/g, (m) => {
        const mark = `@\\${i}`;
        groups[i] = [mark, m];
        i++;
        replaced = true;
        return mark;
      });
      if (!replaced) break;
    }
    const tokens = markedPath.match(/(?::[^\/]+)|(?:\/\*$)|./gs) || [];
    for (let i = groups.length - 1; i >= 0; i--) {
      const [mark] = groups[i];
      for (let j = tokens.length - 1; j >= 0; j--) if (tokens[j].indexOf(mark) !== -1) {
        tokens[j] = tokens[j].replace(mark, groups[i][1]);
        break;
      }
    }
    this.#root.insert(tokens, this.#index, paramAssoc, this.#context, keys);
    this.paths[path] = [
      this.#index++,
      paramAssoc,
      keys
    ];
  }
  buildRegExp() {
    let regexp = this.#root.buildRegExpStr();
    if (regexp === "") return [
      /^$/,
      [],
      []
    ];
    let captureIndex = 0;
    const indexReplacementMap = [];
    const paramReplacementMap = [];
    regexp = regexp.replace(/#(\d+)|@(\d+)|\.\*\$/g, (_, handlerIndex, paramIndex) => {
      if (handlerIndex !== void 0) {
        indexReplacementMap[++captureIndex] = Number(handlerIndex);
        return "$()";
      }
      if (paramIndex !== void 0) {
        paramReplacementMap[Number(paramIndex)] = ++captureIndex;
        return "";
      }
      return "";
    });
    return [
      new RegExp(`^${regexp}`),
      indexReplacementMap,
      paramReplacementMap
    ];
  }
};

// node_modules/hono/dist/router/reg-exp-router/router.js
function endsWithWildcard(keys) {
  const tail = keys[keys.length - 1];
  return tail === "[^]*" || tail === "(?:|/[^]*)";
}
__name(endsWithWildcard, "endsWithWildcard");
function covers(wildcard, target) {
  const last = wildcard.length - 1;
  for (let i = 0; i < last; i++) if (wildcard[i] !== target[i]) return i === last - 1 && wildcard[i] === "[^/]*" && target.length === i;
  return wildcard[last] === "[^]*" || target.length === last || target[last] === "/";
}
__name(covers, "covers");
var RegExpRouter = class {
  static {
    __name(this, "RegExpRouter");
  }
  name = "RegExpRouter";
  #handlers;
  #tries;
  constructor() {
    this.#handlers = { ["ALL"]: [] };
    this.#tries = { ["ALL"]: new Trie() };
  }
  #insertPath(method, path) {
    try {
      this.#tries[method].insert(path, !/\*|\/:/.test(path));
    } catch (e) {
      throw e === PATH_ERROR ? new UnsupportedPathError(path) : e;
    }
  }
  add(method, path, handler) {
    const handlers = this.#handlers;
    if (!handlers) throw new Error(MESSAGE_MATCHER_IS_ALREADY_BUILT);
    const tries = this.#tries;
    if (!handlers[method]) {
      tries[method] = new Trie();
      handlers[method] = [...handlers["ALL"]];
      for (const p in tries["ALL"].paths) this.#insertPath(method, p);
    }
    if (path === "/*") path = "*";
    const methods = method === "ALL" ? Object.keys(handlers) : [method];
    const paths = checkOptionalParameter(path) || [path];
    for (const path2 of paths) for (const m of methods) {
      if (!tries[m].paths[path2]) this.#insertPath(m, path2);
      handlers[m].push([handler, path2]);
    }
  }
  match = match;
  buildAllMatchers() {
    const matchers = createNullObject();
    for (const method of Object.keys(this.#handlers)) matchers[method] = this.#buildMatcher(method);
    this.#handlers = this.#tries = void 0;
    return matchers;
  }
  #buildMatcher(method) {
    const handlers = this.#handlers[method];
    const trie = this.#tries[method];
    const staticMap = createNullObject();
    const handlerData = [];
    const [regexp, indexReplacementMap, paramReplacementMap] = trie.buildRegExp();
    const own = createNullObject();
    const entries = handlers.map(([h, p], i) => {
      (own[p] ??= []).push(i);
      return [h, trie.paths[p][1].reduceRight((map, [key, varIndex]) => {
        map[key] = paramReplacementMap[varIndex];
        return map;
      }, createNullObject())];
    });
    const wildcards = Object.keys(own).filter((p) => endsWithWildcard(trie.paths[p][2]));
    for (const path in trie.paths) {
      const [index, , keys] = trie.paths[path];
      const indexes = [...own[path]];
      for (const p of wildcards) if (p !== path && covers(trie.paths[p][2], keys)) indexes.push(...own[p]);
      const data = indexes.sort((a, b) => a - b).map((i) => entries[i]);
      if (index === -1) {
        const last = Math.max(-1, ...data.flatMap(([, map]) => Object.values(map)));
        staticMap[path] = [data, last === -1 ? emptyParam : path.match(regexp).slice(0, last + 1)];
      } else handlerData[index] = data;
    }
    return [
      regexp,
      indexReplacementMap.map((i) => handlerData[i]),
      staticMap
    ];
  }
};

// node_modules/hono/dist/router/smart-router/router.js
var SmartRouter = class {
  static {
    __name(this, "SmartRouter");
  }
  name = "SmartRouter";
  #routers = [];
  #routes = [];
  constructor(init) {
    this.#routers = init.routers;
  }
  add(method, path, handler) {
    if (!this.#routes) throw new Error(MESSAGE_MATCHER_IS_ALREADY_BUILT);
    this.#routes.push([
      method,
      path,
      handler
    ]);
  }
  match(method, path) {
    if (!this.#routes) throw new Error("Fatal error");
    const routers = this.#routers;
    const routes = this.#routes;
    const len = routers.length;
    let i = 0;
    let res;
    for (; i < len; i++) {
      const router = routers[i];
      try {
        for (let i2 = 0, len2 = routes.length; i2 < len2; i2++) router.add(...routes[i2]);
        res = router.match(method, path);
      } catch (e) {
        if (e instanceof UnsupportedPathError) continue;
        throw e;
      }
      this.match = router.match.bind(router);
      this.#routers = [router];
      this.#routes = void 0;
      break;
    }
    if (i === len) throw new Error("Fatal error");
    this.name = `SmartRouter + ${this.activeRouter.name}`;
    return res;
  }
  get activeRouter() {
    if (this.#routes || this.#routers.length !== 1) throw new Error("No active router has been determined yet.");
    return this.#routers[0];
  }
};

// node_modules/hono/dist/router/trie-router/node.js
var emptyParams = createNullObject();
var order = 0;
var Node3 = class Node4 {
  static {
    __name(this, "Node");
  }
  #methods = [];
  #children = createNullObject();
  #patterns = [];
  #pattern;
  #params = emptyParams;
  insert(method, path, handler) {
    let curNode = this;
    const parts = splitRoutingPath(path);
    const possibleKeys = /* @__PURE__ */ new Set();
    let i = 0;
    for (const p of parts) {
      const nextP = parts[++i];
      const pattern = getPattern(p, nextP) || (p && p.indexOf("*") === p.length - 1 ? p : null);
      const isParam = Array.isArray(pattern);
      const key = isParam ? pattern[0] : pattern || p;
      const child = curNode.#children[key] ||= new Node4();
      if (pattern && !child.#pattern) {
        child.#pattern = pattern;
        curNode.#patterns.push(child);
      }
      curNode = child;
      if (isParam) possibleKeys.add(pattern[1]);
    }
    const methodMap = createNullObject();
    methodMap[method] = {
      handler,
      possibleKeys: [...possibleKeys],
      score: ++order
    };
    curNode.#methods.push(methodMap);
  }
  #pushHandlerSets(handlerSets, node, method, nodeParams, params) {
    for (let i = 0, len = node.#methods.length; i < len; i++) {
      const m = node.#methods[i];
      const handlerSet = m[method] || m["ALL"];
      if (handlerSet) {
        handlerSet.params = createNullObject();
        handlerSets.push(handlerSet);
        for (let i2 = 0, len2 = handlerSet.possibleKeys.length; i2 < len2; i2++) {
          const key = handlerSet.possibleKeys[i2];
          handlerSet.params[key] = params?.[key] && !i2 ? params[key] : nodeParams[key] ?? params?.[key];
        }
      }
    }
  }
  search(method, path) {
    const handlerSets = [];
    this.#params = emptyParams;
    let curNodes = [this];
    const parts = splitPath(path);
    const curNodesQueue = [];
    const len = parts.length;
    let partOffsets = null;
    for (let i = 0; i < len; i++) {
      const part = parts[i];
      const isLast = i === len - 1;
      const tempNodes = [];
      for (let j = 0, len2 = curNodes.length; j < len2; j++) {
        const node = curNodes[j];
        const nextNode = node.#children[part];
        if (nextNode && nextNode.#pattern === void 0) {
          nextNode.#params = node.#params;
          if (isLast) {
            if (nextNode.#children["*"]) this.#pushHandlerSets(handlerSets, nextNode.#children["*"], method, node.#params);
            this.#pushHandlerSets(handlerSets, nextNode, method, node.#params);
          } else tempNodes.push(nextNode);
        }
        for (const child of node.#patterns) {
          const pattern = child.#pattern;
          const params = node.#params === emptyParams ? {} : { ...node.#params };
          if (typeof pattern === "string") {
            if (pattern === "*" || part.startsWith(pattern.slice(0, -1))) {
              this.#pushHandlerSets(handlerSets, child, method, node.#params);
              if (pattern !== "*" || part !== "") {
                if (isLast && child.#children["*"]) this.#pushHandlerSets(handlerSets, child.#children["*"], method, node.#params);
                child.#params = params;
                tempNodes.push(child);
              }
            }
            continue;
          }
          const [, name, matcher] = pattern;
          if (!part && matcher === true) continue;
          if (matcher !== true) {
            if (!partOffsets) {
              partOffsets = [];
              let offset = path[0] === "/" ? 1 : 0;
              for (let p = 0; p < len; p++) {
                partOffsets[p] = offset;
                offset += parts[p].length + 1;
              }
            }
            const restPathString = path.slice(partOffsets[i]);
            const m = matcher.exec(restPathString);
            if (m) {
              if (!Object.hasOwn(params, name)) params[name] = m[0];
              this.#pushHandlerSets(handlerSets, child, method, node.#params, params);
              if (m[0].length === restPathString.length && child.#children["*"]) this.#pushHandlerSets(handlerSets, child.#children["*"], method, node.#params, params);
              for (const _ in child.#children) {
                child.#params = params;
                const componentCount = m[0].match(/\//g)?.length ?? 0;
                (curNodesQueue[componentCount] ||= []).push(child);
                break;
              }
              continue;
            }
          }
          if (matcher === true || matcher.test(part)) {
            if (!Object.hasOwn(params, name)) params[name] = part;
            if (isLast) {
              this.#pushHandlerSets(handlerSets, child, method, params, node.#params);
              if (child.#children["*"]) this.#pushHandlerSets(handlerSets, child.#children["*"], method, params, node.#params);
            } else {
              child.#params = params;
              tempNodes.push(child);
            }
          }
        }
      }
      const shifted = curNodesQueue.shift();
      curNodes = shifted ? tempNodes.concat(shifted) : tempNodes;
    }
    if (handlerSets[1]) handlerSets.sort((a, b) => {
      return a.score - b.score;
    });
    return [handlerSets.map(({ handler, params }) => [handler, params])];
  }
};

// node_modules/hono/dist/router/trie-router/router.js
var TrieRouter = class {
  static {
    __name(this, "TrieRouter");
  }
  name = "TrieRouter";
  #node = new Node3();
  add(method, path, handler) {
    for (const result of checkOptionalParameter(path) || [path]) this.#node.insert(method, result, handler);
  }
  match(method, path) {
    return this.#node.search(method, path);
  }
};

// node_modules/hono/dist/hono.js
var Hono3 = class extends Hono {
  static {
    __name(this, "Hono");
  }
  constructor(options = {}) {
    super(options);
    this.router = options.router ?? new SmartRouter({ routers: [new RegExpRouter(), new TrieRouter()] });
  }
};

// node_modules/hono/dist/middleware/cors/index.js
var cors = /* @__PURE__ */ __name((options) => {
  const opts = {
    origin: "*",
    allowMethods: [
      "GET",
      "HEAD",
      "PUT",
      "POST",
      "DELETE",
      "PATCH",
      "QUERY"
    ],
    allowHeaders: [],
    exposeHeaders: [],
    ...options
  };
  const exposeHeadersStr = opts.exposeHeaders?.length ? opts.exposeHeaders.join(",") : void 0;
  const allowHeadersStr = opts.allowHeaders?.length ? opts.allowHeaders.join(",") : void 0;
  const findAllowOrigin = ((optsOrigin) => {
    if (typeof optsOrigin === "string") {
      if (optsOrigin === "*") return () => optsOrigin;
      else return (origin) => optsOrigin === origin ? origin : null;
    } else if (typeof optsOrigin === "function") return optsOrigin;
    else return (origin) => optsOrigin.includes(origin) ? origin : null;
  })(opts.origin);
  const findAllowMethods = ((optsAllowMethods) => {
    if (typeof optsAllowMethods === "function") return async (origin, c) => (await optsAllowMethods(origin, c)).join(",");
    else if (Array.isArray(optsAllowMethods)) {
      const methodsStr = optsAllowMethods.join(",");
      return () => methodsStr;
    } else return () => "";
  })(opts.allowMethods);
  return /* @__PURE__ */ __name(async function cors2(c, next) {
    function set(key, value) {
      c.res.headers.set(key, value);
    }
    __name(set, "set");
    const allowOrigin = await findAllowOrigin(c.req.header("origin") || "", c);
    if (allowOrigin) set("Access-Control-Allow-Origin", allowOrigin);
    if (opts.credentials) set("Access-Control-Allow-Credentials", "true");
    if (exposeHeadersStr) set("Access-Control-Expose-Headers", exposeHeadersStr);
    if (c.req.method === "OPTIONS") {
      if (opts.origin !== "*") c.res.headers.append("Vary", "Origin");
      if (opts.maxAge != null) set("Access-Control-Max-Age", opts.maxAge.toString());
      const allowMethods = await findAllowMethods(c.req.header("origin") || "", c);
      if (allowMethods) set("Access-Control-Allow-Methods", allowMethods);
      let headersStr = allowHeadersStr;
      if (!headersStr) {
        const requestHeaders = c.req.header("Access-Control-Request-Headers");
        if (requestHeaders) headersStr = requestHeaders.split(",").map((h) => h.trim()).join(",");
      }
      if (headersStr) {
        set("Access-Control-Allow-Headers", headersStr);
        c.res.headers.append("Vary", "Access-Control-Request-Headers");
      }
      c.res.headers.delete("Content-Length");
      c.res.headers.delete("Content-Type");
      return new Response(null, {
        headers: c.res.headers,
        status: 204,
        statusText: "No Content"
      });
    }
    await next();
    if (opts.origin !== "*") c.header("Vary", "Origin", { append: true });
  }, "cors");
}, "cors");

// src/services/curriculumAccess.ts
function validateSelection(tree, selection) {
  if (!selection) return { ok: false, reason: "missing" };
  if (selection.level === "university") return { ok: true, kind: "university" };
  if (selection.level !== "school") return { ok: false, reason: "missing" };
  const stage = (selection.stage || "").trim();
  const className = (selection.className || "").trim();
  if (!stage || !className) return { ok: false, reason: "missing" };
  const stageEntry = (tree.stages || []).find((s) => s.stage === stage);
  if (!stageEntry) return { ok: false, reason: "unknown-stage" };
  const classEntry = (stageEntry.classes || []).find((c) => c.className === className);
  if (!classEntry) return { ok: false, reason: "unknown-class" };
  return { ok: true, kind: "school", stage: stageEntry.stage, className: classEntry.className };
}
__name(validateSelection, "validateSelection");
function resolveCurriculumAccess(tree, selection) {
  if (selection && selection.level === "university") {
    return { allowed: false, reason: "university" };
  }
  const validated = validateSelection(tree, selection);
  if (validated.ok && validated.kind === "school") {
    return { allowed: true, stage: validated.stage, className: validated.className };
  }
  if (validated.ok) return { allowed: false, reason: "university" };
  return {
    allowed: false,
    reason: validated.reason === "missing" ? "missing-selection" : "invalid-selection"
  };
}
__name(resolveCurriculumAccess, "resolveCurriculumAccess");
function filterCurriculumTree(tree, access) {
  if (!access.allowed) {
    return { totalSubjects: 0, updatedAt: tree.updatedAt, stages: [] };
  }
  const stages = (tree.stages || []).filter((s) => s.stage === access.stage).map((s) => ({
    ...s,
    classes: (s.classes || []).filter((c) => c.className === access.className).map((c) => ({ ...c, subjects: c.subjects || [] }))
  })).filter((s) => s.classes.length > 0);
  const totalSubjects = stages.reduce(
    (sum, s) => sum + s.classes.reduce((n, c) => n + c.subjects.length, 0),
    0
  );
  return { totalSubjects, updatedAt: tree.updatedAt, stages };
}
__name(filterCurriculumTree, "filterCurriculumTree");
function canReadSubjectPath(subjectPath, access) {
  if (!access.allowed) return false;
  const [stage, className] = String(subjectPath || "").split("/");
  return stage === access.stage && className === access.className;
}
__name(canReadSubjectPath, "canReadSubjectPath");

// src/services/accounts.ts
function publicProfile(account) {
  return {
    id: account.id,
    email: account.email,
    verified: Boolean(account.email_verified),
    level: account.level || null,
    lockedStage: account.locked_stage || null,
    lockedClass: account.locked_class || null,
    lockedAt: account.locked_at || null,
    onboarded: Boolean(account.locked_at)
  };
}
__name(publicProfile, "publicProfile");
async function getAccountById(env, id) {
  return env.DB.prepare("SELECT * FROM accounts WHERE id = ?").bind(id).first();
}
__name(getAccountById, "getAccountById");
async function getAccountByEmail(env, email) {
  return env.DB.prepare("SELECT * FROM accounts WHERE email = ?").bind(email.trim().toLowerCase()).first();
}
__name(getAccountByEmail, "getAccountByEmail");
async function ensureSyntheticAccount(env, email, verified = true) {
  const normalized = email.trim().toLowerCase();
  const existing = await getAccountByEmail(env, normalized);
  if (existing) return existing;
  const id = crypto.randomUUID();
  await env.DB.prepare(
    "INSERT INTO accounts (id, email, email_verified) VALUES (?, ?, ?)"
  ).bind(id, normalized, verified ? 1 : 0).run();
  const created = await getAccountById(env, id);
  if (!created) throw new Error("Failed to create synthetic account.");
  return created;
}
__name(ensureSyntheticAccount, "ensureSyntheticAccount");
async function lockCurriculumSelection(env, accountId, tree, selection) {
  const account = await getAccountById(env, accountId);
  if (!account) return { status: "not-found" };
  if (account.locked_at) return { status: "already-locked", account };
  if (!account.email_verified) return { status: "invalid", reason: "email-not-verified" };
  const validated = validateSelection(tree, selection);
  if (!validated.ok) return { status: "invalid", reason: validated.reason };
  const level = validated.kind;
  const stage = validated.kind === "school" ? validated.stage : null;
  const className = validated.kind === "school" ? validated.className : null;
  const res = await env.DB.prepare(
    `UPDATE accounts
        SET level = ?, locked_stage = ?, locked_class = ?, locked_at = datetime('now')
      WHERE id = ? AND locked_at IS NULL AND email_verified = 1`
  ).bind(level, stage, className, accountId).run();
  const changed = Number(res.meta?.changes || 0);
  const fresh = await getAccountById(env, accountId);
  if (!fresh) return { status: "not-found" };
  if (changed === 0) return { status: "already-locked", account: fresh };
  return { status: "locked", account: fresh };
}
__name(lockCurriculumSelection, "lockCurriculumSelection");
function accessForAccount(tree, account) {
  if (!account || !account.locked_at) {
    return { allowed: false, reason: "missing-selection" };
  }
  return resolveCurriculumAccess(tree, {
    level: account.level === "university" ? "university" : "school",
    stage: account.locked_stage || void 0,
    className: account.locked_class || void 0
  });
}
__name(accessForAccount, "accessForAccount");

// src/services/sessionAuth.ts
var SESSION_COOKIE = "lysna_session";
var SESSION_TTL_SECONDS = 3 * 60 * 60;
function db(env) {
  return env.DB;
}
__name(db, "db");
function toHex(buffer) {
  return Array.from(new Uint8Array(buffer)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
__name(toHex, "toHex");
async function hashToken(token) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return toHex(digest);
}
__name(hashToken, "hashToken");
function randomToken() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
}
__name(randomToken, "randomToken");
function parseCookie(cookieHeader, name) {
  if (!cookieHeader) return void 0;
  for (const part of cookieHeader.split(";")) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    if (part.slice(0, eq).trim() === name) {
      return decodeURIComponent(part.slice(eq + 1).trim());
    }
  }
  return void 0;
}
__name(parseCookie, "parseCookie");
async function issueSessionCookie(env, accountId, meta = {}) {
  const token = randomToken();
  const id = await hashToken(token);
  const now = Date.now();
  const expiresAt = new Date(now + SESSION_TTL_SECONDS * 1e3).toISOString();
  await db(env).prepare("DELETE FROM auth_sessions WHERE expires_at <= ?").bind(new Date(now).toISOString()).run();
  await db(env).prepare(
    `INSERT INTO auth_sessions (id, account_id, created_at, expires_at, last_seen_at, user_agent, ip)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).bind(
    id,
    accountId,
    new Date(now).toISOString(),
    expiresAt,
    new Date(now).toISOString(),
    meta.userAgent || null,
    meta.ip || null
  ).run();
  return `${SESSION_COOKIE}=${token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${SESSION_TTL_SECONDS}`;
}
__name(issueSessionCookie, "issueSessionCookie");
function clearSessionCookie() {
  return `${SESSION_COOKIE}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`;
}
__name(clearSessionCookie, "clearSessionCookie");
async function readSession(env, cookieHeader) {
  const token = parseCookie(cookieHeader, SESSION_COOKIE);
  if (!token) return null;
  const id = await hashToken(token);
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  const row = await db(env).prepare("SELECT account_id FROM auth_sessions WHERE id = ? AND expires_at > ?").bind(id, nowIso).first();
  if (!row) {
    await db(env).prepare("DELETE FROM auth_sessions WHERE id = ?").bind(id).run();
    return null;
  }
  await db(env).prepare(
    "UPDATE auth_sessions SET last_seen_at = ? WHERE id = ? AND julianday(last_seen_at) < julianday('now', '-5 minutes')"
  ).bind(nowIso, id).run();
  return row.account_id;
}
__name(readSession, "readSession");
async function destroySession(env, cookieHeader) {
  const token = parseCookie(cookieHeader, SESSION_COOKIE);
  if (token) {
    const id = await hashToken(token);
    await db(env).prepare("DELETE FROM auth_sessions WHERE id = ?").bind(id).run();
  }
  return clearSessionCookie();
}
__name(destroySession, "destroySession");

// src/services/passwords.ts
var SCHEME = "pbkdf2-sha256";
var ITERATIONS = 1e5;
var KEY_BYTES = 32;
function toHex2(buffer) {
  return Array.from(new Uint8Array(buffer)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
__name(toHex2, "toHex");
function fromHex(hex) {
  const out = new Uint8Array(Math.floor(hex.length / 2));
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}
__name(fromHex, "fromHex");
async function derive(password, salt, iterations) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  return crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
    key,
    KEY_BYTES * 8
  );
}
__name(derive, "derive");
async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const bits = await derive(password, salt, ITERATIONS);
  return `${SCHEME}$${ITERATIONS}$${toHex2(salt.buffer)}$${toHex2(bits)}`;
}
__name(hashPassword, "hashPassword");
async function verifyPassword(password, stored) {
  if (!stored) return false;
  const [scheme, iterStr, saltHex, hashHex] = stored.split("$");
  if (scheme !== SCHEME || !saltHex || !hashHex) return false;
  const iterations = Number(iterStr);
  if (!Number.isInteger(iterations) || iterations < 1) return false;
  const expected = fromHex(hashHex);
  const actual = new Uint8Array(await derive(password, fromHex(saltHex), iterations));
  if (actual.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < actual.length; i++) diff |= actual[i] ^ expected[i];
  return diff === 0;
}
__name(verifyPassword, "verifyPassword");

// src/services/testAuth.ts
var TEST_SESSION_COOKIE = "lysna_test_session";
function testEnv(env) {
  return env;
}
__name(testEnv, "testEnv");
function isTestAuthEnabled(env) {
  return String(testEnv(env).TEST_AUTH || "") === "1";
}
__name(isTestAuthEnabled, "isTestAuthEnabled");
function sessionSecret(env) {
  return String(testEnv(env).TEST_SESSION_SECRET || "");
}
__name(sessionSecret, "sessionSecret");
function toHex3(buffer) {
  return Array.from(new Uint8Array(buffer)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
__name(toHex3, "toHex");
async function signSessionValue(secret, accountId) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(accountId));
  return toHex3(sig);
}
__name(signSessionValue, "signSessionValue");
function parseCookie2(cookieHeader, name) {
  if (!cookieHeader) return void 0;
  for (const part of cookieHeader.split(";")) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    if (part.slice(0, eq).trim() === name) {
      return decodeURIComponent(part.slice(eq + 1).trim());
    }
  }
  return void 0;
}
__name(parseCookie2, "parseCookie");
function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
__name(timingSafeEqual, "timingSafeEqual");
async function issueTestSessionCookie(env, accountId) {
  const secret = sessionSecret(env);
  if (!isTestAuthEnabled(env) || !secret) return null;
  const signature = await signSessionValue(secret, accountId);
  return `${TEST_SESSION_COOKIE}=${encodeURIComponent(accountId)}.${signature}; HttpOnly; SameSite=Lax; Path=/; Max-Age=86400`;
}
__name(issueTestSessionCookie, "issueTestSessionCookie");
async function readTestSession(env, cookieHeader) {
  const secret = sessionSecret(env);
  if (!isTestAuthEnabled(env) || !secret) return null;
  const raw2 = parseCookie2(cookieHeader, TEST_SESSION_COOKIE);
  if (!raw2) return null;
  const dot = raw2.lastIndexOf(".");
  if (dot <= 0) return null;
  const accountId = raw2.slice(0, dot);
  const signature = raw2.slice(dot + 1);
  const expected = await signSessionValue(secret, accountId);
  return timingSafeEqual(signature, expected) ? accountId : null;
}
__name(readTestSession, "readTestSession");

// src/utils/arabic.ts
var ARABIC_DIACRITICS = /[\u064B-\u065F\u0670\u06D6-\u06ED]/g;
var PUNCTUATION_RE = /[^\p{L}\p{N}\s+\-*/=^()]/gu;
function normalizeText(input) {
  if (!input) return "";
  return input.normalize("NFKC").replace(ARABIC_DIACRITICS, "").replace(/ـ/g, "").replace(/[أإآٱ]/g, "\u0627").replace(/ة/g, "\u0647").replace(/ى/g, "\u064A").replace(/ؤ/g, "\u0648").replace(/ئ/g, "\u064A").replace(/[٠-٩]/g, (d) => String("\u0660\u0661\u0662\u0663\u0664\u0665\u0666\u0667\u0668\u0669".indexOf(d))).toLowerCase().replace(PUNCTUATION_RE, " ").replace(/\s+/g, " ").trim();
}
__name(normalizeText, "normalizeText");
var STOP_WORDS = /* @__PURE__ */ new Set([
  "\u0641\u064A",
  "\u0645\u0646",
  "\u0639\u0644\u0649",
  "\u0627\u0644\u0649",
  "\u0639\u0646",
  "\u0645\u0639",
  "\u0647\u0630\u0627",
  "\u0647\u0630\u0647",
  "\u0630\u0644\u0643",
  "\u062A\u0644\u0643",
  "\u0627\u0644\u062A\u064A",
  "\u0627\u0644\u0630\u064A",
  "\u0645\u0627",
  "\u0645\u0627\u0630\u0627",
  "\u0643\u064A\u0641",
  "\u0647\u0644",
  "\u0627\u0648",
  "\u0648",
  "\u062B\u0645",
  "\u0627\u0646",
  "\u0623\u0646",
  "\u0627\u0634\u0631\u062D",
  "\u0634\u0631\u062D",
  "\u062F\u0631\u0633",
  "\u0635\u0641\u062D\u0647",
  "\u0635\u0641\u062D\u0629",
  "\u0643\u062A\u0627\u0628",
  "\u0645\u0648\u0636\u0648\u0639",
  "\u0627\u0631\u064A\u062F",
  "\u0627\u062A\u0639\u0644\u0645",
  "explain",
  "lesson",
  "chapter",
  "unit",
  "about",
  "what",
  "how",
  "the",
  "is",
  "are",
  "to",
  "of",
  "and",
  "in"
]);
function tokenize(input) {
  const norm = normalizeText(input);
  if (!norm) return [];
  const tokens = norm.split(" ").filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
  return Array.from(new Set(tokens));
}
__name(tokenize, "tokenize");
function scoreTextMatch(query, candidate) {
  const normQ = normalizeText(query);
  const normC = normalizeText(candidate);
  if (!normQ || !normC) return 0;
  let score = 0;
  if (normC.includes(normQ)) {
    score += 14;
  }
  const qTokens = tokenize(query);
  if (!qTokens.length) return score;
  const cTokens = new Set(tokenize(candidate));
  let hits = 0;
  for (const tok of qTokens) {
    if (cTokens.has(tok)) {
      hits += 2.5;
    } else if (normC.includes(tok)) {
      hits += 1.25;
    }
  }
  return score + hits / Math.sqrt(qTokens.length);
}
__name(scoreTextMatch, "scoreTextMatch");
var GRADE_TO_R2 = {
  "primary-1": { stage: "\u0627\u0644\u0627\u0628\u062A\u062F\u0627\u0626\u064A\u0629", className: "\u0627\u0644\u0635\u0641 \u0627\u0644\u0623\u0648\u0644" },
  "primary-2": { stage: "\u0627\u0644\u0627\u0628\u062A\u062F\u0627\u0626\u064A\u0629", className: "\u0627\u0644\u0635\u0641 \u0627\u0644\u062B\u0627\u0646\u064A" },
  "primary-3": { stage: "\u0627\u0644\u0627\u0628\u062A\u062F\u0627\u0626\u064A\u0629", className: "\u0627\u0644\u0635\u0641 \u0627\u0644\u062B\u0627\u0644\u062B" },
  "primary-4": { stage: "\u0627\u0644\u0627\u0628\u062A\u062F\u0627\u0626\u064A\u0629", className: "\u0627\u0644\u0635\u0641 \u0627\u0644\u0631\u0627\u0628\u0639" },
  "primary-5": { stage: "\u0627\u0644\u0627\u0628\u062A\u062F\u0627\u0626\u064A\u0629", className: "\u0627\u0644\u0635\u0641 \u0627\u0644\u062E\u0627\u0645\u0633" },
  "primary-6": { stage: "\u0627\u0644\u0627\u0628\u062A\u062F\u0627\u0626\u064A\u0629", className: "\u0627\u0644\u0635\u0641 \u0627\u0644\u0633\u0627\u062F\u0633" },
  "middle-1": { stage: "\u0627\u0644\u0645\u062A\u0648\u0633\u0637\u0629", className: "\u0627\u0644\u0635\u0641 \u0627\u0644\u0623\u0648\u0644" },
  "middle-2": { stage: "\u0627\u0644\u0645\u062A\u0648\u0633\u0637\u0629", className: "\u0627\u0644\u0635\u0641 \u0627\u0644\u062B\u0627\u0646\u064A" },
  "middle-3": { stage: "\u0627\u0644\u0645\u062A\u0648\u0633\u0637\u0629", className: "\u0627\u0644\u0635\u0641 \u0627\u0644\u062B\u0627\u0644\u062B" },
  "high-4": { stage: "\u0627\u0644\u0625\u0639\u062F\u0627\u062F\u064A\u0629", className: "\u0627\u0644\u0631\u0627\u0628\u0639 \u0639\u0644\u0645\u064A" },
  "high-4-sci": { stage: "\u0627\u0644\u0625\u0639\u062F\u0627\u062F\u064A\u0629", className: "\u0627\u0644\u0631\u0627\u0628\u0639 \u0639\u0644\u0645\u064A" },
  "high-4-lit": { stage: "\u0627\u0644\u0625\u0639\u062F\u0627\u062F\u064A\u0629", className: "\u0627\u0644\u0631\u0627\u0628\u0639 \u0623\u062F\u0628\u064A" },
  "high-5": { stage: "\u0627\u0644\u0625\u0639\u062F\u0627\u062F\u064A\u0629", className: "\u0627\u0644\u062E\u0627\u0645\u0633 \u0639\u0644\u0645\u064A" },
  "high-5-sci": { stage: "\u0627\u0644\u0625\u0639\u062F\u0627\u062F\u064A\u0629", className: "\u0627\u0644\u062E\u0627\u0645\u0633 \u0639\u0644\u0645\u064A" },
  "high-5-lit": { stage: "\u0627\u0644\u0625\u0639\u062F\u0627\u062F\u064A\u0629", className: "\u0627\u0644\u062E\u0627\u0645\u0633 \u0623\u062F\u0628\u064A" },
  "high-6": { stage: "\u0627\u0644\u0625\u0639\u062F\u0627\u062F\u064A\u0629", className: "\u0627\u0644\u0633\u0627\u062F\u0633 \u0639\u0644\u0645\u064A" },
  "high-6-sci": { stage: "\u0627\u0644\u0625\u0639\u062F\u0627\u062F\u064A\u0629", className: "\u0627\u0644\u0633\u0627\u062F\u0633 \u0639\u0644\u0645\u064A" },
  "high-6-lit": { stage: "\u0627\u0644\u0625\u0639\u062F\u0627\u062F\u064A\u0629", className: "\u0627\u0644\u0633\u0627\u062F\u0633 \u0623\u062F\u0628\u064A" }
};
var LEVEL_TO_STAGE = {
  primary: "\u0627\u0644\u0627\u0628\u062A\u062F\u0627\u0626\u064A\u0629",
  middle: "\u0627\u0644\u0645\u062A\u0648\u0633\u0637\u0629",
  high: "\u0627\u0644\u0625\u0639\u062F\u0627\u062F\u064A\u0629"
};
var SUBJECT_SLUG_CANDIDATES = {
  math: ["\u0627\u0644\u0631\u064A\u0627\u0636\u064A\u0627\u062A"],
  physics: ["\u0627\u0644\u0641\u064A\u0632\u064A\u0627\u0621"],
  chemistry: ["\u0627\u0644\u0643\u064A\u0645\u064A\u0627\u0621"],
  biology: ["\u0627\u0644\u0623\u062D\u064A\u0627\u0621"],
  science: ["\u0627\u0644\u0639\u0644\u0648\u0645"],
  arabic: ["\u0627\u0644\u0644\u063A\u0629 \u0627\u0644\u0639\u0631\u0628\u064A\u0629", "\u0642\u0648\u0627\u0639\u062F \u0627\u0644\u0644\u063A\u0629 \u0627\u0644\u0639\u0631\u0628\u064A\u0629", "\u0627\u0644\u0642\u0631\u0627\u0621\u0629", "\u0642\u0631\u0627\u0621\u062A\u064A"],
  english: ["\u0627\u0644\u0644\u063A\u0629 \u0627\u0644\u0625\u0646\u0643\u0644\u064A\u0632\u064A\u0629"],
  french: ["\u0627\u0644\u0644\u063A\u0629 \u0627\u0644\u0641\u0631\u0646\u0633\u064A\u0629"],
  kurdish: ["\u0627\u0644\u0644\u063A\u0629 \u0627\u0644\u0643\u0631\u062F\u064A\u0629"],
  islamic: ["\u0627\u0644\u062A\u0631\u0628\u064A\u0629 \u0627\u0644\u0625\u0633\u0644\u0627\u0645\u064A\u0629"],
  ethics: ["\u0627\u0644\u062A\u0631\u0628\u064A\u0629 \u0627\u0644\u0623\u062E\u0644\u0627\u0642\u064A\u0629"],
  social: ["\u0627\u0644\u0627\u062C\u062A\u0645\u0627\u0639\u064A\u0627\u062A"],
  history: ["\u0627\u0644\u062A\u0627\u0631\u064A\u062E"],
  geography: ["\u0627\u0644\u062C\u063A\u0631\u0627\u0641\u064A\u0629"],
  economics: ["\u0627\u0644\u0627\u0642\u062A\u0635\u0627\u062F"],
  philosophy: ["\u0627\u0644\u0641\u0644\u0633\u0641\u0629"],
  sociology: ["\u0639\u0644\u0645 \u0627\u0644\u0627\u062C\u062A\u0645\u0627\u0639"],
  computer: ["\u0627\u0644\u062D\u0627\u0633\u0648\u0628"],
  earth: ["\u0639\u0644\u0645 \u0627\u0644\u0623\u0631\u0636"]
};
var STAGE_LABELS = {
  "\u0627\u0644\u0627\u0628\u062A\u062F\u0627\u0626\u064A\u0629": { ar: "\u0627\u0644\u0645\u0631\u062D\u0644\u0629 \u0627\u0644\u0627\u0628\u062A\u062F\u0627\u0626\u064A\u0629", en: "Primary school", de: "Grundschule" },
  "\u0627\u0644\u0645\u062A\u0648\u0633\u0637\u0629": { ar: "\u0627\u0644\u0645\u0631\u062D\u0644\u0629 \u0627\u0644\u0645\u062A\u0648\u0633\u0637\u0629", en: "Intermediate school", de: "Mittelschule" },
  "\u0627\u0644\u0625\u0639\u062F\u0627\u062F\u064A\u0629": { ar: "\u0627\u0644\u0645\u0631\u062D\u0644\u0629 \u0627\u0644\u0625\u0639\u062F\u0627\u062F\u064A\u0629", en: "Preparatory school", de: "Oberschule" }
};
function inferSubjectCategory(subjectName) {
  const n = normalizeText(subjectName);
  if (n.includes("\u0631\u064A\u0627\u0636\u064A\u0627\u062A")) return "math";
  if (n.includes("\u0641\u064A\u0632\u064A\u0627\u0621")) return "physics";
  if (n.includes("\u0643\u064A\u0645\u064A\u0627\u0621")) return "chemistry";
  if (n.includes("\u0627\u062D\u064A\u0627\u0621")) return "biology";
  if (n.includes("\u0639\u0644\u0648\u0645") || n.includes("\u0627\u0631\u0636")) return "science";
  if (n.includes("\u0627\u0646\u0643\u0644\u064A\u0632") || n.includes("\u0641\u0631\u0646\u0633") || n.includes("\u0643\u0631\u062F")) return "english";
  return "arabic";
}
__name(inferSubjectCategory, "inferSubjectCategory");

// src/services/curriculum.ts
var INDEX_KEY = "mind/_shared/prompt-files-index.json";
var PDF_PREFIX = "\u0627\u0644\u0645\u0646\u0627\u0647\u062C \u0627\u0644\u062F\u0631\u0627\u0633\u064A\u0647 \u0644\u0643\u0644 \u0627\u0644\u0635\u0641\u0648\u0641/";
var CACHE_TTL_MS = 10 * 60 * 1e3;
var indexCache = null;
var subjectCache = /* @__PURE__ */ new Map();
var MAX_CACHED_SUBJECTS = 10;
async function getPromptFilesIndex(env) {
  const now = Date.now();
  if (indexCache && indexCache.expiresAt > now) {
    return indexCache.data;
  }
  const obj = await env.LESSONS_BUCKET.get(INDEX_KEY);
  if (!obj) {
    throw new Error(`Missing curriculum index in R2 at ${INDEX_KEY}`);
  }
  const parsed = await obj.json();
  indexCache = { data: parsed, expiresAt: now + CACHE_TTL_MS };
  return parsed;
}
__name(getPromptFilesIndex, "getPromptFilesIndex");
var STAGE_ORDER = ["\u0627\u0644\u0627\u0628\u062A\u062F\u0627\u0626\u064A\u0629", "\u0627\u0644\u0645\u062A\u0648\u0633\u0637\u0629", "\u0627\u0644\u0625\u0639\u062F\u0627\u062F\u064A\u0629"];
var CLASS_ORDER = [
  "\u0627\u0644\u0635\u0641 \u0627\u0644\u0623\u0648\u0644",
  "\u0627\u0644\u0635\u0641 \u0627\u0644\u062B\u0627\u0646\u064A",
  "\u0627\u0644\u0635\u0641 \u0627\u0644\u062B\u0627\u0644\u062B",
  "\u0627\u0644\u0635\u0641 \u0627\u0644\u0631\u0627\u0628\u0639",
  "\u0627\u0644\u0635\u0641 \u0627\u0644\u062E\u0627\u0645\u0633",
  "\u0627\u0644\u0635\u0641 \u0627\u0644\u0633\u0627\u062F\u0633",
  "\u0627\u0644\u0631\u0627\u0628\u0639 \u0639\u0644\u0645\u064A",
  "\u0627\u0644\u0631\u0627\u0628\u0639 \u0623\u062F\u0628\u064A",
  "\u0627\u0644\u062E\u0627\u0645\u0633 \u0639\u0644\u0645\u064A",
  "\u0627\u0644\u062E\u0627\u0645\u0633 \u0623\u062F\u0628\u064A",
  "\u0627\u0644\u0633\u0627\u062F\u0633 \u0639\u0644\u0645\u064A",
  "\u0627\u0644\u0633\u0627\u062F\u0633 \u0623\u062F\u0628\u064A"
];
async function getCurriculumTree(env) {
  const index = await getPromptFilesIndex(env);
  const stageMap = /* @__PURE__ */ new Map();
  for (const item of index.files) {
    const [stage, className, subject] = item.subjectPath.split("/");
    if (!stage || !className || !subject) continue;
    if (!stageMap.has(stage)) stageMap.set(stage, /* @__PURE__ */ new Map());
    const classMap = stageMap.get(stage);
    if (!classMap.has(className)) classMap.set(className, []);
    classMap.get(className).push({
      subject,
      subjectPath: item.subjectPath,
      category: inferSubjectCategory(subject),
      lessonCount: item.lessonCount
    });
  }
  const stages = Array.from(stageMap.entries()).sort(([a], [b]) => {
    const ia = STAGE_ORDER.indexOf(a);
    const ib = STAGE_ORDER.indexOf(b);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
  }).map(([stage, classMap]) => ({
    stage,
    labels: STAGE_LABELS[stage] || { ar: stage, en: stage, de: stage },
    classes: Array.from(classMap.entries()).sort(([a], [b]) => {
      const ia = CLASS_ORDER.indexOf(a);
      const ib = CLASS_ORDER.indexOf(b);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    }).map(([className, subjects]) => ({
      className,
      subjects: subjects.sort((a, b) => a.subject.localeCompare(b.subject, "ar"))
    }))
  }));
  return {
    totalSubjects: index.count || index.files.length,
    updatedAt: index.updatedAt,
    stages
  };
}
__name(getCurriculumTree, "getCurriculumTree");
async function resolveSubjectEntry(env, params) {
  const index = await getPromptFilesIndex(env);
  if (params.subjectPath) {
    const exact = index.files.find((f) => f.subjectPath === params.subjectPath);
    if (exact) return exact;
    const normTarget = normalizeText(params.subjectPath);
    const fuzzy = index.files.find((f) => normalizeText(f.subjectPath) === normTarget);
    if (fuzzy) return fuzzy;
  }
  const mappedGrade = params.grade ? GRADE_TO_R2[params.grade] : void 0;
  const targetStage = params.stage || mappedGrade?.stage || (params.level ? LEVEL_TO_STAGE[params.level] : void 0);
  const targetClass = params.className || mappedGrade?.className;
  let pool = index.files;
  if (targetStage) {
    const stageNorm = normalizeText(targetStage);
    const stagePool = pool.filter((f) => normalizeText(f.subjectPath.split("/")[0]) === stageNorm);
    if (stagePool.length) pool = stagePool;
  }
  if (targetClass) {
    const classNorm = normalizeText(targetClass);
    const classPool = pool.filter((f) => normalizeText(f.subjectPath.split("/")[1]) === classNorm);
    if (classPool.length) pool = classPool;
  }
  if (params.subject) {
    const subjLower = params.subject.toLowerCase().trim();
    const candidates = SUBJECT_SLUG_CANDIDATES[subjLower] || [params.subject];
    for (const candidate of candidates) {
      const candNorm = normalizeText(candidate);
      const match2 = pool.find((f) => {
        const subjPart = normalizeText(f.subjectPath.split("/")[2] || "");
        return subjPart === candNorm || subjPart.includes(candNorm) || candNorm.includes(subjPart);
      });
      if (match2) return match2;
    }
    for (const candidate of candidates) {
      const candNorm = normalizeText(candidate);
      const match2 = index.files.find((f) => {
        const subjPart = normalizeText(f.subjectPath.split("/")[2] || "");
        return subjPart === candNorm || subjPart.includes(candNorm);
      });
      if (match2) return match2;
    }
  }
  if (params.queryText && pool.length > 0) {
    let best = null;
    for (const entry of pool) {
      const [, , subj] = entry.subjectPath.split("/");
      const s = scoreTextMatch(params.queryText, subj || "");
      if (s >= 2.2 && (!best || s > best.score)) {
        best = { entry, score: s };
      }
    }
    if (best) return best.entry;
  }
  return null;
}
__name(resolveSubjectEntry, "resolveSubjectEntry");
function parseMarkdownLessons(md) {
  if (!md) return [];
  const chunks = [];
  const parts = md.split(/\n###\s+/);
  for (let i = 1; i < parts.length; i++) {
    const block = parts[i];
    const firstNewline = block.indexOf("\n");
    const heading = (firstNewline === -1 ? block : block.slice(0, firstNewline)).trim();
    const body = (firstNewline === -1 ? "" : block.slice(firstNewline + 1)).trim();
    const numMatch = heading.match(/^(\d+)\.\s*(.+)$/);
    chunks.push({
      index: numMatch ? Number(numMatch[1]) : i,
      title: numMatch ? numMatch[2].trim() : heading,
      body
    });
  }
  return chunks;
}
__name(parseMarkdownLessons, "parseMarkdownLessons");
async function resolvePdfKey(env, pack) {
  const books = pack.sourceDependencies?.books || [];
  for (const b of books) {
    if (!b.pdfSource) continue;
    const directKey = b.pdfSource.startsWith(PDF_PREFIX) ? b.pdfSource : `${PDF_PREFIX}${b.pdfSource}`;
    const head = await env.LESSONS_BUCKET.head(directKey);
    if (head) return directKey;
    const fileName = b.pdfSource.split("/").pop() || b.pdfSource;
    const normTarget = normalizeText(fileName);
    const listed = await env.LESSONS_BUCKET.list({ prefix: PDF_PREFIX, limit: 500 });
    const found = listed.objects.find((o) => normalizeText(o.key).includes(normTarget));
    if (found) return found.key;
  }
  return null;
}
__name(resolvePdfKey, "resolvePdfKey");
async function loadSubjectBundle(env, entry) {
  const cached = subjectCache.get(entry.subjectPath);
  if (cached && Date.now() - cached.loadedAt < CACHE_TTL_MS) {
    return cached;
  }
  const promptObj = await env.LESSONS_BUCKET.get(entry.r2Key);
  if (!promptObj) {
    throw new Error(`Missing subject prompt pack in R2: ${entry.r2Key}`);
  }
  const pack = await promptObj.json();
  let markdownText = "";
  const mdFile = pack.sourceDependencies?.books?.[0]?.markdownFile;
  if (mdFile) {
    const mdKey = `mind/${entry.subjectPath}/${mdFile}`;
    const mdObj = await env.LESSONS_BUCKET.get(mdKey);
    if (mdObj) {
      markdownText = await mdObj.text();
    }
  }
  if (!markdownText) {
    const listed = await env.LESSONS_BUCKET.list({
      prefix: `mind/${entry.subjectPath}/`,
      limit: 100
    });
    const mdItem = listed.objects.find((o) => o.key.endsWith(".md"));
    if (mdItem) {
      const mdObj = await env.LESSONS_BUCKET.get(mdItem.key);
      if (mdObj) markdownText = await mdObj.text();
    }
  }
  const pdfKey = await resolvePdfKey(env, pack);
  const bundle = {
    entry,
    pack,
    markdownText,
    markdownChunks: parseMarkdownLessons(markdownText),
    pdfKey,
    loadedAt: Date.now()
  };
  if (subjectCache.size >= MAX_CACHED_SUBJECTS) {
    const oldestKey = subjectCache.keys().next().value;
    if (oldestKey) subjectCache.delete(oldestKey);
  }
  subjectCache.set(entry.subjectPath, bundle);
  return bundle;
}
__name(loadSubjectBundle, "loadSubjectBundle");
function retrieveRelevantLessons(bundle, query, lessonIndex, topK = 3) {
  const catalog = bundle.pack.lessonCatalog || [];
  const mdByIndex = /* @__PURE__ */ new Map();
  for (const chunk of bundle.markdownChunks) {
    mdByIndex.set(chunk.index, chunk);
  }
  const tocLines = catalog.slice(0, 60).map(
    (l) => `#${l.index}: ${l.lessonPageName.normalize("NFKC")} (\u0635.${l.sourcePdfPage ?? "?"})${l.imagePath ? ` [${l.imagePath}]` : ""}`
  );
  if (!catalog.length) {
    return { matched: [], tocSummary: tocLines.join("\n") };
  }
  if (typeof lessonIndex === "number" && lessonIndex > 0) {
    const exact = catalog.find((l) => l.index === lessonIndex);
    if (exact) {
      const mdChunk = mdByIndex.get(exact.index);
      return {
        matched: [
          {
            lesson: exact,
            markdownBody: mdChunk?.body || "",
            score: 100,
            fullImageR2Key: exact.imagePath ? `mind/${bundle.entry.subjectPath}/${exact.imagePath}` : void 0
          }
        ],
        tocSummary: tocLines.join("\n")
      };
    }
  }
  const scored = catalog.map((lesson) => {
    const mdChunk = mdByIndex.get(lesson.index);
    const titleScore = scoreTextMatch(query, lesson.lessonPageName || "") * 2.2;
    const bodyText = `${lesson.lessonBodyText || ""}
${mdChunk?.body || ""}`;
    const bodyScore = scoreTextMatch(query, bodyText.slice(0, 4e3));
    return {
      lesson,
      markdownBody: mdChunk?.body || "",
      score: titleScore + bodyScore,
      fullImageR2Key: lesson.imagePath ? `mind/${bundle.entry.subjectPath}/${lesson.imagePath}` : void 0
    };
  });
  scored.sort((a, b) => b.score - a.score);
  const top = scored.filter((s) => s.score > 0.6).slice(0, topK);
  const finalMatches = top.length > 0 ? top : scored.slice(0, Math.min(2, scored.length)).map((s) => ({ ...s, score: 0.1 }));
  return {
    matched: finalMatches,
    tocSummary: tocLines.join("\n")
  };
}
__name(retrieveRelevantLessons, "retrieveRelevantLessons");
function buildImageApiUrl(r2Key) {
  return `/api/r2/image?key=${encodeURIComponent(r2Key)}`;
}
__name(buildImageApiUrl, "buildImageApiUrl");
function buildPdfApiUrl(r2Key) {
  return `/api/r2/pdf?key=${encodeURIComponent(r2Key)}`;
}
__name(buildPdfApiUrl, "buildPdfApiUrl");
function toMatchedSources(bundle, retrieved) {
  return retrieved.matched.map((m) => ({
    index: m.lesson.index,
    lessonPageName: m.lesson.lessonPageName.normalize("NFKC"),
    sourcePdfPage: m.lesson.sourcePdfPage,
    imagePath: m.lesson.imagePath,
    imageUrl: m.fullImageR2Key ? buildImageApiUrl(m.fullImageR2Key) : void 0,
    bookDisplayName: m.lesson.bookDisplayName,
    score: Number(m.score.toFixed(2))
  }));
}
__name(toMatchedSources, "toMatchedSources");

// src/services/db.ts
async function upsertStudent(db2, input) {
  const email = input.email.trim().toLowerCase();
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const existing = await db2.prepare("SELECT * FROM students WHERE email = ?").bind(email).first();
  if (existing) {
    const level = input.level ?? existing.level;
    const grade = input.grade ?? existing.grade;
    const className = input.className ?? existing.class_name ?? "";
    const lang = input.preferredLang ?? existing.preferred_lang ?? "ar";
    await db2.prepare(
      "UPDATE students SET level = ?, grade = ?, class_name = ?, preferred_lang = ?, updated_at = ? WHERE id = ?"
    ).bind(level, grade, className, lang, now, existing.id).run();
    return {
      ...existing,
      level,
      grade,
      class_name: className,
      preferred_lang: lang,
      updated_at: now
    };
  }
  const id = crypto.randomUUID();
  const record = {
    id,
    email,
    level: input.level || "",
    grade: input.grade || "",
    class_name: input.className || "",
    preferred_lang: input.preferredLang || "ar",
    created_at: now,
    updated_at: now
  };
  await db2.prepare(
    "INSERT INTO students (id, email, level, grade, class_name, preferred_lang, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
  ).bind(
    record.id,
    record.email,
    record.level,
    record.grade,
    record.class_name,
    record.preferred_lang,
    record.created_at,
    record.updated_at
  ).run();
  return record;
}
__name(upsertStudent, "upsertStudent");
async function getStudentByEmail(db2, email) {
  return db2.prepare("SELECT * FROM students WHERE email = ?").bind(email.trim().toLowerCase()).first();
}
__name(getStudentByEmail, "getStudentByEmail");
async function ensureSession(db2, input) {
  const now = (/* @__PURE__ */ new Date()).toISOString();
  if (input.sessionId) {
    const existing = await db2.prepare("SELECT * FROM sessions WHERE id = ?").bind(input.sessionId).first();
    if (existing) {
      const nextSubjectPath = input.subjectPath || existing.subject_path;
      const nextSubject = input.subject || existing.subject;
      const nextMode = input.mode || existing.mode;
      const nextLang = input.lang || existing.lang;
      const nextTitle = existing.title || input.title || "";
      await db2.prepare(
        "UPDATE sessions SET subject = ?, subject_path = ?, mode = ?, lang = ?, title = ?, updated_at = ? WHERE id = ?"
      ).bind(nextSubject, nextSubjectPath, nextMode, nextLang, nextTitle, now, existing.id).run();
      return {
        ...existing,
        subject: nextSubject,
        subject_path: nextSubjectPath,
        mode: nextMode,
        lang: nextLang,
        title: nextTitle,
        updated_at: now
      };
    }
  }
  const id = input.sessionId || crypto.randomUUID();
  const session = {
    id,
    student_id: input.studentId ?? null,
    level: input.level || "",
    grade: input.grade || "",
    subject: input.subject || "",
    subject_path: input.subjectPath || "",
    mode: input.mode || "step_by_step",
    lang: input.lang || "ar",
    title: input.title || "",
    created_at: now,
    updated_at: now
  };
  await db2.prepare(
    "INSERT INTO sessions (id, student_id, level, grade, subject, subject_path, mode, lang, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
  ).bind(
    session.id,
    session.student_id,
    session.level,
    session.grade,
    session.subject,
    session.subject_path,
    session.mode,
    session.lang,
    session.title,
    session.created_at,
    session.updated_at
  ).run();
  return session;
}
__name(ensureSession, "ensureSession");
async function updateSessionTitle(db2, sessionId, title) {
  if (!title.trim()) return;
  await db2.prepare('UPDATE sessions SET title = ?, updated_at = ? WHERE id = ? AND (title IS NULL OR title = "")').bind(title.trim().slice(0, 140), (/* @__PURE__ */ new Date()).toISOString(), sessionId).run();
}
__name(updateSessionTitle, "updateSessionTitle");
async function listSessions(db2, studentId, limit = 20) {
  if (studentId) {
    const res2 = await db2.prepare("SELECT * FROM sessions WHERE student_id = ? ORDER BY updated_at DESC LIMIT ?").bind(studentId, limit).all();
    return res2.results || [];
  }
  const res = await db2.prepare("SELECT * FROM sessions ORDER BY updated_at DESC LIMIT ?").bind(limit).all();
  return res.results || [];
}
__name(listSessions, "listSessions");
async function getSessionWithMessages(db2, sessionId) {
  const session = await db2.prepare("SELECT * FROM sessions WHERE id = ?").bind(sessionId).first();
  if (!session) return { session: null, messages: [] };
  const msgs = await db2.prepare("SELECT * FROM messages WHERE session_id = ? ORDER BY created_at ASC").bind(sessionId).all();
  return { session, messages: msgs.results || [] };
}
__name(getSessionWithMessages, "getSessionWithMessages");
async function deleteSessionById(db2, sessionId) {
  const res = await db2.prepare("DELETE FROM sessions WHERE id = ?").bind(sessionId).run();
  return (res.meta?.changes || 0) > 0;
}
__name(deleteSessionById, "deleteSessionById");
async function addMessage(db2, input) {
  const id = crypto.randomUUID();
  const now = (/* @__PURE__ */ new Date()).toISOString();
  await db2.prepare(
    "INSERT INTO messages (id, session_id, role, content, steps_json, metadata_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
  ).bind(
    id,
    input.sessionId,
    input.role,
    input.content,
    input.steps ? JSON.stringify(input.steps) : null,
    input.metadata ? JSON.stringify(input.metadata) : null,
    now
  ).run();
  return id;
}
__name(addMessage, "addMessage");
async function getRecentMessages(db2, sessionId, limit = 8) {
  const res = await db2.prepare(
    "SELECT * FROM (SELECT * FROM messages WHERE session_id = ? ORDER BY created_at DESC LIMIT ?) ORDER BY created_at ASC"
  ).bind(sessionId, limit).all();
  return res.results || [];
}
__name(getRecentMessages, "getRecentMessages");
async function recordLessonProgress(db2, input) {
  await db2.prepare(
    "INSERT INTO lesson_progress (id, student_id, session_id, subject_path, topic, lesson_page_name, image_key, lang, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
  ).bind(
    crypto.randomUUID(),
    input.studentId ?? null,
    input.sessionId ?? null,
    input.subjectPath,
    input.topic,
    input.lessonPageName || null,
    input.imageKey || null,
    input.lang || "ar",
    (/* @__PURE__ */ new Date()).toISOString()
  ).run();
}
__name(recordLessonProgress, "recordLessonProgress");
async function recordPracticeAttempt(db2, input) {
  await db2.prepare(
    "INSERT INTO practice_attempts (id, session_id, student_id, subject_path, question, student_answer, expected_answer, is_correct, feedback, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
  ).bind(
    crypto.randomUUID(),
    input.sessionId ?? null,
    input.studentId ?? null,
    input.subjectPath || "",
    input.question,
    input.studentAnswer || "",
    input.expectedAnswer || "",
    input.isCorrect ? 1 : 0,
    input.feedback || "",
    (/* @__PURE__ */ new Date()).toISOString()
  ).run();
}
__name(recordPracticeAttempt, "recordPracticeAttempt");
async function logAiUsage(db2, input) {
  await db2.prepare(
    "INSERT INTO ai_usage_logs (id, session_id, endpoint, subject_path, model, prompt_tokens, completion_tokens, latency_ms, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
  ).bind(
    crypto.randomUUID(),
    input.sessionId ?? null,
    input.endpoint,
    input.subjectPath ?? null,
    input.model,
    input.promptTokens || 0,
    input.completionTokens || 0,
    input.latencyMs || 0,
    input.status,
    (/* @__PURE__ */ new Date()).toISOString()
  ).run();
}
__name(logAiUsage, "logAiUsage");
async function checkDbHealth(db2) {
  try {
    const row = await db2.prepare("SELECT 1 AS ok").first();
    return row?.ok === 1;
  } catch {
    return false;
  }
}
__name(checkDbHealth, "checkDbHealth");
async function getStudentProgressSummary(db2, studentId, limit = 15) {
  const res = await db2.prepare("SELECT * FROM lesson_progress WHERE student_id = ? ORDER BY created_at DESC LIMIT ?").bind(studentId, limit).all();
  return res.results || [];
}
__name(getStudentProgressSummary, "getStudentProgressSummary");

// src/services/gemini.ts
function buildModelCandidates(env) {
  const rawList = [];
  if (env.GEMINI_MODEL) rawList.push(env.GEMINI_MODEL.trim());
  if (env.GEMINI_FALLBACK_MODEL) rawList.push(env.GEMINI_FALLBACK_MODEL.trim());
  if (env.GEMINI_FALLBACK_MODELS) {
    for (const m of env.GEMINI_FALLBACK_MODELS.split(",")) {
      if (m.trim()) rawList.push(m.trim());
    }
  }
  rawList.push("gemini-2.5-flash", "gemini-flash-lite-latest");
  return Array.from(new Set(rawList.filter(Boolean)));
}
__name(buildModelCandidates, "buildModelCandidates");
function parseImageDataUrl(dataUrl) {
  const match2 = /^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/i.exec(dataUrl);
  if (!match2) return null;
  return { mimeType: match2[1].toLowerCase(), data: match2[2].replace(/\s/g, "") };
}
__name(parseImageDataUrl, "parseImageDataUrl");
async function callGemini(env, params) {
  const apiKey = (env.GEMINI_API_KEY || "").trim();
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured on the backend worker.");
  }
  const baseUrl = (env.GEMINI_BASE_URL || "https://generativelanguage.googleapis.com/v1beta").replace(/\/+$/, "");
  const parts = [{ text: params.userTextPrompt }];
  if (params.imageDataUrl) {
    const image = parseImageDataUrl(params.imageDataUrl);
    if (image) {
      parts.push({ inlineData: { mimeType: image.mimeType, data: image.data } });
    }
  }
  const candidates = buildModelCandidates(env);
  const startedAt = Date.now();
  const errors = [];
  for (const model of candidates) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5e4);
    try {
      const res = await fetch(`${baseUrl}/models/${encodeURIComponent(model)}:generateContent`, {
        method: "POST",
        headers: {
          "x-goog-api-key": apiKey,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: params.systemPrompt }] },
          contents: [{ role: "user", parts }],
          generationConfig: {
            temperature: params.temperature ?? 0.35,
            maxOutputTokens: params.maxTokens ?? 1800
          }
        }),
        signal: controller.signal
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        const msg = data?.error?.message || `HTTP ${res.status}`;
        errors.push(`${model}: ${msg}`);
        continue;
      }
      const content = (data?.candidates?.[0]?.content?.parts || []).filter((part) => !part.thought).map((part) => typeof part.text === "string" ? part.text : "").join("").trim();
      if (!content) {
        const reason = data?.candidates?.[0]?.finishReason;
        errors.push(`${model}: empty completion${reason ? ` (${reason})` : ""}`);
        continue;
      }
      return {
        content,
        model: data?.modelVersion || model,
        promptTokens: Number(data?.usageMetadata?.promptTokenCount || 0),
        completionTokens: Number(data?.usageMetadata?.candidatesTokenCount || 0),
        latencyMs: Date.now() - startedAt
      };
    } catch (err) {
      errors.push(`${model}: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      clearTimeout(timeout);
    }
  }
  throw new Error(`All Gemini models failed: ${errors.join(" | ")}`);
}
__name(callGemini, "callGemini");

// src/services/promptOptimizer.ts
function normalizeTutorMode(mode) {
  if (mode === 1 || mode === "1" || mode === "quick") return "quick";
  if (mode === 2 || mode === "2" || mode === "practice" || mode === "quiz") return "practice";
  if (mode === "homework") return "homework";
  if (mode === "exam") return "exam";
  return "step_by_step";
}
__name(normalizeTutorMode, "normalizeTutorMode");
function languageDirective(lang) {
  switch (lang) {
    case "ar":
      return "Respond in clear, warm Arabic suitable for Iraqi students (\u0641\u0635\u062D\u0649 \u0645\u0628\u0633\u0637\u0629 \u0628\u0644\u0645\u0633\u0629 \u0639\u0631\u0627\u0642\u064A\u0629 \u062F\u0627\u0641\u0626\u0629 \u0648\u0645\u0641\u0647\u0648\u0645\u0629), keeping official Iraqi textbook terms accurate.";
    case "de":
      return 'Respond in natural, encouraging German (friendly "du"-form) while faithfully teaching the curriculum material.';
    default:
      return "Respond in clear, warm, student-friendly English while faithfully grounding every explanation in the curriculum source.";
  }
}
__name(languageDirective, "languageDirective");
function modeDirective(mode) {
  switch (mode) {
    case "quick":
      return "MODE: Quick Answer \u2014 give a concise, direct reply and 3-5 crisp whiteboard steps/blocks focusing on the core answer.";
    case "practice":
      return "MODE: Practice & Active Recall \u2014 briefly explain the core rule from the textbook, then challenge the student with a targeted practice question in `implicit_question` (and place the textbook solution in `implicit_answer`).";
    case "homework":
      return "MODE: Homework Step-by-Step \u2014 break the problem into clear numbered steps, mark the final answer block with `isFinal: true` and `circlePart`.";
    case "exam":
      return "MODE: Exam Review \u2014 highlight high-yield definitions, formulas, and common pitfalls directly from the book.";
    default:
      return "MODE: Step-by-Step Whiteboard Tutor \u2014 guide the student logically from concept -> worked example -> verification on a 3-column whiteboard (6 to 10 blocks).";
  }
}
__name(modeDirective, "modeDirective");
function condenseCurriculumSystemPrompt(rawPrompt) {
  if (!rawPrompt) return "";
  const marker = "## \u0623\u0633\u0645\u0627\u0621 \u0635\u0641\u062D\u0627\u062A/\u062F\u0631\u0648\u0633 \u0627\u0644\u0643\u062A\u0627\u0628";
  const idx = rawPrompt.indexOf(marker);
  const trimmed = idx > 0 ? rawPrompt.slice(0, idx).trim() : rawPrompt.trim();
  return trimmed.slice(0, 2200);
}
__name(condenseCurriculumSystemPrompt, "condenseCurriculumSystemPrompt");
function buildOptimizedTutorPrompt(options) {
  const {
    lang,
    mode,
    userMessage,
    topic,
    level,
    grade,
    bundle,
    retrieved,
    history,
    fileName,
    fileText,
    hasImage
  } = options;
  const systemParts = [
    "You are Lysna (\u0644\u0633\u0646\u0627), an expert AI whiteboard tutor built for the Iraqi Ministry of Education curriculum and general study support.",
    languageDirective(lang),
    modeDirective(mode)
  ];
  if (bundle) {
    const { pack, entry } = bundle;
    const book = pack.sourceDependencies?.books?.[0];
    systemParts.push(
      `
## Active Curriculum Source (R2 Grounded)
- Subject Path: ${entry.subjectPath}
- Stage: ${pack.label?.stage || ""}
- Class: ${pack.label?.className || ""}
- Subject: ${pack.label?.subject || ""}
- Official Book: ${book?.pdfSource || entry.subjectPath}`
    );
    if (pack.contentPolicy) {
      systemParts.push(
        `
## Content Policy (${pack.contentPolicy.scope || "book-only"})
- Summary: ${pack.contentPolicy.summary || ""}
- Rules: ${(pack.contentPolicy.style || []).join(" | ")}
- Forbidden: ${(pack.contentPolicy.forbidden || []).join(" | ")}
- If missing in book: ${pack.contentPolicy.ifMissingInBook || ""}`
      );
    }
    const condensed = condenseCurriculumSystemPrompt(pack.systemPrompt);
    if (condensed) {
      systemParts.push(`
## Curriculum Persona & Grounding
${condensed}`);
    }
    if (retrieved && retrieved.matched.length > 0) {
      let budget = 5500;
      const excerpts = [];
      for (const m of retrieved.matched) {
        if (budget <= 0) break;
        const rawBody = (m.markdownBody || m.lesson.lessonBodyText || "").normalize("NFKC").trim();
        const snippet = rawBody.slice(0, Math.min(rawBody.length, budget));
        budget -= snippet.length;
        excerpts.push(
          `### Lesson #${m.lesson.index}: ${m.lesson.lessonPageName.normalize("NFKC")} (PDF p.${m.lesson.sourcePdfPage ?? "?"})
Image key: ${m.lesson.imagePath || "none"} (${m.lesson.imageCaption || ""})
${m.lesson.ocrReliesOnImage ? "[Note: this page relies heavily on the lesson image; avoid inventing text not present.]\n" : ""}${snippet}`
        );
      }
      systemParts.push(`
## Retrieved Official Textbook Content
${excerpts.join("\n\n")}`);
    }
    if (retrieved?.tocSummary) {
      systemParts.push(
        `
## Textbook Table of Contents (Reference)
${retrieved.tocSummary.slice(0, 1e3)}`
      );
    }
  } else {
    systemParts.push(
      `
## Student Context
- Level: ${level || "general"}
- Grade: ${grade || "unspecified"}
No specific R2 textbook was selected; answer accurately, step-by-step, and invite the student to select their Iraqi curriculum subject from the Curricula drawer for textbook-exact grounding.`
    );
  }
  systemParts.push(`
## Output JSON Contract (STRICT)
Return ONLY valid JSON (no markdown code fences, no extra prose outside JSON) matching this exact shape:
{
  "title": "Short lesson/whiteboard title",
  "reply": "Warm, clear 2-4 sentence chat response for the student",
  "introSpeech": "1 short spoken greeting before drawing on the board",
  "steps": [
    "Clear step 1 for the lesson sheet",
    "Clear step 2...",
    "Clear step 3...",
    "Final check / answer step"
  ],
  "blocks": [
    {
      "type": "heading | text | formula | diagram | table | accent",
      "column": 1,
      "order": 1,
      "speech": "1-2 short natural sentences spoken while drawing this block",
      "text": "for heading, text, or accent",
      "formula": "for formula only (clean math expression)",
      "circlePart": "optional part to highlight in red or 'all'",
      "isFinal": false,
      "accentKind": "underline | arrow | check",
      "table": { "headers": ["..."], "rows": [["..."]] },
      "diagram": { "kind": "atom | graph | triangle | number_line | cell | pie_chart | flow", "title": "...", "labels": ["..."], "values": [1, 2] },
      "image_key": "optional matched imgs/... path from the lesson"
    }
  ],
  "implicit_question": "Short comprehension check question from the lesson (do NOT reveal answer in reply/steps)",
  "implicit_answer": "Concise answer to implicit_question (revealed only when student taps Show Answer / \u0644\u0627 \u0623\u0639\u0631\u0641)"
}
Rules:
- Always include at least 4 items in "steps" and 5-9 items in "blocks" across columns 1, 2, 3.
- Do not mention JSON, schemas, or AI system internals in any text or speech field.`);
  const recentConv = history.slice(-6).map((m) => `${m.role === "user" ? "Student" : "Tutor"}: ${m.content.slice(0, 500)}`).join("\n");
  const userParts = [];
  if (recentConv) {
    userParts.push(`Recent conversation:
${recentConv}`);
  }
  if (topic) {
    userParts.push(`Selected topic/lesson: ${topic}`);
  }
  if (fileName) {
    userParts.push(`Attached file: ${fileName}${fileText ? `
Extracted text:
${fileText.slice(0, 3500)}` : ""}`);
  }
  if (hasImage) {
    userParts.push("The student attached an image of their homework/lesson page. Read it carefully and solve/explain it step-by-step.");
  }
  userParts.push(`Student question: ${userMessage}`);
  return {
    systemPrompt: systemParts.join("\n"),
    userTextPrompt: userParts.join("\n\n")
  };
}
__name(buildOptimizedTutorPrompt, "buildOptimizedTutorPrompt");
function buildPracticePrompt(options) {
  const { lang, topic, count, bundle, retrieved, action, question, studentAnswer, expectedAnswer } = options;
  const contextLines = [
    "You are Lysna, an Iraqi curriculum AI tutor generating or grading practice questions strictly grounded in the textbook source.",
    languageDirective(lang)
  ];
  if (bundle) {
    contextLines.push(`Subject Path: ${bundle.entry.subjectPath}`);
    if (retrieved && retrieved.matched.length > 0) {
      const excerpts = retrieved.matched.map(
        (m) => `Lesson #${m.lesson.index} (${m.lesson.lessonPageName.normalize("NFKC")}):
${(m.markdownBody || m.lesson.lessonBodyText || "").normalize("NFKC").slice(0, 2600)}`
      ).join("\n\n");
      contextLines.push(`Textbook Excerpts:
${excerpts}`);
    }
  }
  if (action === "check") {
    contextLines.push(`
Return ONLY valid JSON:
{
  "isCorrect": true,
  "score": 100,
  "feedback": "Encouraging feedback explaining why the answer is right or how to fix it step by step",
  "correctAnswer": "The exact textbook answer"
}`);
    return {
      systemPrompt: contextLines.join("\n\n"),
      userTextPrompt: `Question: ${question || ""}
Expected answer: ${expectedAnswer || "(evaluate from curriculum)"}
Student answer: ${studentAnswer || ""}`
    };
  }
  contextLines.push(`
Return ONLY valid JSON:
{
  "title": "Practice session title",
  "problems": [
    {
      "problem": "Question grounded in the textbook",
      "hint": "Helpful hint without giving away the answer",
      "answer": "Step-by-step final answer",
      "lessonRef": "Lesson title or page"
    }
  ]
}`);
  return {
    systemPrompt: contextLines.join("\n\n"),
    userTextPrompt: `Generate ${count} practice problems${topic ? ` on "${topic}"` : ""}.`
  };
}
__name(buildPracticePrompt, "buildPracticePrompt");
function stripCodeFences(raw2) {
  let cleaned = raw2.trim();
  const fenced = cleaned.match(/```(?:json|jsonc|javascript|js)?\s*([\s\S]*?)```/i);
  if (fenced) return fenced[1].trim();
  cleaned = cleaned.replace(/^```[a-z]*\s*/i, "").trim();
  return cleaned;
}
__name(stripCodeFences, "stripCodeFences");
function balanceJson(input) {
  let s = input.trim().replace(/,\s*$/, "");
  const stack = [];
  let inString = false;
  let escaped = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{" || ch === "[") stack.push(ch);
    else if (ch === "}" || ch === "]") stack.pop();
  }
  if (inString) s += '"';
  s = s.replace(/,\s*$/, "");
  while (stack.length) {
    const open = stack.pop();
    s += open === "{" ? "}" : "]";
  }
  return s;
}
__name(balanceJson, "balanceJson");
function tryParseObject(candidate) {
  try {
    const parsed = JSON.parse(candidate);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed;
    }
  } catch {
    return null;
  }
  return null;
}
__name(tryParseObject, "tryParseObject");
function extractJsonObject(raw2) {
  if (!raw2) return null;
  let cleaned = stripCodeFences(raw2);
  const firstBrace = cleaned.indexOf("{");
  const lastBrace = cleaned.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    cleaned = cleaned.slice(firstBrace, lastBrace + 1);
  } else if (firstBrace > 0) {
    cleaned = cleaned.slice(firstBrace);
  }
  const direct = tryParseObject(cleaned);
  if (direct) return direct;
  let candidate = balanceJson(cleaned);
  const repaired = tryParseObject(candidate);
  if (repaired) return repaired;
  for (let attempt = 0; attempt < 3; attempt++) {
    const cut = candidate.lastIndexOf(",");
    if (cut <= 0) break;
    candidate = balanceJson(candidate.slice(0, cut));
    const parsed = tryParseObject(candidate);
    if (parsed) return parsed;
  }
  return null;
}
__name(extractJsonObject, "extractJsonObject");
function looksLikeLessonPayload(raw2) {
  return /"(?:title|reply|introSpeech|steps|blocks|implicit_question|implicit_answer)"\s*:/.test(raw2);
}
__name(looksLikeLessonPayload, "looksLikeLessonPayload");
function cleanStudentText(value) {
  let s = String(value || "").trim();
  if (!s) return "";
  s = s.replace(/^```[a-z]*\s*/i, "").replace(/```\s*$/i, "").trim();
  if (!s) return "";
  if (/^[{}\[\],:]+$/.test(s)) return "";
  if (/^"(?:title|reply|introSpeech|steps|blocks|implicit_question|implicit_answer|type|column|order|speech|text|formula|table|diagram|headers|rows|labels|values|kind)"\s*:/.test(
    s
  )) {
    return "";
  }
  return s;
}
__name(cleanStudentText, "cleanStudentText");
function readJsonStringField(raw2, field) {
  const match2 = raw2.match(new RegExp('"' + field + '"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"'));
  if (!match2) return "";
  try {
    const value = JSON.parse('"' + match2[1] + '"');
    return typeof value === "string" ? cleanStudentText(value) : "";
  } catch {
    return cleanStudentText(match2[1]);
  }
}
__name(readJsonStringField, "readJsonStringField");
function salvageSteps(raw2) {
  const start = raw2.search(/"steps"\s*:\s*\[/);
  if (start === -1) return [];
  const tail = raw2.slice(start);
  const end = tail.indexOf("]");
  const segment = end === -1 ? tail : tail.slice(0, end);
  const out = [];
  const re = /"((?:[^"\\]|\\.)*)"/g;
  let match2;
  let first = true;
  while (match2 = re.exec(segment)) {
    if (first) {
      first = false;
      continue;
    }
    try {
      const cleaned = cleanStudentText(String(JSON.parse('"' + match2[1] + '"')));
      if (cleaned) out.push(cleaned);
    } catch {
      const cleaned = cleanStudentText(match2[1]);
      if (cleaned) out.push(cleaned);
    }
  }
  return out.slice(0, 10);
}
__name(salvageSteps, "salvageSteps");
function localizedParseError(lang) {
  if (lang === "ar") return "\u062A\u0639\u0630\u0631 \u0625\u0639\u062F\u0627\u062F \u0647\u0630\u0627 \u0627\u0644\u0634\u0631\u062D. \u064A\u0631\u062C\u0649 \u0627\u0644\u0645\u062D\u0627\u0648\u0644\u0629 \u0645\u0631\u0629 \u0623\u062E\u0631\u0649.";
  if (lang === "de") return "Diese Erkl\xE4rung konnte nicht erstellt werden. Bitte versuche es erneut.";
  return "I could not prepare this explanation. Please try again.";
}
__name(localizedParseError, "localizedParseError");
function sanitizeBlocks(rawBlocks) {
  if (!Array.isArray(rawBlocks)) return [];
  const validTypes = /* @__PURE__ */ new Set(["heading", "text", "formula", "diagram", "table", "accent"]);
  const out = [];
  rawBlocks.slice(0, 12).forEach((item, idx) => {
    if (!item || typeof item !== "object") return;
    const b = item;
    const type = validTypes.has(String(b.type)) ? String(b.type) : "text";
    const colNum = Number(b.column);
    const column = colNum === 2 ? 2 : colNum === 3 ? 3 : 1;
    const block = {
      type,
      column,
      order: Number(b.order) || idx + 1,
      speech: typeof b.speech === "string" ? b.speech : ""
    };
    if (typeof b.text === "string") block.text = b.text;
    if (typeof b.formula === "string") block.formula = b.formula;
    if (typeof b.circlePart === "string") block.circlePart = b.circlePart;
    if (typeof b.isFinal === "boolean") block.isFinal = b.isFinal;
    if (b.accentKind === "underline" || b.accentKind === "arrow" || b.accentKind === "check") {
      block.accentKind = b.accentKind;
    }
    if (b.table && typeof b.table === "object") {
      block.table = b.table;
    }
    if (b.diagram && typeof b.diagram === "object") {
      block.diagram = b.diagram;
    }
    if (typeof b.image_key === "string") block.image_key = b.image_key;
    out.push(block);
  });
  return out;
}
__name(sanitizeBlocks, "sanitizeBlocks");
function parseTutorModelOutput(rawContent, fallbackTitle, lang = "en") {
  const parsed = extractJsonObject(rawContent);
  if (parsed) {
    const title = typeof parsed.title === "string" && cleanStudentText(parsed.title) ? cleanStudentText(parsed.title) : fallbackTitle;
    const blocks = sanitizeBlocks(parsed.blocks);
    let steps = [];
    if (Array.isArray(parsed.steps)) {
      steps = parsed.steps.map((s) => typeof s === "string" ? cleanStudentText(s) : "").filter(Boolean);
    }
    if (!steps.length && blocks.length) {
      steps = blocks.map((b) => cleanStudentText(b.formula || b.text || b.speech || "")).filter((s) => Boolean(s)).slice(0, 8);
    }
    const reply = typeof parsed.reply === "string" && cleanStudentText(parsed.reply) ? cleanStudentText(parsed.reply) : typeof parsed.introSpeech === "string" && cleanStudentText(parsed.introSpeech) ? cleanStudentText(parsed.introSpeech) : steps.slice(0, 2).join(" \u2014 ") || localizedParseError(lang);
    const introSpeech = typeof parsed.introSpeech === "string" && cleanStudentText(parsed.introSpeech) ? cleanStudentText(parsed.introSpeech) : reply;
    const finalBlocks = blocks.length > 0 ? blocks : [
      { type: "heading", column: 1, order: 1, text: title, speech: introSpeech },
      ...steps.map((s, idx) => ({
        type: "text",
        column: idx % 3 + 1,
        order: idx + 2,
        text: s,
        speech: s,
        isFinal: idx === steps.length - 1
      }))
    ];
    return {
      title,
      reply,
      introSpeech,
      steps: steps.length ? steps : [reply],
      blocks: finalBlocks,
      implicit_question: typeof parsed.implicit_question === "string" && cleanStudentText(parsed.implicit_question) ? cleanStudentText(parsed.implicit_question) : void 0,
      implicit_answer: typeof parsed.implicit_answer === "string" && cleanStudentText(parsed.implicit_answer) ? cleanStudentText(parsed.implicit_answer) : void 0
    };
  }
  const raw2 = rawContent.trim();
  if (raw2 && looksLikeLessonPayload(raw2)) {
    console.error("[parseTutorModelOutput] unparsable structured payload", {
      length: raw2.length,
      preview: raw2.slice(0, 300)
    });
    const salvagedReply = readJsonStringField(raw2, "reply") || readJsonStringField(raw2, "introSpeech");
    const salvagedSteps = salvageSteps(raw2);
    const reply = salvagedReply || salvagedSteps[0] || localizedParseError(lang);
    const steps = salvagedSteps.length ? salvagedSteps : [reply];
    return {
      title: readJsonStringField(raw2, "title") || fallbackTitle,
      reply,
      introSpeech: reply,
      steps,
      blocks: [
        { type: "heading", column: 1, order: 1, text: fallbackTitle, speech: reply },
        ...steps.map((s, idx) => ({
          type: "text",
          column: idx % 3 + 1,
          order: idx + 2,
          text: s,
          speech: s,
          isFinal: idx === steps.length - 1
        }))
      ]
    };
  }
  const text = cleanStudentText(raw2) || "I am ready to help with your lesson.";
  const lines = text.split(/\n+/).map((l) => cleanStudentText(l.replace(/^[-*\d.)\s]+/, ""))).filter(Boolean).slice(0, 6);
  return {
    title: fallbackTitle,
    reply: text,
    introSpeech: lines[0] || text,
    steps: lines.length ? lines : [text],
    blocks: [
      { type: "heading", column: 1, order: 1, text: fallbackTitle, speech: lines[0] || text },
      ...(lines.length ? lines : [text]).map((l, idx) => ({
        type: "text",
        column: idx % 3 + 1,
        order: idx + 2,
        text: l,
        speech: l,
        isFinal: idx === lines.length - 1
      }))
    ]
  };
}
__name(parseTutorModelOutput, "parseTutorModelOutput");
function parsePracticeModelOutput(rawContent, lang = "en") {
  const parsed = extractJsonObject(rawContent);
  if (parsed) return parsed;
  const raw2 = rawContent.trim();
  if (raw2 && (looksLikeLessonPayload(raw2) || /^[`{\[]/.test(raw2))) {
    console.error("[parsePracticeModelOutput] unparsable structured payload", {
      length: raw2.length,
      preview: raw2.slice(0, 300)
    });
    return { title: "Practice", problems: [], error: localizedParseError(lang) };
  }
  return {
    title: "Practice",
    problems: [
      {
        problem: cleanStudentText(raw2) || "Explain the main idea of this lesson in your own words.",
        hint: "Review the key rule from the textbook.",
        answer: "Check the lesson summary on the whiteboard."
      }
    ]
  };
}
__name(parsePracticeModelOutput, "parsePracticeModelOutput");

// src/services/webhook.ts
async function signHmacSha256(secret, body) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(body));
  return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
__name(signHmacSha256, "signHmacSha256");
async function emitFrontendWebhook(env, event, payload) {
  const target = (env.FRONTEND_WEBHOOK_URL || "").trim();
  if (!target) return;
  const body = JSON.stringify({
    id: crypto.randomUUID(),
    event,
    timestamp: (/* @__PURE__ */ new Date()).toISOString(),
    ...payload
  });
  const headers = {
    "content-type": "application/json"
  };
  if (env.WEBHOOK_SECRET) {
    const hex = await signHmacSha256(env.WEBHOOK_SECRET, body);
    headers["x-webhook-signature"] = `sha256=${hex}`;
  }
  try {
    if (env.FRONTEND) {
      await env.FRONTEND.fetch("https://ai-teacher-frontend.internal/webhook/backend", {
        method: "POST",
        headers,
        body
      });
    } else {
      await fetch(target, { method: "POST", headers, body });
    }
  } catch {
  }
}
__name(emitFrontendWebhook, "emitFrontendWebhook");

// src/index.ts
var app = new Hono3();
app.use(
  "*",
  cors({
    origin: "*",
    allowMethods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allowHeaders: ["Content-Type", "Authorization", "X-API-Key", "X-Request-Id"],
    maxAge: 86400
  })
);
app.use("/api/*", async (c, next) => {
  const configuredKey = (c.env.BACKEND_API_KEY || "").trim();
  if (!configuredKey) return next();
  const path = c.req.path;
  if (path === "/api/health" || path.startsWith("/api/r2/")) {
    return next();
  }
  const provided = c.req.header("x-api-key") || "";
  if (provided !== configuredKey) {
    return c.json({ ok: false, error: "Unauthorized API request." }, 401);
  }
  return next();
});
app.onError((err, c) => {
  console.error("Unhandled backend error:", err);
  return c.json(
    {
      ok: false,
      error: err instanceof Error ? err.message : "Internal server error"
    },
    500
  );
});
async function currentAccount(c) {
  const cookie = c.req.header("cookie");
  const accountId = await readSession(c.env, cookie) || await readTestSession(c.env, cookie);
  if (!accountId) return null;
  return getAccountById(c.env, accountId);
}
__name(currentAccount, "currentAccount");
function curriculumAccessError(c, reason) {
  if (reason === "university") {
    return c.json(
      { ok: false, university: true, error: "Curricula is not available for university accounts." },
      403
    );
  }
  if (reason === "missing-selection") {
    return c.json({ ok: false, onboarding: true, error: "Onboarding required." }, 409);
  }
  return c.json(
    {
      ok: false,
      invalidSelection: true,
      error: "Your curriculum selection is invalid. Please contact support."
    },
    409
  );
}
__name(curriculumAccessError, "curriculumAccessError");
async function isPdfKeyAllowed(env, stage, className, key) {
  const access = { allowed: true, stage, className };
  const index = await getPromptFilesIndex(env);
  for (const entry of index.files) {
    if (!canReadSubjectPath(entry.subjectPath, access)) continue;
    try {
      const bundle = await loadSubjectBundle(env, entry);
      if (bundle.pdfKey && bundle.pdfKey === key) return true;
    } catch {
    }
  }
  return false;
}
__name(isPdfKeyAllowed, "isPdfKeyAllowed");
app.post("/__test/login", async (c) => {
  if (!isTestAuthEnabled(c.env)) return c.notFound();
  const body = await c.req.json().catch(() => null);
  const email = body && typeof body.email === "string" ? body.email.trim() : "";
  if (!email) return c.json({ ok: false, error: "email is required." }, 400);
  const account = await ensureSyntheticAccount(c.env, email, body?.verified !== false);
  const cookie = await issueTestSessionCookie(c.env, account.id);
  if (!cookie) return c.notFound();
  return c.json({ ok: true, account: publicProfile(account) }, 200, { "set-cookie": cookie });
});
app.get(
  "/",
  (c) => c.json({
    ok: true,
    service: "ai-teacher-backend",
    environment: c.env.ENVIRONMENT || "production",
    endpoints: [
      "/api/health",
      "/api/signup",
      "/api/student",
      "/api/curriculum",
      "/api/curriculum/subject",
      "/api/r2/image",
      "/api/r2/pdf",
      "/api/sessions",
      "/api/chat",
      "/api/lesson",
      "/api/practice"
    ]
  })
);
app.get("/api/health", async (c) => {
  const dbOk = await checkDbHealth(c.env.DB);
  let r2Subjects = 0;
  let r2Ok = false;
  try {
    const idx = await getPromptFilesIndex(c.env);
    r2Subjects = idx.count || idx.files.length;
    r2Ok = true;
  } catch {
    r2Ok = false;
  }
  return c.json({
    ok: dbOk && r2Ok,
    service: "ai-teacher-backend",
    environment: c.env.ENVIRONMENT || "production",
    database: { ok: dbOk, name: "ai-teacher-db" },
    curriculumR2: { ok: r2Ok, bucket: "lessons", totalSubjects: r2Subjects },
    geminiConfigured: Boolean((c.env.GEMINI_API_KEY || "").trim()),
    primaryModel: c.env.GEMINI_MODEL,
    timestamp: (/* @__PURE__ */ new Date()).toISOString()
  });
});
app.get("/api/me", async (c) => {
  const account = await currentAccount(c);
  if (!account) return c.json({ ok: false, signIn: true, error: "Authentication required." }, 401);
  return c.json({ ok: true, account: publicProfile(account) });
});
app.post("/api/auth/logout", async (c) => {
  const cookie = await destroySession(c.env, c.req.header("cookie"));
  return c.json({ ok: true }, 200, { "set-cookie": cookie });
});
app.post("/api/onboarding/curriculum", async (c) => {
  const account = await currentAccount(c);
  if (!account) return c.json({ ok: false, signIn: true, error: "Authentication required." }, 401);
  const body = await c.req.json().catch(() => null);
  if (!body) return c.json({ ok: false, error: "Invalid JSON body." }, 400);
  const tree = await getCurriculumTree(c.env);
  const result = await lockCurriculumSelection(c.env, account.id, tree, {
    level: body.level === "university" ? "university" : "school",
    stage: typeof body.stage === "string" ? body.stage : void 0,
    className: typeof body.className === "string" ? body.className : void 0
  });
  if (result.status === "locked") {
    return c.json({ ok: true, account: publicProfile(result.account) });
  }
  if (result.status === "already-locked") {
    return c.json(
      {
        ok: false,
        locked: true,
        error: "Your curriculum is already confirmed and cannot be changed.",
        account: publicProfile(result.account)
      },
      409
    );
  }
  if (result.status === "invalid") {
    const notVerified = result.reason === "email-not-verified";
    return c.json(
      {
        ok: false,
        reason: result.reason,
        error: notVerified ? "Email verification required." : "Invalid curriculum selection."
      },
      notVerified ? 403 : 400
    );
  }
  return c.json({ ok: false, error: "Account not found." }, 404);
});
var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
var MIN_PASSWORD_LENGTH = 8;
async function completeAccountSignIn(c, account, student, extra = {}) {
  await c.env.DB.prepare("UPDATE accounts SET last_login_at = ? WHERE id = ?").bind((/* @__PURE__ */ new Date()).toISOString(), account.id).run();
  const studentId = student && typeof student === "object" && "id" in student ? String(student.id) : "";
  if (studentId) {
    await c.env.DB.prepare("UPDATE students SET account_id = ? WHERE id = ?").bind(account.id, studentId).run();
  }
  let cookie;
  try {
    cookie = await issueSessionCookie(c.env, account.id, {
      userAgent: c.req.header("user-agent"),
      ip: c.req.header("x-real-ip") || c.req.header("cf-connecting-ip")
    });
  } catch (err) {
    console.error("Failed to create session:", err);
    return c.json({ ok: false, error: "Failed to create the login session." }, 500);
  }
  return c.json({ ok: true, ...extra, student, account: publicProfile(account) }, 200, {
    "set-cookie": cookie
  });
}
__name(completeAccountSignIn, "completeAccountSignIn");
app.post("/api/signup", async (c) => {
  const body = await c.req.json().catch(() => null);
  if (!body) return c.json({ ok: false, error: "Invalid JSON body." }, 400);
  const email = typeof body.email === "string" ? body.email.trim() : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (!EMAIL_RE.test(email)) {
    return c.json({ ok: false, error: "Valid email is required." }, 400);
  }
  if (password.length < MIN_PASSWORD_LENGTH || password.length > 200) {
    return c.json(
      { ok: false, error: `Password must be ${MIN_PASSWORD_LENGTH}-200 characters.` },
      400
    );
  }
  const normalizedEmail = email.toLowerCase();
  const existing = await getAccountByEmail(c.env, normalizedEmail);
  if (existing) {
    return c.json(
      { ok: false, exists: true, error: "An account with this email already exists. Sign in instead." },
      409
    );
  }
  const id = crypto.randomUUID();
  await c.env.DB.prepare(
    "INSERT INTO accounts (id, email, email_verified, password_hash) VALUES (?, ?, 1, ?)"
  ).bind(id, normalizedEmail, await hashPassword(password)).run();
  const account = await getAccountById(c.env, id);
  if (!account) {
    return c.json({ ok: false, error: "Failed to create the account." }, 500);
  }
  const student = await upsertStudent(c.env.DB, {
    email,
    level: typeof body.level === "string" ? body.level : "",
    grade: typeof body.grade === "string" ? body.grade : "",
    className: typeof body.className === "string" ? body.className : "",
    preferredLang: typeof body.lang === "string" ? body.lang : typeof body.preferredLang === "string" ? body.preferredLang : "ar"
  });
  c.executionCtx.waitUntil(
    emitFrontendWebhook(c.env, "student.signed_up", {
      studentId: student.id,
      level: student.level,
      grade: student.grade
    })
  );
  return completeAccountSignIn(c, account, student, { returning: false });
});
var DUMMY_PASSWORD_HASH = "pbkdf2-sha256$100000$00000000000000000000000000000000$0000000000000000000000000000000000000000000000000000000000000000";
app.post("/api/auth/login", async (c) => {
  const body = await c.req.json().catch(() => null);
  if (!body) return c.json({ ok: false, error: "Invalid JSON body." }, 400);
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (!email || !password) {
    return c.json({ ok: false, error: "Email and password are required." }, 400);
  }
  const account = await getAccountByEmail(c.env, email);
  const valid = await verifyPassword(password, account?.password_hash || DUMMY_PASSWORD_HASH);
  if (!account || !valid) {
    return c.json({ ok: false, error: "Invalid email or password." }, 401);
  }
  const student = await getStudentByEmail(c.env.DB, account.email);
  return completeAccountSignIn(c, account, student, { returning: true });
});
app.get("/api/student", async (c) => {
  const account = await currentAccount(c);
  if (!account) {
    return c.json({ ok: false, signIn: true, error: "Authentication required." }, 401);
  }
  const student = await getStudentByEmail(c.env.DB, account.email);
  if (!student) {
    return c.json({ ok: false, error: "Student not found." }, 404);
  }
  const [sessions, progress] = await Promise.all([
    listSessions(c.env.DB, student.id, 15),
    getStudentProgressSummary(c.env.DB, student.id, 15)
  ]);
  return c.json({ ok: true, student, sessions, progress });
});
app.get("/api/curriculum", async (c) => {
  const account = await currentAccount(c);
  if (!account) return c.json({ ok: false, signIn: true, error: "Authentication required." }, 401);
  const fullTree = await getCurriculumTree(c.env);
  const access = accessForAccount(fullTree, account);
  if (!access.allowed) return curriculumAccessError(c, access.reason);
  const tree = filterCurriculumTree(fullTree, access);
  const stageFilter = normalizeText(c.req.query("stage") || "");
  const classFilter = normalizeText(c.req.query("className") || "");
  const searchFilter = normalizeText(c.req.query("q") || "");
  let stages = tree.stages;
  if (stageFilter) {
    stages = stages.filter((s) => normalizeText(s.stage) === stageFilter);
  }
  if (classFilter || searchFilter) {
    stages = stages.map((s) => ({
      ...s,
      classes: s.classes.filter((cl) => !classFilter || normalizeText(cl.className) === classFilter).map((cl) => ({
        ...cl,
        subjects: cl.subjects.filter(
          (sub) => !searchFilter || normalizeText(sub.subject).includes(searchFilter)
        )
      })).filter((cl) => cl.subjects.length > 0)
    })).filter((s) => s.classes.length > 0);
  }
  return c.json({
    ok: true,
    locked: { stage: access.stage, className: access.className },
    totalSubjects: stages.reduce(
      (sum, s) => sum + s.classes.reduce((n, cl) => n + cl.subjects.length, 0),
      0
    ),
    updatedAt: tree.updatedAt,
    stages
  });
});
app.get("/api/curriculum/subject", async (c) => {
  const account = await currentAccount(c);
  if (!account) return c.json({ ok: false, signIn: true, error: "Authentication required." }, 401);
  const fullTree = await getCurriculumTree(c.env);
  const access = accessForAccount(fullTree, account);
  if (!access.allowed) return curriculumAccessError(c, access.reason);
  const pathParam = (c.req.query("path") || "").trim();
  const subject = (c.req.query("subject") || "").trim();
  if (pathParam && !canReadSubjectPath(pathParam, access)) {
    return c.json(
      { ok: false, forbidden: true, error: "This subject is outside your locked curriculum." },
      403
    );
  }
  const entry = await resolveSubjectEntry(c.env, {
    subjectPath: pathParam || void 0,
    stage: access.stage,
    className: access.className,
    subject: subject || void 0
  });
  if (!entry) {
    return c.json({ ok: false, error: "Curriculum subject not found in R2." }, 404);
  }
  const bundle = await loadSubjectBundle(c.env, entry);
  const book = bundle.pack.sourceDependencies?.books?.[0];
  const catalog = (bundle.pack.lessonCatalog || []).map((item) => {
    const fullImgKey = item.imagePath ? `mind/${bundle.entry.subjectPath}/${item.imagePath}` : void 0;
    return {
      index: item.index,
      lessonPageName: item.lessonPageName.normalize("NFKC"),
      sourcePdfPage: item.sourcePdfPage,
      imagePath: item.imagePath,
      imageUrl: fullImgKey ? buildImageApiUrl(fullImgKey) : void 0,
      imageCaption: item.imageCaption,
      bookDisplayName: item.bookDisplayName
    };
  });
  return c.json({
    ok: true,
    subjectPath: bundle.entry.subjectPath,
    category: inferSubjectCategory(bundle.pack.label?.subject || ""),
    label: bundle.pack.label,
    book: {
      authority: book?.authority || "\u062C\u0645\u0647\u0648\u0631\u064A\u0629 \u0627\u0644\u0639\u0631\u0627\u0642 \u2014 \u0648\u0632\u0627\u0631\u0629 \u0627\u0644\u062A\u0631\u0628\u064A\u0629",
      pdfSource: book?.pdfSource,
      pdfPageCount: book?.pdfPageCount,
      markdownFile: book?.markdownFile,
      pdfKey: bundle.pdfKey,
      pdfUrl: bundle.pdfKey ? buildPdfApiUrl(bundle.pdfKey) : void 0
    },
    contentPolicySummary: bundle.pack.contentPolicy?.summary,
    lessons: catalog
  });
});
app.get("/api/r2/image", async (c) => {
  const key = (c.req.query("key") || "").trim();
  if (!key || key.includes("..") || !key.startsWith("mind/") || !/\.(jpe?g|png|webp)$/i.test(key)) {
    return c.json({ ok: false, error: "Invalid image key." }, 400);
  }
  const account = await currentAccount(c);
  if (!account) return c.json({ ok: false, signIn: true, error: "Authentication required." }, 401);
  const fullTree = await getCurriculumTree(c.env);
  const access = accessForAccount(fullTree, account);
  if (!access.allowed) return curriculumAccessError(c, access.reason);
  const subjectPath = key.split("/").slice(1, 4).join("/");
  if (!canReadSubjectPath(subjectPath, access)) {
    return c.json({ ok: false, forbidden: true, error: "This image is outside your locked curriculum." }, 403);
  }
  const obj = await c.env.LESSONS_BUCKET.get(key);
  if (!obj) {
    return c.json({ ok: false, error: "Lesson image not found." }, 404);
  }
  const ext = key.split(".").pop()?.toLowerCase();
  const contentType = ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg";
  return new Response(obj.body, {
    headers: {
      "content-type": obj.httpMetadata?.contentType || contentType,
      "cache-control": "public, max-age=86400"
    }
  });
});
app.get("/api/r2/pdf", async (c) => {
  const key = (c.req.query("key") || "").trim();
  if (!key || key.includes("..") || !key.startsWith("\u0627\u0644\u0645\u0646\u0627\u0647\u062C \u0627\u0644\u062F\u0631\u0627\u0633\u064A\u0647 \u0644\u0643\u0644 \u0627\u0644\u0635\u0641\u0648\u0641/") || !/\.pdf$/i.test(key)) {
    return c.json({ ok: false, error: "Invalid PDF key." }, 400);
  }
  const account = await currentAccount(c);
  if (!account) return c.json({ ok: false, signIn: true, error: "Authentication required." }, 401);
  const fullTree = await getCurriculumTree(c.env);
  const access = accessForAccount(fullTree, account);
  if (!access.allowed) return curriculumAccessError(c, access.reason);
  if (!await isPdfKeyAllowed(c.env, access.stage, access.className, key)) {
    return c.json({ ok: false, forbidden: true, error: "This book is outside your locked curriculum." }, 403);
  }
  const rangeHeader = c.req.header("range");
  const obj = await c.env.LESSONS_BUCKET.get(
    key,
    rangeHeader ? { range: c.req.raw.headers } : void 0
  );
  if (!obj) {
    return c.json({ ok: false, error: "PDF book not found." }, 404);
  }
  const fileName = key.split("/").pop() || "book.pdf";
  const headers = new Headers();
  headers.set("content-type", "application/pdf");
  headers.set("accept-ranges", "bytes");
  headers.set("cache-control", "public, max-age=86400");
  headers.set("content-disposition", `inline; filename*=UTF-8''${encodeURIComponent(fileName)}`);
  if ("range" in obj && obj.range) {
    const r = obj.range;
    const start = r.offset ?? 0;
    const len = r.length ?? obj.size - start;
    headers.set("content-range", `bytes ${start}-${start + len - 1}/${obj.size}`);
    headers.set("content-length", String(len));
    return new Response(obj.body, { status: 206, headers });
  }
  headers.set("content-length", String(obj.size));
  return new Response(obj.body, { status: 200, headers });
});
async function sessionOwnedByAnotherAccount(c, session) {
  const ownerId = session.student_id || null;
  if (!ownerId) return false;
  const account = await currentAccount(c);
  if (!account) return true;
  const student = await getStudentByEmail(c.env.DB, account.email);
  return !student || student.id !== ownerId;
}
__name(sessionOwnedByAnotherAccount, "sessionOwnedByAnotherAccount");
app.get("/api/sessions", async (c) => {
  const account = await currentAccount(c);
  const email = account ? account.email : (c.req.query("email") || "").trim();
  const limit = Math.min(50, Math.max(1, Number(c.req.query("limit") || 20)));
  let studentId = null;
  if (email) {
    const student = await getStudentByEmail(c.env.DB, email);
    if (!student) {
      return c.json({ ok: true, sessions: [] });
    }
    studentId = student.id;
  }
  const sessions = await listSessions(c.env.DB, studentId, limit);
  return c.json({ ok: true, sessions });
});
app.get("/api/sessions/:id", async (c) => {
  const id = c.req.param("id");
  const data = await getSessionWithMessages(c.env.DB, id);
  if (!data.session) {
    return c.json({ ok: false, error: "Session not found." }, 404);
  }
  if (await sessionOwnedByAnotherAccount(c, data.session)) {
    return c.json({ ok: false, error: "Session not found." }, 404);
  }
  return c.json({ ok: true, ...data });
});
app.delete("/api/sessions/:id", async (c) => {
  const id = c.req.param("id");
  const data = await getSessionWithMessages(c.env.DB, id);
  if (!data.session) {
    return c.json({ ok: false }, 404);
  }
  if (await sessionOwnedByAnotherAccount(c, data.session)) {
    return c.json({ ok: false }, 404);
  }
  const deleted = await deleteSessionById(c.env.DB, id);
  return c.json({ ok: deleted });
});
async function executeTutorTurn(c, endpoint, body, isLessonStart) {
  const lang = typeof body.lang === "string" && body.lang.trim() ? body.lang.trim() : "ar";
  const mode = normalizeTutorMode(body.mode);
  const account = await currentAccount(c);
  const email = account ? account.email : typeof body.email === "string" ? body.email.trim() : "";
  const level = typeof body.level === "string" ? body.level.trim() : "";
  const grade = typeof body.grade === "string" ? body.grade.trim() : "";
  const className = typeof body.className === "string" ? body.className.trim() : "";
  const subject = typeof body.subject === "string" ? body.subject.trim() : "";
  const subjectPath = typeof body.subjectPath === "string" ? body.subjectPath.trim() : "";
  const topic = typeof body.topic === "string" ? body.topic.trim() : "";
  const lessonIndex = typeof body.lessonIndex === "number" && Number.isFinite(body.lessonIndex) ? body.lessonIndex : void 0;
  const imageDataUrl = typeof body.imageDataUrl === "string" && body.imageDataUrl.startsWith("data:image/") ? body.imageDataUrl : void 0;
  const fileName = typeof body.fileName === "string" ? body.fileName.trim() : void 0;
  const fileText = typeof body.fileText === "string" ? body.fileText : void 0;
  const rawMessage = typeof body.message === "string" && body.message.trim() ? body.message.trim() : topic ? lang === "ar" ? `\u0627\u0634\u0631\u062D \u0644\u064A \u062F\u0631\u0633: ${topic}` : `Explain the lesson: ${topic}` : imageDataUrl ? lang === "ar" ? "\u062D\u0644 \u0648\u0627\u0634\u0631\u062D \u0647\u0630\u0647 \u0627\u0644\u0645\u0633\u0623\u0644\u0629 \u0645\u0646 \u0627\u0644\u0635\u0648\u0631\u0629 \u062E\u0637\u0648\u0629 \u0628\u062E\u0637\u0648\u0629" : "Solve and explain the problem in this image step by step" : "";
  if (!rawMessage) {
    return { status: 400, payload: { ok: false, error: "message or topic is required." } };
  }
  let student = email ? await getStudentByEmail(c.env.DB, email) : null;
  if (email && !student) {
    student = await upsertStudent(c.env.DB, {
      email,
      level,
      grade,
      className,
      preferredLang: lang
    });
  }
  const effectiveLevel = level || student?.level || "";
  const effectiveGrade = grade || student?.grade || "";
  const effectiveClass = className || student?.class_name || "";
  const entry = await resolveSubjectEntry(c.env, {
    subjectPath: subjectPath || void 0,
    level: effectiveLevel || void 0,
    grade: effectiveGrade || void 0,
    className: effectiveClass || void 0,
    subject: subject || void 0,
    queryText: `${topic} ${rawMessage}`
  });
  const bundle = entry ? await loadSubjectBundle(c.env, entry) : null;
  const retrieved = bundle ? retrieveRelevantLessons(bundle, `${topic} ${rawMessage}`, lessonIndex, 3) : null;
  const session = await ensureSession(c.env.DB, {
    sessionId: typeof body.sessionId === "string" ? body.sessionId.trim() : void 0,
    studentId: student?.id ?? null,
    level: effectiveLevel,
    grade: effectiveGrade,
    subject: bundle?.pack.label?.subject || subject,
    subjectPath: bundle?.entry.subjectPath || subjectPath,
    mode,
    lang,
    title: topic || rawMessage.slice(0, 60)
  });
  const history = await getRecentMessages(c.env.DB, session.id, 6);
  await addMessage(c.env.DB, {
    sessionId: session.id,
    role: "user",
    content: rawMessage,
    metadata: {
      topic: topic || null,
      hasImage: Boolean(imageDataUrl),
      fileName: fileName || null,
      subjectPath: bundle?.entry.subjectPath || null
    }
  });
  const optimized = buildOptimizedTutorPrompt({
    lang,
    mode,
    userMessage: rawMessage,
    topic,
    level: effectiveLevel,
    grade: effectiveGrade,
    bundle,
    retrieved,
    history,
    fileName,
    fileText,
    hasImage: Boolean(imageDataUrl)
  });
  let completion;
  try {
    completion = await callGemini(c.env, {
      systemPrompt: optimized.systemPrompt,
      userTextPrompt: optimized.userTextPrompt,
      imageDataUrl,
      maxTokens: mode === "quick" ? 1100 : 1800
    });
  } catch (err) {
    await logAiUsage(c.env.DB, {
      sessionId: session.id,
      endpoint,
      subjectPath: bundle?.entry.subjectPath || null,
      model: c.env.GEMINI_MODEL || "unknown",
      status: "error"
    });
    return {
      status: 502,
      payload: {
        ok: false,
        sessionId: session.id,
        error: err instanceof Error ? err.message : "AI provider error."
      }
    };
  }
  const parsed = parseTutorModelOutput(
    completion.content,
    topic || bundle?.pack.label?.subject || rawMessage.slice(0, 48),
    lang
  );
  if (bundle && retrieved) {
    const matchedSources = toMatchedSources(bundle, retrieved);
    parsed.source = {
      subjectPath: bundle.entry.subjectPath,
      stage: bundle.pack.label?.stage || "",
      className: bundle.pack.label?.className || "",
      subject: bundle.pack.label?.subject || "",
      bookDisplayName: bundle.pack.sourceDependencies?.books?.[0]?.markdownFile?.replace(/\.md$/, ""),
      pdfKey: bundle.pdfKey || void 0,
      pdfUrl: bundle.pdfKey ? buildPdfApiUrl(bundle.pdfKey) : void 0,
      matchedLessons: matchedSources
    };
    if (matchedSources[0]?.imagePath && !parsed.blocks.some((b) => b.image_key)) {
      parsed.blocks[0].image_key = matchedSources[0].imagePath;
    }
    if (isLessonStart || matchedSources.length > 0) {
      await recordLessonProgress(c.env.DB, {
        studentId: student?.id ?? null,
        sessionId: session.id,
        subjectPath: bundle.entry.subjectPath,
        topic: topic || rawMessage.slice(0, 100),
        lessonPageName: matchedSources[0]?.lessonPageName,
        imageKey: matchedSources[0]?.imagePath,
        lang
      });
    }
  }
  await Promise.all([
    updateSessionTitle(c.env.DB, session.id, parsed.title),
    addMessage(c.env.DB, {
      sessionId: session.id,
      role: "assistant",
      content: parsed.reply,
      steps: parsed.steps,
      metadata: {
        title: parsed.title,
        introSpeech: parsed.introSpeech,
        blocks: parsed.blocks,
        implicit_question: parsed.implicit_question,
        implicit_answer: parsed.implicit_answer,
        source: parsed.source,
        model: completion.model
      }
    }),
    logAiUsage(c.env.DB, {
      sessionId: session.id,
      endpoint,
      subjectPath: bundle?.entry.subjectPath || null,
      model: completion.model,
      promptTokens: completion.promptTokens,
      completionTokens: completion.completionTokens,
      latencyMs: completion.latencyMs,
      status: "ok"
    })
  ]);
  c.executionCtx.waitUntil(
    emitFrontendWebhook(c.env, "tutor.turn_completed", {
      sessionId: session.id,
      endpoint,
      subjectPath: bundle?.entry.subjectPath || null,
      model: completion.model,
      latencyMs: completion.latencyMs
    })
  );
  return {
    status: 200,
    payload: {
      ok: true,
      sessionId: session.id,
      model: completion.model,
      usage: {
        promptTokens: completion.promptTokens,
        completionTokens: completion.completionTokens,
        latencyMs: completion.latencyMs
      },
      ...parsed
    }
  };
}
__name(executeTutorTurn, "executeTutorTurn");
app.post("/api/chat", async (c) => {
  const body = await c.req.json().catch(() => null);
  if (!body) return c.json({ ok: false, error: "Invalid JSON body." }, 400);
  const res = await executeTutorTurn(c, "/api/chat", body, false);
  return c.json(res.payload, res.status);
});
app.post("/api/tutor/ask", async (c) => {
  const body = await c.req.json().catch(() => null);
  if (!body) return c.json({ ok: false, error: "Invalid JSON body." }, 400);
  const res = await executeTutorTurn(c, "/api/tutor/ask", body, false);
  return c.json(res.payload, res.status);
});
app.post("/api/lesson", async (c) => {
  const body = await c.req.json().catch(() => null);
  if (!body) return c.json({ ok: false, error: "Invalid JSON body." }, 400);
  const res = await executeTutorTurn(c, "/api/lesson", body, true);
  return c.json(res.payload, res.status);
});
app.post("/api/tutor/start", async (c) => {
  const body = await c.req.json().catch(() => null);
  if (!body) return c.json({ ok: false, error: "Invalid JSON body." }, 400);
  const res = await executeTutorTurn(c, "/api/tutor/start", body, true);
  return c.json(res.payload, res.status);
});
async function handlePractice(c, body) {
  const action = body.action === "check" ? "check" : "generate";
  const lang = typeof body.lang === "string" && body.lang.trim() ? body.lang.trim() : "ar";
  const account = await currentAccount(c);
  const email = account ? account.email : typeof body.email === "string" ? body.email.trim() : "";
  const level = typeof body.level === "string" ? body.level.trim() : "";
  const grade = typeof body.grade === "string" ? body.grade.trim() : "";
  const className = typeof body.className === "string" ? body.className.trim() : "";
  const subject = typeof body.subject === "string" ? body.subject.trim() : "";
  const subjectPath = typeof body.subjectPath === "string" ? body.subjectPath.trim() : "";
  const topic = typeof body.topic === "string" ? body.topic.trim() : "";
  const count = Math.min(5, Math.max(1, Number(body.count || 3)));
  const student = email ? await getStudentByEmail(c.env.DB, email) : null;
  const entry = await resolveSubjectEntry(c.env, {
    subjectPath: subjectPath || void 0,
    level: level || student?.level || void 0,
    grade: grade || student?.grade || void 0,
    className: className || student?.class_name || void 0,
    subject: subject || void 0,
    queryText: topic || (typeof body.question === "string" ? body.question : "")
  });
  const bundle = entry ? await loadSubjectBundle(c.env, entry) : null;
  const retrieved = bundle ? retrieveRelevantLessons(bundle, topic || (typeof body.question === "string" ? body.question : ""), void 0, 2) : null;
  const prompt = buildPracticePrompt({
    lang,
    topic,
    count,
    bundle,
    retrieved,
    action,
    question: typeof body.question === "string" ? body.question : void 0,
    studentAnswer: typeof body.studentAnswer === "string" ? body.studentAnswer : void 0,
    expectedAnswer: typeof body.expectedAnswer === "string" ? body.expectedAnswer : void 0
  });
  const completion = await callGemini(c.env, {
    systemPrompt: prompt.systemPrompt,
    userTextPrompt: prompt.userTextPrompt,
    maxTokens: 1200,
    temperature: 0.3
  });
  const parsed = parsePracticeModelOutput(completion.content, lang);
  if (action === "check") {
    await recordPracticeAttempt(c.env.DB, {
      sessionId: typeof body.sessionId === "string" ? body.sessionId : null,
      studentId: student?.id ?? null,
      subjectPath: bundle?.entry.subjectPath || subjectPath,
      question: typeof body.question === "string" ? body.question : "",
      studentAnswer: typeof body.studentAnswer === "string" ? body.studentAnswer : "",
      expectedAnswer: typeof body.expectedAnswer === "string" ? body.expectedAnswer : "",
      isCorrect: Boolean(parsed.isCorrect),
      feedback: typeof parsed.feedback === "string" ? parsed.feedback : ""
    });
  }
  await logAiUsage(c.env.DB, {
    sessionId: typeof body.sessionId === "string" ? body.sessionId : null,
    endpoint: "/api/practice",
    subjectPath: bundle?.entry.subjectPath || null,
    model: completion.model,
    promptTokens: completion.promptTokens,
    completionTokens: completion.completionTokens,
    latencyMs: completion.latencyMs,
    status: "ok"
  });
  return {
    status: 200,
    payload: {
      ok: true,
      action,
      subjectPath: bundle?.entry.subjectPath || null,
      model: completion.model,
      ...parsed
    }
  };
}
__name(handlePractice, "handlePractice");
app.post("/api/practice", async (c) => {
  const body = await c.req.json().catch(() => null);
  if (!body) return c.json({ ok: false, error: "Invalid JSON body." }, 400);
  const res = await handlePractice(c, body);
  return c.json(res.payload, res.status);
});
app.post("/api/tutor/practice", async (c) => {
  const body = await c.req.json().catch(() => null);
  if (!body) return c.json({ ok: false, error: "Invalid JSON body." }, 400);
  const res = await handlePractice(c, body);
  return c.json(res.payload, res.status);
});
var index_default = app;
export {
  index_default as default
};
//# sourceMappingURL=index.js.map
