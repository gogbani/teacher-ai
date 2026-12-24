# المدرسة الذكية العراقية | Lysna School

وثيقة المشروع والتشغيل في 24 كانون الأول 2026، إصدار المدرّس `verified-lesson-v11`. [المستودع](https://github.com/gogbani/teacher-ai) · [المدرسة](https://ai-teacher-frontend.ahmedsafaa5599.workers.dev/) · [فحص الخادم](https://ai-teacher-backend.ahmedsafaa5599.workers.dev/api/health).

## وصف المشروع ورحلة الطالب

Lysna مدرسة إلكترونية للمنهج العراقي. يختار الطالب صفّه وفرعه، ويعمل مع مدرّس ذكي على صفحات محددة من كتابه. تعرض المحادثة جواباً قصيراً، وتعرض الصبورة الخطوات والرموز والجداول والرسوم عند الحاجة. يستطيع الطالب سماع الشرح، وطلب تلميح، وإرسال حل للتصحيح ومتابعة نقاط الضعف في تمارين لاحقة. يدعم التطبيق العربية والإنكليزية والألمانية، ويبقي عنوان الدرس ومصطلحات الكتاب في سياقها الأصلي.

1. بعد تسجيل الدخول يختار الطالب المرحلة والصف. في الإعدادية يختار الفرع العلمي أو الأدبي صراحةً. يعرض التطبيق ملخصاً قبل تثبيت الاختيار مرة واحدة في D1.
2. عند فتح محادثة جديدة أو الضغط على الكتب يعرض التطبيق المواد المتاحة لحسابه فقط. فتح صفحة المحادثة أو الرجوع إلى سجل سابق لا يستدعي فهرس الكتب تلقائياً.
3. يفتح الطالب المادة ويبحث بعنوان أو برقم صفحة PDF مثل `١٠`. يظهر اسم الجزء إذا كانت للمادة عدة كتب. يختار نتيجة، ثم يبدأ المحادثة أو الصبورة. البحث عن رقم داخل نطاق متعدد الصفحات يفتح الرقم نفسه.
4. يبحث المدرّس عن سؤال الطالب وفرعه في الصفحات المرفقة. يربط الشرح بالكتاب ويتحقق من الجواب قبل إرساله. عند غياب الدليل يطلب تحديد الفقرة أو يقترح صفحة محتملة من الكتاب نفسه إذا كان التطابق فريداً.
5. تحفظ D1 المحادثة والتمارين. قد يطلب التطبيق إعادة اختيار درس قديم إذا تغيّر معرّفه أو إصدار الكتاب. يبقى سجل الرسائل محفوظاً وفق سياسة الاحتفاظ. حساب الجامعة لا يحصل على كتب المدارس.

## ماذا تغيّر ولماذا؟

كان مسار اكتشاف المواد ينتظر ملفات Markdown وCSV في مجلدات تحمل أسماء متفاوتة الإملاء. جرد حاوية الكتب قبل تصدير الأدلة وجد 124 ملف PDF وملف TXT واحداً، لذلك تعذّر فتح دروس رغم وجود الكتب. وكانت قيمة عامة مثل `high-6` تقود إلى العلمي تلقائياً.

| المشكلة | الإصلاح في الإصدار الحالي |
|---|---|
| اختلاف تهجئة المجلدات أو غياب فهرس بجانب الكتاب | جداول D1 مستقلة للصفوف والمواد والكتب والدروس. لا ينفّذ اختيار المادة أي عملية سرد لحاوية R2. |
| خلط العلمي والأدبي | يرسل التسجيل معرّف الفرع، ويستخرج الخادم المرحلة والصف من D1. تظل الأقفال السابقة على حالها. |
| اختيار بطاقة تجريبية بلا مسار | ألغيت البطاقات الوهمية. يمكن إعادة التحميل بعد 12 ثانية من التعليق، وتُهمل الاستجابات المتأخرة إذا تغيّر الاختيار. |
| فهرس قديم أو صفحة لا تعود للطبعة | يربط الخادم كل ملف ببصمة إصدار ETag. تنفصل العناوين الإرشادية عن أدلة الإجابة. |
| تسرب مسار الكتاب إلى الواجهة | رابط برقم داخلي، وفحص الصف قبل كل قراءة، وتصفية روابط التخزين القديمة في بيانات الجلسات. |
| شرح عام أو التباس السؤال بالصفحة | دليل للصف ودليل للكتاب مع طريقة استخراج المعطيات والشرح والتحقق. يفرّق المدرّس بين «السؤال ٧» و«صفحة ٧». |
| البطء والطلبات المتكررة | ذاكرة مؤقتة للفهرس والمقتطفات، وفحص النسخة أثناء طلب الملف، ودمج الطلبات المتطابقة وتجاوز الاسترجاع المتجهي القديم لمسار PDF. |

## بنية المستودع

المجلدات أدناه توضّح ملفات التشغيل والصيانة. يُبنى العاملان من مصدر TypeScript. الحزم التاريخية موجودة للأرشفة.

```text
teacher-ai/
├── .gitignore
├── README.md                                   (هذه الوثيقة)
├── front-end/
│   ├── package.json · package-lock.json · tsconfig.json · wrangler.toml
│   ├── .gitignore · .dev.vars.example · README.md
│   ├── archive/
│   │   ├── worker.v58.bundled.js
│   │   └── SHA256.v58.json
│   ├── src/
│   │   ├── worker.ts
│   │   └── env.d.ts
│   ├── site/
│   │   ├── index.html · signin.html · signup.html · chat.html · robots.txt
│   │   ├── js/
│   │   │   ├── مُحمَّل فعلاً: i18n-resolve.js
│   │   │   ├── index.html: i18n.js · main-v2.js
│   │   │   ├── signin.html: i18n.js · api-client.js · lessons.js · auth-entry-text-v1.js · auth-entry-v1.js
│   │   │   ├── signup.html: i18n.js · api-client.js · lessons.js · auth-entry-text-v1.js · auth-country-v1.js · auth-entry-v2.js
│   │   │   ├── chat.html: i18n-settings-v2.js · api-client-v2.js · lessons.js · whiteboard-ink-v1.js
│   │   │   │   · tts-gemini-v1.js · chat-settings-board-v7.js · chat-subscription-v1.js · whiteboard-hover-v3.js
│   │   │   └── نسخ قديمة غير مُحمَّلة: chat.js · chat-settings-v1.js · chat-settings-lessons-v1.js
│   │   │       · chat-settings-orb-v1.js · chat-settings-board-v1..v6.js · i18n-settings-v1.js · main.js
│   │   │       · signup.js · whiteboard-hover-v1.js · whiteboard-hover-v2.js
│   │   ├── css/
│   │   ├── images/
│   │   ├── fonts/                             (8 ملفات)
│   │   └── i18n/                              (ar.json · en.json · de.json · README.md)
│   └── tests/classroom.test.mjs
└── back-end/
    ├── package.json · package-lock.json · tsconfig.json · wrangler.toml
    ├── index.js · index.js.map                 (حزمة سابقة متتبعة)
    ├── migrations/0010_school_catalog.sql · 0011_teacher_guides.sql
    ├── scripts/
    │   ├── teacher-guides.mjs
    │   ├── edge-tts-server.py
    │   └── reindex-vectorize.sh
    ├── src/
    │   ├── index.ts · types.ts
    │   ├── utils/arabic.ts
    │   └── services/
    │       ├── accounts.ts · aiCache.ts · curriculumAccess.ts · curriculum.ts
    │       ├── db.ts · edgeTts.ts · editions.ts · gemini.ts
    │       ├── hybrid.ts · illustration.ts · learning.ts · lessonSources.ts
    │       ├── passwords.ts · pdfIndex.ts · pdfPages.ts · promptOptimizer.ts
    │       ├── schoolCatalog.ts · teacherGuide.ts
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
| lessons.js | جلب الصفوف عند التسجيل وفهرس الحساب عند الطلب ومعالجة انتهاء المهلة |
| services/schoolCatalog.ts | استعلامات D1 وبناء قائمة المواد والكتب وتحديد صلاحية قراءة الكتاب |
| services/curriculum.ts / lessonSources.ts | شجرة المواد المفلترة والذاكرة المؤقتة واختيار الصفحات وإرفاق المصدر |
| services/teacherGuide.ts | اختيار تعليمات الصف والكتاب ونوع السؤال واقتراح صفحة عند نقص الدليل |
| scripts/teacher-guides.mjs | توليد الأدلة وملفات JSON وملف SQL التطبيقي من فهرس D1 |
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
| services/edgeTts.ts / scripts/edge-tts-server.py | عميل Edge-TTS عبر WebSocket وخدمة محلية اختيارية، `edgeTts.ts` غير مستورد حالياً في `index.ts` |
| services/sse.ts / webhook.ts / db.ts | مساعدات SSE، إرسال Webhooks موقعة، ومخطط D1 والاستعلامات |
| utils/arabic.ts | تطبيع العربية، الرموز، أدوات توافق الفهرسة القديمة، والعلامات |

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

## عدد المواد والكتب لكل صف

راجعت استعلامات D1 تغطية الفهرس لكل كتاب نشط. يحتوي الفهرس على **15 اختياراً للصف والفرع، و97 مادة بحسب الصف، و123 كتاباً نشطاً، و16,740 صفحة PDF**. تمثل المداخل البالغ عددها 12,106 وحدات تصفح من صفحة إلى ثلاث صفحات. قد يمتد درس واحد على أكثر من مدخل.

| المعرّف | الصف | المواد | الكتب | صفحات PDF |
|---|---|---:|---:|---:|
| `primary-1` | الأول الابتدائي | 4 | 6 | 694 |
| `primary-2` | الثاني الابتدائي | 5 | 7 | 780 |
| `primary-3` | الثالث الابتدائي | 4 | 6 | 720 |
| `primary-4` | الرابع الابتدائي | 5 | 8 | 932 |
| `primary-5` | الخامس الابتدائي | 5 | 8 | 990 |
| `primary-6` | السادس الابتدائي | 5 | 8 | 1,016 |
| `middle-1` | الأول المتوسط | 10 | 12 | 1,476 |
| `middle-2` | الثاني المتوسط | 10 | 12 | 1,448 |
| `middle-3` | الثالث المتوسط | 7 | 8 | 1,184 |
| `high-4-sci` | الرابع الإعدادي — الفرع العلمي | 8 | 9 | 1,294 |
| `high-4-lit` | الرابع الإعدادي — الفرع الأدبي | 8 | 9 | 1,154 |
| `high-5-sci` | الخامس الإعدادي — الفرع العلمي | 6 | 7 | 1,306 |
| `high-5-lit` | الخامس الإعدادي — الفرع الأدبي | 8 | 9 | 1,198 |
| `high-6-sci` | السادس الإعدادي — الفرع العلمي | 6 | 7 | 1,480 |
| `high-6-lit` | السادس الإعدادي — الفرع الأدبي | 6 | 7 | 1,068 |

**السادس العلمي** يضم الأحياء والتربية الإسلامية والرياضيات والفيزياء والكيمياء والعربية بجزأيها. **السادس الأدبي** يضم الاقتصاد والتاريخ والتربية الإسلامية والجغرافية والرياضيات والعربية بجزأيها. هذه قائمة المتوفر في الحاوية وقت الجرد، وقد تنقصها مواد من المنهج الكامل.

### سلامة الكتب وحدود الفهرس

- سُجلت 98 مادة و124 ملفاً. يحمل كتاب أحياء الخامس العلمي رقم 92 نفس بصمة كتاب السادس رقم 76. أكدت المقدمة أن النسخة للسادس. عُطّل رقم 92 في D1 حتى توفير النسخة الصحيحة، وبقي الملف الأصلي محفوظاً.
- في 104 كتب استُخدمت فهارس سابقة متوافقة مع الصف والمادة ونوع الجزء وعدد الصفحات كقرائن للتصفح. تطابق عدد الصفحات وحده لا يثبت تطابق النص. استُخدمت خرائط طبعات محددة في سبعة كتب أخرى. يتطلب فحص دقة كل عنوان مطابقة بصرية مع الطبعة.
- عدد المداخل حسب المصدر هو 9,421 من `index` و305 من `printed` و2,380 من `page`. يسمح المخطط بقيمة `manual` للتصحيح التحريري. تُستخدم الصفحات الفعلية لإثبات الجواب في كل الحالات.
- يقتصر الوصول في 12 كتاباً على أرقام الصفحات إلى حين مطابقة فهارسها. تشمل القائمة التربية الأخلاقية والفرنسية ودفتر نشاطها للأول المتوسط، الفرنسية ودفتر نشاطها للثاني المتوسط، الرياضيات والفيزياء وجزأي العربية للثالث المتوسط، والأحياء والرياضيات والكيمياء للسادس العلمي. أعداد صفحات الكتب الثلاثة الأخيرة 228 و240 و288 على الترتيب.
- لم يُعتمد ملف TXT ضعيف القراءة مصدراً للجواب. بيانات Vectorize التاريخية وجداول `curriculum_index_*` قد تشير إلى طبعات أقدم، ولا يستخدمها مسار صفحات D1 لتأكيد الحقائق.

## 1. المعمارية ومصادر البيانات

```mermaid
flowchart TD
    P[Student] --> F[Frontend Worker]
    F -->|Service binding| B[Backend Worker]
    B -->|Class lock, lessons and guides| D[D1]
    B -->|Private PDF pages| R[R2 lessons]
    B -->|Excerpts and approved answers| K[KV]
    B --> G[AI Gateway lysna]
    G --> M[Gemini teaching and review]
    G --> T[Gemini TTS]
    B --> A[R2 response archive]
    F --> W[KaTeX and whiteboard]
```

- يستضيف عامل الواجهة ملفات الموقع ويمرر طلبات التطبيق إلى الخادم. لا يرتبط بحاوية كتب أو فهرس R2. يُحظر تمرير `/api/r2/*` و`/api/admin/*` من الواجهة.
- يتولى الخادم وحده تحويل رقم الكتاب إلى مفتاح تخزين. تم التحقق من تعطيل النطاق العام المُدار للحاوية وعدم وجود نطاقات مخصصة. يستخدم رابط PDF أصل الموقع ويعيد استجابة خاصة مع دعم نطاقات البايت.
- يقرأ الخادم أسماء الصفوف والمواد والأجزاء ونطاقات الدروس وتعليمات المدرّس من D1. يحفظ R2 الكتاب الأصلي ولقطة JSON خاصة قابلة للمراجعة. تعديل اللقطة وحده لا يغيّر المنهج الفعلي.
- تُحفظ نتيجة الفهرس في ذاكرة العامل حتى 60 ثانية، وبحد أقصى 12 مادة للتفاصيل. تحتفظ KV بمقتطف الصفحة ليوم بمفتاح يتضمن ETag وأرقام الصفحات. عند فقدان المقتطف قد يضطر الخادم لقراءة ملف PDF كاملاً وإعداد نسخة صغيرة. الحد الأعلى لحجم الكتاب في القارئ 64 MiB، والمرفق المُعدّ للنموذج محدود بـ2,500,000 بايت.

### مخطط قاعدة البيانات

هذه هي الجداول التطبيقية الـ21 في `ai-teacher-db` وقت التحقق. تم استبعاد جداول النظام وقيم الحسابات.

| الجدول | الأعمدة الفعلية |
|---|---|
| `accounts` | `id, email, email_verified, level, locked_stage, locked_class, locked_at, created_at, last_login_at, password_hash` |
| `ai_response_cache` | `cache_key, endpoint, model, r2_key, prompt_tokens, completion_tokens, hits, created_at, last_hit_at` |
| `ai_usage_logs` | `id, session_id, endpoint, subject_path, model, prompt_tokens, completion_tokens, latency_ms, status, created_at, stages_json` |
| `auth_sessions` | `id, account_id, created_at, expires_at, last_seen_at, user_agent, ip` |
| `auth_throttle` | `key, failures, window_started_at, locked_until, updated_at` |
| `curriculum_books` | `subject_path, book_key, file_name, edition, school_year, pages, content_hash, updated_at` |
| `curriculum_index_history` | `id, r2_key, content_hash, vector_ids, chunks, version, snapshot_json, replaced_at` |
| `curriculum_index_state` | `r2_key, content_hash, vector_ids, chunks, version, snapshot_json, indexed_at` |
| `email_verifications` | `id, account_id, created_at, expires_at, used_at` |
| `issued_exercises` | `id, student_id, subject_path, lesson_index, question, answer, source_revision, created_at` |
| `lesson_progress` | `id, student_id, session_id, subject_path, topic, lesson_page_name, image_key, lang, created_at` |
| `messages` | `id, session_id, role, content, steps_json, metadata_json, created_at` |
| `practice_attempts` | `id, session_id, student_id, subject_path, question, student_answer, expected_answer, is_correct, feedback, created_at, lesson_index, score, error_type` |
| `school_book_guides` | `book_id, edition_etag, guide_json` |
| `school_books` | `id, subject_id, title, storage_key, etag, page_count, enabled` |
| `school_class_guides` | `class_id, guide_json` |
| `school_classes` | `id, level, stage, class_name, label_ar, label_en, label_de, sort_order` |
| `school_lessons` | `book_id, start_page, end_page, title, source` |
| `school_subjects` | `id, class_id, name` |
| `sessions` | `id, student_id, level, grade, subject, subject_path, mode, lang, created_at, updated_at, title, lesson_index, lesson_topic` |
| `students` | `id, email, level, grade, preferred_lang, created_at, updated_at, class_name, account_id` |

تُربط المواد بالصف عن طريق `class_id`، والكتب بالمادة عن طريق `subject_id`، والدروس بالكتاب عن طريق `book_id`. مفتاح الدرس المركّب هو الكتاب وصفحة البداية. معرّف الدرس في API هو `book_id * 10000 + start_page`. لا تُعد استخدام رقم كتاب قديم لكتاب مختلف. عند تغيير الطبعة راجع النطاقات وبصمة الإصدار معاً.

## 2. أدلة JSON للمدرّس

داخل حاوية `lessons` مجلد خاص اسمه `teacher-guides/2026-12-24-v1/`. يحتوي 15 ملف صف و124 ملف كتاب. داخل كل مجلد صف يوجد `class.json` وقائمة الملفات في `books/`. على سبيل المثال، يصف `high-6-sci/books/078.json` رياضيات السادس العلمي، ويصف `high-6-lit/books/124.json` الجزء الثاني من عربية السادس الأدبي.

| القسم | دلالته |
|---|---|
| `schema`، `grade` | إصدار الصيغة ومعرّف الصف والمرحلة والفرع وتسميات العرض بثلاث لغات |
| `books` في ملف الصف | المعرّفات والعناوين والمسارات النسبية وحالة الإتاحة وعدد الصفحات |
| `teaching` | طريقة الشرح المناسبة، ما يبحث عنه المدرّس، إجراء التحقق، وسؤال نموذجي لا يُستخدم كدليل |
| `lookup` | ترتيب البحث، دلالة أرقام الصفحات، التحقق من المصدر، والتصرف عند غياب الدليل |
| `mode` | `title_and_page` أو `page_only` أو `disabled` |
| `entries` | معرّف الدرس وعنوانه ومنشأ العنوان وأرقام صفحات PDF الفعلية |

يحمل ملف الكتاب الموقوف علامة تعطيل ومصفوفة فارغة. ملفات JSON أدلة بحث وتعليم، وتظل نصوص الكتب وصورها في PDF. لا تتضمن الملفات نسخاً من إجابات الطلاب أو بيانات حسابات أو مفاتيح تخزين. تحقّق التصدير من تغطية الصفحات بالتسلسل ومن اتساق مراجع الصفوف، وأُعيدت قراءة الملفات الـ139 من R2 ومقارنة محتواها بالمخرجات المحلية.

### توليد الأدلة وتحديثها

من مجلد `back-end` وبعد إعداد Wrangler والحساب، يقرأ السكربت قاعدة محلية افتراضياً. الخيار `--remote` يقرأ D1 البعيدة. اختر مجلداً خاصاً جديداً خارج `front-end/site`. لا يكتب المولّد وحده إلى الإنتاج.

```bash
node scripts/teacher-guides.mjs ../private-guides-v2 --remote
```

راجع `class.json` ومراجع الكتب والأرقام ثم راجع `guides.sql`. يتضمن ملف SQL تعليمات الصفوف والكتب المشروطة بمطابقة الطبعة وحالة التفعيل. لا ترفعه ضمن ملفات JSON. تُطبَّق التعديلات المعتمدة من مجلد الخادم.

```bash
npx wrangler d1 execute ai-teacher-db --remote --file=../private-guides-v2/guides.sql
```

ارفع ملفات JSON فقط بمساراتها النسبية إلى مجلد إصدار جديد داخل `teacher-guides/` ثم قارن الملفات بعد القراءة. لا تحذف الإصدار السابق قبل فحص النتائج. عند إضافة مادة جديدة أضف طريقة الشرح المناسبة في `policies` داخل المولّد. المولّد يتوقف إذا غابت سياسة مادة نشطة أو وجد صفحة مكررة أو مفقودة.

## 3. من السؤال إلى الجواب

1. يتحقق الخادم من جلسة الحساب وملكية المحادثة وقفل الصف والفرع واختيار الدرس. يحجز الحصة ويقرأ سجل التقدم والمحادثة بالتوازي.
2. تُطبّع الكتابة العراقية والأرقام العربية. يميز المدرّس بين طلب شرح وتعريف ومقارنة وتلميح وتصحيح وحساب وبرهان. يعالج «سؤال ٧ من صفحة ٣» بقراءة الصفحة الثالثة والبحث عن نص التمرين السابع وفرعه.
3. يجلب استعلام تفاصيل المادة تعليمات الصف والكتاب ونطاقات الصفحات. يطابق دليل الكتاب بصمة الطبعة، ويرسل للنموذج التعليمات اللازمة والمقتطف فقط. لا يرسل الفهرس الكامل إلى النموذج في كل دور.
4. تُقرأ صفحة بعينها أو مقتطف من الدرس الحالي. لا يتوسع البحث تلقائياً إلى فرع أو كتاب آخر. إذا كان الدليل غير كافٍ يمكن أن يقترح الخادم عنواناً فريداً في نفس الكتاب، ويبقى الانتقال بقرار الطالب.
5. في الرياضيات يبرّر المدرّس القانون ويفحص المجال والإشارة. في الفيزياء يراجع الوحدات والرسم. في العربية يستخرج شاهداً ويعلّل الإعراب عند الحاجة. في التاريخ يفصل السبب عن التسلسل الزمني. يُكيّف الأسلوب مع المرحلة ونوع النشاط.
6. يمر التوليد والتصحيح والمراجعة المستقلة والصوت عبر Cloudflare AI Gateway باسم `lysna`. التحقق من البوابة إلزامي في الإنتاج. النموذج الأساسي في الإعدادات للتدريس والمراجعة والتمارين هو `gemini-2.5-flash`. رجّع المزوّد 404 لهذا المعرّف في سجل البوابة. يحفظ التطبيق إشارة عدم توافره لست ساعات ويستخدم البدائل `gemini-3.5-flash-lite` و`gemini-flash-lite-latest` عبر البوابة. يمكن معرفة النموذج الذي أجاب فعلاً من السجل.
7. يراجع الخادم بنية JSON والأرقام والوحدات والصيغ قبل مراجعة مستقلة تستلم الدليل. يسمح بمحاولة تصحيح واحدة ضمن مهلة إجمالية 60 ثانية. يرسل SSE الحالة والنص المتحقق والنتيجة النهائية. لا تُعرض المسودة المرفوضة.
8. تدخل هوية الحساب وبصمة المرفق والتعليمات ضمن مفتاح التخزين المؤقت. تتشارك الطلبات المتطابقة قيد التنفيذ، وتُؤجل الأرشفة وتسجيل الاستهلاك حيث أمكن. تستخدم المهام المجدولة توقيت 02:30 UTC يومياً. إعدادا احتفاظ أرشيف الذكاء والمحادثات 90 و365 يوماً على الترتيب.

### واجهات التطبيق

| الطريقة والمسار | الوظيفة وحدود الوصول |
|---|---|
| `GET /api/health` | حالة العامل. تفحص الخلفية قاعدة البيانات والفهرس وعينة واحدة من التخزين والبوابة والأدلة. |
| `POST /api/signup` و`POST /api/auth/login` و`POST /api/auth/logout` | الحساب وجلسة الدخول |
| `GET /api/me` و`GET /api/student/usage` | معلومات الحساب الحالي واستهلاكه |
| `GET /api/curriculum/classes` | خيارات التسجيل عبر الواجهة، دون معلومات الكتب الداخلية |
| `POST /api/onboarding/curriculum` | تثبيت `classId` الصحيح مرة واحدة |
| `GET /api/curriculum` | شجرة المواد المقفلة للحساب |
| `GET /api/curriculum/subject?path=…` | الكتب والدروس وروابط الملفات برقم الكتاب |
| `GET /api/books/:id/pdf` | قراءة ملف نشط لصف الطالب فقط، مع دعم 206 للطلبات الجزئية |
| `POST /api/lesson` أو `/api/tutor/start` | بدء شرح الدرس |
| `POST /api/chat` أو `/api/tutor/ask` | الأسئلة والمتابعة داخل الدرس |
| `POST /api/practice` أو `/api/tutor/practice` | توليد التمرين أو تصحيحه بالمعرّف المرتبط بالطالب والدرس |
| `POST /api/tts` و`POST /api/illustration` | السرد الصوتي والصور التوضيحية عند تفعيلها |
| `GET /api/sessions` و`GET /api/sessions/:id` | عرض المحادثات والرسائل المملوكة للحساب |
| `DELETE /api/sessions/:id` و`DELETE /api/account` | حذف محادثة أو حساب بحسب صلاحيات المالك |
| `POST /api/admin/vectorize/reindex` و`/api/admin/vectorize/rollback` | صيانة الاسترجاع التاريخي من الخلفية بمفتاح إداري. لا تُنشئ فهرس D1 الجديد. |

## 4. سجل التعديلات

| التاريخ UTC | Commit | التغيير |
|---|---|---|
| 24/12 | [86b715d](https://github.com/gogbani/teacher-ai/commit/86b715d8b45bda28128a42bf868d8e4377af86ac) | أدلة الصف والكتاب وتعليمات العثور على السؤال والتحقق من الطبعة وتصدير JSON |
| 24/12 | [6b98662](https://github.com/gogbani/teacher-ai/commit/6b9866265826daf5cd73944c45db86ca755bfe6c) | فهرس D1، فرعا الإعدادية، اختيار الصفحات، ومنع طلب مفاتيح R2 من المتصفح |
| 24/12 | [33c53de](https://github.com/gogbani/teacher-ai/commit/33c53de20a97116d00bf1172f3c6ac6af4e0dbad) | خط الأساس قبل الانتقال إلى D1، مع تحديثات الصوت والتدريس السابقة |
| 24/12 11:52 | [cd7ccdb](https://github.com/gogbani/teacher-ai/commit/cd7ccdb956412cb7f604c9b9c3ada07c1ff3c8e6) | تقييد JSON، قبول التعليقات التوضيحية كنص، تصفية مفاتيح الصور المختلقة قبل فحص الصفحات، الإبقاء على المراجعة المستقلة، مشاركة فترة توقف 6 ساعات للنماذج المؤكد إيقافها |
| 24/12 11:46 | [5d8842e](https://github.com/gogbani/teacher-ai/commit/5d8842e3a7ae3a2709ac79611dc77b8ef488d3f5) | إصلاح مصادقة Gemini ومعالجة redirects يدوياً ورفض ردود Gateway غير الناجحة وعدم اتباع Location، اختبارات 307 وأخطاء المزود |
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


## 5. الحسابات والحصص

- تدوم جلسة `lysna_session` ثلاث ساعات. تسجّل D1 بصمة الرمز. تُحفظ كلمات المرور باستخدام PBKDF2-SHA256 مع 100,000 دورة وتُرقّى الصيغ القديمة عند نجاح الدخول.
- تحدّ سياسة الدخول من المحاولات لكل حساب ولكل IP، بحدود 5 و20 على الترتيب. حد إنشاء الحسابات 10 لكل IP خلال ساعة.
- للطالب 12 طلب شرح في الدقيقة، وللسرد عدّاد دقيقة مستقل. الحد المشترك 300 طلب في 24 ساعة و250,000 توكن، والحد المجمع 40 طلباً في الدقيقة لكل IP. إعادة تشغيل مقطع مخبأ لا تحجز حصة توليد جديدة.
- تُرفض الإشعارات الواردة عند غياب `WEBHOOK_SECRET`. يفرض القارئ حد 1 MiB على جسم الطلب. تُدار الأسرار من Cloudflare ولا توضع في التوثيق أو الموقع أو التصدير.

## 6. الصبورة والصوت

يجهّز `vendor:katex` ملفات الخطوط وCSS وJavaScript قبل نشر الواجهة. يطبّع `whiteboard-ink-v1.js` الصيغ ويرسم المخططات. يحتفظ الطالب بإمكانية عرض الخطوات إذا تعذّر تشغيل الصوت تلقائياً.

السرد عبر `gemini-2.5-flash-preview-tts` باللهجة العراقية `ar-IQ` أو بلغة الواجهة مع Kore وPuck. يحتفظ المتصفح بحد أقصى 18 مقطعاً ضمن 8,000,000 بايت، ومهلة طلبه 30 ثانية. يستخدم الخادم KV لإعادة استخدام المقطع للحساب والصوت واللغة والنص أنفسها. تراوحت ثمانية طلبات TTS ناجحة في عينة السجل بين 10 و22.4 ثانية تقريباً. هذه أزمنة المزوّد في العينة قبل هذا الإصدار. لا تمثل زمن عرض جواب نصي أو ضماناً لأداء الإنتاج.

## 7. التشغيل والنشر والرجوع

يستخدم المشروع Hono وTypeScript وpdf-lib وWrangler. استخدم Node 22 حديثاً أو 24 لتشغيل اختبارات SQLite. من جذر المشروع يجري التحقق كما يلي.

```bash
(cd back-end && npm ci && npx wrangler deploy --dry-run)
(cd front-end && npm ci && npm run check && npm run deploy:dry)
```

في قاعدة جديدة، أنشئ المخطط أولاً ثم استعد سجلات الكتالوج المعتمدة وروابط ملفات الكتب من نسخة D1 الخاصة، وبعدها ولّد الأدلة. يهيئ التطبيق الجداول التشغيلية الأساسية عبر `ensureSchema`. مخططا الترحيل وحدهما لا يعبئان الكتب.

```bash
cd back-end
npx wrangler d1 execute ai-teacher-db --local --file=migrations/0010_school_catalog.sql
npx wrangler d1 execute ai-teacher-db --local --file=migrations/0011_teacher_guides.sql
```

تعمل Cloudflare Workers Builds على الفرع `main` من المستودع الكامل. ينفّذ عامل الخلفية `npx wrangler deploy --dry-run` ثم `npx wrangler deploy --keep-vars`. تشغّل الواجهة `npm run check` ثم `npm run deploy`. تأكد من بصمة الإصدار الذي وصل فعلياً إلى كل عامل. عند الرجوع اختر نسخة متوافقة مع فهرس D1 وأبقِ جداول الحسابات والرسائل والكتب محفوظة. الإصدار السابق لفهرس D1 يعتمد على ملفات لم تعد متاحة.

### فحص الفهرس بعد الاستعادة

يجب أن يكون الاستعلام التالي خالياً من النتائج. يكتشف الفجوات والتداخلات وغياب أول أو آخر صفحة.

```sql
WITH ranges AS (
  SELECT book_id, start_page, end_page,
    lag(end_page,1,0) OVER(PARTITION BY book_id ORDER BY start_page) AS previous_end
  FROM school_lessons
)
SELECT b.id
FROM school_books b LEFT JOIN ranges r ON b.id=r.book_id
WHERE b.enabled=1
GROUP BY b.id
HAVING count(r.start_page)=0 OR max(r.end_page)<>b.page_count
   OR sum(r.start_page<>r.previous_end+1)>0;
```

## 8. النواقص وخطة العمل

| الأولوية | النقص | معيار القبول |
|---|---|---|
| عالية | نسخة أحياء الخامس العلمي | مراجعة غلاف الطبعة ومقدمتها، ربط النسخة الصحيحة، تعبئة النطاقات ومراجعة الدليل قبل التفعيل |
| عالية | عناوين 12 كتاباً وتدقيق 104 خرائط إرشادية | مطابقة العناوين والصفحات الفعلية لكل طبعة وتسجيل التصحيح في D1 |
| عالية | عدم توفر النموذج الأساسي في عينة البوابة | تحقق من نجاح طلب تدريس ومراجعة بالمعرّف الفعلي وراقب النماذج البديلة |
| عالية | حسابات اختارت الإعدادية قبل إصلاح الفرع | مراجعة فردية لأي حساب ثُبّت على فرع خطأ. لا تعدّل أقفال جميع الطلاب دفعة واحدة. |
| متوسطة | زمن القراءة الباردة والسرد | قياس زمن أول جواب متحقق وزمن الصوت حسب الكتاب وحالة الذاكرة المؤقتة |
| متوسطة | التحقق من البريد | توصيل إرسال البريد الفعلي وتجربة انتهاء صلاحية رابط التحقق قبل فرضه على المستخدمين |
| متوسطة | فهارس Vectorize التاريخية | مطابقة كل مقطع ببصمة PDF وصفحة مؤكدة قبل إعادة تفعيل الاسترجاع المتجهي للمسار الجديد |
| متوسطة | النسخ الاحتياطي | اختبار استعادة D1 والكتب مع الروابط الداخلية. ملفات JSON المصدّرة وحدها لا تكفي للاستعادة الكاملة. |

## 9. الاختبارات وحدود التحقق

- نجح 56 اختباراً للخادم و17 اختباراً للواجهة، وفحص TypeScript وبناء Wrangler التجريبي. تشمل الاختبارات حسابات منفصلة للفرعين، منع كتاب خارج الصف، نطاق PDF، المراجعة والتمارين والصوت ومحاكاة تعطل المزوّد.
- جرى فحص 97 مادة و123 كتاباً عبر مسارات العامل محلياً باستخدام نسخة بيانات الفهرس. غطّت النتائج 16,740 صفحة دون قراءة ملفات الكتب أثناء تصفح القوائم.
- اختُبرت محادثة السادس العلمي في الرياضيات على عرض 1366، والسادس الأدبي في عربية الجزء الثاني على عرض 390، مع تعطل مؤقت للفهرس ثم إعادة المحاولة والبحث عن صفحة ١٠. استعملت التجربة حسابات ومرفقات PDF وردوداً محلية تجريبية. اختُبر عرض كسر وجذر وتتابع الصوت في المتصفح.
- على Cloudflare تحققت قراءة D1 وفحص عينة من R2 وإرجاع 15 خياراً ورفض تحميل كتاب دون جلسة برمز 401 وإغلاق مسار التخزين القديم برمز 404. لا يتضمن هذا الفحص توليد درس حي بحساب طالب أو اعتماداً تربوياً لكل محتوى الكتب.

## 10. المتابعة

راقب `ai_usage_logs` وأزمنة `source_pages` و`generation_ms` و`review_ms` و`verified_ms` ونسب إصلاح المسودة وفشل المزوّد وإصابات الذاكرة. قارن القيم الوسطية والمئين 95 على عينات متشابهة قبل إعلان نسبة تسريع. عند التحقيق اكتفِ بالقياسات المجمعة وتجنب تسجيل أسئلة الطلاب أو مفاتيح الملفات.
