<div dir="rtl">

# ALO CAMIO: حالة المشروع وأين وصلنا

> هذا الملف هو نقطة الانطلاق كلما رجعنا للمشروع. اقرأه أولاً، ثم [README.md](../README.md) و[OPERATIONS.md](OPERATIONS.md).
> آخر تحديث: 2026-12-25، آخر commit مذكور هنا: `81f8daa`.
>
> **لا يُكتب هنا أي سر:** لا كلمات مرور ولا رابط قاعدة البيانات ولا مفاتيح. الأسرار تبقى في Coolify فقط.

---

## 1. ما هو المشروع

منصة مغربية تربط **الزبناء** (من يريد نقل سلعة) بـ**الناقلين** (من عنده مركبة: تريبورتور، كاميونيت، فورگون، شاحنة…).
- الواجهة PWA بالعربية (RTL) والفرنسية (LTR)، وتصميمها للهاتف أولاً.
- المواصفات الكاملة في [ALO_CAMIO_SPEC.md](../ALO_CAMIO_SPEC.md).
- المنصة **وسيط فقط**: لا تنقل السلع ولا تستلم المال، والأداء مباشر بين الطرفين.

## 2. البنية التقنية

| المسار | المحتوى |
|---|---|
| `apps/api` | NestJS 11 مع Prisma 7.10 (adapter-pg) وPostgreSQL مع PostGIS. الـ Prisma client يُولَّد في `src/generated/prisma`. |
| `apps/web` | Next.js 16 مع React 19، بمخرجات standalone. يحوّل `/api/*` إلى `API_INTERNAL_URL`، وهذا المتغير يُقرأ وقت الـ build. |
| `packages/shared` | Zod، الأدوار، القواعد المشتركة، واستخراج معلومات الطلب الصوتي. |
| `infra` | Docker Compose، سكريبتات النسخ الاحتياطي والاسترجاع، وملف compose خاص بـ Coolify. |
| `docs` | [OPERATIONS.md](OPERATIONS.md) للنشر والتشغيل، [PILOT_CHECKLIST.md](PILOT_CHECKLIST.md) لشروط الإطلاق، وهذا الملف. |

- **Node:** 20.19 أو أحدث.
- **المستودع:** https://github.com/bestqrov/alocamio (الفرع `main`).
- **هوية git المحلية في المستودع:** `bestqrov <bestqrov@users.noreply.github.com>`.

## 3. ما تم إنجازه

### المراحل الثمانية من المواصفات (كلها منتهية ومرفوعة)

| المرحلة | commit | المحتوى |
|---|---|---|
| 1 | `d4a6290` | التسجيل، الدخول، الجلسات، RBAC، سجل التدقيق، هيكل الواجهة |
| 2 | `53d28cd` و`652e175` | الملفات الشخصية، الشركات، المركبات، الوثائق، PostGIS |
| 3 | `26b2b82` | طلبات النقل خطوة بخطوة، الصور والفيديو، النشر بتأكيد |
| 4 | `f77d070` | الرحلات، العروض، التفاوض، الحجز |
| 5 | `88bb7d2` | التسعير بالقواعد (بدون أسعار مخترعة) ومطابقة حمولات العودة |
| 6 | `b69e55c` | الطلب بالصوت (بالدارجة) وروابط واتساب `wa.me` |
| 7 | `d25a459` | دورة التسليم، الشكايات، التقييم، الإشعارات، لوحة الإدارة |
| 8 | `4cda563` | التحقق بخطوتين (TOTP)، تخزين S3، حد للرفع، Docker، النسخ الاحتياطي |

تفاصيل كل مرحلة في قسم «Status» من [README.md](../README.md).

### بعد المراحل: النشر على Coolify

| commit | التغيير |
|---|---|
| `307fbce` | ملف compose لـ Coolify مع قاعدة بيانات خارجية |
| `61454b6` | صورة الـ API تطبّق الـ migrations عند التشغيل (`docker-entrypoint.sh`) |
| `5420d18` | تثبيت OpenSSL في الصورة، ورسالة واضحة إذا كان `DATABASE_URL` فارغاً |
| `1062dca` | تثبيت curl لفحوصات الصحة (healthcheck) |
| `a3350ac` | سكريبت إنشاء المدير مُجمَّع داخل الصورة في `dist/cli/create-admin.js` |
| `358f9fd` و`897659c` | توثيق المسار الكامل والـ network alias |

### بعد المراحل: التصميم

| commit | الصفحة | الوصف |
|---|---|---|
| `0642043` | لوحة الإدارة `/admin` | لوحة بعرض كامل: قائمة جانبية، مؤشرات KPI، طوابير التحقق، جداول. الألوان **خضراء**. |
| `222db08` | صفحة الهبوط `/` | داكن وبرتقالي، مستوحاة من قالب «Cargo Trucking» بدون نسخ رسوماته: شاحنة SVG، شريط مزايا، 4 خطوات، 8 فئات مركبات، خريطة المغرب كاملة مع الصحراء، وجهات دولية «قريباً». |
| `81f8daa` | حسابي `/account` | بنفس أسلوب صفحة الهبوط: رأس داكن فيه الترحيب والأحرف الأولى من الاسم، بطاقات وصول سريع بأيقونات، وبطاقتا «معلوماتي» و«التحقق بخطوتين». |

## 4. الإنتاج على Coolify

**الخادم:** Coolify v4، والموقع على https://alocamio.morosmartcitys.com

| العنصر | الإعداد |
|---|---|
| **قاعدة البيانات** | Postgres من Coolify، والصورة مغيّرة إلى PostGIS 18-3.7. المستخدم وقاعدة البيانات بالاسم الافتراضي `postgres`. |
| **تطبيق الـ API** (`main-8nigovjrbcfqfd4r6r5yjqdq`) | Dockerfile في `/apps/api/Dockerfile`، الـ target هو `runtime`، المنفذ 4000. **بدون domain**. الـ network alias هو `alocamio-api`. |
| **تطبيق الواجهة** (`main-web`) | Dockerfile في `/apps/web/Dockerfile`، المنفذ 3000، الـ domain هو `https://alocamio.morosmartcitys.com`. `API_INTERNAL_URL=http://alocamio-api:4000` مضبوط كـ **Build Variable**. |

**متغيرات الـ API** (القيم في Coolify فقط، والأسماء في [.env.example](../.env.example)):
- `DATABASE_URL` (متاح وقت التشغيل)
- `JWT_ACCESS_SECRET`
- `MFA_ENCRYPTION_KEY`
- `PUBLIC_ORIGIN`
- `ADMIN_MFA_REQUIRED`
- …

**المدير:** حساب الأدمن «brayen» تم إنشاؤه ويدخل للوحة. لإنشاء مدير جديد، افتح Terminal حاوية **الـ API** في Coolify (ليس حاوية الواجهة) ونفّذ:

```bash
cd /app/apps/api && bash -c 'read -rsp "Password: " ADMIN_PASSWORD; export ADMIN_PASSWORD; node dist/cli/create-admin.js --name "الاسم" --phone 06XXXXXXXX'
```

كلمة مرور المدير 14 حرفاً على الأقل.

### طريقة نشر أي تغيير

1. `git push origin main`
2. في Coolify اضغط **Redeploy** على التطبيق الذي تغيّر:
   - تغيير في `apps/web` يحتاج إعادة نشر **main-web**.
   - تغيير في `apps/api` أو `prisma` يحتاج إعادة نشر **تطبيق الـ API**، والـ migrations تُطبَّق تلقائياً عند التشغيل.
   - تغيير في `packages/shared` يحتاج إعادة نشر الاثنين.

### مشاكل واجهناها وحلولها (للرجوع إليها)

| العَرَض | السبب والحل |
|---|---|
| `Connection url is empty` | `DATABASE_URL` لم يكن متاحاً وقت التشغيل في Coolify. |
| `extension "postgis" is not available` (P3018/P3009) | يجب تغيير صورة القاعدة إلى PostGIS، ثم حذف سطر الـ migration الفاشل من `_prisma_migrations`. |
| «تعذر الاتصال» في صفحة الدخول | الواجهة لا تجد الـ API. الحل: network alias `alocamio-api` على تطبيق الـ API، و`API_INTERNAL_URL` كـ Build Variable، ثم Redeploy للواجهة. |
| `Cannot find module /app/dist/cli/...` | الأمر نُفِّذ في حاوية الواجهة بدل حاوية الـ API، أو أن الـ API يحتاج Redeploy. |

## 5. التشغيل المحلي (Windows بدون Docker)

```bash
npm install
npm run dev:postgis     # مرة واحدة، وبعد كل إعادة تثبيت لـ node_modules
npm run dev:db          # PostgreSQL محلي على المنفذ 5433
npm run dev:api         # http://localhost:4000/api/v1
npm run dev:web         # http://localhost:3000
```

- في Git Bash استعمل `MSYS_NO_PATHCONV=1` عند تمرير مسارات تبدأ بـ `/` إلى node.
- قاعدة البيانات المحلية فيها مستخدم معاينة اسمه `preview-admin@local.test`، للتجربة المحلية فقط، ويمكن حذفه.

**الاختبارات:**

```bash
npm test                  # unit: shared و api و web
npm run test:integration  # 10 suites و101 اختبار على PostgreSQL مؤقت
npm run typecheck
npm run build -w @alocamio/web
```

## 6. نظام التصميم

| الجزء | الألوان | أين |
|---|---|---|
| صفحة الهبوط و«حسابي» | داكن `#0e1115` وبرتقالي `#f26b1d`. الأزرار البرتقالية نصها داكن `#15100b`، لا أبيض، من أجل التباين. | `.landing` و`.acct` في `globals.css` |
| لوحة الإدارة | أخضر العلامة `#0b5d3b` للإطار، و`#178a55` للبيانات. ألوان الحالة: جيد `#0aac23`، تحذير `#fbb315`، حرج `#dc3c3d`، ومعها دائماً نص. | `.admin` في `globals.css` |
| باقي الصفحات | التصميم الأصلي البسيط (أخضر). | `globals.css` |

**ملفات مهمة:**
- `apps/web/src/components/Icon.tsx`: أيقونات SVG مشتركة.
- `apps/web/src/components/landing/`: `Landing.tsx`، `Vehicles.tsx` (رسوم المركبات الثمانية)، `MoroccoMap.tsx`، و`morocco-map-data.ts` (الخريطة مولَّدة من إحداثيات حقيقية).
- `apps/web/src/components/AccountView.tsx` و`AdminConsole.tsx`.
- النصوص في `apps/web/src/i18n/`: `dictionaries.ts` و`landing-dict.ts` و`delivery-dict.ts`… النسخة الفرنسية مربوطة بنوع `Dictionary`، فأي مفتاح ناقص بالفرنسية يعطي خطأ في الـ typecheck.
- الصفحات ذات التصميم الخاص تُخفي الشريط العام بـ `body:has(.X) > .topbar {display:none}`، وتأخذ العرض الكامل بـ `main.container:has(> .X)`.

## 7. قواعد يجب احترامها دائماً (من المواصفات)

- لا أسرار ولا API keys في Git. `.env.example` بقيم وهمية فقط.
- الذكاء الاصطناعي لا ينشر طلباً، ولا يثبت سعراً، ولا يقبل عرضاً بدون تأكيد بشري.
- لا أسعار سوق مخترعة: بدون قواعد تسعير مفعّلة، الجواب هو «يحتاج عرض ناقل».
- كل تغيير حساس يتحقق منه الـ Backend، لا الواجهة وحدها.
- لا جمع لموقع GPS بشكل مستمر افتراضياً.
- لا احتفاظ بالصوت الخام أكثر من اللازم: يُحذف عند التأكيد، أو بعد 24 ساعة.
- الرسوم والتصميمات من صنعنا، ولا ننسخ أعمال قوالب الغير.

## 8. ما بقي، والخطوات المقترحة

**أمان وتشغيل (قبل الإطلاق التجريبي):**
- [ ] تغيير كلمة مرور المدير «brayen»، لأنها كُتبت في المحادثة، ثم تفعيل **التحقق بخطوتين** من صفحة «حسابي».
- [ ] جدولة النسخ الاحتياطي الليلي (`infra/backup/backup.sh`)، وتجربة الاسترجاع مرة واحدة على الأقل (انظر [OPERATIONS.md](OPERATIONS.md) §5–6).
- [ ] إضافة قواعد تسعير من لوحة الإدارة، وإلا ستظهر كل التقديرات «يحتاج عرض ناقل».
- [ ] مراجعة [PILOT_CHECKLIST.md](PILOT_CHECKLIST.md) بنداً بنداً.

**التصميم (لتوحيد الشكل مع صفحة الهبوط):**
- [ ] صفحتا تسجيل الدخول وإنشاء الحساب `/login` و`/register`.
- [ ] طلباتي، إنشاء طلب، تفاصيل الطلب: `/requests`، `/requests/new`، `/requests/[id]`.
- [ ] الطلبات المتاحة والرحلات والعروض: `/jobs`، `/trips`، `/offers`.
- [ ] الحجوزات والإشعارات والمركبات والشركات وملف الناقل.

**وظائف مستقبلية:**
- [ ] الوجهات الدولية (أوروبا، أمريكا، أفريقيا جنوب الصحراء) معروضة حالياً «قريباً». النظام فيه 34 مدينة مغربية فقط، وتفعيلها يحتاج إضافة مدن ودول وقواعد خاصة (جمارك، وثائق…).
- [ ] تخزين S3 للملفات بدل القرص المحلي (`STORAGE_DRIVER=s3`) عند ازدياد الحجم.
- [ ] تفعيل تحويل الصوت إلى نص (`STT_PROVIDER`) عند توفر مزود.

---

**عند الرجوع:** قل «اقرأ docs/PROJECT_STATUS.md وكمّل»، وحدّد ماذا تريد من القسم 8.

</div>
