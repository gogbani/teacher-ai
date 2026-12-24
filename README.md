# Lysna School | Teacher AI

> وثيقة التسليم الفني — 24 ديسمبر 2026. المستودع: [teacher-ai](https://github.com/gogbani/teacher-ai) — الفرع `main` — خاص. آخر commit تمت مراجعته: `cd7ccdb956412cb7f604c9b9c3ada07c1ff3c8e6`.
>
> **نسخة محدّثة بعد جرد المصدر الكامل والتحقق الحي من Cloudflare (24 ديسمبر 2026):** تشمل الشجرة الكاملة للملفات المتتبعة (181 ملفاً)، ومخطط D1 الكامل، وحالة Cloudflare الحية (العاملان، D1، R2، Vectorize، AI Gateway)، وفحص الصوت والمدرس الذكي.

## وصف المشروع بالتفصيل

Lysna School هي مدرسة إلكترونية عراقية تفاعلية، وليست مجرد روبوت محادثة عام. هدفها تقديم تجربة مدرس خصوصي رقمي مرتبط بالكتب المدرسية الرسمية، بحيث يختار الطالب مادته ويتلقى شرحاً تدريجياً باللغة العربية واللهجة العراقية، مع صبورة تعليمية وسرد صوتي وتمارين وتغذية راجعة ومراجعة بحسب مستوى الإتقان. يستهدف المشروع مختلف المواد الدراسية، ولا يقتصر على الرياضيات. لا يعني ذلك أن تغطية جميع الصفوف والمواد قد اختبرت بالكامل.

### رحلة الطالب والوظائف

- تسجيل الحساب والدخول واستعادة سياق المحادثة؛ اختيار الكتاب والمادة عند بدء محادثة جديدة (السلوك المطلوب).
- فهم السؤال وتحديد الدرس والطبعة والصفحة، ثم استرجاع الأدلة من المنهج الأصلي بدلاً من الاعتماد على معرفة النموذج وحدها.
- شرح متدرج، عرض القوانين والكسور والجذور والرسومات العلمية على الصبورة، وقراءة الشرح صوتياً بالعربية العراقية.
- طرح تمارين وتلميحات، تصحيح الإجابات، متابعة الإتقان والمراجعة المتباعدة، مع المحافظة على التمرين غير المكتمل.
- إسناد الشرح إلى مصادر المنهج والتحقق المستقل قبل العرض؛ عدم تقديم مسودة ناقصة على أنها جواب صحيح.
- إدارة الحسابات والحصص والفهرسة والأرشفة والاحتفاظ بالبيانات في الخلفية. عرض الصور التعليمية الكامل مؤجل بحسب آخر توجيه سابق.

## الهيكل البرمجي الفعلي للمستودع

الشجرة التالية كاملة للملفات المتتبعة في `main` عند `cd7ccdb`: **181 ملفاً** (36 في `back-end`، 144 في `front-end`، و`.gitignore`). مجلد `front-end/site/vendor/katex/` يُنسخ أثناء البناء (`npm run vendor:katex`) ولا يُتتبع في Git.

```text
teacher-ai/ (main @ cd7ccdb)
├── .gitignore
├── README.md                                   (هذه الوثيقة)
├── front-end/                                 (144 ملفاً)
│   ├── package.json · package-lock.json · tsconfig.json · wrangler.toml
│   ├── .gitignore · .dev.vars.example · README.md
│   ├── archive/
│   │   ├── worker.v58.bundled.js
│   │   └── SHA256.v58.json
│   ├── src/
│   │   ├── worker.ts
│   │   └── env.d.ts
│   ├── site/                                  (132 ملفاً)
│   │   ├── index.html · signin.html · signup.html · chat.html · robots.txt
│   │   ├── js/                                (31 ملفاً)
│   │   │   ├── مُحمَّل فعلاً: i18n-resolve.js
│   │   │   ├── index.html: i18n.js · main-v2.js
│   │   │   ├── signin.html: i18n.js · api-client.js · lessons.js · auth-entry-text-v1.js · auth-entry-v1.js
│   │   │   ├── signup.html: i18n.js · api-client.js · lessons.js · auth-entry-text-v1.js · auth-country-v1.js · auth-entry-v2.js
│   │   │   ├── chat.html: i18n-settings-v2.js · api-client-v2.js · lessons.js · whiteboard-ink-v1.js
│   │   │   │   · tts-gemini-v1.js · chat-settings-board-v7.js · chat-subscription-v1.js · whiteboard-hover-v3.js
│   │   │   └── نسخ قديمة غير مُحمَّلة: chat.js · chat-settings-v1.js · chat-settings-lessons-v1.js
│   │   │       · chat-settings-orb-v1.js · chat-settings-board-v1..v6.js · i18n-settings-v1.js · main.js
│   │   │       · signup.js · whiteboard-hover-v1.js · whiteboard-hover-v2.js
│   │   ├── css/                               (14 ملفاً)
│   │   ├── images/                            (70 ملفاً)
│   │   ├── fonts/                             (8 ملفات)
│   │   └── i18n/                              (ar.json · en.json · de.json · README.md)
│   └── tests/classroom.test.mjs
└── back-end/                                  (36 ملفاً)
    ├── package.json · package-lock.json · tsconfig.json · wrangler.toml
    ├── index.js · index.js.map                 (حزمة سابقة متتبعة)
    ├── scripts/
    │   ├── edge-tts-server.py
    │   └── reindex-vectorize.sh
    ├── src/
    │   ├── index.ts · types.ts
    │   ├── utils/arabic.ts
    │   └── services/                           (24 ملفاً)
    │       ├── accounts.ts · aiCache.ts · curriculumAccess.ts · curriculum.ts
    │       ├── db.ts · edgeTts.ts · editions.ts · gemini.ts
    │       ├── hybrid.ts · illustration.ts · learning.ts · lessonSources.ts
    │       ├── passwords.ts · pdfIndex.ts · pdfPages.ts · promptOptimizer.ts
    │       ├── quality.ts · rateLimit.ts · science.ts · sessionAuth.ts
    │       └── sse.ts · testAuth.ts · vectorize.ts · webhook.ts
    └── tests/tutor.test.mjs
```

### مسؤوليات الوحدات

| الملف | المسؤولية الفعلية من المصدر |
|---|---|
| front-end/src/worker.ts | Worker الواجهة: `ASSETS` من `site/`، تمرير `/api/*` إلى `BACKEND` (Service Binding ثم `BACKEND_API_URL`)، استقبال `/webhook/backend` بتوقيع HMAC-SHA256 مع سقف 1 MB، وحماية `/chat` و`/chat.html` عبر `/api/me` وإعادة التوجيه إلى `/signin?next=…` |
| front-end/site/index.html | الصفحة التعريفية — تحميل `i18n.js` و`main-v2.js` |
| front-end/site/signin.html | تسجيل الدخول — تحميل `i18n.js` و`api-client.js` و`lessons.js` و`auth-entry-text-v1.js` و`auth-entry-v1.js` |
| front-end/site/signup.html | إنشاء الحساب والمنهج — نفس الملفات + `auth-country-v1.js` و`auth-entry-v2.js` |
| front-end/site/chat.html | الصف والمحادثة والصبورة — تحميل `i18n-settings-v2.js`، `api-client-v2.js`، `lessons.js`، `vendor/katex/katex.min.js`، `whiteboard-ink-v1.js`، `tts-gemini-v1.js`، `chat-settings-board-v7.js`، `chat-subscription-v1.js`، `whiteboard-hover-v3.js` |
| api-client-v2.js | عميل API لصفحة المحادثة مع بث SSE (`sendChat` و`startLesson` عبر `postTutorStream`) |
| api-client.js | عميل API لصفحتي الدخول والتسجيل (بدون بث) |
| chat-settings-board-v7.js | المحادثة والإعدادات والصبورة والتمرين والمراجعة في صفحة المحادثة |
| whiteboard-ink-v1.js | رسم الصبورة والرسوم العلمية وتطبيع معادلات KaTeX |
| tts-gemini-v1.js | تشغيل السرد الصوتي القادم من `POST /api/tts` |
| back-end/src/index.ts | تطبيق Hono: المسارات، تنفيذ جولة المدرس (`executeTutorTurn`)، التمارين، الصوت، `/api/health` |
| types.ts | أنواع Bindings (`Env`) والسجلات |
| services/accounts.ts | الحسابات، القفل الذرّي للمنهج، اشتقاق الصلاحيات |
| services/curriculumAccess.ts | قواعد التحقق من اختيار الصف/المادة المقفلة |
| services/sessionAuth.ts | جلسات `lysna_session` (رمز 256-بت، تجزئة SHA-256 في D1، 3 ساعات) |
| services/passwords.ts | PBKDF2-SHA256 بـ100,000 دورة، والتحقق من `sha256$…` القديم وترقيته عند الدخول |
| services/testAuth.ts | جلسات اختبار محلية فقط عند `TEST_AUTH=1` |
| services/curriculum.ts / lessonSources.ts | اكتشاف R2 وبناء شجرة المنهج وربط الدروس بالمصادر |
| services/hybrid.ts / vectorize.ts | الاسترجاع الهجين (BM25 + متجهات bge-m3 + RRF) والفهرسة الدلالية |
| services/pdfIndex.ts / pdfPages.ts | فهرسة وقراءة صفحات PDF الأصلية |
| services/editions.ts | تمييز الطبعات |
| services/science.ts | الفحص العلمي/الحسابي للخطوات والصيغ |
| services/learning.ts | فهم السؤال، التدريج، خطة التدريس والإتقان والمراجعة المتباعدة |
| services/gemini.ts | عميل Gemini عبر AI Gateway: تفويض النماذج، retry/backoff، بث SSE، وTTS |
| services/quality.ts | المراجعة المستقلة والتحقق قبل العرض (`verifiedCompletion`) |
| services/aiCache.ts | ذاكرة AI مؤقتة معزولة لكل حساب + أرشفة في R2 |
| services/promptOptimizer.ts | بناء system/user prompt وعقود JSON وتنقية الصبورة |
| services/rateLimit.ts | قفل محاولات الدخول والتسجيل + حصص AI (دقيقة/يوم/توكنات/IP) |
| services/illustration.ts | توليد الصور التوضيحية عبر Workers AI (flux/SDXL) — ليست Gemini |
| services/edgeTts.ts / scripts/edge-tts-server.py | عميل Edge-TTS عبر WebSocket وخدمة محلية اختيارية؛ `edgeTts.ts` غير مستورد حالياً في `index.ts` |
| services/sse.ts / webhook.ts / db.ts | مساعدات SSE، إرسال Webhooks موقعة، ومخطط D1 والاستعلامات |
| utils/arabic.ts | تطبيع العربية، الرموز، ربط الصفوف بمجلدات R2، والعلامات |

### هيكل Cloudflare الفعلي (مؤكد من `wrangler.toml` ومن الإصدارات المنشورة)

| العامل | Binding | المورد / القيمة |
|---|---|---|
| Frontend | ASSETS | `./site` |
| Frontend | BACKEND | Service binding → `ai-teacher-backend` |
| Frontend | BACKEND_API_URL (var) | `https://ai-teacher-backend.ahmedsafaa5599.workers.dev` |
| Frontend | FRONTEND_ENV (var) | `production` |
| Frontend | BACKEND_API_KEY (secret) | اختياري — يُمرَّر كـ`x-api-key` |
| Frontend | WEBHOOK_SECRET (secret) | التحقق من توقيع `POST /webhook/backend` |
| Backend | FRONTEND | Service binding → `ai-teacher-frontend` (production) |
| Backend | DB | D1: `ai-teacher-db` |
| Backend | LESSONS_BUCKET | R2: `lessons` |
| Backend | AI_RESPONSES | R2: `lessons-response` |
| Backend | AI_CACHE | KV: `AI_CACHE` |
| Backend | VECTORIZE | Vectorize: `lessons` — `@cf/baai/bge-m3`، 1024 أبعاد، cosine |
| Backend | AI | Workers AI (للصور التوضيحية فقط) |
| Backend | AI Gateway | `lysna` / `google-ai-studio/v1beta` — المصادقة إلزامية (`AI_GATEWAY_TOKEN`) |
| Backend | الأسرار (أسماء فقط) | `AI_GATEWAY_TOKEN` · `BACKEND_API_KEY` · `GEMINI_API_KEY` · `SESSION_SECRET` · `WEBHOOK_SECRET` |
| Backend | متغيرات النماذج | `GEMINI_MODEL=gemini-2.5-flash` · `GEMINI_COMPLEX_MODEL=gemini-2.5-flash` · `GEMINI_FALLBACK_MODEL=gemini-3.5-flash-lite` · `GEMINI_FALLBACK_MODELS=gemini-flash-lite-latest` · `GEMINI_TTS_MODEL=gemini-2.5-flash-preview-tts` · `GEMINI_TTS_LANGUAGE=ar-IQ` |
| Backend | متغيرات Gateway | `CLOUDFLARE_ACCOUNT_ID` · `AI_GATEWAY_ID=lysna` · `AI_GATEWAY_CACHE_TTL=0` · `GEMINI_BASE_URL=https://gateway.ai.cloudflare.com/v1/<account>/lysna/google-ai-studio/v1beta` · `GEMINI_REQUEST_TIMEOUT_MS=180000` · `GEMINI_THINKING_LEVEL=MINIMAL` |
| Backend | متغيرات أخرى | `PDF_INLINE_MODE=weak` · `PDF_INLINE_MAX_BYTES=2500000` · `RETENTION_AI_RESPONSE_DAYS=90` · `RETENTION_CHAT_DAYS=365` · `MULTIMODEL_MODE=parallel` · `MULTIMODEL_PROVIDERS=openrouter` · `OPENROUTER_MODEL=qwen/qwen4-35b-a3b` · `OPENROUTER_TTS_MODEL=openai/gpt-audio-mini` — ملاحظة: متغيرات `MULTIMODEL_*` و`OPENROUTER_*` غير مستخدمة في الكود الحالي (لا تظهر في `back-end/src`) |
| Backend | الجدولة | Cron يومي `30 2 * * *` (تنظيف الاحتفاظ) |
| Backend | البناء | `[build] command = "npm run check"` في `wrangler.toml` |

```mermaid
flowchart TD
    P[Student browser] --> F[Frontend Worker / worker.ts]
    F --> AS[Static HTML JS CSS KaTeX]
    F -->|BACKEND service binding| B[Backend Worker / index.ts]
    B --> D[D1 ai-teacher-db]
    B --> R[R2 lessons]
    B --> V[Vectorize lessons]
    B --> W[Workers AI]
    B --> C[KV AI_CACHE]
    B --> G[AI Gateway lysna]
    G --> M[Gemini teaching and review]
    G --> T[Gemini TTS]
    B --> A[R2 lessons-response]
    B -->|FRONTEND binding / webhook| F
```

### الحالة المتحققة حياً (Cloudflare MCP — 24 ديسمبر 2026)

**النشر — Workers Builds مرتبط بمستودع GitHub الخاص:**

| العامل | Git root directory | Branch / Path includes | Build command | Deploy command | آخر بناء لـ`cd7ccdb` | الإصدار الحي |
|---|---|---|---|---|---|---|
| `ai-teacher-backend` | `/back-end` | `main` / `back-end/**` | `npx wrangler deploy --dry-run` | `npx wrangler deploy --keep-vars` | نجاح — 11:53:11Z | v103 — 2026-12-24T11:53:03Z |
| `ai-teacher-frontend` | `/front-end` | `main` / `*` | `npm run check` | `npm run deploy` | نجاح — 11:53:02Z | v135 — 2026-12-24T11:52:56Z |

- GitHub `main` = `cd7ccdb`، وفروع أخرى غير منشورة: `fix/chat-stream-rendering`، `fix/r2-chat-latency`، `tutor-question-understanding`.
- `/api/health` للخلفية (مباشر): `ok:true`، `tutorVersion:"verified-lesson-v9"`، `database.ok:true` (15 جدولاً)، `curriculumR2:{ok:true,bucket:"lessons",totalSubjects:127}`، `aiCache:{kv:true,responsesBucket:true,responsesBucketName:"lessons-response"}`، `geminiConfigured:true`، `primaryModel:"gemini-2.5-flash"`، `aiGateway:{id:"lysna",geminiBaseViaGateway:true,complexModel:"gemini-2.5-flash",narrationModel:"gemini-2.5-flash-preview-tts",authTokenConfigured:true,cacheTtl:"0",skipCache:true,thinkingLevel:"MINIMAL"}`.
- `/api/health` للواجهة: `ok:true`، `backendLinked:true`، `backendUrl` و`webhookEndpoint` مطابقان لـ`wrangler.toml`، و`GET /` يعيد `200 text/html`.

**D1 `ai-teacher-db` — المخطط الكامل (15 جدول تطبيق) والأعداد الحية:**

| الجدول | الأعمدة | عدد الصفوف الحي |
|---|---|---|
| `accounts` | id, email (unique), email_verified, password_hash, level, locked_stage, locked_class, locked_at, last_login_at, created_at, updated_at | 1 |
| `auth_sessions` | id (تجزئة توكن الجلسة), account_id, created_at, expires_at, last_seen_at, user_agent, ip | 4 |
| `students` | id, email (unique), account_id, level, grade, class_name, preferred_lang, created_at, updated_at | 1 |
| `sessions` | id, student_id, level, grade, subject, subject_path, mode, lang, title, created_at, updated_at | 6 |
| `messages` | id, session_id, role, content, steps_json, metadata_json, created_at | 42 |
| `lesson_progress` | id, student_id, session_id, subject_path, topic, lesson_page_name, image_key, lang, created_at | 17 |
| `issued_exercises` | id, student_id, subject_path, lesson_index, question, answer, source_revision, created_at | 0 |
| `practice_attempts` | id, session_id, student_id, subject_path, question, student_answer, expected_answer, is_correct, feedback, created_at | 0 |
| `ai_usage_logs` | id, session_id, endpoint, subject_path, model, prompt_tokens, completion_tokens, latency_ms, status, created_at | 25 |
| `ai_response_cache` | cache_key, endpoint, model, r2_key, prompt_tokens, completion_tokens, hits, created_at, last_hit_at | 17 |
| `auth_throttle` | key, failures, window_started_at, locked_until, updated_at | 7 |
| `curriculum_books` | subject_path, book_key, file_name, edition, school_year, pages, content_hash, updated_at (PK: subject_path + book_key) | 3 |
| `curriculum_index_state` | r2_key (PK), content_hash, vector_ids, chunks, version, snapshot_json, indexed_at | 318 |
| `curriculum_index_history` | id, r2_key, content_hash, vector_ids, chunks, version, snapshot_json, replaced_at | 0 |
| `email_verifications` | id, account_id, created_at, expires_at, used_at | 1 |

(توجد أيضاً جداول داخلية من D1: `_cf_KV`، `d1_migrations`، `sqlite_sequence`.) حجم قاعدة البيانات الحي ~7.9 MB.

**Vectorize و R2 والفهرسة:**
- Vectorize `lessons`: 1024 أبعاد/تشابه cosine، `vectorCount: 5092`، `processedUpToDatetime: 2026-12-24T01:01:41.750Z`.
- `curriculum_index_state`: 318 صفاً = 159 ملف `.md` + 159 ملف `.csv`، مجموع الأجزاء (chunks) 5028، وتغطي **123 مجلد صف/مادة** من أصل 127 مادة يعيدها `/api/health`؛ الفهرسة بين 2026-12-24T00:59:14Z و01:01:00Z. `curriculum_index_history` فارغ.
- `curriculum_books`: 3 كتب في الإعدادية/السادس علمي — الرياضيات (260 صفحة)، الكيمياء (320 صفحة)، الأحياء (`pages = null`).
- R2: `lessons` (أُنشئ 2026-12-22T03:03:57Z) و`lessons-response` (أُنشئ 2026-12-22T04:07:30Z).

**الصوت (Voice) — فحص المصدر والسلوك الحي:**
- الواجهة: `front-end/site/js/tts-gemini-v1.js` يستدعي `POST /api/tts` (نفس أصل الموقع، `credentials: 'same-origin'`، مهلة 13 ثانية مع `AbortController`، وإعادة استخدام محلية للصوت في الذاكرة حتى 8 MB دون `localStorage`).
- الخلفية: `index.ts` مسار `/api/tts` → حساب اختياري + حصة `narration:true` → ذاكرة KV `tts:v3:<sha256(account|voice|language|text)>` → `callGeminiTts` في `gemini.ts` → AI Gateway → `gemini-2.5-flash-preview-tts`؛ يُحوَّل PCM إلى WAV ويُؤرشف في R2 `lessons-response/ai-audio/…`. الصوت `Kore` (أنثى) / `Puck` (ذكر)، اللغة `ar-IQ`، ومعه تعليمات نبرة مدرّس عراقي. عند فشل Gemini: بديل محلي اختياري عبر `EDGE_TTS_URL` (edge-tts) للعربية فقط ثم 502. ملاحظة: `back-end/src/services/edgeTts.ts` غير مستورد في أي مكان في `src`.
- دليل حي من سجل AI Gateway: طلبات `google/gemini-2.5-flash-preview-tts` ناجحة 200 (آخرها 2026-12-24T11:54:28Z، مدة 9015 ms)؛ ومحاولتان لـ`google/gemini-2.5-flash-tts` أعادت 403.

**المدرس الذكي (AI agent) — فحص المصدر والسلوك الحي:**
- الواجهة: `chat-settings-board-v7.js` يستدعي فقط `window.LysnaApi` (`sendChat` و`startLesson` عبر بث SSE في `api-client-v2.js`، و`practice` عبر `POST /api/practice`)؛ لا توجد عناوين مزودين خارجيين في JS الموقع (فقط `http://www.w3.org/2000/svg` و`fonts.googleapis.com`).
- الخلفية: `executeTutorTurn` في `index.ts` → `routeModelsForQuestion` (يقدّم `GEMINI_COMPLEX_MODEL` للأسئلة الصعبة/الصورة/PDF/الطول > 220) → `callGeminiCached` (`aiCache.ts`) → `verifiedCompletion` (`quality.ts`) → `callGemini` (`gemini.ts`) → Cloudflare AI Gateway. المراجعة المستقلة (`review = true` دائماً في مسار التدريس) نداء آخر بنفس عميل Gemini وبوابة AI Gateway.
- فرض Gateway: `resolveBaseUrl` في `gemini.ts` يرفض الإنتاج (`ENVIRONMENT=production`) إذا غاب `GEMINI_BASE_URL` المطابق لـ`gatewayBase` أو غاب `AI_GATEWAY_TOKEN`، فلا يوجد مسار مباشر إلى `generativelanguage.googleapis.com` في الإنتاج.
- النموذج: `GEMINI_MODEL` و`GEMINI_COMPLEX_MODEL` = `gemini-2.5-flash`. دليل حي من سجل البوابة: طلبا `google/gemini-2.5-flash` (2026-12-24T11:47:22Z و11:51:36Z) أعادا **404**، فانتقل الكود إلى البدائل `google/gemini-3.5-flash-lite` (200) و`google/gemini-flash-lite-latest` (200). أي أن AI Gateway مستخدم لكل الطلبات، لكن `gemini-2.5-flash` لم يَعُد متاحاً من Google AI Studio في هذه اللحظة والرد يأتي من البديل المضبوط.
- إعداد بوابة `lysna` الحي: `authentication: true`، `collect_logs: true`، `cache_ttl: 2628288` (الكود يرسل `cf-aig-cache-ttl: 0`)، `retry_max_attempts: 3`؛ لا توجد مفاتيح مزودين مخزنة في البوابة (`providers: []`).

### التقنيات والإعدادات المؤكدة من المصدر

- الواجهة: TypeScript Worker + HTML/CSS/JavaScript، إصدار الحزمة 58.0.0، Node.js 20+، KaTeX 0.16.22.
- الخلفية: TypeScript 5.9.3، Hono ^4.7.0، pdf-lib 1.17.1، esbuild 0.28.2 للاستخدام التطويري، Wrangler ^4.173.1 في الحزمتين.
- التدريس والمراجعة: GEMINI_MODEL وGEMINI_COMPLEX_MODEL مضبوطتان على gemini-2.5-flash؛ بدائل مضبوطة gemini-3.5-flash-lite وgemini-flash-lite-latest. هذه قيم المصدر وليست إثباتاً لتوافر النماذج أو استخدامها الحي.
- الصوت: `gemini-2.5-flash-preview-tts` عبر AI Gateway، `ar-IQ`، Kore/Puck؛ وبديل Edge TTS المحلي اختياري فقط (`EDGE_TTS_URL`). المتغيرات `MULTIMODEL_MODE=parallel` و`MULTIMODEL_PROVIDERS=openrouter` و`OPENROUTER_MODEL=qwen/qwen4-35b-a3b` و`OPENROUTER_TTS_MODEL` موجودة في `wrangler.toml` لكنها **غير مستخدمة** في الكود الحالي (لا تظهر في `back-end/src`).
- الحصص: 12 طلب/دقيقة لكل حساب، 300 طلب/يوم، 250,000 توكن/يوم، و40 طلب/دقيقة لكل IP؛ الصوت يستخدم مفتاح الدقيقة `tts:min:<accountId>` بنفس حد 12/دقيقة ويتشارك حد اليوم والتوكنات.
- مهلة Gemini المضبوطة 180000 ms، التفكير MINIMAL، وAI_GATEWAY_CACHE_TTL=0. إرفاق PDF عند ضعف النص بسقف 2500000 بايت.
- مهمة الاحتفاظ اليومية 02:30 UTC، أرشيف AI لمدة 90 يوماً، والمحادثات 365 يوماً حسب الإعداد؛ يجب تدقيق الخصوصية لأن الأرشيف موصوف بأنه يحفظ الطلب والإجابة الكاملين.
- الواجهة تمرر /api/* و/webhook/* و/chat و/chat.html إلى Worker أولاً. تفضل Service Binding وتستخدم عنوان Backend احتياطياً.
- البناء: في كل مجلد npm ci ثم npm run check؛ الواجهة توفر npm run dev وnpm run deploy وnpm run deploy:dry، وتنسخ أصول KaTeX تلقائياً. الخلفية تستخدم npm run check في إعداد البناء وnpx wrangler deploy للنشر.

مصادر هذه الإضافة: [إعداد الواجهة](https://github.com/gogbani/teacher-ai/blob/main/front-end/wrangler.toml)، [إعداد الخلفية](https://github.com/gogbani/teacher-ai/blob/main/back-end/wrangler.toml)، [حزمة الواجهة](https://github.com/gogbani/teacher-ai/blob/main/front-end/package.json)، [حزمة الخلفية](https://github.com/gogbani/teacher-ai/blob/main/back-end/package.json). تم جرد شجرة المصدر كاملة ومراجعة مخطط D1 والتحقق من الحالة الحية في Cloudflare في 24 ديسمبر 2026 (انظر الأقسام أعلاه)؛ لم تُدرج قيم الأسرار أو معرفات الحساب.

---

## 1. الهدف والقواعد الثابتة
مدرسة ذكية تعتمد على المنهج العراقي، تشرح الدروس وتجيب عن الأسئلة وتعرض المعادلات والرسومات على الصبورة وتقدم التدريب والصوت. يجب دعم جميع المواد وليس الرياضيات فقط، واللغة العربية واللهجة العراقية. **يمنع تغيير التصميم الحالي أو توزيع عناصر الواجهة دون موافقة صاحب المشروع.** الأولوية للدقة العلمية، ثم سرعة الاستجابة، ثم كفاءة التكلفة. لا تعرض إجابة غير متحققة لمجرد تحسين السرعة.

**قاعدة إلزامية (AI Gateway + Gemini 2.5 Flash):** كل طلبات الذكاء الاصطناعي للمدرس الذكي والمراجعة المستقلة والتمارين والصوت تمر عبر **Cloudflare AI Gateway** (`AI_GATEWAY_ID=lysna`، `https://gateway.ai.cloudflare.com/v1/<account>/lysna/google-ai-studio/v1beta`) مع المصادقة عبر `AI_GATEWAY_TOKEN` (`cf-aig-authorization`). يُمنع أي اتصال مباشر بمزود خارج البوابة في الإنتاج. النموذج الأساسي للتدريس والمراجعة والتمارين هو **Gemini 2.5 Flash** (`gemini-2.5-flash`)، ونموذج الصوت **Gemini 2.5 Flash TTS** (`gemini-2.5-flash-preview-tts`).

## 2. البنية المعمارية
| المكون | الوظيفة |
|---|---|
| ai-teacher-frontend | Cloudflare Worker للواجهة والمحادثة والصبورة والصوت |
| ai-teacher-backend | Cloudflare Worker لمعالجة الطلبات والمنهج والتحقق |
| D1 | بيانات التطبيق والفهارس والحصص — 15 جدولاً (المخطط الكامل في القسم أعلاه) |
| R2 | الكتب الأصلية ومقاطع المحتوى التعليمي (`lessons`، `lessons-response`) |
| Cloudflare AI Gateway (lysna) | مسار طلبات Gemini ومراقبة المزود — المصادقة إلزامية والبوابة مستخدمة لكل طلبات Gemini في الإنتاج |
| Gemini 2.5 Flash | `gemini-2.5-flash` للتدريس والمراجعة والتمارين + `gemini-2.5-flash-preview-tts` للصوت؛ البدائل المضبوطة تُستخدم عند رفض النموذج الأساسي (سجل حي: 404) |
| bge-m3 + BM25 + RRF | الاسترجاع الهجين مؤكد في الكود (`hybrid.ts`: BM25 k1=1.4 b=0.75، RRF k=60، الدرجة النهائية 0.45 دلالي + 0.35 كلمات + 0.2 RRF + تعزيز/خفض) |
| KaTeX | عرض المعادلات والكسور والجذور |
| GitHub + Wrangler | إدارة المصدر والبناء والنشر |

```mermaid
flowchart TD
 U[Student] --> F[Frontend Worker]
 F --> B[Backend Worker]
 B --> D[D1]
 B --> R[R2 textbooks]
 B --> S[Hybrid retrieval and reranking]
 D --> S
 R --> S
 S --> G[AI Gateway lysna]
 G --> M[Gemini Flash]
 M --> V[Independent review and validation]
 V --> F
 F --> K[KaTeX board and diagrams]
 F --> A[Voice playback]
```
المخطط منطقي وليس جرداً مؤكداً لجميع bindings أو مسارات API.

## 3. خط معالجة المدرس الذكي
1. التحقق من الجلسة والحصة والصلاحيات.
2. تحديد المادة والصف والكتاب والطبعة والدرس والصفحة المطلوبة.
3. تطبيع اللهجة العراقية (شنو، شلون، ليش، وين) والأحرف گ/چ/ڤ/پ والأخطاء الإملائية البسيطة.
4. البحث الهجين بالكلمات والدلالة ثم دمج الترتيب وإعادة الترتيب، مع تعزيز عنوان الدرس والتطابق الحرفي وتخفيض نتائج OCR غير المفيدة.
5. قراءة الأدلة من صفحات الكتب الأصلية أو المقاطع المتاحة في R2، وتقييد الطلبات الصريحة بالصفحة الصحيحة.
6. توليد درس منظم عبر AI Gateway مع موازنة حجم المخرجات حسب التعقيد.
7. مراجعة مستقلة وفحص JSON والمصادر والخطوات العلمية والحسابات قبل العرض.
8. عرض النص المتحقق والصبورة، وإتاحة السرد الصوتي دون تعطيل الطلبات التالية.
9. حفظ السجل والتمارين والتقدم، وتأجيل الأعمال غير الحرجة عند الإمكان.

## 4. سجل التعديلات المثبتة في GitHub
المصدر هو رسائل commits، وليس اختباراً مستقلاً لكل سطر أو إثباتاً للنشر الحي.

| التاريخ UTC | Commit | التغيير |
|---|---|---|
| 24/12 11:52 | [cd7ccdb](https://github.com/gogbani/teacher-ai/commit/cd7ccdb956412cb7f604c9b9c3ada07c1ff3c8e6) | تقييد JSON، قبول التعليقات التوضيحية كنص، تصفية مفاتيح الصور المختلقة قبل فحص الصفحات، الإبقاء على المراجعة المستقلة، مشاركة فترة توقف 6 ساعات للنماذج المؤكد إيقافها |
| 24/12 11:46 | [5d8842e](https://github.com/gogbani/teacher-ai/commit/5d8842e3a7ae3a2709ac79611dc77b8ef488d3f5) | إصلاح مصادقة Gemini ومعالجة redirects يدوياً ورفض ردود Gateway غير الناجحة وعدم اتباع Location؛ اختبارات 307 وأخطاء المزود |
| 24/12 11:36 | [f89084b](https://github.com/gogbani/teacher-ai/commit/f89084bc4ae2eddedda7a1901d5673265f6826b6) | توجيه Gemini 2.5 Flash للتدريس والمراجعة عبر lysna، حماية مسار الإنتاج، تقييد محاولات الصوت وإعادة استخدامه، فصل حصص الدقيقة مع بقاء الحد اليومي، تحرير طابور الصبورة أثناء السرد وحفظ النص المتحقق عند انقطاع البث |
| 24/12 11:18 | [dd8b6e4](https://github.com/gogbani/teacher-ai/commit/dd8b6e4e4bfd8500dc696773bd2fdc4d57c2a597) | تسريع الاستجابة: تقديم النموذج الأساسي، backoff، تقليص prompt، إزالة ترتيب متكرر، تجميع إعداد المخطط، توازي القراءات المستقلة، تأجيل الأرشفة وإرسال الرد قبل المحاسبة |
| 24/12 11:09 | [11f9cc7](https://github.com/gogbani/teacher-ai/commit/11f9cc7244c272fc85c3b4436c963bd52f99c1bf) | ربط الأدلة بالطبعة، استعادة رياضيات الخامس والمواد PDF-only، تمييز أجزاء العربية وترقيم الأحياء، فحص التمارين والتلميحات والحسابات والتغذية الراجعة وحفظ التمارين غير المكتملة وقياس زمن المراحل |
| 24/12 00:29 | [22532dd](https://github.com/gogbani/teacher-ai/commit/22532dd5b089289eb2220d8b6a64e7fad81c06eb) | قراءة PDF الأصلي وأدلة الفصول وإعادة استخدام مقاطع R2، تحميل انتقائي لكائنات PDF الكبيرة وتطبيع رموز KaTeX |
| 23/12 23:29 | [ad34075](https://github.com/gogbani/teacher-ai/commit/ad340759c5e61c812badfcd95746644760fc355f) | التحقق العلمي قبل العرض، رفض المسودات الناقصة، تدريب حسب الإتقان ومراجعة متباعدة لكل درس، رسومات واختبارات بناء |
| 23/12 23:02 | [69a20c4](https://github.com/gogbani/teacher-ai/commit/69a20c40ca33a93385e0aed600780c8ac295ffb7) | فحص صياغة JavaScript في بناء الواجهة |
| 23/12 23:01 | [3974063](https://github.com/gogbani/teacher-ai/commit/39740634c4bc9a77ac14bb233f30e42ee5001b2b) | إلغاء طلبات السرد القديمة عند إيقاف الصوت |
| 23/12 23:01 | [50dbfb7](https://github.com/gogbani/teacher-ai/commit/50dbfb739f529399c44835b35abb6f8cef3b0ce9) | ميزانية مخرجات متكيفة وحجز الحصص |
| 23/12 23:01 | [9495000](https://github.com/gogbani/teacher-ai/commit/9495000385877b96b08610d048893c7076f281f3) | دروس أطول وإزالة مقتطفات النموذج الخام من سجلات التحليل |
| 23/12 23:01 | [649520d](https://github.com/gogbani/teacher-ai/commit/649520d6979ac712444783569373621c6797de00) | عزل ذاكرة AI المؤقتة لكل حساب ورفض JSON الناقص من cache |
| 23/12 22:32 | [5d22105](https://github.com/gogbani/teacher-ai/commit/5d221050538f08cc9c658b5014a90f3eccae979c) | إصدار أصول محرك الرسومات العلمية |
| 23/12 22:32 | [2030460](https://github.com/gogbani/teacher-ai/commit/2030460ac4527564ed3dabef9f699690729cd65f) | توافق توليد الرسومات مع عقود بيانات المحرك |
| 23/12 22:32 | [c792598](https://github.com/gogbani/teacher-ai/commit/c792598a556afb2ab7e77687786da6ced32f8b03) | تجنب الخرائط ومخططات القوى العامة المضللة |

## 5. الأمان — مؤكد من الكود
- auth_throttle (`back-end/src/services/rateLimit.ts`): خمس محاولات لكل حساب خلال 10 دقائق ثم قفل 15 دقيقة؛ 20 محاولة لكل IP خلال 10 دقائق ثم قفل 15 دقيقة؛ 10 تسجيلات لكل IP في الساعة ثم قفل ساعة. النجاح يمسح مفتاح الحساب فقط. HTTP 429 مع Retry-After.
- PBKDF2-SHA256 بـ100,000 دورة (`PBKDF2_ITERATIONS` في `passwords.ts`) والتجزئة المخزنة `pbkdf2-sha256$<iter>$<salt>$<hash>`؛ القديم `sha256$<salt>$<hash>` يُتحقق منه ويُرقّى عند الدخول الناجح. ملاحظة: `README.md` القديم و`.agent/rules` المحليان يذكران العكس، وهما قديمان.
- WEBHOOK_SECRET: رفض الطلب عند غياب السر، وسقف جسم الطلب 1 MB أثناء القراءة.
- BACKEND_API_KEY: حماية reindex وrollback ومنع جلسة الطالب من تشغيل الفهرسة. لا تضع قيمته في GitHub.
- حجز ذري للحصص: 12 طلب/دقيقة لكل حساب، 300 طلب/يوم، 250,000 توكن/يوم، 40 طلب/دقيقة لكل IP؛ الصوت (`narration:true`) يستخدم مفتاح الدقيقة `tts:min:<accountId>` وحدّه 12/دقيقة، ويتشارك مع حد اليوم والتوكنات وحد الـIP.
- مطلوب اختبار عزل الحسابات، CSRF/XSS بحسب آلية الجلسات، التحقق من الصلاحيات، منع prompt injection من الكتب، وإخفاء الأسرار وبيانات الطلاب من السجلات. هذه نقاط تدقيق وليست ثغرات مثبتة.

## 6. الصبورة والصوت والواجهة
- KaTeX: أبلغت سجلات البناء السابقة عن vendor:katex ورفع JS/CSS/fonts. التطبيع مثبت في commit 22532dd. اختبر الجذور والكسور والأسس والمعادلات متعددة الأسطر واتجاه RTL وعدم ظهور SQRT كنص خام.
- الرسومات: عقود بيانات وفحص ورسومات علمية محسنة؛ يلزم اختبار الرسومات لكل مادة ومنع الرسومات المضللة.
- الصور: عرض صورة من الكتاب وصورة توضيحية اختيارية عند الحاجة مطلب سابق مؤجل. لا يعد مكتملاً لمجرد تصفية مفاتيح الصور المختلقة.
- الصوت: إعادة استخدام الصوت وإلغاء الطلبات القديمة وتقييد المحاولات وتحرير طابور الصبورة. يلزم اختبار التشغيل والإيقاف والاستئناف والنطق العربي وتزامن النص.
- المحادثة: مشكلة الوميض أثناء البث ومشكلة عدم ظهور الرسائل في بعض أحجام الشاشة لا تزالان بحاجة إلى إعادة إنتاج واختبار بصري.
- الكتب: يجب عرض قائمة اختيار الكتب عند بدء محادثة جديدة فقط، لا عند تسجيل الدخول أو العودة لمحادثة سابقة. تحقق من عدم تنزيل الكتب كاملة بلا داعٍ.

## 7. النشر والتشغيل
**الحالة المتحققة (24 ديسمبر 2026):** GitHub `main` عند `cd7ccdb`، وCloudflare Workers Builds مرتبط بالمستودع وينشر كل عامل من مجلده: `back-end/` → `ai-teacher-backend` (root `/back-end`، build `npx wrangler deploy --dry-run`، deploy `npx wrangler deploy --keep-vars`) و`front-end/` → `ai-teacher-frontend` (root `/front-end`، build `npm run check`، deploy `npm run deploy`). آخر بناءين للـcommit `cd7ccdb` كلاهما نجح والإصداران الحيان v103 (الخلفية) وv135 (الواجهة)، ومجرى الدفع إلى `main` يشغّل البناء تلقائياً.

سجل سابق: نجاح نشر يدوي ورفع 62 أصلاً ثابتاً باستخدام Wrangler 4.176.0، وفحص TypeScript وأصول KaTeX. `/api/health` كان سليماً وجداول D1 قابلة للقراءة.

```bash
git clone https://github.com/gogbani/teacher-ai.git
cd teacher-ai
git status
git log -10 --oneline
```
حدد مجلد كل Worker من المستودع وراجع package.json وwrangler.toml أو wrangler.jsonc قبل التنفيذ. الأوامر التالية إرشادية وتنفذ داخل مجلد العامل المناسب بعد التحقق من scripts:

```bash
npm ci
npx tsc --noEmit
npm run vendor:katex # للواجهة إذا كان script موجوداً
npx wrangler deploy --dry-run
# بعد نجاح الاختبارات والتأكد من الحساب والبيئة:
npx wrangler deploy
```
لا تنشر تلقائياً من هذا المستند. راجع bindings الخاصة بـD1 وR2 وAI Gateway، والأسرار، وتوافق مخطط البيانات. احتفظ بمعرف الإصدار السابق وخطة rollback؛ رجوع الكود لا يعيد البيانات تلقائياً.

## 8. النواقص وخطة العمل
| الأولوية | المهمة | معيار القبول |
|---|---|---|
| P0 | التحقق من نشر آخر commit في العاملين | ✅ تم التحقق 24 ديسمبر: العاملان منشوران من `cd7ccdb` (v103/v135) و`/api/health` سليم للاثنين؛ ما زال يلزم اختبار وظيفي حي |
| P0 | Gemini عبر Gateway | ✅ المسار مؤكد: كل طلبات Gemini تمر عبر `lysna` (لا مسار مباشر في الإنتاج). ملاحظة حية: `gemini-2.5-flash` أعاد 404 من Google AI Studio والرد الحالي يأتي من البديل `gemini-3.5-flash-lite`؛ يلزم قرار بشأن النموذج |
| P0 | المدرس لا يرد أو يتأخر | اختبار أسئلة حقيقية ومتابعات؛ رد متحقق أو رسالة خطأ مفهومة دون تعليق |
| P0 | سلامة الأدلة | الصفحة والطبعة والمادة صحيحة؛ عدم اختلاق مصدر أو عرض إجابة ناقصة |
| P1 | فهرسة المنهج | الحالة الحية: 318 مدخلاً (159 md + 159 csv) لـ123 مجلد صف/مادة من 127 مادة في `/api/health`، 5028 جزءاً، 5092 متجهاً؛ ما زال يلزم التحقق من 4 مواد غير مفهرسة وتغطية الصفحات لا مجرد عدد المواد |
| P1 | أداء R2 وقائمة الكتب | لا تحميل كامل عند فتح محادثة قديمة؛ اختبار cold/warm |
| P1 | الصبورة KaTeX | كسور وجذور وأسس صحيحة بصرياً دون تغيير التصميم |
| P1 | الوميض والـviewport | لا اختفاء أو إعادة بناء غير ضرورية للرسائل أثناء البث، واختبار الهاتف وسطح المكتب |
| P1 | الصوت | إيقاف فوري، عدم تداخل المقاطع، عدم تعطيل الأسئلة التالية |
| P1 | الأمان والحصص | اختبارات تزامن وعزل الحسابات ورفض الصلاحيات غير المسموحة |
| P1 | مراقبة الأداء | قياس p50/p95 لكل مرحلة، أخطاء المزود، cache hit، تكلفة الطلب |
| P2 | صور المنهج والرسومات | اختبار الصورة المرتبطة بالصفحة عند الحاجة؛ الصور التوليدية مؤجلة |
| P2 | النسخ الاحتياطي والاستعادة | تجربة استعادة D1/R2 في بيئة اختبار |
| P2 | توثيق المصدر | ✅ تم جرد الملفات وD1 schema وbindings والتحقق الحي؛ يبقى تحديث هذا المستند بعد كل تغيير |

## 9. مصفوفة الاختبارات المطلوبة
- تسجيل دخول صحيح وخاطئ ومتزامن، وتسجيل حساب، وانتهاء الجلسة.
- طالب يحاول reindex أو rollback: رفض. طلب إداري مصادق: اختبار في بيئة آمنة.
- سؤال باللهجة العراقية وسؤال بتهجئة خاطئة، وتغيير مادة أو طبعة، وطلب صفحة محددة.
- سؤال رياضيات مع جذر وكسر، سؤال فيزياء برسم، سؤال أحياء بصفحة محددة، سؤال عربي متعدد الأجزاء، ومادة PDF-only.
- تمرين صحيح وخاطئ، تلميح، تمرين غير مكتمل، واستئناف جلسة.
- فشل مزود AI وانقطاع البث وJSON ناقص ومفتاح صورة غير موجود.
- سؤال ثان أثناء الصوت، وإيقاف الصوت، وإعادة تشغيله، ومقارنة زمن الطلب.
- دخول أول مرة وعودة لمحادثة سابقة ومحادثة جديدة؛ اختبار الهاتف والمتصفح.
- مقارنة لقطات التصميم قبل وبعد أي إصلاح.

## 10. مراقبة الأداء والتكلفة
قس زمن المصادقة والاسترجاع وR2 والتوليد والمراجعة وأول رد متحقق والسرد، مع p50/p95 ومعدل الخطأ لكل نموذج. لا توجد قياسات فعلية حديثة في هذه الوثيقة؛ لا يجوز ادعاء تحسن رقمي قبل الاختبار. استخدم cache معزولاً حسب الحساب والكتاب والطبعة والدرس وإصدار النموذج، وحدوداً للمهل والمحاولات، واحتفظ بالمراجعة المستقلة. تجنب حفظ نصوص الطلاب أو مفاتيح API في logs. تحقق من تكلفة الاسترجاع والمراجعة والصوت بصورة منفصلة.

## 11. قواعد التسليم لأي مطور أو وكيل AI
- **استخدم Cloudflare AI Gateway لكل نداءات الذكاء الاصطناعي، والنموذج الأساسي Gemini 2.5 Flash**: التدريس والمراجعة المستقلة والتمارين عبر `gemini-2.5-flash` والصوت عبر `gemini-2.5-flash-preview-tts`، مروراً ببوابة `lysna` (`google-ai-studio/v1beta`) ومصادقة `AI_GATEWAY_TOKEN`. ممنوع تجاوز البوابة أو استخدام مزود آخر للتدريس/الصوت. التفاصيل في `.agent/rules/cloudflare-ai-gateway-gemini-2-5-flash.mdc`.
- افحص آخر commit وحالة النشر قبل التعديل؛ لا تكرر إصلاحاً موجوداً.
- لا تغير التصميم. لا تحذف المراجعة المستقلة لتسريع الإجابة.
- اكتب اختبار regression لكل عطل، وافحص العاملين قبل النشر.
- لا تضع الأسرار أو بيانات الطلاب في المصدر أو التوثيق.
- سجل سبب التغيير والملفات المتأثرة ونتائج الاختبار ومعرف commit والنشر وخطة الرجوع.
- لا تصف ميزة بأنها مكتملة إلا بعد اختبارها في البيئة المطلوبة.

## 12. حدود هذه الوثيقة
تم التحقق من بيانات المستودع ورسائل آخر 15 commit، ثم أُجري جرد كامل لشجرة المصدر المتتبعة (181 ملفاً) ومراجعة مخطط D1 (15 جدولاً) والتحقق من حالة Cloudflare الحية عبر Cloudflare MCP (العاملان، D1، R2، Vectorize، AI Gateway) في 24 ديسمبر 2026 — انظر قسم «الحالة المتحققة حياً» أعلاه. أُضيف هذا `README.md` إلى المستودع ونُشر عبر `main` → Cloudflare Workers Builds. ما زال غير مثبت: الاختبارات الوظيفية الحية بجلسة طالب (الدخول، الأسئلة الحقيقية، الصبورة بصرياً، الصوت الفعلي في المتصفح، الهاتف/سطح المكتب)، وتحديث المستند يجري بعد كل تغيير لاحق.
