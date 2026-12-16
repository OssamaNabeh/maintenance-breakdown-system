# دليل التشغيل والمعمارية — نظام إدارة الأعطال والصيانة

> الملف ده بيشرح: إزاي تشغّل المشروع (محلي وأونلاين)، الداتابيز متقسمة إزاي، الفرونت إند والباك إند اتعملوا إزاي، وإزاي الطلب بيمشي من الشاشة لحد الداتابيز ويرجع.
> لشرح الكود سطر بسطر شوف الملف التاني: [CODE_EXPLANATION_AR.md](./CODE_EXPLANATION_AR.md).

---

## 1. الصورة الكبيرة (Architecture)

```mermaid
flowchart LR
    U["المستخدم (Browser / Mobile)"] -->|"HTTPS"| V["Vercel"]
    V -->|"ملفات ثابتة: HTML/JS/CSS"| FE["Frontend: React + Vite (client/dist)"]
    V -->|"/api/*"| FN["Serverless Function: api/index.js"]
    FN --> EX["Express App: server/src/index.js"]
    EX --> R["Routes: analysis, breakdowns, machines ..."]
    R --> DBA["DB Adapter: server/src/db.js"]
    DBA -->|"DATABASE_URL موجود"| PG[("Supabase PostgreSQL - Frankfurt")]
    DBA -->|"محلي / شبكة داخلية"| SQ[("SQLite: server/data/maintenance.db")]
```

المشروع مقسوم 3 أجزاء:

| الجزء | المكان | التقنية | دوره |
|---|---|---|---|
| **Frontend** | `client/` | React 19 + TypeScript + Vite + React Router + Recharts + Lucide icons | كل الشاشات اللي المستخدم بيشوفها |
| **Backend** | `server/` | Node.js + Express 5 | الـ API، الحسابات، الصلاحيات، الاستيراد والتصدير لإكسل |
| **Vercel entry** | `api/index.js` + `vercel.json` | Vercel Serverless | بيشغّل نفس تطبيق Express كـ function على Vercel |

**قاعدة ذهبية في المشروع:** الباك إند هو "مصدر الحقيقة". الفرونت بيعرض معاينة فورية (مدة العطل، Minor/Major، الـ Unique Key) عشان التجربة تبقى سريعة، لكن الحساب النهائي اللي بيتسجل في الداتابيز بيتعمل في السيرفر دايمًا (`server/src/rules.js`).

---

## 2. إزاي تشغّل المشروع

### 2.1 المتطلبات
- **Node.js 24** أو أحدث (المشروع بيستخدم `node:sqlite` المدمج في Node للتشغيل المحلي). اكتب `node -v` للتأكد.
- Git (اختياري، للرفع على GitHub).

### 2.2 أول مرة: تنزيل المكتبات
افتح PowerShell جوه فولدر المشروع:

```powershell
cd "d:\Eng.Khalid&Arma.anlysis\maintenance-system"
npm install
npm install --prefix server
npm install --prefix client
```

> ملحوظة ويندوز: اسم الفولدر فيه `&`، عشان كده السكريبتات في `package.json` بتنادي `node ./node_modules/...` مباشرة بدل الأوامر العادية. ما تغيّرهاش.

### 2.3 وضع التطوير (Development)

```powershell
npm run dev
```
- بيشغّل **الـ API** على `http://localhost:3001` (بيعيد التشغيل لوحده لما تعدّل كود السيرفر).
- وبيشغّل **Vite** على `http://localhost:5173` (بيحدّث الصفحة فورًا لما تعدّل الفرونت).
- افتح `http://localhost:5173`. Vite بيحوّل أي طلب `/api` للسيرفر على 3001 (الإعداد في `client/vite.config.ts` → `proxy`).
- محليًا الداتابيز هي ملف SQLite: `server/data/maintenance.db` (بيتعمل لوحده أول مرة).

### 2.4 تشغيل نسخة إنتاج على جهازك أو على الشبكة الداخلية (LAN)

```powershell
npm run build   # بيفحص TypeScript ويبني الفرونت في client/dist
npm start       # سيرفر واحد على http://localhost:3001 بيقدّم الواجهة + الـ API
```
أي جهاز على نفس الشبكة يقدر يفتح `http://<IP بتاع جهازك>:3001` (السيرفر بيسمع على `0.0.0.0`).

### 2.5 بيانات تجريبية
```powershell
npm run start:demo   # بيضيف 8 أعطال تجريبية (بأسماء وهمية) لو الداتابيز فاضية ثم يشغّل السيرفر
```

### 2.6 الاختبارات
```powershell
npm run test:api
```
بيشغّل 21 اختبار على داتابيز مؤقتة في الذاكرة: تسجيل الدخول، الصلاحيات، الحسابات، المقارنة، وتصدير الإكسل بالمعادلات والرسوم. لازم تطلع: `ALL 21 ... TESTS PASSED!`.

### 2.7 الدخول للنظام
- مفيش صفحة تسجيل حساب جديد (No Sign-Up). الحسابات بيعملها الـ **admin** بس من **Settings → Users**.
- أول تشغيل على داتابيز فاضية بيعمل حسابين تلقائيًا: `osama` (admin) و `engineer` (engineer). كلمات السر الافتراضية بتتاخد من متغيرات البيئة `ADMIN_PASSWORD` و `ENGINEER_PASSWORD` (ولو مش موجودة بيستخدم قيمة افتراضية مكتوبة في `server/src/auth.js`). **غيّرها من Settings → Password.**

### 2.8 متغيرات البيئة (Environment Variables)

| المتغير | فين | معناه |
|---|---|---|
| `DATABASE_URL` | Vercel | رابط Supabase Postgres (Transaction Pooler بورت 6543). لو موجود → Postgres، لو مش موجود → SQLite |
| `AUTH_SECRET` | Vercel (مُستحسن) | المفتاح السري لتوقيع التوكن. لو مش موجود بيستخدم `DATABASE_URL` كمفتاح |
| `ADMIN_PASSWORD` / `ENGINEER_PASSWORD` | اختياري | كلمات السر لأول إنشاء للحسابات فقط |
| `SEED_DEMO` | اختياري | `true` = يضيف بيانات تجريبية لو جدول الأعطال فاضي. ممكن تشيله دلوقتي لأن الداتا الحقيقية موجودة |
| `PORT` | محلي | بورت السيرفر (افتراضي 3001) |
| `DB_PATH` | محلي | مسار ملف SQLite لو عايز تغيّره |

### 2.9 النشر (Deploy) على Vercel
- أي `git push` على فرع `main` في GitHub → Vercel بيعمل build ونشر تلقائي.
- `vercel.json` بيقول:
  - `buildCommand`: ينزّل مكتبات الفرونت ويبنيه.
  - `outputDirectory`: `client/dist` (الملفات الثابتة).
  - `rewrites`: أي `/api/...` يروح لـ `api/index.js`، وأي مسار تاني يرجّع `index.html` (عشان React Router يشتغل).
  - `regions: ["fra1"]`: **جديد** — الـ function بتشتغل في فرانكفورت جنب داتابيز Supabase (`eu-central-1`).
  - `headers`: **جديد** — ملفات `/assets/*` بتتخزن في كاش المتصفح سنة كاملة.

---

## 3. الداتابيز متقسمة إزاي

### 3.1 محركين بنفس الكود (Dual Engine)
ملف `server/src/db.js` فيه "Adapter" بيخلي باقي الكود يتعامل بنفس الدوال مهما كان نوع الداتابيز:

| الدالة | بتعمل إيه |
|---|---|
| `db.all(sql, params)` | ترجع كل الصفوف |
| `db.get(sql, params)` | ترجع أول صف أو `null` |
| `db.run(sql, params)` | UPDATE/DELETE وترجع عدد الصفوف اللي اتغيرت |
| `db.insert(sql, params)` | INSERT وترجع `lastInsertRowid` |
| `db.insertIgnore(...)` | INSERT ولو موجود يتجاهله (`ON CONFLICT DO NOTHING` في Postgres / `INSERT OR IGNORE` في SQLite) |
| `db.transaction(fn)` | ينفّذ مجموعة عمليات يا تنجح كلها يا تترجع كلها (ROLLBACK) |

الكود بيكتب SQL بعلامات `?`، والـ Postgres adapter بيحوّلها لـ `$1, $2...` تلقائيًا.

### 3.2 الجداول (11 جدول)

```mermaid
erDiagram
    plants ||--o{ machines : "فيه"
    departments ||--o{ machines : "فيه"
    machine_types ||--o{ machines : "نوعها"
    plants ||--o{ technicians : "تابع لـ"
    machines ||--o{ breakdowns : "حصل عليها"
    technicians ||--o{ breakdowns : "صلّحها"
    plants ||--o{ breakdowns : "snapshot"
    departments ||--o{ breakdowns : "snapshot"
    machine_types ||--o{ breakdowns : "snapshot"
    breakdowns }o--|| duplicate_notes : "unique_key"
    plants ||--o{ days_off_monthly : "اختياري"
```

**أ) الجداول المرجعية (Reference / Master data)**

| الجدول | الأعمدة المهمة | ملاحظات |
|---|---|---|
| `plants` | `id, name (UNIQUE), is_active` | المصانع |
| `departments` | `id, name, is_active` | الأقسام |
| `machine_types` | `id, name, is_active` | أنواع المعدات |
| `machines` | `name (UNIQUE), machine_number, plant_id, department_id, machine_type_id, is_active, deactivated_at` | كل معدة مربوطة بمصنع وقسم ونوع |
| `technicians` | `name (UNIQUE), plant_id, party_type (person/department/external_company), is_active` | المسئول عن الإصلاح: شخص أو قسم أو شركة خارجية |

**ب) الجدول الأساسي: `breakdowns` (الأعطال)**

| العمود | المعنى |
|---|---|
| `machine_id, technician_id` | المعدة والفني |
| `plant_id, department_id, machine_type_id` | **نسخة (snapshot)** وقت التسجيل — لو المعدة اتنقلت لمصنع تاني بعدين، الأعطال القديمة تفضل محسوبة على المصنع القديم |
| `machine_name, machine_number` | نسخة نصية من اسم المعدة وقت التسجيل |
| `breakdown_date` | تاريخ العطل = **تاريخ البداية** (`YYYY-MM-DD`). لو العطل عدّى نص الليل أو آخر الشهر بيتحسب كله على يوم/شهر البداية |
| `start_at, end_at` | وقت البداية والنهاية |
| `duration_minutes` | المدة بالدقائق (السيرفر بيحسبها من start/end) |
| `description, solution` | توصيف العطل والحل |
| `production_effect` (0/1) + `production_effect_minutes` | هل أثّر على الإنتاج وكام دقيقة |
| `unique_key` | `اسم المعدة | التوصيف` بعد التطبيع (normalization) — لاكتشاف الأعطال المتكررة |
| `status` | `active` أو `removed` (حذف ناعم) + `removed_at, removed_reason` |
| `source` | `app` أو `excel_import` |
| `legacy_serial` | رقم المسلسل من ملف الإكسل الأصلي |

> **ملحوظة:** تصنيف Minor/Major **مش متخزن** في الداتابيز؛ بيتحسب في كل مرة من `duration_minutes` حسب الإعدادات. كده لو غيّرت حد الـ 300 دقيقة، كل التحليلات القديمة بتتحدث فورًا.

الـ Indexes على `breakdowns`: `(breakdown_date)`, `(unique_key)`, `(status, breakdown_date)`, وكمان `(plant_id|machine_type_id|machine_id|technician_id|department_id, breakdown_date)` عشان الفلترة بالفترة تبقى سريعة.

**ج) جداول الحسابات والإعدادات**

| الجدول | المعنى |
|---|---|
| `days_off_monthly` | أيام الإجازة لكل شهر (`year, month, days_off`, و `plant_id` = NULL يعني لكل المصانع). Unique على (المصنع، السنة، الشهر) |
| `settings` | key/value: `classification_threshold_minutes` (300)، `classification_boundary_rule` (minor)، `hours_per_day` (24) |
| `duplicate_notes` | `unique_key → root_cause_action_plan`: السبب الجذري وخطة العلاج لكل عطل متكرر |

**د) جداول الأمان والمراجعة**

| الجدول | المعنى |
|---|---|
| `users` | `username, display_name, password_hash (scrypt + salt), role (admin/engineer), is_active, last_login_at, login_count` |
| `audit_log` | سجل كل عملية: مين (`actor_username`)، من أي IP، إيه اتغيّر (`old_values`/`new_values` كـ JSON)، وإمتى |

### 3.3 قواعد مهمة في الداتا
1. **الحذف ناعم دايمًا (Soft Delete):** مفيش `DELETE`. المعدات/الفنيين/القوائم بتتعطل بـ `is_active = 0`، والأعطال بـ `status = 'removed'`. كده التاريخ والتحليلات القديمة ما تبوظش.
2. **`ON DELETE RESTRICT`:** الداتابيز نفسها تمنع حذف مصنع عليه معدات أو أعطال.
3. **الـ Schema بتتعمل لوحدها:** أول ما السيرفر يشتغل، `initSchema()` بتنفّذ `CREATE TABLE IF NOT EXISTS` — مش محتاج تعمل migration يدوي.
4. **Supabase RLS:** مفعّل على كل الجداول بدون صلاحيات عامة، يعني محدش يقدر يقرأ الداتا من REST API بتاع Supabase مباشرة — الطريق الوحيد هو الباك إند بتاعنا.

---

## 4. الباك إند اشتغلنا عليه إزاي

### 4.1 ترتيب تشغيل السيرفر (`server/src/index.js` → `createApp`)
1. `getDb()` → يفتح الاتصال (Postgres أو SQLite) ويعمل الجداول.
2. `seedDefaultUsers()` → لو مفيش مستخدمين يعمل الحسابين الافتراضيين.
3. `seedDemoIfEmpty()` → لو `SEED_DEMO=true` والداتا فاضية.
4. Middlewares: `cors()` و `express.json()`.
5. `/api/health` و `/api/auth/*` (من غير توكن).
6. `app.use('/api', requireAuth)` → **أي حاجة بعد السطر ده محتاجة توكن.**
7. تسجيل الـ routes: المراجع، المعدات، الفنيين، الأعطال، الإجازات، التحليل، الإعدادات/الاستيراد.
8. محليًا بس: تقديم ملفات `client/dist` + إرجاع `index.html` لأي مسار.
9. Error handler موحّد: أي `ApiError` بيرجع `{ error: { code, message, field } }` بالـ status المناسب (401/403/404/422)، وأي خطأ غير متوقع → 500.

### 4.2 الـ Endpoints

| المسار | الوظيفة |
|---|---|
| `POST /api/auth/login` | تسجيل الدخول → توكن |
| `GET /api/auth/me` | التأكد إن التوكن لسه صالح |
| `POST /api/auth/change-password` | تغيير كلمة السر |
| `GET/POST /api/auth/users`, `POST /api/auth/users/:id/toggle`, `GET /api/auth/activity` | إدارة المستخدمين وسجل النشاط (admin فقط) |
| `GET/POST/PATCH /api/plants` · `/departments` · `/machine-types` + `/:id/deactivate|reactivate` | القوائم المرجعية |
| `/api/machines`, `/api/technicians` | CRUD + تعطيل/تفعيل |
| `GET /api/breakdowns` | قائمة الأعطال بالفلاتر والصفحات |
| `GET /api/breakdowns/:id` | تفاصيل عطل + الأعطال المكررة له |
| `POST /api/breakdowns` · `PATCH /api/breakdowns/:id` | تسجيل/تعديل عطل |
| `POST /api/breakdowns/:id/remove|restore` | حذف ناعم / استرجاع |
| `GET /api/breakdowns/check-duplicate`, `/suggestions` | فحص التكرار أثناء الكتابة + اقتراحات التوصيف |
| `GET /api/days-off`, `PUT /api/days-off/:year/:month` | الإجازات الشهرية |
| `GET /api/analysis/years|up-to-date|monthly|trend|compare|duplicates` | التحليلات |
| `PUT /api/analysis/duplicates/note` | حفظ السبب الجذري وخطة العلاج |
| `GET /api/analysis/export` | تصدير إكسل كامل (admin فقط) |
| `GET/PUT /api/settings` | قواعد الحساب |
| `POST /api/import/excel` | استيراد إكسل (dry_run ثم commit) — admin فقط |

### 4.3 الأمان
- **كلمات السر:** `crypto.scryptSync` + salt عشوائي، ومقارنة بـ `timingSafeEqual`.
- **التوكن:** شبه JWT موقّع بـ HMAC-SHA256، صلاحيته 7 أيام، فيه `id, username, role`. السيرفر مش بيخزن sessions (Stateless) — ده مناسب جدًا لـ Vercel.
- **الصلاحيات:** `requireAuth` على كل الـ API، و `requireAdmin` على الاستيراد والتصدير وإدارة المستخدمين. الفرونت بيخفي الأزرار، **والباك إند بيمنعها فعليًا بـ 403** حتى لو حد حاول يبعت الطلب يدوي.

### 4.4 منطق الحسابات (اللوجيك الأساسي)

**1) المدة والتاريخ**
`duration = round((end_at − start_at) / 60000)` دقيقة. لو النهاية قبل البداية → خطأ `END_BEFORE_START`. و`breakdown_date` = تاريخ البداية.

**2) التصنيف Minor / Major**
- أقل من 300 دقيقة → Minor
- أكبر من 300 → Major
- يساوي 300 بالظبط → حسب `classification_boundary_rule` (الافتراضي Minor، زي معادلة الإكسل `IF(O>300,"Major","Minor")`).

**3) الـ Unique Key واكتشاف التكرار**
`normalize(اسم المعدة) + " | " + normalize(التوصيف)` والتطبيع = شيل المسافات الزيادة + `أ/إ/آ → ا` + `ة → ه` + `ى → ي` + حروف صغيرة. لو نفس المفتاح اتكرر أكتر من مرة → يظهر في صفحة Duplicates. التكرار **ما بيمنعش الحفظ أبدًا**، بس بيظهر تنبيه.

**4) الوقت المتاح (Availability)**
```
أيام العمل      = أيام الشهر − أيام الإجازة
الدقائق المتاحة = أيام العمل × hours_per_day × 60
```
مثال: أبريل 30 يوم، فيه يومين إجازة، 24 ساعة/يوم → 28 × 24 × 60 = **40,320 دقيقة**.

**5) MTTR و MTBF (على أساس الأعطال الـ Minor زي الإكسل)**
$$MTTR = \frac{\text{مجموع دقائق إصلاح الـ Minor}}{\text{عدد أعطال الـ Minor}}$$
$$MTBF = \frac{\text{الدقائق المتاحة} - \text{مجموع دقائق الـ Minor}}{\text{عدد أعطال الـ Minor}}$$
مثال: في أبريل 4 أعطال Minor مجموعها 200 دقيقة → MTTR = 50 دقيقة، و MTBF = (40,320 − 200) ÷ 4 = **10,030 دقيقة**. لو مفيش أعطال → تظهر `–` بدل `#DIV/0!`.

**6) الفترات**
- **Up-to-date:** من 1 يناير لحد النهارده (لو السنة الحالية) أو لحد 31 ديسمبر (لو سنة قديمة).
- **Monthly:** شهر محدد.
- **All Years:** من أول سنة فيها داتا لآخر سنة.

**7) التجميع (Grouping):** نفس المقاييس محسوبة لكل مصنع / قسم / نوع معدة / معدة / فني. كمان "Repair share" = نصيب كل مجموعة من إجمالي دقائق الـ Minor.

---

## 5. الفرونت إند اشتغلنا عليه إزاي

### 5.1 هيكل الملفات
```
client/src/
  main.tsx              ← نقطة البداية: الخطوط + CSS + <App/>
  App.tsx               ← الراوتر + Login gate + تحميل الصفحات lazy
  api/client.ts         ← كل الاتصال بالسيرفر (توكن + كاش + أخطاء)
  app/AppContext.tsx    ← الحالة العامة: المستخدم، اللغة، الثيم، الإعدادات، الإشعارات
  i18n/translations.ts  ← النصوص عربي/إنجليزي
  layouts/AppShell.tsx  ← الشريط العلوي + قائمة الموبايل + الفوتر
  components/SplashScreen.tsx
  pages/*.tsx           ← صفحة لكل شاشة
  styles/tokens.css     ← الألوان والمسافات (Light/Dark)
  styles/base.css       ← كل التصميم والـ responsive
public/favicon.svg      ← أيقونة خوذة المهندس (جديد)
```

### 5.2 رحلة المستخدم
```mermaid
sequenceDiagram
    participant B as المتصفح
    participant C as AppContext
    participant A as api/client.ts
    participant S as السيرفر
    B->>C: فتح الموقع
    C->>A: يوجد توكن في localStorage؟
    A->>S: GET /auth/me + GET /settings (بالتوازي)
    S-->>A: المستخدم + الإعدادات
    C-->>B: يعرض AppShell + صفحة التحليل
    B->>A: صفحة Analysis تطلب /analysis/years ثم up-to-date + trend
    A->>S: Authorization: Bearer token
    S-->>A: JSON
    A-->>B: رسم الجداول والرسوم
    Note over A,S: لو السيرفر رجّع 401 يتمسح التوكن ويرجع لصفحة الدخول
```

### 5.3 قرارات مهمة في الفرونت
- **حالة عامة واحدة (Context):** `useApp()` بيدّي أي صفحة: `user`, `lang`, `tr()` للترجمة, `theme`, `settings`, `notify()`.
- **اللغة والاتجاه:** تغيير اللغة بيغيّر `<html lang dir>` → كل التصميم بيقلب RTL/LTR تلقائيًا، والاختيار بيتحفظ في localStorage.
- **المعاينة الفورية في Add Breakdown:** المدة والتصنيف والـ Unique Key بيتحسبوا في المتصفح فورًا بنفس قواعد السيرفر، وفحص التكرار بيتعمل بعد ما تبطّل كتابة بلحظة (debounce).
- **الموبايل:** breakpoints، drawer جانبي، bottom navigation، وكروت بدل الجداول.
- **الصلاحيات في الواجهة:** `user.role === 'admin'` بيظهر Import/Export/Users، لكن الحماية الحقيقية في السيرفر.

---

## 6. تحسينات السرعة اللي اتعملت (ديسمبر 2026)

| المشكلة | السبب | الحل |
|---|---|---|
| كل طلب API بطيء أونلاين | الـ Vercel function كانت شغالة في أمريكا (الافتراضي) والداتابيز في فرانكفورت → كل query بتعدّي المحيط | `"regions": ["fra1"]` في `vercel.json` |
| صفحات التحليل/المقارنة/الإجازات بطيئة جدًا | كانت بتعمل query منفصلة لكل شهر (12 لـ 40+ query ورا بعض لكل طلب) | `createDaysOffLookup()` في `rules.js`: تحميل جدول الإجازات **مرة واحدة** والحساب في الذاكرة — نفس النتائج بالظبط |
| صفحة Duplicates بطيئة | query لكل عطل متكرر (N+1) | query واحدة لكل السجلات المتكررة |
| استعلامات مستقلة ورا بعض | تنفيذ متتابع | `Promise.all` لتشغيلها بالتوازي (القائمة + الملخص، الإعدادات + الإجازات، سنة A + سنة B) |
| بداية بطيئة للسيرفر (cold start) | أوامر إنشاء الجداول والإعدادات في رحلات كتير | دمجها في رحلات أقل |
| أول تحميل للموقع تقيل | كل الصفحات + مكتبة الرسوم في ملف واحد (~830KB JavaScript بيتحمل مرة واحدة) | تقسيم الصفحات (`React.lazy`) + فصل `charts` / `react` / `router` / `icons`. أول تحميل بقى ~300KB، ومكتبة الرسوم (418KB) بقت بتتحمل بس في الصفحات اللي فيها رسوم |
| التنقل بين الصفحات بيعيد التحميل كل مرة | مفيش كاش | كاش GET في `api/client.ts` لمدة 30 ثانية، وبيتمسح فورًا مع أي حفظ/تعديل أو دخول/خروج |
| صفحة التحليل بتتحمل مرتين | كانت بتحمّل السنة الحالية وبعدين تقلب للسنة اللي فيها داتا | `yearsReady`: تستنى قائمة السنين الأول وتحمّل مرة واحدة |
| ملفات JS/CSS بتتطلب تاني كل زيارة | مفيش Cache headers | كاش سنة لملفات `/assets/*` (أسماؤها فيها hash فبتتغير مع كل نشر) |
| الشاشة الافتتاحية | 1.85 ثانية انتظار | بقت 1 ثانية |

> بعد ما ترفع التعديلات (`git push`)، Vercel هيعيد النشر لوحده. أول طلب بعد النشر ممكن يبقى أبطأ شوية (cold start)، والباقي هيبقى أسرع بكتير.
