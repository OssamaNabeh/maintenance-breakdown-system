# الشرح الكامل للكود واللوجيك — نظام إدارة الأعطال والصيانة

> الملف ده شرح تفصيلي سطر بسطر لكل ملفات المشروع (باك إند + فرونت إند) وكل قواعد اللوجيك والحسابات.
> عشان تفهم إزاي تشغّل المشروع وتقسمة الداتابيز والمعمارية العامة الأول، ابدأ بالملف التاني: [RUN_AND_ARCHITECTURE_GUIDE_AR.md](./RUN_AND_ARCHITECTURE_GUIDE_AR.md).

## فهرس المحتويات

1. **الجزء الأول: الباك إند (Backend)**
   - نقاط الدخول والإعدادات: `api/index.js`, `vercel.json`, `package.json`, `server/package.json`, `server/src/index.js`
   - الداتابيز والأمان واللوجيك: `server/src/db.js`, `server/src/auth.js`, `server/src/rules.js`, `server/src/seedDemo.js`
   - الـ Routes: `reference.js`, `machines.js`, `technicians.js`, `daysOff.js`, `breakdowns.js`, `analysis.js`, `settings.js`
   - تصدير الإكسل والاختبارات: `exportWorkbook.js`, `excelCharts.js`, `api.test.js`
2. **الجزء الثاني: الفرونت إند — الأساسيات والصفحات الصغيرة**
   - مقدمة سريعة لمفاهيم React و TypeScript + تدفق التطبيق
   - الإعدادات والملفات الأساسية: `index.html`, `package.json`, `vite.config.ts`, `tsconfig.json`, `favicon.svg`, `main.tsx`, `App.tsx`, `api/client.ts`, `AppContext.tsx`, `translations.ts`, `SplashScreen.tsx`, `AppShell.tsx`, `tokens.css`, `base.css`
   - الصفحات الصغيرة: `LoginPage.tsx`, `DaysOffPage.tsx`, `DuplicatesPage.tsx`, `MachinesPage.tsx`, `TechniciansPage.tsx`
3. **الجزء الثالث: الفرونت إند — الصفحات الكبيرة**
   - `AnalysisPage.tsx`
   - `ComparePage.tsx`
   - `BreakdownsPage.tsx`
   - `AddBreakdownPage.tsx`
   - `SettingsPage.tsx`

---
# الجزء الأول: الباك إند (Backend)

> الجزء ده بيشرح كل ملف في الباك إند سطر بسطر تقريبًا. أرقام السطور المكتوبة فوق كل مقطع كود هي أرقام السطور الأصلية في الملف، علشان تقدر تفتح الملف وتتابع معانا.
>
> **فكرة عامة قبل ما نبدأ:** السيرفر مكتوب بـ `Node.js` + `Express 5`. نفس الكود بيشتغل في مكانين:
> 1. **على Vercel (الإنتاج):** كـ Serverless Function من خلال `api/index.js`، وقاعدة البيانات `Postgres` على `Supabase`.
> 2. **محليًا / على شبكة المصنع (LAN):** كسيرفر عادي `node server/src/index.js` وقاعدة البيانات ملف `SQLite`.
>
> الملف `server/src/db.js` هو اللي بيخفي الفرق بين الاتنين، فباقي الكود بيكتب SQL واحد ويشتغل على الاتنين.

```mermaid
flowchart LR
  B["المتصفح (React)"] -->|"/api/*"| V["vercel.json rewrites"]
  V --> H["api/index.js handler"]
  H --> A["createApp() في server/src/index.js"]
  A --> AU["auth.js (login + requireAuth)"]
  A --> R["routes/*.js"]
  R --> RU["rules.js (قواعد الحساب)"]
  R --> D["db.js (Postgres أو SQLite)"]
  R --> X["exportWorkbook.js + excelCharts.js"]
```

---

## `api/index.js`

**دوره:** ده "باب الدخول" للسيرفر على Vercel. Vercel مش بيشغّل سيرفر شغال طول الوقت؛ هو بيشغّل **دالة (function)** لكل طلب. الملف ده بيصدّر الدالة دي (`handler`)، وجواها بيبني تطبيق Express مرة واحدة بس ويعيد استخدامه في الطلبات اللي بعدها طول ما الـ instance لسه "دافي" (warm).

```js
// سطر 1
import { createApp } from '../server/src/index.js';
```
- بنستورد الدالة `createApp` من ملف السيرفر الرئيسي. يعني Vercel والسيرفر المحلي بيستخدموا **نفس** الكود بالظبط.

```js
// سطور 3-10
let appPromise = null;

function getApp() {
  if (!appPromise) {
    appPromise = createApp(null, { serverless: true }).then((r) => r.app);
  }
  return appPromise;
}
```
- `appPromise`: متغير على مستوى الموديول (module-level)، بيفضل محفوظ بين الطلبات طول ما الـ instance شغال.
- `getApp()`: لو لسه ما بنيناش التطبيق، بننادي `createApp(null, { serverless: true })`:
  - `null` معناها "مفيش مسار SQLite مخصص" (في الإنتاج هيستخدم `DATABASE_URL` أصلًا).
  - `serverless: true` معناها "ما تقدّمش ملفات الواجهة (static files) من Express" لأن Vercel بيقدّمها بنفسه من `client/dist`.
- بنخزن الـ **Promise نفسه** مش النتيجة. ليه؟ لو جه طلبين في نفس اللحظة والتطبيق لسه بيتبني، الاتنين هيستنوا نفس الـ Promise بدل ما نبني التطبيق مرتين ونفتح اتصالين بقاعدة البيانات ونعمل `init` مرتين.
- `.then((r) => r.app)`: `createApp` بترجع `{ app, db }`، وإحنا محتاجين `app` بس.

```js
// سطور 12-25
export default async function handler(req, res) {
  try {
    const app = await getApp();
    return app(req, res);
  } catch (err) {
    console.error('[Vercel Handler Error]', err);
    res.status(500).json({
      error: {
        code: 'INIT_ERROR',
        message: err?.message || 'Server initialization failed.',
      },
    });
  }
}
```
- `export default async function handler(req, res)`: ده الشكل اللي Vercel مستنيه لأي Serverless Function في مجلد `api/`.
- `await getApp()`: بنجيب التطبيق (أول طلب بيبنيه = "cold start"، الباقي بياخده جاهز).
- `app(req, res)`: تطبيق Express في الأصل عبارة عن دالة بتاخد `req` و `res`، فبنسلّمه الطلب يتعامل معاه عادي (routing, auth, ...).
- `catch`: لو حصل خطأ أثناء بناء التطبيق (مثلًا قاعدة البيانات مش متاحة أو `DATABASE_URL` غلط) بنرجع `500` برسالة JSON موحدة كودها `INIT_ERROR` بدل ما Vercel يرجع صفحة خطأ HTML مش مفهومة للواجهة.
- `err?.message`: الـ `?.` علشان لو `err` نفسه `undefined` ما يحصلش crash.

---

## `vercel.json`

**دوره:** إعدادات النشر على Vercel: فين يبني، فين الملفات الناتجة، أنهي region، هيدرز الكاش، وتحويل المسارات.

```json
// سطور 1-5
{
  "version": 2,
  "regions": ["fra1"],
  "buildCommand": "npm install --prefix client && npm run build",
  "outputDirectory": "client/dist",
```
- `"version": 2`: صيغة إعدادات Vercel الحالية.
- `"regions": ["fra1"]` ⚡ **(تحسين أداء حديث):** بيخلي الـ Serverless Function تشتغل في **فرانكفورت**. قاعدة البيانات على Supabase في `eu-central-1` وهي برضه فرانكفورت. كل استعلام SQL بيروح ويرجع بين الدالة وقاعدة البيانات، فلما الاتنين في نفس المدينة زمن الرحلة (latency) بيبقى ~1-2ms بدل ~100ms+ لو الدالة في أمريكا (الافتراضي). صفحة التحليل بتعمل استعلامات كتير، فالفرق ده بيبان جدًا.
- `buildCommand`: يسطّب مكتبات الواجهة (`client`) وبعدين يشغّل `npm run build` (اللي في `package.json` الرئيسي بيعمل build للواجهة بـ Vite).
- `outputDirectory: "client/dist"`: الملفات الناتجة من الـ build (HTML/JS/CSS) اللي Vercel هيقدّمها كملفات ثابتة.

```json
// سطور 6-15
  "headers": [
    {
      "source": "/assets/(.*)",
      "headers": [{ "key": "Cache-Control", "value": "public, max-age=31536000, immutable" }]
    },
    {
      "source": "/(favicon.svg|favicon.ico|apple-touch-icon.png)",
      "headers": [{ "key": "Cache-Control", "value": "public, max-age=604800" }]
    }
  ],
```
⚡ **(تحسين أداء حديث: كاش الملفات الثابتة)**
- أي ملف تحت `/assets/` (ملفات JS/CSS اللي Vite بيطلعها بأسماء فيها hash زي `index-a1b2c3.js`) بياخد `max-age=31536000` (سنة كاملة) و `immutable`. ليه آمن؟ لأن أي تعديل في الكود بيغيّر الـ hash وبالتالي اسم الملف، فالمتصفح هيطلب ملف جديد تلقائيًا. النتيجة: الزيارة التانية للموقع ما بتنزّلش الـ JS تاني.
- أيقونات الموقع بتتكاش أسبوع (`604800` ثانية) لأن اسمها ثابت مش فيه hash.
- `index.html` مش متكاش هنا عمدًا علشان أي نشر جديد يظهر فورًا.

```json
// سطور 16-20
  "rewrites": [
    { "source": "/api/(.*)", "destination": "/api/index.js" },
    { "source": "/(.*)", "destination": "/index.html" }
  ]
}
```
- أي طلب بيبدأ بـ `/api/` يتحوّل للدالة `api/index.js` (وهي بتسلّمه لـ Express اللي بيشوف المسار الكامل الأصلي).
- أي مسار تاني (زي `/breakdowns` أو `/analysis/monthly`) يرجع `index.html`. ده ضروري لأن التطبيق **SPA**: الـ React Router هو اللي بيقرأ المسار في المتصفح ويعرض الصفحة المناسبة. من غير القاعدة دي، لو عملت Refresh على `/breakdowns` كان هيطلع 404.
- ملاحظة: Vercel بيقدّم الملفات الموجودة فعلًا (زي `/assets/x.js`) قبل ما يطبّق الـ rewrites، فالقاعدة التانية مش بتبوّظ الملفات الثابتة.

---

## `package.json` (الجذر)

**دوره:** تعريف المشروع ككل + أوامر التشغيل + المكتبات اللي Vercel محتاجها للدالة.

```json
// سطور 1-9
  "name": "maintenance-breakdown-system",
  "version": "1.0.0",
  "private": true,
  "type": "module",
  "description": "Maintenance & Breakdown Management System (Arabic RTL / English LTR)",
  "engines": { "node": ">=22.0.0" },
```
- `"private": true`: يمنع نشر المشروع بالغلط على npm.
- `"type": "module"`: كل ملفات `.js` تستخدم `import/export` (ES Modules) بدل `require`.
- `"engines": node >=22`: الكود بيعتمد على مزايا Node الحديثة (زي `node:sqlite` المدمج للنسخة المحلية).

```json
// سطور 10-17
  "scripts": {
    "dev": "node ./node_modules/concurrently/dist/bin/concurrently.js -n API,WEB -c cyan,green \"npm run dev --prefix server\" \"npm run dev --prefix client\"",
    "install:all": "npm install && npm install --prefix server && npm install --prefix client",
    "build": "npm run build --prefix client",
    "start": "node server/src/index.js",
    "start:demo": "node server/src/seedDemo.js && node server/src/index.js",
    "test:api": "node server/tests/api.test.js"
  },
```
- `dev`: يشغّل السيرفر (`:3001`) والواجهة (`:5173`) مع بعض في نافذة واحدة باستخدام `concurrently`، ويسمي مخرجات كل واحد `API` و `WEB` بلونين مختلفين. لاحظ إننا بنشغّل `node ./node_modules/concurrently/...` مباشرة بدل `concurrently` العادي؛ السبب إن اسم المجلد الأب فيه علامة `&` (`Eng.Khalid&Arma.anlysis`) وده بيبوّظ ملفات `.cmd` الخاصة بـ npm على ويندوز.
- `install:all`: يسطّب مكتبات الجذر والسيرفر والواجهة مرة واحدة.
- `build`: يبني الواجهة فقط (السيرفر مش محتاج build).
- `start`: تشغيل الإنتاج محليًا: سيرفر واحد بيقدّم الـ API والواجهة المبنية على `:3001`.
- `start:demo`: يملأ بيانات تجريبية الأول وبعدين يشغّل.
- `test:api`: يشغّل اختبارات الـ API الآلية.

```json
// سطور 18-28
  "dependencies": { "cors", "express", "jszip", "multer", "pg", "xlsx" },
  "devDependencies": { "concurrently" }
```
- `cors`: يسمح للواجهة تكلّم الـ API لو كانوا على بورتات مختلفة وقت التطوير.
- `express`: إطار السيرفر.
- `jszip`: لفتح ملف Excel الناتج (وهو في الحقيقة ملف ZIP) وحقن الرسوم البيانية (charts) جواه.
- `multer`: لاستقبال ملف Excel المرفوع في الاستيراد.
- `pg`: درايفر Postgres.
- `xlsx` (SheetJS): قراءة وكتابة ملفات Excel.
- المكتبات دي متكررة في الجذر لأن Vercel بيبني الدالة `api/index.js` من جذر المشروع، فلازم تكون متسطّبة هناك.

---

## `server/package.json`

**دوره:** نفس المكتبات بس للسيرفر لوحده (لما تشغّله من جوه مجلد `server`).

```json
// سطور 6-10
  "scripts": {
    "dev": "node --watch src/index.js",
    "start": "node src/index.js",
    "seed:demo": "node src/seedDemo.js"
  },
```
- `dev`: `node --watch` بيعيد تشغيل السيرفر تلقائيًا كل ما تعدّل ملف (بديل `nodemon` مدمج في Node).
- `start`: تشغيل عادي.
- `seed:demo`: ملء بيانات تجريبية.
- الـ `dependencies` (سطور 11-18) نفس قائمة الجذر بالظبط.

---

## `server/src/index.js`

**دوره:** "قلب" السيرفر. فيه الدالة `createApp` اللي بتجهّز قاعدة البيانات، المستخدمين الافتراضيين، البيانات التجريبية (اختياري)، وتركّب كل الـ routes بالترتيب الصح، والمعالج الموحد للأخطاء. وفي آخره كود بيشغّل السيرفر لو الملف اتشغّل مباشرة.

```js
// سطور 1-16
import cors from 'cors';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAuthRouter, requireAuth, seedDefaultUsers } from './auth.js';
import { getDb } from './db.js';
import { createAnalysisRouter } from './routes/analysis.js';
...
import { ApiError } from './rules.js';
import { seedDemoIfEmpty } from './seedDemo.js';
```
- مكتبات Node المدمجة: `fs` (للتأكد إن مجلد الواجهة موجود)، `path` (لتركيب المسارات)، `fileURLToPath` (لتحويل `import.meta.url` لمسار ملف).
- من `auth.js`: راوتر تسجيل الدخول، والـ middleware اللي بيحمي كل الـ API، ودالة إنشاء المستخدمين الافتراضيين.
- من `db.js`: `getDb` اللي بترجع كائن قاعدة البيانات الموحّد.
- كل ملفات الـ routes.
- `ApiError` من `rules.js`: نوع خطأ مخصص بيحمل `status` و `code` و `field`.
- `seedDemoIfEmpty`: تملأ بيانات تجريبية لو مفيش أعطال.

```js
// سطر 18
const __dirname = path.dirname(fileURLToPath(import.meta.url));
```
- في ES Modules مفيش `__dirname` جاهز زي CommonJS، فبنحسبه يدويًا: مسار المجلد اللي فيه الملف ده (`server/src`).

```js
// سطور 20-25
export async function createApp(customDbPath, options = {}) {
  const db = await getDb(customDbPath);
  await seedDefaultUsers(db);
  if (options.autoSeedDemo || process.env.SEED_DEMO === 'true') {
    await seedDemoIfEmpty(db);
  }
```
- `createApp(customDbPath, options)`: `customDbPath` بتستخدمه الاختبارات علشان تعمل قاعدة SQLite مؤقتة منفصلة. `options` فيها `serverless` و `autoSeedDemo`.
- `getDb`: يفتح الاتصال ويعمل الجداول لو مش موجودة.
- `seedDefaultUsers(db)`: يتأكد إن حسابي `admin` و `engineer` موجودين (لو مش موجودين يعملهم). علشان أول مرة تشغّل فيها السيستم تقدر تدخل.
- لو `autoSeedDemo` أو متغير البيئة `SEED_DEMO=true`: يملأ بيانات تجريبية **بشرط** إن جدول الأعطال فاضي (فمش هيمسح أو يكرر بيانات حقيقية).

```js
// سطور 27-33
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '5mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', dialect: db.dialect, time: new Date().toISOString() });
  });
```
- `express()`: ينشئ التطبيق.
- `cors()`: يسمح بطلبات من أي origin (مفيد وقت التطوير لأن الواجهة على `:5173` والسيرفر على `:3001`). الحماية الحقيقية هنا هي التوكن مش الـ CORS.
- `express.json({ limit: '5mb' })`: يحوّل body الطلبات JSON لكائن في `req.body`، بحد أقصى 5 ميجا.
- `/api/health`: endpoint **مفتوح بدون تسجيل دخول** للتأكد إن السيرفر شغال، وبيرجع نوع قاعدة البيانات (`postgres` أو `sqlite`) والوقت. مفيد للمراقبة والتشخيص.

```js
// سطور 35-46
  app.use('/api/auth', createAuthRouter(db));

  // Protect all application endpoints behind authentication
  app.use('/api', requireAuth);

  registerReferenceRoutes(app, db);
  app.use('/api/machines', createMachinesRouter(db));
  app.use('/api/technicians', createTechniciansRouter(db));
  app.use('/api/breakdowns', createBreakdownsRouter(db));
  app.use('/api/days-off', createDaysOffRouter(db));
  app.use('/api/analysis', createAnalysisRouter(db));
  app.use('/api', createSettingsAndImportRouter(db));
```
- **الترتيب هنا مهم جدًا:**
  1. `/api/auth` الأول (وده فيه `login` اللي لازم يشتغل من غير توكن، وجواه هو بيحمي الباقي بنفسه زي `me` و `users`).
  2. بعدين `app.use('/api', requireAuth)`: أي طلب `/api/...` يوصل للسطر ده لازم يكون معاه توكن صالح، وإلا يرجع `401`. ده بيضمن إن **مفيش أي endpoint بيانات مفتوح للعامة** ومفيش تسجيل عام (No public sign-up).
  3. بعد كده كل الـ routes الحقيقية: القوائم المرجعية (المصانع/الأقسام/أنواع الماكينات)، الماكينات، الفنيين، الأعطال، أيام الإجازة، التحليل، والإعدادات+الاستيراد.
- `registerReferenceRoutes(app, db)` بتسجّل الـ routes على `app` مباشرة (مش راوتر منفصل) لأنها بتعمل routes لكذا مسار (`/api/plants`، `/api/departments`، `/api/machine-types`).

```js
// سطور 48-69
  if (!options.serverless) {
    const clientDist = path.resolve(__dirname, '../../client/dist');
    if (fs.existsSync(clientDist)) {
      app.use(
        express.static(clientDist, {
          setHeaders(res, filePath) {
            if (filePath.includes(`${path.sep}assets${path.sep}`)) {
              res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
            } else {
              res.setHeader('Cache-Control', 'no-cache');
            }
          },
        })
      );
      app.get('/{*splat}', (req, res, next) => {
        if (req.path.startsWith('/api')) return next();
        res.sendFile(path.join(clientDist, 'index.html'));
      });
    }
  }
```
- الجزء ده بيشتغل **محليًا فقط** (مش على Vercel). لما تشغّل `npm start` على جهاز في المصنع، نفس السيرفر يقدّم الواجهة كمان.
- `clientDist`: مسار `client/dist` (مجلدين لفوق من `server/src`).
- `fs.existsSync`: لو ما عملتش build للواجهة، ما نحاولش نقدّمها (السيرفر يشتغل API فقط).
- `express.static(...)` مع `setHeaders` ⚡ **(تحسين أداء حديث):** نفس فكرة `vercel.json`: ملفات `assets` (أسماؤها فيها hash) تتكاش سنة، وأي ملف تاني (أهمهم `index.html`) ياخد `no-cache` يعني المتصفح لازم يتأكد من السيرفر كل مرة، علشان التحديثات تظهر فورًا. `path.sep` هو فاصل المسارات (`\` على ويندوز، `/` على لينكس) علشان الشرط يشتغل على أي نظام.
- `app.get('/{*splat}', ...)`: أي مسار GET مش ملف موجود يرجع `index.html` (نفس منطق SPA). `{*splat}` هي صيغة Express 5 لـ "أي مسار". لو المسار بيبدأ بـ `/api` نعدّيه (`next()`) علشان ما نرجعش HTML لطلب API مش موجود.

```js
// سطور 71-88
  app.use((err, _req, res, _next) => {
    if (err instanceof ApiError) {
      return res.status(err.status).json({
        error: {
          code: err.code,
          message: err.message,
          ...(err.field ? { field: err.field } : {}),
        },
      });
    }
    console.error('[API Error]', err);
    res.status(500).json({
      error: { code: 'INTERNAL_ERROR', message: 'An unexpected server error occurred.' },
    });
  });
```
- ده **معالج الأخطاء الموحّد**. Express بيعرفه من إنه بياخد 4 معاملات `(err, req, res, next)`.
- في Express 5، أي `throw` جوه route (حتى لو `async`) بيوصل هنا تلقائيًا.
- لو الخطأ من نوع `ApiError` (أخطاء متوقعة زي "الحقل مطلوب" أو "النهاية قبل البداية"): نرجع الـ `status` بتاعه (400/401/403/404/409) وشكل JSON ثابت: `{ error: { code, message, field? } }`. الـ `field` بيتضاف بس لو موجود، والواجهة بتستخدمه علشان تلوّن الحقل الغلط في الفورم بالأحمر.
- أي خطأ تاني (bug أو مشكلة في قاعدة البيانات): نطبعه في اللوج ونرجع `500` برسالة عامة، **من غير** ما نكشف تفاصيل داخلية للمستخدم (أمان).

```js
// سطور 90-100
  return { app, db };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const PORT = Number(process.env.PORT) || 3001;
  const { app, db } = await createApp();
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Maintenance API (${db.dialect}) listening on http://localhost:${PORT}`);
  });
}
```
- `createApp` بترجع `app` و `db` (الاختبارات بتحتاج `db` مباشرة).
- `isMain`: بنتأكد هل الملف ده اتشغّل مباشرة (`node server/src/index.js`) ولا اتعمله `import` (من Vercel أو الاختبارات). بنقارن مسار السكريبت اللي Node شغّله بمسار الملف ده.
- لو اتشغّل مباشرة: ياخد البورت من `PORT` أو `3001`، يبني التطبيق، ويسمع على `0.0.0.0` (يعني كل كروت الشبكة، علشان أجهزة تانية على شبكة المصنع تقدر تفتح السيستم بـ IP الجهاز، مش `localhost` بس).
- `await` على مستوى الملف (top-level await) مسموح في ES Modules.

---

## `server/src/db.js`

**دوره:** طبقة قاعدة البيانات. فيه **محوّلين (adapters)** بنفس الواجهة بالظبط:
- `PostgresAdapter` للإنتاج (Supabase).
- `SqliteAdapter` للتشغيل المحلي والاختبارات.

كل الـ routes بتنادي دوال زي `db.all(sql, params)` و `db.get(...)` و `db.insert(...)` من غير ما تعرف هي شغالة على أنهي قاعدة. كمان الملف ده فيه إنشاء الجداول (`initSchema`) ودالة تسجيل العمليات (`logAudit`).

### الجزء الأول: التجهيز والدالة المساعدة

```js
// سطور 1-9
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const defaultDataDir = path.resolve(__dirname, '../data');

let singletonDb = null;
```
- `pg`: درايفر Postgres.
- `defaultDataDir`: المجلد `server/data` اللي هيتحط فيه ملف SQLite المحلي (`maintenance.db`). المجلد ده مستبعد من Git (`.gitignore`) علشان بيانات الشركة ما تترفعش.
- `singletonDb`: نسخة واحدة من قاعدة البيانات لكل البرنامج (Singleton) علشان ما نفتحش اتصالات جديدة كل مرة.

```js
// سطور 11-14
function convertPlaceholders(sql) {
  let idx = 0;
  return sql.replace(/\?/g, () => `$${++idx}`);
}
```
- المشكلة: SQLite بيستخدم `?` كمكان للقيم في الاستعلام (`WHERE id = ?`)، بينما Postgres بيستخدم `$1, $2, ...`.
- الحل: كل الكود مكتوب بـ `?`، والدالة دي بتحوّل كل `?` بالترتيب لـ `$1` ثم `$2` ... قبل ما الاستعلام يروح لـ Postgres.
- مثال: `SELECT * FROM x WHERE a = ? AND b = ?` ← `SELECT * FROM x WHERE a = $1 AND b = $2`.
- ملاحظة: علشان كده الكود كله بيتجنب كتابة علامة `?` حرفيًا جوه نص SQL.
- **لماذا الـ placeholders أصلًا؟** بدل ما نلزق قيمة المستخدم جوه النص، بنبعتها منفصلة، وده بيمنع هجمات **SQL Injection** تمامًا.

### `PostgresAdapter`

```js
// سطور 16-26
class PostgresAdapter {
  constructor(connectionString) {
    this.dialect = 'postgres';
    this.pool = new pg.Pool({
      connectionString,
      ssl: connectionString.includes('localhost') || connectionString.includes('127.0.0.1')
        ? false
        : { rejectUnauthorized: false },
      max: 5,
    });
  }
```
- `this.dialect = 'postgres'`: علامة باقي الكود بيستخدمها لما يحتاج يكتب SQL مختلف حسب القاعدة (زي دوال التاريخ).
- `pg.Pool`: "حوض اتصالات"؛ بدل ما نفتح اتصال جديد لكل استعلام (بطيء)، بنحتفظ بعدد اتصالات جاهزة ونعيد استخدامها.
- `ssl`: لو القاعدة محلية (`localhost`) من غير تشفير، غير كده (Supabase) نستخدم SSL. `rejectUnauthorized: false` معناها نقبل شهادة Supabase من غير ما نتحقق من سلسلة الشهادات (شائع مع الـ Pooler).
- `max: 5`: أقصى 5 اتصالات متوازية لكل instance. رقم صغير مناسب للـ Serverless لأن كل instance على Vercel بيبقى عنده Pool خاص بيه، والـ Supabase Transaction Pooler (بورت `6543`) هو اللي بيوزّع الاتصالات الحقيقية.
- الـ 5 دي كمان هي اللي بتخلّي `Promise.all` (الاستعلامات المتوازية في التحليل) تستفيد فعلًا: كذا استعلام يروحوا في نفس الوقت على اتصالات مختلفة.

```js
// سطور 28-46
  async _query(client, sql, params = []) {
    const pgSql = convertPlaceholders(sql);
    return client.query(pgSql, params);
  }

  async all(sql, params = [], client = this.pool) {
    const res = await this._query(client, sql, params);
    return res.rows;
  }

  async get(sql, params = [], client = this.pool) {
    const res = await this._query(client, sql, params);
    return res.rows[0] ?? null;
  }

  async run(sql, params = [], client = this.pool) {
    const res = await this._query(client, sql, params);
    return { changes: res.rowCount ?? 0 };
  }
```
- `_query`: الدالة الداخلية الوحيدة اللي بتكلّم Postgres فعليًا؛ بتحوّل الـ `?` وتنفّذ.
- معامل `client = this.pool`: افتراضيًا ننفّذ على الـ Pool (أي اتصال فاضي). جوه الـ transaction بنمرر اتصال واحد محدد (شوف `transaction` تحت).
- `all`: يرجع **كل الصفوف** كمصفوفة.
- `get`: يرجع **أول صف** أو `null` لو مفيش (مفيد لـ "هات الماكينة رقم 5").
- `run`: لأوامر `UPDATE/DELETE` ويرجع `{ changes }` = عدد الصفوف اللي اتأثرت (علشان نعرف مثلًا إن السجل ما كانش موجود لو `changes = 0`).

```js
// سطور 48-53
  async insert(sql, params = [], client = this.pool) {
    const clean = sql.trim().replace(/;$/, '');
    const withReturn = /RETURNING\s+/i.test(clean) ? clean : `${clean} RETURNING id`;
    const res = await this._query(client, withReturn, params);
    return { lastInsertRowid: res.rows[0]?.id ?? null };
  }
```
- بعد الإدخال محتاجين نعرف `id` الصف الجديد. SQLite بيدّيه تلقائيًا (`lastInsertRowid`)، Postgres لازم تطلبه بـ `RETURNING id`.
- السطر الأول يشيل المسافات و`;` من آخر الاستعلام.
- السطر التاني: لو الاستعلام مش فيه `RETURNING` نضيف ` RETURNING id`.
- بنرجع نفس شكل SQLite: `{ lastInsertRowid }` علشان الكود اللي فوق يبقى واحد.

```js
// سطور 55-64
  async insertIgnore(sql, params = [], client = this.pool) {
    const clean = sql.trim().replace(/;$/, '');
    const pgSql = /ON\s+CONFLICT/i.test(clean) ? clean : `${clean} ON CONFLICT DO NOTHING`;
    const res = await this._query(client, pgSql, params);
    return { changes: res.rowCount ?? 0 };
  }

  async exec(sql, client = this.pool) {
    await client.query(sql);
  }
```
- `insertIgnore`: "أدخل الصف، ولو موجود قبل كده (تعارض في مفتاح فريد) تجاهل من غير خطأ". في Postgres الصيغة `ON CONFLICT DO NOTHING`. بيرجع `changes` (1 لو اتضاف، 0 لو كان موجود).
- `exec`: ينفّذ نص SQL خام **من غير** معاملات ومن غير تحويل `?`؛ بيُستخدم لإنشاء الجداول، وبيسمح بإرسال **أكتر من أمر في رسالة واحدة** (مهم للتحسين اللي هنشوفه في `initSchema`).

```js
// سطور 66-89
  async transaction(fn) {
    const client = await this.pool.connect();
    const tx = {
      dialect: 'postgres',
      all: (s, p) => this.all(s, p, client),
      get: (s, p) => this.get(s, p, client),
      run: (s, p) => this.run(s, p, client),
      insert: (s, p) => this.insert(s, p, client),
      insertIgnore: (s, p) => this.insertIgnore(s, p, client),
      exec: (s) => this.exec(s, client),
    };
    try {
      await client.query('BEGIN');
      const result = await fn(tx);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }
}
```
- **الـ Transaction** = مجموعة عمليات يا تتنفّذ كلها يا ولا واحدة (الكل أو لا شيء). بنستخدمها مثلًا في استيراد Excel: لو الصف رقم 200 فشل، ما نسيبش 199 صف متضافين ونص البيانات بايظة.
- `this.pool.connect()`: ناخد **اتصال واحد محدد** من الـ Pool، لأن الـ transaction في Postgres مربوطة بالاتصال؛ لو كل استعلام راح على اتصال مختلف ما ينفعش.
- `tx`: كائن بنفس واجهة الـ adapter (`all/get/run/...`) بس كل دواله مربوطة بالاتصال ده. فالكود اللي جوه `fn(tx)` بيكتب نفس الكود العادي.
- `BEGIN` ← ننفّذ `fn(tx)` ← `COMMIT` (اعتماد كل التغييرات).
- لو حصل أي خطأ: `ROLLBACK` (إلغاء كل التغييرات) ونرمي الخطأ تاني علشان يوصل للمعالج الموحّد.
- `finally { client.release() }`: في كل الأحوال نرجّع الاتصال للـ Pool، وإلا الاتصالات تخلص والسيستم يهنّج.

### `SqliteAdapter`

```js
// سطور 91-123
class SqliteAdapter {
  constructor(sqliteDb) {
    this.dialect = 'sqlite';
    this.raw = sqliteDb;
  }
  async all(sql, params = []) { return this.raw.prepare(sql).all(...params); }
  async get(sql, params = []) { return this.raw.prepare(sql).get(...params) ?? null; }
  async run(sql, params = []) {
    const info = this.raw.prepare(sql).run(...params);
    return { changes: info.changes ?? 0 };
  }
  async insert(sql, params = []) {
    const info = this.raw.prepare(sql).run(...params);
    return { lastInsertRowid: Number(info.lastInsertRowid) };
  }
  async insertIgnore(sql, params = []) {
    const s = sql.replace(/^(\s*INSERT)\s+INTO/i, '$1 OR IGNORE INTO');
    const info = this.raw.prepare(s).run(...params);
    return { changes: info.changes ?? 0 };
  }
  async exec(sql) { this.raw.exec(sql); }
```
- نفس الواجهة بالظبط، بس فوق `node:sqlite` (`DatabaseSync`) المدمج في Node (مفيش مكتبة خارجية).
- `DatabaseSync` **متزامن** (synchronous)، لكن الدوال معلّمة `async` علشان ترجع Promise زي Postgres، فالكود اللي فوق يستخدم `await` في الحالتين.
- `prepare(sql)`: يجهّز الاستعلام، و `.all(...params)` يمرر القيم مكان `?` بالترتيب.
- `insert`: SQLite بيدّي `lastInsertRowid` تلقائيًا (أحيانًا `BigInt` فبنحوّله `Number`).
- `insertIgnore`: صيغة SQLite هي `INSERT OR IGNORE INTO`، فالـ Regex بيحوّل `INSERT INTO` لـ `INSERT OR IGNORE INTO`. (لاحظ: نفس الهدف بصيغتين مختلفتين، وده بالظبط سبب وجود الـ adapter).

```js
// سطور 125-136
  async transaction(fn) {
    this.raw.exec('BEGIN');
    try {
      const result = await fn(this);
      this.raw.exec('COMMIT');
      return result;
    } catch (err) {
      this.raw.exec('ROLLBACK');
      throw err;
    }
  }
}
```
- نفس فكرة Postgres، بس SQLite عنده اتصال واحد أصلًا، فبنمرر `this` نفسه كـ `tx`.

### `getDb` — اختيار قاعدة البيانات

```js
// سطور 138-162
export async function getDb(customPath) {
  if (singletonDb && !customPath) return singletonDb;

  let adapter;
  if (!customPath && process.env.DATABASE_URL) {
    adapter = new PostgresAdapter(process.env.DATABASE_URL);
  } else {
    const { DatabaseSync } = await import('node:sqlite');
    const dbPath = customPath || process.env.DB_PATH || path.join(defaultDataDir, 'maintenance.db');
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    const raw = new DatabaseSync(dbPath);
    raw.exec('PRAGMA journal_mode = WAL;');
    raw.exec('PRAGMA foreign_keys = ON;');
    adapter = new SqliteAdapter(raw);
  }

  await initSchema(adapter);

  if (!customPath) {
    singletonDb = adapter;
  }
  return adapter;
}
```
- سطر 139: لو عندنا نسخة جاهزة ومحدش طالب مسار مخصص، رجّعها فورًا.
- سطر 142: **القاعدة الذهبية:** لو متغير البيئة `DATABASE_URL` موجود (زي على Vercel) ← Postgres. غير كده ← SQLite.
- `await import('node:sqlite')`: استيراد ديناميكي؛ بنحمّل SQLite **فقط** لو محتاجينه (على Vercel مش هيتحمّل خالص).
- مسار الملف بالأولوية: المسار المخصص (الاختبارات) ← متغير `DB_PATH` ← الافتراضي `server/data/maintenance.db`.
- `mkdirSync(..., { recursive: true })`: ينشئ المجلد لو مش موجود. (`:memory:` قاعدة في الرام مش محتاجة مجلد).
- `PRAGMA journal_mode = WAL`: وضع كتابة بيسمح بالقراءة أثناء الكتابة وأسرع وأأمن ضد انقطاع الكهرباء.
- `PRAGMA foreign_keys = ON`: SQLite افتراضيًا **مش** بيفرض العلاقات بين الجداول؛ السطر ده بيفعّلها (فما ينفعش تحط عطل على ماكينة مش موجودة).
- `initSchema`: ينشئ الجداول لو مش موجودة.
- النسخة بتتحفظ كـ Singleton بس لو مش مسار مخصص (علشان كل اختبار ياخد قاعدة نظيفة خاصة بيه).

### `initSchema` — إنشاء الجداول

الدالة فيها فرعين: Postgres (سطور 165-321) و SQLite (سطور 322-478). **الجداول متطابقة في المعنى**، والفرق في الأنواع فقط. هنشرح نسخة Postgres بالتفصيل وبعدين الفروقات.

#### جداول القوائم المرجعية (سطور 167-189)
```sql
CREATE TABLE IF NOT EXISTS plants (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
```
- `CREATE TABLE IF NOT EXISTS`: ينشئ الجدول بس لو مش موجود، فتشغيل الكود ده كل مرة آمن (idempotent) وما بيمسحش بيانات.
- `id SERIAL PRIMARY KEY`: رقم تلقائي متزايد (1، 2، 3...) ومفتاح أساسي.
- `name TEXT NOT NULL UNIQUE`: اسم المصنع مطلوب ومينفعش يتكرر.
- `is_active INTEGER DEFAULT 1`: **الحذف الناعم (Soft Delete)**. 1 = نشط، 0 = موقوف. ما بنمسحش الصف أبدًا علشان الأعطال القديمة المربوطة بيه تفضل سليمة والتحليل التاريخي ما يتأثرش.
- `created_at / updated_at`: وقت الإنشاء وآخر تعديل.
- `departments` و `machine_types` **نفس التركيب بالظبط**.

#### `machines` (سطور 191-204)
- `name UNIQUE`: اسم الماكينة فريد (لأنه جزء من المفتاح الفريد للعطل).
- `machine_number`: رقم الماكينة (اختياري).
- `plant_id`, `department_id`, `machine_type_id` مع `REFERENCES ... ON DELETE RESTRICT`: كل ماكينة مربوطة بمصنع وقسم ونوع، و `RESTRICT` يمنع مسح مصنع عليه ماكينات (حماية إضافية مع الحذف الناعم).
- `deactivated_at`: إمتى اتوقفت الماكينة.
- `idx_machines_active_name`: فهرس (index) على `(is_active, name)` لتسريع قوائم "الماكينات النشطة مرتبة بالاسم".

#### `technicians` (سطور 206-217)
- زي الماكينات + `party_type` بقيد `CHECK` على 3 قيم: `person` (فني فرد)، `department` (قسم كامل)، `external_company` (شركة خارجية). لأن في الشيت الأصلي عمود "الفني" ساعات بيبقى اسم قسم أو شركة.

#### `breakdowns` — أهم جدول (سطور 219-244)
| العمود | المعنى |
|---|---|
| `legacy_serial` | رقم المسلسل الأصلي من شيت Excel (لو مستورد). |
| `machine_id`, `plant_id`, `department_id`, `machine_type_id` | كلها `NOT NULL`. لاحظ إننا بنخزن المصنع/القسم/النوع **في العطل نفسه** (نسخة وقت التسجيل)، مش بس من خلال الماكينة. ليه؟ لو الماكينة اتنقلت لمصنع تاني بعدين، الأعطال القديمة تفضل محسوبة على المصنع اللي كانت فيه وقتها. وكمان بيسرّع التجميع في التحليل. |
| `machine_name`, `machine_number` | نسخة نصية من اسم الماكينة وقت التسجيل (Snapshot). |
| `technician_id` | الفني. |
| `breakdown_date TEXT` | تاريخ العطل بصيغة `YYYY-MM-DD` = **تاريخ البداية** (قاعدة `breakdown_date = DATE(start_at)`). مخزّن نص علشان المقارنات والفلترة تبقى بسيطة وموحدة على القاعدتين. |
| `start_at`, `end_at` | وقت البداية والنهاية (نص ISO). |
| `duration_minutes` | المدة بالدقايق، `CHECK >= 0`. |
| `description` | وصف العطل (مطلوب). |
| `solution` | الحل (اختياري؛ لو فاضي العطل بيظهر "Pending solution"). |
| `production_effect` | 0/1: هل أثّر على الإنتاج؟ |
| `production_effect_minutes` | دقايق التأثير على الإنتاج (مطلوبة فقط لو `production_effect = 1`). |
| `unique_key` | المفتاح الموحّد `machine | description` بعد التطبيع؛ أساس اكتشاف الأعطال المتكررة. |
| `status` | `active` أو `removed` (حذف ناعم للأعطال). |
| `removed_at`, `removed_reason` | إمتى وليه اتشال. |
| `source` | `app` (اتدخل من السيستم) أو `excel_import` (مستورد). |

لاحظ إن **التصنيف (Minor/Major) مش متخزن** في الجدول! بيتحسب وقت القراءة من `duration_minutes` والإعدادات الحالية. كده لو غيّرت الحد من 300 لـ 240، كل التحليل يتحدث فورًا من غير ما نعدّل ولا صف.

#### فهارس الأعطال (سطور 246-253)
```sql
CREATE INDEX IF NOT EXISTS idx_breakdowns_date ON breakdowns(breakdown_date);
CREATE INDEX IF NOT EXISTS idx_breakdowns_unique_key ON breakdowns(unique_key);
CREATE INDEX IF NOT EXISTS idx_breakdowns_status_date ON breakdowns(status, breakdown_date);
CREATE INDEX IF NOT EXISTS idx_breakdowns_plant_date ON breakdowns(plant_id, breakdown_date);
...
```
- الفهرس زي فهرس الكتاب: بدل ما القاعدة تقرا كل الصفوف، تروح للصفوف المطلوبة على طول.
- `breakdown_date`: لفلترة الفترات (شهر/سنة).
- `unique_key`: لاكتشاف التكرار بسرعة.
- `(status, breakdown_date)`: أشهر فلتر في التحليل: "الأعطال النشطة في الفترة دي".
- الباقي `(plant_id|machine_type_id|machine_id|technician_id|department_id, breakdown_date)`: لتسريع التجميع حسب كل بُعد في التحليل والمقارنة.

#### `days_off_monthly` (سطور 255-266)
- `plant_id` اختياري (`NULL` = إجازة عامة لكل المصانع، وده المستخدم حاليًا).
- `year`, `month` (`CHECK month BETWEEN 1 AND 12`).
- `days_off DOUBLE PRECISION CHECK >= 0`: عدد أيام الإجازة في الشهر (ممكن كسور زي 1.5 يوم).
- الفهرس الفريد `idx_days_off_unique ON (COALESCE(plant_id, -1), year, month)`: يمنع إن يبقى فيه سطرين لنفس الشهر. `COALESCE(plant_id, -1)` حيلة لأن `NULL` في SQL مش بيساوي `NULL`، فبنحوّله `-1` علشان القيد الفريد يشتغل على الإجازات العامة كمان.

#### `duplicate_notes` (سطور 268-272)
- مفتاحه `unique_key` نفسه: لكل عطل متكرر ملاحظة واحدة "السبب الجذري وخطة العمل" (`root_cause_action_plan`).

#### `settings` (سطور 274-278)
- جدول مفتاح/قيمة (`key`, `value`) لإعدادات الحساب (الحد، قاعدة الحد، ساعات اليوم).

#### `users` (سطور 280-291)
- `username UNIQUE`, `display_name`, `password_hash` (الهاش مش كلمة السر نفسها)، `role` مقيد بـ `admin` أو `engineer`، `is_active` (إيقاف الحساب بدل مسحه)، `last_login_at` و `login_count` لمتابعة النشاط.

#### `audit_log` (سطور 293-304)
- سجل كل العمليات المهمة: `entity` (نوع الكيان: `breakdown`, `machine`, `auth`...)، `entity_id`، `action` (`create`, `update`, `remove`, `login`...)، مين عملها (`actor_username`)، من أنهي IP ومتصفح، والقيم القديمة والجديدة كـ JSON نصي (`old_values`, `new_values`)، ووقت التغيير.

#### ⚡ ترحيلات Postgres في رسالة واحدة (سطور 307-321)
```js
    // Safe idempotent column migrations + default settings, sent in ONE round-trip
    // (fewer network calls = faster cold start on Vercel)
    await db.exec(`
      ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMP;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS login_count INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS actor_username TEXT;
      ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS ip_address TEXT;
      ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS user_agent TEXT;
      INSERT INTO settings (key, value) VALUES
        ('classification_threshold_minutes', '300'),
        ('classification_boundary_rule', 'minor'),
        ('hours_per_day', '24')
      ON CONFLICT DO NOTHING;
    `);
    return;
```
- **تحسين أداء حديث:** كل `CREATE TABLE` اتبعتوا في `exec` واحد، والترحيلات + الإعدادات الافتراضية في `exec` تاني. يعني **رحلتين بس** لقاعدة البيانات بدل ~20 رحلة (أمر لكل جدول + أمر لكل عمود + أمر لكل إعداد). ده بيقلل زمن الـ cold start على Vercel.
- `ADD COLUMN IF NOT EXISTS`: يضيف الأعمدة اللي اتضافت في نسخ لاحقة من السيستم لقاعدة قديمة، ولو موجودة ما يعملش حاجة (آمن).
- الإعدادات الافتراضية:
  - `classification_threshold_minutes = 300`: حد التصنيف.
  - `classification_boundary_rule = minor`: العطل اللي مدته **بالظبط** 300 يتحسب Minor.
  - `hours_per_day = 24`: ساعات التشغيل في اليوم (لحساب الدقايق المتاحة).
  - `ON CONFLICT DO NOTHING`: لو المستخدم غيّرها قبل كده، ما نرجّعهاش للافتراضي.
- `return`: نخرج علشان ما ننفّذش فرع SQLite.

#### فرع SQLite (سطور 322-478) — الفروقات فقط
- `INTEGER PRIMARY KEY AUTOINCREMENT` بدل `SERIAL PRIMARY KEY`.
- `TEXT` بدل `TIMESTAMP` للتواريخ (SQLite مفيهوش نوع تاريخ حقيقي).
- `REAL` بدل `DOUBLE PRECISION` في `days_off`.
- نفس الجداول والفهارس والقيود حرفيًا غير كده.
- الترحيلات (سطور 464-477): SQLite **مش بيدعم** `ADD COLUMN IF NOT EXISTS`، فبنجرّب كل `ALTER TABLE` لوحده جوه `try/catch`؛ لو العمود موجود هيرمي خطأ فنتجاهله.

```js
// سطور 480-489 (SQLite فقط عمليًا، لأن Postgres عمل return فوق)
  const defaults = [
    ['classification_threshold_minutes', '300'],
    ['classification_boundary_rule', 'minor'],
    ['hours_per_day', '24'],
  ];
  for (const [key, value] of defaults) {
    await db.insertIgnore(`INSERT INTO settings (key, value) VALUES (?, ?)`, [key, value]);
  }
```
- نفس الإعدادات الافتراضية بس بـ `insertIgnore` واحدة واحدة (محليًا الرحلات مجانية لأن SQLite ملف على نفس الجهاز).

### `logAudit` — سجل العمليات

```js
// سطور 491-506
export async function logAudit(db, entity, entityId, action, oldValues = null, newValues = null, meta = {}) {
  await db.run(
    `INSERT INTO audit_log (entity, entity_id, action, actor_username, ip_address, user_agent, old_values, new_values)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      entity,
      entityId ?? null,
      action,
      meta.actor_username ?? null,
      meta.ip_address ?? null,
      meta.user_agent ?? null,
      oldValues ? JSON.stringify(oldValues) : null,
      newValues ? JSON.stringify(newValues) : null,
    ]
  );
}
```
- دالة واحدة بتنادَى من كل الـ routes بعد أي عملية مهمة (إضافة/تعديل/حذف ناعم/استيراد/دخول).
- `meta`: معلومات الفاعل (اسم المستخدم، IP، المتصفح) وبتيجي من دالة `auditMeta(req)` في `auth.js`.
- القيم القديمة والجديدة بتتحول JSON نصي، فتقدر بعدين تعرف بالظبط "مين غيّر إيه، من إيه لإيه، وإمتى".
- `?? null`: لو القيمة مش موجودة نخزن `NULL` بدل `undefined` (اللي القاعدة مش بتفهمه).

---

## `server/src/auth.js`

**دوره:** كل حاجة ليها علاقة بالأمان: تشفير كلمات السر (`scrypt`)، إصدار والتحقق من التوكن (HMAC-SHA256 بصيغة شبه JWT)، إنشاء المستخدمين الافتراضيين، الـ middleware اللي بيحمي الـ API (`requireAuth`) واللي بيقصر بعض العمليات على الأدمن (`requireAdmin`)، وراوتر `/api/auth` (دخول، بياناتي، تغيير كلمة السر، إدارة المستخدمين، سجل النشاط).

> **فكرة "Stateless Token":** السيرفر ما بيحفظش "جلسات" في قاعدة البيانات. بعد الدخول بيدّي المستخدم "تذكرة" موقّعة بمفتاح سري. في كل طلب بعد كده السيرفر بيتحقق من التوقيع رياضيًا بس. ده مناسب جدًا لـ Vercel لأن كل طلب ممكن يروح لـ instance مختلف ومفيش ذاكرة مشتركة.

```js
// سطور 1-10
import crypto from 'node:crypto';
import { Router } from 'express';
import { logAudit } from './db.js';
import { ApiError } from './rules.js';

const TOKEN_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

function getSecret() {
  return process.env.AUTH_SECRET || process.env.DATABASE_URL || '<قيمة افتراضية للتطوير>';
}
```
- `crypto`: مكتبة التشفير المدمجة في Node (مفيش مكتبات خارجية زي `bcrypt` أو `jsonwebtoken`).
- `TOKEN_TTL_SECONDS`: صلاحية التوكن **7 أيام** (60 ثانية × 60 × 24 × 7). بعدها المستخدم لازم يدخل تاني.
- `getSecret()`: المفتاح السري اللي بيتوقّع بيه التوكن، بالأولوية:
  1. متغير البيئة `AUTH_SECRET` (الأفضل).
  2. لو مش موجود، `DATABASE_URL` (نص طويل وسري أصلًا على Vercel، فبيشتغل كمفتاح).
  3. لو مفيش ولا ده ولا ده (تشغيل محلي)، فيه **قيمة افتراضية مكتوبة في الكود للتطوير فقط ويُفضّل تعيين `AUTH_SECRET` بدلها**.
- لو المفتاح اتغيّر، كل التوكنات القديمة بتبطل فورًا (كل المستخدمين يخرجوا).

### تشفير كلمات السر بـ `scrypt`

```js
// سطور 12-16
export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}
```
- **ما بنخزنش كلمة السر نفسها أبدًا.** بنخزن "بصمة" (hash) منها.
- `salt`: 16 بايت عشوائية مختلفة لكل مستخدم. فايدتها: لو اتنين عندهم نفس كلمة السر، البصمة هتطلع مختلفة، ومستحيل استخدام جداول بصمات جاهزة (rainbow tables).
- `scryptSync(password, salt, 64)`: خوارزمية `scrypt` مصممة عمدًا تكون **بطيئة ومستهلكة للذاكرة**، فمحاولة تخمين ملايين كلمات السر تبقى مكلفة جدًا على المهاجم. الناتج 64 بايت.
- النتيجة بتتخزن بالشكل `salt:hash` (بالـ hex) في عمود `password_hash`.

```js
// سطور 18-25
export function verifyPassword(password, storedHash) {
  const [salt, keyHex] = String(storedHash || '').split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(String(password), salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}
```
- بنفصل الـ `salt` عن البصمة المحفوظة.
- لو الشكل بايظ نرجع `false`.
- بنحسب بصمة كلمة السر المكتوبة **بنفس الـ salt**؛ لو طلعت نفس البصمة يبقى كلمة السر صح.
- `timingSafeEqual`: مقارنة بتاخد **نفس الوقت** سواء الاختلاف في أول حرف أو آخر حرف. المقارنة العادية (`===`) بتقف عند أول اختلاف، وده ممكن يسرّب معلومات للمهاجم بقياس الوقت (timing attack).
- شرط الطول قبلها لأن `timingSafeEqual` بترمي خطأ لو الطولين مختلفين.

### التوكن (HMAC-SHA256)

```js
// سطور 27-42
export function signToken(user) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const payload = Buffer.from(
    JSON.stringify({
      sub: user.id,
      username: user.username,
      display_name: user.display_name,
      role: user.role,
      iat: now,
      exp: now + TOKEN_TTL_SECONDS,
    })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', getSecret()).update(`${header}.${payload}`).digest('base64url');
  return `${header}.${payload}.${sig}`;
}
```
- التوكن 3 أجزاء مفصولة بنقطة: `header.payload.signature` (نفس شكل JWT القياسي).
- `header`: بيقول إن الخوارزمية `HS256`. متحول `base64url` (ترميز آمن للاستخدام في الروابط).
- `payload`: البيانات: `sub` (رقم المستخدم)، اسم المستخدم، الاسم الظاهر، **الدور** (`admin`/`engineer`)، `iat` (وقت الإصدار)، `exp` (وقت الانتهاء = الآن + 7 أيام). الأوقات بالثواني.
- `sig`: التوقيع = `HMAC-SHA256(header.payload, السر)`. ده بيضمن إن **محدش يقدر يعدّل التوكن** (مثلًا يغيّر `role` من `engineer` لـ `admin`)، لأن أي تعديل هيبوّظ التوقيع، ومحدش يقدر يعمل توقيع جديد من غير السر.
- ملاحظة: الـ payload **مش مشفّر** (أي حد يقدر يقراه)، هو بس **موقّع**. علشان كده مفيش فيه أي بيانات حساسة.

```js
// سطور 44-61
export function verifyToken(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, payload, sig] = parts;
  const expected = crypto.createHmac('sha256', getSecret()).update(`${header}.${payload}`).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;

  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data.exp || data.exp < Math.floor(Date.now() / 1000)) return null;
    return data;
  } catch {
    return null;
  }
}
```
- لو مفيش توكن أو مش نص أو مش 3 أجزاء ← `null` (غير صالح).
- بنعيد حساب التوقيع المتوقع من `header.payload` بالسر، ونقارنه بالتوقيع اللي جاي بمقارنة آمنة زمنيًا.
- لو التوقيع صح: نفك الـ payload، ونتأكد إنه **ما انتهاش** (`exp` أكبر من الوقت الحالي).
- أي خطأ في فك JSON ← `null`.
- بترجع البيانات (`sub`, `role`, ...) لو كل حاجة سليمة.

### المستخدمين الافتراضيين

```js
// سطور 63-78
export async function seedDefaultUsers(db) {
  const row = await db.get('SELECT COUNT(*) AS c FROM users');
  if (Number(row?.c ?? 0) > 0) return;

  const adminPass = process.env.ADMIN_PASSWORD || <كلمة سر افتراضية>;
  const engPass = process.env.ENGINEER_PASSWORD || <كلمة سر افتراضية>;

  await db.insertIgnore(`INSERT INTO users (...) VALUES (?, ?, ?, ?, 1)`,
    ['osama', 'Eng.Osama Nabih', hashPassword(adminPass), 'admin']);
  await db.insertIgnore(`INSERT INTO users (...) VALUES (?, ?, ?, ?, 1)`,
    ['engineer', 'مهندس الصيانة', hashPassword(engPass), 'engineer']);
}
```
- بتشتغل مع كل تشغيل للسيرفر، بس **لو جدول المستخدمين فاضي فقط**. يعني بعد أول مرة ما بتعملش أي حاجة (ومش بتعيد كلمات السر اللي غيّرتها).
- `Number(row?.c ?? 0)`: Postgres بيرجع `COUNT` كنص، فبنحوّله رقم.
- كلمات السر بتتاخد من متغيرات البيئة `ADMIN_PASSWORD` و `ENGINEER_PASSWORD`. **لو مش موجودة فيه كلمة سر افتراضية موجودة في الكود ويُفضّل تغييرها عبر متغير البيئة** (أو من شاشة Settings → Password بعد الدخول).
- بيعمل حسابين:
  - `osama` بدور `admin` (المطوّر/المدير: صلاحيات كاملة).
  - `engineer` بدور `engineer` (مهندس الصيانة: كل التشغيل ماعدا الاستيراد والتصدير وإدارة المستخدمين).
- كلمات السر بتتخزن مُهشّمة بـ `hashPassword`.

### حماية الـ API

```js
// سطور 80-97
export function requireAuth(req, _res, next) {
  const authHeader = req.headers.authorization || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
  const queryToken = req.query?.token ? String(req.query.token) : null;
  const token = bearer || queryToken;

  const decoded = verifyToken(token);
  if (!decoded) {
    return next(new ApiError(401, 'UNAUTHORIZED', 'Authentication required. Please sign in.'));
  }
  req.user = { id: decoded.sub, username: decoded.username, display_name: decoded.display_name, role: decoded.role };
  next();
}
```
- Middleware بيشتغل قبل كل endpoint محمي.
- بيدوّر على التوكن في مكانين:
  1. الهيدر `Authorization: Bearer <token>` (الطريقة العادية لكل طلبات الواجهة).
  2. أو في الرابط `?token=...`. ده موجود علشان **تحميل ملف Excel**: لما الواجهة تفتح رابط التحميل مباشرة في المتصفح، المتصفح مش بيبعت الهيدر، فالتوكن بيتبعت في الرابط.
- لو التوكن غير صالح أو منتهي ← خطأ `401` (الواجهة لما تشوفه بترجّع المستخدم لصفحة الدخول).
- لو صالح ← بيحط بيانات المستخدم في `req.user` علشان أي route بعد كده يعرف مين اللي بيطلب ودوره إيه.

```js
// سطور 99-106
export function requireAdmin(req, _res, next) {
  if (!req.user || req.user.role !== 'admin') {
    return next(new ApiError(403, 'FORBIDDEN', 'This action is restricted to the Developer/Admin account.'));
  }
  next();
}
```
- بيتحط **بعد** `requireAuth` على العمليات الخاصة بالأدمن بس (استيراد Excel، تصدير Excel، إدارة المستخدمين وسجل النشاط).
- لو الدور مش `admin` ← `403 Forbidden` ("أنت معروف بس مش مسموح لك").
- **مهم:** إخفاء الزرار في الواجهة لوحده مش أمان؛ الحماية الحقيقية هنا في السيرفر، فحتى لو حد بعت الطلب يدويًا هيترفض.

```js
// سطور 108-117
function extractMeta(req, usernameOverride) {
  const fwd = req.headers['x-forwarded-for'];
  const ip = typeof fwd === 'string' ? fwd.split(',')[0].trim() : req.socket?.remoteAddress || null;
  const ua = String(req.headers['user-agent'] || '').slice(0, 180) || null;
  return { actor_username: usernameOverride || req.user?.username || null, ip_address: ip, user_agent: ua };
}
```
- بتجمع بيانات "مين عمل العملية" لسجل النشاط:
  - **IP:** على Vercel الطلب بيعدي على proxy، فالـ IP الحقيقي بيبقى في هيدر `x-forwarded-for` (أول عنوان في القائمة هو العميل). محليًا بناخده من الـ socket.
  - **User-Agent:** نوع المتصفح/الجهاز، مقصوص لـ 180 حرف علشان ما نخزنش نصوص طويلة.
  - **اسم المستخدم:** في حالة الدخول لسه مفيش `req.user` فبنمرره يدويًا (`usernameOverride`).

### راوتر `/api/auth`

```js
// سطور 119-157  — POST /api/auth/login
  router.post('/login', async (req, res, next) => {
    try {
      const username = String(req.body?.username ?? '').trim().toLowerCase();
      const password = String(req.body?.password ?? '');
      if (!username || !password) {
        throw new ApiError(422, 'VALIDATION_FAILED', 'Username and password are required.');
      }
      const user = await db.get('SELECT * FROM users WHERE LOWER(username) = ?', [username]);
      if (!user || !verifyPassword(password, user.password_hash)) {
        throw new ApiError(401, 'INVALID_CREDENTIALS', 'Invalid username or password.');
      }
      if (!user.is_active) {
        throw new ApiError(403, 'ACCOUNT_DISABLED', 'This account has been deactivated.');
      }
      await db.run(`UPDATE users SET last_login_at = CURRENT_TIMESTAMP, login_count = COALESCE(login_count, 0) + 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [user.id]);
      await logAudit(db, 'auth', user.id, 'login', null, { username: user.username, role: user.role }, extractMeta(req, user.username));
      const token = signToken(user);
      res.json({ token, user: { id, username, display_name, role } });
    } catch (err) { next(err); }
  });
```
- اسم المستخدم بيتعمله `trim` و `toLowerCase` ← الدخول **مش حساس لحالة الحروف** (`Osama` = `osama`).
- لو حقل فاضي ← `422`.
- بندوّر على المستخدم بـ `LOWER(username)`.
- **نفس الرسالة** لو المستخدم مش موجود أو كلمة السر غلط ("Invalid username or password") علشان المهاجم ما يعرفش أنهي أسماء مستخدمين موجودة.
- لو الحساب موقوف (`is_active = 0`) ← `403 ACCOUNT_DISABLED`.
- لو نجح: نحدّث `last_login_at` ونزوّد `login_count` بواحد (`COALESCE` علشان لو القيمة `NULL` في قاعدة قديمة)، ونسجّل عملية `login` في `audit_log` بالـ IP والمتصفح.
- نرجّع التوكن + بيانات المستخدم الأساسية (من غير الهاش طبعًا). الواجهة بتحفظ التوكن وتبعته في كل طلب.

```js
// سطور 159-171  — GET /api/auth/me
```
- محمي بـ `requireAuth`. الواجهة بتناديه لما الصفحة تفتح علشان تتأكد إن الجلسة لسه صالحة.
- بيجيب المستخدم **من قاعدة البيانات** (مش من التوكن بس)؛ لو الأدمن أوقف الحساب بعد ما أخد توكن، `me` هيرجع `401 Session invalid` والمستخدم يخرج.

```js
// سطور 173-195  — POST /api/auth/change-password
```
- محمي. بياخد `current_password` و `new_password`.
- كلمة السر الجديدة لازم ≥ 6 حروف وإلا `422` مع `field: 'new_password'` (الواجهة تلوّن الحقل).
- بيتأكد إن كلمة السر الحالية صحيحة (علشان لو حد لقى الجهاز مفتوح ما يقدرش يغيّرها).
- بيخزن هاش جديد (بـ salt جديد) ويسجّل `change_password` في سجل النشاط.

```js
// سطور 197-209  — GET /api/auth/users  (أدمن فقط)
```
- `requireAuth, requireAdmin`.
- يرجّع قائمة المستخدمين **من غير** `password_hash`، مع آخر دخول وعدد مرات الدخول.
- `.map(...)`: تحويل `is_active` من 0/1 لـ `true/false` و `login_count` لرقم (لأن Postgres وSQLite بيرجعوا أنواع مختلفة، فبنوحّدها للواجهة).

```js
// سطور 211-223  — GET /api/auth/activity  (أدمن فقط)
```
- آخر **50** عملية من `audit_log` (`ORDER BY id DESC LIMIT 50`): مين عمل إيه، على أنهي كيان، من أنهي IP، وإمتى. ده اللي بيظهر في تبويب "Users & Login Activity".

```js
// سطور 225-259  — POST /api/auth/users  (أدمن فقط: إنشاء حساب)
```
- `username` بيتحول lowercase، ولازم ≥ 3 حروف.
- `display_name` مطلوب.
- `password` ≥ 6 حروف.
- `role`: لو المبعوث `admin` يبقى `admin`، **أي قيمة تانية تبقى `engineer`** (قيمة آمنة افتراضيًا).
- بيتأكد إن اسم المستخدم مش موجود قبل كده.
- يدخل المستخدم بهاش كلمة السر، يرجّع بياناته بكود `201 Created`، ويسجّل `create` في سجل النشاط.
- ده **الطريق الوحيد** لإنشاء حسابات: مفيش تسجيل عام.

```js
// سطور 261-276  — POST /api/auth/users/:id/toggle  (أدمن فقط: إيقاف/تفعيل)
```
- الأدمن **ما يقدرش يوقف حسابه هو** (علشان ما يقفلش على نفسه بره السيستم).
- لو المستخدم مش موجود ← `404`.
- يقلب `is_active` (1←0 أو 0←1). الحساب الموقوف ما يقدرش يدخل، و`/me` بيطرده لو كان داخل.

---

## `server/src/rules.js`

**دوره:** "دماغ" قواعد العمل. كل الحسابات اللي جاية من شيت Excel الأصلي متجمعة هنا في دوال صغيرة ونقية (pure functions) سهلة الاختبار: نوع الخطأ الموحد، تطبيع النص العربي، المفتاح الفريد، قراءة الإعدادات، حساب المدة، استخراج التاريخ، التصنيف Minor/Major، أيام الشهر، فترة "حتى تاريخه"، والدقايق المتاحة.

### `ApiError`

```js
// سطور 1-8
export class ApiError extends Error {
  constructor(status, code, message, field = null) {
    super(message);
    this.status = status;
    this.code = code;
    this.field = field;
  }
}
```
- نوع خطأ مخصص بيورث من `Error` ويضيف:
  - `status`: كود HTTP (`400`, `401`, `403`, `404`, `409`, `422`).
  - `code`: كود ثابت مفهوم للبرمجة (زي `END_BEFORE_START`, `VALIDATION_FAILED`, `NOT_FOUND`) والواجهة بتترجمه لرسالة عربي/إنجليزي.
  - `field`: اسم الحقل الغلط (اختياري).
- أي route بيعمل `throw new ApiError(...)` والمعالج الموحّد في `index.js` بيحوّله لـ JSON.

### تطبيع النص العربي والمفتاح الفريد

```js
// سطور 10-19
export function normalizeArabic(text) {
  if (!text) return '';
  return String(text)
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .toLowerCase();
}
```
**المشكلة اللي بتحلها:** نفس العطل ممكن يتكتب بأشكال مختلفة: "تسريب **ز**يت بالمضخة" و "تسريب زيت بالمضخ**ه**" و "  تسريب   زيت ..." — للإنسان هي نفس الجملة، بس للكمبيوتر نصوص مختلفة، فالتكرار ما كانش هيتكشف.

سطر بسطر:
1. لو النص فاضي ← نص فاضي.
2. `trim()`: يشيل المسافات من الأول والآخر.
3. `replace(/\s+/g, ' ')`: أي مجموعة مسافات/Tabs/سطور جديدة تبقى مسافة واحدة.
4. `[أإآ]` ← `ا`: توحيد كل أشكال الألف.
5. `ة` ← `ه`: التاء المربوطة تبقى هاء.
6. `ى` ← `ي`: الألف المقصورة تبقى ياء.
7. `toLowerCase()`: للنصوص الإنجليزية (`Pump` = `pump`).

> **مهم:** النص الأصلي بيتخزن **زي ما المستخدم كتبه بالظبط** في `description` و `machine_name`. التطبيع بيُستخدم **بس** لبناء المفتاح الفريد للمقارنة.

```js
// سطور 21-23
export function buildUniqueKey(machineName, description) {
  return `${normalizeArabic(machineName)} | ${normalizeArabic(description)}`;
}
```
- المفتاح الفريد = `اسم الماكينة المطبّع | الوصف المطبّع`.
- مثال: ماكينة "مضخة المياه" ووصف "تسريب  زيت" ← `مضخه المياه | تسريب زيت`.
- أي عطلين ليهم نفس المفتاح = **عطل متكرر** على نفس الماكينة. ده نفس منطق عمود الـ Unique Key في الشيت (`=I&" | "&L`) بس أذكى لأنه بيتجاهل فروق الكتابة.
- التكرار **ما بيمنعش الحفظ أبدًا**، هو بس بيظهر تنبيه وبيدخل في صفحة Duplicates.

### `getSettings`

```js
// سطور 25-33
export async function getSettings(db) {
  const rows = await db.all('SELECT key, value FROM settings');
  const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  return {
    classification_threshold_minutes: Number(map.classification_threshold_minutes ?? 300),
    classification_boundary_rule: map.classification_boundary_rule === 'major' ? 'major' : 'minor',
    hours_per_day: Number(map.hours_per_day ?? 24),
  };
}
```
- بيقرأ كل صفوف الإعدادات ويحوّلها لكائن `{ key: value }`.
- القيم متخزنة نصوص، فبنحوّلها أرقام.
- قيم افتراضية آمنة لو حاجة ناقصة: الحد 300، قاعدة الحد `minor` (أي قيمة غير `major` تعتبر `minor`)، 24 ساعة.

### حساب المدة

```js
// سطور 35-49
export function calculateDurationMinutes(startAt, endAt) {
  const start = new Date(startAt);
  const end = new Date(endAt);
  if (Number.isNaN(start.getTime())) {
    throw new ApiError(422, 'VALIDATION_FAILED', 'Invalid start date/time.', 'start_at');
  }
  if (Number.isNaN(end.getTime())) {
    throw new ApiError(422, 'VALIDATION_FAILED', 'Invalid end date/time.', 'end_at');
  }
  const diffMs = end.getTime() - start.getTime();
  if (diffMs < 0) {
    throw new ApiError(422, 'END_BEFORE_START', 'End date/time must not precede start date/time.', 'end_at');
  }
  return Math.round(diffMs / 60000);
}
```
- **المدة دايمًا بتتحسب في السيرفر من البداية والنهاية** (السيرفر هو المرجع؛ الواجهة بتعرض معاينة فورية بس).
- لو تاريخ البداية أو النهاية مش صالح ← `422` على الحقل المناسب.
- الفرق بالملّي ثانية؛ لو سالب (النهاية قبل البداية) ← خطأ `END_BEFORE_START`.
- القسمة على 60000 (ملّي ثانية في الدقيقة) والتقريب لأقرب دقيقة.
- مثال: بداية `2024-03-10T22:00` ونهاية `2024-03-11T03:30` ← 5.5 ساعة = **330 دقيقة** (العطل عدّى منتصف الليل عادي).

### `extractDateOnly` — تاريخ العطل = تاريخ البداية

```js
// سطور 51-62
export function extractDateOnly(isoOrDate) {
  if (!isoOrDate) return null;
  const s = String(isoOrDate).trim();
  const match = s.match(/^(\d{4}-\d{2}-\d{2})/);
  if (match) return match[1];
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return null;
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}
```
- بتستخرج `YYYY-MM-DD` من `start_at`، وده اللي بيتخزن في `breakdown_date`.
- **قاعدة العمل:** `breakdown_date = DATE(start_at)`. العطل اللي بدأ 31 مارس الساعة 11 بالليل وخلص 1 أبريل بيتحسب **كله** على 31 مارس (وعلى شهر مارس، وعلى سنته لو عدّى رأس السنة). نفس منطق الشيت.
- لو النص بيبدأ بتاريخ ISO ناخد أول 10 حروف مباشرة (من غير تحويل مناطق زمنية ممكن يغيّر اليوم).
- غير كده نحاول نفهمه كتاريخ ونركّبه يدويًا (`padStart(2,'0')` علشان `3` تبقى `03`). `getMonth()` بيبدأ من 0 فبنزود 1.

### التصنيف Minor / Major

```js
// سطور 64-69
export function classifyBreakdown(durationMinutes, settings) {
  const threshold = settings.classification_threshold_minutes;
  if (durationMinutes < threshold) return 'Minor';
  if (durationMinutes > threshold) return 'Major';
  return settings.classification_boundary_rule === 'major' ? 'Major' : 'Minor';
}
```
- أقل من الحد (300 افتراضيًا) ← `Minor` (عطل بسيط).
- أكبر من الحد ← `Major` (عطل كبير).
- **يساوي الحد بالظبط** ← حسب "قاعدة الحد" في الإعدادات؛ الافتراضي `Minor`. ده بيطابق معادلة الشيت `IF(O>300,"Major","Minor")` (يعني 300 بالظبط = Minor).
- أمثلة (الحد 300، القاعدة minor): 120 ← Minor، 300 ← Minor، 301 ← Major، 330 ← Major.
- التصنيف **ما بيمنعش الحفظ** أبدًا، ومش متخزن؛ بيتحسب عند كل قراءة.

### دوال التواريخ

```js
// سطور 71-81
export function getCalendarDays(year, month) {
  return new Date(year, month, 0).getDate();
}
export function getTodayDateString() { ... return `${y}-${m}-${d}`; }
```
- `getCalendarDays`: عدد أيام الشهر. الحيلة: `new Date(2024, 2, 0)` = "اليوم صفر من مارس" = آخر يوم في فبراير (29 في 2024 الكبيسة). لأن `month` هنا 1-12 والـ Date بيعدّ الشهور من 0، فـ `month` نفسه يشاور على الشهر اللي بعده، واليوم 0 يرجعنا لآخر يوم في الشهر المطلوب.
- `getTodayDateString`: تاريخ النهارده `YYYY-MM-DD` بالتوقيت المحلي للسيرفر.

```js
// سطور 83-88
export function getUpToDateRange(year, todayStr = getTodayDateString()) {
  const currentYear = Number(todayStr.slice(0, 4));
  const from = `${year}-01-01`;
  const to = year === currentYear ? todayStr : `${year}-12-31`;
  return { from, to, isCurrentYear: year === currentYear };
}
```
- **فترة "حتى تاريخه" (Up-To-Date / UTD):**
  - من 1 يناير للسنة المختارة.
  - لو السنة هي السنة الحالية ← لحد **النهارده** (مش لآخر السنة، لأن الأيام اللي لسه ما جاتش مش أيام تشغيل).
  - لو سنة فاتت ← لحد 31 ديسمبر (السنة كاملة).
- `todayStr` معامل اختياري علشان الاختبارات تقدر تثبّت "النهارده".

```js
// سطور 90-97
export function daysBetweenInclusive(fromStr, toStr) {
  const [fy, fm, fd] = fromStr.split('-').map(Number);
  const [ty, tm, td] = toStr.split('-').map(Number);
  const start = Date.UTC(fy, fm - 1, fd);
  const end = Date.UTC(ty, tm - 1, td);
  if (end < start) return 0;
  return Math.floor((end - start) / 86400000) + 1;
}
```
- عدد الأيام بين تاريخين **شاملًا الطرفين**. مثال: 1 يناير ← 10 يناير = 10 أيام.
- بنستخدم `Date.UTC` علشان التوقيت الصيفي ما يبوّظش الحساب (يوم فيه 23 أو 25 ساعة).
- `86400000` = ملّي ثانية في اليوم، و `+1` علشان الطرفين محسوبين.

### الدقايق المتاحة (Availability)

> **القاعدة:** `أيام التشغيل = أيام الشهر − أيام الإجازة`، و `الدقايق المتاحة = أيام التشغيل × ساعات اليوم × 60`.

```js
// سطور 99-114
export async function getAvailableMinutesForMonth(db, year, month, hoursPerDay, plantId = null) {
  const calDays = getCalendarDays(year, month);
  const row = await db.get(
    `SELECT days_off FROM days_off_monthly
     WHERE COALESCE(plant_id, -1) = COALESCE(?, -1) AND year = ? AND month = ?`,
    [plantId, year, month]
  );
  const daysOff = row ? Number(row.days_off) : 0;
  const workingDays = Math.max(0, calDays - daysOff);
  return { calendar_days: calDays, days_off: daysOff, working_days: workingDays,
           available_minutes: Math.round(workingDays * hoursPerDay * 60) };
}
```
- لشهر واحد: يجيب أيام الإجازة المسجلة للشهر (لو مفيش = 0).
- `COALESCE(plant_id, -1) = COALESCE(?, -1)`: مقارنة تشتغل حتى لو `plant_id` بـ `NULL` (إجازة عامة).
- `Math.max(0, ...)`: ما نسمحش بأيام تشغيل سالبة لو حد كتب إجازة أكتر من أيام الشهر.
- **مثال:** أبريل 2024 = 30 يوم، إجازة 2 يوم ← أيام تشغيل 28 ← دقايق متاحة = 28 × 24 × 60 = **40,320 دقيقة**.

```js
// سطور 116-133
export async function getAvailableMinutesForUpToDate(db, year, rangeFrom, rangeTo, hoursPerDay) {
  const totalCalendarDays = daysBetweenInclusive(rangeFrom, rangeTo);
  const maxMonth = Number(rangeTo.slice(5, 7));
  const row = await db.get(`SELECT COALESCE(SUM(days_off), 0) AS total_off FROM days_off_monthly
     WHERE plant_id IS NULL AND year = ? AND month BETWEEN 1 AND ?`, [year, maxMonth]);
  ...
}
```
- لفترة "حتى تاريخه": أيام التقويم من 1 يناير لنهاية الفترة، ناقص **مجموع** إجازات الشهور من يناير لحد شهر نهاية الفترة (الإجازات العامة فقط `plant_id IS NULL`).
- **مثال:** سنة 2024 كاملة = 366 يوم، إجازات أبريل 2 + يونيو 1 = 3 ← 363 يوم تشغيل ← 363 × 1440 = **522,720 دقيقة**.

### ⚡ `createDaysOffLookup` — تحسين الأداء

```js
// سطور 135-148
/**
 * PERFORMANCE: loads the (tiny) days_off_monthly table ONCE and answers all
 * availability questions from memory. Before this, analysis endpoints fired
 * 12-40 sequential DB round-trips per request (one per month) ...
 */
export async function createDaysOffLookup(db) {
  const rows = (await db.all('SELECT plant_id, year, month, days_off FROM days_off_monthly')).map((r) => ({
    plant_id: r.plant_id == null ? null : Number(r.plant_id),
    year: Number(r.year),
    month: Number(r.month),
    days_off: Number(r.days_off),
  }));
```
- **المشكلة القديمة:** صفحة التحليل الشهري/المقارنة كانت بتنادي `getAvailableMinutesForMonth` لكل شهر ← 12 إلى 40 استعلام **متتالي** لقاعدة البيانات في السحابة، كل واحد بياخد وقت رحلة شبكة.
- **الحل:** جدول الإجازات صغير جدًا (سطر لكل شهر فيه إجازة)، فبنحمّله **كله مرة واحدة** في استعلام واحد، ونجاوب كل الأسئلة من الذاكرة.
- `.map(...)`: توحيد الأنواع لأرقام (Postgres ممكن يرجّع أرقام كنصوص)، و `plant_id` يفضل `null` لو فاضي.

```js
// سطور 150-162
  function forMonth(year, month, hoursPerDay, plantId = null) {
    const calDays = getCalendarDays(year, month);
    const pid = plantId == null ? -1 : Number(plantId);
    const row = rows.find((r) => (r.plant_id ?? -1) === pid && r.year === Number(year) && r.month === Number(month));
    const daysOff = row ? row.days_off : 0;
    const workingDays = Math.max(0, calDays - daysOff);
    return { calendar_days: calDays, days_off: daysOff, working_days: workingDays,
             available_minutes: Math.round(workingDays * hoursPerDay * 60) };
  }
```
- نفس منطق `getAvailableMinutesForMonth` بالحرف، بس بدل الاستعلام بندوّر في المصفوفة بـ `find`. نفس حيلة `-1` بدل `null`.

```js
// سطور 164-181
  function forUpToDate(year, rangeFrom, rangeTo, hoursPerDay) {
    const totalCalendarDays = daysBetweenInclusive(rangeFrom, rangeTo);
    const maxMonth = Number(rangeTo.slice(5, 7));
    let daysOff = 0;
    for (const r of rows) {
      if (r.plant_id === null && r.year === Number(year) && r.month >= 1 && r.month <= maxMonth) daysOff += r.days_off;
    }
    ...
  }
  return { forMonth, forUpToDate };
}
```
- نفس منطق `getAvailableMinutesForUpToDate`، بجمع الإجازات العامة يدويًا بلوب.
- الدالة بترجع كائن فيه الدالتين؛ الـ route بيعمل `const lookup = await createDaysOffLookup(db)` مرة واحدة في أول الطلب وبعدين `lookup.forMonth(...)` بلا حدود من غير أي استعلام إضافي. **النتائج مطابقة 100%** للدوال القديمة (اللي لسه موجودة ومستخدمة في أماكن تانية).

```js
// سطور 183-196
export const ARABIC_MONTHS = ['يناير', 'فبراير', 'مارس', 'ابريل', 'مايو', 'يونيه', 'يوليو', 'اغسطس', 'سبتمبر', 'اكتوبر', 'نوفمبر', 'ديسمبر'];
```
- أسماء الشهور بالعربي بنفس كتابة الشيت الأصلي (من غير همزات)؛ بتُستخدم في الاستيراد (فهم عمود الشهر) والتصدير.

---

## `server/src/seedDemo.js`

**دوره:** يملأ قاعدة بيانات **فاضية** ببيانات تجريبية **محايدة ومخترعة** (مفيهاش ولا اسم حقيقي لشركة أو مصنع أو ماكينة أو فني) علشان تقدر تجرّب السيستم أو تعرضه. بيشتغل على SQLite وPostgres.

```js
// سطور 6-15
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getDb } from './db.js';
import { buildUniqueKey } from './rules.js';

export async function seedDemoIfEmpty(db) {
  const row = await db.get('SELECT COUNT(*) AS c FROM breakdowns');
  const existingCount = Number(row?.c ?? 0);
  if (existingCount > 0) return false;
```
- **شرط الأمان:** لو فيه ولو عطل واحد في القاعدة، الدالة ترجع `false` ومش بتعمل أي حاجة. علشان كده حتى لو `SEED_DEMO=true` فضل متفعّل على Vercel، البيانات الحقيقية (318 عطل) مش هتتلمس.

```js
// سطور 16-27
  await db.transaction(async (tx) => {
    const plants = ['مصنع أ (تجريبي)', 'مصنع ب (تجريبي)', 'مصنع ج (تجريبي)'];
    const departments = ['قسم التبريد والهواء', 'قسم الغلايات والمرافق'];
    const types = ['ضاغط هواء', 'شيلر', 'غلاية', 'طرمبة مياه', 'برج تبريد'];

    for (const p of plants) await tx.insertIgnore('INSERT INTO plants (name) VALUES (?)', [p]);
    for (const d of departments) await tx.insertIgnore('INSERT INTO departments (name) VALUES (?)', [d]);
    for (const t of types) await tx.insertIgnore('INSERT INTO machine_types (name) VALUES (?)', [t]);

    const pRows = await tx.all('SELECT id, name FROM plants ORDER BY id ASC');
    ...
```
- كل الإدخال جوه **transaction واحدة**: لو أي خطوة فشلت ما يفضلش نص بيانات.
- 3 مصانع، 2 أقسام، 5 أنواع ماكينات بأسماء تجريبية واضحة.
- `insertIgnore`: لو الاسم موجود قبل كده ما يرميش خطأ.
- بعد الإدخال بنقرا الـ `id`s علشان نربط الماكينات بيها.

```js
// سطور 29-54
    const demoMachines = [
      { name: 'ضاغط هواء 1', p: 0, d: 0, t: 0, num: 'CMP-01' }, ...
    ];
    for (const m of demoMachines) {
      await tx.insertIgnore('INSERT INTO machines (...) VALUES (?, ?, ?, ?, ?)',
        [m.name, m.num, pRows[m.p].id, dRows[m.d].id, tRows[m.t].id]);
    }
    const mRows = await tx.all('SELECT * FROM machines ORDER BY id ASC');

    const demoTechs = ['فني تجريبي 1', 'فني تجريبي 2', 'فني تجريبي 3', 'فريق الكهرباء'];
    for (let idx = 0; idx < demoTechs.length; idx++) {
      await tx.insertIgnore('INSERT INTO technicians (name, plant_id, party_type) VALUES (?, ?, ?)', [
        demoTechs[idx], pRows[idx % pRows.length].id, idx === 3 ? 'department' : 'person' ]);
    }
```
- 6 ماكينات؛ `p`, `d`, `t` أرقام فهرس (index) في مصفوفات المصانع/الأقسام/الأنواع.
- 4 فنيين؛ كل واحد على مصنع بالتناوب (`idx % 3`)، والرابع "فريق الكهرباء" نوعه `department` (علشان نجرّب الحالة دي).

```js
// سطور 56-66
    const year = new Date().getFullYear();
    const sampleEvents = [
      { m: 0, tech: 0, date: `${year}-01-12`, start: '08:00', end: '09:15', dur: 75, desc: 'ارتفاع درجة حرارة الزيت', ... },
      { m: 0, tech: 1, date: `${year}-02-05`, ..., desc: 'ارتفاع درجة حرارة الزيت', ... },
      { m: 2, ..., dur: 390, ..., prod: 1, prodMin: 180 },
      { m: 4, ..., desc: 'فشل إشعال بالولاعة', ... },
      { m: 4, ..., desc: 'فشل اشعال بالولاعه ', ... },
      { m: 5, ..., start: '23:15', end: '01:00', dur: 105, ... },
      { m: 1, ..., sol: '', ... },
      { m: 3, ..., dur: 300, ... },
    ];
```
- 8 أعطال في السنة الحالية، **متصممة علشان تجرّب كل قواعد العمل:**
  - أول عطلين: **نفس الماكينة ونفس الوصف** ← عطل متكرر.
  - العطل 390 دقيقة ← **Major** (أكبر من 300) وأثّر على الإنتاج 180 دقيقة.
  - "فشل إشعال بالولاعة" و "فشل اشعال بالولاعه " (همزة مختلفة + ة/ه + مسافة زيادة) ← بعد التطبيع **نفس المفتاح** ← متكرر. ده بيثبت إن `normalizeArabic` شغالة.
  - عطل من 23:15 لـ 01:00 ← **بيعدّي منتصف الليل**.
  - عطل `sol: ''` ← "Pending solution" (من غير حل).
  - عطل 300 دقيقة بالظبط ← **حالة الحد** (يتصنّف Minor بالقاعدة الافتراضية).

```js
// سطور 68-100
    for (const ev of sampleEvents) {
      const m = mRows[ev.m];
      const tech = techRows[ev.tech];
      const endDate =
        ev.end < ev.start
          ? `${ev.date.slice(0, 8)}${String(Number(ev.date.slice(8)) + 1).padStart(2, '0')}`
          : ev.date;
      await tx.run(`INSERT INTO breakdowns (...) VALUES (..., 'active', 'app')`, [
          m.id, m.plant_id, m.department_id, m.machine_type_id, m.name, m.machine_number,
          tech.id, ev.date, `${ev.date}T${ev.start}:00`, `${endDate}T${ev.end}:00`, ev.dur,
          ev.desc, ev.sol, ev.prod, ev.prodMin, buildUniqueKey(m.name, ev.desc) ]);
    }
```
- `endDate`: لو وقت النهاية "أصغر" من البداية كنص (`'01:00' < '23:15'`) يبقى العطل خلص اليوم اللي بعده، فنزوّد يوم على التاريخ (حيلة بسيطة كفاية للبيانات التجريبية دي).
- بنسخ المصنع/القسم/النوع/الاسم من الماكينة في صف العطل (Snapshot زي ما شرحنا في الجدول).
- `breakdown_date = ev.date` (تاريخ البداية).
- `unique_key` بيتبني بـ `buildUniqueKey`.
- `status = 'active'` و `source = 'app'`.

```js
// سطور 102-107
    await tx.insertIgnore(`INSERT INTO days_off_monthly (plant_id, year, month, days_off) VALUES (NULL, ?, 4, 2)`, [year]);
    await tx.insertIgnore(`INSERT INTO days_off_monthly (plant_id, year, month, days_off) VALUES (NULL, ?, 6, 3)`, [year]);
  });
  return true;
}
```
- إجازات عامة: أبريل يومين، يونيو 3 أيام، علشان حسابات الدقايق المتاحة يبان فيها أثر.
- ترجع `true` = اتعمل seed.

```js
// سطور 109-115
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const db = await getDb();
  const seeded = await seedDemoIfEmpty(db);
  console.log(seeded ? 'Seeded ... (8 breakdowns).' : 'Database already has data; skipped.');
  process.exit(0);
}
```
- لو شغّلت الملف مباشرة (`npm run seed:demo`): يفتح القاعدة، يعمل seed لو فاضية، يطبع النتيجة، ويقفل.

---

## `server/src/routes/reference.js`

**دوره:** القوائم المرجعية البسيطة: **المصانع** (`plants`)، **الأقسام** (`departments`)، **أنواع الماكينات** (`machine_types`). التلاتة ليهم نفس الشكل بالظبط (اسم + نشط/موقوف)، فبدل ما نكتب الكود 3 مرات، فيه "مصنع راوترات" واحد `createListRouter` بياخد اسم الجدول.

```js
// سطور 5-35  — GET /api/<list>
function createListRouter(db, tableName, machineFkColumn) {
  const router = Router();

  router.get('/', async (req, res, next) => {
    try {
      const { is_active = 'true' } = req.query;
      let where = '';
      if (is_active === 'true') where = 'WHERE t.is_active = 1';
      else if (is_active === 'false') where = 'WHERE t.is_active = 0';

      const rows = (await db.all(
          `SELECT t.id, t.name, t.is_active, t.created_at, t.updated_at,
                  (SELECT COUNT(*) FROM machines m WHERE m.${machineFkColumn} = t.id) AS machine_count,
                  (SELECT COUNT(*) FROM breakdowns b WHERE b.${machineFkColumn} = t.id AND b.status = 'active') AS breakdown_count
           FROM ${tableName} t ${where} ORDER BY t.id ASC`)
      ).map((r) => ({ ...r, is_active: Boolean(r.is_active), machine_count: Number(...), breakdown_count: Number(...) }));
      res.json({ data: rows });
    } catch (err) { next(err); }
  });
```
- `tableName`: اسم الجدول (`plants`...)، و `machineFkColumn`: اسم العمود اللي بيربط بيه في جدولي `machines` و `breakdowns` (`plant_id`...).
- فلتر `is_active`: الافتراضي `true` (النشط بس، لاستخدامه في القوائم المنسدلة)، `false` (الموقوف بس)، وأي قيمة تانية زي `all` ← الكل (لشاشة الإعدادات).
- الاستعلام بيرجع لكل عنصر: **عدد الماكينات** المربوطة بيه، و**عدد الأعطال النشطة** (`status = 'active'`)، علشان شاشة الإعدادات تعرض "المصنع ده عليه 12 ماكينة و80 عطل".
- ملاحظة أمان: `tableName` و `machineFkColumn` بيتحطوا في الـ SQL مباشرة، بس دول **قيم ثابتة من الكود** (مش من المستخدم)، فمفيش خطر SQL Injection.
- `.map`: توحيد الأنواع (Boolean وأرقام).

```js
// سطور 37-52  — POST /api/<list>  (إضافة)
      const name = String(req.body?.name ?? '').trim();
      if (!name) throw new ApiError(422, 'VALIDATION_FAILED', 'Name is required.', 'name');
      const existing = await db.get(`SELECT id FROM ${tableName} WHERE name = ?`, [name]);
      if (existing) throw new ApiError(422, 'VALIDATION_FAILED', 'This name already exists.', 'name');
      const info = await db.insert(`INSERT INTO ${tableName} (name) VALUES (?)`, [name]);
      const created = await db.get(`SELECT * FROM ${tableName} WHERE id = ?`, [info.lastInsertRowid]);
      await logAudit(db, tableName, created.id, 'create', null, created);
      res.status(201).json({ data: { ...created, is_active: Boolean(created.is_active) } });
```
- الاسم مطلوب ومينفعش يتكرر (رسالة واضحة بدل خطأ قاعدة بيانات غامض من قيد `UNIQUE`).
- يضيف، يقرا الصف الجديد، يسجّل `create` في سجل النشاط، ويرجّعه بكود `201`.

```js
// سطور 54-73  — PATCH /api/<list>/:id  (تعديل الاسم)
```
- لو العنصر مش موجود ← `404`.
- الاسم الجديد مطلوب، ومينفعش يساوي اسم عنصر **تاني** (`AND id != ?` علشان ما يعتبرش نفسه مكرر).
- يحدّث ويسجّل `update` بالقيم القديمة والجديدة.
- ملاحظة: الأعطال القديمة مربوطة بالـ `id` فبتاخد الاسم الجديد تلقائيًا في العرض.

```js
// سطور 75-103  — POST /:id/deactivate و POST /:id/reactivate
```
- **الحذف الناعم:** مفيش endpoint حذف خالص. `deactivate` بيحط `is_active = 0`، و `reactivate` بيرجّعه `1`.
- العنصر الموقوف بيختفي من القوائم المنسدلة للإدخالات الجديدة، لكن كل الأعطال القديمة المربوطة بيه بتفضل موجودة ومحسوبة في التحليل.
- كل عملية بتتسجل في `audit_log` (`deactivate` / `reactivate`).

```js
// سطور 108-112
export function registerReferenceRoutes(app, db) {
  app.use('/api/plants', createListRouter(db, 'plants', 'plant_id'));
  app.use('/api/departments', createListRouter(db, 'departments', 'department_id'));
  app.use('/api/machine-types', createListRouter(db, 'machine_types', 'machine_type_id'));
}
```
- بنعمل 3 نسخ من نفس الراوتر على 3 مسارات. النتيجة 15 endpoint (5 × 3) من كود واحد.

---

## `server/src/routes/machines.js`

**دوره:** إدارة الماكينات: عرض بفلاتر وبحث، إضافة، تعديل، إيقاف/تفعيل (حذف ناعم).

### `GET /api/machines` (سطور 8-56)
```js
      const { plant_id, department_id, machine_type_id, q, is_active = 'true' } = req.query;
      const conditions = [];
      const params = [];
      if (is_active === 'true') conditions.push('m.is_active = 1');
      else if (is_active === 'false') conditions.push('m.is_active = 0');
      if (plant_id) { conditions.push('m.plant_id = ?'); params.push(Number(plant_id)); }
      ...
      if (q && String(q).trim()) {
        conditions.push("(m.name LIKE ? OR COALESCE(m.machine_number, '') LIKE ?)");
        const like = `%${String(q).trim()}%`;
        params.push(like, like);
      }
      const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
```
- **نمط "بناء الشروط الديناميكي"** (هتشوفه في كل الـ routes): مصفوفة شروط ومصفوفة قيم. كل فلتر المستخدم بعته بيضيف شرط بـ `?` وقيمته. في الآخر بنربطهم بـ `AND`. لو مفيش فلاتر، مفيش `WHERE`.
- الفلاتر: الحالة، المصنع، القسم، النوع، والبحث النصي `q`.
- البحث: `LIKE '%نص%'` في اسم الماكينة **أو** رقمها. `COALESCE(..., '')` علشان الماكينة اللي مالهاش رقم ما تعملش مشكلة.
- `department_id` و `machine_type_id` نفس شكل `plant_id` بالظبط.

```js
          `SELECT m.id, m.name, ..., p.name AS plant_name, d.name AS department_name, mt.name AS machine_type_name,
                  (SELECT COUNT(*) FROM breakdowns b WHERE b.machine_id = m.id AND b.status = 'active') AS breakdown_count
           FROM machines m
           LEFT JOIN plants p ON p.id = m.plant_id
           LEFT JOIN departments d ON d.id = m.department_id
           LEFT JOIN machine_types mt ON mt.id = m.machine_type_id
           ${where} ORDER BY m.name ASC`
```
- `LEFT JOIN`: بنجيب **أسماء** المصنع والقسم والنوع بدل الأرقام بس، علشان الجدول في الواجهة يعرضها. `LEFT` (مش `INNER`) علشان لو الماكينة ناقصها ربط ما تختفيش من القائمة.
- عدد الأعطال النشطة لكل ماكينة.
- ترتيب أبجدي بالاسم.

### `POST /api/machines` (سطور 58-90)
- يقرا الحقول: `name` مطلوب، `machine_number` اختياري، و `plant_id` / `department_id` / `machine_type_id` **مطلوبين** (كل سطر تحقق نفس الشكل: لو فاضي ← `422` على الحقل ده).
- الاسم مينفعش يتكرر.
- `assertActiveRef` (×3): يتأكد إن المصنع/القسم/النوع **موجودين ونشطين**؛ مينفعش تضيف ماكينة جديدة على مصنع موقوف (كود `INACTIVE_REFERENCE`).
- يضيف، يرجّع الماكينة كاملة بالأسماء (`getMachineById`)، ويسجّل `create`.

### `PATCH /api/machines/:id` (سطور 92-142)
```js
      const name = req.body?.name !== undefined ? String(req.body.name).trim() : existing.name;
      const machine_number =
        req.body?.machine_number !== undefined
          ? req.body.machine_number ? String(req.body.machine_number).trim() : null
          : existing.machine_number;
```
- **منطق التعديل الجزئي (PATCH):** لكل حقل:
  - لو الحقل **مش مبعوث خالص** (`undefined`) ← احتفظ بالقيمة القديمة.
  - لو مبعوث بقيمة فاضية ← `null` (مسح القيمة).
  - لو مبعوث بقيمة ← استخدمها.
- نفس النمط اتكرر لـ `plant_id` و `department_id` و `machine_type_id`.
- الاسم مطلوب ومينفعش يساوي ماكينة تانية.
- `assertExistsRef`: هنا بنتأكد إن المرجع **موجود** بس (مش لازم نشط). ليه الفرق عن الإضافة؟ علشان لو ماكينة قديمة على مصنع اتوقف، تقدر تعدّل رقمها مثلًا من غير ما السيستم يرفض.
- يحدّث ويسجّل `update` بالقديم والجديد.
- ملاحظة: تعديل مصنع الماكينة **ما بيغيّرش** الأعطال القديمة (لأن كل عطل محتفظ بنسخة المصنع وقت تسجيله).

### `deactivate` / `reactivate` (سطور 144-178)
- `deactivate`: `is_active = 0` و `deactivated_at = الآن`.
- `reactivate`: `is_active = 1` و `deactivated_at = NULL`.
- الاتنين بيسجلوا في `audit_log`. الماكينة الموقوفة ما بتظهرش في فورم "إضافة عطل" بس أعطالها القديمة سليمة.

### الدوال المساعدة (سطور 183-208)
- `getMachineById(db, id)`: نفس استعلام القائمة لكن لماكينة واحدة؛ بترجع `null` لو مش موجودة، وبتوحّد الأنواع.
- `assertActiveRef(db, table, id, field)`: لو الصف مش موجود ← `VALIDATION_FAILED`؛ لو موقوف ← `INACTIVE_REFERENCE`.
- `assertExistsRef(db, table, id, field)`: موجود وبس.

---

## `server/src/routes/technicians.js`

**دوره:** إدارة الفنيين، **نفس هيكل `machines.js` تقريبًا**. هنشرح الفروقات:

### `GET /api/technicians` (سطور 8-48)
- فلاتر: `is_active`، `plant_id`، **`party_type`** (فرد/قسم/شركة خارجية)، والبحث `q` في الاسم بس.
- `LEFT JOIN plants` لاسم المصنع + عدد الأعطال النشطة (`b.technician_id = t.id`).
- ترتيب بالاسم.

### `POST /api/technicians` (سطور 50-82)
- `name` مطلوب ومينفعش يتكرر.
- `party_type` افتراضيًا `person`، ولازم يكون من القيم الـ 3 المسموحة وإلا `422`.
- المصنع **اختياري** للفني (فيه فنيين/شركات بيشتغلوا على كل المصانع)، لكن لو اتبعت لازم يكون موجود ونشط (التحقق مكتوب inline هنا بدل `assertActiveRef`).
- يضيف ويسجّل `create`.

### `PATCH /api/technicians/:id` (سطور 84-114)
- نفس منطق التعديل الجزئي (`!== undefined` ← القديم).
- تحقق `party_type` والاسم المكرر.
- **فرق:** هنا مفيش تحقق من وجود المصنع (بيعتمد على قيد `REFERENCES` في قاعدة البيانات لو الرقم غلط).

### `deactivate` / `reactivate` (سطور 116-150) و `getTechById` (سطور 155-166)
- مطابقين لنسخ الماكينات (`is_active` + `deactivated_at` + سجل نشاط).

---

## `server/src/routes/daysOff.js`

**دوره:** شاشة "أيام الإجازة": عرض 12 شهر لسنة معينة مع أيام التشغيل والدقايق المتاحة، وتعديل أيام إجازة شهر.

```js
// سطور 1-10
import { ApiError, ARABIC_MONTHS, createDaysOffLookup, getAvailableMinutesForMonth, getCalendarDays, getSettings } from '../rules.js';
```

### `GET /api/days-off?year=2024` (سطور 15-53)
```js
      const year = Number(req.query.year) || new Date().getFullYear();
      const plantId = req.query.plant_id ? Number(req.query.plant_id) : null;
      const [settings, daysOff] = await Promise.all([getSettings(db), createDaysOffLookup(db)]);
```
- السنة من الرابط أو السنة الحالية. `plant_id` اختياري (`null` = الإجازات العامة).
- ⚡ **`Promise.all`**: بنجيب الإعدادات وجدول الإجازات **في نفس الوقت** (استعلامين متوازيين) بدل واحد ورا التاني.
- ⚡ **`createDaysOffLookup`**: بدل 12 استعلام (واحد لكل شهر) ← استعلام واحد وكل الشهور من الذاكرة.

```js
      for (let m = 1; m <= 12; m++) {
        const info = daysOff.forMonth(year, m, settings.hours_per_day, plantId);
        totalDaysOff += info.days_off;
        totalWorkingDays += info.working_days;
        totalAvailableMinutes += info.available_minutes;
        months.push({ year, month: m, month_name_ar: ARABIC_MONTHS[m - 1], ...info });
      }
      res.json({ year, plant_id: plantId, hours_per_day: settings.hours_per_day, months, totals: {...} });
```
- لكل شهر من 1 لـ 12: أيام الشهر، الإجازة، أيام التشغيل، الدقايق المتاحة + الاسم العربي.
- بيجمع الإجماليات السنوية.
- **مثال لسنة 2024 (24 ساعة/يوم):** يناير 31 يوم بدون إجازة ← 44,640 دقيقة. أبريل 30 − 2 = 28 ← 40,320. الإجمالي السنوي لو الإجازات 3 أيام: (366 − 3) × 1440 = 522,720 دقيقة.

### `PUT /api/days-off/:year/:month` (سطور 55-107)
```js
      if (!year || year < 2000 || year > 2100) throw ... 'Invalid year.'
      if (!month || month < 1 || month > 12) throw ... 'Month must be 1..12.'
      const calDays = getCalendarDays(year, month);
      if (Number.isNaN(daysOff) || daysOff < 0 || daysOff > calDays) throw ... `Days off must be between 0 and ${calDays}.`
```
- تحقق: السنة بين 2000 و2100، الشهر 1-12، وأيام الإجازة رقم بين 0 وعدد أيام الشهر (مينفعش 31 يوم إجازة في فبراير).

```js
      const existing = await db.get(`SELECT * FROM days_off_monthly WHERE COALESCE(plant_id, -1) = COALESCE(?, -1) AND year = ? AND month = ?`, ...);
      if (existing) { UPDATE ... } else { INSERT ... }
```
- **Upsert يدوي:** لو فيه سطر للشهر ده ← تحديث، لو مفيش ← إضافة. (بيشتغل بنفس الشكل على القاعدتين).

```js
      const settings = await getSettings(db);
      const info = await getAvailableMinutesForMonth(db, year, month, settings.hours_per_day, plantId);
      await logAudit(db, 'days_off', null, 'update', existing, { year, month, plantId, days_off: daysOff });
      res.json({ data: { year, month, month_name_ar: ARABIC_MONTHS[month - 1], ...info } });
```
- بيعيد حساب الشهر ده بعد الحفظ (هنا استعلام لشهر واحد فاستخدام الدالة الأصلية كويس) ويرجّعه للواجهة علشان تحدّث السطر فورًا.
- يسجّل التعديل في سجل النشاط بالقيمة القديمة والجديدة.
- أي تعديل هنا بيأثر فورًا على **MTBF والإتاحة** في كل التحليل، لأنهم بيتحسبوا من الدقايق المتاحة وقت الطلب.

---

## `server/src/routes/breakdowns.js`

**دوره:** أهم راوتر تشغيلي: تسجيل الأعطال وعرضها وتعديلها وشيلها/استرجاعها، مع فحص التكرار اللحظي واقتراحات الوصف (Autocomplete). هنا بتتطبق قواعد العمل الأساسية وقت الحفظ: حساب المدة، تاريخ العطل = تاريخ البداية، المفتاح الفريد، تأثير الإنتاج، والتصنيف.

```js
// سطور 1-10
import { ApiError, buildUniqueKey, calculateDurationMinutes, classifyBreakdown, extractDateOnly, getSettings } from '../rules.js';
```

> **ملاحظة ترتيب:** المسارات الثابتة `/check-duplicate` و `/suggestions` متعرّفة **قبل** `/:id`. لو كانت بعدها، Express كان هيفهم كلمة `suggestions` على إنها `id` ويحاول يجيب عطل رقمه "suggestions".

### `GET /api/breakdowns/check-duplicate` (سطور 15-32)
```js
      const { machine_id, machine_name, description } = req.query;
      let mName = machine_name ? String(machine_name) : '';
      if (!mName && machine_id) {
        const m = await db.get('SELECT name FROM machines WHERE id = ?', [Number(machine_id)]);
        if (m) mName = m.name;
      }
      if (!mName || !description || !String(description).trim()) {
        return res.json({ unique_key: '', repeated_key_count: 0 });
      }
      const key = buildUniqueKey(mName, String(description));
      const row = await db.get(`SELECT COUNT(*) AS cnt FROM breakdowns WHERE status = 'active' AND unique_key = ?`, [key]);
      res.json({ unique_key: key, repeated_key_count: Number(row?.cnt ?? 0) });
```
- بتتنادى من فورم "إضافة عطل" **أثناء الكتابة** (مع debounce في الواجهة يعني بعد ما المستخدم يوقف كتابة لحظة).
- اسم الماكينة يا جاي مباشرة يا بنجيبه من رقمها.
- لو الاسم أو الوصف فاضي ← نرجّع صفر من غير استعلام.
- نبني المفتاح الموحّد ونعدّ كام عطل **نشط** عنده نفس المفتاح.
- الواجهة لو العدد > 0 بتعرض تنبيه "العطل ده اتكرر X مرة قبل كده" — **من غير ما تمنع الحفظ**.

### `GET /api/breakdowns/suggestions` (سطور 34-97) — اقتراحات الوصف
```js
      let where = `WHERE status = 'active'`;
      if (machine_id) { where += ` AND machine_id = ?`; params.push(Number(machine_id)); }
      else if (machine_type_id) { where += ` AND machine_type_id = ?`; params.push(Number(machine_type_id)); }
      if (q && String(q).trim()) { where += ` AND description LIKE ?`; params.push(`%${String(q).trim()}%`); }

      let rows = (await db.all(
          `SELECT TRIM(description) AS text, COUNT(*) AS freq FROM breakdowns ${where}
           GROUP BY TRIM(description) ORDER BY freq DESC, MAX(breakdown_date) DESC LIMIT 12`, params)
      ).map((r) => ({ text: r.text, freq: Number(r.freq) }));
```
- الهدف: لما الفني يبدأ يكتب الوصف، نقترح عليه أوصاف أعطال **حصلت قبل كده على نفس الماكينة** (أو نفس النوع لو مفيش ماكينة). ده بيسرّع الإدخال، و**بيوحّد الكتابة** فالتكرار يتكشف أحسن.
- `GROUP BY TRIM(description)`: كل وصف مرة واحدة مع عدد مرات تكراره (`freq`).
- الترتيب: الأكتر تكرارًا الأول، ولو متساويين الأحدث الأول. أقصى 12 اقتراح.

```js
      if (rows.length < 4 && machine_id && machine_type_id) {
        // استعلام احتياطي على مستوى نوع الماكينة
        ...
        const seen = new Set(rows.map((r) => r.text));
        for (const r of fbRows) { if (!seen.has(r.text)) { rows.push(r); seen.add(r.text); } }
        rows = rows.slice(0, 12);
      }
```
- **خطة احتياطية:** لو الماكينة دي عندها أقل من 4 اقتراحات (مثلًا ماكينة جديدة)، نكمّل باقتراحات من **كل الماكينات من نفس النوع** (كل الضواغط مثلًا بيحصلها أعطال متشابهة).
- `Set` اسمه `seen` علشان ما نكررش نفس الوصف مرتين، وفي الآخر نقص لـ 12.

### `GET /api/breakdowns` (سطور 99-246) — القائمة بالفلاتر والصفحات

```js
      const { from, to, plant_id, department_id, machine_type_id, machine_id, technician_id,
              classification, production_effect, status = 'active', repeated_only, pending_solution,
              q, page = '1', limit = '25', sort = 'date_desc' } = req.query;
```
- كل الفلاتر اللي في شريط الفلاتر في صفحة الأعطال. الحالة الافتراضية `active` (المشال ما بيظهرش إلا لو طلبته).

```js
      const settings = await getSettings(db);
      const threshold = settings.classification_threshold_minutes;
      const majorCond =
        settings.classification_boundary_rule === 'major'
          ? `b.duration_minutes >= ${threshold}`
          : `b.duration_minutes > ${threshold}`;
```
- **التصنيف جوه SQL:** بما إن التصنيف مش متخزن، علشان نفلتر "Major بس" لازم نترجم قاعدة `classifyBreakdown` لشرط SQL:
  - القاعدة `minor` (الافتراضي): Major = `duration > 300` (فالـ 300 بالظبط Minor).
  - القاعدة `major`: Major = `duration >= 300`.
- `threshold` بيتحط في النص مباشرة؛ آمن لأنه رقم متحوّل بـ `Number` من الإعدادات.

```js
      if (status && status !== 'all') { conditions.push('b.status = ?'); params.push(String(status)); }
      if (from) { conditions.push('b.breakdown_date >= ?'); params.push(String(from)); }
      if (to)   { conditions.push('b.breakdown_date <= ?'); params.push(String(to)); }
      if (plant_id) { conditions.push('b.plant_id = ?'); params.push(Number(plant_id)); }
      ... (department_id, machine_type_id, machine_id, technician_id بنفس الشكل)
```
- الحالة: `active` / `removed` / `all` (الكل من غير شرط).
- الفترة على `breakdown_date` (تاريخ البداية). التواريخ نصوص `YYYY-MM-DD` فالمقارنة النصية بتشتغل صح (`'2024-03-01' < '2024-12-31'`).
- باقي الفلاتر بالـ `id`.

```js
      if (classification === 'Major') conditions.push(`(${majorCond})`);
      else if (classification === 'Minor') conditions.push(`NOT (${majorCond})`);
      if (production_effect === 'true' || production_effect === '1') conditions.push('b.production_effect = 1');
      else if (production_effect === 'false' || production_effect === '0') conditions.push('b.production_effect = 0');
      if (pending_solution === 'true' || ...) conditions.push(`(b.solution IS NULL OR TRIM(b.solution) = '')`);
      if (repeated_only === 'true' || ...) conditions.push(
          `b.unique_key IN (SELECT unique_key FROM breakdowns WHERE status = 'active' GROUP BY unique_key HAVING COUNT(*) > 1)`);
      if (q && String(q).trim()) { ... "(b.machine_name LIKE ? OR b.description LIKE ? OR COALESCE(b.solution, '') LIKE ?)" ... }
```
- **التصنيف:** Minor = عكس شرط Major.
- **تأثير الإنتاج:** نعم/لا.
- **Pending solution:** الحل `NULL` أو فاضي (بعد شيل المسافات) ← أعطال محتاجة حد يكتب حلها.
- **Repeated only:** المفتاح بتاعه موجود في قائمة المفاتيح اللي ليها **أكتر من عطل نشط** (`HAVING COUNT(*) > 1`).
- **البحث النصي:** في اسم الماكينة أو الوصف أو الحل.

```js
      const sortMap = {
        date_desc: 'b.breakdown_date DESC, b.id DESC',
        date_asc: 'b.breakdown_date ASC, b.id ASC',
        duration_desc: 'b.duration_minutes DESC, b.id DESC',
        duration_asc: 'b.duration_minutes ASC, b.id ASC',
      };
      const orderBy = sortMap[sort] || sortMap.date_desc;
      const pageNum = Math.max(1, Number(page) || 1);
      const limitNum = Math.min(100, Math.max(1, Number(limit) || 25));
      const offset = (pageNum - 1) * limitNum;
```
- الترتيب من **قائمة بيضاء** (`sortMap`)؛ أي قيمة غريبة ← الافتراضي. ده بيمنع إن المستخدم يحقن SQL في `ORDER BY` (لأنه ما ينفعش يتعمل بـ `?`). `b.id` كترتيب ثانوي علشان الترتيب يبقى ثابت بين الصفحات.
- **الصفحات (Pagination):** رقم الصفحة ≥ 1، حجم الصفحة بين 1 و100 (افتراضي 25)، و `offset` = عدد الصفوف اللي نتخطاها. مثال: صفحة 3 بحجم 25 ← نتخطى 50.

```js
      // Summary + page rows are independent -> run them in parallel
      const [summary, rawRows] = await Promise.all([
        db.get(`SELECT COUNT(*) AS total,
                  SUM(CASE WHEN ${majorCond} THEN 1 ELSE 0 END) AS major_count,
                  SUM(CASE WHEN b.production_effect = 1 THEN 1 ELSE 0 END) AS production_count
                FROM breakdowns b ${where}`, params),
        db.all(`SELECT b.*, p.name AS plant_name, d.name AS department_name, mt.name AS machine_type_name,
                  m.is_active AS machine_is_active, t.name AS technician_name, t.is_active AS technician_is_active,
                  (SELECT COUNT(*) FROM breakdowns b2 WHERE b2.status = 'active' AND b2.unique_key = b.unique_key) AS repeat_count
                FROM breakdowns b JOIN plants p ... JOIN technicians t ON t.id = b.technician_id
                ${where} ORDER BY ${orderBy} LIMIT ? OFFSET ?`, [...params, limitNum, offset]),
      ]);
```
- ⚡ **`Promise.all` (تحسين أداء):** استعلامين مستقلين بيتنفذوا **بالتوازي**:
  1. **الملخص** على كل النتائج (مش الصفحة بس): العدد الكلي، عدد Major، وعدد اللي أثّرت على الإنتاج (الكروت اللي فوق الجدول).
  2. **صفوف الصفحة** مع أسماء المصنع/القسم/النوع/الفني، وهل الماكينة والفني لسه نشطين، و `repeat_count` (كام مرة المفتاح ده متكرر).
- `SUM(CASE WHEN ... THEN 1 ELSE 0 END)`: طريقة عدّ مشروط في SQL.
- لاحظ إن `params` بتتبعت للاستعلامين، والتاني بيزوّد عليها `limit` و `offset`.

```js
      const rows = rawRows.map((r) => formatBreakdownRow(r, settings));
      res.json({ data: rows, meta: { total, major_count, production_count, page, limit,
        total_pages: Math.max(1, Math.ceil(total / limitNum)) } });
```
- كل صف بيتنسّق (ومنه بيتحسب التصنيف). `total_pages` على الأقل 1.

### `GET /api/breakdowns/:id` (سطور 248-269) — تفاصيل عطل
- يجيب العطل بكل الأسماء (`getBreakdownDetail`) ← لو مش موجود `404`.
- يجيب **الأعطال المرتبطة** (`related_duplicates`): كل الأعطال النشطة التانية اللي ليها **نفس المفتاح** (ماعدا العطل ده نفسه)، مرتبة من الأحدث، مع اسم الفني. ده اللي بيظهر في درج التفاصيل كـ "تاريخ تكرار العطل ده".

### `POST /api/breakdowns` (سطور 271-396) — تسجيل عطل جديد

**1) الماكينة والفني (سطور 276-287):**
```js
      const machine_id = Number(body.machine_id);
      const technician_id = Number(body.technician_id);
      if (!machine_id) throw ... 'Machine is required.', 'machine_id'
      if (!technician_id) throw ... 'Technician is required.', 'technician_id'
      const machine = await db.get('SELECT * FROM machines WHERE id = ?', [machine_id]);
      if (!machine) throw ... 'Machine not found.'
      if (!machine.is_active) throw new ApiError(422, 'INACTIVE_REFERENCE', 'Selected machine is deactivated.', 'machine_id');
      (ونفس الشيء للفني)
```
- الاتنين مطلوبين، موجودين، ونشطين. مينفعش تسجّل عطل جديد على ماكينة أو فني موقوف.

**2) المصنع/القسم/النوع (سطور 289-299):**
```js
      const plant_id = Number(body.plant_id || machine.plant_id);
      const department_id = Number(body.department_id || machine.department_id);
      const machine_type_id = Number(body.machine_type_id || machine.machine_type_id);
```
- لو الواجهة ما بعتتهمش، بناخدهم **من الماكينة تلقائيًا**. بعد كده لازم يكونوا موجودين ونشطين (`assertActiveRef`).

**3) المدة والتاريخ (سطور 301-306):**
```js
      if (!body.start_at) throw ... 'Start date/time is required.'
      if (!body.end_at) throw ... 'End date/time is required.'
      const duration_minutes = calculateDurationMinutes(body.start_at, body.end_at);
      const breakdown_date = extractDateOnly(body.start_at);
```
- البداية والنهاية مطلوبين.
- **المدة بتتحسب في السيرفر** (حتى لو الواجهة بعتت مدة، مش بنثق فيها). لو النهاية قبل البداية ← `END_BEFORE_START`.
- **`breakdown_date` = تاريخ البداية.**

**4) الوصف والحل (سطور 308-313):**
- الوصف مطلوب (بعد `trim`). الحل اختياري (فاضي = Pending).
- لاحظ: بنخزن الوصف **بالنص الأصلي** من غير تطبيع.

**5) تأثير الإنتاج (سطور 314-347):**
```js
      const production_effect = Boolean(body.production_effect);
      let production_effect_minutes = 0;
      if (production_effect) {
        if (body.production_effect_minutes === null || === undefined || === '') {
          throw new ApiError(422, 'PRODUCTION_DURATION_REQUIRED', '...', 'production_effect_minutes');
        }
        const pem = Number(body.production_effect_minutes);
        if (Number.isNaN(pem) || pem < 0) throw ... 'must be >= 0'
        production_effect_minutes = Math.round(pem);
      } else if (body.production_effect_minutes موجودة && != 0) {
        throw ... 'Production effect duration must be empty or 0 when production is not affected.'
      }
```
- **القاعدة:** لو "أثّر على الإنتاج = نعم" ← دقايق التأثير **إجبارية** (كود خطأ خاص `PRODUCTION_DURATION_REQUIRED`) ولازم ≥ 0 وبتتقرّب.
- لو "لا" ← الدقايق لازم تكون فاضية أو صفر (منع التناقض: "ما أثّرش" بس "أثّر 60 دقيقة").

**6) المفتاح الفريد والتكرار (سطور 349-354):**
```js
      const unique_key = buildUniqueKey(machine.name, description);
      const priorCountRow = await db.get(`SELECT COUNT(*) AS cnt FROM breakdowns WHERE status = 'active' AND unique_key = ?`, [unique_key]);
      const priorCount = Number(priorCountRow?.cnt ?? 0);
```
- بنبني المفتاح من **اسم الماكينة من قاعدة البيانات** (مش من اللي كتبه المستخدم) + الوصف.
- بنعدّ كام مرة حصل قبل كده (قبل الإدخال). **ما بنمنعش الحفظ** لو اتكرر.

**7) الإدخال (سطور 356-382):**
- `INSERT` بكل الحقول، مع نسخة اسم ورقم الماكينة، `status = 'active'` و `source = 'app'`. `production_effect` بيتخزن 1/0.

**8) سجل النشاط والرد (سطور 384-392):**
```js
      const created = formatBreakdownRow(await getBreakdownDetail(db, info.lastInsertRowid), settings);
      await logAudit(db, 'breakdown', created.id, 'create', null, created, {
        actor_username: req.user?.username,
        ip_address: String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || null,
      });
      res.status(201).json({ data: { ...created, repeated_key_count: priorCount } });
```
- بنقرا العطل الجديد كامل ومنسّق (فيه التصنيف المحسوب).
- نسجّل `create` في سجل النشاط باسم المستخدم والـ IP.
- نرجّع العطل + `repeated_key_count` علشان الواجهة تقول "اتحفظ، ولاحظ إن العطل ده متكرر X مرة".

**مثال كامل:** ماكينة "ضاغط هواء 1"، بداية `2024-03-10T22:00`، نهاية `2024-03-11T03:30`، الوصف "ارتفاع حرارة الزيت" ← المدة 330 دقيقة ← `breakdown_date = 2024-03-10` ← التصنيف **Major** (330 > 300) ← المفتاح `ضاغط هواء 1 | ارتفاع حراره الزيت`.

### `PATCH /api/breakdowns/:id` (سطور 398-464) — تعديل عطل
```js
      const description = body.description !== undefined ? String(body.description) : existing.description;
      if (!description.trim()) throw ...
      const solution = body.solution !== undefined ? String(body.solution ?? '') : existing.solution;
      const start_at = body.start_at !== undefined ? body.start_at : existing.start_at;
      const end_at = body.end_at !== undefined ? body.end_at : existing.end_at;
      let duration_minutes = existing.duration_minutes;
      let breakdown_date = existing.breakdown_date;
      if (start_at && end_at) {
        duration_minutes = calculateDurationMinutes(start_at, end_at);
        breakdown_date = extractDateOnly(start_at);
      }
```
- تعديل جزئي بنفس نمط `!== undefined`.
- الحقول القابلة للتعديل: الوصف، الحل (أشهر استخدام: كتابة الحل لعطل Pending)، البداية/النهاية، تأثير الإنتاج.
- لو فيه بداية ونهاية ← **نعيد حساب المدة والتاريخ** (بنفس القواعد). (لو عطل قديم مستورد من غير أوقات، بنحتفظ بمدته الأصلية).

```js
      const production_effect = body.production_effect !== undefined ? Boolean(...) : Boolean(existing.production_effect);
      let production_effect_minutes = body.production_effect_minutes !== undefined ? ... : existing.production_effect_minutes;
      if (production_effect) {
        if (فاضية) throw new ApiError(422, 'PRODUCTION_DURATION_REQUIRED', ...);
        production_effect_minutes = Math.round(Number(production_effect_minutes));
      } else {
        production_effect_minutes = 0;
      }
      const unique_key = buildUniqueKey(existing.machine_name, description);
```
- نفس قاعدة تأثير الإنتاج، بس في التعديل لو "لا" بنصفّر الدقايق تلقائيًا بدل ما نرمي خطأ (أسهل للمستخدم).
- **المفتاح بيتعاد حسابه** لأن الوصف ممكن يكون اتغيّر (مثلًا صلّحت غلطة إملائية فبقى العطل متكرر مع عطل تاني).
- لاحظ إن الماكينة نفسها **مش قابلة للتغيير** في التعديل (بنستخدم `existing.machine_name`).
- بعد `UPDATE` بنقرا العطل منسّق ونسجّل `update` بالقيم القديمة والجديدة واسم المستخدم.

### `POST /:id/remove` و `POST /:id/restore` (سطور 466-509) — الحذف الناعم
```js
      const reason = String(req.body?.reason ?? '').trim();
      await db.run(`UPDATE breakdowns SET status = 'removed', removed_at = CURRENT_TIMESTAMP, removed_reason = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [reason || null, id]);
```
- **مفيش حذف حقيقي للأعطال.** "الشيل" = `status = 'removed'` + وقت الشيل + السبب (اختياري).
- العطل المشال بيختفي من **كل التحليل والقوائم الافتراضية والتكرار** (لأن كل الاستعلامات فيها `status = 'active'`)، لكن موجود ويقدر يرجع.
- `restore`: يرجّع `status = 'active'` ويمسح وقت وسبب الشيل.
- الاتنين بيسجلوا في `audit_log` (`remove` / `restore`) بالحالة قبل وبعد.

### الدوال المساعدة (سطور 514-576)
- `getBreakdownDetail(db, id)`: نفس استعلام القائمة (بالـ JOINs و `repeat_count`) لعطل واحد.
- `formatBreakdownRow(r, settings)`: بتحوّل صف قاعدة البيانات لشكل ثابت للواجهة:
  - تحويل الأنواع: `Boolean(...)` لـ `machine_is_active`, `technician_is_active`, `production_effect`؛ `Number(...)` للمدة ودقايق الإنتاج والتكرار.
  - **`classification: classifyBreakdown(Number(r.duration_minutes), settings)`** ← هنا بيتحسب التصنيف لكل عطل وقت العرض بالإعدادات الحالية.
  - `solution ?? ''` علشان الواجهة ما تستقبلش `null`.
  - `repeat_count ?? 1`.
- `assertActiveRef`: نفس اللي في `machines.js` (موجود ونشط).

---

## `server/src/routes/analysis.js`

**دوره:** محرك التحليل: بيحسب كل المؤشرات (Repair Time, MTTR, MTBF, نسب Major/Minor, تأثير الإنتاج) لفترة "حتى تاريخه" أو "شهري" أو "كل السنين"، مجمعة حسب (الكل / المصنع / القسم / نوع الماكينة / الماكينة / الفني). وفيه كمان: قائمة السنين، صفحة الأعطال المتكررة وملاحظاتها، منحنى الاتجاه الشهري، صفحة المقارنة بأوضاعها التلاتة، وتصدير Excel.

> ### 📘 المعادلات الأساسية (زي الشيت الأصلي — على أساس الأعطال الـ Minor)
> - **Repair Time (وقت الإصلاح)** = مجموع دقايق الأعطال **Minor**.
> - **MTTR** (متوسط وقت الإصلاح) = دقايق Minor ÷ عدد Minor.
> - **MTBF** (متوسط الوقت بين الأعطال) = (الدقايق المتاحة − دقايق Minor) ÷ عدد Minor.
> - **Repair-time share (نصيب المجموعة من وقت الإصلاح)** = دقايق Minor للمجموعة ÷ إجمالي دقايق Minor لكل المجموعات في نفس الجدول.
> - لو مفيش أعطال Minor ← القيمة `null` والواجهة بتعرض `–` (بدل `#DIV/0!` في Excel).

```js
// سطور 1-20
import { requireAdmin } from '../auth.js';
import { buildFullExcelWorkbook } from '../exportWorkbook.js';
import { ARABIC_MONTHS, classifyBreakdown, createDaysOffLookup, getCalendarDays, getSettings, getTodayDateString, getUpToDateRange } from '../rules.js';

const GROUP_CONFIG = {
  plant: { table: 'plants', fk: 'plant_id' },
  department: { table: 'departments', fk: 'department_id' },
  machine_type: { table: 'machine_types', fk: 'machine_type_id' },
  machine: { table: 'machines', fk: 'machine_id' },
  technician: { table: 'technicians', fk: 'technician_id' },
};
```
- `GROUP_CONFIG`: جدول ترجمة لكل نوع تجميع: اسم جدول الكيانات، واسم العمود اللي بيربطه في جدول الأعطال. ده بيخلّي كل دوال التجميع عامة. وكمان بيشتغل كـ **قائمة بيضاء**: أي `group_by` مش موجود فيه ما بيتحطش في SQL.

### `computeBlock` — حساب جدول تحليل كامل (سطور 22-63)
```js
async function computeBlock(db, records, availableMinutes, groupBy, settings) {
  if (groupBy === 'overall') {
    const row = computeMetrics(null, 'All utilities', records, availableMinutes, null, settings);
    return { rows: [row], totals: buildTotals(records, availableMinutes, settings) };
  }
  const cfg = GROUP_CONFIG[groupBy];
  if (!cfg) return { rows: [], totals: buildTotals([], availableMinutes, settings) };
```
- مدخلاتها: الأعطال بتاعة الفترة (اتجابت مرة واحدة)، الدقايق المتاحة للفترة، ونوع التجميع.
- `overall` (For All Utilities) ← صف واحد لكل الأعطال.
- نوع تجميع غير معروف ← جدول فاضي.

```js
  const entities = await db.all(`SELECT id, name, is_active FROM ${cfg.table} ORDER BY id ASC`);
  const buckets = new Map();
  for (const e of entities) buckets.set(e.id, { entity: e, items: [] });
  for (const r of records) {
    const key = r[cfg.fk];
    if (!buckets.has(key)) buckets.set(key, { entity: { id: key, name: `#${key}`, is_active: 0 }, items: [] });
    buckets.get(key).items.push(r);
  }
```
- بنجيب **كل** الكيانات (مثلًا كل المصانع، حتى اللي مالهاش أعطال، علشان تظهر صفوف بصفر زي الشيت؛ والواجهة فيها "Hide empty rows" افتراضيًا).
- `buckets`: "سلة" لكل كيان. بنوزّع كل عطل على سلة الكيان بتاعه حسب العمود (`plant_id` مثلًا).
- لو عطل مربوط بكيان مش موجود (حالة نادرة) بنعمله سلة باسم `#رقم` علشان ما نخسرش أرقام.
- **ده تجميع في الذاكرة (JavaScript)** بدل استعلامات `GROUP BY` كتير؛ استعلام واحد للأعطال + واحد للكيانات.

```js
  let totalMinorRepairTime = 0;
  for (const r of records) {
    if (classifyBreakdown(Number(r.duration_minutes), settings) === 'Minor') totalMinorRepairTime += Number(r.duration_minutes);
  }
  const rows = [];
  for (const { entity, items } of buckets.values()) {
    rows.push(computeMetrics(entity.id, entity.name, items, availableMinutes, totalMinorRepairTime, settings, Boolean(entity.is_active)));
  }
  return { rows, totals: buildTotals(records, availableMinutes, settings) };
}
```
- `totalMinorRepairTime`: إجمالي دقايق Minor في الجدول كله، علشان نحسب **نصيب** كل مجموعة.
- لكل سلة نحسب المؤشرات. لاحظ إن **كل المجموعات بتاخد نفس الدقايق المتاحة** للفترة (نفس منطق الشيت: الإتاحة عامة مش لكل مصنع).
- `totals`: صف الإجمالي في آخر الجدول.

### `computeMetrics` — قلب الحسابات (سطور 65-127)
```js
  for (const r of items) {
    const dur = Number(r.duration_minutes);
    const cls = classifyBreakdown(dur, settings);
    if (cls === 'Major') { majorDur += dur; majorCnt += 1; }
    else { minorDur += dur; minorCnt += 1; }
    if (r.production_effect) { prodYesDur += dur; prodYesCnt += 1; }
    else { prodNoDur += dur; prodNoCnt += 1; }
  }
```
- لفة واحدة على الأعطال: كل عطل بيتصنّف (بالإعدادات الحالية) ويتجمع في عدّاد Major أو Minor (عدد + دقايق)، وفي عدّاد "أثّر على الإنتاج" أو "ما أثّرش".

```js
  const totalCnt = minorCnt + majorCnt;
  const totalDur = minorDur + majorDur;
  const mttrMinor = minorCnt > 0 ? round2(minorDur / minorCnt) : null;
  const mttrMajor = majorCnt > 0 ? round2(majorDur / majorCnt) : null;
  const mtbfMinor = minorCnt > 0 ? round2((availableMinutes - minorDur) / minorCnt) : null;
  const mtbfMajor = majorCnt > 0 ? round2((availableMinutes - majorDur) / majorCnt) : null;
```
- **MTTR** و **MTBF** لـ Minor (الأساسي في الشيت) ولـ Major (مستخدم في صفحة المقارنة اللي بتعرض الاتنين منفصلين).
- القسمة على صفر ممنوعة: لو العدد 0 ← `null`.
- `round2`: تقريب لرقمين عشريين.

```js
  const repairShare =
    blockTotalMinorRepair === null
      ? totalCnt > 0 ? 1 : null
      : blockTotalMinorRepair > 0 ? round4(minorDur / blockTotalMinorRepair) : null;
```
- **نصيب وقت الإصلاح:**
  - لو مفيش إجمالي (حالة `overall` أو صف الإجمالي، `null`) ← النصيب 100% (`1`) لو فيه أعطال.
  - غير كده ← دقايق Minor للمجموعة ÷ إجمالي Minor للجدول (4 أرقام عشرية، يعني نسبة زي `0.3125` = 31.25%).

```js
  return {
    group_id, group_label, is_active, total_count: totalCnt, total_duration: totalDur,
    repair_time: { minor_only: minorDur, all_breakdowns: totalDur, share: repairShare },
    mttr: { minor_only: mttrMinor, major_only: mttrMajor, all_breakdowns: totalCnt > 0 ? round2(totalDur / totalCnt) : null },
    mtbf: { minor_only: mtbfMinor, major_only: mtbfMajor, all_breakdowns: totalCnt > 0 ? round2((availableMinutes - totalDur) / totalCnt) : null },
    major: { duration, count, mttr, mtbf, share: majorCnt / totalCnt },
    minor: { duration, count, mttr, mtbf, share: minorCnt / totalCnt },
    production_effect: { duration, count, share }, no_production_effect: { duration, count, share },
  };
```
- كائن فيه كل الأعمدة الـ 16 للجدول (والواجهة بتختار تعرض Summary أو Full).
- فيه كمان نسخة `all_breakdowns` (على كل الأعطال) للمرجعية.
- `share` في Major/Minor = نسبة **العدد** (مثلًا 25% من الأعطال Major). وفي الإنتاج = نسبة الأعطال اللي أثّرت.

> ### 🔢 مثال رقمي كامل
> أبريل 2024: 30 يوم، إجازة 2 ← 28 يوم تشغيل ← **الدقايق المتاحة = 28 × 24 × 60 = 40,320**.
>
> الأعطال: 4 أعطال Minor مدتها 60 + 90 + 120 + 30 = **300 دقيقة**، وعطل Major واحد 400 دقيقة.
> - Repair Time (Minor) = **300 دقيقة**.
> - MTTR = 300 ÷ 4 = **75 دقيقة** (العطل البسيط بياخد في المتوسط ساعة وربع يتصلح).
> - MTBF = (40,320 − 300) ÷ 4 = 40,020 ÷ 4 = **10,005 دقيقة** (≈ 6.9 يوم بين كل عطل والتاني).
> - نسبة Major = 1 ÷ 5 = **20%**، Minor = **80%**.
> - لو المصنع "أ" منهم عنده Minor بـ 120 دقيقة ← نصيبه من وقت الإصلاح = 120 ÷ 300 = **40%**.
> - ولو حبينا نعبّر عن **الإتاحة كنسبة** بنفس الأرقام: (المتاح − الإصلاح) ÷ المتاح = 40,020 ÷ 40,320 ≈ **99.26%** (الباك إند بيرجّع الدقايق المتاحة ووقت الإصلاح، وأي نسبة إتاحة بتظهر في الواجهة مبنية على الرقمين دول).

### `buildTotals`, `round2`, `round4` (سطور 129-149)
- `buildTotals`: بتنادي `computeMetrics` على **كل** الأعطال (بإجمالي `null` يعني نصيب 100%) وترجّع ملخص صف الإجمالي: العدد، المدة، Repair Time/MTTR/MTBF للـ Minor، وكائنات major/minor/production.
- `round2(n)`: `Math.round(n*100)/100` (مثلًا 75.456 ← 75.46). `round4`: نفس الفكرة بـ 4 أرقام للنسب.

### `GET /api/analysis/years` (سطور 154-171)
```js
      const rows = await db.all(`SELECT DISTINCT CAST(substr(breakdown_date, 1, 4) AS INTEGER) AS y
         FROM breakdowns WHERE status = 'active' ORDER BY y DESC`);
      const currentYear = new Date().getFullYear();
      const dataYears = rows.map((r) => Number(r.y)).filter(Boolean);
      const defaultYear = dataYears[0] || currentYear;
      const set = new Set(dataYears); set.add(currentYear);
      const years = Array.from(set).sort((a, b) => b - a);
      res.json({ years, current_year: currentYear, default_year: defaultYear });
```
- بيطلع السنين اللي فيها أعطال (أول 4 حروف من التاريخ). `substr` و `CAST` شغالين على القاعدتين.
- **`default_year` = أحدث سنة فيها بيانات** (مش السنة الحالية). ليه؟ البيانات الحقيقية 2024، فلو فتحنا على 2026 الصفحة هتطلع فاضية. ده هو "auto-defaults to latest year with data".
- القائمة فيها السنة الحالية دايمًا حتى لو مفيش بيانات (علشان تقدر تختارها) مرتبة تنازليًا.

### `GET /api/analysis/up-to-date` (سطور 173-243) — "حتى تاريخه" و "كل السنين"
```js
      const yearParam = String(req.query.year || '');
      const isAllTime = yearParam.toLowerCase() === 'all';
      const groupBy = String(req.query.group_by || 'plant');
      // Run independent lookups in parallel (one network round-trip instead of two)
      const [settings, daysOff] = await Promise.all([getSettings(db), createDaysOffLookup(db)]);
      const today = req.query.as_of ? String(req.query.as_of) : getTodayDateString();
```
- `year=all` ← وضع **كل السنين**.
- ⚡ الإعدادات وجدول الإجازات في نفس الوقت (`Promise.all`).
- `as_of`: تقدر تحدد "النهارده" يدويًا (مفيد للاختبارات أو لعرض الوضع في تاريخ معيّن).

**فرع "كل السنين" (سطور 187-214):**
```js
        const bounds = await db.get(`SELECT MIN(breakdown_date) AS min_d, MAX(breakdown_date) AS max_d FROM breakdowns WHERE status = 'active'`);
        const minYear = ...; const maxYear = ...;
        const from = `${minYear}-01-01`;
        const to = maxYear >= currentYear ? today : `${maxYear}-12-31`;
        for (let y = minYear; y <= maxYear; y++) {
          const r = getUpToDateRange(y, today);
          const a = daysOff.forUpToDate(y, r.from, r.to, settings.hours_per_day);
          totalCalDays += a.calendar_days; totalDaysOff += a.days_off;
        }
        avail = { calendar_days, days_off, working_days, available_minutes: Math.round(workingDays * hours * 60) };
        records = await db.all(`SELECT * FROM breakdowns WHERE status = 'active'`);
```
- الفترة من 1 يناير لأقدم سنة فيها بيانات، لحد آخر سنة (أو النهارده لو آخر سنة هي الحالية).
- الدقايق المتاحة = مجموع أيام كل سنة (حتى تاريخه لو السنة الحالية) ناقص مجموع إجازاتها — **من الذاكرة** بفضل `createDaysOffLookup` (قبل كده كان استعلام لكل سنة).
- الأعطال: كل الأعطال النشطة.

**فرع سنة محددة (سطور 215-225):**
- الفترة بـ `getUpToDateRange` (من 1 يناير لحد النهارده لو السنة الحالية، أو السنة كاملة).
- الإتاحة بـ `daysOff.forUpToDate`.
- الأعطال النشطة اللي `breakdown_date` بتاعها جوه الفترة.

```js
      const overall = (await computeBlock(db, records, avail.available_minutes, 'overall', settings)).rows[0];
      const block = await computeBlock(db, records, avail.available_minutes, groupBy, settings);
      res.json({ mode: 'up-to-date', year: yearOut, range, availability: avail, group_by: groupBy, overall, rows: block.rows, totals: block.totals });
```
- `overall`: صف "For All Utilities" (شريط الأداء العلوي في الصفحة).
- `block`: جدول التجميع المطلوب + الإجمالي.
- الرد فيه كمان `availability` (أيام التقويم والإجازة والتشغيل والدقايق المتاحة) علشان الواجهة تعرضها.

### `GET /api/analysis/monthly` (سطور 245-283) — "شهري"
```js
      const year = Number(req.query.year) || now.getFullYear();
      const month = Math.min(12, Math.max(1, Number(req.query.month) || now.getMonth() + 1));
      ...
      const from = `${year}-${mm}-01`;
      const to = `${year}-${mm}-${String(calDays).padStart(2, '0')}`;
      const avail = daysOff.forMonth(year, month, settings.hours_per_day);
      const records = await db.all(`SELECT * FROM breakdowns WHERE status = 'active' AND breakdown_date >= ? AND breakdown_date <= ?`, [from, to]);
```
- الشهر محصور بين 1 و12 (افتراضيًا الشهر الحالي).
- الفترة من أول يوم لآخر يوم في الشهر (`calDays`).
- الإتاحة للشهر ده بس (أيام الشهر − إجازته).
- **الفرق الجوهري بين "حتى تاريخه" و "شهري":** نفس المعادلات بالظبط، بس الفترة والدقايق المتاحة مختلفين. "حتى تاريخه" = تراكمي من أول السنة، "شهري" = شهر واحد.
- نفس الحسابات (`overall` + `block`) والرد فيه اسم الشهر بالعربي.

### `GET /api/analysis/duplicates` (سطور 285-382) — الأعطال المتكررة
```js
      const conditions = [`b.status = 'active'`];
      if (year) { conditions.push(`substr(b.breakdown_date, 1, 4) = ?`); params.push(String(year)); }
      if (machine_type_id) { conditions.push(`b.machine_type_id = ?`); ... }
      if (q) { conditions.push(`(b.machine_name LIKE ? OR b.description LIKE ? OR b.unique_key LIKE ?)`); ... }
      const dupKeys = await db.all(
        `SELECT b.unique_key, COUNT(*) AS occurrences FROM breakdowns b ${where}
         GROUP BY b.unique_key HAVING COUNT(*) > 1 ORDER BY occurrences DESC`, params);
```
- فلاتر: السنة، نوع الماكينة، بحث نصي.
- **اكتشاف التكرار:** نجمّع حسب `unique_key` (المطبّع) ونختار اللي اتكرر **أكتر من مرة** (`HAVING COUNT(*) > 1`).

```js
      const notesRows = await db.all(`SELECT unique_key, root_cause_action_plan FROM duplicate_notes`);
      const notesMap = Object.fromEntries(notesRows.map((n) => [n.unique_key, n.root_cause_action_plan]));
```
- ملاحظات "السبب الجذري وخطة العمل" لكل المفاتيح في خريطة للبحث السريع.

```js
      // PERFORMANCE: fetch the history of ALL repeated keys in ONE query
      // (previously one query per repeated key = N+1 round-trips).
      const recordsByKey = new Map();
      if (dupKeys.length > 0) {
        const keyList = dupKeys.map((dk) => dk.unique_key);
        const recParams = [...keyList];
        let recWhere = `WHERE b.status = 'active' AND b.unique_key IN (${keyList.map(() => '?').join(',')})`;
        if (year) { recWhere += ` AND substr(b.breakdown_date, 1, 4) = ?`; recParams.push(String(year)); }
        const allRecs = await db.all(`SELECT b.id, b.unique_key, b.breakdown_date, ... FROM breakdowns b JOIN ... ${recWhere}
           ORDER BY b.breakdown_date DESC, b.id DESC`, recParams);
        for (const r of allRecs) {
          const { unique_key: k, ...rest } = r;
          if (!recordsByKey.has(k)) recordsByKey.set(k, []);
          recordsByKey.get(k).push({ ...rest, duration_minutes: Number(r.duration_minutes), classification: classifyBreakdown(...) });
        }
      }
```
- ⚡ **تحسين أداء حديث (حل مشكلة N+1):** قبل كده كان فيه استعلام **لكل مفتاح متكرر** (لو 40 عطل متكرر = 40 رحلة لقاعدة البيانات). دلوقتي استعلام **واحد** بـ `IN (?, ?, ?, ...)` بيجيب سجل كل المفاتيح مرة واحدة، وبعدين بنوزّعهم في `Map` حسب المفتاح.
- `keyList.map(() => '?').join(',')`: بيعمل عدد علامات `?` بعدد المفاتيح (آمن، والقيم نفسها بتروح كـ params).
- كل سجل بياخد تصنيفه، ومرتبين من الأحدث.

```js
      for (const dk of dupKeys) {
        const records = recordsByKey.get(dk.unique_key) || [];
        const totalDuration = records.reduce((s, r) => s + r.duration_minutes, 0);
        groups.push({ unique_key, occurrences, total_duration: totalDuration,
          machine_name: records[0]?.machine_name ?? '', machine_type_name: ..., sample_description: records[0]?.description ?? '',
          root_cause_action_plan: notesMap[dk.unique_key] ?? '', records });
      }
      groups.sort((a, b) => a.machine_type_name.localeCompare(b.machine_type_name, 'ar') || b.occurrences - a.occurrences);
      res.json({ summary: { repeated_faults: groups.length, total_records: totalRecords }, groups });
```
- لكل مفتاح متكرر "مجموعة": عدد مرات التكرار، إجمالي الدقايق الضايعة، اسم الماكينة ونوعها، عينة من الوصف (أحدث كتابة)، الملاحظة، والسجل الكامل.
- الترتيب: أبجديًا بنوع الماكينة (بترتيب عربي `'ar'`)، وجوه كل نوع الأكتر تكرارًا الأول.
- الملخص: عدد الأعطال المتكررة، وإجمالي السجلات.

### `PUT /api/analysis/duplicates/note` (سطور 384-401)
```js
      await db.run(
        `INSERT INTO duplicate_notes (unique_key, root_cause_action_plan, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT(unique_key) DO UPDATE SET root_cause_action_plan = excluded.root_cause_action_plan, updated_at = CURRENT_TIMESTAMP`,
        [uniqueKey, note]);
```
- حفظ "السبب الجذري وخطة العمل" لعطل متكرر.
- **Upsert حقيقي:** لو مفيش ملاحظة ← إضافة، لو موجودة ← تحديث. الصيغة `ON CONFLICT ... DO UPDATE ... excluded.` شغالة على Postgres **وكمان** SQLite الحديث، فمش محتاجة فرعين.
- `unique_key` مطلوب.

### `GET /api/analysis/trend` (سطور 403-460) — منحنى الاتجاه الشهري
```js
      const filterConditions = [`status = 'active'`];
      if (entityType !== 'overall' && entityId && GROUP_CONFIG[entityType]) {
        filterConditions.push(`${GROUP_CONFIG[entityType].fk} = ?`); filterParams.push(entityId);
      }
      const range = getUpToDateRange(year);
      const utdAvail = daysOff.forUpToDate(year, range.from, range.to, settings.hours_per_day);
      const allYearRecords = await db.all(`SELECT * FROM breakdowns WHERE ${baseWhere} AND breakdown_date >= ? AND breakdown_date <= ?`,
        [...filterParams, `${year}-01-01`, `${year}-12-31`]);
      const utdRecords = allYearRecords.filter((r) => r.breakdown_date >= range.from && r.breakdown_date <= range.to);
      const utdMetrics = computeMetrics(entityId, 'Up-to-date', utdRecords, utdAvail.available_minutes, null, settings);
```
- اختياريًا لكيان معيّن (مصنع/ماكينة/...) أو للكل.
- **استعلام واحد** لكل أعطال السنة، وبعدين الفلترة في الذاكرة لـ "حتى تاريخه" وللشهور.
- مؤشرات "حتى تاريخه" (الخط الأفقي المرجعي في الرسم: Monthly vs UTD).

```js
      for (let m = 1; m <= 12; m++) {
        const prefix = `${year}-${mm}`;
        const avail = daysOff.forMonth(year, m, settings.hours_per_day);
        const recs = allYearRecords.filter((r) => String(r.breakdown_date).startsWith(prefix));
        const met = computeMetrics(...);
        months.push({ month: m, month_name_ar, mttr: met.mttr.minor_only, mtbf: met.mtbf.minor_only, repair_time, total_count, major_count, minor_count });
      }
```
- لكل شهر: الأعطال اللي تاريخها بيبدأ بـ `YYYY-MM`، والإتاحة من الذاكرة (⚡ كانت 12 استعلام)، ثم MTTR/MTBF/Repair والأعداد. ده اللي بيرسم الرسم البياني متعدد الخطوط.

### `GET /api/analysis/compare` (سطور 462-732) — صفحة المقارنة

```js
      const mode = String(req.query.mode || 'years'); // 'years' | 'technician' | 'machine'
      const [settings, daysOff] = await Promise.all([getSettings(db), createDaysOffLookup(db)]);
      // Cached once per request (was re-queried for every timeline year)
      let boundsPromise = null;
      const getBounds = () => { if (!boundsPromise) boundsPromise = db.get(`SELECT MIN(...), MAX(...) ...`); return boundsPromise; };
```
- 3 أوضاع: سنة مقابل سنة، لكل فني، لكل ماكينة.
- ⚡ `getBounds`: حدود البيانات (أقدم وأحدث تاريخ) بتتجاب **مرة واحدة** لكل طلب وتتخزن كـ Promise (كانت بتتجاب لكل سنة في الـ timeline).

**`getAvailabilityForPeriod(yearParam, monthParam)` (سطور 480-517):** دالة داخلية بتحدد الفترة والدقايق المتاحة:
- `year = all` ← كل السنين (نفس منطق `up-to-date`).
- سنة + شهر ← الشهر ده (`forMonth`).
- سنة بس ← "حتى تاريخه" للسنة دي (`forUpToDate`).
- بترجع `{ from, to, available_minutes, working_days }`.

**وضع `years` (سطور 519-607):**
```js
        const yearA = Number(req.query.year_a) || new Date().getFullYear() - 1;
        const yearB = Number(req.query.year_b) || new Date().getFullYear();
        const month = req.query.month ? Number(req.query.month) : null;
        const extraWhere = entityType !== 'overall' && entityId && GROUP_CONFIG[entityType] ? ` AND ${GROUP_CONFIG[entityType].fk} = ?` : '';
        const [periodA, periodB] = await Promise.all([getAvailabilityForPeriod(yearA, month), getAvailabilityForPeriod(yearB, month)]);
        const [recsA, recsB] = await Promise.all([ db.all(... periodA ...), db.all(... periodB ...) ]);
        const metricsA = computeMetrics(yearA, String(yearA), recsA, periodA.available_minutes, null, settings);
        const metricsB = computeMetrics(yearB, ...);
```
- افتراضيًا السنة اللي فاتت مقابل السنة الحالية (مثلًا 2024 vs 2025).
- فلتر شهر اختياري (يقارن مارس 2024 بمارس 2025)، وفلتر نطاق اختياري (مصنع/ماكينة/...).
- ⚡ أعطال السنتين بتتجاب **بالتوازي**.
- `computeMetrics` لكل سنة بيطلع **Major و Minor منفصلين** (العدد، المدة، النسبة، MTTR، MTBF)؛ والواجهة بتحسب الفرق `Δ`.

```js
        const [allRecsA, allRecsB] = await Promise.all([
          month ? db.all(... السنة A كاملة ...) : recsA,
          month ? db.all(... السنة B كاملة ...) : recsB,
        ]);
        for (let m = 1; m <= 12; m++) { ... a_count, b_count, a_major, b_major, a_minor, b_minor, a_mttr, b_mttr, a_mtbf, b_mtbf, a_repair, b_repair }
```
- للرسم الشهري جنب بعض محتاجين السنتين **كاملين**. لو مفيش فلتر شهر، الأعطال اللي اتجابت أصلًا كافية (إعادة استخدام بدل استعلام جديد). لو فيه فلتر شهر، نجيب السنة كاملة.
- لكل شهر نحسب مؤشرات السنتين جنب بعض.

**وضع `technician` / `machine` (سطور 609-728):**
```js
      const cfg = GROUP_CONFIG[mode];
      if (!cfg) return res.status(422).json({ error: { code: 'VALIDATION_FAILED', message: 'Invalid compare mode.' } });
      const yearParam = String(req.query.year || 'all');
      const period = await getAvailabilityForPeriod(yearParam, monthParam);
      const rawIds = String(req.query.ids || '').split(',').map((x) => Number(x.trim())).filter((n) => Number.isInteger(n) && n > 0);
```
- الوضع لازم يكون `technician` أو `machine` (أو أي مفتاح في `GROUP_CONFIG`)، غير كده `422`.
- الفترة افتراضيًا **كل السنين**.
- `ids`: الفنيين/الماكينات اللي المستخدم اختارهم (multi-select) — بننضّفهم لأرقام صحيحة موجبة فقط.

```js
      const periodRecsPromise = db.all(`SELECT * FROM breakdowns WHERE status = 'active' AND breakdown_date >= ? AND breakdown_date <= ?`, [period.from, period.to]);
      if (rawIds.length > 0) {
        [entities, allPeriodRecs] = await Promise.all([ db.all(`SELECT id, name, is_active FROM ${cfg.table} WHERE id IN (...)`, rawIds), periodRecsPromise ]);
      } else {
        // Default: top 5 entities by breakdown count in the selected period
        [entities, allPeriodRecs] = await Promise.all([ db.all(`SELECT e.id, e.name, e.is_active, COUNT(b.id) AS cnt FROM ... GROUP BY ... ORDER BY cnt DESC LIMIT 5`, ...), periodRecsPromise ]);
      }
```
- ⚡ استعلام الأعطال بيبدأ فورًا (`periodRecsPromise` من غير `await`) وبيتنفذ **بالتوازي** مع استعلام الكيانات.
- لو المستخدم ما اختارش حد ← **أعلى 5** (أكتر فنيين/ماكينات عندهم أعطال في الفترة) كاختيار افتراضي مفيد.

```js
      let blockMinorTotal = 0;
      for (const r of allPeriodRecs) { if (Minor) blockMinorTotal += dur; }
      const yearsInPeriod = Array.from(new Set(allPeriodRecs.map((r) => Number(String(r.breakdown_date).slice(0, 4))).filter(Boolean))).sort((a, b) => a - b);
      for (const e of entities) {
        const eRecs = allPeriodRecs.filter((r) => Number(r[cfg.fk]) === Number(e.id));
        const metrics = computeMetrics(e.id, e.name, eRecs, period.available_minutes, blockMinorTotal, settings, Boolean(e.is_active));
```
- `blockMinorTotal`: إجمالي Minor للفترة كلها، علشان نصيب كل فني/ماكينة من وقت الإصلاح يتحسب نسبةً **للكل** (مش للمختارين بس).
- `yearsInPeriod`: السنين الموجودة في البيانات (للـ timeline السنوي).
- لكل كيان: أعطاله ومؤشراته (Major وMinor منفصلين).

```js
        if (yearParam.toLowerCase() === 'all') {
          for (const y of yearsInPeriod) {
            const yrPeriod = await getAvailabilityForPeriod(y, null);
            const yRecs = eRecs.filter((r) => String(r.breakdown_date).startsWith(`${y}-`));
            ... timeline.push({ label: String(y), total_count, major_count, minor_count, major_duration, minor_duration, mttr, mtbf });
          }
        } else {
          for (let m = 1; m <= 12; m++) { ... daysOff.forMonth(...) ... timeline.push({ month: m, label: ARABIC_MONTHS[m - 1], ... }); }
        }
        items.push({ ...metrics, timeline });
```
- **الـ Timeline** (اللي بيظهر لما تفتح صف فني/ماكينة):
  - لو "كل السنين" ← سطر لكل سنة (`getAvailabilityForPeriod(y)` دلوقتي من الذاكرة بالكامل، مفيش استعلام).
  - لو سنة محددة ← سطر لكل شهر من 12.
- الرد: الوضع، الفترة، وقائمة الكيانات بمؤشراتها والـ timeline.

### `GET /api/analysis/export` (سطور 734-749) — تصدير Excel (أدمن فقط)
```js
  router.get('/export', requireAdmin, async (req, res, next) => {
      const settings = await getSettings(db);
      const { buf, filename } = await buildFullExcelWorkbook(db, settings, { yearParam: req.query.year, monthParam: req.query.month });
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(buf);
```
- `requireAdmin`: المهندس بياخد `403`.
- بيبني الملف في `exportWorkbook.js` (شرحه تحت) ويرجّعه كـ Buffer.
- `Content-Type` الخاص بملفات `.xlsx`، و `Content-Disposition: attachment` بيخلّي المتصفح **ينزّل** الملف بالاسم المحدد بدل ما يحاول يعرضه.
- (التوكن هنا بييجي غالبًا في `?token=` لأن التحميل بيتم بفتح الرابط مباشرة، زي ما شرحنا في `requireAuth`).

---

## `server/src/routes/settings.js`

**دوره:** حاجتين: (1) قراءة وتعديل **إعدادات الحساب** (حد التصنيف، قاعدة الحد، ساعات اليوم)، و (2) **استيراد شيت Excel** الأصلي (أدمن فقط) على مرحلتين: **تجربة (dry-run)** ثم **تنفيذ (commit)**.

```js
// سطور 1-11
import multer from 'multer';
import XLSX from 'xlsx';
import { logAudit } from '../db.js';
import { requireAdmin } from '../auth.js';
import { ApiError, ARABIC_MONTHS, buildUniqueKey, getSettings } from '../rules.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
});
```
- `multer`: بيستقبل الملف المرفوع (`multipart/form-data`).
- `memoryStorage()`: الملف بيتحفظ **في الذاكرة** (Buffer) مش على الهارد. ده ضروري على Vercel لأن مفيش هارد دائم، وكمان أأمن (مفيش ملفات بتتساب).
- حد أقصى 15 ميجا.

### `excelSerialToIsoDate` (سطور 13-28)
```js
function excelSerialToIsoDate(val) {
  if (val == null || val === '') return null;
  if (typeof val === 'number') {
    const d = XLSX.SSF.parse_date_code(val);
    if (!d) return null;
    return `${String(d.y).padStart(4, '0')}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}`;
  }
  const s = String(val).trim();
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return iso[0];
  const d = new Date(s);
  if (!Number.isNaN(d.getTime())) return `${yyyy}-${mm}-${dd}`;
  return null;
}
```
- Excel بيخزن التواريخ كـ **رقم** (عدد الأيام من 1900؛ مثلًا `45292` = 1 يناير 2024). الدالة بتحوّل أي شكل للتاريخ لـ `YYYY-MM-DD`:
  - رقم ← `XLSX.SSF.parse_date_code` بيفكه لسنة/شهر/يوم.
  - نص بصيغة ISO ← أول 10 حروف.
  - أي نص تاني ← محاولة فهمه كتاريخ.
  - فشل ← `null`.

### `GET /api/settings` (سطور 33-39)
- يرجّع الإعدادات الحالية من `getSettings` (متاح للأدمن والمهندس).

### `PUT /api/settings` (سطور 41-77)
```js
      const current = await getSettings(db);
      const threshold = req.body?.classification_threshold_minutes !== undefined ? Number(...) : current.classification_threshold_minutes;
      const boundary = req.body?.classification_boundary_rule !== undefined ? String(...).toLowerCase() : current.classification_boundary_rule;
      const hoursPerDay = req.body?.hours_per_day !== undefined ? Number(req.body.hours_per_day) : current.hours_per_day;
```
- تعديل جزئي: أي إعداد مش مبعوث بياخد قيمته الحالية.

```js
      if (Number.isNaN(threshold) || threshold < 1 || threshold > 100000) throw ... 'classification_threshold_minutes'
      if (!['minor', 'major'].includes(boundary)) throw ... 'classification_boundary_rule'
      if (Number.isNaN(hoursPerDay) || hoursPerDay <= 0 || hoursPerDay > 24) throw ... 'hours_per_day'
```
- الحد: رقم موجب (1 لـ 100,000 دقيقة).
- قاعدة الحد: `minor` أو `major` بس.
- ساعات اليوم: أكبر من 0 ولحد 24 (مثلًا 16 لو المصنع شغال ورديتين).

```js
      const upsertSql = `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP`;
      await db.run(upsertSql, ['classification_threshold_minutes', String(Math.round(threshold))]);
      await db.run(upsertSql, ['classification_boundary_rule', boundary]);
      await db.run(upsertSql, ['hours_per_day', String(hoursPerDay)]);
      const updated = await getSettings(db);
      await logAudit(db, 'settings', null, 'update', current, updated);
```
- Upsert لكل إعداد (الحد بيتقرّب لرقم صحيح).
- يسجّل التغيير بالقديم والجديد.
- **الأثر:** بما إن التصنيف بيتحسب وقت القراءة، تغيير الحد من 300 لـ 240 مثلًا **بيعيد تصنيف كل الأعطال التاريخية فورًا** في كل الصفحات. وتغيير ساعات اليوم بيغيّر الدقايق المتاحة وبالتالي MTBF. (التصنيف عمره ما بيمنع حفظ عطل).

### `POST /api/import/excel` (سطور 79-333) — الاستيراد (أدمن فقط)

```js
  router.post('/import/excel', requireAdmin, upload.single('file'), async (req, res, next) => {
      if (!req.file) throw new ApiError(422, 'VALIDATION_FAILED', 'Please upload an .xlsx file.', 'file');
      const mode = String(req.body?.mode || req.query?.mode || 'dry_run');
      const wb = XLSX.read(req.file.buffer, { type: 'buffer' });
      const firstSheetName = wb.SheetNames[0];
      const ws = wb.Sheets[firstSheetName];
      const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: null, raw: true });
```
- الترتيب: `requireAdmin` الأول (المهندس بياخد `403` قبل حتى ما الملف يترفع) ← `upload.single('file')` يستقبل ملف واحد اسمه `file`.
- **`mode` الافتراضي `dry_run`** (أمان: لو نسيت تحدد، مش هيضيف حاجة).
- يقرا الملف ويشتغل على **أول شيت** (Breakdown Log في الشيت الأصلي).
- `header: 1`: كل صف مصفوفة خلايا (مش كائنات)، `defval: null` للخلايا الفاضية، `raw: true` القيم الخام (التواريخ أرقام).

```js
      let headerIdx = -1;
      for (let i = 0; i < Math.min(rows.length, 10); i++) {
        const line = (rows[i] || []).map((c) => String(c ?? '').trim());
        if (line.some((c) => c.includes('المصنع') || c.toLowerCase() === 'plant')) { headerIdx = i; break; }
      }
      if (headerIdx === -1) throw ... 'Could not locate breakdown header row in the first worksheet.'
```
- **اكتشاف صف العناوين تلقائيًا:** بيدوّر في أول 10 صفوف على صف فيه "المصنع" أو "plant". ده لأن الشيت ممكن يكون فوقه عنوان أو صفوف فاضية.

```js
      const headers = rows[headerIdx].map((c) => String(c ?? '').trim());
      const findCol = (...patterns) => headers.findIndex((h) => patterns.some((p) => h.toLowerCase().includes(p.toLowerCase())));
      const colSerial = findCol('م', 'serial', 'no.');
      const colPlant = findCol('المصنع', 'plant');
      const colDate = findCol('التاريخ', 'date');
      ... colDept, colType ('نوع المعدة'), colMachine ('رقم المعدة'), colTech ('المسئول'), colDesc ('توصيف العطل'),
          colDur ('مدة العطل'), colSol ('الحل'), colProd ('هل أثر'), colProdDur ('مدة التأثير')
      const colDoYear = headers.findIndex((h) => h.toLowerCase() === 'year');
      const colDoMonth = headers.findIndex((h) => h.toLowerCase() === 'month');
      const colDoOff = headers.findIndex((h) => h.toLowerCase().includes('day off'));
```
- `findCol`: يلاقي رقم العمود اللي عنوانه **بيحتوي** على أي كلمة من الكلمات (عربي أو إنجليزي، مش حساس للحالة). كده الاستيراد بيشتغل حتى لو ترتيب الأعمدة اتغيّر أو العنوان فيه كلام زيادة.
- لكل عمود مهم سطر بنفس الشكل؛ رقم `-1` يعني العمود مش موجود.
- آخر 3 أعمدة: جدول **أيام الإجازة** اللي في الشيت الأصلي جنب جدول الأعطال (Year / Month / Day off).

```js
      for (let r = headerIdx + 1; r < rows.length; r++) {
        const row = rows[r] || [];
        if (colDoYear >= 0 && colDoMonth >= 0 && colDoOff >= 0) {
          const dy = Number(row[colDoYear]);
          const dmRaw = String(row[colDoMonth] ?? '').trim();
          const dOff = row[colDoOff];
          if (dy >= 2000 && dy <= 2100 && dmRaw && dOff !== null && dOff !== '') {
            const mIdx = ARABIC_MONTHS.indexOf(dmRaw);
            const mNum = mIdx >= 0 ? mIdx + 1 : Number(dmRaw);
            if (mNum >= 1 && mNum <= 12 && Number(dOff) > 0) daysOffRows.push({ year: dy, month: mNum, days_off: Number(dOff) });
          }
        }
```
- لكل صف بعد العناوين: الأول نشوف لو فيه بيانات إجازة (سنة سليمة + شهر + أيام > 0).
- الشهر ممكن يكون مكتوب بالعربي ("ابريل") ← نلاقيه في `ARABIC_MONTHS` ونحوّله لرقم (4)، أو مكتوب رقم مباشرة.

```js
        const plant = ...; const machine = ...; const desc = ...;
        if (!plant && !machine && !desc.trim()) continue;
        const dept = ...; const mType = ...; const tech = ...;
        const bDate = colDate >= 0 ? excelSerialToIsoDate(row[colDate]) : null;
        const rawDur = colDur >= 0 ? row[colDur] : null;
        const duration = rawDur === null || rawDur === '' ? null : Math.round(Number(rawDur));
        const solution = ...;
        const prodRaw = ...;
        const prodEffect = prodRaw === 'نعم' || prodRaw.toLowerCase() === 'yes' || prodRaw === 'true';
        const prodMin = ... Math.round(Number(row[colProdDur])) : 0;
        const serial = ...;
```
- الصف الفاضي (مفيهوش مصنع ولا ماكينة ولا وصف) بيتخطى.
- قراءة كل خلية مع `trim`.
- التاريخ بيتحوّل بالدالة اللي فوق.
- المدة رقم مقرّب (أو `null` لو فاضية). **ملاحظة:** في الشيت الأصلي المدة مكتوبة جاهزة (مفيش وقت بداية ونهاية)، فبتتاخد زي ما هي.
- "هل أثّر على الإنتاج": `نعم` / `yes` / `true` ← أثّر.

```js
        if (!bDate) { issues.push({ row: r + 1, type: 'missing_date', message: 'Missing or invalid breakdown date' }); continue; }
        if (duration === null || Number.isNaN(duration)) issues.push({ row: r + 1, type: 'missing_duration', message: 'Missing duration (imported as 0 min)' });
```
- **المشاكل (issues):**
  - من غير تاريخ ← الصف **بيتشال** من الاستيراد (لأن مينفعش نحسبه على أي فترة) وبيتسجل كمشكلة برقم الصف في Excel (`r + 1` لأن Excel بيعدّ من 1).
  - من غير مدة ← بيتستورد بـ **0 دقيقة** مع تحذير.

```js
        if (plant) plantsSet.add(plant); ... (dept, mType, machine, tech)
        parsed.push({
          legacy_serial: Number.isNaN(serial) ? null : serial,
          plant, dept: dept || 'عام', mType: mType || 'أخرى', machine, tech: tech || 'غير محدد',
          breakdown_date: bDate,
          duration_minutes: duration === null || Number.isNaN(duration) ? 0 : Math.max(0, duration),
          description: desc || '—', solution,
          production_effect: prodEffect ? 1 : 0,
          production_effect_minutes: prodEffect ? Math.max(0, prodMin || 0) : 0,
        });
```
- `Set`s بتجمع الأسماء **الفريدة** للمصانع والأقسام والأنواع والماكينات والفنيين (علشان نعرف كام واحد جديد).
- قيم افتراضية للخانات الفاضية: القسم "عام"، النوع "أخرى"، الفني "غير محدد"، الوصف "—".
- المدة مش أقل من صفر، ودقايق الإنتاج صفر لو ما أثّرش.

#### مرحلة التجربة `dry_run` (سطور 197-213)
```js
      if (mode === 'dry_run') {
        return res.json({ mode: 'dry_run', sheet: firstSheetName,
          counts: { breakdowns, plants, departments, machine_types, machines, technicians, days_off_entries },
          issues: issues.slice(0, 50), total_issues: issues.length });
      }
```
- **ما بيكتبش أي حاجة في قاعدة البيانات.** بيرجّع ملخص: "هيتضاف 318 عطل، 7 مصانع، 67 ماكينة... وفيه 3 مشاكل" + أول 50 مشكلة بالتفصيل.
- الأدمن بيراجع، ولو تمام يدوس "Commit" فالواجهة تبعت نفس الملف بـ `mode=commit`.

#### مرحلة التنفيذ `commit` (سطور 215-313) — كلها جوه Transaction
```js
      await db.transaction(async (tx) => {
        const ensureRef = async (table, name) => {
          await tx.insertIgnore(`INSERT INTO ${table} (name) VALUES (?)`, [name]);
          const r = await tx.get(`SELECT id FROM ${table} WHERE name = ?`, [name]);
          return r.id;
        };
        const plantIds = new Map(); for (const p of plantsSet) plantIds.set(p, await ensureRef('plants', p));
        ... (deptIds, typeIds)
```
- **كل الاستيراد transaction واحدة:** لو أي صف فشل، **كل حاجة بتترجع** وقاعدة البيانات تفضل زي ما كانت.
- `ensureRef`: "هات `id` الاسم ده، ولو مش موجود ضيفه". `insertIgnore` ما بيكررش لو موجود. يعني الاستيراد بيعيد استخدام المصانع/الأقسام الموجودة بالاسم.
- `Map` من الاسم للـ `id` علشان ما نستعلمش تاني لكل صف.

```js
        const machineStats = new Map();
        for (const rec of parsed) {
          if (!rec.machine || machineStats.has(rec.machine)) continue;
          machineStats.set(rec.machine, { plant: rec.plant, dept: rec.dept, type: rec.mType });
        }
        const machineIds = new Map();
        for (const m of machinesSet) {
          const st = machineStats.get(m);
          await tx.insertIgnore(`INSERT INTO machines (name, plant_id, department_id, machine_type_id) VALUES (?, ?, ?, ?)`, [m, ...ids]);
          const mr = await tx.get('SELECT id FROM machines WHERE name = ?', [m]);
          machineIds.set(m, mr.id);
        }
```
- الشيت مفيهوش جدول ماكينات منفصل، فبنستنتج مصنع/قسم/نوع كل ماكينة من **أول ظهور** ليها في الأعطال.
- نضيف الماكينة (لو مش موجودة) ونحفظ الـ `id`.

```js
        const techIds = new Map();
        for (const t of techsSet) { await tx.insertIgnore(`INSERT INTO technicians (name) VALUES (?)`, [t]); ... techIds.set(t, tr.id); }
```
- الفنيين بنفس الطريقة (نوعهم الافتراضي `person` من قاعدة البيانات).

```js
        for (const rec of parsed) {
          if (!rec.plant || !rec.machine) continue;
          const pId = plantIds.get(rec.plant) || (await ensureRef('plants', rec.plant));
          const dId = deptIds.get(rec.dept) || (await ensureRef('departments', rec.dept));
          const tId = typeIds.get(rec.mType) || (await ensureRef('machine_types', rec.mType));
          const mId = machineIds.get(rec.machine);
          const techId = techIds.get(rec.tech) || (await ensureRef('technicians', rec.tech));
          const uKey = buildUniqueKey(rec.machine, rec.description);
          await tx.run(`INSERT INTO breakdowns (legacy_serial, machine_id, ..., unique_key, status, source) VALUES (..., 'active', 'excel_import')`, [...]);
          inserted++;
        }
```
- لكل عطل: لازم يكون ليه مصنع وماكينة (لأنهم `NOT NULL` في الجدول)، وإلا يتخطى.
- `|| ensureRef(...)`: احتياطي للقيم الافتراضية زي "عام" و"أخرى" و"غير محدد" اللي مش في الـ Sets.
- **المفتاح الفريد** بيتبني بنفس التطبيع ← الأعطال المستوردة بتدخل في اكتشاف التكرار مع أعطال السيستم عادي.
- `source = 'excel_import'` و `legacy_serial` = رقم المسلسل الأصلي. مفيش `start_at`/`end_at` (الشيت ما كانش فيه).
- ملاحظة: الاستيراد **ما بيتحققش** إن نفس الشيت اتستورد قبل كده؛ لو استوردت نفس الملف مرتين، الأعطال هتتكرر. علشان كده الـ dry-run مهم للمراجعة قبل التنفيذ.

```js
        for (const d of daysOffRows) {
          const ex = await tx.get(`SELECT id FROM days_off_monthly WHERE plant_id IS NULL AND year = ? AND month = ?`, [d.year, d.month]);
          if (ex) UPDATE ... else INSERT ...
        }
      });
```
- أيام الإجازة: Upsert كإجازات عامة (`plant_id = NULL`)؛ لو الشهر موجود بنحدّث قيمته.

```js
      await logAudit(db, 'import', null, 'excel_import', null, { inserted, daysOffCount: daysOffRows.length });
      res.json({ mode: 'commit', imported: { breakdowns: inserted, plants, departments, machine_types, machines, technicians, days_off_entries }, total_issues });
```
- تسجيل عملية الاستيراد في سجل النشاط (كام عطل اتضاف).
- الرد بعدد اللي اتستورد فعلًا.

---


---

## `server/src/exportWorkbook.js`

**دور الملف:** يبني ملف إكسل كامل (`.xlsx`) من 6 شيتات مطابقة لشيت الشركة الأصلي، مع **معادلات إكسل حية (Live Formulas)** تتحدث لوحدها لو المهندس عدّل أي صف في إكسل، و4 رسوم بيانية حقيقية (Native Excel Charts) مدمجة في شيت الملخص. متاح للـ `admin` فقط عبر `GET /api/analysis/export`.

### دوال مساعدة لإنشاء خلايا إكسل (السطور 11–25)
```js
// L11-25
function numCell(v, z = '#,##0') { return { t: 'n', v: Number(v) || 0, z }; }
function strCell(v) { return { t: 's', v: String(v ?? '') }; }
function fNum(formula, cachedValue, z = '#,##0') {
  if (cachedValue === null || cachedValue === undefined || Number.isNaN(cachedValue)) {
    return { t: 's', f: formula, v: '' };
  }
  return { t: 'n', f: formula, v: Number(cachedValue), z };
}
function fStr(formula, cachedValue) {
  return { t: 's', f: formula, v: String(cachedValue ?? '') };
}
```
- مكتبة SheetJS (`xlsx`) بتمثّل كل خلية كـ object: `t` النوع (`n` رقم، `s` نص)، `v` القيمة، `z` تنسيق العرض (`#,##0` فواصل آلاف، `0.0%` نسبة مئوية)، `f` معادلة إكسل بدون علامة `=`.
- `fNum` و `fStr` بيكتبوا **المعادلة الحية** (`f`) ومعاها **القيمة المحسوبة مسبقًا** (`v` cachedValue) عشان الملف يظهر فيه الأرقام فورًا حتى لو اتفتح في عارض لا يحسب المعادلات، ولما يتفتح في Excel ويحصل تعديل المعادلة تحسب من جديد.

### دالة `calcMetrics` (السطور 27–75)
```js
// L27-75
function calcMetrics(items, availMin, blockTotalMinor, settings) { ... }
```
- بتحسب نفس مقاييس التحليل اللي في `analysis.js` (دقائق وعدد Minor و Major، دقائق وعدد تأثير الإنتاج نعم/لا، نسبة Repair Time، MTTR، MTBF على أساس الـ Minor) عشان تحطها كـ `cachedValue` جوه الخلايا اللي فيها معادلات.

### دالة `buildLiveAnalysisSheet` (السطور 81–274)
بتبني شيت التحليل (سواء UTD أو Monthly) بالكامل بمعادلات إكسل حية:
- **السطور 94–110:** بتجهّز أسماء النطاقات في شيت `'Breakdown Log'` من الصف 3 لحد `logEndRow` (العمود B للمصنع، C للسنة، D للشهر، G للقسم، H للنوع، I للمعدة، J للفني، K للتصنيف، M للمدة، O لتأثير الإنتاج).
- **السطور 112–136:** صفين الميتاداتا في أعلى الشيت:
  - لو **Monthly**: السنة في `A2`، اسم الشهر العربي في `B2`، أيام العمل في `C2` بمعادلة `SUMIFS` من شيت `'Days Off'`، والدقائق المتاحة في `D2` بمعادلة `=C2*24*60`. لو غيرت الشهر في `B2` جوه إكسل، الشيت كله يتحدث تلقائيًا!
  - لو **UTD**: السنة (أو `All`) في `A2`، تاريخ البداية والنهاية، أيام العمل في `D2` (`SUM` أو `SUMIFS` من `'Days Off'`)، والدقائق المتاحة في `E2`.
- **السطور 138–145:** الـ 6 بلوكات بنفس ترتيب الشيت الأصلي: `Plant`، `Department`، `Machine type`، `Machine No.`، `Responsibility` (الفني)، و `All utilities` (الإجمالي).
- **السطور 156–262:** لكل بلوك بتحط:
  1. صفين عناوين (المجموعات الرئيسية الـ 5 ثم أسماء الـ 18 عمود).
  2. `buildCriteria(r, extraPairs)`: بتبني شروط `SUMIFS`/`COUNTIFS`/`AVERAGEIFS` (السنة + الشهر لو شهري + الكيان في `B{r}` + الشرط الإضافي زي `"Minor"` أو `"Major"` أو `"نعم"` أو `"لا"`).
  3. لكل عنصر في البلوك (السطور 203–234):
     - Repair Time: `SUMIFS(المدة, شروط Minor)`
     - `%`: `IFERROR(C{r}/$C${totalRow}, 0)`
     - MTTR: `IFERROR(AVERAGEIFS(المدة, شروط Minor), "")`
     - MTBF: `IFERROR(($D$2 - C{r}) / K{r}, "")` (الدقائق المتاحة ناقص وقت إصلاح الـ Minor مقسوم على عدد الـ Minor)
     - Major / Minor / Production Effect / No Production Effect: كلها `SUMIFS` و `COUNTIFS` و `IFERROR` لحساب النسب بدون `#DIV/0!`.
  4. صف `Total` في آخر كل بلوك (السطور 236–259) بمعادلات `SUM` و `IFERROR`.
  5. بتحفظ `metaCoords[blk.key]` (`startRow, endRow, totalRow`) عشان الرسوم البيانية وشيت الملخص يشاوروا على الصفوف الصح مهما زاد عدد المصانع أو المعدات.

### الدالة الرئيسية `buildFullExcelWorkbook` (السطور 276–690)
- **السطور 284–294 (تحسين سرعة):** بتجيب كل الجداول المرجعية + ملاحظات التكرار + **`createDaysOffLookup(db)`** بالتوازي في `Promise.all` واحد بدل عشرات الاستعلامات الشهرية المتتالية، وبتعرّف دوال `getAvailableMinutesForMonth` و `getAvailableMinutesForUpToDate` محليًا لتقرأ من الذاكرة فورًا.
- **السطور 296–336:** بتجيب كل الأعطال النشطة مع أسماء المصنع/القسم/النوع/الفني في query واحدة، وتحدد السنة/الشهر المختار، وتحسب `logEndRow = Math.max(3 + yearRecords.length + 500, 1000)` — يعني المعادلات بتغطي 500 صف زيادة فاضيين عشان لو المهندس زوّد أعطال يدويًا في إكسل تدخل في الحساب تلقائيًا.
- **الشيتات الستة:**
  1. **Sheet 1: `Breakdown Log` (السطور 363–417):** RTL، كل الأعمدة العربية الأصلية، مع معادلة حية للتصنيف `IF(M{r}>300,"Major","Minor")` (حسب الإعدادات) ومعادلة حية للمفتاح `I{r}&" | "&L{r}`.
  2. **Sheet 2: `UTD Breakdown Analysis` (السطور 419–435):** ناتج `buildLiveAnalysisSheet` بـ `isMonthly: false`.
  3. **Sheet 3: `Monthly Breakdown Analysis` (السطور 437–456):** ناتج `buildLiveAnalysisSheet` بـ `isMonthly: true`.
  4. **Sheet 4: `Duplicated breakdowns` (السطور 458–503):** RTL، يفلتر الأعطال اللي `unique_key` بتاعها اتكرر أكتر من مرة، ويحط معادلة حية `COUNTIF('Breakdown Log'!$Q$3:$Q$..., I{r})` لعدد التكرار، وعمود `Root cause & action plan` من جدول `duplicate_notes`.
  5. **Sheet 5: `Summary & graphs` (السطور 505–601):**
     - في الصفوف 1–14: جدول صغير لـ 12 شهر فيه Monthly MTTR / UTD MTTR / Monthly MTBF / UTD MTBF بمعادلات حية — ده مصدر الرسمين البيانيين الأول والتاني.
     - الصفوف 15–35 فاضية عشان الـ 4 رسوم بيانية تقعد في المنطقة `G1:X33` من غير ما تغطي على الجدول.
     - من الصف 36 للآخر: جدول كامل لكل الكيانات (All utilities + الفنيين + المصانع + الأقسام + أنواع المعدات + المعدات) × 12 شهر (MTTR و MTBF لكل شهر بمعادلات حية).
  6. **Sheet 6: `Days Off` (السطور 603–623):** لكل سنة × 12 شهر، معادلة حية لأيام العمل `C{r}-D{r}` ومعادلة الدقائق المتاحة `E{r}*hours*60`.
- **السطور 626–689:** بتكتب الملف الأول بـ `XLSX.write`، وبعدين تجهّز 4 رسوم بيانية حقيقية (Monthly MTTR vs UTD، Monthly MTBF vs UTD، Repair Time by Plant، Major vs Minor by Plant) وتحقنهم في الشيت الخامس عن طريق `injectChartsIntoXlsx(baseBuf, 5, charts)` وترجع الـ `Buffer` واسم الملف.

---

## `server/src/excelCharts.js`

**دور الملف:** النسخة المجانية من مكتبة SheetJS (`xlsx`) ما بتعملش رسوم بيانية (Charts). وبما إن ملف `.xlsx` هو في الحقيقة ملف ZIP جواه ملفات XML (بمعيار OpenXML)، الملف ده بيفك الـ `.xlsx` بـ `JSZip`، يكتب ملفات XML بتاعة الرسوم البيانية، يربطها بالشيت الخامس، ويعيد ضغطه.

### دوال بناء الـ XML للرسوم (السطور 3–153)
- `escXml(s)` (السطور 3–9): بتهرب الرموز الخاصة (`& < > "`) عشان الـ XML ما يبوظش لو فيه اسم عربي فيه `&`.
- `chartTitleXml(title)` (السطور 11–25): XML عنوان الرسم (خط عريض غامق).
- `axesXml(catId, valId)` (السطور 27–59): محور الفئات (تحت `b`) ومحور القيم (شمال `l`) مع خطوط شبكة خفيفة وتنسيق أرقام `#,##0`.
- `wrapChartSpace(title, plotAreaInner)` (السطور 61–87): الغلاف الخارجي `<c:chartSpace>` اللي بيحتوي العنوان ومنطقة الرسم والمحاور والـ legend في الأسفل وخلفية بيضاء وحدود خفيفة.
- `buildComboBarLineChartXml(...)` (السطور 89–123): رسم مزدوج (Combo) = أعمدة للقيمة الشهرية + خط متقطع (`prstDash val="dash"`) لقيمة الـ UTD، والاثنين بيشاوروا على نطاقات خلايا حقيقية (`catRef`, `barRef`, `lineRef`).
- `buildBarChartXml(...)` (السطور 125–153): رسم أعمدة عادي (`clustered`) أو متراكم (`stacked` مع `overlap="100"` زي رسم Major vs Minor).

### دالة `injectChartsIntoXlsx(xlsxBuffer, sheetNumber, charts)` (السطور 159–245)
1. **فتح الأرشيف (سطر 162):** `await JSZip.loadAsync(xlsxBuffer)`.
2. **إضافة ملفات الرسوم (السطور 175–205):** لكل رسم بتضيف `xl/charts/chart{n}.xml`، وتسجل نوعه في `[Content_Types].xml`، وتعمله علاقة `rId{n}` في `drawing1.xml.rels`، وتحدد مكانه على الشيت بـ `<xdr:twoCellAnchor>` من `(fromCol, fromRow)` إلى `(toCol, toRow)`.
3. **كتابة `xl/drawings/drawing1.xml` وعلاقاته (السطور 208–220).**
4. **ربط الرسم بالشيت المستهدف (السطور 223–237):** بتفتح `xl/worksheets/sheet5.xml`، تتأكد إن `xmlns:r` موجود، وتضيف `<drawing r:id="rId1"/>` قبل `</worksheet>`، وتعمل ملف العلاقات `xl/worksheets/_rels/sheet5.xml.rels` اللي بيشاور على `../drawings/drawing1.xml`.
5. **تحديث `[Content_Types].xml` وإعادة الضغط (السطور 240–244):** ترجع `Buffer` مضغوط بـ `DEFLATE` جاهز للتحميل وفتحه في Microsoft Excel مباشرة.

---

## `server/tests/api.test.js`

**دور الملف:** اختبارات تلقائية (21 اختبار) بتشتغل بالأمر `npm run test:api` على داتابيز SQLite مؤقتة في الذاكرة (`:memory:`) من غير ما تلمس الداتابيز الحقيقية، للتأكد إن أي تعديل ما كسرش اللوجيك.

### الإعداد (السطور 1–27)
- `createApp(':memory:')` بيشغّل التطبيق كامل على داتابيز في الذاكرة وعلى بورت عشوائي (`server.listen(0)`).
- دالة `req(method, path, body, tokenOverride)` بتبعت طلبات HTTP حقيقية بـ `fetch` وتضيف `Authorization: Bearer ...` وترجع `{ status, json }`.

### الاختبارات اللي بتتنفذ بالترتيب (السطور 29–263)
1. **الأمان والصلاحيات (السطور 30–60):**
   - طلب بدون توكن → `401`.
   - تسجيل الدخول كـ `engineer` (بكلمة السر الافتراضية) → ينجح بدور `engineer`.
   - محاولة المهندس يعمل Import أو Export إكسل → يترفض بـ `403 FORBIDDEN`.
   - تسجيل الدخول كـ `admin` (`osama`) → يقدر يشوف `/auth/users` (حسابين) و `/auth/activity`.
2. **المراجع والمعدات (السطور 62–78):** إنشاء مصنع، قسم، نوع معدة، فني، ومعدة والتأكد إنها ظاهرة في قائمة النشطين.
3. **عبور منتصف الليل وآخر الشهر (السطور 80–93):** عطل يبدأ `2026-01-31 23:30` وينتهي `2026-02-01 01:15` → المدة = `105` دقيقة، و `breakdown_date` = `2026-01-31` (محسوب على شهر البداية)، والتصنيف `Minor`.
4. **رفض النهاية قبل البداية (السطور 95–105):** يرجع `422 END_BEFORE_START`.
5. **قاعدة التصنيف عند الحد (السطور 107–139):** 299 دقيقة → `Minor`، 300 دقيقة → `Minor` (الافتراضي)، 301 دقيقة → `Major`.
6. **تأثير الإنتاج (السطور 141–162):** لو `production_effect: false` ومعاه مدة → `422`؛ لو `true` وبدون مدة → `422 PRODUCTION_DURATION_REQUIRED`.
7. **التطبيع العربي واكتشاف التكرار (السطور 164–178):** `'فشل إشعال بالولاعة '` و `'فشل اشعال بالولاعه'` يتجمعوا مع بعض كـ 1 عطل متكرر (سجلين) و `repeated_key_count = 1` بدون منع الحفظ.
8. **الحذف الناعم (السطور 180–194):** تعطيل المعدة يخفيها من قائمة النشطين ويمنع تسجيل أعطال جديدة عليها (`422 INACTIVE_REFERENCE`)، لكن أعطالها القديمة تفضل موجودة في التحليل.
9. **أيام الإجازة وتأثيرها على MTBF والمجموعات الفاضية (السطور 196–205):** زيادة أيام الإجازة في يناير تقلل MTBF فورًا؛ وشهر مارس الفاضي يرجع `mttr: null` و `mtbf: null` (مش `#DIV/0!`).
10. **All Years و Compare (السطور 207–227):** `year=all` يجمع كل السنين، والمقارنة تشتغل للثلاث أوضاع (`years`، `technician`، `machine`) بـ Major و Minor منفصلين.
11. **تصدير الإكسل (السطور 229–259):** الأدمن يحمّل ملف الـ `.xlsx`، والاختبار يفتحه بـ `XLSX` ويتأكد من وجود الـ 6 شيتات بالظبط، ووجود المعادلات الحية (`IF`, `SUMIFS`, `AVERAGEIFS`, `C2-D2`)، ويفتحه بـ `JSZip` ويتأكد إن الـ 4 رسوم بيانية (`chart1.xml`..`chart4.xml`) و `drawing1.xml` و `sheet5.xml.rels` موجودين جواه.
12. **`finally { server.close(); }` (سطر 262):** يقفل السيرفر في كل الأحوال سواء الاختبارات نجحت أو فشلت.


---

# الجزء الثاني: الفرونت إند — الأساسيات والصفحات الصغيرة

> الجزء ده بيشرح "هيكل" الواجهة الأمامية (`client/`) كله: ملفات الإعداد، نقطة البداية، التوجيه (Routing)، طبقة الاتصال بالسيرفر، الحالة العامة (Context)، الترجمة، الهيكل العام للصفحات (الشريط العلوي + الموبايل)، الألوان والثيمات، وبعدين الصفحات الصغيرة: تسجيل الدخول، الإجازات، الأعطال المتكررة، المعدات، الفنيين.
>
> أرقام السطور المكتوبة جنب كل جزء هي أرقام السطور في الملف الأصلي وقت كتابة الشرح.

---

## مقدمة سريعة: مفاهيم React و TypeScript اللي هتقابلها

قبل ما ندخل في الكود، خلينا نفهم شوية مصطلحات بشكل مبسط جداً:

### 1) الـ `Component` (المكوّن)
المكوّن هو **دالة JavaScript بترجع شكل الشاشة** (أو جزء منها). مثلاً `LoginPage` دالة بترجع كارت تسجيل الدخول. الشكل ده بيتكتب بصيغة اسمها **JSX** — شبه HTML بس جوه كود JavaScript:

```tsx
function Hello() {
  return <h1>أهلاً</h1>;
}
```

- الأقواس `{ ... }` جوه JSX معناها "حط هنا قيمة JavaScript"، زي `{tr('appName')}`.
- `className` بدل `class` في HTML (لأن `class` كلمة محجوزة في JavaScript).
- `style={{ ... }}` بياخد Object فيه خصائص CSS بأسماء camelCase (`minHeight` بدل `min-height`).
- `<>...</>` اسمه **Fragment**: غلاف فاضي بيجمع أكتر من عنصر من غير ما يضيف `div` زيادة.

### 2) الـ `props` (الخصائص)
هي "المدخلات" اللي بتتبعت للمكوّن من برّه، زي باراميترات الدالة. مثال: `<AnalysisPage initialMode="monthly" />` → المكوّن بيستلم `props.initialMode = 'monthly'`. وفيه prop خاص اسمه `children` = أي حاجة بتتحط **بين** فتحة وقفلة المكوّن، زي `<AppShell>...الصفحة...</AppShell>`.

### 3) `useState` (حالة المكوّن)
بيخلّي المكوّن "يفتكر" قيمة، ولما القيمة تتغير الشاشة **تتعاد رسمها تلقائياً**:

```tsx
const [count, setCount] = useState(0);
// count = القيمة الحالية ، setCount = الدالة اللي بتغيرها
```

- لو كتبت `useState(() => ...)` (دالة)، القيمة الابتدائية بتتحسب **مرة واحدة بس** أول ما المكوّن يتعمل (مفيد لقراءة `localStorage`).
- `setX((prev) => ...)` = حدّث القيمة بناءً على القيمة السابقة (أأمن لما التحديثات تكون ورا بعض).

### 4) `useEffect` (التأثيرات الجانبية)
كود بيتنفذ **بعد** ما الشاشة تترسم: جلب بيانات من السيرفر، تشغيل مؤقت، تعديل `document`... إلخ.

```tsx
useEffect(() => {
  // يتنفذ أول مرة + كل ما dep تتغير
  return () => { /* تنظيف (cleanup) قبل التنفيذ الجاي أو عند إزالة المكوّن */ };
}, [dep]);
```

- `[]` فاضية = نفّذ مرة واحدة بس عند أول ظهور.
- الدالة اللي بترجع من جوه = "تنظيف"، زي إلغاء مؤقت `clearTimeout` أو إزالة مستمع حدث.

### 5) `useMemo` و `useCallback`
- `useMemo(() => حساب, [deps])`: يحفظ **نتيجة حساب** ومايعيدهوش إلا لو الـ deps اتغيرت (توفير أداء).
- `useCallback(fn, [deps])`: يحفظ **نفس الدالة** (نفس المرجع في الذاكرة) ومايعملش دالة جديدة كل رسمة إلا لو الـ deps اتغيرت. ده مهم لما الدالة نفسها تكون dependency في `useEffect` (زي `load` في صفحة المعدات) — عشان الـ effect مايشتغلش على الفاضي.

### 6) الـ `Context` (السياق المشترك)
بدل ما تعدّي بيانات زي "اللغة" و"المستخدم الحالي" من مكوّن لمكوّن لمكوّن (prop drilling)، بنحطها في **Context** واحد فوق التطبيق كله، وأي مكوّن تحت يقدر يقرأها مباشرة. في المشروع ده الـ Context اسمه `AppContext` وبنقراه بالدالة `useApp()`.

### 7) `React Router` (التنقل بين الصفحات)
مكتبة `react-router-dom` بتربط **عنوان الصفحة في المتصفح** (`/machines` مثلاً) بالمكوّن اللي يظهر، من غير ما الصفحة تعمل Reload كامل (Single Page Application):
- `BrowserRouter`: الغلاف اللي بيراقب عنوان المتصفح.
- `Routes` + `Route path="..." element={...}`: جدول "عنوان ← صفحة".
- `Navigate`: تحويل تلقائي لعنوان تاني.
- `NavLink`: لينك بيعرف لو هو "النشط" حالياً (عشان نلوّنه).
- `useLocation()`: يرجّع العنوان الحالي. `useNavigate()`: يرجّع دالة للتنقل بالكود.

### 8) `React.lazy` و `Suspense` (تحميل الصفحات عند الطلب)
- `lazy(() => import('./pages/X'))`: بيقول لـ Vite "افصل الصفحة دي في ملف JS لوحدها، وماتنزّلهاش غير لما المستخدم يفتحها".
- `<Suspense fallback={...}>`: أثناء ما ملف الصفحة بيتنزّل، اعرض الـ fallback (مؤشر تحميل).

### 9) `TypeScript interfaces` (أنواع البيانات)
TypeScript هي JavaScript + **أنواع**. الـ `interface` بيوصف "شكل" الـ Object:

```ts
interface Machine { id: number; name: string; machine_number: string | null; }
```

- `string | null` = يا نص يا null.
- `field?: string` = خاصية اختيارية.
- `'admin' | 'engineer'` = لازم القيمة تكون واحدة من دول بالظبط.
- `Record<number, string>` = Object مفاتيحه أرقام وقيمه نصوص.
- `api.get<{ data: Machine[] }>(...)` = الـ `<...>` اسمها **Generic**: بنقول للدالة "الرد اللي جاي شكله كده" عشان المحرر يساعدنا ويكشف الأخطاء.
- الأنواع دي **بتختفي وقت التشغيل**؛ فايدتها بس وقت الكتابة والبناء (`tsc --noEmit`).

---

## خريطة سريعة لتدفق التطبيق

```mermaid
flowchart TD
  A["index.html (div#root)"] --> B["main.tsx: خطوط + CSS + render"]
  B --> C["App.tsx: AppProvider"]
  C --> D["SplashScreen (أول مرة في الجلسة)"]
  C --> E["AppRoutes"]
  E -->|"authLoading"| F["شاشة Loading"]
  E -->|"مفيش user"| G["LoginPage"]
  E -->|"فيه user"| H["BrowserRouter + AppShell"]
  H --> I["Suspense + Routes (صفحات lazy)"]
  I --> J["الصفحة تنادي api.get / api.post"]
  J --> K["client.ts: cache + Bearer token"]
  K --> L["/api/... على Express"]
```

---

## `client/index.html`

**الدور:** ده أول ملف المتصفح بيفتحه. صفحة HTML فاضية تقريباً فيها `div` واحد React هيرسم جواه التطبيق كله.

```html
<!-- سطر 1-2 -->
<!doctype html>
<html lang="en" dir="ltr">
```
- `<!doctype html>`: يقول للمتصفح إن ده HTML5 حديث.
- `lang="en" dir="ltr"`: القيم الابتدائية (إنجليزي، من الشمال لليمين). بعد ما React يشتغل، `AppContext` بيغيرهم تلقائياً حسب اللغة المختارة (`ar` → `dir="rtl"`).

```html
<!-- سطر 3-6 -->
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
  <meta name="theme-color" content="#111827" />
```
- `charset="UTF-8"`: عشان الحروف العربية تظهر صح.
- `viewport`: أساس دعم الموبايل؛ الصفحة تاخد عرض شاشة الجهاز الحقيقي بدل ما تتصغر. `viewport-fit=cover` بيخلي التصميم يستغل الشاشة كلها في الآيفون اللي فيه "نوتش" (ومعاه في CSS بنستخدم `env(safe-area-inset-bottom)` في شريط التنقل السفلي).
- `theme-color`: لون شريط المتصفح على الموبايل (رمادي غامق).

```html
<!-- سطر 7-10 -->
  <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
  <link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png" />
  <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
  <title>Maintenance Analytics</title>
</head>
```
- **الأيقونة الجديدة (خوذة المهندس):**
  - السطر 7: الأيقونة الأساسية بصيغة **SVG** (`favicon.svg`) — صيغة متجهة بتفضل حادة في أي مقاس.
  - السطر 8: **بديل PNG** مقاس 32×32 للمتصفحات اللي مابتدعمش SVG كأيقونة.
  - السطر 9: `apple-touch-icon` = الأيقونة اللي بتظهر لما حد يعمل "Add to Home Screen" على آيفون/آيباد.
  - الملفات التلاتة موجودة في `client/public/` (و Vite بينسخها زي ما هي لـ `dist/`).
- `<title>`: العنوان اللي في تاب المتصفح.

```html
<!-- سطر 12-15 -->
<body>
  <div id="root"></div>
  <script type="module" src="/src/main.tsx"></script>
</body>
```
- `div#root`: "الحاوية" اللي React هيرسم فيها كل حاجة.
- `<script type="module" src="/src/main.tsx">`: نقطة بداية الكود. في وضع التطوير Vite بيترجم `.tsx` لحظياً؛ وفي البناء (`build`) بيستبدل السطر ده بملفات JS مضغوطة.

---

## `client/package.json`

**الدور:** "بطاقة تعريف" مشروع الواجهة: اسمه، الأوامر، والمكتبات.

```json
// سطر 1-5
{
  "name": "maintenance-client",
  "version": "1.0.0",
  "private": true,
  "type": "module",
```
- `private: true`: يمنع نشره بالغلط على npm.
- `type: "module"`: الملفات تستخدم `import/export` الحديثة (ES Modules).

```json
// سطر 6-10
  "scripts": {
    "dev": "node ./node_modules/vite/bin/vite.js --host",
    "build": "node ./node_modules/typescript/bin/tsc --noEmit && node ./node_modules/vite/bin/vite.js build",
    "preview": "node ./node_modules/vite/bin/vite.js preview --host"
  },
```
- `dev`: يشغّل سيرفر التطوير (على `5173`). `--host` يخليه متاح من أجهزة تانية على نفس الشبكة (تجربة على الموبايل مثلاً).
- `build`: خطوتين: (1) `tsc --noEmit` = افحص أنواع TypeScript كلها **من غير** ما تطلع ملفات — لو فيه خطأ نوع، البناء يقف. (2) `vite build` = يبني النسخة النهائية المضغوطة في `dist/`.
- `preview`: يعرض نسخة `dist/` محلياً للتجربة.
- **ليه `node ./node_modules/...` بدل `vite` مباشرة؟** لأن اسم الفولدر الأب فيه علامة `&` (`Eng.Khalid&Arma.anlysis`)، وده بيكسر ملفات `.cmd` على ويندوز؛ فبننادي ملف JS نفسه بـ `node`.

```json
// سطر 11-18  (المكتبات اللي بتشتغل في التطبيق)
    "@fontsource/ibm-plex-sans-arabic": "^5.2.5",
    "lucide-react": "^0.475.0",
    "react": "^19.0.0",
    "react-dom": "^19.0.0",
    "react-router-dom": "^7.2.0",
    "recharts": "^2.15.1"
```
- `@fontsource/ibm-plex-sans-arabic`: خط IBM Plex Sans Arabic **مستضاف داخل المشروع** (مفيش طلبات لـ Google Fonts خارجية → أسرع وبيشتغل أوفلاين على الشبكة المحلية).
- `lucide-react`: مكتبة الأيقونات (كل أيقونة مكوّن React زي `<Plus />`).
- `react` / `react-dom`: React نفسه، و `react-dom` المسؤول عن الرسم في المتصفح.
- `react-router-dom`: التنقل بين الصفحات.
- `recharts`: الرسوم البيانية (بتُستخدم في صفحات التحليل والمقارنة فقط).
- علامة `^` = اقبل أي تحديث صغير متوافق (نفس الرقم الأول).

```json
// سطر 19-25  (أدوات التطوير فقط — مش بتتشحن للمستخدم)
    "@types/react", "@types/react-dom", "@vitejs/plugin-react", "typescript", "vite"
```
- `@types/*`: تعريفات الأنواع لـ React عشان TypeScript يفهمه.
- `@vitejs/plugin-react`: يخلي Vite يفهم JSX ويدعم التحديث اللحظي (Fast Refresh).
- `typescript` و `vite`: المترجم وأداة البناء.

---

## `client/vite.config.ts`

**الدور:** إعدادات أداة البناء Vite: إزاي يبني، إزاي يقسم الملفات، وإزاي سيرفر التطوير يوصل للباك إند.

```ts
// سطر 1-5
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
```
- `defineConfig`: دالة مساعدة بتدي Autocomplete للإعدادات.
- `plugins: [react()]`: تفعيل دعم React/JSX.

```ts
// سطر 6-8
  build: {
    target: 'es2020',
    cssCodeSplit: true,
```
- `target: 'es2020'`: الكود الناتج يستهدف متصفحات حديثة (ملفات أصغر، من غير تحويلات كتير للمتصفحات القديمة).
- `cssCodeSplit: true`: لو صفحة lazy ليها CSS خاص، يتفصل معاها.

```ts
// سطر 9-20  — تقسيم المكتبات الكبيرة (manualChunks)
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (id.includes('recharts') || id.includes('d3-') || id.includes('victory-vendor')) return 'charts';
          if (id.includes('react-router')) return 'router';
          if (id.includes('react-dom') || id.includes('/react/') || id.includes('\\react\\') || id.includes('scheduler')) return 'react';
          if (id.includes('lucide-react')) return 'icons';
          return undefined;
        },
      },
    },
  },
```
**تحسين أداء مهم.** الدالة `manualChunks` بتتنادى لكل ملف داخل في البناء (`id` = مسار الملف):
- سطر 14: لو الملف **مش** من `node_modules` (يعني كودنا إحنا) → `undefined` = سيب Vite يقرر (وده بيخلي كل صفحة lazy في ملف لوحدها).
- سطر 15: `recharts` والمكتبات اللي بيعتمد عليها (`d3-*`, `victory-vendor`) → ملف اسمه **`charts`**. الملف ده تقيل، ومش هيتنزّل غير لما تفتح صفحة فيها رسوم (التحليل/المقارنة). صفحة المعدات مثلاً مش هتنزّله أبداً.
- سطر 16: `react-router` → ملف **`router`**.
- سطر 17: React نفسه (`react-dom`, `react`, `scheduler`) → ملف **`react`**. لاحظ إنه بيفحص `/react/` و `\\react\\` عشان يشتغل على مسارات لينكس وويندوز.
- سطر 18: الأيقونات → ملف **`icons`**.
- **الفايدة:** المكتبات دي نادراً ما بتتغير، فالمتصفح بيحتفظ بيها في الكاش لفترة طويلة؛ ولما نعدّل كود صفحة، المستخدم بينزّل الملف الصغير المتغير بس.

```ts
// سطر 24-33 — سيرفر التطوير
  server: {
    port: 5173,
    host: true,
    proxy: {
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
    },
  },
```
- أثناء التطوير، الواجهة على `5173` والباك إند Express على `3001`. الـ `proxy` بيقول: "أي طلب يبدأ بـ `/api` حوّله لـ `3001`". عشان كده الكود دايماً بيكتب `/api/...` بمسار نسبي، ويشتغل نفس الشيء في التطوير وفي الإنتاج (Vercel بيوجّه `/api/*` لـ Express).
- `changeOrigin: true`: يغيّر هيدر `Host` عشان السيرفر يشوف الطلب كأنه جاي له مباشرة.

---

## `client/tsconfig.json`

**الدور:** إعدادات مترجم TypeScript (للفحص فقط، لأن Vite هو اللي بيبني فعلياً).

```json
// سطر 2-17
"target": "ES2022",                 // نسخة JavaScript المستهدفة للفحص
"useDefineForClassFields": true,    // سلوك حقول الكلاسات الحديث (زي RequestError)
"lib": ["ES2022", "DOM", "DOM.Iterable"], // يعرف دوال المتصفح (document, localStorage...)
"module": "ESNext",                 // import/export حديث
"skipLibCheck": true,               // ماتفحصش أنواع المكتبات الخارجية (أسرع)
"moduleResolution": "bundler",      // ابحث عن الملفات بنفس طريقة Vite
"allowImportingTsExtensions": true, // يسمح بـ import لملف بامتداد .ts
"isolatedModules": true,            // كل ملف لازم يتترجم لوحده (شرط Vite)
"moduleDetection": "force",         // اعتبر كل ملف Module مستقل
"noEmit": true,                     // ماتطلعش ملفات JS — فحص بس
"jsx": "react-jsx",                 // صيغة JSX الحديثة (مش محتاج import React في كل ملف نظرياً)
"strict": true,                     // أقوى مستوى فحص (null checks...)
"noUnusedLocals": false,            // مايعتبرش المتغيرات غير المستخدمة خطأ
"noUnusedParameters": false,
"noFallthroughCasesInSwitch": true  // يمنع نسيان break في switch
```
- `"include": ["src"]`: افحص فولدر `src` بس.

---

## `client/public/favicon.svg`

**الدور:** أيقونة التطبيق الجديدة — **خوذة مهندس صفراء** على مربع غامق بزوايا مستديرة. ملف SVG = رسم بالأكواد (أشكال وإحداثيات) بدل صورة بكسلات.

```svg
<!-- سطر 1-3 -->
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">
  <title>Engineer Helmet</title>
  <rect width="64" height="64" rx="14" fill="#111318"/>
```
- `viewBox="0 0 64 64"`: لوحة رسم 64×64 وحدة (بتتكبر/تتصغر بدون ما تبوظ).
- `<title>`: وصف نصي (إتاحة).
- `<rect ... rx="14" fill="#111318">`: الخلفية: مربع بلون "الحبر" الأساسي للتصميم (`--text` في الثيم الفاتح) بزوايا مستديرة نصف قطرها 14.

```svg
<!-- سطر 4-12 -->
<path d="M11 43 C11 27.5 20.4 16 32 16 C43.6 16 53 27.5 53 43 Z" fill="#F5B400"/>   <!-- قبة الخوذة -->
<path d="M38 17.4 C47 20.6 ... Z" fill="#D99A00"/>                                    <!-- ظل على الجانب -->
<path d="M27.5 43 L27.5 19 ... Z" fill="#FFD23F"/>                                    <!-- الحرف/البروز في النص -->
<path d="M20.5 43 C20.5 33 22.5 25.5 26 20.5" stroke="#B37F00" .../>                  <!-- ضلع جانبي يسار -->
<path d="M43.5 43 C43.5 33 41.5 25.5 38 20.5" stroke="#B37F00" .../>                  <!-- ضلع جانبي يمين -->
```
- `path d="..."`: أوامر رسم: `M` = انقل القلم لنقطة، `C` = منحنى، `L` = خط مستقيم، `Z` = اقفل الشكل.
- درجات الأصفر المختلفة بتعمل إحساس بالعمق (فاتح في النص، أغمق على الجانب).
- الضلعين الجانبيين خطوط (`stroke`) من غير تعبئة (`fill="none"`) وأطرافها مستديرة (`stroke-linecap="round"`).

```svg
<!-- سطر 13-15 -->
<rect x="5" y="41.5" width="54" height="8.5" rx="4.25" fill="#FFC21A"/>   <!-- حافة الخوذة -->
<rect x="5" y="46.5" width="54" height="3.5" rx="1.75" fill="#C98E00"/>   <!-- ظل أسفل الحافة -->
```
- الحافة (Brim) مستطيل عريض، وتحته شريط أغمق كظل.

---

## `client/src/main.tsx`

**الدور:** نقطة البداية الفعلية لكود React. بيحمّل الخطوط والـ CSS، وبعدين يرسم `<App />` جوه `div#root`.

```tsx
// سطر 1-2
import React from 'react';
import ReactDOM from 'react-dom/client';
```
- `ReactDOM` من `react-dom/client`: الواجهة الحديثة (React 18+) لإنشاء "جذر" الرسم.

```tsx
// سطر 3-6
import '@fontsource/ibm-plex-sans-arabic/400.css';
import '@fontsource/ibm-plex-sans-arabic/500.css';
import '@fontsource/ibm-plex-sans-arabic/600.css';
import '@fontsource/ibm-plex-sans-arabic/700.css';
```
- تحميل 4 أوزان من الخط: عادي 400، متوسط 500، نصف عريض 600، عريض 700. كل ملف CSS بيعرّف `@font-face` بيشاور على ملفات الخط داخل المشروع.

```tsx
// سطر 7-9
import './styles/tokens.css';
import './styles/base.css';
import { App } from './App';
```
- `tokens.css` الأول (المتغيرات: ألوان، مسافات)، وبعده `base.css` (اللي بيستخدم المتغيرات دي). الترتيب مهم.

```tsx
// سطر 11-15
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
```
- `document.getElementById('root')!`: يجيب الـ div. علامة `!` بتقول لـ TypeScript "أنا متأكد إنه مش null".
- `createRoot(...).render(...)`: ارسم التطبيق.
- `React.StrictMode`: وضع "صارم" **في التطوير فقط** بيكشف المشاكل (مثلاً بيشغّل الـ effects مرتين عمداً عشان يتأكد إن الـ cleanup مكتوب صح). مالوش أي تأثير في نسخة الإنتاج.

---

## `client/src/App.tsx`

**الدور:** "المايسترو": بيلف التطبيق بالـ `AppProvider`، يعرض شاشة البداية، ويقرر: هل نعرض شاشة تحميل؟ ولا صفحة الدخول؟ ولا التطبيق بصفحاته؟

### الاستيرادات (سطر 1-6)
```tsx
import React, { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppProvider, useApp } from './app/AppContext';
import { SplashScreen } from './components/SplashScreen';
import { AppShell } from './layouts/AppShell';
import { LoginPage } from './pages/LoginPage';
```
- لاحظ إن `LoginPage` و `AppShell` و `SplashScreen` متستوردين **عادي (مش lazy)**؛ لأنهم لازم يظهروا فوراً أول ما التطبيق يفتح.

### الصفحات الكسولة (سطر 8-18) — تحسين أداء
```tsx
const AnalysisPage = lazy(() => import('./pages/AnalysisPage').then((m) => ({ default: m.AnalysisPage })));
const ComparePage = lazy(() => import('./pages/ComparePage').then((m) => ({ default: m.ComparePage })));
// ... ونفس الشيء لـ BreakdownsPage, AddBreakdownPage, DuplicatesPage,
//     MachinesPage, TechniciansPage, DaysOffPage, SettingsPage
```
- `import('./pages/AnalysisPage')` (بأقواس كدالة) = **Dynamic Import**: Vite بيفهم منها إن الملف ده يتفصل في ملف JS لوحده، ويتنزّل وقت الحاجة بس.
- `lazy()` محتاج الـ Module يرجّع `default export`. صفحاتنا بتعمل **named export** (`export function AnalysisPage`)، فعشان كده `.then((m) => ({ default: m.AnalysisPage }))` بيحوّل الشكل: "خد `AnalysisPage` وحطه كأنه `default`".
- النتيجة: أول تحميل للموقع بقى أخف بكتير (مش بيحمّل كود 9 صفحات + مكتبة الرسوم مرة واحدة).

### `PageLoader` (سطر 20-26)
```tsx
function PageLoader() {
  return (
    <div style={{ minHeight: '40vh', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)' }}>
      …
    </div>
  );
}
```
- مكوّن بسيط بيعرض "…" في نص المساحة، بيظهر **لحظياً** أثناء تنزيل ملف الصفحة الكسولة. ارتفاعه `40vh` (40% من الشاشة) عشان الهيدر والفوتر مايتنططوش.

### `AppRoutes` (سطر 28-66) — قرار ماذا نعرض
```tsx
function AppRoutes() {
  const { user, authLoading, tr } = useApp();
```
- يقرا من الـ Context: المستخدم الحالي، هل لسه بنتأكد من الجلسة، ودالة الترجمة.

```tsx
  if (authLoading) {
    return (
      <div style={{ minHeight: '100vh', ... }}>
        {tr('loading')}
      </div>
    );
  }
```
- **الحالة 1:** لسه بنسأل السيرفر "التوكن ده صالح؟" (`/auth/me`) → اعرض "جاري التحميل..." في نص الشاشة. ده بيمنع إن صفحة الدخول "تومض" لحظة قبل ما التطبيق يفتح لمستخدم مسجل فعلاً.

```tsx
  if (!user) {
    return <LoginPage />;
  }
```
- **الحالة 2:** مفيش مستخدم → صفحة الدخول. لاحظ إنها **برّه** الـ `BrowserRouter`؛ يعني مهما كان العنوان في المتصفح، طول ما انت مش مسجل هتشوف صفحة الدخول بس. ولما تسجل دخول، `user` بيتملى، فـ React يعيد الرسم ويدخل الحالة 3 تلقائياً.

```tsx
  return (
    <BrowserRouter>
      <AppShell>
        <Suspense fallback={<PageLoader />}>
        <Routes>
          <Route path="/" element={<Navigate to="/analysis/up-to-date" replace />} />
          <Route path="/analysis/up-to-date" element={<AnalysisPage initialMode="up-to-date" />} />
          <Route path="/analysis/monthly" element={<AnalysisPage initialMode="monthly" />} />
          <Route path="/analysis/trends" element={<AnalysisPage initialMode="trends" />} />
          <Route path="/analysis/duplicates" element={<DuplicatesPage />} />
          <Route path="/compare" element={<ComparePage />} />
          <Route path="/breakdowns" element={<BreakdownsPage />} />
          <Route path="/breakdowns/new" element={<AddBreakdownPage />} />
          <Route path="/machines" element={<MachinesPage />} />
          <Route path="/technicians" element={<TechniciansPage />} />
          <Route path="/days-off" element={<DaysOffPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<Navigate to="/analysis/up-to-date" replace />} />
        </Routes>
        </Suspense>
      </AppShell>
    </BrowserRouter>
  );
}
```
- **الحالة 3:** مستخدم مسجل → التطبيق كامل.
- `BrowserRouter` بره، جواه `AppShell` (الشريط العلوي + الفوتر + تنقل الموبايل)، وجوه الـ Shell منطقة المحتوى اللي بتتغير حسب العنوان.
- `Suspense` حوالين الـ `Routes` بس (مش حوالين الـ Shell) → وانت بتنتقل لصفحة لسه ماتنزّلتش، الشريط العلوي يفضل ثابت، والـ "…" تظهر في مكان المحتوى بس.
- `/` → تحويل لصفحة التحليل التراكمي. `replace` معناها التحويل مايتسجلش في تاريخ المتصفح (زرار Back مش هيرجعك لـ `/` ويحولك تاني في حلقة).
- نفس المكوّن `AnalysisPage` بيُستخدم لـ 3 عناوين، والفرق في الـ prop `initialMode`.
- `path="*"` = أي عنوان مش معروف → يرجع للتحليل (بديل صفحة 404).

### `App` (سطر 68-75)
```tsx
export function App() {
  return (
    <AppProvider>
      <SplashScreen />
      <AppRoutes />
    </AppProvider>
  );
}
```
- `AppProvider` لازم يكون **فوق** أي حاجة بتستخدم `useApp()`.
- `SplashScreen` و `AppRoutes` جنب بعض: شاشة البداية `position: fixed` فوق كل حاجة، وفي نفس الوقت تحتها التطبيق بيحمّل ويتحقق من الجلسة → وقت انتظار أقل.

---

## `client/src/api/client.ts`

**الدور:** **الطبقة الوحيدة** اللي بتكلم السيرفر. كل صفحة بتستخدم `api.get/post/patch/put` من هنا. فيها: إرسال التوكن، معالجة الأخطاء، التعامل مع انتهاء الجلسة، وكاش للطلبات.

### شكل الخطأ (سطر 1-17)
```ts
export interface ApiErrorShape {
  code: string;
  message: string;
  field?: string;
}
```
- ده شكل الخطأ اللي الباك إند بيرجعه جوه `{ error: {...} }`: كود ثابت (زي `END_BEFORE_START`)، رسالة مقروءة، واسم الحقل اللي فيه المشكلة (اختياري) عشان الفورم يلوّنه.

```ts
export class RequestError extends Error {
  status: number;
  code: string;
  field?: string;
  constructor(status: number, err: ApiErrorShape) {
    super(err.message);
    this.status = status;
    this.code = err.code;
    this.field = err.field;
  }
}
```
- كلاس خطأ مخصص **يرث** من `Error` العادي. `super(err.message)` بيخلي `err.message` تشتغل عادي (عشان كده الصفحات بتكتب `err instanceof Error ? err.message : ...`).
- زيادة على كده بيشيل: `status` (رقم HTTP زي 400/401/403)، `code`، و `field`.

### التوكن في `localStorage` (سطر 19-30)
```ts
const TOKEN_KEY = 'maint_token';

export function getAuthToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}
```
- `localStorage` = مخزن صغير في المتصفح **بيفضل حتى بعد قفل المتصفح**. التوكن متخزن تحت المفتاح `maint_token`. ده اللي بيخليك تفضل مسجل دخول لما ترجع للموقع.

```ts
export function setAuthToken(token: string | null) {
  getCache.clear();
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}
```
- لو فيه توكن → خزّنه (تسجيل دخول). لو `null` → امسحه (تسجيل خروج/انتهاء جلسة).
- **`getCache.clear()`**: كل ما المستخدم يتغير (دخول/خروج) امسح الكاش كله؛ عشان مستخدم جديد مايشوفش بيانات متخزنة من جلسة اللي قبله.
- ملحوظة تقنية: `getCache` متعرّف تحت في سطر 66 بـ `const`، بس ده سليم لأن الدالة دي مابتتناداش غير بعد ما الملف كله يتحمّل.

### دالة الطلب الأساسية `request` (سطر 32-56)
```ts
async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const token = getAuthToken();
  const headers: Record<string, string> = {};
```
- `async` + `Promise<T>` = دالة غير متزامنة بترجع "وعد" بقيمة من النوع `T` (اللي الصفحة بتحدده).
- `RequestInit` = نوع خيارات `fetch` (method, body, headers...).

```ts
  if (!(options?.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
  }
```
- لو الـ body **مش** `FormData` → قول للسيرفر إن البيانات JSON.
- لو `FormData` (رفع ملف Excel مثلاً) → **مانحطش** Content-Type بإيدينا؛ المتصفح بيحطه لوحده مع الـ `boundary` اللازم لرفع الملفات. لو حطيناه يدوي، الرفع هيبوظ.
- `options?.body` = الـ `?.` معناها "لو options موجود هات body، لو مش موجود رجّع undefined من غير خطأ".

```ts
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
```
- **إرسال التوكن:** لو فيه توكن، يتبعت في هيدر `Authorization: Bearer <token>`. الباك إند (`server/src/auth.js`) بيقرا الهيدر ده ويتأكد من توقيع HMAC قبل ما يرد على أي `/api/*`.

```ts
  const res = await fetch(url, {
    ...options,
    headers: { ...headers, ...(options?.headers as Record<string, string> | undefined) },
  });
```
- `fetch` = دالة المتصفح لإرسال طلب HTTP.
- `...options` = انسخ كل الخيارات (method, body).
- الهيدرز: اللي حضرناها + أي هيدرز إضافية الصفحة بعتتها (ولو فيه تعارض، بتاعة الصفحة تكسب لأنها جاية بعد).

```ts
  const text = await res.text();
  const data = text ? JSON.parse(text) : {};
```
- اقرا الرد كنص الأول، ولو مش فاضي حوّله لـ JSON. ليه مش `res.json()` مباشرة؟ لأن بعض الردود ممكن تكون فاضية، و `res.json()` كانت هتضرب خطأ.

```ts
  if (!res.ok) {
    if (res.status === 401 && !url.includes('/auth/login')) {
      setAuthToken(null);
      window.dispatchEvent(new Event('auth:expired'));
    }
    throw new RequestError(res.status, data.error || { code: 'HTTP_ERROR', message: res.statusText });
  }
  return data as T;
}
```
- `res.ok` = الحالة بين 200 و 299.
- **منطق انتهاء الجلسة (401):** لو السيرفر قال `401 Unauthorized` (التوكن انتهى أو اتلغى) **وده مش طلب تسجيل الدخول نفسه**:
  1. `setAuthToken(null)` → امسح التوكن (والكاش).
  2. `window.dispatchEvent(new Event('auth:expired'))` → "اعلن" حدث عام اسمه `auth:expired`. الـ `AppContext` سامع الحدث ده، فبيعمل `setUser(null)` → التطبيق يرجع لصفحة الدخول تلقائياً من أي صفحة كنت فيها.
  - ليه استثناء `/auth/login`؟ لأن 401 هناك معناها "باسورد غلط"، ومش عايزين نعمل حدث خروج؛ عايزين بس نعرض رسالة الخطأ.
- في أي خطأ: `throw` لـ `RequestError` فيه تفاصيل السيرفر، أو لو السيرفر مارجعش `error` نعمل خطأ عام `HTTP_ERROR` برسالة الحالة.
- في النجاح: رجّع البيانات بالنوع `T`.

### الكاش في الذاكرة (سطر 58-81) — تحسين أداء
```ts
const CACHE_TTL_MS = 30_000;
const getCache = new Map<string, { at: number; promise: Promise<unknown> }>();
```
- `30_000` = 30 ألف مللي ثانية = **30 ثانية** (الشرطة السفلية للقراءة بس).
- `Map`: جدول "المفتاح = عنوان الطلب الكامل" ← "القيمة = { وقت الطلب `at`، والـ Promise نفسه }".
- **ليه نخزن الـ Promise مش النتيجة؟** عشان **منع التكرار (De-duplication)**: لو صفحتين (أو مكوّنين) طلبوا `/api/plants` في نفس اللحظة، التاني هياخد **نفس** الـ Promise اللي لسه شغال، فيتعمل طلب شبكة واحد بس.
- الكاش ده في الذاكرة → بيتمسح لو عملت Refresh للصفحة.

```ts
export function clearApiCache() {
  getCache.clear();
}
```
- دالة عامة لمسح الكاش (متصدّرة لو أي جزء احتاجها).

```ts
function cachedGet<T>(url: string): Promise<T> {
  const hit = getCache.get(url);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.promise as Promise<T>;
```
- دوّر في الكاش. لو لقيته **وعمره أقل من 30 ثانية** → رجّعه فوراً (التنقل بين الصفحات بيبقى لحظي).

```ts
  const promise = request<T>(url).catch((err) => {
    getCache.delete(url);
    throw err;
  });
  getCache.set(url, { at: Date.now(), promise });
  return promise;
}
```
- مش موجود (أو قديم) → ابعت طلب جديد، وخزّن الـ Promise **فوراً** (قبل ما يخلص) عشان أي طلب مطابق ييجي في الأثناء يستخدمه.
- `.catch(...)`: لو الطلب فشل → امسحه من الكاش (**ماتخزنش الفشل**، عشان المحاولة الجاية تروح للسيرفر فعلاً)، وبعدين ارمي الخطأ تاني عشان الصفحة تعرف.

```ts
function mutate<T>(url: string, options: RequestInit): Promise<T> {
  clearApiCache();
  return request<T>(url, options).finally(clearApiCache);
}
```
- لأي عملية **كتابة** (POST/PUT/PATCH):
  - امسح الكاش **قبل** الطلب.
  - وامسحه تاني **بعد** ما الطلب يخلص (`finally` = سواء نجح أو فشل) — عشان لو حصل أي GET أثناء الكتابة واتخزن، مايفضلش بيانات قديمة.
- **النتيجة:** عمرك ما هتشوف بيانات قديمة بعد ما انت نفسك عدّلت حاجة.

### الكائن `api` (سطر 88-99)
```ts
export const api = {
  get: <T>(path: string) => cachedGet<T>(`/api${path}`),
  post: <T>(path: string, body?: unknown) =>
    mutate<T>(`/api${path}`, {
      method: 'POST',
      body: body instanceof FormData ? body : JSON.stringify(body ?? {}),
    }),
  patch: <T>(path: string, body?: unknown) =>
    mutate<T>(`/api${path}`, { method: 'PATCH', body: JSON.stringify(body ?? {}) }),
  put: <T>(path: string, body?: unknown) =>
    mutate<T>(`/api${path}`, { method: 'PUT', body: JSON.stringify(body ?? {}) }),
};
```
- كل دالة بتضيف البادئة `/api` تلقائياً؛ فالصفحة بتكتب `api.get('/machines')` → الطلب الفعلي `/api/machines`.
- `get` → عبر الكاش.
- `post` → لو الـ body `FormData` يتبعت زي ما هو (رفع ملف)، غير كده يتحول لنص JSON. `body ?? {}` = لو مفيش body ابعت `{}`.
- `patch` (تعديل جزئي) و `put` (استبدال/حفظ) → JSON دايماً.
- مفيش `delete` — متوافق مع قاعدة المشروع: **مفيش حذف فعلي**، كله Soft Delete بـ `deactivate`/`remove`.

### رحلة طلب كاملة (مثال: صفحة المعدات)
```mermaid
sequenceDiagram
  participant P as MachinesPage
  participant C as api (client.ts)
  participant S as Express /api
  P->>C: api.get('/machines?is_active=true')
  alt في الكاش وعمره أقل من 30s
    C-->>P: نفس الـ Promise (فوري)
  else مش في الكاش
    C->>S: GET /api/machines... + Authorization: Bearer token
    S-->>C: 200 { data: [...] }  أو 401
    C-->>P: البيانات  (أو: مسح التوكن + حدث auth:expired)
  end
  P->>C: api.post('/machines', payload)
  C->>C: مسح الكاش
  C->>S: POST /api/machines
  S-->>C: 201
  C->>C: مسح الكاش تاني (finally)
```

---

## `client/src/app/AppContext.tsx`

**الدور:** "المخ المشترك" للتطبيق. بيوفّر لكل الصفحات: اللغة، الثيم، دالة الترجمة، المستخدم الحالي، تسجيل الدخول/الخروج، إعدادات الحساب، ونظام الإشعارات (Toasts).

### الاستيرادات (سطر 1-3)
```tsx
import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, getAuthToken, setAuthToken } from '../api/client';
import { Lang, t, TranslationKey } from '../i18n/translations';
```

### الأنواع (سطر 5-37)
```tsx
export interface AuthUser {
  id: number;
  username: string;
  display_name: string;
  role: 'admin' | 'engineer';
}
```
- المستخدم المسجل: رقم، اسم دخول، اسم عرض، و**الدور** (`admin` = المطور بكل الصلاحيات، `engineer` = تشغيل كامل بدون استيراد/تصدير Excel وإدارة المستخدمين).

```tsx
export interface AppSettings {
  classification_threshold_minutes: number;   // حد التصنيف (300 دقيقة)
  classification_boundary_rule: 'minor' | 'major'; // لو المدة = الحد بالظبط
  hours_per_day: number;                       // ساعات التشغيل اليومية (24)
}
```
- إعدادات الحساب اللي صفحة "تسجيل عطل" محتاجاها عشان تعرض التصنيف لحظياً قبل الحفظ.

```tsx
export interface ToastItem {
  id: number;
  type: 'success' | 'error' | 'info';
  message: string;
}
```
- إشعار منبثق واحد.

```tsx
interface AppContextValue {
  lang: Lang;                     setLang: (l: Lang) => void;
  theme: 'light' | 'dark';        toggleTheme: () => void;
  tr: (key: TranslationKey) => string;
  user: AuthUser | null;          authLoading: boolean;
  login: (username: string, password: string) => Promise<void>;
  logout: () => void;
  settings: AppSettings;          refreshSettings: () => Promise<void>;
  notify: (message: string, type?: ToastItem['type']) => void;
}
```
- "العقد": كل اللي الـ Context بيقدمه. `ToastItem['type']` = نفس نوع خاصية `type` في `ToastItem`.

```tsx
const AppContext = createContext<AppContextValue | null>(null);
```
- إنشاء الـ Context بقيمة ابتدائية `null` (عشان نكشف لو حد استخدمه بره الـ Provider).

### الحالات (State) — سطر 41-55
```tsx
export function AppProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => (localStorage.getItem('maint_lang') === 'ar' ? 'ar' : 'en'));
```
- **اللغة:** تتقري من `localStorage` (`maint_lang`)؛ لو `'ar'` يبقى عربي، غير كده **إنجليزي افتراضياً**. الدالة الكسولة `() => ...` تخلي القراءة تحصل مرة واحدة.

```tsx
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = localStorage.getItem('maint_theme');
    if (saved === 'dark' || saved === 'light') return saved;
    return 'light';
  });
```
- **الثيم:** من `maint_theme`، والافتراضي فاتح. الفحص الصريح بيمنع قيمة غريبة متخزنة تبوّظ الحالة.

```tsx
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(true);
```
- `user`: يبدأ فاضي.
- `authLoading`: يبدأ `true` = "لسه بنتحقق من الجلسة" (وده اللي `AppRoutes` بيستخدمه لعرض "جاري التحميل").

```tsx
  const [settings, setSettings] = useState<AppSettings>({
    classification_threshold_minutes: 300,
    classification_boundary_rule: 'minor',
    hours_per_day: 24,
  });
  const [toasts, setToasts] = useState<ToastItem[]>([]);
```
- إعدادات افتراضية مطابقة لقواعد الإكسيل (300 دقيقة، التساوي = Minor، 24 ساعة) لحد ما الإعدادات الحقيقية توصل من السيرفر.
- `toasts`: قائمة الإشعارات الظاهرة حالياً.

### Effect اللغة والاتجاه (سطر 57-61)
```tsx
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    localStorage.setItem('maint_lang', lang);
  }, [lang]);
```
- كل ما اللغة تتغير:
  - `document.documentElement` = عنصر `<html>` نفسه. نغيّر `lang` (للنطق وقارئات الشاشة) و **`dir`**: عربي ← `rtl` (من اليمين للشمال)، إنجليزي ← `ltr`.
  - تغيير `dir` على `<html>` بيقلب **التصميم كله** تلقائياً، لأن الـ CSS مكتوب بخصائص منطقية زي `padding-inline`, `margin-inline-start`, `inset-inline-end` (بتتقلب حسب الاتجاه)، بدل `left/right` الثابتة.
  - خزّن الاختيار عشان يفضل بعد إعادة الفتح.

### Effect الثيم (سطر 63-66)
```tsx
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('maint_theme', theme);
  }, [theme]);
```
- يحط `data-theme="dark"` أو `"light"` على `<html>`. في `tokens.css` فيه بلوك `[data-theme='dark']` بيغيّر قيم كل متغيرات الألوان، فالتطبيق كله يقلب غامق مرة واحدة من غير ما نلمس أي مكوّن.

### `refreshSettings` (سطر 68-76)
```tsx
  const refreshSettings = useCallback(async () => {
    if (!getAuthToken()) return;
    try {
      const res = await api.get<{ data: AppSettings }>('/settings');
      if (res.data) setSettings(res.data);
    } catch {
      // Keep default settings if unreachable
    }
  }, []);
```
- يجيب الإعدادات من `GET /api/settings` (محتاج توكن، فلو مفيش توكن يخرج فوراً).
- لو نجح → يحدّث `settings`. لو فشل → **يتجاهل** ويفضل على القيم الافتراضية (التطبيق مايقعش بسبب الإعدادات).
- `useCallback(..., [])` = نفس الدالة طول عمر التطبيق (مهمة لأنها dependency في الـ effect اللي جاي وفي `login`).

### Effect التحقق من الجلسة (سطر 78-101) — مهم جداً
```tsx
  useEffect(() => {
    const checkSession = async () => {
      const tok = getAuthToken();
      if (!tok) {
        setAuthLoading(false);
        return;
      }
```
- أول ما التطبيق يفتح: فيه توكن متخزن؟ لو لأ → خلاص "انتهى التحقق" (والنتيجة: صفحة الدخول).

```tsx
      try {
        const [res] = await Promise.all([api.get<{ user: AuthUser }>('/auth/me'), refreshSettings()]);
        setUser(res.user);
```
- **تحسين أداء:** بدل ما نسأل `/auth/me` الأول ونستنى، وبعدين نجيب `/settings`، بنبعت **الاتنين في نفس الوقت** بـ `Promise.all` → وقت فتح التطبيق بقى تقريباً نص اللي كان.
- `const [res] = ...` = خد نتيجة أول وعد بس (`/auth/me`)؛ الثاني بيحدّث الإعدادات بنفسه.
- `setUser(res.user)` → المستخدم بقى معروف، فالتطبيق يفتح مباشرة من غير ما يطلب دخول.

```tsx
      } catch {
        setAuthToken(null);
        setUser(null);
      } finally {
        setAuthLoading(false);
      }
    };
    checkSession();
```
- لو التوكن مرفوض/منتهي → امسحه وارجع لحالة "مش مسجل".
- `finally` → في كل الأحوال "انتهى التحقق".

```tsx
    const onExpired = () => setUser(null);
    window.addEventListener('auth:expired', onExpired);
    return () => window.removeEventListener('auth:expired', onExpired);
  }, [refreshSettings]);
```
- **الطرف التاني من منطق 401:** يسمع لحدث `auth:expired` اللي `client.ts` بيطلقه. أول ما يحصل → `setUser(null)` → `AppRoutes` يعرض `LoginPage`.
- الـ cleanup بيشيل المستمع لما المكوّن يتشال (نظافة وعدم تكرار المستمعين — خصوصاً مع `StrictMode`).

### `login` (سطر 103-111)
```tsx
  const login = useCallback(
    async (username: string, password: string) => {
      const res = await api.post<{ token: string; user: AuthUser }>('/auth/login', { username, password });
      setAuthToken(res.token);
      setUser(res.user);
      await refreshSettings();
    },
    [refreshSettings]
  );
```
1. يبعت `POST /api/auth/login` باسم المستخدم والباسورد (بيعدي على `mutate` فالكاش يتمسح).
2. لو صح: السيرفر يرجّع `token` + بيانات `user`.
3. `setAuthToken(res.token)` → يتخزن في `localStorage` (والكاش يتمسح تاني).
4. `setUser(res.user)` → التطبيق يفتح.
5. يجيب الإعدادات.
- لو غلط: `api.post` بيرمي `RequestError`، و`login` مابيمسكوش → بيوصل لـ `LoginPage` اللي بتعرض الرسالة.

### `logout` (سطر 113-116)
```tsx
  const logout = useCallback(() => {
    setAuthToken(null);
    setUser(null);
  }, []);
```
- خروج محلي بالكامل: امسح التوكن + الكاش + المستخدم. (التوكن stateless فمش محتاج طلب للسيرفر.)

### `notify` — نظام الإشعارات (سطر 118-126)
```tsx
  const notify = useCallback((message: string, type: ToastItem['type'] = 'success') => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev.slice(-2), { id, type, message }]);
    if (type !== 'error') {
      setTimeout(() => {
        setToasts((prev) => prev.filter((item) => item.id !== id));
      }, 4500);
    }
  }, []);
```
- النوع الافتراضي `success`.
- `id` فريد (الوقت + رقم عشوائي) عشان نقدر نشيل الإشعار ده بالذات.
- `prev.slice(-2)` = خد آخر 2 إشعارات قدام بس، وزوّد الجديد → **أقصى حاجة 3 إشعارات** على الشاشة.
- الإشعارات العادية تختفي لوحدها بعد **4.5 ثانية**. أما **إشعارات الخطأ فتفضل** لحد ما المستخدم يقفلها بنفسه (عشان مايفوتهوش خطأ مهم).

### الدوال الصغيرة (سطر 128-130)
```tsx
  const tr = useCallback((key: TranslationKey) => t(lang, key), [lang]);
  const setLang = useCallback((l: Lang) => setLangState(l), []);
  const toggleTheme = useCallback(() => setTheme((prev) => (prev === 'light' ? 'dark' : 'light')), []);
```
- `tr('save')` → "حفظ" أو "Save" حسب اللغة الحالية. بتتعمل من جديد لما اللغة تتغير بس (`[lang]`)، فكل المكوّنات اللي بتستخدمها تعيد الرسم باللغة الجديدة.
- `setLang`: غلاف ثابت لتغيير اللغة.
- `toggleTheme`: قلب فاتح ↔ غامق.

### الـ Provider ورسم الإشعارات (سطر 132-154)
```tsx
  return (
    <AppContext.Provider
      value={{ lang, setLang, theme, toggleTheme, tr, user, authLoading, login, logout, settings, refreshSettings, notify }}
    >
      {children}
```
- `Provider` بيوزّع الـ `value` ده على كل المكوّنات تحت (`children` = `SplashScreen` + `AppRoutes`).

```tsx
      <div className="toast-container" aria-live="polite">
        {toasts.map((item) => (
          <div key={item.id} className={`toast ${item.type}`} role={item.type === 'error' ? 'alert' : 'status'}>
            <span>{item.message}</span>
            <button
              className="icon-btn"
              style={{ width: 28, height: 28 }}
              onClick={() => setToasts((prev) => prev.filter((x) => x.id !== item.id))}
              aria-label="Close"
            >
              ×
            </button>
          </div>
        ))}
      </div>
    </AppContext.Provider>
  );
}
```
- حاوية الإشعارات مرسومة **هنا في الـ Provider** (مش في كل صفحة) → تظهر فوق أي صفحة، حتى صفحة الدخول.
- `.map(...)` = لكل إشعار ارسم `div`. الـ `key` لازم يكون فريد عشان React يعرف أنهي عنصر اتشال.
- الكلاس `toast success` / `toast error` → في CSS خط ملون على جنب الإشعار (أخضر للنجاح، وردي/أحمر للخطأ).
- `aria-live="polite"` و `role="alert"/"status"` → قارئات الشاشة تقرا الإشعار (إتاحة).
- زرار `×` يشيل الإشعار ده فوراً.

### `useApp` (سطر 156-160)
```tsx
export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
```
- Hook مخصص: أي مكوّن يكتب `const { tr, notify } = useApp();`.
- لو حد استخدمه بره `AppProvider` → خطأ واضح بدل أخطاء غامضة.

---

## `client/src/i18n/translations.ts`

**الدور:** قاموس الترجمة (عربي/إنجليزي) + دوال تنسيق الأرقام والمدد + دالة توحيد النص العربي.

### نوع اللغة وأسماء الشهور (سطر 1-31)
```ts
export type Lang = 'ar' | 'en';

export const ARABIC_MONTHS = ['يناير', 'فبراير', 'مارس', 'ابريل', 'مايو', 'يونيه', 'يوليو', 'اغسطس', 'سبتمبر', 'اكتوبر', 'نوفمبر', 'ديسمبر'];
export const ENGLISH_MONTHS = ['Jan', 'Feb', ..., 'Dec'];
```
- مصفوفتين بأسماء الشهور. الفهرس يبدأ من 0، فشهر رقم `m` بنجيبه بـ `ENGLISH_MONTHS[m - 1]` (زي ما هتشوف في صفحة الإجازات).
- الأسماء العربية مكتوبة بنفس صيغة ملف الإكسيل الأصلي (`ابريل`، `يونيه` بدون همزات) للتطابق.

### القاموس `dict` (سطر 33-224)
```ts
const dict = {
  ar: {
    appName: 'إدارة وتحليل الأعطال',
    navAnalysis: 'التحليل',
    ...
  },
  en: {
    appName: 'Maintenance Analytics',
    navAnalysis: 'Analysis',
    ...
  },
};
```
- **النمط:** Object فيه لغتين، كل لغة فيها **نفس المفاتيح** بقيم مختلفة. المفتاح اسم ثابت بالإنجليزي يُستخدم في الكود، والقيمة النص اللي يظهر.
- مجموعات المفاتيح (حوالي 93 مفتاح):
  - **التنقل:** `navAnalysis`, `navCompare`, `navDuplicates`, `navBreakdowns`, `navMachines`, `navTechnicians`, `navDaysOff`, `navSettings`, `sectionAnalysis`, `sectionData`, `addBreakdown`.
  - **التحليل:** `upToDate`, `monthly`, `trends`, `year`, `month`, `exportExcel`, `summaryView`, `fullView`, `hideEmpty`, `showAll`, `overall`, `allUtilities`, `allYears`, `yearVsYear`, `perTechnician`, `perMachine`.
  - **أسماء التجميع:** `plant`, `department`, `machineType`, `machine`, `technician` (لاحظ إن العربي "المسئول عن الحل" زي عمود الإكسيل).
  - **المقاييس:** `totalBreakdowns`, `totalDowntime`, `repairTime`, `mttr`, `mtbf`, `major`, `minor`, `prodEffect`, `prodEffectYes`, `noProdEffect`.
  - **أزرار وأفعال عامة:** `search`, `reset`, `save`, `saveAndAnother`, `cancel`, `close`, `edit`, `deactivate`, `reactivate`, `remove`, `restore`, `actions`.
  - **الحالات:** `active`, `inactive`, `removed`, `status`, `all`, `yes`, `no`.
  - **فورم العطل:** `date`, `from`, `to`, `duration`, `description`, `solution`, `prodDuration`, `uniqueKey`, `pendingSolution`, `repeatedOnly`, `quickAdd`.
  - **رسائل:** `noData`, `loading`, `retry`.
  - **وحدات:** `minUnit` (د / min), `hrUnit` (س / h), `breakdownsCount`.
  - **الإجازات:** `daysOffTitle`, `calDays`, `daysOffCol`, `workingDays`, `workingMinutes`, `saveChanges`.
  - **المتكررة:** `rootCauseLabel`, `saveNote`.
  - **الإعدادات:** `settingsRules`, `settingsLists`, `settingsImport`, `thresholdLabel`, `boundaryLabel`, `hoursPerDayLabel`.
- ملحوظة: نصوص كتير في الصفحات مكتوبة مباشرة بأسلوب `lang === 'ar' ? '...' : '...'` بدل القاموس — ده أسلوب سريع للنصوص اللي بتظهر في مكان واحد بس.

### نوع المفتاح ودالة الترجمة (سطر 226-230)
```ts
export type TranslationKey = keyof typeof dict.ar;

export function t(lang: Lang, key: TranslationKey): string {
  return dict[lang][key] ?? dict.en[key] ?? key;
}
```
- `keyof typeof dict.ar` = نوع مستنتج تلقائياً = "أي مفتاح موجود في القاموس العربي". لو كتبت `tr('sav')` بالغلط، TypeScript **يرفض البناء**. حماية ممتازة من الأخطاء.
- `t`: هات الترجمة باللغة المطلوبة؛ لو مش موجودة جرّب الإنجليزي؛ لو مش موجود رجّع اسم المفتاح نفسه (`??` = "لو القيمة null/undefined خد اللي بعدي").

### `formatNumber` (سطر 232-238)
```ts
export function formatNumber(n: number | null | undefined, decimals = 0): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '–';
  return n.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}
```
- قيمة فاضية أو `NaN` → شَرطة `–` (زي قاعدة المشروع: مفيش `#DIV/0!` أبداً).
- غير كده: تنسيق بفواصل الآلاف (`12,345`) بأرقام إنجليزية دايماً (`en-US`) حتى في الواجهة العربية، عشان الأرقام تبقى واضحة ومتناسقة مع الإكسيل. `decimals` = عدد الخانات العشرية (افتراضي 0).

### `formatPercent` (سطر 240-243)
```ts
export function formatPercent(ratio: number | null | undefined): string {
  if (ratio === null || ratio === undefined || Number.isNaN(ratio)) return '–';
  return `${(ratio * 100).toFixed(1)}%`;
}
```
- يحوّل نسبة عشرية (0.953) لنص `95.3%` بخانة عشرية واحدة.

### `formatDurationParts` (سطر 245-259)
```ts
export function formatDurationParts(minutes, lang): { primary: string; secondary: string } {
  if (minutes === null || minutes === undefined || Number.isNaN(minutes)) {
    return { primary: '–', secondary: '' };
  }
  const m = Math.round(minutes);
  const h = Math.floor(m / 60);
  const rem = m % 60;
  const primary = `${formatNumber(m)} ${t(lang, 'minUnit')}`;
  if (h === 0) return { primary, secondary: '' };
  const secondary =
    rem > 0
      ? `${formatNumber(h)} ${t(lang, 'hrUnit')} ${rem} ${t(lang, 'minUnit')}`
      : `${formatNumber(h)} ${t(lang, 'hrUnit')}`;
  return { primary, secondary };
}
```
- بيرجّع شكلين للمدة:
  - `primary`: بالدقايق دايماً، مثلاً `135 min` / `135 د` (الوحدة الأساسية في الإكسيل).
  - `secondary`: بالساعات والدقايق للقراءة الأسهل، مثلاً `2 h 15 min`. لو أقل من ساعة → فاضي. لو ساعات مضبوطة → `2 h` بس.
- `%` = باقي القسمة: `135 % 60 = 15`.

### `normalizeArabicClient` (سطر 261-269)
```ts
export function normalizeArabicClient(text: string): string {
  return text
    .trim()                      // شيل المسافات في الأول والآخر
    .replace(/\s+/g, ' ')        // أي مسافات متتالية → مسافة واحدة
    .replace(/[أإآ]/g, 'ا')      // توحيد الألف
    .replace(/ة/g, 'ه')          // التاء المربوطة → هاء
    .replace(/ى/g, 'ي')          // الألف المقصورة → ياء
    .toLowerCase();              // الإنجليزي حروف صغيرة
}
```
- نسخة الواجهة من نفس منطق الباك إند لتوليد **المفتاح الموحد (Unique Key)**: "ماكينة التعبئة" و"ماكينه  التعبئه" يبقوا نفس المفتاح. صفحة "تسجيل عطل" بتستخدمها للمعاينة اللحظية؛ والسيرفر هو المرجع النهائي عند الحفظ.

---

## `client/src/components/SplashScreen.tsx`

**الدور:** شاشة البداية (اسم التطبيق + `Developed by Eng.Osama Nabih`) بتظهر **مرة واحدة في كل جلسة متصفح**، ولفترة قصيرة.

```tsx
// سطر 1-3
import React, { useEffect, useState } from 'react';
import { Layers } from 'lucide-react';
import { useApp } from '../app/AppContext';
```
- `Layers`: أيقونة الطبقات (شعار التطبيق داخل الواجهة).

```tsx
// سطر 5-8
export function SplashScreen() {
  const { tr } = useApp();
  const [visible, setVisible] = useState<boolean>(() => !sessionStorage.getItem('maint_intro_shown'));
  const [fading, setFading] = useState(false);
```
- `sessionStorage` = زي `localStorage` بس **بيتمسح لما تقفل التاب**. لو العلامة `maint_intro_shown` مش موجودة → الشاشة تظهر. لو موجودة (عملت Refresh في نفس الجلسة) → ماتظهرش.
- `fading`: هل بدأ تأثير الاختفاء التدريجي.

```tsx
// سطر 10-21
  useEffect(() => {
    if (!visible) return;
    const t1 = setTimeout(() => setFading(true), 700);
    const t2 = setTimeout(() => {
      sessionStorage.setItem('maint_intro_shown', '1');
      setVisible(false);
    }, 1000);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [visible]);
```
- **شاشة بداية أقصر (تحسين أداء/تجربة):**
  - بعد **0.7 ثانية**: يبدأ الاختفاء التدريجي (كلاس `fading` → في CSS `opacity: 0` مع `transition`).
  - بعد **1 ثانية**: يسجّل إنها اتعرضت في `sessionStorage` ويشيل المكوّن تماماً.
- الـ cleanup بيلغي المؤقتين لو المكوّن اتشال بدري (يمنع تحديث حالة لمكوّن مش موجود).
- ولأن التطبيق تحتها بيتحقق من الجلسة في نفس الوقت، الثانية دي مش وقت ضايع.

```tsx
// سطر 23-40
  if (!visible) return null;

  return (
    <div className={`splash-screen ${fading ? 'fading' : ''}`} role="status" aria-label="Loading">
      <div className="splash-card">
        <div className="splash-mark">
          <Layers size={26} strokeWidth={2} />
        </div>
        <div className="splash-title">{tr('appName')}</div>
        <div className="splash-divider" />
        <div className="splash-credit">
          <span>Developed by</span>
          <strong>Eng.Osama Nabih</strong>
        </div>
      </div>
    </div>
  );
}
```
- `return null` = ماترسمش حاجة.
- `.splash-screen`: `position: fixed; inset: 0; z-index: 9999` → تغطي الشاشة كلها فوق أي حاجة.
- `.splash-card`: فيها أنيميشن `splashUp` (طلوع خفيف لفوق مع ظهور).
- `.splash-mark`: مربع غامق فيه الأيقونة. `.splash-title`: اسم التطبيق بلغة المستخدم. `.splash-divider`: خط أخضر قصير. `.splash-credit`: سطر المطور (`direction: ltr` دايماً).

---

## `client/src/layouts/AppShell.tsx`

**الدور:** "الإطار" الثابت حوالين كل الصفحات: الشريط العلوي (Top Nav) للديسكتوب، القائمة الجانبية المنزلقة (Drawer) للموبايل، منطقة المحتوى، الفوتر، وشريط التنقل السفلي للموبايل.

### الاستيرادات (سطر 1-23)
```tsx
import React, { useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { AlertTriangle, BarChart3, CalendarX, Cog, GitCompare, Globe, Layers, LogOut, Menu, Moon,
         Plus, PlusCircle, Repeat, SlidersHorizontal, Sun, Users, Wrench, X } from 'lucide-react';
import { useApp } from '../app/AppContext';
```
- أيقونات: `BarChart3` تحليل، `GitCompare` مقارنة، `AlertTriangle` أعطال، `Repeat` متكررة، `Cog` معدات، `Wrench` فنيين، `CalendarX` إجازات، `SlidersHorizontal` إعدادات، `Users` مستخدمين، `Globe` لغة، `Moon/Sun` ثيم، `LogOut` خروج، `Menu/X` فتح/قفل القائمة، `Plus/PlusCircle` إضافة.

### الحالة والمتغيرات (سطر 25-32)
```tsx
export function AppShell({ children }: { children: React.ReactNode }) {
  const { lang, setLang, theme, toggleTheme, tr, user, logout } = useApp();
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
```
- `children` = الصفحة الحالية (جاية من `Routes`).
- `mobileOpen`: هل قائمة الموبايل الجانبية مفتوحة.
- `location`: العنوان الحالي. `navigate`: للتنقل بالكود (من الأزرار).

```tsx
  const isAnalysisRoute =
    location.pathname.startsWith('/analysis') && !location.pathname.startsWith('/analysis/duplicates');
```
- **ليه الحساب ده؟** لينك "التحليل" بيشاور على `/analysis/up-to-date`، بس عايزينه يبان "نشط" كمان في `/analysis/monthly` و `/analysis/trends`. وفي نفس الوقت صفحة المتكررة عنوانها `/analysis/duplicates` وليها لينك منفصل، فلازم نستثنيها.

### قوائم التنقل (سطر 34-50)
```tsx
  const navItems = [
    { to: '/analysis/up-to-date', label: tr('navAnalysis'), icon: BarChart3, customActive: isAnalysisRoute },
    { to: '/compare', label: tr('navCompare'), icon: GitCompare },
    { to: '/breakdowns', label: tr('navBreakdowns'), icon: AlertTriangle },
    { to: '/analysis/duplicates', label: tr('navDuplicates'), icon: Repeat },
    { to: '/machines', label: tr('navMachines'), icon: Cog },
    { to: '/technicians', label: tr('navTechnicians'), icon: Wrench },
    { to: '/days-off', label: tr('navDaysOff'), icon: CalendarX },
  ];
```
- مصفوفة بيانات بدل ما نكتب 7 لينكات يدوي؛ بنعمل `.map` عليها. أول عنصر بس فيه `customActive` (منطق النشاط المخصص).

```tsx
  const drawerItems = [
    ...navItems,
    ...(user?.role === 'admin'
      ? [{ to: '/settings?tab=users', label: lang === 'ar' ? 'المستخدمين والنشاط' : 'Users & Activity', icon: Users }]
      : []),
    { to: '/settings', label: tr('navSettings'), icon: SlidersHorizontal },
  ];
```
- قائمة الموبايل = نفس عناصر الديسكتوب + (لو **admin** بس) "المستخدمين والنشاط" + الإعدادات.
- `...(شرط ? [عنصر] : [])` = حيلة لإضافة عنصر بشرط: لو مش admin بنفرد مصفوفة فاضية = ولا حاجة.
- **فرق admin/engineer:** المهندس ماشافش لينك المستخدمين أصلاً (وحتى لو كتب العنوان، الباك إند بيرد `403`).

```tsx
  const closeMobile = () => setMobileOpen(false);
```

### الشريط العلوي (سطر 54-147)
```tsx
  return (
    <div className="app-shell">
      <header className="topnav">
        <div className="topnav-brand">
          <button className="icon-btn mobile-only" onClick={() => setMobileOpen(true)} aria-label="Open menu">
            <Menu size={20} />
          </button>
          <NavLink to="/analysis/up-to-date" className="topnav-brand">
            <span className="brand-mark"><Layers size={15} strokeWidth={2.2} /></span>
            <span>{tr('appName')}</span>
          </NavLink>
        </div>
```
- `.app-shell`: عمود flex بارتفاع الشاشة على الأقل (عشان الفوتر ينزل لتحت).
- `.topnav`: `position: sticky; top: 0` → يفضل ظاهر فوق وانت بتعمل Scroll.
- زرار القائمة (☰) عليه `mobile-only` → مخفي في الديسكتوب، يظهر تحت عرض 1023px.
- الشعار + اسم التطبيق لينك يرجعك للتحليل.

```tsx
        <nav className="topnav-links" aria-label="Main navigation">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                `topnav-link ${item.customActive !== undefined ? (item.customActive ? 'active' : '') : isActive ? 'active' : ''}`
              }
            >
              {item.label}
            </NavLink>
          ))}
        </nav>
```
- `NavLink` بيقبل `className` كدالة بتستلم `{ isActive }` (هل العنوان الحالي مطابق).
- المنطق: لو العنصر عنده `customActive` معرّف → استخدمه. غير كده → استخدم `isActive` بتاع الراوتر.
- الكلاس `active` في CSS: لون أغمق + خط سفلي 2px (`::after`).
- `.topnav-links` بيتخفي تحت 1023px (يتعوض بالـ Drawer والشريط السفلي).

```tsx
        <div className="topnav-actions">
          <button className="btn btn-primary btn-sm" style={{ height: 32, fontWeight: 600 }} onClick={() => navigate('/breakdowns/new')}>
            <Plus size={14} />
            <span>{tr('addBreakdown')}</span>
          </button>
```
- زرار "تسجيل عطل" الرئيسي — أهم عملية يومية، فهو دايماً ظاهر.

```tsx
          {user?.role === 'admin' && (
            <button className="icon-btn" onClick={() => navigate('/settings?tab=users')} title={...} aria-label="Users and Activity">
              <Users size={17} />
            </button>
          )}
```
- **admin فقط:** أيقونة 👥 تفتح الإعدادات على تبويب المستخدمين وسجل الدخول. `&&` = ارسم لو الشرط صح.

```tsx
          <button className="icon-btn" onClick={() => navigate('/settings')} title={tr('navSettings')} aria-label={tr('navSettings')}>
            <SlidersHorizontal size={17} />
          </button>

          <button className="icon-btn" onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')} title={lang === 'ar' ? 'English' : 'العربية'} aria-label="Switch language">
            <Globe size={17} />
          </button>

          <button className="icon-btn" onClick={toggleTheme} title={theme === 'light' ? 'Dark mode' : 'Light mode'} aria-label="Toggle theme">
            {theme === 'light' ? <Moon size={17} /> : <Sun size={17} />}
          </button>
```
- الإعدادات (للجميع).
- **تبديل اللغة:** ضغطة واحدة تقلب عربي/إنجليزي → `setLang` → الـ effect في AppContext يغيّر `dir` → التصميم كله ينقلب.
- **تبديل الثيم:** الأيقونة نفسها بتتغير: قمر في الفاتح (يعني "اقلب غامق")، شمس في الغامق.

```tsx
          {user && (
            <button className="icon-btn" onClick={logout}
              title={`${user.display_name} (${user.role}) — ${lang === 'ar' ? 'تسجيل الخروج' : 'Sign out'}`}
              aria-label="Sign out">
              <LogOut size={16} />
            </button>
          )}
        </div>
      </header>
```
- زرار الخروج، والتلميح (`title`) بيوضح مين مسجل ودوره. الضغط → `logout()` → `user = null` → صفحة الدخول.

### قائمة الموبايل المنزلقة (سطر 149-181)
```tsx
      <div className={`mobile-drawer-backdrop ${mobileOpen ? 'open' : ''}`} onClick={closeMobile} />
      <aside className={`mobile-drawer ${mobileOpen ? 'open' : ''}`}>
```
- **الخلفية المعتمة (Backdrop):** طبقة شفافة غامقة مع blur؛ مخفية (`display: none`) إلا لو `open`. الضغط عليها يقفل القائمة.
- **الـ Drawer:** لوحة عرضها 270px `position: fixed` على جنب البداية (`inset-inline-start`: يمين في العربي، شمال في الإنجليزي). مخفية بـ `transform: translateX(100%)` في RTL و `-100%` في LTR (قاعدة `[dir='ltr'] .mobile-drawer`)، ولما تبقى `open` → `translateX(0)` مع أنيميشن انزلاق 240ms.

```tsx
        <div className="card-header" style={{ height: 60 }}>
          <div className="topnav-brand">
            <span className="brand-mark"><Layers size={15} /></span>
            <span>{tr('appName')}</span>
          </div>
          <button className="icon-btn" onClick={closeMobile} aria-label={tr('close')}>
            <X size={20} />
          </button>
        </div>
```
- رأس القائمة: الشعار + زرار قفل ✕.

```tsx
        <nav className="mobile-drawer-nav">
          {drawerItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink key={item.to} to={item.to} onClick={closeMobile}
                className={({ isActive }) =>
                  `mobile-drawer-item ${item.customActive !== undefined ? (item.customActive ? 'active' : '') : isActive ? 'active' : ''}`
                }>
                <Icon size={18} strokeWidth={1.8} />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>
      </aside>
```
- `const Icon = item.icon;` → لازم اسم المتغير يبدأ بحرف كبير عشان JSX يفهم إنه مكوّن (`<Icon />`).
- `onClick={closeMobile}` → اختيار صفحة يقفل القائمة تلقائياً.
- نفس منطق `active` بتاع الديسكتوب.

### المحتوى والفوتر (سطر 183-187)
```tsx
      <main className="page-content">{children}</main>

      <footer className="app-footer">
        Developed by <strong>Eng.Osama Nabih</strong>
      </footer>
```
- `.page-content`: عرض أقصى 1460px في النص، مع padding. على الموبايل padding سفلي 84px عشان الشريط السفلي مايغطيش آخر المحتوى.
- `.app-footer`: `margin-top: auto` يدفعه لآخر الصفحة، `direction: ltr` دايماً.

### شريط التنقل السفلي للموبايل (سطر 189-209)
```tsx
      <nav className="mobile-bottom-nav" aria-label="Mobile navigation">
        <div className="mobile-bottom-nav-inner">
          <NavLink to="/analysis/up-to-date" className={`mobile-nav-btn ${isAnalysisRoute ? 'active' : ''}`}>
            <BarChart3 size={20} /><span>{tr('navAnalysis')}</span>
          </NavLink>
          <NavLink to="/breakdowns" className={({ isActive }) => `mobile-nav-btn ${isActive ? 'active' : ''}`}>
            <AlertTriangle size={20} /><span>{tr('navBreakdowns')}</span>
          </NavLink>
          <NavLink to="/breakdowns/new" className={({ isActive }) => `mobile-nav-btn ${isActive ? 'active' : ''}`}>
            <PlusCircle size={22} /><span>{tr('addBreakdown')}</span>
          </NavLink>
          <button className="mobile-nav-btn" onClick={() => setMobileOpen(true)}>
            <Menu size={20} /><span>{lang === 'ar' ? 'المزيد' : 'More'}</span>
          </button>
        </div>
      </nav>
    </div>
  );
}
```
- شريط زي تطبيقات الموبايل الأصلية، بيظهر بس تحت 767px (`display: block` في الـ media query)، ثابت في أسفل الشاشة، وفيه `padding-bottom: env(safe-area-inset-bottom)` للآيفون.
- **4 أزرار** في Grid من 4 أعمدة: التحليل (بمنطق `isAnalysisRoute`)، الأعطال، تسجيل عطل (أيقونة أكبر شوية)، و"المزيد" اللي بيفتح الـ Drawer للباقي.
- ملحوظة: لينك `/breakdowns` في الراوتر v7 بيكون `isActive` كمان وانت في `/breakdowns/new` (لأنه بيطابق البادئة)، فممكن الزرارين يبانوا نشطين مع بعض في صفحة الإضافة — سلوك بصري بسيط مش خطأ وظيفي.

### ملخص الفروقات حسب الجهاز والدور

| العنصر | ديسكتوب (≥1024px) | تابلت (768–1023px) | موبايل (≤767px) |
|---|---|---|---|
| لينكات الشريط العلوي | ظاهرة | مخفية | مخفية |
| زرار ☰ | مخفي | ظاهر | ظاهر |
| شريط سفلي | مخفي | مخفي | ظاهر |
| الجداول | جدول | جدول | كروت `mobile-card` |

| العنصر | admin | engineer |
|---|---|---|
| أيقونة 👥 في الشريط العلوي | ✅ | ❌ |
| "المستخدمين والنشاط" في الـ Drawer | ✅ | ❌ |
| باقي التنقل | ✅ | ✅ |

---

## `client/src/styles/tokens.css`

**الدور:** "الـ Design Tokens" = كل الألوان والمقاسات كمتغيرات CSS في مكان واحد. أي مكان في التصميم بيستخدم `var(--اسم)`، فتغيير قيمة هنا يغيّر التطبيق كله.

### `:root` — الثيم الفاتح (سطر 1-58)
```css
:root {
  --bg-app: #F8F9FA;        /* خلفية الصفحة (رمادي فاتح جداً) */
  --bg-surface: #FFFFFF;    /* خلفية الكروت والشريط العلوي */
  --bg-subtle: #F4F5F7;     /* خلفيات خفيفة (hover، عنصر نشط) */
  --border: #E8EAEE;        /* الخطوط الرفيعة 1px */
  --border-strong: #D5D9E0;
  --text: #111318;          /* لون "الحبر" الأساسي */
  --text-muted: #717680;    /* نص ثانوي */
  --text-inverse: #FFFFFF;
```
- `:root` = عنصر `<html>`. المتغيرات هنا متاحة لكل الصفحة.
- أسلوب التصميم: "Sypher-inspired" — خلفيات بيضاء، حدود شعرية رفيعة، ونص شبه أسود.

- مجموعات المتغيرات الباقية:
  - **`--primary-*` (سطر 12-17):** اللون الأساسي = نفس الحبر الغامق (الأزرار الأساسية سودا في الفاتح).
  - **`--viz-*` (سطر 19-26):** ألوان الرسوم البيانية: زمردي `emerald` (الإيجابي/Minor)، ليموني `lime`، كهرماني `amber`، وردي `rose` (Major/خطر)، فحمي `charcoal`، رمادي `slate`.
  - **`--danger/warning/success/info-*` (سطر 28-40):** لكل حالة 3 قيم: لون النص (`-600`)، الخلفية (`-bg`)، الحد (`-border`). بتستخدمها الـ chips والتنبيهات.
  - **`--chart-*` (سطر 42-45):** ألوان ثابتة دلالياً: Major وردي، Minor أخضر، MTTR فحمي، MTBF أخضر.
  - **`--radius-*` (سطر 47-50):** استدارة الزوايا (6/12/16px، و 999px للشكل الكبسولة).
  - **`--shadow-*` (سطر 52-54):** 3 مستويات ظل (خفيف جداً للكروت، أوضح للقوائم، أقوى للـ Drawer).
  - **`--topbar-height: 60px`** و **`--font-sans`:** الخط IBM Plex Sans Arabic وبعده بدائل لو ماتحمّلش.

### `[data-theme='dark']` — الثيم الغامق (سطر 60-103)
```css
[data-theme='dark'] {
  --bg-app: #0A0B0E;
  --bg-surface: #121419;
  --text: #F5F7FA;
  --primary-500: #F5F7FA;   /* الزرار الأساسي يبقى فاتح على خلفية غامقة */
  --danger-bg: rgba(225, 29, 72, 0.14);  /* خلفيات شفافة بدل الألوان الفاتحة */
  ...
}
```
- **إزاي الثيم الغامق بيشتغل:** لما `AppContext` يحط `data-theme="dark"` على `<html>`، القاعدة دي بتنطبق وتعيد تعريف **نفس أسماء المتغيرات** بقيم غامقة. ولأن كل CSS بيستخدم `var(...)`، كل حاجة بتتقلب مرة واحدة بدون أي كود JavaScript إضافي.
- ألوان الرسوم بتبقى أفتح/أزهى شوية (`#22C55E` بدل `#16A34A`) عشان تبان على الخلفية الغامقة، وخلفيات الحالات بقت `rgba` شفافة.

---

## `client/src/styles/base.css`

**الدور:** كل تنسيقات التطبيق (حوالي 1300 سطر). مش هنشرح كل خاصية، لكن هنشرح الأقسام والكلاسات المهمة اللي بتشوفها في الكود.

### الأساسيات (سطر 1-42)
- `*, *::before, *::after { box-sizing: border-box; }` → العرض يشمل الـ padding والحدود (حسابات أسهل).
- `html, body`: خلفية `--bg-app`، لون `--text`، الخط الأساسي، حجم 14px، `antialiased` لنعومة الخط.
- **`.num`** (سطر 19-23): مهم جداً لواجهة عربية فيها أرقام:
  - `font-variant-numeric: tabular-nums` → كل الأرقام بنفس العرض (الأعمدة تبقى مرصوصة).
  - `direction: ltr; unicode-bidi: isolate` → الأرقام والتواريخ تتعرض صح من الشمال لليمين حتى جوه نص عربي (من غير ما `2024-04-15` تتقلب).
- `button, input, select, textarea { font-family: inherit; ... }` → عناصر الفورم تاخد نفس الخط.
- `:focus-visible` → حد واضح لما تتنقل بالكيبورد (إتاحة).

### خريطة الأقسام

| السطور | القسم | أهم الكلاسات |
|---|---|---|
| 44-135 | الشريط العلوي | `.app-shell`, `.topnav`, `.topnav-brand`, `.brand-mark`, `.topnav-links`, `.topnav-link(.active)`, `.topnav-actions` |
| 137-195 | قائمة الموبايل | `.mobile-drawer-backdrop(.open)`, `.mobile-drawer(.open)`, `.mobile-drawer-nav`, `.mobile-drawer-item(.active)` |
| 197-206 | منطقة المحتوى | `.page-content` (عرض أقصى 1460px) |
| 208-253 | شريط فرعي | `.subbar` (معلومات صغيرة تحت العنوان في صفحة التحليل) |
| 254-274 | شبكة Bento | `.bento-2col` (عمودين غير متساويين) |
| 275-312 | الكروت | `.card`, `.card-header`, `.card-title`, `.card-body` (أبيض، حد 1px، زوايا 12px) |
| 313-359 | شريط المقاييس الثلاثي | `.perf-strip` (لوحة "For All Utilities" في التحليل) |
| 360-399 | أعمدة equalizer وشريط التقدم | أعمدة رأسية للـ Availability، وشريط متدرج لنسبة Minor |
| 400-491 | شرائط ملخص وقوائم نقط | `.seg-summary-3`، قوائم بنقط ملونة |
| 492-521 | تبويبات كبسولة | Pill Tabs |
| 522-612 | الأزرار | `.btn`, `.btn-primary` (غامق), `.btn-secondary` (بحد), `.btn-ghost` (شفاف), `.btn-sm`, `.icon-btn` (زرار أيقونة مربع) |
| 613-674 | الفورم | `.field`, `.field-label`, `.field-hint`, `.req` (النجمة الحمرا), `.input`, `.select`, `.textarea` |
| 675-702 | Segmented Control | مجموعة أزرار متلاصقة للاختيار |
| 703-746 | الـ Chips | `.chip`, `.chip-success`, `.chip-warning`, `.chip-neutral`, `.chip-major` (وردي), `.chip-minor` (أخضر) |
| 747-758 | شريط الفلاتر | `.filter-bar` (صف flex بيلف على السطر الجاي) |
| 759-792 | التبويبات | Tabs صفحة الإعدادات/التحليل |
| 793-876 | الجداول | `.table-wrap` (Scroll أفقي لو لزم), `.data-table`, `.num-col` (أعمدة أرقام بمحاذاة النهاية), `tfoot` للإجماليات |
| 877-908 | شبكة الرسوم وفورم الإضافة | `.charts-grid`, `.form-layout`, `.sticky-summary` |
| 909-966 | Drawer و Modal | `.overlay` + `.modal` (نافذة في النص)، `.drawer-overlay` + `.drawer` (لوحة من الجنب بعرض أقصى 500px)، `.drawer-body`, `.drawer-footer` |
| 967-1000 | الإشعارات | `.toast-container` (فوق في جنب النهاية، z-index 80)، `.toast` + `.success`/`.error` (خط ملون على جنب البداية) |
| 1001-1140 | تنبيهات وحالة فاضية وشاشة البداية والفوتر | `.alert-info/-warning/-error`, `.empty-state`, `.splash-*`, `.app-footer`, `@keyframes splashUp` |
| 1142-1203 | كروت الموبايل والشريط السفلي | `.mobile-cards` (مخفية افتراضياً), `.mobile-card`, `.mobile-bottom-nav` (مخفي افتراضياً), `.mobile-nav-btn(.active)`, `.desktop-only`, `.mobile-only` |
| 1205-1241 | الاقتراحات التلقائية | `.suggestions-box`, `.suggestions-list`, `.suggestion-item` (لوصف العطل في صفحة الإضافة) |
| 1243-1305 | نقاط الاستجابة (Responsive) | 3 media queries |

### نقاط الاستجابة (Responsive) بالتفصيل (سطر 1243-1305)
```css
@media (max-width: 1180px) { .bento-2col { grid-template-columns: 1fr; } }
```
- أقل من 1180px: الشبكة ذات العمودين تبقى عمود واحد.

```css
@media (max-width: 1023px) {
  .topnav-links { display: none; }               /* اخفي لينكات الشريط العلوي */
  .charts-grid, .form-layout { grid-template-columns: 1fr; }
  .sticky-summary { position: static; }
  .mobile-only { display: inline-flex; }         /* اظهر زرار ☰ */
}
```

```css
@media (max-width: 767px) {
  .page-content { padding: 14px 12px 84px; }      /* مكان للشريط السفلي */
  .perf-strip, .seg-summary-3, .bento-sub-2col, .form-grid-2, .form-grid-3 { grid-template-columns: 1fr; }
  .input, .select { min-height: 44px; font-size: 16px; }  /* لمسة مريحة + منع زووم iOS */
  .btn { min-height: 40px; }
  .desktop-table-wrap { display: none; }          /* اخفي الجداول */
  .mobile-cards { display: flex; }                /* اظهر الكروت بدلها */
  .mobile-bottom-nav { display: block; }          /* اظهر الشريط السفلي */
  .desktop-only { display: none; }
  .toast-container { inset-inline-start: 12px; inset-inline-end: 12px; max-width: none; }
}
```
- **ده سر "جداول على الديسكتوب، كروت على الموبايل":** كل صفحة بترسم **الاتنين** (`desktop-table-wrap` و `mobile-cards`)، والـ CSS هو اللي بيقرر أنهي يظهر حسب عرض الشاشة.
- `font-size: 16px` في الإدخالات: لو أقل من 16px، سفاري على الآيفون بيعمل زووم تلقائي مزعج لما تضغط على الحقل.
- `min-height: 44px`: الحد الأدنى الموصى بيه لمساحة اللمس.

---

## `client/src/pages/LoginPage.tsx`

**الدور:** صفحة تسجيل الدخول (مفيش صفحة تسجيل حساب جديد — الحسابات بيعملها الـ admin بس). كارت أبيض في نص الشاشة.

### الحالات (سطر 1-11)
```tsx
import React, { useState } from 'react';
import { Eye, EyeOff, Globe, Layers, Lock, LogIn } from 'lucide-react';
import { useApp } from '../app/AppContext';

export function LoginPage() {
  const { lang, setLang, tr, login } = useApp();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
```
- `username` / `password`: قيم الحقول (Controlled Inputs = React هو اللي ماسك القيمة).
- `showPass`: إظهار/إخفاء الباسورد.
- `error`: رسالة الخطأ (فاضية = مفيش خطأ).
- `submitting`: بنبعت الطلب دلوقتي؟ (لتعطيل الزرار ومنع الضغط المتكرر).

### `handleSubmit` (سطر 13-35)
```tsx
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
```
- `preventDefault()`: يمنع السلوك الافتراضي للفورم (إعادة تحميل الصفحة كلها).

```tsx
    if (!username.trim() || !password) {
      setError(lang === 'ar' ? 'أدخل اسم المستخدم وكلمة المرور.' : 'Enter username and password.');
      return;
    }
```
- تحقق محلي سريع: لو حقل فاضي → رسالة، ومانبعتش للسيرفر خالص.

```tsx
    setError('');
    setSubmitting(true);
    try {
      await login(username.trim(), password);
```
- امسح الخطأ القديم، فعّل حالة الإرسال، ونادي `login` من الـ Context. لو نجح، `user` بيتملى و `AppRoutes` بيستبدل الصفحة دي بالتطبيق تلقائياً (مش محتاجين `navigate`).
- لاحظ: اسم المستخدم بيتعمله `trim()` (شيل مسافات زيادة)، لكن الباسورد **لأ** (المسافة ممكن تكون جزء منه).

```tsx
    } catch (err) {
      setError(
        lang === 'ar'
          ? 'اسم المستخدم أو كلمة المرور غير صحيحة.'
          : err instanceof Error
            ? err.message
            : 'Invalid credentials.'
      );
      setPassword('');
    } finally {
      setSubmitting(false);
    }
  };
```
- لو فشل: في العربي رسالة ثابتة واضحة؛ في الإنجليزي رسالة السيرفر نفسها (أو رسالة عامة).
- `setPassword('')`: يفضّي حقل الباسورد بعد المحاولة الفاشلة (ممارسة أمان وتجربة شائعة).
- `finally`: رجّع الزرار لحالته.
- (تذكير: الـ 401 هنا **مابيطلقش** `auth:expired` بسبب استثناء `/auth/login` في `client.ts`.)

### الشكل (سطر 37-147)
```tsx
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: 16, background: 'var(--bg-app)' }}>
      <div className="card" style={{ width: '100%', maxWidth: 400 }}>
        <div className="card-body" style={{ padding: 28, display: 'flex', flexDirection: 'column', gap: 18 }}>
```
- غلاف بملء الشاشة يوسّط الكارت أفقياً ورأسياً. الكارت عرضه أقصى 400px.

```tsx
          {/* سطر 51-71: الرأس */}
          <span className="brand-mark" ...><Layers size={18} /></span>
          <h1>{tr('appName')}</h1>
          <div className="field-hint">{lang === 'ar' ? 'تسجيل الدخول للمتابعة' : 'Sign in to continue'}</div>
          <button type="button" className="icon-btn" onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')} ...>
            <Globe size={17} />
          </button>
```
- الشعار واسم التطبيق وجملة توضيحية، وعلى الجنب زرار تبديل اللغة (موجود حتى قبل الدخول).
- `type="button"` مهم: من غيره، أي زرار جوه/قريب من فورم ممكن يتعامل كـ submit.

```tsx
          {/* سطر 73-77 */}
          {error && (
            <div className="alert-error" style={{ padding: '9px 12px' }}><span>{error}</span></div>
          )}
```
- صندوق الخطأ الوردي بيظهر بس لو فيه رسالة.

```tsx
          {/* سطر 79-91: حقل اسم المستخدم */}
          <form onSubmit={handleSubmit} ...>
            <div className="field">
              <label className="field-label">{lang === 'ar' ? 'اسم المستخدم' : 'Username'}</label>
              <input className="input" autoFocus autoComplete="username" dir="ltr"
                value={username} onChange={(e) => setUsername(e.target.value)} placeholder="username" />
            </div>
```
- `onSubmit` على الفورم → يشتغل بالضغط على الزرار **أو** Enter.
- `autoFocus`: المؤشر يقف في الحقل ده أول ما الصفحة تفتح.
- `autoComplete="username"`: يساعد مدير كلمات المرور في المتصفح.
- `dir="ltr"`: اسم المستخدم دايماً إنجليزي، فيتكتب من الشمال حتى في الواجهة العربية.
- `value` + `onChange` = نمط الـ Controlled Input: كل حرف بيحدّث الحالة، والحالة بتحدد اللي يظهر.

```tsx
            {/* سطر 93-116: حقل الباسورد مع زرار العين */}
            <div style={{ position: 'relative' }}>
              <input type={showPass ? 'text' : 'password'} className="input" autoComplete="current-password" dir="ltr"
                style={{ paddingInlineEnd: 38 }} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" />
              <button type="button" className="icon-btn" style={{ position: 'absolute', top: 1, insetInlineEnd: 2 }}
                onClick={() => setShowPass((v) => !v)} aria-label="Toggle password">
                {showPass ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
```
- `type` بيتبدل بين `password` (نقط) و `text` (ظاهر).
- زرار العين متموضع **فوق** الحقل في جنب النهاية (`insetInlineEnd` = يمين في LTR)، و `paddingInlineEnd: 38` بيسيب مكان عشان النص مايتداخلش معاه.
- `setShowPass((v) => !v)` = اقلب القيمة.

```tsx
            {/* سطر 118-121: زرار الدخول */}
            <button className="btn btn-primary" style={{ width: '100%', marginTop: 4, height: 40 }} disabled={submitting}>
              <LogIn size={16} />
              <span>{submitting ? tr('loading') : lang === 'ar' ? 'دخول' : 'Sign In'}</span>
            </button>
          </form>
```
- زرار submit (النوع الافتراضي لأي button جوه form). أثناء الإرسال: معطّل ونصه "جاري التحميل...".

```tsx
          {/* سطر 124-142: الفوتر */}
          <span><Lock size={12} /> {lang === 'ar' ? 'صلاحيات حسب الحساب' : 'Role-based access'}</span>
          <span dir="ltr">Developed by <strong>Eng.Osama Nabih</strong></span>
```
- سطر فاصل فيه: قفل + "صلاحيات حسب الحساب"، وعلى الجنب التاني اسم المطور.

---

## `client/src/pages/DaysOffPage.tsx`

**الدور:** محرر أيام الإجازات لـ 12 شهر في سنة معينة. أيام الإجازة بتأثر على **أيام التشغيل** و**دقائق التشغيل**، وبالتالي على حساب **MTBF** و **Availability** في التحليل.

**المعادلة:** أيام التشغيل = أيام الشهر − أيام الإجازة؛ دقائق التشغيل = أيام التشغيل × `hours_per_day` × 60.

### الأنواع والحالات (سطر 1-25)
```tsx
import React, { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import { api } from '../api/client';
import { useApp } from '../app/AppContext';
import { ENGLISH_MONTHS, formatNumber } from '../i18n/translations';

interface MonthRow {
  year: number;
  month: number;            // 1..12
  month_name_ar: string;    // الاسم العربي جاي من السيرفر
  calendar_days: number;    // 28..31
  days_off: number;         // القيمة المحفوظة
  working_days: number;
  available_minutes: number;
}
```
- شكل صف الشهر اللي السيرفر بيرجّعه.

```tsx
export function DaysOffPage() {
  const { lang, tr, notify } = useApp();
  const currentYear = new Date().getFullYear();
  const [year, setYear] = useState(currentYear);
  const [hoursPerDay, setHoursPerDay] = useState(24);
  const [months, setMonths] = useState<MonthRow[]>([]);
  const [draft, setDraft] = useState<Record<number, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
```
- `year`: السنة المختارة (الافتراضي السنة الحالية).
- `hoursPerDay`: جاي من السيرفر (إعداد قابل للتغيير).
- `months`: البيانات **المحفوظة** فعلاً.
- **`draft`**: المسودة = القيم اللي المستخدم بيكتبها (مفتاح = رقم الشهر، قيمة = نص). الفصل بين `months` و `draft` هو اللي بيخلينا نعرف أنهي شهر "اتعدّل ولسه ماتحفظش". القيم نصوص عشان حقل الإدخال ممكن يكون فاضي مؤقتاً وانت بتكتب.
- `loading` / `saving`: حالات التحميل والحفظ.

### `load` (سطر 27-41)
```tsx
  const load = async (y: number) => {
    setLoading(true);
    try {
      const res = await api.get<{ hours_per_day: number; months: MonthRow[] }>(`/days-off?year=${y}`);
      setHoursPerDay(res.hours_per_day);
      setMonths(res.months);
      const map: Record<number, string> = {};
      res.months.forEach((m) => {
        map[m.month] = String(m.days_off);
      });
      setDraft(map);
    } finally {
      setLoading(false);
    }
  };
```
- `GET /api/days-off?year=2024` → السيرفر يرجّع الـ 12 شهر (حتى اللي مالهاش سجل، بقيمة 0) + ساعات اليوم.
- يبني المسودة من القيم المحفوظة (يعني "مفيش تعديلات" في البداية).
- مفيش `catch`: لو فشل، الخطأ مابيتعرضش برسالة، بس `finally` بيقفل التحميل.

### Effect السنة (سطر 43-45)
```tsx
  useEffect(() => {
    load(year);
  }, [year]);
```
- أول ما الصفحة تفتح، وكل ما السنة تتغير → حمّل بياناتها.

### الشهور المعدّلة (سطر 47)
```tsx
  const modifiedMonths = months.filter((m) => Number(draft[m.month]) !== m.days_off);
```
- قيمة **محسوبة** كل رسمة (مش State): الشهور اللي قيمتها في المسودة مختلفة عن المحفوظة. بتُستخدم لعدّاد زرار الحفظ، ولتحديد إيه اللي يتبعت.

### `saveAll` (سطر 49-64)
```tsx
  const saveAll = async () => {
    if (modifiedMonths.length === 0) return;
    setSaving(true);
    try {
      for (const m of modifiedMonths) {
        const val = Number(draft[m.month]);
        await api.put(`/days-off/${year}/${m.month}`, { days_off: val });
      }
      notify(lang === 'ar' ? 'تم حفظ أيام الإجازات وتحديث حسابات MTBF.' : 'Days off saved and MTBF updated.');
      await load(year);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save', 'error');
    } finally {
      setSaving(false);
    }
  };
```
- لكل شهر معدّل **بالترتيب**: `PUT /api/days-off/2024/4` بـ `{ days_off: 3 }`. (`for...of` مع `await` = واحد ورا التاني، مش بالتوازي — أبسط وأأمن للترتيب.)
- كل `put` بيمسح كاش GET، فالتحليل لما تفتحه هيجيب أرقام MTBF جديدة.
- بعد النجاح: إشعار + إعادة تحميل (المسودة ترجع مطابقة للمحفوظ، وعلامات "معدّل" تختفي).
- لو حصل خطأ (مثلاً السيرفر رفض قيمة أكبر من أيام الشهر): إشعار خطأ يفضل ظاهر.

### الإجماليات (سطر 66-68)
```tsx
  const totalOff = months.reduce((s, m) => s + (Number(draft[m.month]) || 0), 0);
  const totalWorkDays = months.reduce((s, m) => s + Math.max(0, m.calendar_days - (Number(draft[m.month]) || 0)), 0);
  const totalMins = Math.round(totalWorkDays * hoursPerDay * 60);
```
- `reduce` = اجمع على كل الشهور. محسوبة من **المسودة** → الإجماليات بتتحدث لحظياً وانت بتكتب، قبل الحفظ.
- `|| 0` = لو الحقل فاضي (`NaN`) اعتبره صفر. `Math.max(0, ...)` = أيام التشغيل عمرها ما تبقى سالبة.

### الشكل (سطر 70-195)
```tsx
      <div className="page-header">
        <div>
          <h1>{tr('daysOffTitle')}</h1>
          <p className="page-subtitle">
            {lang === 'ar'
              ? `الوقت المتاح = (أيام الشهر − أيام الإجازة) × ${hoursPerDay} ساعة × 60 دقيقة.`
              : `Available time = (Calendar days − Days off) × ${hoursPerDay} h × 60 min.`}
          </p>
        </div>
        <button className="btn btn-primary" disabled={modifiedMonths.length === 0 || saving} onClick={saveAll}>
          <Save size={16} />
          <span>{tr('saveChanges')} {modifiedMonths.length > 0 ? `(${modifiedMonths.length})` : ''}</span>
        </button>
      </div>
```
- العنوان + المعادلة مكتوبة للمستخدم بقيمة الساعات الفعلية.
- زرار "حفظ التغييرات (3)": معطّل لو مفيش تعديلات أو بنحفظ، وبيعرض عدد الشهور المعدلة.

```tsx
      <div className="filter-bar">
        <label className="field-label">{tr('year')}:</label>
        <select className="select" style={{ width: 'auto' }} value={year} onChange={(e) => setYear(Number(e.target.value))}>
          {Array.from({ length: 8 }, (_, i) => currentYear - 3 + i).map((y) => (
            <option key={y} value={y}>{y}</option>
          ))}
        </select>
      </div>
```
- `Array.from({ length: 8 }, (_, i) => currentYear - 3 + i)` = 8 سنين: من 3 سنين فاتوا لـ 4 سنين جايين. (لو السنة الحالية 2026 → 2023..2030.)
- ملحوظة: تغيير السنة وانت عندك تعديلات مش محفوظة هيضيعها (مفيش تحذير).

```tsx
      <div className="card">
        {loading ? ( <div ...>{tr('loading')}</div> ) : ( <> ...جدول + كروت... </> )}
      </div>
```
- نمط "Ternary": لو بيحمّل اعرض "جاري التحميل"، غير كده اعرض المحتوى.

**الجدول (سطر 106-162) — للديسكتوب:**
```tsx
                  {months.map((m) => {
                    const val = Number(draft[m.month] ?? 0);
                    const workDays = Math.max(0, m.calendar_days - val);
                    const workMins = Math.round(workDays * hoursPerDay * 60);
                    const isDirty = val !== m.days_off;
                    return (
                      <tr key={m.month}>
                        <td style={{ fontWeight: 600 }}>
                          {lang === 'ar' ? m.month_name_ar : ENGLISH_MONTHS[m.month - 1]}
                          {isDirty && (<span className="chip chip-warning" ...>{lang === 'ar' ? 'معدّل' : 'edited'}</span>)}
                        </td>
                        <td className="num-col num">{m.calendar_days}</td>
                        <td className="num-col">
                          <input type="number" min={0} max={m.calendar_days} step={1} className="input num" ...
                            value={draft[m.month] ?? '0'}
                            onChange={(e) => setDraft((prev) => ({ ...prev, [m.month]: e.target.value }))} />
                        </td>
                        <td className="num-col num">{workDays}</td>
                        <td className="num-col num">{formatNumber(workMins)}</td>
                      </tr>
                    );
                  })}
```
- لكل شهر بنحسب لحظياً: القيمة من المسودة، أيام التشغيل، الدقائق، وهل "متعدّل" (`isDirty`).
- اسم الشهر: عربي من السيرفر، أو إنجليزي من `ENGLISH_MONTHS`.
- شارة صفراء "معدّل" جنب الشهر اللي اتغير ولسه ماتحفظش.
- حقل رقمي `min=0`, `max=أيام الشهر`. الـ `onChange` بيعمل نسخة جديدة من المسودة ويغيّر شهر واحد بس: `{ ...prev, [m.month]: value }` (الأقواس المربعة = اسم المفتاح متغير).
- **الـ `tfoot` (سطر 152-160):** صف الإجمالي: مجموع أيام الشهور، `totalOff`، `totalWorkDays`، `totalMins`.

**كروت الموبايل (سطر 164-189):** نفس البيانات بشكل كارت لكل شهر: الاسم، "أيام التشغيل / أيام الشهر"، وحقل الإجازة بنفس منطق `setDraft`. (من غير شارة "معدّل" ومن غير صف إجمالي.)

---

## `client/src/pages/DuplicatesPage.tsx`

**الدور:** صفحة **الأعطال المتكررة**: بتجمّع الأعطال اللي ليها نفس **المفتاح الموحد** (`machine | description` بعد التوحيد)، تعرض تاريخها، وتسمح بكتابة **السبب الجذري وخطة العمل** لكل مجموعة (بيتحفظ في جدول `duplicate_notes`).

### النوع (سطر 7-25)
```tsx
interface DuplicateGroup {
  unique_key: string;            // المفتاح الموحد (معرّف المجموعة)
  occurrences: number;           // عدد مرات التكرار
  total_duration: number;        // مجموع الدقائق
  machine_name: string;
  machine_type_name: string;
  sample_description: string;    // وصف نموذجي للعرض
  root_cause_action_plan: string;// الملاحظة المحفوظة
  records: Array<{ id; breakdown_date; duration_minutes; classification; description; solution; technician_name; plant_name }>;
}
```

### الحالات (سطر 27-34)
```tsx
  const { lang, tr, notify } = useApp();
  const [groups, setGroups] = useState<DuplicateGroup[]>([]);
  const [summary, setSummary] = useState({ repeated_faults: 0, total_records: 0 });
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
```
- `summary`: عدد المجموعات المتكررة وإجمالي السجلات.
- `expanded`: أنهي مجموعات مفتوحة (مفتاح = `unique_key`).
- `notes`: نص الملاحظة اللي بيتكتب لكل مجموعة (مسودة قبل الحفظ).

### `load` (سطر 36-56)
```tsx
  const load = async (q = '') => {
    setLoading(true);
    try {
      const qs = q.trim() ? `?q=${encodeURIComponent(q.trim())}` : '';
      const res = await api.get<{ summary: ...; groups: DuplicateGroup[] }>(`/analysis/duplicates${qs}`);
      setSummary(res.summary);
      setGroups(res.groups);
      const nextNotes: Record<string, string> = {};
      res.groups.forEach((g) => {
        nextNotes[g.unique_key] = g.root_cause_action_plan || '';
      });
      setNotes(nextNotes);
      if (res.groups.length > 0 && res.groups.length <= 3) {
        setExpanded({ [res.groups[0].unique_key]: true });
      }
    } finally {
      setLoading(false);
    }
  };
```
- `encodeURIComponent`: يحوّل نص البحث (خصوصاً العربي والمسافات) لصيغة آمنة في الـ URL.
- `GET /api/analysis/duplicates?q=...` → الملخص + المجموعات.
- يملا الملاحظات بالقيم المحفوظة.
- **لمسة تجربة:** لو النتايج قليلة (1 لـ 3 مجموعات، غالباً نتيجة بحث محدد) → افتح أول مجموعة تلقائياً.

### Effect البحث مع Debounce (سطر 58-61)
```tsx
  useEffect(() => {
    const timer = setTimeout(() => load(search), 250);
    return () => clearTimeout(timer);
  }, [search]);
```
- **Debounce:** مع كل حرف بتكتبه، المؤقت القديم بيتلغي (cleanup) ويتعمل مؤقت جديد. الطلب مابيتبعتش غير لما توقف كتابة **250ms**. ده بيمنع طلب لكل حرف. وبيشتغل كمان أول مرة (بحث فاضي = كل المجموعات).

### `saveNote` (سطر 63-73)
```tsx
  const saveNote = async (uniqueKey: string) => {
    try {
      await api.put('/analysis/duplicates/note', {
        unique_key: uniqueKey,
        root_cause_action_plan: notes[uniqueKey] ?? '',
      });
      notify(lang === 'ar' ? 'تم حفظ السبب الجذري وخطة العمل.' : 'Root cause & action plan saved.');
    } catch {
      notify(lang === 'ar' ? 'تعذر حفظ الملاحظة.' : 'Failed to save note.', 'error');
    }
  };
```
- `PUT /api/analysis/duplicates/note` بالمفتاح والنص → السيرفر يعمل إضافة أو تحديث (upsert) في `duplicate_notes`. الملاحظة مرتبطة بالمفتاح، فأي تكرار جديد لنفس العطل هيلاقي نفس الملاحظة. (وهي نفسها اللي بتطلع في عمود `Root cause & action plan` في شيت `Duplicated breakdowns` في تصدير الإكسيل.)

### الشكل (سطر 75-229)
- **الرأس (77-86):** العنوان + شرح إن التكرار = نفس المعدة ونفس الوصف بعد توحيد المسافات والكتابة العربية.
- **شريط الفلتر (88-100):** حقل بحث (بيغيّر `search` → Debounce → `load`)، وعلى الجنب الملخص: "12 عطل متكرر · 47 سجل". `marginInlineStart: 'auto'` بيزق الملخص لآخر الصف (في الاتجاهين).
- **3 حالات للمحتوى (102-226):**
  1. `loading` → "جاري التحميل".
  2. `groups.length === 0` → حالة فاضية بأيقونة `Repeat` ورسالة "لا توجد أعطال متكررة".
  3. غير كده → قائمة كروت، كارت لكل مجموعة.

**كارت المجموعة:**
```tsx
          {groups.map((g) => {
            const isOpen = Boolean(expanded[g.unique_key]);
            return (
              <div key={g.unique_key} className="card">
                <button onClick={() => setExpanded((prev) => ({ ...prev, [g.unique_key]: !prev[g.unique_key] }))} style={{ ... }}>
```
- الرأس كله **زرار** (منطقة ضغط كبيرة)؛ الضغط يقلب حالة الفتح للمجموعة دي بس.
- جوه الزرار (134-149):
  - chip رمادي بنوع المعدة، اسم المعدة بخط عريض (`dir="auto"` = المتصفح يحدد الاتجاه حسب النص: عربي أو إنجليزي).
  - chip أصفر `×5` بعدد التكرار.
  - مجموع المدة بالدقائق (`formatDurationParts(...).primary`).
  - تحتهم الوصف النموذجي.
  - سهم ⌃/⌄ حسب الحالة.

**لما المجموعة تتفتح (`isOpen &&`، سطر 152-221):**
- **جدول السجلات (154-183):** التاريخ، المصنع، الفني، التصنيف (chip وردي `chip-major` لو `Major`، أخضر `chip-minor` لو `Minor`)، المدة، والحل (أو `–` لو مفيش).
- **كروت الموبايل (185-200):** نفس البيانات مختصرة: التاريخ + التصنيف · المدة، المصنع · الفني، والحل لو موجود.
- **منطقة الملاحظة (202-219):**
```tsx
                        <textarea className="textarea" style={{ flex: 1, minHeight: 68 }}
                          value={notes[g.unique_key] ?? ''}
                          onChange={(e) => setNotes((prev) => ({ ...prev, [g.unique_key]: e.target.value }))}
                          placeholder={...} />
                        <button className="btn btn-primary btn-sm" onClick={() => saveNote(g.unique_key)}>
                          <Save size={15} /><span>{tr('saveNote')}</span>
                        </button>
```
  - حقل نص متعدد السطور مربوط بـ `notes[unique_key]`، وزرار "حفظ الملاحظة" ينادي `saveNote`. الحفظ يدوي بالزرار (مش تلقائي).

---

## `client/src/pages/MachinesPage.tsx`

**الدور:** إدارة المعدات: قائمة + بحث وفلاتر + إضافة/تعديل في Drawer جانبي + إيقاف/إعادة تفعيل (**Soft Delete** — المعدة مابتتمسحش، عشان السجلات التاريخية والتحليل يفضلوا سليمين).

### الأنواع (سطر 7-24)
```tsx
interface Machine {
  id: number;
  name: string;
  machine_number: string | null;   // كود اختياري
  plant_id: number | null;  department_id: number | null;  machine_type_id: number | null;
  plant_name: string | null; department_name: string | null; machine_type_name: string | null; // أسماء جاهزة للعرض (JOIN من السيرفر)
  is_active: boolean;
  breakdown_count: number;          // عدد أعطالها
}

interface RefItem { id: number; name: string; }   // عنصر قائمة مرجعية (مصنع/قسم/نوع)
```

### الحالات (سطر 26-40)
```tsx
  const { lang, tr, notify } = useApp();
  const [machines, setMachines] = useState<Machine[]>([]);
  const [plants, setPlants] = useState<RefItem[]>([]);
  const [depts, setDepts] = useState<RefItem[]>([]);
  const [types, setTypes] = useState<RefItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [q, setQ] = useState('');
  const [plantFilter, setPlantFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('true');

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editing, setEditing] = useState<Machine | null>(null);
  const [form, setForm] = useState({ name: '', machine_number: '', plant_id: '', department_id: '', machine_type_id: '' });
```
- **بيانات:** المعدات + 3 قوائم مرجعية للفلاتر والفورم.
- **فلاتر:** نص البحث `q`، المصنع (فاضي = الكل)، الحالة (`'true'` نشطة افتراضياً، `'false'` موقوفة، `'all'` الكل).
- **الـ Drawer:** مفتوح ولا لأ، `editing` (null = إضافة جديدة، Machine = تعديل)، و `form` = قيم الحقول (كلها نصوص لأن الـ select والـ input بيتعاملوا بنصوص).

### `load` بـ `useCallback` (سطر 42-53)
```tsx
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ is_active: statusFilter });
      if (q.trim()) params.set('q', q.trim());
      if (plantFilter) params.set('plant_id', plantFilter);
      const res = await api.get<{ data: Machine[] }>(`/machines?${params.toString()}`);
      setMachines(res.data);
    } finally {
      setLoading(false);
    }
  }, [q, plantFilter, statusFilter]);
```
- `URLSearchParams`: يبني الـ query string بأمان (`is_active=true&q=...&plant_id=3`)، وبيعمل encoding تلقائي.
- `GET /api/machines?...`.
- **ليه `useCallback` بالـ deps دي؟** عشان `load` تتعمل من جديد **بس** لما فلتر يتغير. والـ effect اللي تحت معتمد على `load`؛ فتغيير أي فلتر = `load` جديدة = الـ effect يشتغل = تحميل جديد. ده بيربط الفلاتر بالتحميل أوتوماتيك.

### تحميل القوائم المرجعية (سطر 55-65)
```tsx
  useEffect(() => {
    Promise.all([
      api.get<{ data: RefItem[] }>('/plants?is_active=true'),
      api.get<{ data: RefItem[] }>('/departments?is_active=true'),
      api.get<{ data: RefItem[] }>('/machine-types?is_active=true'),
    ]).then(([p, d, t]) => {
      setPlants(p.data);
      setDepts(d.data);
      setTypes(t.data);
    }).catch(() => {});
  }, []);
```
- مرة واحدة عند فتح الصفحة: 3 طلبات **بالتوازي**. ولأنها GET، بتستفيد من الكاش (لو صفحة تانية جابتهم من أقل من 30 ثانية، النتيجة فورية؛ ولو اتطلبوا في نفس اللحظة من مكانين، بيتبعت طلب واحد).
- `.catch(() => {})`: لو فشلوا، تجاهل (القوائم هتفضل فاضية والصفحة مش هتقع).

### Effect التحميل مع Debounce (سطر 67-70)
```tsx
  useEffect(() => {
    const timer = setTimeout(load, 200);
    return () => clearTimeout(timer);
  }, [load]);
```
- نفس فكرة الـ Debounce بـ 200ms: وانت بتكتب في البحث، الطلب مابيتبعتش غير لما تقف.

### `openAdd` (سطر 72-82)
```tsx
  const openAdd = () => {
    setEditing(null);
    setForm({
      name: '',
      machine_number: '',
      plant_id: String(plants[0]?.id || ''),
      department_id: String(depts[0]?.id || ''),
      machine_type_id: String(types[0]?.id || ''),
    });
    setDrawerOpen(true);
  };
```
- وضع "إضافة": فورم فاضي، لكن المصنع/القسم/النوع **متختار مسبقاً أول عنصر** في كل قائمة (توفير ضغطات). `plants[0]?.id || ''` = لو القائمة فاضية خليه فاضي.

### `openEdit` (سطر 84-94)
```tsx
  const openEdit = (m: Machine) => {
    setEditing(m);
    setForm({
      name: m.name,
      machine_number: m.machine_number || '',
      plant_id: m.plant_id ? String(m.plant_id) : '',
      department_id: m.department_id ? String(m.department_id) : '',
      machine_type_id: m.machine_type_id ? String(m.machine_type_id) : '',
    });
    setDrawerOpen(true);
  };
```
- وضع "تعديل": يملا الفورم من بيانات المعدة (الأرقام بتتحول لنصوص، و null بيبقى نص فاضي).

### `saveForm` (سطر 96-117)
```tsx
  const saveForm = async () => {
    try {
      const payload = {
        name: form.name.trim(),
        machine_number: form.machine_number.trim() || null,
        plant_id: form.plant_id ? Number(form.plant_id) : null,
        department_id: form.department_id ? Number(form.department_id) : null,
        machine_type_id: form.machine_type_id ? Number(form.machine_type_id) : null,
      };
```
- تجهيز البيانات للسيرفر: قص المسافات، الكود الفاضي يبقى `null`، والـ IDs ترجع أرقام (أو `null`).

```tsx
      if (editing) {
        await api.patch(`/machines/${editing.id}`, payload);
        notify(lang === 'ar' ? 'تم تحديث بيانات المعدة.' : 'Machine updated.');
      } else {
        await api.post('/machines', payload);
        notify(lang === 'ar' ? `تمت إضافة المعدة "${payload.name}".` : `Machine "${payload.name}" added.`);
      }
      setDrawerOpen(false);
      load();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save', 'error');
    }
  };
```
- تعديل → `PATCH /api/machines/:id`. إضافة → `POST /api/machines`.
- نجاح: إشعار، قفل الـ Drawer، إعادة تحميل القائمة (والكاش اتمسح تلقائياً بسبب `mutate`، فالقائمة الجديدة حقيقية).
- فشل (مثلاً اسم فاضي أو مكرر — التحقق الحقيقي على السيرفر): إشعار خطأ برسالة السيرفر، والـ Drawer يفضل مفتوح عشان تصلّح.

### `toggleActive` (سطر 119-132)
```tsx
  const toggleActive = async (m: Machine) => {
    try {
      if (m.is_active) {
        await api.post(`/machines/${m.id}/deactivate`);
        notify(lang === 'ar' ? `تم إيقاف "${m.name}". السجل محفوظ.` : `"${m.name}" deactivated. History kept.`);
      } else {
        await api.post(`/machines/${m.id}/reactivate`);
        notify(lang === 'ar' ? `تمت إعادة تفعيل "${m.name}".` : `"${m.name}" reactivated.`);
      }
      load();
    } catch {
      notify('Operation failed', 'error');
    }
  };
```
- نشطة → `POST /api/machines/:id/deactivate`. موقوفة → `.../reactivate`. ده الـ **Soft Delete**: بس `is_active` بيتغير، والرسالة نفسها بتطمّن "السجل محفوظ".
- المعدة الموقوفة بتختفي من قوائم الاختيار في "تسجيل عطل"، لكن أعطالها القديمة تفضل في التحليل.
- بعدها إعادة تحميل (فلو الفلتر "نشطة"، المعدة الموقوفة هتختفي من القائمة).

### الشكل (سطر 134-304)
- **الرأس (136-145):** "المعدات" + العدد (`formatNumber(machines.length)`) + زرار "إضافة معدة" → `openAdd`.
- **الفلاتر (147-166):**
  - بحث نصي → `setQ`.
  - select المصنع: أول خيار `value=""` = "المصنع: الكل"، وبعده المصانع.
  - select الحالة: نشط / موقوف / الكل.
  - كل تغيير بيغيّر state → `load` جديدة → Debounce → طلب.
- **المحتوى (168-253):** 3 حالات: تحميل / `noData` / جدول + كروت.
  - **الجدول (177-225):** أعمدة: المعدة (الاسم بخط عريض + الكود بين قوسين لو موجود)، المصنع، القسم، النوع (أو `–`)، عدد الأعطال، الحالة (chip أخضر "نشط" / رمادي "موقوف")، والإجراءات:
    - ✏️ `Pencil` → `openEdit(m)`.
    - زرار الحالة: لو نشطة → أيقونة `Power` بلون أحمر (إيقاف)؛ لو موقوفة → `RotateCw` بلون أخضر (تفعيل) → `toggleActive(m)`.
  - **كروت الموبايل (227-250):** الاسم + chip الحالة، "المصنع · النوع"، عدد الأعطال، وزرارين نصيين "تعديل" و "إيقاف/تفعيل".
- **الـ Drawer (255-301)** — بيترسم بس لو `drawerOpen`:
```tsx
        <div className="drawer-overlay" onClick={() => setDrawerOpen(false)}>
          <div className="drawer" onClick={(e) => e.stopPropagation()}>
```
  - الضغط على الخلفية المعتمة يقفل. `stopPropagation()` على اللوحة نفسها = الضغط **جوه** الـ Drawer مايوصلش للخلفية فمايقفلش.
  - الرأس: "إضافة معدة" أو "تعديل معدة" حسب `editing`، وزرار ✕.
  - الحقول: اسم المعدة (مطلوب `*`، `autoFocus`)، الكود (اختياري)، المصنع، القسم، النوع (selects بخيار فاضي `—` + عناصر القائمة). كل حقل بيحدّث خاصية واحدة: `setForm({ ...form, name: e.target.value })` (انسخ الفورم وغيّر حقل).
  - النجمة الحمرا (`.req`) بصرية فقط؛ مفيش تحقق في الواجهة — السيرفر هو اللي بيرفض لو ناقص.
  - الفوتر: "إلغاء" (يقفل) و "حفظ" (`saveForm`).

---

## `client/src/pages/TechniciansPage.tsx`

**الدور:** إدارة الفنيين / الجهات المسؤولة عن الحل. **نفس هيكل صفحة المعدات تقريباً**، فهنركّز على الفروقات.

### النوع (سطر 7-20)
```tsx
interface Technician {
  id: number;
  name: string;
  plant_id: number | null;
  plant_name: string | null;
  party_type: 'person' | 'department' | 'external_company';
  is_active: boolean;
  breakdown_count: number;
}
```
- **`party_type`** هو الفرق الأساسي: "المسئول عن الحل" في الإكسيل ممكن يكون شخص (فني)، أو قسم/ورشة، أو شركة خارجية.

### الحالات (سطر 22-36)
```tsx
  const [items, setItems] = useState<Technician[]>([]);
  const [plants, setPlants] = useState<RefItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState('true');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editing, setEditing] = useState<Technician | null>(null);
  const [form, setForm] = useState<{ name: string; plant_id: string; party_type: Technician['party_type'] }>({
    name: '', plant_id: '', party_type: 'person',
  });
```
- قائمة مرجعية واحدة بس (المصانع)، ومفيش فلتر مصنع — فلتر بحث + حالة فقط.
- الفورم: الاسم، المصنع (اختياري)، ونوع الجهة (افتراضي `person`).

### `load` (سطر 38-48)
```tsx
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ is_active: statusFilter });
      if (q.trim()) params.set('q', q.trim());
      const res = await api.get<{ data: Technician[] }>(`/technicians?${params.toString()}`);
      setItems(res.data);
    } finally {
      setLoading(false);
    }
  }, [q, statusFilter]);
```
- `GET /api/technicians?is_active=...&q=...` — نفس نمط المعدات.

### Effects (سطر 50-57)
```tsx
  useEffect(() => {
    api.get<{ data: RefItem[] }>('/plants?is_active=true').then((r) => setPlants(r.data)).catch(() => {});
  }, []);

  useEffect(() => {
    const timer = setTimeout(load, 200);
    return () => clearTimeout(timer);
  }, [load]);
```
- تحميل المصانع مرة واحدة (من الكاش لو متاح)، والتحميل بـ Debounce 200ms.

### `openAdd` / `openEdit` (سطر 59-69)
```tsx
  const openAdd = () => {
    setEditing(null);
    setForm({ name: '', plant_id: '', party_type: 'person' });
    setDrawerOpen(true);
  };

  const openEdit = (t: Technician) => {
    setEditing(t);
    setForm({ name: t.name, plant_id: t.plant_id ? String(t.plant_id) : '', party_type: t.party_type });
    setDrawerOpen(true);
  };
```
- فرق عن المعدات: في الإضافة المصنع **مش** متختار مسبقاً (لأنه اختياري للفنيين).

### `saveForm` (سطر 71-90)
```tsx
      const payload = {
        name: form.name.trim(),
        plant_id: form.plant_id ? Number(form.plant_id) : null,
        party_type: form.party_type,
      };
      if (editing) {
        await api.patch(`/technicians/${editing.id}`, payload);
        notify(lang === 'ar' ? 'تم تحديث البيانات.' : 'Technician updated.');
      } else {
        await api.post('/technicians', payload);
        notify(lang === 'ar' ? `تمت إضافة "${payload.name}".` : `"${payload.name}" added.`);
      }
      setDrawerOpen(false);
      load();
```
- `PATCH /api/technicians/:id` أو `POST /api/technicians`، ثم إشعار وقفل وإعادة تحميل؛ الخطأ → إشعار خطأ.

### `toggleActive` (سطر 92-105)
- نفس منطق المعدات بالظبط: `POST /api/technicians/:id/deactivate` أو `/reactivate` + إشعار + `load()`.

### `partyLabel` (سطر 107-111)
```tsx
  const partyLabel = (pt: Technician['party_type']) => {
    if (pt === 'department') return lang === 'ar' ? 'قسم / ورشة' : 'Department';
    if (pt === 'external_company') return lang === 'ar' ? 'جهة خارجية' : 'External';
    return lang === 'ar' ? 'فني' : 'Person';
  };
```
- دالة مساعدة تحوّل القيمة التقنية (`external_company`) لنص مفهوم باللغة الحالية؛ أي قيمة تانية تبقى "فني".

### الشكل (سطر 113-266)
- **الرأس:** "الفنيين" + العدد + زرار "إضافة فني".
- **الفلاتر:** بحث + حالة (نشط/موقوف/الكل).
- **الجدول:** الاسم، المصنع، **النوع** (chip رمادي بـ `partyLabel`)، عدد الأعطال، الحالة، الإجراءات (تعديل + إيقاف/تفعيل بنفس الألوان والأيقونات).
- **كروت الموبايل:** الاسم + الحالة، "النوع · المصنع"، عدد الأعطال، وزرارين.
- **الـ Drawer:** الاسم (مطلوب)، المصنع (خيار فاضي "— اختياري —")، ونوع الجهة (select بـ 3 خيارات: فني/شخص، قسم/ورشة، جهة خارجية). في الـ `onChange` بتاع النوع: `e.target.value as Technician['party_type']` = تأكيد لـ TypeScript إن القيمة واحدة من الـ 3 المسموحين.

---

## ملخص التدفقات المهمة

### 1) تسجيل الدخول والجلسة
1. فتح الموقع → `AppProvider` يقرا `maint_token` من `localStorage`.
2. لو موجود → `GET /api/auth/me` و `GET /api/settings` **بالتوازي** → لو صالح يفتح التطبيق مباشرة.
3. لو مش موجود أو مرفوض → `LoginPage`.
4. الدخول → `POST /api/auth/login` → التوكن يتخزن في `localStorage` + الكاش يتمسح → التطبيق يفتح.
5. كل طلب بعد كده → هيدر `Authorization: Bearer <token>`.
6. لو أي طلب رجع `401` (غير الدخول نفسه) → مسح التوكن + حدث `auth:expired` → رجوع لصفحة الدخول.
7. الخروج → مسح التوكن + الكاش + المستخدم.

### 2) الكاش ومنع التكرار
- GET: نفس العنوان خلال 30 ثانية = نفس النتيجة بدون شبكة؛ وطلبين متزامنين = طلب واحد؛ الفشل مابيتخزنش.
- أي POST/PUT/PATCH: مسح الكاش كله قبل وبعد.
- الدخول/الخروج: مسح الكاش كله.

### 3) اللغة والاتجاه والثيم
- اللغة (`maint_lang`، افتراضي إنجليزي) → `<html lang dir>` → CSS المنطقي (`inline-start/end`) يقلب التصميم كله، و `tr()` يغيّر كل النصوص.
- الأرقام والتواريخ (`.num`) دايماً LTR وأرقام إنجليزية.
- الثيم (`maint_theme`، افتراضي فاتح) → `data-theme` على `<html>` → متغيرات `tokens.css` تتبدل.

### 4) تحسينات الأداء الأخيرة الظاهرة في الكود
| التحسين | المكان |
|---|---|
| كل الصفحات (ما عدا الدخول) `React.lazy` + `Suspense` | `App.tsx` سطر 8-18 و 46 |
| فصل المكتبات في ملفات `charts` / `router` / `react` / `icons` | `vite.config.ts` سطر 13-20 |
| كاش GET لمدة 30 ثانية + منع الطلبات المكررة | `client.ts` سطر 58-86 |
| `/auth/me` و `/settings` بالتوازي عند الفتح | `AppContext.tsx` سطر 87 |
| شاشة بداية أقصر (اختفاء عند 0.7s، إزالة عند 1s، مرة في الجلسة) | `SplashScreen.tsx` سطر 7-21 |
| خط مستضاف محلياً (بدون CDN) | `main.tsx` سطر 3-6 |
| Debounce للبحث (200–250ms) | صفحات المعدات والفنيين والمتكررة |

### 5) أيقونة التطبيق الجديدة
- خوذة مهندس صفراء على مربع غامق (`client/public/favicon.svg`)، مع بدائل PNG (`favicon-32.png` للمتصفحات و `apple-touch-icon.png` لشاشة آيفون الرئيسية)، ومربوطة في `index.html` سطر 7-9.


---

# الجزء الثالث: الفرونت إند — الصفحات الكبيرة

الجزء ده بيشرح أكبر 5 صفحات في الواجهة (Frontend) سطر بسطر تقريبًا:

| الملف | المسار في المتصفح | وظيفته باختصار |
|---|---|---|
| `client/src/pages/AnalysisPage.tsx` | `/analysis/up-to-date` و `/analysis/monthly` | لوحة التحليل الرئيسية (KPIs + رسوم + جدول المجموعات) |
| `client/src/pages/ComparePage.tsx` | `/compare` | المقارنة (سنة ضد سنة / فنيين / ماكينات) |
| `client/src/pages/BreakdownsPage.tsx` | `/breakdowns` | سجل الأعطال بالفلاتر + درج التفاصيل |
| `client/src/pages/AddBreakdownPage.tsx` | `/breakdowns/new` | فورم تسجيل عطل جديد مع معاينة فورية |
| `client/src/pages/SettingsPage.tsx` | `/settings` | الإعدادات (القواعد، القوائم، استيراد Excel، المستخدمين، كلمة المرور) |

## مقدمة مهمة قبل الصفحات: إزاي الصفحات بتكلم السيرفر (`api/client.ts`)

كل الصفحات دي بتستخدم الكائن `api` من `client/src/api/client.ts`. لازم تفهم سلوكه عشان تفهم الصفحات:

- `api.get(path)` بيضيف `/api` قدام المسار ويبعت طلب `GET` ومعاه الـ token في هيدر `Authorization: Bearer ...` (الـ token محفوظ في `localStorage` تحت المفتاح `maint_token`).
- **كاش 30 ثانية للـ GET (تحسين أداء):** أي `GET` بنفس الـ URL خلال 30 ثانية (`CACHE_TTL_MS = 30_000`) بيرجع نفس الـ `Promise` المحفوظ في `Map` اسمها `getCache` من غير ما يروح للسيرفر تاني. ولو صفحتين طلبوا نفس الـ URL في نفس اللحظة، الاتنين بيشتركوا في طلب شبكة واحد. ولو الطلب فشل، بيتمسح من الكاش (`never cache failures`) عشان المحاولة الجاية تروح للسيرفر فعلًا.
- **أي عملية كتابة (`post` / `patch` / `put`) بتمسح الكاش كله** قبل الطلب وبعده (`mutate` → `clearApiCache()`)، فبعد ما تحفظ عطل أو تعدل حاجة، أول `GET` بعدها بيجيب بيانات طازة من السيرفر. وكمان الكاش بيتمسح لما المستخدم يعمل login/logout (`setAuthToken`).
- لو السيرفر رجّع خطأ، بيترمي `RequestError` فيه `status` و `code` و `message` و `field` (اسم الحقل اللي فيه المشكلة لو موجود). ولو الخطأ `401` (الجلسة انتهت) بيمسح الـ token ويطلق حدث `auth:expired` عشان التطبيق يرجع لصفحة الدخول.

> ملحوظة: عشان الكاش ده، لو فتحت صفحة التحليل ورحت لصفحة تانية ورجعت خلال 30 ثانية، البيانات بتظهر فورًا من غير تحميل.

وكمان كل الصفحات بتستخدم `useApp()` من `client/src/app/AppContext` وده بيرجع:
- `lang`: اللغة الحالية (`'ar'` أو `'en'`).
- `tr(key)`: دالة الترجمة؛ بتاخد مفتاح زي `'upToDate'` وترجع النص باللغة الحالية.
- `user`: المستخدم الحالي (فيه `role` = `'admin'` أو `'engineer'`).
- في بعض الصفحات كمان `notify(message, type?)` لإظهار رسالة toast صغيرة (نجاح افتراضيًا أو `'error'`)، و `settings` (إعدادات الحساب) و `refreshSettings()`.

---

## client/src/pages/AnalysisPage.tsx

### الصفحة دي بتعمل إيه من وجهة نظر المستخدم؟

دي **لوحة التحليل** الرئيسية. المستخدم بيشوف:
1. **شريط علوي (sub-bar)**: زرار تبديل بين **Up-to-date** (من أول السنة لحد النهارده) و **Monthly** (شهر واحد)، اختيار السنة (ومنها **All Years** = كل السنين في وضع Up-to-date بس)، اختيار الشهر (في الوضع الشهري بس)، نطاق التواريخ وعدد أيام العمل، وزرار **Export Excel** (للأدمن بس).
2. **كارت الأداء (KPI strip)** "For All Utilities": نسبة الجاهزية (Availability) بأعمدة شبه الـ equalizer، نسبة الأعطال الـ Minor بشريط متدرج، وإجمالي الأعطال مع رسم صغير (sparkline).
3. **رسم الاتجاه الشهري (Trend chart)**: 3 خطوط لكل شهر: MTTR، عدد Minor، عدد Major.
4. **كارتين صغيرين**: "وقت الإصلاح حسب المجموعة" (أعلى 5 مجموعات) و "تأثير الأعطال على الإنتاج".
5. **جدول المجموعات** على اليمين/الشمال: تابات التجميع (`For All Utilities · Plant · Department · Machine Type · Machine · Technician`)، بحث، زرار إخفاء الصفوف الفاضية، وتبديل بين **Summary** (6 أعمدة بدون scroll أفقي) و **16** (الأعمدة الـ16 الكاملة زي الإكسل). الضغط على أي صف بيوديك لسجل الأعطال مفلتر على المجموعة دي والفترة دي.
6. على الموبايل الجدول بيتحول لكروت.

### المتغيرات (State) وكل واحد شايل إيه

| المتغير | النوع | بيشيل إيه |
|---|---|---|
| `years` | `number[]` | قائمة السنين المتاحة في الـ dropdown (مبدئيًا السنة الحالية بس، وبعدين بتيجي من `/analysis/years`) |
| `year` | `string` | السنة المختارة كنص (ممكن تكون `'all'`)؛ بتتقري مبدئيًا من الـ URL `?year=` |
| `month` | `number` | الشهر المختار (1..12)؛ من الـ URL `?month=` أو الشهر الحالي |
| `groupBy` | `string` | نوع التجميع الحالي (`overall`/`plant`/...)؛ من `?group=` أو `'plant'` |
| `viewMode` | `'summary' \| 'full'` | شكل الجدول: ملخص أو 16 عمود |
| `hideEmpty` | `boolean` | إخفاء الصفوف اللي مفيهاش أعطال (مفعّل افتراضيًا `true`) |
| `searchText` | `string` | نص البحث داخل أسماء المجموعات |
| `data` | `AnalysisResponse \| null` | رد السيرفر الخاص بالتحليل |
| `trendData` | `TrendResponse \| null` | رد السيرفر الخاص بالاتجاه الشهري |
| `loading` | `boolean` | هل التحميل شغال |
| `error` | `string \| null` | رسالة الخطأ لو حصل |
| `yearsReady` | `boolean` | (تحسين أداء) هل خلصنا انتظار `/analysis/years`؛ بيبدأ `true` لو السنة موجودة في الـ URL |

### الكود بالترتيب

#### الاستيرادات (سطور 1–23)

```tsx
import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Calendar, Download, Eye, EyeOff, Plus, Search } from 'lucide-react';
import { Area, AreaChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api, getAuthToken } from '../api/client';
import { useApp } from '../app/AppContext';
import { ARABIC_MONTHS, ENGLISH_MONTHS, formatDurationParts, formatNumber, formatPercent } from '../i18n/translations';
```

- `useEffect` لتشغيل كود بعد الرسم (زي جلب البيانات)، `useMemo` لحفظ نتيجة حساب ومايتعادش إلا لو مدخلاته اتغيرت، `useState` للحالة.
- `useNavigate` للتنقل برمجيًا لصفحة تانية، `useSearchParams` لقراءة/كتابة الـ query string في الـ URL (`?year=2024&group=plant`) — ده بيخلي الرابط قابل للمشاركة ولو عملت Refresh تفضل على نفس الاختيارات.
- أيقونات من `lucide-react`.
- مكونات الرسوم من `recharts`: `AreaChart`/`Area` للـ sparkline، `LineChart`/`Line` لرسم الاتجاه، `ResponsiveContainer` عشان الرسم ياخد عرض الكارت.
- `api` للطلبات و `getAuthToken` عشان نحط الـ token في رابط التصدير.
- من `translations`: أسماء الشهور بالعربي والإنجليزي، و `formatNumber` (تنسيق رقم، وبيرجع `–` لو القيمة `null`)، `formatPercent` (نسبة مئوية)، `formatDurationParts` (بترجع `{ primary, secondary }`: `primary` = الدقايق منسقة زي "320 دقيقة"، و `secondary` = نفس المدة بالساعات والدقايق زي "5 ساعة 20 دقيقة" أو فاضي لو أقل من ساعة؛ ولو القيمة `null` بترجع `–`).

#### الأنواع (Interfaces) (سطور 25–75)

```tsx
interface MeasureRow {
  group_id: number | null;
  group_label: string;
  is_active: boolean;
  total_count: number;
  total_duration: number;
  repair_time: { minor_only: number; share: number | null };
  mttr: { minor_only: number | null; all_breakdowns: number | null };
  mtbf: { minor_only: number | null; all_breakdowns: number | null };
  major: { duration: number; count: number; share: number | null };
  minor: { duration: number; count: number; share: number | null };
  production_effect: { ... };
  no_production_effect: { ... };
}
```

- `MeasureRow` = صف واحد في جدول التحليل (مصنع واحد، أو ماكينة واحدة...). ده تعريف TypeScript بس عشان المحرر يعرف شكل البيانات؛ مالوش أثر وقت التشغيل.
  - `group_id`: رقم المجموعة في قاعدة البيانات (`null` في صف "الكل").
  - `group_label`: الاسم المعروض.
  - `is_active`: هل العنصر مفعّل (مش متعطل soft-delete).
  - `total_count` / `total_duration`: عدد الأعطال وإجمالي مدتها بالدقايق.
  - `repair_time.minor_only`: وقت الإصلاح محسوب على أعطال الـ Minor بس (زي الإكسل)، و `share` نسبته من الإجمالي.
  - `mttr` و `mtbf`: متوسط وقت الإصلاح ومتوسط الوقت بين الأعطال، بنسختين: على أساس Minor فقط (`minor_only`، وده المعروض) وعلى كل الأعطال (`all_breakdowns`). ممكن يكونوا `null` لو مفيش أعطال (يتعرض `–` بدل `#DIV/0!`).
  - `major` / `minor` / `production_effect` / `no_production_effect`: لكل واحد المدة والعدد والنسبة — دول بالظبط الأعمدة الـ16 بتاعة الإكسل.
- `AnalysisResponse` (سطور 40–60): شكل رد `/analysis/up-to-date` أو `/analysis/monthly`: `mode`، `year`، `month`، `range` (من/إلى)، `availability` (أيام التقويم، أيام الإجازة، أيام العمل، الدقايق المتاحة)، `group_by`، `overall` (صف الإجمالي العام لكل المرافق)، `rows` (صفوف المجموعات)، `totals` (سطر الإجمالي أسفل الجدول).
- `TrendResponse` (سطور 62–75): رد `/analysis/trend`: قيمة الـ UTD، ومصفوفة `months` فيها لكل شهر: `mttr`، `mtbf`، `repair_time`، `total_count`، `major_count`، `minor_count`، واسم الشهر `month_name_ar`.

#### الثوابت (سطور 77–86)

```tsx
const GROUPS = [
  { key: 'overall', labelKey: 'allUtilities' },
  { key: 'plant', labelKey: 'plant' },
  { key: 'department', labelKey: 'department' },
  { key: 'machine_type', labelKey: 'machineType' },
  { key: 'machine', labelKey: 'machine' },
  { key: 'technician', labelKey: 'technician' },
] as const;

const CAT_COLORS = ['#16A34A', '#22C55E', '#84CC16', '#FACC15', '#94A3B8', '#CBD5E1'];
```

- `GROUPS`: تابات التجميع الست. `key` هو القيمة اللي بتتبعت للسيرفر في `group_by`، و `labelKey` مفتاح الترجمة لعنوان التاب. `as const` بتخلي TypeScript يعامل القيم كثوابت حرفية.
- `CAT_COLORS`: ألوان كارت "وقت الإصلاح حسب المجموعة" (أخضر غامق → فاتح → ليموني → أصفر → رمادي)، كل مجموعة تاخد لون بالترتيب.

#### بداية المكوّن وقراءة الـ URL (سطور 88–109)

```tsx
export function AnalysisPage({ initialMode }: { initialMode: 'up-to-date' | 'monthly' | 'trends' }) {
  const { lang, tr, user } = useApp();
  const isAdmin = user?.role === 'admin';
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
```

- المكوّن بياخد `initialMode` من الـ Router: نفس الصفحة بتتعرض على `/analysis/up-to-date` و `/analysis/monthly` والفرق بس في الـ prop ده.
- `isAdmin` بيتحسب مرة واحدة ويُستخدم لإظهار زرار التصدير. (الحماية الحقيقية في السيرفر: `/analysis/export` عليه `requireAdmin` وبيرجع 403 لغير الأدمن.)

```tsx
  const [years, setYears] = useState<number[]>([new Date().getFullYear()]);
  const [year, setYear] = useState<string>(() => searchParams.get('year') || String(new Date().getFullYear()));
  const [month, setMonth] = useState<number>(() => Number(searchParams.get('month')) || new Date().getMonth() + 1);
  const [groupBy, setGroupBy] = useState<string>(() => searchParams.get('group') || 'plant');
  const [viewMode, setViewMode] = useState<'summary' | 'full'>('summary');
  const [hideEmpty, setHideEmpty] = useState<boolean>(true);
  const [searchText, setSearchText] = useState<string>('');
```

- القيم المبدئية بتتقري من الـ URL لو موجودة، وإلا قيم افتراضية (السنة الحالية، الشهر الحالي — `getMonth()` بيرجع 0..11 فبنزود 1 — والتجميع حسب المصنع).
- الصيغة `useState(() => ...)` (lazy initializer) معناها إن الدالة تتنفذ مرة واحدة بس أول رسم، مش كل رسم.
- `year` نص مش رقم عشان ممكن تبقى `'all'`.

```tsx
  const [data, setData] = useState<AnalysisResponse | null>(null);
  const [trendData, setTrendData] = useState<TrendResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  // PERFORMANCE: ...
  const [yearsReady, setYearsReady] = useState<boolean>(() => Boolean(searchParams.get('year')));
```

- **`yearsReady` — التحسين الأخير في الأداء:** قبل التعديل كانت الصفحة تحمّل بيانات السنة الحالية (مثلًا 2026 اللي مفيهاش بيانات)، وبعدين لما يرجع `/analysis/years` ويقول إن آخر سنة فيها بيانات هي 2024، تغيّر السنة وتحمّل تاني — يعني تحميلين وطلبات ضايعة ووميض في الشاشة. دلوقتي:
  - لو في `?year=` في الـ URL → نعرف السنة أكيد، فـ `yearsReady` يبدأ `true` والتحميل يبدأ فورًا.
  - لو مفيش → `yearsReady = false` والتحميل الرئيسي يستنى لحد ما `/analysis/years` يرجع ويحدد السنة الافتراضية الصح، فالصفحة تتحمّل **مرة واحدة** بالسنة الصح.

#### الـ Effect الأول: جلب السنين (سطور 111–125)

```tsx
  useEffect(() => {
    api
      .get<{ years: number[]; current_year: number; default_year?: number }>('/analysis/years')
      .then((res) => {
        if (res.years?.length) {
          setYears(res.years);
          if (!searchParams.get('year')) {
            const target = String(res.default_year || res.years[0]);
            if (target && target !== year) setYear(target);
          }
        }
      })
      .catch(() => {})
      .finally(() => setYearsReady(true));
  }, []);
```

- مصفوفة الاعتماديات فاضية `[]` → يشتغل مرة واحدة عند فتح الصفحة.
- `/analysis/years` في السيرفر بيرجع: `years` (كل السنين اللي فيها أعطال نشطة + السنة الحالية، مرتبة تنازليًا)، `current_year`، و `default_year` (أحدث سنة فيها بيانات فعلًا).
- لو المستخدم ماحددش سنة في الـ URL، بنختار `default_year` (أو أول سنة في القائمة كاحتياطي)، وبنغيّر `year` بس لو مختلفة عن الحالية (عشان مانعملش رسم زيادة).
- `.catch(() => {})`: لو فشل الطلب نتجاهل الخطأ ونكمل بالسنة الحالية — مش مشكلة قاتلة.
- `.finally(() => setYearsReady(true))`: في كل الأحوال (نجاح أو فشل) نفتح البوابة للتحميل الرئيسي. وبما إن `setYear` و `setYearsReady` بيحصلوا في نفس الدورة، React بيجمعهم (batching) فالـ effect التاني يشتغل مرة واحدة بالسنة الصح.

#### الـ Effect الثاني: تحميل التحليل والاتجاه (سطور 127–159)

```tsx
  useEffect(() => {
    if (!yearsReady) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
```

- لو السنين لسه ماجتش → اخرج من غير ما تعمل حاجة (ده قلب تحسين الأداء).
- `cancelled`: علم لمنع "سباق الردود" — لو المستخدم غيّر السنة بسرعة مرتين، الرد القديم ممكن يوصل بعد الجديد ويكتب فوقه. لما الـ effect يتعاد، دالة التنظيف (cleanup) بتخلي `cancelled = true` للطلب القديم فنتجاهل رده.

```tsx
    const load = async () => {
      try {
        const trendYear = year === 'all' ? years[0] || new Date().getFullYear() : year;
        const analysisPath =
          initialMode === 'monthly'
            ? `/analysis/monthly?year=${trendYear}&month=${month}&group_by=${groupBy}`
            : `/analysis/up-to-date?year=${year}&group_by=${groupBy}`;
```

- `trendYear`: رسم الاتجاه الشهري ماينفعش يبقى لـ "كل السنين" (12 شهر لسنة واحدة)، فلو `year === 'all'` بنستخدم أحدث سنة (`years[0]`). وكمان الوضع الشهري لازم سنة حقيقية فبيستخدم `trendYear`.
- مسار التحليل حسب الوضع:
  - **Monthly**: `/analysis/monthly?year&month&group_by` → بيحسب الشهر ده بس.
  - **Up-to-date**: `/analysis/up-to-date?year&group_by` → من 1 يناير لحد النهارده (لو السنة الحالية) أو لآخر السنة (لو سنة قديمة). ولو `year=all` السيرفر بيحسب من أول تاريخ عطل لآخر تاريخ، وبيجمع أيام التقويم والإجازات لكل السنين عشان الـ Availability والـ MTBF يطلعوا صح.

```tsx
        const [aRes, tRes] = await Promise.all([
          api.get<AnalysisResponse>(analysisPath),
          api.get<TrendResponse>(`/analysis/trend?year=${trendYear}&entity_type=overall`),
        ]);
        if (!cancelled) {
          setData(aRes);
          setTrendData(tRes);
        }
```

- `Promise.all` بيبعت الطلبين **في نفس الوقت** بدل واحد ورا التاني → أسرع.
- `/analysis/trend?...&entity_type=overall` بيرجع قيم الـ 12 شهر لكل المرافق.
- بنحدّث الحالة بس لو الطلب ده لسه هو الحالي (`!cancelled`).

```tsx
      } catch (e: unknown) {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Failed to load analysis');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [initialMode, year, month, groupBy, yearsReady]);
```

- أي خطأ → نحفظ رسالته في `error`. وفي كل الأحوال نقفل `loading`.
- الاعتماديات: الـ effect بيتعاد لما يتغير الوضع أو السنة أو الشهر أو التجميع أو لما `yearsReady` تبقى `true`. (لاحظ إن `hideEmpty` و `searchText` و `viewMode` مش في القائمة لأنهم فلترة/عرض محلي من غير طلب للسيرفر.)
- بفضل كاش الـ 30 ثانية، لو رجعت لتاب سبق ما فتحته (مثلًا Plant → Machine → Plant) الرد بيرجع فورًا من الكاش.

#### `switchMode` (سطور 161–163)

```tsx
  const switchMode = (m: 'up-to-date' | 'monthly') => {
    navigate(`/analysis/${m}?year=${year}${m === 'monthly' ? `&month=${month}` : ''}&group=${groupBy}`);
  };
```

- التبديل بين Up-to-date و Monthly هو **تغيير مسار** فعلي (مش state)، وبينقل معاه السنة والتجميع (والشهر لو شهري) في الـ URL عشان مايضيعش اختيارك. وبما إن السنة بقت في الـ URL، `yearsReady` في الصفحة الجديدة يبدأ `true`.

#### `filteredRows` — إخفاء الفاضي والبحث (سطور 165–176)

```tsx
  const filteredRows = useMemo(() => {
    if (!data) return [];
    let rows = data.rows;
    if (hideEmpty) {
      rows = rows.filter((r) => r.total_count > 0);
    }
    if (searchText.trim()) {
      const q = searchText.trim().toLowerCase();
      rows = rows.filter((r) => r.group_label.toLowerCase().includes(q));
    }
    return rows;
  }, [data, hideEmpty, searchText]);
```

- الصفوف اللي بتتعرض في الجدول. السيرفر بيرجع **كل** المجموعات (حتى اللي صفر أعطال، زي الإكسل)، والفلترة دي محلية:
  1. لو `hideEmpty` شغال → شيل الصفوف اللي عدد أعطالها صفر (مفيد جدًا في تاب الماكينات: 67 ماكينة معظمها ممكن يكون فاضي في شهر).
  2. لو في نص بحث → خلّي بس اللي اسمها فيه النص (بدون حساسية لحروف كبيرة/صغيرة).
- `useMemo` عشان مايعادش الفلترة في كل رسم إلا لو البيانات أو الفلتر اتغير.

#### `topCategories` (سطور 178–184)

```tsx
  const topCategories = useMemo(() => {
    if (!data) return [];
    return [...data.rows]
      .filter((r) => r.repair_time.minor_only > 0)
      .sort((a, b) => b.repair_time.minor_only - a.repair_time.minor_only)
      .slice(0, 5);
  }, [data]);
```

- أعلى 5 مجموعات من حيث وقت الإصلاح (Minor) لكارت "Repair Time by Group".
- `[...data.rows]` بتعمل نسخة عشان `sort` بتعدّل المصفوفة الأصلية، وإحنا مش عايزين نبوظ ترتيب `data.rows`.

#### `handleRowClick` — الانتقال للسجل (سطور 186–198)

```tsx
  const handleRowClick = (row: MeasureRow) => {
    if (!data || !row.group_id) return;
    const paramMap: Record<string, string> = {
      plant: 'plant_id',
      department: 'department_id',
      machine_type: 'machine_type_id',
      machine: 'machine_id',
      technician: 'technician_id',
    };
    const key = paramMap[groupBy];
    if (!key) return;
    navigate(`/breakdowns?from=${data.range.from}&to=${data.range.to}&${key}=${row.group_id}`);
  };
```

- لما تضغط صف (مثلًا مصنع "X")، بيفتح `/breakdowns` مفلتر بنفس الفترة (`from`/`to` من رد السيرفر) ونفس المجموعة. يعني "Drill-down" من الرقم للأعطال اللي عملته.
- `paramMap` بيحوّل نوع التجميع لاسم الفلتر اللي صفحة الأعطال بتفهمه.
- لو الصف مالوش `group_id` (صف الإجمالي) أو التجميع `overall` → مافيش حاجة تتعمل.

#### رابط التصدير والقيم المشتقة (سطور 200–225)

```tsx
  const monthNames = lang === 'ar' ? ARABIC_MONTHS : ENGLISH_MONTHS;
  const tokParam = encodeURIComponent(getAuthToken() || '');
  const exportUrl =
    initialMode === 'monthly'
      ? `/api/analysis/export?mode=monthly&year=${year}&month=${month}&group_by=${groupBy}&token=${tokParam}`
      : `/api/analysis/export?mode=up-to-date&year=${year}&group_by=${groupBy}&token=${tokParam}`;
```

- `monthNames`: أسماء الشهور حسب اللغة لقائمة الشهر.
- **تصدير Excel:** التصدير بيتعمل بلينك عادي `<a href>` (المتصفح بينزّل الملف مباشرة)، واللينك العادي مايقدرش يبعت هيدر `Authorization`، فعشان كده الـ token بيتحط في الـ query `token=` (بعد `encodeURIComponent` عشان أي رموز خاصة). السيرفر بيقبل الـ token من هنا في مسار التصدير ويتأكد إن المستخدم أدمن، وبيرجع ملف `.xlsx` بالـ 6 شيتات والمعادلات الحية والرسوم.

```tsx
  const availabilityPct = useMemo(() => {
    if (!data || !data.availability.available_minutes) return 100;
    const pct =
      ((data.availability.available_minutes - data.overall.repair_time.minor_only) /
        data.availability.available_minutes) * 100;
    return Math.max(0, Math.min(100, pct));
  }, [data]);
```

- **نسبة الجاهزية (Availability)** = (الدقايق المتاحة − وقت الإصلاح Minor) ÷ الدقايق المتاحة × 100.
  - الدقايق المتاحة = أيام العمل × ساعات اليوم (افتراضي 24) × 60، وأيام العمل = أيام التقويم − أيام الإجازة.
- `Math.max(0, Math.min(100, pct))` بتحصر النتيجة بين 0 و 100 عشان الرسم مايتكسرش. ولو مفيش دقايق متاحة نرجع 100.

```tsx
  const minorRatePct = useMemo(() => {
    if (!data || !data.overall.total_count) return 100;
    return (data.overall.minor.count / data.overall.total_count) * 100;
  }, [data]);
```

- نسبة الأعطال العادية (Minor) من إجمالي العدد.

```tsx
  const sparklineData = useMemo(
    () => (trendData?.months || []).filter((m) => m.total_count > 0 || m.month <= new Date().getMonth() + 1),
    [trendData]
  );
```

- بيانات الرسم الصغير: الشهور اللي فيها أعطال أو اللي عدّت لحد الشهر الحالي — عشان الشهور المستقبلية الفاضية ماتعملش خط نازل لصفر في آخر الرسم.

#### الـ JSX: الشريط العلوي (سطور 227–298)

```tsx
      <div className="subbar">
        <div className="subbar-start">
          <div className="segmented" role="tablist">
            <button className={initialMode !== 'monthly' ? 'active' : ''} onClick={() => switchMode('up-to-date')}>
              {tr('upToDate')}
            </button>
            <button className={initialMode === 'monthly' ? 'active' : ''} onClick={() => switchMode('monthly')}>
              {tr('monthly')}
            </button>
          </div>
```

- مفتاح من زرارين (segmented control). الزرار النشط بياخد كلاس `active` حسب `initialMode`.

```tsx
          <select className="select" ... value={year} onChange={(e) => {
              const y = e.target.value;
              setYear(y);
              setSearchParams((p) => { p.set('year', y); return p; });
            }}>
            {initialMode !== 'monthly' && <option value="all">{tr('allYears')}</option>}
            {years.map((y) => (<option key={y} value={String(y)}>{y}</option>))}
          </select>
```

- قائمة السنة: تغييرها بيحدّث الـ state (فيتعاد التحميل) **و** الـ URL (عشان الرابط يفضل معبّر عن اختيارك).
- خيار **All Years** بيظهر في Up-to-date بس، لأن التحليل الشهري لازم سنة محددة.

```tsx
          {initialMode === 'monthly' && (
            <select ... value={month} onChange={(e) => { const m = Number(e.target.value); setMonth(m); setSearchParams(...) }}>
              {monthNames.map((name, idx) => (<option key={idx + 1} value={idx + 1}>{idx + 1} - {name}</option>))}
            </select>
          )}
```

- قائمة الشهر — في الوضع الشهري بس، بنفس نمط تحديث state + URL. كل خيار مكتوب "رقم - اسم".

```tsx
          {data && (
            <span className="subbar-meta num">
              <Calendar size={13} />
              {data.range.from} → {data.range.to} · {formatNumber(data.availability.working_days)} {tr('workingDays')}
            </span>
          )}
        </div>
        {isAdmin && (
          <a href={exportUrl} className="btn btn-secondary btn-sm">
            <Download size={14} /><span>{tr('exportExcel')}</span>
          </a>
        )}
      </div>
```

- عرض الفترة الفعلية اللي اتحسبت (من السيرفر) وعدد أيام العمل.
- زرار التصدير **للأدمن بس** (`isAdmin`)، وهو لينك للـ `exportUrl`.

#### الخطأ / التحميل / الحالة الفاضية (سطور 300–323)

```tsx
      {error && (
        <div className="alert-error">
          <span>{error}</span>
          <button ... onClick={() => setYear((y) => y)}>{tr('retry')}</button>
        </div>
      )}
      {loading && (<div className="card card-body" ...>{tr('loading')}</div>)}
      {!loading && data && data.overall.total_count === 0 && (
        <div className="card empty-state">
          <p>{tr('noData')}</p>
          <button className="btn btn-primary btn-sm" onClick={() => navigate('/breakdowns/new')}>...{tr('addBreakdown')}</button>
        </div>
      )}
```

- صندوق الخطأ فيه زرار **Retry** بيعمل `setYear((y) => y)` — محاولة "تحفيز" إعادة التحميل. (ملحوظة فنية: لأن القيمة نفسها مابتتغيرش، React غالبًا مش هيعيد الـ effect، فالزرار ده عمليًا مش بيعيد الطلب؛ تحديث الصفحة أو تغيير أي فلتر هو اللي بيعيده.)
- أثناء التحميل كارت "Loading".
- لو مفيش أعطال خالص في الفترة → رسالة "لا توجد بيانات" وزرار يوديك لإضافة عطل.

#### لوحة الـ Bento — العمود الأول: كارت الأداء KPI (سطور 326–401)

بتظهر بس لما `!loading && data && total_count > 0`. التخطيط `bento-2col`: عمود يحتوي (KPI + رسم + كارتين) وعمود فيه الجدول.

```tsx
            <section className="card">
              <div className="card-header-borderless">
                <h2 className="card-title">{tr('allUtilities')}</h2>
                <span className="field-hint num">
                  MTTR: <strong>{formatNumber(data.overall.mttr.minor_only, 1)}</strong> · MTBF:{' '}
                  <strong>{formatNumber(data.overall.mtbf.minor_only, 0)}</strong>
                </span>
              </div>
```

- عنوان "For All Utilities" وجنبه MTTR (برقم عشري واحد) و MTBF (بدون عشري) للمرافق كلها.

**المقياس 1 — Availability بأعمدة الـ equalizer (سطور 342–361):**

```tsx
                  <span className="perf-val num">{availabilityPct.toFixed(1)}%</span>
                  <div className="eq-bars" aria-hidden="true">
                    {Array.from({ length: 22 }, (_, i) => {
                      const threshold = (i + 1) * (100 / 22);
                      const filled = availabilityPct >= threshold;
                      const height = 45 + ((i * 19) % 55);
                      return (<span key={i} className={`eq-bar ${filled ? (i < 6 ? 'lime' : 'filled') : ''}`} style={{ height: `${height}%` }} />);
                    })}
                  </div>
```

- بنرسم 22 عمود صغير. كل عمود يمثل ~4.5% (100/22). العمود رقم `i` يتلوّن لو النسبة ≥ حده (`threshold`) — يعني لو الجاهزية 90% هيتلون حوالي 19 عمود.
- أول 6 أعمدة ملونة بلون `lime` والباقي `filled` (شكل جمالي).
- `height` = رقم شبه عشوائي لكن ثابت (`45 + (i*19) % 55`) بين 45% و 99% عشان الأعمدة تبان متفاوتة زي الـ equalizer بدون ما تتغير كل رسم.
- `aria-hidden` لأنها زخرفة؛ القيمة الحقيقية مكتوبة كرقم.

**المقياس 2 — Minor rate (سطور 364–372):** الرقم بنسبة عشرية واحدة + شريط عرض الجزء الملوّن فيه = `minorRatePct%`.

**المقياس 3 — إجمالي الأعطال + sparkline (سطور 375–399):**

```tsx
                    <span className="perf-val num">{formatNumber(data.overall.total_count)}</span>
                    {data.overall.major.count > 0 && (<span className="perf-delta danger num">{data.overall.major.count} Major</span>)}
                  ...
                  <div style={{ height: 32, width: '100%' }} dir="ltr">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={sparklineData}>
                        <Area type="monotone" dataKey="total_count" stroke="var(--viz-emerald)" strokeWidth={1.8} fill="var(--viz-emerald)" fillOpacity={0.12} />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
```

- الإجمالي، وجنبه شارة حمرا بعدد الـ Major لو موجود.
- رسم مساحة صغير (32px) لعدد الأعطال شهريًا بدون محاور. `dir="ltr"` مهم جدًا: في الواجهة العربية (RTL) الرسوم كانت هتتقلب، فبنجبرها تتعرض شمال→يمين عشان الشهور تبقى بالترتيب الطبيعي. `type="monotone"` بتخلي الخط ناعم. الألوان من متغيرات CSS عشان تشتغل في الوضع الفاتح والغامق.

#### رسم الاتجاه الشهري (سطور 404–447)

```tsx
            {trendData && (
              <section className="card">
                <div className="card-header-borderless">
                  <h2 className="card-title">{lang === 'ar' ? `اتجاه الأعطال ومتوسط الإصلاح (${year})` : `Monthly Trend & MTTR (${year})`}</h2>
                  <div ...> (مفتاح ألوان: Minor أخضر، MTTR فحمي، Major وردي) </div>
                </div>
                <div className="card-body" style={{ height: 245, paddingTop: 6 }} dir="ltr">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={trendData.months} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                      <XAxis dataKey="month_name_ar" ... axisLine={false} tickLine={false} />
                      <YAxis ... />
                      <Tooltip contentStyle={{ ... }} />
                      <Line type="monotone" dataKey="mttr" name="MTTR (min)" stroke="var(--viz-charcoal)" strokeWidth={2} dot={{ r: 2.5 }} />
                      <Line type="monotone" dataKey="minor_count" name="Minor" stroke="var(--viz-emerald)" ... />
                      <Line type="monotone" dataKey="major_count" name="Major" stroke="var(--viz-rose)" strokeWidth={1.8} ... />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </section>
            )}
```

- رسم خطي بثلاث خطوط على 12 شهر: **MTTR بالدقايق** (فحمي)، **عدد Minor** (أخضر)، **عدد Major** (وردي). كل `Line` بياخد `dataKey` = اسم الحقل في عناصر `trendData.months`.
- `CartesianGrid` خطوط أفقية متقطعة بس (`vertical={false}`) لشكل نظيف.
- `XAxis` بيعرض `month_name_ar` (اسم الشهر بالعربي من السيرفر). `left: -12` بتقلل الفراغ على الشمال.
- `Tooltip` بيظهر القيم لما تقف على شهر، ومتنسق بنفس ألوان الثيم.
- العنوان بيعرض السنة المختارة (لو All Years هيعرض "all" لكن الرسم فعليًا لأحدث سنة `trendYear`).

#### الكارتين الصغيرين (سطور 450–535)

**وقت الإصلاح حسب المجموعة:**

```tsx
                <div className="seg-bar">
                  {topCategories.map((c, idx) => (
                    <span key={c.group_id ?? idx} style={{ flex: Math.max(1, c.repair_time.minor_only), background: CAT_COLORS[idx % CAT_COLORS.length] }} />
                  ))}
                </div>
                <div className="cat-list">
                  {topCategories.map((c, idx) => (
                    <div key={...} className="cat-row" onClick={() => handleRowClick(c)}>
                      <span className="cat-name"><span className="cat-dot" style={{ background: CAT_COLORS[...] }} /><span dir="auto" ...>{c.group_label}</span></span>
                      <span className="cat-vals num"><strong>{formatNumber(c.repair_time.minor_only)}</strong><span className="field-hint">{formatPercent(c.repair_time.share)}</span></span>
                    </div>
                  ))}
                </div>
```

- شريط مقسّم: كل جزء عرضه بنسبة وقت إصلاح المجموعة (خاصية `flex` في CSS بتوزّع العرض بالنسبة). `Math.max(1, ...)` تضمن إن أي جزء ياخد حد أدنى.
- تحته قائمة: نقطة باللون، الاسم (`dir="auto"` عشان الأسماء العربي/الإنجليزي تتعرض صح، والاسم الطويل يتقص بـ `...`)، الدقايق والنسبة. الضغط على أي صف = نفس `handleRowClick` (Drill-down).
- `key={c.group_id ?? idx}`: لو مفيش id نستخدم الترتيب.

**تأثير الأعطال على الإنتاج:**

- شريط من جزئين: أخضر = بدون تأثير (`no_production_effect.count`)، كهرماني = بتأثير (يظهر بس لو العدد > 0).
- صف "بتأثير على الإنتاج": العدد والنسبة، والضغط عليه يفتح `/breakdowns?production_effect=true&from&to`.
- صف "بدون تأثير": نفس الفكرة بـ `production_effect=false`.
- صف أخير غير قابل للضغط (`cursor: 'default'`) بيعرض **المدة المؤثرة** على الإنتاج بالدقايق عن طريق `formatDurationParts(...).primary`.

#### العمود الثاني: لوحة جدول المجموعات (سطور 539–647)

```tsx
              <h2 className="card-title">{lang === 'ar' ? 'تحليل المجموعات' : 'Breakdown Breakdowns'}</h2>
              <div className="segmented">
                <button className={viewMode === 'summary' ? 'active' : ''} onClick={() => setViewMode('summary')}>{tr('summaryView')}</button>
                <button className={viewMode === 'full' ? 'active' : ''} onClick={() => setViewMode('full')}>16</button>
              </div>
```

- مفتاح الـ **Summary vs 16 عمود**. (ملحوظة: العنوان الإنجليزي مكتوب "Breakdown Breakdowns" وده غالبًا خطأ تسمية بسيط.)

**شريط الملخص الثلاثي (سطور 553–585):** 3 أعمدة: وقت الإصلاح (Minor) بالدقايق ونسبة الـ Minor، مدة الـ Major وعددها ونسبتها، وعدد/نسبة الأعطال المؤثرة على الإنتاج. وتحته شريط مقسّم رفيع: أخضر لمدة Minor، ليموني لمدة Major (لو > 0)، رمادي لمدة تأثير الإنتاج (لو > 0).

**تابات التجميع + البحث + إخفاء الفاضي (سطور 588–647):**

```tsx
                {GROUPS.map((g) => (
                  <button key={g.key} className={`pill-tab ${groupBy === g.key ? 'active' : ''}`}
                    onClick={() => {
                      setGroupBy(g.key);
                      setSearchText('');
                      setSearchParams((p) => { p.set('group', g.key); return p; });
                    }}>
                    {tr(g.labelKey)}
                  </button>
                ))}
```

- التاب بيغيّر `groupBy` (فيتعاد الطلب للسيرفر بـ `group_by` الجديد)، **ويمسح نص البحث** (لأن البحث عن اسم مصنع مالوش معنى في تاب الفنيين)، ويحدّث `?group=` في الـ URL.

```tsx
                  <input className="input" ... placeholder={tr('search')} value={searchText} onChange={(e) => setSearchText(e.target.value)} />
                  <Search size={13} style={{ position: 'absolute', ..., pointerEvents: 'none' }} />
                <button className="icon-btn" onClick={() => setHideEmpty((h) => !h)} title={hideEmpty ? tr('showAll') : tr('hideEmpty')}>
                  {hideEmpty ? <Eye size={14} /> : <EyeOff size={14} />}
                </button>
```

- مربع بحث (controlled input) وأيقونة عدسة جوّاه مكانها `absolute` و `pointerEvents: 'none'` عشان الضغط يعدّي للـ input. `insetInlineStart` بتحط الأيقونة في بداية السطر سواء عربي أو إنجليزي.
- زرار العين يقلب `hideEmpty`. الـ `title` بيشرح الفعل القادم.

#### الجدول — وضع Summary (سطور 650–704)

```tsx
                  <thead><tr>
                    <th className="sticky-col">{tr(GROUPS.find((g) => g.key === groupBy)?.labelKey || 'plant')}</th>
                    <th className="num-col">{tr('repairTime')}</th>
                    <th className="num-col">MTTR</th>
                    <th className="num-col">MTBF</th>
                    <th className="num-col">Major</th>
                    <th className="num-col">{tr('prodEffectYes')}</th>
                  </tr></thead>
```

- أول عمود عنوانه اسم التجميع الحالي (Plant/Machine/...). `sticky-col` بيخليه ثابت لو حصل scroll أفقي.
- 6 أعمدة بس → مفيش scroll أفقي على الشاشات العادية.

```tsx
                    {filteredRows.map((row) => (
                      <tr key={row.group_id ?? 'overall'} className="clickable" onClick={() => handleRowClick(row)}>
                        <td className="sticky-col">
                          <div ...><span className="row-avatar">{row.group_label.trim().charAt(0)}</span><span dir="auto" ...>{row.group_label}</span></div>
                        </td>
                        <td className="num-col num" ...>{formatNumber(row.repair_time.minor_only)}</td>
                        <td className="num-col num">{formatNumber(row.mttr.minor_only, 1)}</td>
                        <td className="num-col num">{formatNumber(row.mtbf.minor_only, 0)}</td>
                        <td> {row.major.count > 0 ? <span style={{ color: 'var(--viz-rose)' }}>{row.major.count}</span> : <span>–</span>} </td>
                        <td> {row.production_effect.count > 0 ? ... : '–'} </td>
                      </tr>
                    ))}
```

- كل صف قابل للضغط (Drill-down). "Avatar" دائري فيه أول حرف من الاسم.
- عدد الـ Major بالأحمر لو أكبر من صفر وإلا `–`. نفس الشيء لتأثير الإنتاج.
- `<tfoot>` (سطور 694–703): سطر **الإجمالي** من `data.totals` (وقت الإصلاح، MTTR، MTBF، عدد Major، عدد تأثير الإنتاج). لاحظ إن الإجمالي من السيرفر مش مجموع الصفوف الظاهرة، يعني مايتأثرش بالبحث أو إخفاء الفاضي.

#### الجدول — وضع Full (16 عمود) (سطور 706–751)

- نفس النمط بالظبط، لكن الأعمدة هي أعمدة الإكسل الـ16 بالترتيب:
  1. `Repair` = `repair_time.minor_only`، 2. `%` = `repair_time.share`، 3. `MTTR`، 4. `MTBF`،
  5–7. `Maj Dur / Maj # / Maj %` = `major.duration/count/share`،
  8–10. `Min Dur / Min # / Min %` = `minor.*`،
  11–13. `Prod Dur / Prod # / Prod %` = `production_effect.*`،
  14–16. `NoEff Dur / NoEff # / NoEff %` = `no_production_effect.*`.
- المدد بـ `formatNumber` والنسب بـ `formatPercent`. مفيش `tfoot` في الوضع ده. الجدول ده عريض فبيحصل scroll أفقي والعمود الأول ثابت (`sticky-col`).

#### كروت الموبايل (سطور 756–779)

- كلاس `mobile-cards` بيظهر على الشاشات الصغيرة بس (والجدول `desktop-table-wrap` بيستخبى بالـ CSS).
- كل كارت: الاسم + عدد الأعطال، وتحتهم شبكة 3 أعمدة: وقت الإصلاح، MTTR، MTBF. والضغط على الكارت = `handleRowClick`.

### ملخص منطق صفحة التحليل

```mermaid
flowchart TD
  A["فتح الصفحة"] --> B{"فيه ?year في الـ URL؟"}
  B -- "أيوه" --> D["yearsReady = true فورًا"]
  B -- "لأ" --> C["GET /analysis/years ثم اختيار default_year"]
  C --> D
  D --> E["Promise.all: التحليل + الاتجاه"]
  E --> F["عرض KPI + الرسوم + الجدول"]
  F --> G["تغيير سنة/شهر/تاب → طلب جديد (أو من كاش 30ث)"]
  F --> H["بحث / إخفاء الفاضي / Summary-Full → فلترة محلية بدون طلب"]
  F --> I["ضغط صف → /breakdowns مفلتر"]
```

---

## client/src/pages/ComparePage.tsx

### الصفحة دي بتعمل إيه من وجهة نظر المستخدم؟

صفحة **المقارنة** (`/compare`) وفيها 3 أوضاع بزرار تبديل فوق:

1. **Year vs Year (سنة ضد سنة):** تختار سنة A وسنة B، واختياريًا شهر معين (مثلًا مارس 2024 ضد مارس 2025)، واختياريًا "نطاق" (كل المرافق / مصنع / ماكينة / فني معين). بيظهر:
   - **جدول الفرق (Δ):** كل مؤشر بقيمته في السنتين والفرق بينهم بالرقم والنسبة، ملوّن **أخضر لو التغيير أحسن** و**أحمر لو أسوأ**.
   - **رسم أعمدة شهري** للسنتين جنب بعض، وتقدر تختار المؤشر (MTTR / MTBF / العدد / Major / Minor / وقت الإصلاح).
2. **Per Technician (لكل فني):** تختار سنة (أو كل السنين) وشهر اختياري، وتضيف فنيين للمقارنة. لو مااخترتش حد، السيرفر بيجيب **أعلى 5 فنيين** من حيث عدد الأعطال. بيظهر رسمين (عدد Major مقابل Minor، و MTTR لكل نوع) وجدول؛ ولو ضغطت على صف بيتفتح تحته **خط زمني** (شهري لو اخترت سنة، أو سنوي لو كل السنين).
3. **Per Machine (لكل ماكينة):** نفس وضع الفنيين بالظبط لكن على الماكينات.

وفي كل الأوضاع **Major و Minor بيتحسبوا كل واحد لوحده** (العدد، المدة، النسبة، MTTR، MTBF).

### المتغيرات (State)

| المتغير | بيشيل إيه |
|---|---|
| `mode` | الوضع الحالي: `'years'` / `'technician'` / `'machine'` |
| `availableYears` | السنين المتاحة في القوائم (مبدئيًا `[2024, 2025, 2026]` لحد ما تيجي من السيرفر) |
| `plants`, `machines`, `technicians` | قوائم `{id, name}` للاختيار (شاملة المتعطل `is_active=all` عشان التاريخ القديم) |
| `yearA`, `yearB` | السنتين المقارنتين (وضع السنين) |
| `monthFilter` | الشهر كنص (`''` = السنة كاملة) |
| `scopeType` | نطاق المقارنة: `overall`/`plant`/`machine`/`technician` |
| `scopeId` | رقم العنصر المختار داخل النطاق (نص، `''` = لسه مااخترتش) |
| `chartMetric` | المؤشر المعروض في الرسم الشهري |
| `entityYear` | السنة في وضعي الفني/الماكينة (`'all'` افتراضيًا) |
| `entityMonth` | الشهر في الوضعين دول (`''` = كل الشهور) |
| `selectedTechIds` | أرقام الفنيين المختارين |
| `selectedMachineIds` | أرقام الماكينات المختارة |
| `expandedId` | رقم الصف المفتوح (اللي ظاهر الخط الزمني بتاعه)، أو `null` |
| `yearsData` | رد السيرفر لوضع السنين |
| `entityData` | رد السيرفر لوضع الفني/الماكينة |
| `loading` | حالة التحميل |

### الكود بالترتيب

#### الاستيرادات (سطور 1–21)

نفس فكرة صفحة التحليل، مع أيقونات `ChevronDown/ChevronUp` (سهم فتح/قفل الصف)، `GitCompare` (أيقونة العنوان)، `X` (حذف chip)، ومن `recharts` مكونات **رسم الأعمدة** `BarChart`/`Bar` و `Legend` (مفتاح الألوان). (`Plus` مستورد بس مش مستخدم.)

#### الأنواع (سطور 23–89)

```tsx
interface MetricBlock {
  group_id: number | null;
  group_label: string;
  total_count: number;
  total_duration: number;
  repair_time: { minor_only: number; all_breakdowns?: number; share: number | null };
  mttr: { minor_only: number | null; major_only?: number | null; all_breakdowns: number | null };
  mtbf: { ... نفس الشكل };
  major: { duration: number; count: number; mttr?: number | null; mtbf?: number | null; share: number | null };
  minor: { ... نفس الشكل };
  production_effect: {...}; no_production_effect: {...};
}
```

- `MetricBlock` = مجموعة مؤشرات لكيان واحد (سنة، فني، ماكينة). الفرق عن صفحة التحليل إن هنا `major` و `minor` فيهم كمان `mttr` و `mtbf` **خاصين بيهم** — ده اللي بيخلّي المقارنة تحسب Major و Minor بشكل منفصل.
- `YearsCompareResponse` (37–62): رد وضع السنين: `year_a`، `year_b`، `month`، `period_a`/`period_b` (الفترة الفعلية وأيام العمل والدقايق المتاحة لكل سنة)، `metrics_a`/`metrics_b`، و `monthly_series` = 12 عنصر لكل شهر فيه قيم A و B: `a_count/b_count`، `a_major/b_major`، `a_minor/b_minor`، `a_mttr/b_mttr`، `a_mtbf/b_mtbf`، `a_repair/b_repair`.
- `EntityCompareItem` (64–76): `MetricBlock` + `timeline` (مصفوفة نقاط زمنية: `month` اختياري، `label`، أعداد ومدد Major/Minor، MTTR، MTBF).
- `EntityCompareResponse` (78–84): `mode`، `year`، `month`، `period`، `items`.
- `RefOption` (86–89): `{ id, name }` لعناصر القوائم.

#### دالة `formatDelta` — قلب جدول الفرق (سطور 91–102)

```tsx
function formatDelta(a, b, lowerIsBetter = true) {
  if (a === null || a === undefined || b === null || b === undefined) return { text: '–', tone: 'neutral' };
  const diff = b - a;
  if (diff === 0) return { text: '0', tone: 'neutral' };
  const pct = a !== 0 ? ` (${diff > 0 ? '+' : ''}${((diff / a) * 100).toFixed(1)}%)` : '';
  const sign = diff > 0 ? '+' : '';
  const isGood = lowerIsBetter ? diff < 0 : diff > 0;
  return {
    text: `${sign}${Math.abs(diff) >= 100 ? formatNumber(Math.round(diff)) : diff.toFixed(1).replace(/\.0$/, '')}${pct}`,
    tone: isGood ? 'good' : 'bad',
  };
}
```

سطر بسطر:
- لو أي قيمة ناقصة (`null`/`undefined`، مثلًا MTTR لسنة مفيهاش أعطال) → نعرض `–` بلون محايد.
- `diff = b - a`: التغيير من السنة A للسنة B (يعني B هي "الجديدة").
- لو مفيش فرق → `0` محايد.
- `pct`: نسبة التغيير المئوية `diff / a × 100` برقم عشري واحد، وعلامة `+` لو زيادة. لو `a = 0` مانقدرش نقسم على صفر فمفيش نسبة.
- `sign`: علامة `+` للزيادة (السالب بيطلع لوحده من الرقم).
- **`isGood`**: هنا المنطق المهم — بعض المؤشرات **الأقل أحسن** (عدد الأعطال، MTTR، وقت الإصلاح، المدد) وبعضها **الأعلى أحسن** (MTBF = وقت أطول بين الأعطال). فالـ parameter `lowerIsBetter` بيحدد: لو الأقل أحسن، النقصان (`diff < 0`) = كويس؛ وإلا الزيادة = كويس.
- تنسيق الرقم: لو الفرق كبير (≥ 100) يتقرب ويتنسق بفواصل الآلاف؛ لو صغير يتعرض برقم عشري واحد ونشيل `.0` الزيادة بالـ regex `/\.0$/` (فـ `5.0` تبقى `5`).
- بترجع `{ text, tone }` و `tone` بيتحول للون بعدين.

#### بداية المكوّن والـ state (سطور 104–131)

```tsx
export function ComparePage() {
  const { lang, tr } = useApp();
  const [mode, setMode] = useState<'years' | 'technician' | 'machine'>('years');
  const [availableYears, setAvailableYears] = useState<number[]>([2024, 2025, 2026]);
  ...
  const [yearA, setYearA] = useState<number>(2024);
  const [yearB, setYearB] = useState<number>(2025);
  ...
  const [entityYear, setEntityYear] = useState<string>('all');
  ...
  const [loading, setLoading] = useState<boolean>(true);
```

- الوضع الافتراضي سنة ضد سنة، 2024 ضد 2025 (لأن البيانات الحقيقية المستوردة هي 2024).
- وضعا الفني/الماكينة بيبدأوا على **كل السنين**.
- قايمتين منفصلتين للمختارين (`selectedTechIds` و `selectedMachineIds`) عشان لو بدّلت بين الوضعين، اختياراتك في كل وضع تفضل محفوظة.

#### الـ Effect الأول: تحميل القوائم المرجعية (سطور 133–157)

```tsx
  useEffect(() => {
    Promise.all([
      api.get('/analysis/years'),
      api.get('/plants?is_active=all'),
      api.get('/machines?is_active=all'),
      api.get('/technicians?is_active=all'),
    ])
      .then(([yRes, pRes, mRes, tRes]) => {
        const cur = new Date().getFullYear();
        const yearSet = new Set([...(yRes.years || []), 2024, cur - 1, cur]);
        const sorted = Array.from(yearSet).sort((a, b) => b - a);
        setAvailableYears(sorted);
        if (sorted.includes(2024) && sorted.includes(2025)) {
          setYearA(2024); setYearB(2025);
        } else if (sorted.length >= 2) {
          setYearA(sorted[1]); setYearB(sorted[0]);
        }
        setPlants(pRes.data); setMachines(mRes.data); setTechnicians(tRes.data);
      })
      .catch(() => {});
  }, []);
```

- مرة واحدة عند الفتح: 4 طلبات بالتوازي.
- `is_active=all` → نجيب حتى العناصر المتعطلة (soft-deleted) لأن ممكن تكون ليها أعطال قديمة عايز تقارنها.
- قائمة السنين = سنين البيانات + 2024 + السنة اللي فاتت + الحالية، بدون تكرار (`Set`)، مرتبة تنازليًا.
- اختيار السنتين الافتراضيتين: 2024 و 2025 لو موجودين، وإلا تاني أحدث سنة (A) ضد أحدث سنة (B).
- الأخطاء بتتجاهل بهدوء (القوائم هتفضل فاضية).

#### الـ Effect الثاني: تحميل بيانات المقارنة (سطور 160–196)

```tsx
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const load = async () => {
      try {
        if (mode === 'years') {
          const qs = new URLSearchParams({ mode: 'years', year_a: String(yearA), year_b: String(yearB), entity_type: scopeType });
          if (monthFilter) qs.set('month', monthFilter);
          if (scopeType !== 'overall' && scopeId) qs.set('entity_id', scopeId);
          const res = await api.get<YearsCompareResponse>(`/analysis/compare?${qs.toString()}`);
          if (!cancelled) setYearsData(res);
        } else {
          const ids = mode === 'technician' ? selectedTechIds : selectedMachineIds;
          const qs = new URLSearchParams({ mode, year: entityYear });
          if (entityYear !== 'all' && entityMonth) qs.set('month', entityMonth);
          if (ids.length > 0) qs.set('ids', ids.join(','));
          const res = await api.get<EntityCompareResponse>(`/analysis/compare?${qs.toString()}`);
          if (!cancelled) setEntityData(res);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => { cancelled = true; };
  }, [mode, yearA, yearB, monthFilter, scopeType, scopeId, entityYear, entityMonth, selectedTechIds, selectedMachineIds]);
```

- `URLSearchParams` بيبني الـ query string بأمان (بيعمل encoding للقيم).
- **وضع السنين** → `GET /analysis/compare?mode=years&year_a&year_b&entity_type[&month][&entity_id]`:
  - الشهر بيتبعت بس لو مختار.
  - `entity_id` بيتبعت بس لو النطاق مش `overall` **و** اخترت عنصر. (لو اخترت "مصنع" ولسه مااخترتش أي مصنع، السيرفر بيحسب على الكل.)
  - السيرفر بيحسب لكل سنة فترتها (سنة كاملة/لحد النهارده أو الشهر المختار) ودقايقها المتاحة من جدول الإجازات، وبيرجع مؤشرات السنتين + سلسلة الـ12 شهر. ولو في شهر محدد، السلسلة الشهرية بتفضل للسنة كاملة عشان الرسم يفضل مفهوم.
- **وضع الفني/الماكينة** → `GET /analysis/compare?mode=technician|machine&year[&month][&ids=1,2,3]`:
  - الشهر بيتبعت بس لو السنة مش `all` (مفيش معنى لشهر بدون سنة).
  - لو مفيش `ids` السيرفر بيختار **أعلى 5** حسب عدد الأعطال في الفترة.
  - السيرفر بيحسب لكل عنصر مؤشراته + `timeline`: لو `year=all` → نقطة لكل سنة، وإلا → 12 نقطة شهرية.
- نفس حماية `cancelled` ضد الردود القديمة. مفيش `catch` هنا: لو فشل الطلب، `loading` بيتقفل والبيانات القديمة بتفضل (أو تفضل رسالة التحميل لو مفيش بيانات).
- الاعتماديات: أي تغيير في أي فلتر = طلب جديد. ولأن الطلبات المتطابقة بتتكاش 30 ثانية، الرجوع لاختيار سابق بيبقى فوري.

#### `yearsChartRows` — تجهيز بيانات الرسم الشهري (سطور 200–229)

```tsx
  const yearsChartRows = useMemo(() => {
    if (!yearsData) return [];
    return yearsData.monthly_series.map((row) => ({
      name: lang === 'ar' ? row.month_name_ar : ENGLISH_MONTHS[row.month - 1],
      A: chartMetric === 'mttr' ? row.a_mttr ?? 0 : chartMetric === 'mtbf' ? row.a_mtbf ?? 0 : chartMetric === 'count' ? row.a_count : chartMetric === 'major' ? row.a_major : chartMetric === 'minor' ? row.a_minor : row.a_repair,
      B: ... نفس الشيء بحقول b_ ...
    }));
  }, [yearsData, chartMetric, lang]);
```

- بيحوّل السلسلة الشهرية لشكل يفهمه `recharts`: لكل شهر `{ name, A, B }`.
- `name` = اسم الشهر عربي أو إنجليزي.
- `A` و `B` = قيمة المؤشر المختار (`chartMetric`) للسنتين، عن طريق سلسلة ternary (`? :`). `?? 0` بتحول `null` (شهر بدون أعطال في MTTR/MTBF) لصفر عشان العمود يترسم.
- بيتعاد حسابه بس لو البيانات أو المؤشر أو اللغة اتغيروا — يعني تغيير المؤشر **مش بيعمل طلب للسيرفر**، بيعيد ترتيب البيانات الموجودة بس.

#### قيم مساعدة (سطور 231–236)

```tsx
  const scopeOptions = scopeType === 'plant' ? plants : scopeType === 'machine' ? machines : scopeType === 'technician' ? technicians : [];
  const activeEntityOptions = mode === 'technician' ? technicians : machines;
  const activeSelectedIds = mode === 'technician' ? selectedTechIds : selectedMachineIds;
  const setActiveSelectedIds = mode === 'technician' ? setSelectedTechIds : setSelectedMachineIds;
```

- `scopeOptions`: العناصر اللي تظهر في قائمة النطاق حسب نوعه.
- الـ 3 الباقيين "مؤشرات" على قائمة الوضع الحالي، عشان نكتب الـ JSX بتاع وضع الفني والماكينة **مرة واحدة** ويشتغل للاتنين.

#### الهيدر وزرار الأوضاع (سطور 240–276)

- عنوان بأيقونة `GitCompare` ووصف بالعربي/الإنجليزي.
- 3 أزرار: `setMode('years')`، و `setMode('technician')` + `setExpandedId(null)`، و `setMode('machine')` + `setExpandedId(null)`. قفل الصف المفتوح عند التبديل عشان `expandedId` بتاع فني مايتطبقش بالغلط على ماكينة بنفس الرقم.

#### الوضع 1: فلاتر سنة ضد سنة (سطور 279–350)

- قائمة **Year A** و **Year B** من `availableYears`، كل واحدة بتعمل `setYearA/B(Number(...))`، وبينهم كلمة `VS`.
- قائمة **الشهر**: الخيار الأول `''` = "كل الشهور (سنة كاملة)"، وبعدين 12 شهر.
- قائمة **النطاق** `scopeType`: لما تتغير بنصفّر `scopeId` (لأن رقم مصنع مالوش معنى لو بقى النطاق فني).
- لو النطاق مش `overall` تظهر قائمة رابعة بالعناصر (`scopeOptions`) وأول خيار "— اختر —".

#### الوضع 1: جدول الفرق Δ (سطور 352–498)

```tsx
          {loading || !yearsData ? ( <div ...>{tr('loading')}</div> ) : (
            <div className="bento-2col">
              <section className="card">
                <h2 className="card-title">{yearA} vs {yearB} {monthFilter ? `(${monthNames[Number(monthFilter) - 1]})` : ''}</h2>
```

- العنوان: "2024 vs 2025" ولو في شهر يتكتب اسمه بين قوسين.
- الجدول فيه 4 أعمدة: المؤشر، قيمة A، قيمة B (بخط عريض لأنها الأحدث)، الفرق Δ.

الصفوف متعرفة كـ **مصفوفة إعدادات** وبعدين بنعمل `.map` عليها (بدل ما نكرر الـ JSX 11 مرة). كل عنصر:
```tsx
{ label: ..., a: yearsData.metrics_a.X, b: yearsData.metrics_b.X, fmt: (v) => formatNumber(v, ...), lowerBetter: true|false, highlight?: 'major'|'minor' }
```

| الصف | المصدر | التنسيق | الأقل أحسن؟ |
|---|---|---|---|
| إجمالي الأعطال | `total_count` | رقم صحيح | نعم |
| MTTR (Minor · min) | `mttr.minor_only` | عشري واحد | نعم |
| MTBF (Minor · min) | `mtbf.minor_only` | بدون عشري | **لا (الأعلى أحسن)** |
| وقت الإصلاح (Minor) | `repair_time.minor_only` | رقم | نعم |
| Major — العدد | `major.count` | رقم | نعم (نقطة حمرا) |
| Major — المدة | `major.duration` | رقم | نعم (نقطة حمرا) |
| Major — MTTR | `major.mttr` | عشري واحد | نعم (نقطة حمرا) |
| Minor — العدد | `minor.count` | رقم | نعم (نقطة خضرا) |
| Minor — المدة | `minor.duration` | رقم | نعم (نقطة خضرا) |
| تأثير إنتاج — العدد | `production_effect.count` | رقم | نعم |
| تأثير إنتاج — المدة | `production_effect.duration` | رقم | نعم |

```tsx
                      ].map((row) => {
                        const delta = formatDelta(row.a, row.b, row.lowerBetter);
                        return (
                          <tr key={row.label}>
                            <td> {row.highlight === 'major' && <span className="cat-dot" style={{ background: 'var(--viz-rose)' ... }} />}
                                 {row.highlight === 'minor' && <span className="cat-dot" style={{ background: 'var(--viz-emerald)' ... }} />}
                                 {row.label} </td>
                            <td className="num-col num">{row.fmt(row.a)}</td>
                            <td className="num-col num" style={{ fontWeight: 700 }}>{row.fmt(row.b)}</td>
                            <td className="num-col num">
                              <span style={{ color: delta.tone === 'good' ? 'var(--viz-emerald)' : delta.tone === 'bad' ? 'var(--viz-rose)' : 'var(--text-muted)' }}>{delta.text}</span>
                            </td>
                          </tr>
                        );
                      })}
```

- لكل صف بنحسب `delta` ونلوّنه: أخضر = تحسن، وردي/أحمر = تدهور، رمادي = محايد. مثال: لو MTTR نزل من 40 لـ 30 → `-10 (-25.0%)` بالأخضر. لو MTBF نزل → أحمر لأن الأعلى أحسن.
- `key={row.label}` لأن كل عنوان فريد.

#### الوضع 1: رسم المقارنة الشهرية (سطور 501–536)

```tsx
                  <div className="pill-tabs">
                    {([['mttr','MTTR'],['mtbf','MTBF'],['count', 'العدد'/'Total'],['major','Major'],['minor','Minor'],['repair','الإصلاح'/'Repair']] as const)
                      .map(([k, lbl]) => (<button key={k} className={`pill-tab ${chartMetric === k ? 'active' : ''}`} onClick={() => setChartMetric(k)}>{lbl}</button>))}
                  </div>
                ...
                <div className="card-body" style={{ height: 370 }} dir="ltr">
                  <ResponsiveContainer ...>
                    <BarChart data={yearsChartRows} ...>
                      <CartesianGrid .../> <XAxis dataKey="name" .../> <YAxis .../> <Tooltip /> <Legend />
                      <Bar dataKey="A" name={String(yearA)} fill="var(--viz-charcoal)" radius={[4, 4, 0, 0]} maxBarSize={22} />
                      <Bar dataKey="B" name={String(yearB)} fill="var(--viz-emerald)" radius={[4, 4, 0, 0]} maxBarSize={22} />
```

- تابات المؤشر: مصفوفة أزواج `[المفتاح، العنوان]`، كل زرار يغيّر `chartMetric`.
- رسم أعمدة مجمّعة: لكل شهر عمودين، A فحمي و B أخضر. `name` بيخلّي الـ Legend والـ Tooltip يكتبوا السنة. `radius={[4,4,0,0]}` بيدوّر الزوايا العليا بس، و `maxBarSize` بيمنع الأعمدة تبقى عريضة زيادة. `dir="ltr"` لنفس سبب صفحة التحليل.

#### الوضع 2 و 3: الفلاتر واختيار العناصر (سطور 543–623)

```tsx
            <select value={entityYear} onChange={(e) => {
                setEntityYear(e.target.value);
                if (e.target.value === 'all') setEntityMonth('');
              }}>
              <option value="all">{tr('allYears')}</option>
              {availableYears.map(...)}
            </select>
            {entityYear !== 'all' && ( <select value={entityMonth} onChange={(e) => setEntityMonth(e.target.value)}> ... </select> )}
```

- السنة: لو اخترت "كل السنين" بنمسح الشهر تلقائيًا. قائمة الشهر بتظهر بس لما تكون في سنة محددة.

```tsx
            <select value="" onChange={(e) => {
                const id = Number(e.target.value);
                if (id && !activeSelectedIds.includes(id)) {
                  setActiveSelectedIds([...activeSelectedIds, id]);
                }
              }}>
              <option value="">+ اختر فني/معدة للمقارنة...</option>
              {activeEntityOptions.filter((o) => !activeSelectedIds.includes(o.id)).map((o) => (<option key={o.id} value={o.id}>{o.name}</option>))}
            </select>
```

- قائمة "إضافة": قيمتها دايمًا `""` (يعني بترجع لنص "+ اختر..." بعد كل اختيار) — بتشتغل كزرار إضافة. لما تختار عنصر بنضيفه للمصفوفة لو مش موجود. العناصر المختارة فعلًا بتختفي من القائمة (`filter`).
- إضافة عنصر = تغيير في `selectedTechIds`/`selectedMachineIds` = طلب جديد للسيرفر بالـ `ids`.

```tsx
            {activeSelectedIds.length > 0 && (
              <button className="btn btn-ghost btn-sm" onClick={() => setActiveSelectedIds([])}>عرض أعلى 5 تلقائياً / Reset to Top 5</button>
            )}
```

- مسح الاختيارات → السيرفر يرجع لأعلى 5 تلقائيًا.

```tsx
          {activeSelectedIds.length > 0 && (
            <div ...>
              {activeSelectedIds.map((id) => {
                const item = activeEntityOptions.find((x) => x.id === id);
                return (<span key={id} className="chip chip-neutral"><span dir="auto">{item?.name || `#${id}`}</span>
                    <button onClick={() => setActiveSelectedIds(activeSelectedIds.filter((x) => x !== id))}><X size={12} /></button></span>);
              })}
            </div>
          )}
```

- كل عنصر مختار بيظهر كـ "chip" فيه اسمه وزرار × لإزالته. لو الاسم مش لاقيه يعرض `#رقم`.

#### الوضع 2 و 3: التحميل/الفراغ والرسمين (سطور 625–692)

- لو بيحمّل أو مفيش بيانات → "Loading". لو `items` فاضية → "لا توجد بيانات".
- **رسم 1 — Major مقابل Minor:**
  ```tsx
  data={entityData.items.map((it) => ({
    name: it.group_label.length > 16 ? it.group_label.slice(0, 16) + '…' : it.group_label,
    Minor: it.minor.count,
    Major: it.major.count,
  }))}
  ```
  لكل عنصر عمودين (Minor أخضر، Major وردي). الأسماء الأطول من 16 حرف بتتقص بـ `…` عشان المحور مايزحمش. `allowDecimals={false}` لأن الأعداد صحيحة.
- **رسم 2 — MTTR:** نفس النمط بس القيم `'Minor MTTR': it.mttr.minor_only ?? 0` و `'Major MTTR': it.major.mttr ?? 0` (فحمي ووردي). أسماء المفاتيح فيها مسافات وده مسموح لأنها نصوص، وبتظهر زي ما هي في الـ Legend.

#### الوضع 2 و 3: الجدول التفصيلي القابل للفتح (سطور 695–808)

- العنوان: "Per Technician/Machine (من → إلى)" من `entityData.period`، وتلميح "اضغط على أي صف...".
- الأعمدة: الاسم، الإجمالي، MTTR، MTBF، `Major (# / min / %)`، `Minor (# / min / %)`، تأثير الإنتاج، وعمود للسهم.

```tsx
                      {entityData.items.map((item) => {
                        const isOpen = expandedId === item.group_id;
                        return (
                          <React.Fragment key={item.group_id ?? item.group_label}>
                            <tr className="clickable" onClick={() => setExpandedId(isOpen ? null : item.group_id)}>
```

- `React.Fragment` بيسمح نرجّع **صفين** (الصف الأساسي + صف التفاصيل) من غير عنصر يلفّهم (الجدول مايقبلش `div` بين الصفوف).
- الضغط على الصف = فتحه، ولو مفتوح = قفله (accordion: صف واحد مفتوح في المرة).
- خلايا Major: لو العدد > 0 تتعرض "عدد / مدة / نسبة" بالأحمر، وإلا `0` رمادي. Minor دايمًا بالأخضر بنفس الصيغة. تأثير الإنتاج: "عدد (نسبة)" أو `–`. والسهم لفوق/لتحت حسب الحالة.

```tsx
                            {isOpen && (
                              <tr><td colSpan={8} style={{ background: 'var(--bg-app)', padding: 16 }}>
                                  <div>سجل الأعطال التفصيلي لـ "{item.group_label}" ({entityYear === 'all' ? 'سنوياً' : `شهور ${entityYear}`})</div>
                                  <table> <thead> السنة/الشهر · الإجمالي · Major (# / min) · Minor (# / min) · MTTR · MTBF </thead>
                                    <tbody>
                                      {item.timeline.filter((t) => t.total_count > 0 || entityYear === 'all').map((t) => (
                                        <tr key={t.label}>
                                          <td>{t.month ? (lang === 'ar' ? t.label : ENGLISH_MONTHS[t.month - 1]) : t.label}</td>
                                          <td>{t.total_count}</td>
                                          <td style={{ color: t.major_count > 0 ? 'var(--viz-rose)' : 'var(--text-muted)' }}>{t.major_count} ({formatNumber(t.major_duration)})</td>
                                          <td>{t.minor_count} ({formatNumber(t.minor_duration)})</td>
                                          <td>{formatNumber(t.mttr, 1)}</td><td>{formatNumber(t.mtbf, 0)}</td>
                                        </tr>))}
```

- صف التفاصيل بياخد عرض الجدول كله (`colSpan={8}`) وجواه جدول صغير للخط الزمني.
- الفلترة: في الوضع الشهري بنخفي الشهور الفاضية؛ في وضع "كل السنين" بنعرض كل السنين حتى لو صفر.
- اسم الشهر: السيرفر بيبعت `label` بالعربي، فلو الواجهة إنجليزي بنجيب الاسم من `ENGLISH_MONTHS[t.month - 1]`. وفي الوضع السنوي `label` = السنة نفسها.

#### كروت الموبايل (سطور 811–844)

- كارت لكل عنصر: الاسم + chip بعدد الأعطال، وشبكة 2×2: MTTR، MTBF، Major (عدد + المدة بالدقايق من `formatDurationParts(...).primary`) بالأحمر، Minor بنفس الشكل بالأخضر. (الخط الزمني القابل للفتح موجود في جدول الديسكتوب بس.)

### ملخص منطق صفحة المقارنة

```mermaid
flowchart TD
  A["فتح الصفحة"] --> B["تحميل السنين والمصانع والماكينات والفنيين بالتوازي"]
  B --> C{"الوضع"}
  C -- "years" --> D["GET /analysis/compare?mode=years&year_a&year_b&entity_type..."]
  D --> E["جدول Δ (ألوان حسب الأقل/الأعلى أحسن) + رسم أعمدة شهري"]
  C -- "technician / machine" --> F["GET /analysis/compare?mode=...&year&ids"]
  F --> G{"ids فاضية؟"}
  G -- "أيوه" --> H["السيرفر يرجع أعلى 5"]
  G -- "لأ" --> I["العناصر المختارة"]
  H --> J["رسمين + جدول بصفوف قابلة للفتح (خط زمني)"]
  I --> J
```

---

## client/src/pages/BreakdownsPage.tsx

### الصفحة دي بتعمل إيه من وجهة نظر المستخدم؟

**سجل الأعطال** (`/breakdowns`): جدول بكل الأعطال، 25 عطل في الصفحة، مع:
- **عنوان** فيه: إجمالي عدد الأعطال المطابقة للفلاتر، عدد الـ Major، وعدد المؤثرة على الإنتاج — وزرار **إضافة عطل**.
- **شريط فلاتر**: بحث نصي، من تاريخ / إلى تاريخ، المصنع، نوع الماكينة، التصنيف (Major/Minor)، الحالة (نشط / مُزال / الكل)، زرار **Pending solution** (الأعطال اللي لسه مالهاش حل مكتوب)، زرار **Repeated only** (الأعطال المتكررة بس)، و **Reset**.
- **الجدول** (أو كروت على الموبايل)، وكل صف فيه: التاريخ، الماكينة (وشارة "غير نشط" لو الماكينة متعطلة)، المصنع، الفني، التصنيف، المدة، تأثير الإنتاج، الوصف (وشارة `×N` لو متكرر)، وأزرار (عرض / إزالة أو استرجاع).
- **ترقيم صفحات** (السابق / التالي).
- **درج التفاصيل (Drawer)**: بيتفتح من الجنب لما تضغط على أي عطل؛ فيه كل البيانات، وتقدر **تعدّل الحل** وتحفظه، أو **تزيل/تسترجع** العطل.
- **نافذة تأكيد الإزالة**: الإزالة "ناعمة" (soft remove) — العطل مابيتمسحش، بيتعلّم `removed` ويتستبعد من التحليل، مع سبب اختياري.

الصفحة كمان بتستقبل فلاتر من الـ URL — وده اللي بيخلّي الضغط على صف في صفحة التحليل يفتحها مفلترة (مثلًا `?from=2024-01-01&to=2024-12-31&plant_id=3`).

### المتغيرات (State)

| المتغير | بيشيل إيه |
|---|---|
| `items` | الأعطال المعروضة في الصفحة الحالية |
| `meta` | معلومات من السيرفر: `total` (إجمالي المطابق)، `major_count`، `production_count`، `page`، `limit`، `total_pages` |
| `plants`, `types` | قوائم المصانع وأنواع الماكينات للفلاتر |
| `loading` | حالة التحميل |
| `q` | نص البحث |
| `from`, `to` | نطاق التاريخ (`YYYY-MM-DD`) |
| `plantId`, `typeId` | المصنع ونوع الماكينة المختارين (نص، `''` = الكل) |
| `classification` | `''` / `'Major'` / `'Minor'` |
| `pendingSolution` | فلتر "بدون حل" |
| `repeatedOnly` | فلتر "المتكرر فقط" |
| `status` | `'active'` (افتراضي) / `'removed'` / `'all'` |
| `page` | رقم الصفحة الحالية |
| `selected` | العطل المفتوح في الدرج (أو `null` = الدرج مقفول) |
| `editSolution` | نص الحل أثناء التعديل في الدرج |
| `savingEdit` | جاري حفظ الحل (لتعطيل زرار الحفظ) |
| `removeTarget` | العطل اللي هيتأكد إزالته (أو `null` = النافذة مقفولة) |
| `removeReason` | سبب الإزالة |

### الكود بالترتيب

#### الاستيرادات (سطور 1–6)

- `useCallback` جديد هنا: بيحفظ **نفس الدالة** بين الرسومات طالما اعتمادياتها ماتغيرتش (مهم لأن الـ effect بيعتمد على الدالة `load`).
- أيقونات: `ArchiveX` (إزالة)، `Check`، `Eye` (عرض)، `Plus`، `Repeat` (متكرر)، `RotateCcw` (استرجاع)، `Save`، `X` (إغلاق).

#### النوع `BreakdownItem` (سطور 8–32)

شكل العطل الواحد كما يرجعه السيرفر:
- `id`، `machine_id`، `machine_name`، `machine_is_active` (هل الماكينة لسه نشطة).
- `plant_name`، `department_name`، `machine_type_name`، `technician_name`، `technician_is_active` — السيرفر بيعمل JOIN ويرجّع الأسماء جاهزة.
- `breakdown_date` = تاريخ بداية العطل (العطل اللي بيعدّي نص الليل أو الشهر بيتحسب كله على يوم البداية).
- `start_at` / `end_at` = وقت البداية/النهاية (ممكن `null` في الأعطال المستوردة من الإكسل اللي كان فيها مدة بس).
- `duration_minutes`، `classification` (`'Major' | 'Minor'`).
- `description` (الوصف)، `solution` (الحل).
- `production_effect` (هل أثّر على الإنتاج) و `production_effect_minutes`.
- `unique_key` (المفتاح الموحّد "اسم الماكينة | الوصف") و `repeat_count` (كام مرة نفس المفتاح اتكرر في الأعطال النشطة — السيرفر بيحسبه).
- `status` (`'active' | 'removed'`)، `removed_reason`، `source` (مصدر الإدخال: يدوي أو استيراد).

#### المكوّن والـ state المبدئي من الـ URL (سطور 39–65)

```tsx
export function BreakdownsPage() {
  const { lang, tr, notify } = useApp();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [items, setItems] = useState<BreakdownItem[]>([]);
  const [meta, setMeta] = useState({ total: 0, major_count: 0, production_count: 0, page: 1, limit: 25, total_pages: 1 });
  ...
  const [q, setQ] = useState(searchParams.get('q') || '');
  const [from, setFrom] = useState(searchParams.get('from') || '');
  ...
  const [pendingSolution, setPendingSolution] = useState(searchParams.get('pending_solution') === 'true');
  const [repeatedOnly, setRepeatedOnly] = useState(searchParams.get('repeated_only') === 'true');
  const [status, setStatus] = useState(searchParams.get('status') || 'active');
  const [page, setPage] = useState(Number(searchParams.get('page')) || 1);
```

- `notify(message, type?)` من الـ context = رسالة toast صغيرة (نجاح افتراضيًا، أو `'error'`).
- كل فلتر بيبدأ بقيمته من الـ URL لو موجودة. الفلاتر المنطقية (boolean) بتتقري بمقارنة النص بـ `'true'`.
- الحالة الافتراضية `active` → يعني الأعطال المُزالة مخفية إلا لو طلبتها.
- `meta` مبدئي فيه أصفار عشان الهيدر يترسم قبل وصول البيانات.

#### الـ Effect الأول: قوائم الفلاتر (سطور 67–75)

```tsx
  useEffect(() => {
    Promise.all([
      api.get('/plants?is_active=all'),
      api.get('/machine-types?is_active=all'),
    ]).then(([pRes, tRes]) => { setPlants(pRes.data); setTypes(tRes.data); }).catch(() => {});
  }, []);
```

- مرة واحدة: المصانع وأنواع الماكينات (شاملة المتعطل، عشان تقدر تفلتر على أعطال قديمة).

#### `load` — جلب الأعطال (سطور 77–105)

```tsx
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (q.trim()) params.set('q', q.trim());
      if (from) params.set('from', from);
      if (to) params.set('to', to);
      if (plantId) params.set('plant_id', plantId);
      if (typeId) params.set('machine_type_id', typeId);
      if (classification) params.set('classification', classification);
      if (pendingSolution) params.set('pending_solution', 'true');
      if (repeatedOnly) params.set('repeated_only', 'true');
      if (status) params.set('status', status);
```

- بنبني الـ query بالفلاتر **اللي ليها قيمة بس** (الفاضي مابيتبعتش = "الكل").

```tsx
      const machineId = searchParams.get('machine_id');
      const techId = searchParams.get('technician_id');
      const deptId = searchParams.get('department_id');
      if (machineId) params.set('machine_id', machineId);
      if (techId) params.set('technician_id', techId);
      if (deptId) params.set('department_id', deptId);
```

- فلاتر **مخفية** مالهاش عناصر في شريط الفلاتر: الماكينة، الفني، القسم. بتيجي من الـ URL بس (من الـ drill-down في صفحة التحليل أو صفحة الماكينات/الفنيين)، وبنمررها كما هي للسيرفر.
- ملحوظة: صفحة التحليل بتبعت كمان `production_effect=true/false` في الرابط، والسيرفر بيفهم الفلتر ده، لكن الكود هنا **مابيمرروش** — فالرابط ده عمليًا بيفلتر بالتاريخ بس. (ملاحظة للتحسين مستقبلًا.)

```tsx
      params.set('page', String(page));
      params.set('limit', '25');
      const res = await api.get<{ data: BreakdownItem[]; meta: typeof meta }>(`/breakdowns?${params.toString()}`);
      setItems(res.data);
      setMeta(res.meta);
    } finally {
      setLoading(false);
    }
  }, [q, from, to, plantId, typeId, classification, pendingSolution, repeatedOnly, status, page, searchParams]);
```

- الترقيم بيتعمل **في السيرفر** (pagination): بنطلب صفحة رقم `page` بحجم 25.
- `GET /breakdowns` بيرجع `data` (الصفوف) و `meta` (الإجمالي، عدد Major وعدد تأثير الإنتاج **على كل النتايج المطابقة مش الصفحة بس**، وعدد الصفحات).
- `useCallback` باعتماديات الفلاتر: أي فلتر يتغير → دالة `load` جديدة → الـ effect اللي تحت يشتغل.

#### الـ Effect الثاني: تأخير 200ms (Debounce) (سطور 107–110)

```tsx
  useEffect(() => {
    const timer = setTimeout(load, 200);
    return () => clearTimeout(timer);
  }, [load]);
```

- بدل ما نطلب من السيرفر مع كل حرف بتكتبه في البحث، بنستنى 200ms. لو كتبت حرف تاني قبلها، دالة التنظيف بتلغي المؤقت القديم (`clearTimeout`) ويتعمل مؤقت جديد. النتيجة: طلب واحد بعد ما تقف عن الكتابة.

#### `resetFilters` (سطور 112–124)

- بيرجّع كل الفلاتر لقيمها الافتراضية (الحالة `active`، الصفحة 1)، و `setSearchParams({})` بيمسح الـ URL كمان — وده مهم عشان يمسح الفلاتر المخفية (`machine_id`...) اللي مالهاش عناصر تمسحها يدويًا.

#### `openDrawer` (سطور 126–129)

```tsx
  const openDrawer = (item: BreakdownItem) => {
    setSelected(item);
    setEditSolution(item.solution || '');
  };
```

- يفتح الدرج بالعطل، ويحط الحل الحالي في مربع التعديل كبداية.

#### `saveSolution` — تعديل الحل (سطور 131–146)

```tsx
  const saveSolution = async () => {
    if (!selected) return;
    setSavingEdit(true);
    try {
      const res = await api.patch<{ data: BreakdownItem }>(`/breakdowns/${selected.id}`, { solution: editSolution });
      setSelected(res.data);
      notify(lang === 'ar' ? 'تم تحديث الحل بنجاح.' : 'Solution updated.');
      load();
    } catch {
      notify(lang === 'ar' ? 'تعذر حفظ التعديل.' : 'Failed to update.', 'error');
    } finally {
      setSavingEdit(false);
    }
  };
```

- `PATCH /breakdowns/:id` ببعت الحقل المتغير بس (`solution`). السيرفر بيكمّل باقي الحقول من السجل الموجود ويرجّع العطل المحدّث.
- بعد النجاح: نحدّث الدرج بالبيانات الجديدة، رسالة نجاح، ونعيد تحميل الجدول (`load()`). ولأن `patch` عملية كتابة، الكاش اتمسح، فالتحميل ده بيجيب بيانات طازة (مثلًا العطل هيختفي من فلتر "Pending solution").
- `savingEdit` بيعطّل زرار الحفظ أثناء الطلب عشان مايتضغطش مرتين.

#### `confirmRemove` — الإزالة الناعمة (سطور 148–160)

```tsx
  const confirmRemove = async () => {
    if (!removeTarget) return;
    try {
      await api.post(`/breakdowns/${removeTarget.id}/remove`, { reason: removeReason });
      notify('تمت إزالة العطل من القائمة (محفوظ في السجل).');
      setRemoveTarget(null);
      setRemoveReason('');
      setSelected(null);
      load();
    } catch { notify('تعذر إزالة العطل.', 'error'); }
  };
```

- `POST /breakdowns/:id/remove` مع السبب. السيرفر بيغيّر `status` لـ `removed` ويحفظ السبب — **مفيش حذف فعلي** من قاعدة البيانات، والعطل بيتستبعد من كل التحليلات (اللي بتشتغل على `status = 'active'`).
- بعدها نقفل النافذة والدرج، نمسح السبب، ونعيد التحميل.

#### `handleRestore` — الاسترجاع (سطور 162–171)

- `POST /breakdowns/:id/restore` → السيرفر يرجّع الحالة `active` فيرجع العطل للتحليلات. رسالة نجاح، قفل الدرج، إعادة تحميل.

#### الـ JSX: الهيدر (سطور 175–187)

```tsx
          <h1>{tr('navBreakdowns')}</h1>
          <p className="page-subtitle num">
            {formatNumber(meta.total)} {tr('breakdownsCount')} · {formatNumber(meta.major_count)} Major · {formatNumber(meta.production_count)} {tr('prodEffectYes')}
          </p>
        <button className="btn btn-primary" onClick={() => navigate('/breakdowns/new')}>...</button>
```

- ملخص سريع من `meta` بيتغير مع الفلاتر، وزرار يوديك لصفحة إضافة عطل.

#### شريط الفلاتر (سطور 190–303)

النمط الموحّد لكل فلتر:
```tsx
        <input className="input" placeholder={tr('search')} value={q}
          onChange={(e) => { setQ(e.target.value); setPage(1); }} />
```
- كل فلتر "controlled" (قيمته من الـ state)، وعند التغيير: يحدّث قيمته **ويرجع للصفحة 1** (`setPage(1)`) — لأن لو كنت في صفحة 5 وضيّقت الفلتر، ممكن النتايج كلها تبقى صفحة واحدة.

باقي الفلاتر بنفس النمط وفروقها:
- **من/إلى تاريخ:** `type="date"` (منتقي تاريخ المتصفح) → `setFrom`/`setTo`.
- **المصنع:** `select` أول خيار `''` = "المصنع: الكل"، وبعدين `plants`.
- **نوع الماكينة:** نفس الشيء على `types`.
- **التصنيف:** الكل / Major / Minor.
- **الحالة:** نشط / مُزال / الكل.
- **Pending solution** و **Repeated only:** أزرار تبديل (toggle)؛ شكلها `btn-primary` لما تكون مفعلة و `btn-secondary` لما لأ، وزرار Pending بيظهر جواه علامة ✓ لما يتفعّل. كل ضغطة تقلب القيمة `setX((v) => !v)` وترجع للصفحة 1.
  - السيرفر بيفسر `pending_solution=true` = الأعطال اللي حلها فاضي، و `repeated_only=true` = الأعطال اللي مفتاحها الموحّد متكرر أكتر من مرة.
- **Reset:** يستدعي `resetFilters`.

#### الجدول (سطور 306–404)

- لو بيحمّل → "Loading". لو مفيش نتايج → "لا توجد بيانات" وزرار Reset.
- الأعمدة: التاريخ، الماكينة، المصنع، الفني، الحالة (فعليًا التصنيف)، المدة، تأثير الإنتاج، الوصف، الإجراءات.

```tsx
                  {items.map((item) => (
                    <tr key={item.id} className="clickable" onClick={() => openDrawer(item)}>
                      <td className="num" style={{ whiteSpace: 'nowrap' }}>{item.breakdown_date}</td>
                      <td> <span dir="auto">{item.machine_name}</span>
                        {!item.machine_is_active && (<span className="chip chip-neutral" ...>{tr('inactive')}</span>)} </td>
                      <td>{item.plant_name}</td>
                      <td>{item.technician_name}</td>
                      <td><span className={`chip ${item.classification === 'Major' ? 'chip-major' : 'chip-minor'}`}>{item.classification}</span></td>
                      <td className="num-col num" title={formatDurationParts(item.duration_minutes, lang).secondary}>
                        {formatDurationParts(item.duration_minutes, lang).primary}</td>
```

- الضغط على أي مكان في الصف بيفتح الدرج.
- شارة "غير نشط" جنب اسم الماكينة لو اتعطلت (soft-delete) — العطل القديم بيفضل ظاهر باسمها.
- التصنيف كـ chip ملوّن (Major أحمر، Minor أخضر).
- المدة: `primary` = الدقايق (مثلًا "320 دقيقة") معروضة في الخلية، و `secondary` = الساعات والدقايق (مثلًا "5 ساعة 20 دقيقة") بتظهر كـ tooltip لما تقف عليها.

```tsx
                      <td>{item.production_effect ? <span className="chip chip-warning">{tr('yes')}</span> : <span>–</span>}</td>
                      <td style={{ maxWidth: 260 }}>
                        <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} dir="auto">{item.description}</div>
                        {item.repeat_count > 1 && (<span className="chip chip-warning num" ...><Repeat size={11} /> ×{item.repeat_count}</span>)}
                      </td>
```

- تأثير الإنتاج: chip "نعم" أو `–`.
- الوصف في سطر واحد بيتقص بـ `...` لو طويل، وتحته شارة `×3` مثلًا لو نفس العطل على نفس الماكينة اتكرر 3 مرات.

```tsx
                      <td onClick={(e) => e.stopPropagation()}>
                        <button className="icon-btn" onClick={() => openDrawer(item)} aria-label="View"><Eye size={16} /></button>
                        {item.status === 'active' ? (
                          <button className="icon-btn" style={{ color: 'var(--danger-600)' }} onClick={() => setRemoveTarget(item)}><ArchiveX size={16} /></button>
                        ) : (
                          <button className="icon-btn" style={{ color: 'var(--success-600)' }} onClick={() => handleRestore(item)}><RotateCcw size={16} /></button>
                        )}
                      </td>
```

- `e.stopPropagation()` على خلية الإجراءات: بيمنع الضغطة توصل للصف (وإلا الضغط على "إزالة" كان هيفتح الدرج كمان).
- زرار العين = فتح الدرج. وبعده: لو العطل نشط → زرار إزالة أحمر (بيفتح نافذة التأكيد)، لو مُزال → زرار استرجاع أخضر (بيسترجع فورًا).

#### كروت الموبايل (سطور 407–437)

- لكل عطل كارت: التاريخ + chip التصنيف + chip المدة في السطر الأول، اسم الماكينة، "المصنع · الفني"، الوصف كامل، وتحتهم شارات: تأثير الإنتاج، `×N` للتكرار، و "Pending solution" لو `solution` فاضي (`!item.solution?.trim()`). الضغط على الكارت يفتح الدرج.

#### ترقيم الصفحات (سطور 440–462)

```tsx
            {meta.total_pages > 1 && (
              ...
                <span className="field-hint num">{page} / {meta.total_pages} ({formatNumber(meta.total)})</span>
                <button disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>السابق</button>
                <button disabled={page >= meta.total_pages} onClick={() => setPage((p) => Math.min(meta.total_pages, p + 1))}>التالي</button>
```

- يظهر بس لو في أكتر من صفحة. "صفحة 2 / 13 (318)". الأزرار بتتعطل عند الحدود، و `Math.max/min` حماية إضافية. تغيير `page` → `load` جديدة → طلب الصفحة.

#### درج التفاصيل (سطور 468–586)

```tsx
      {selected && (
        <div className="drawer-overlay" onClick={() => setSelected(null)}>
          <div className="drawer" onClick={(e) => e.stopPropagation()}>
```

- خلفية معتمة؛ الضغط عليها يقفل الدرج. الضغط **جوّا** الدرج نفسه مابيقفلوش بفضل `stopPropagation`.
- **الهيدر:** اسم الماكينة، و `#id · التاريخ`، وزرار ×.
- **الشارات:** التصنيف، المدة (`primary` و `secondary` بين قوسين لو موجودة)، "تأثير على الإنتاج: N دقيقة" لو في تأثير، و `×N` لو متكرر.
- **شبكة عمودين:** المصنع، القسم، نوع الماكينة، الفني، من، إلى.
  ```tsx
  {selected.start_at ? selected.start_at.replace('T', ' ').slice(0, 16) : (lang === 'ar' ? 'مستورد من Excel' : 'Imported')}
  ```
  وقت البداية بيتحوّل من صيغة ISO (`2024-03-05T08:30:00`) لـ `2024-03-05 08:30` (استبدال `T` بمسافة وأخذ أول 16 حرف). لو `null` يبقى العطل مستورد من الإكسل (اللي كان فيه مدة من غير أوقات)، فبنكتب كده. وقت النهاية نفس الفكرة أو `–`.
- **الوصف:** للقراءة بس، بصندوق رمادي و `whiteSpace: 'pre-wrap'` عشان يحافظ على السطور الجديدة.
- **الحل:** `textarea` مربوطة بـ `editSolution` — ده الحقل الوحيد القابل للتعديل هنا.
- **المفتاح الموحّد** `unique_key` معروض كـ `code`.
- **الفوتر:**
  - زرار إزالة (لو نشط) أو استرجاع (لو مُزال)، و `marginInlineEnd: 'auto'` بيزقّه لأول الفوتر بعيد عن باقي الأزرار.
  - إغلاق.
  - حفظ (معطّل أثناء `savingEdit`) → `saveSolution`.

#### نافذة تأكيد الإزالة (سطور 589–624)

- تظهر لما `removeTarget` مش `null`. نفس فكرة الـ overlay والـ `stopPropagation`.
- رسالة توضّح إن العطل **هيتستبعد من التحليل لكن هيفضل في السجل، ومفيش حذف نهائي**.
- حقل "السبب (اختياري)" مربوط بـ `removeReason`، ومثال "إدخال مكرر بالخطأ".
- إلغاء → يقفل النافذة. إزالة (زرار أحمر) → `confirmRemove`.

### ملخص منطق صفحة الأعطال

```mermaid
flowchart TD
  A["فتح الصفحة (فلاتر مبدئية من الـ URL)"] --> B["أي تغيير فلتر → page = 1"]
  B --> C["انتظار 200ms (debounce)"]
  C --> D["GET /breakdowns?filters&page&limit=25"]
  D --> E["جدول/كروت + meta في العنوان + ترقيم"]
  E --> F["ضغط صف → درج التفاصيل"]
  F --> G["تعديل الحل → PATCH /breakdowns/:id"]
  F --> H["إزالة → نافذة تأكيد → POST /remove (soft)"]
  F --> I["استرجاع → POST /restore"]
  G --> J["الكاش يتمسح + إعادة التحميل"]
  H --> J
  I --> J
```

---

## client/src/pages/AddBreakdownPage.tsx

### الصفحة دي بتعمل إيه من وجهة نظر المستخدم؟

فورم **تسجيل عطل جديد** (`/breakdowns/new`)، مقسّم 3 كروت + لوحة ملخص ثابتة على الجنب:

1. **الماكينة والموقع:** تختار الماكينة → المصنع والقسم ونوع الماكينة **بيتملوا تلقائيًا** من بيانات الماكينة (وتقدر تغيّرهم). وجنب "الماكينة" زرار **Quick Add (+)** يفتح نافذة صغيرة تضيف بيها ماكينة جديدة من غير ما تسيب الفورم.
2. **التوقيت والمسئول:** تاريخ ووقت البداية، تاريخ ووقت النهاية، والفني (برضه بزرار Quick Add).
3. **التفاصيل وتأثير الإنتاج:** وصف العطل مع **اقتراحات تلقائية (Autocomplete)** من أعطال سابقة لنفس الماكينة/النوع، الحل (اختياري)، وتأثير على الإنتاج نعم/لا — ولو "نعم" يظهر حقل **مدة التأثير** وبيبقى مطلوب.

**لوحة "ملخص فوري" (Live Summary):** بتتحدث مع كل ضغطة زرار بدون أي انتظار (0ms، محسوبة في المتصفح):
- **المدة** بالدقايق (وبالساعات والدقايق).
- **التصنيف** Major/Minor حسب الإعدادات.
- **المفتاح الموحّد (Unique Key)** "اسم الماكينة | الوصف" بعد التطبيع.
- **تنبيه تكرار** لو نفس العطل اتسجل قبل كده (من السيرفر، بعد تأخير بسيط) — والحفظ **مسموح عادي**، التنبيه للمعلومة بس.
- تحذير لو النهاية قبل البداية.
- أزرار: **حفظ**، **حفظ وإضافة آخر**، **إلغاء**.

> المعاينة في المتصفح للسرعة بس؛ **السيرفر هو المرجع النهائي** وبيعيد حساب المدة والتصنيف والمفتاح عند الحفظ.

### المتغيرات (State)

| المتغير | بيشيل إيه |
|---|---|
| `machines` | الماكينات النشطة (فيها `plant_id`, `department_id`, `machine_type_id`, `plant_name`) |
| `technicians`, `plants`, `departments`, `types` | القوائم المرجعية النشطة |
| `loadingRefs` | جاري تحميل القوائم (الفورم مايظهرش قبلها) |
| `machineId`, `plantId`, `departmentId`, `machineTypeId`, `technicianId` | الاختيارات (كنصوص، `''` = لم يُختر) |
| `startDate`, `startTime` | تاريخ ووقت البداية (افتراضي: النهارده `08:00`) |
| `endDate`, `endTime` | تاريخ ووقت النهاية (افتراضي: النهارده `09:00`) |
| `description` | وصف العطل |
| `solution` | الحل |
| `productionEffect` | هل أثّر على الإنتاج |
| `productionMinutes` | مدة التأثير (نص من الحقل الرقمي) |
| `errors` | أخطاء التحقق: كائن مفتاحه اسم الحقل وقيمته الرسالة |
| `submitting` | جاري الحفظ |
| `suggestions` | اقتراحات الوصف `{text, freq}` |
| `showSuggestions` | هل قائمة الاقتراحات ظاهرة |
| `repeatCount` | عدد المرات اللي العطل ده اتسجل قبل كده |
| `quickModal` | نافذة الإضافة السريعة المفتوحة: `'machine'` / `'technician'` / `null` |
| `quickName`, `quickPlant`, `quickDept`, `quickType` | حقول نافذة الإضافة السريعة |

### الكود بالترتيب

#### الاستيرادات (سطور 1–6)

- `RequestError` من `api/client` — عشان نعرف لو الخطأ جاي من السيرفر ومعاه اسم حقل (`field`).
- `normalizeArabicClient` — دالة التطبيع في المتصفح، **نسخة مطابقة** لدالة السيرفر.
- `formatDurationParts` — تنسيق المدة.
- أيقونات: `AlertCircle` (تحذير)، `CheckCircle2` (حفظ وإضافة آخر)، `Plus`، `Repeat`، `Save`، `X`.

#### الأنواع ودالة التاريخ (سطور 8–25)

```tsx
interface MachineOption { id; name; plant_id; department_id; machine_type_id; plant_name; }
interface RefItem { id: number; name: string; }

function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
```

- `MachineOption` فيه روابط الماكينة (المصنع/القسم/النوع) عشان الملء التلقائي.
- `todayIso()` بترجع تاريخ النهارده بصيغة `YYYY-MM-DD` اللي بيفهمها `<input type="date">`. `padStart(2, '0')` بتحوّل `3` لـ `03`. مكتوبة يدويًا بدل `toISOString()` لأن الأخيرة بتحوّل للتوقيت العالمي UTC وممكن ترجع تاريخ امبارح/بكرة حسب الساعة؛ هنا بنستخدم التوقيت المحلي.

#### المكوّن والـ state (سطور 27–66)

```tsx
export function AddBreakdownPage() {
  const { lang, tr, settings, notify } = useApp();
```

- `settings` من الـ context = إعدادات الحساب المحفوظة في السيرفر (من تاب Calculation Rules)، ومنها `classification_threshold_minutes` (افتراضي 300) و `classification_boundary_rule` (`'minor'` أو `'major'` — يحدد العطل اللي مدته = الحد بالظبط بيتصنف إيه).
- `useState(todayIso)` — بنمرر الدالة نفسها (مش نتيجتها) فتتنفذ مرة واحدة.

#### `loadRefs` وتحميل القوائم (سطور 68–90)

```tsx
  const loadRefs = async () => {
    setLoadingRefs(true);
    try {
      const [mRes, tRes, pRes, dRes, mtRes] = await Promise.all([
        api.get('/machines?is_active=true'),
        api.get('/technicians?is_active=true'),
        api.get('/plants?is_active=true'),
        api.get('/departments?is_active=true'),
        api.get('/machine-types?is_active=true'),
      ]);
      setMachines(mRes.data); setTechnicians(tRes.data); setPlants(pRes.data); setDepartments(dRes.data); setTypes(mtRes.data);
    } finally {
      setLoadingRefs(false);
    }
  };
  useEffect(() => { loadRefs(); }, []);
```

- 5 طلبات بالتوازي. هنا `is_active=true` (بعكس صفحات التحليل) — لأن عطل **جديد** لازم يتسجل على ماكينة/فني نشط بس؛ العناصر المتعطلة ماتظهرش في الاختيار.
- الدالة متعرّفة لوحدها (مش جوّا الـ effect) عشان نعيد استدعائها بعد الإضافة السريعة.

#### `selectedMachine` (سطور 92–95)

```tsx
  const selectedMachine = useMemo(() => machines.find((m) => String(m.id) === machineId) || null, [machines, machineId]);
```

- كائن الماكينة المختارة كامل (محتاجين اسمها للمفتاح الموحّد). `String(m.id)` لأن `machineId` نص (قيم الـ select دايمًا نصوص).

#### `handleMachineChange` — الملء التلقائي (سطور 98–106)

```tsx
  const handleMachineChange = (newId: string) => {
    setMachineId(newId);
    const m = machines.find((x) => String(x.id) === newId);
    if (m) {
      if (m.plant_id) setPlantId(String(m.plant_id));
      if (m.department_id) setDepartmentId(String(m.department_id));
      if (m.machine_type_id) setMachineTypeId(String(m.machine_type_id));
    }
  };
```

- لما تختار ماكينة، بنملا المصنع والقسم والنوع من بياناتها (لو موجودين). ده بيوفّر وقت ويقلل الأخطاء، ولسه تقدر تغيّرهم يدويًا لأن كل واحد ليه `select` مستقل.

#### `preview` — المعاينة الفورية (سطور 109–136) ⭐

```tsx
  const preview = useMemo(() => {
    let duration: number | null = null;
    let timeInvalid = false;
    if (startDate && startTime && endDate && endTime) {
      const s = new Date(`${startDate}T${startTime}:00`);
      const e = new Date(`${endDate}T${endTime}:00`);
      if (!Number.isNaN(s.getTime()) && !Number.isNaN(e.getTime())) {
        const diff = Math.round((e.getTime() - s.getTime()) / 60000);
        if (diff < 0) timeInvalid = true;
        else duration = diff;
      }
    }
```

**1) المدة:**
- لو الأربع حقول متملية، بنبني تاريخين كاملين بصيغة `2024-03-05T08:30:00` (من غير `Z` فبيتفسروا بالتوقيت المحلي).
- `getTime()` بترجع الملي ثانية؛ لو التاريخ غلط بترجع `NaN` فبنتأكد إنه مش `NaN`.
- الفرق بالملي ثانية ÷ 60000 = دقايق، مقرّب لأقرب دقيقة.
- لو الفرق سالب → `timeInvalid = true` (النهاية قبل البداية — نفس قاعدة السيرفر `END_BEFORE_START`). لو صفر أو أكتر → `duration`.
- لأن الحساب بالتاريخ والوقت الكاملين، العطل اللي بيعدّي نص الليل (مثلًا من 22:00 لـ 02:00 تاني يوم) بيتحسب صح = 240 دقيقة.

```tsx
    let classification: 'Major' | 'Minor' | null = null;
    if (duration !== null) {
      const th = settings.classification_threshold_minutes;
      if (duration < th) classification = 'Minor';
      else if (duration > th) classification = 'Major';
      else classification = settings.classification_boundary_rule === 'major' ? 'Major' : 'Minor';
    }
```

**2) التصنيف:**
- أقل من الحد (300 افتراضيًا) → Minor. أكبر → Major. **يساوي الحد بالظبط** → حسب قاعدة الحدود من الإعدادات (الافتراضي Minor، مطابق لمعادلة الإكسل `IF(O>300,"Major","Minor")`).

```tsx
    const uniqueKey =
      selectedMachine && description.trim()
        ? `${normalizeArabicClient(selectedMachine.name)} | ${normalizeArabicClient(description)}`
        : '';
    return { duration, timeInvalid, classification, uniqueKey };
  }, [startDate, startTime, endDate, endTime, selectedMachine, description, settings]);
```

**3) المفتاح الموحّد (Unique Key):**
- بيتبني بس لو في ماكينة ووصف: `اسم الماكينة المطبّع | الوصف المطبّع`.
- **`normalizeArabicClient`** (في `i18n/translations.ts`) — نسخة طبق الأصل من التطبيع في السيرفر:
  ```ts
  text.trim()                    // شيل المسافات من الأول والآخر
      .replace(/\s+/g, ' ')      // أي مسافات/تابات متتالية → مسافة واحدة
      .replace(/[أإآ]/g, 'ا')    // توحيد الألف
      .replace(/ة/g, 'ه')        // التاء المربوطة → هاء
      .replace(/ى/g, 'ي')        // الألف المقصورة → ياء
      .toLowerCase();            // الحروف الإنجليزي صغيرة
  ```
  الفايدة: "تسريب  زيت" و "تسريب زيت" و "تسريب زيت " كلهم يطلعوا نفس المفتاح، فالتكرار يتكشف حتى لو الكتابة مختلفة شوية. النص الأصلي بيتحفظ زي ما هو في قاعدة البيانات؛ التطبيع للمفتاح بس.
- `useMemo` بالاعتماديات دي = الحساب بيتعاد فورًا مع أي تغيير، من غير أي طلب للسيرفر — ده معنى "Zero-lag".

#### الـ Effect: فحص التكرار مع تأخير (Debounced) (سطور 139–153)

```tsx
  useEffect(() => {
    if (!machineId || !description.trim()) {
      setRepeatCount(0);
      return;
    }
    const timer = setTimeout(() => {
      api.get<{ repeated_key_count: number }>(`/breakdowns/check-duplicate?machine_id=${machineId}&description=${encodeURIComponent(description)}`)
        .then((res) => setRepeatCount(res.repeated_key_count))
        .catch(() => {});
    }, 350);
    return () => clearTimeout(timer);
  }, [machineId, description]);
```

- لو مفيش ماكينة أو وصف → صفّر العداد واخرج.
- وإلا استنى **350ms** بعد آخر تغيير (لو كتبت حرف جديد، المؤقت القديم يتلغي) وبعدين اسأل السيرفر.
- `GET /breakdowns/check-duplicate` → السيرفر بيجيب اسم الماكينة، يبني نفس المفتاح الموحّد، ويعدّ الأعطال **النشطة** اللي ليها نفس المفتاح، ويرجع `{ unique_key, repeated_key_count }`.
- `encodeURIComponent` ضروري لأن الوصف عربي وفيه مسافات ورموز.
- الأخطاء بتتجاهل (الفحص معلوماتي ومش لازم يمنع حاجة).

#### الـ Effect: اقتراحات الوصف (Autocomplete) (سطور 156–172)

```tsx
  useEffect(() => {
    if (!machineId && !machineTypeId) {
      setSuggestions([]);
      return;
    }
    const timer = setTimeout(() => {
      const params = new URLSearchParams();
      if (machineId) params.set('machine_id', machineId);
      if (machineTypeId) params.set('machine_type_id', machineTypeId);
      if (description.trim()) params.set('q', description.trim());
      api.get(`/breakdowns/suggestions?${params.toString()}`).then((res) => setSuggestions(res.data)).catch(() => {});
    }, 200);
    return () => clearTimeout(timer);
  }, [machineId, machineTypeId, description]);
```

- محتاج على الأقل ماكينة أو نوع ماكينة.
- تأخير 200ms، وبعدين `GET /breakdowns/suggestions` بالماكينة والنوع والنص المكتوب (`q`).
- السيرفر بيرجّع لحد **12 وصف** سابق (للماكينة دي، أو للنوع لو مفيش ماكينة) فيهم النص المكتوب، مرتبين بالأكثر تكرارًا (`freq`) ثم الأحدث. ولو نتايج الماكينة أقل من 4، بيكمّلها بأوصاف من **نفس نوع الماكينة** (بدون تكرار).
- كمان ده بيستفيد من كاش الـ 30 ثانية لو رجعت لنفس الاستعلام.

#### `submit` — التحقق والحفظ (سطور 174–240)

```tsx
  const submit = async (addAnother: boolean) => {
    const nextErr: Record<string, string> = {};
    if (!machineId) nextErr.machine_id = 'اختر المعدة';
    if (!plantId) nextErr.plant_id = 'اختر المصنع';
    if (!departmentId) nextErr.department_id = 'اختر القسم';
    if (!machineTypeId) nextErr.machine_type_id = 'اختر نوع المعدة';
    if (!technicianId) nextErr.technician_id = 'اختر المسئول';
    if (preview.timeInvalid || preview.duration === null) nextErr.end_at = 'يجب أن يكون وقت النهاية بعد البداية';
    if (!description.trim()) nextErr.description = 'اكتب توصيف العطل';
    if (productionEffect && (productionMinutes === '' || Number(productionMinutes) < 0)) nextErr.production_effect_minutes = 'أدخل مدة التأثير على الإنتاج';
    setErrors(nextErr);
    if (Object.keys(nextErr).length > 0) return;
```

- **تحقق في المتصفح أولًا** (Client validation): بنجمع كل الأخطاء مرة واحدة في كائن، مفتاح كل خطأ = اسم الحقل بنفس تسمية السيرفر (`machine_id`, `end_at`, ...) عشان نفس آلية العرض تشتغل للأخطاء الجاية من السيرفر.
- الشروط: كل الاختيارات مطلوبة، المدة صحيحة، الوصف مش فاضي، ولو في تأثير على الإنتاج لازم مدة ≥ 0. (الحل **مش** مطلوب — ممكن يتكمّل بعدين من درج التفاصيل.)
- لو في أي خطأ → نعرضه ونوقف.

```tsx
    setSubmitting(true);
    try {
      const res = await api.post<{ data: { id: number; repeated_key_count: number } }>('/breakdowns', {
        machine_id: Number(machineId),
        plant_id: Number(plantId),
        department_id: Number(departmentId),
        machine_type_id: Number(machineTypeId),
        technician_id: Number(technicianId),
        start_at: `${startDate}T${startTime}:00`,
        end_at: `${endDate}T${endTime}:00`,
        description,
        solution,
        production_effect: productionEffect,
        production_effect_minutes: productionEffect ? Number(productionMinutes) : 0,
      });
```

- `POST /breakdowns` بالبيانات: الأرقام بتتحوّل من نص لرقم، والأوقات بصيغة ISO محلية، و `production_effect_minutes` = 0 لو مفيش تأثير.
- **مش بنبعت** المدة ولا التصنيف ولا المفتاح — السيرفر بيحسبهم بنفسه (هو المرجع)، وبيحسب `breakdown_date` من تاريخ البداية. السيرفر كمان بيتحقق تاني (مثلًا يرفض `end < start`، ويطلب مدة تأثير لو `production_effect = true`).

```tsx
      const rep = res.data.repeated_key_count;
      notify(rep > 0 ? `تم حفظ العطل. تم تسجيل هذا العطل ${rep + 1} مرات.` : 'تم حفظ العطل بنجاح.');
```

- السيرفر بيرجّع عدد المرات **السابقة** لنفس المفتاح؛ فلو `rep = 2` يبقى بالعطل الجديد اتسجل 3 مرات (`rep + 1`).

```tsx
      if (addAnother) {
        // Keep date, plant, and technician for fast consecutive entry
        setMachineId(''); setDescription(''); setSolution('');
        setProductionEffect(false); setProductionMinutes('');
        setRepeatCount(0); setErrors({});
      } else {
        navigate('/breakdowns');
      }
```

- **حفظ وإضافة آخر:** بنمسح الحقول الخاصة بالعطل (الماكينة، الوصف، الحل، التأثير) لكن **بنسيب** التاريخ والأوقات والمصنع والقسم والنوع والفني — لأن المستخدم غالبًا بيدخّل كذا عطل من نفس الوردية/المصنع ورا بعض.
- **حفظ عادي:** يرجع لسجل الأعطال (وهيلاقي العطل الجديد، لأن الكاش اتمسح بعد الـ `post`).

```tsx
    } catch (err) {
      if (err instanceof RequestError && err.field) {
        setErrors({ [err.field]: err.message });
      } else {
        notify(err instanceof Error ? err.message : 'Failed to save', 'error');
      }
    } finally {
      setSubmitting(false);
    }
  };
```

- لو السيرفر رفض وحدد حقل (مثلًا `field: 'end_at'`) → الخطأ يظهر تحت الحقل نفسه. غير كده → رسالة toast حمرا.
- `submitting` بيعطّل الأزرار الثلاثة أثناء الحفظ (يمنع التسجيل المزدوج).

#### `handleQuickAdd` — الإضافة السريعة (سطور 242–269)

```tsx
  const handleQuickAdd = async () => {
    if (!quickName.trim()) return;
    try {
      if (quickModal === 'machine') {
        const res = await api.post<{ data: MachineOption }>('/machines', {
          name: quickName.trim(),
          plant_id: Number(quickPlant || plantId || plants[0]?.id),
          department_id: Number(quickDept || departmentId || departments[0]?.id),
          machine_type_id: Number(quickType || machineTypeId || types[0]?.id),
        });
        await loadRefs();
        handleMachineChange(String(res.data.id));
        notify(`تمت إضافة المعدة "${res.data.name}"`);
```

- الاسم مطلوب (لو فاضي الزرار مابيعملش حاجة).
- **ماكينة:** `POST /machines`. لكل رابط (مصنع/قسم/نوع) بنستخدم أول قيمة موجودة بالترتيب: اختيار النافذة → اختيار الفورم → أول عنصر في القائمة (سلسلة `||`) — لأن الماكينة لازم يكون ليها الروابط دي.
- بعد الإنشاء: نعيد تحميل القوائم (`loadRefs`) عشان الماكينة الجديدة تظهر، وبعدين **نختارها تلقائيًا** بـ `handleMachineChange` (فتملا المصنع/القسم/النوع كمان).
  - ملحوظة: `handleMachineChange` بيدوّر في `machines` من الـ closure القديم (قبل التحديث)، فالملء التلقائي للروابط ممكن مايحصلش في اللحظة دي، لكن `machineId` نفسه بيتظبط والماكينة تبان مختارة.
  - و`loadRefs` بيقلب `loadingRefs` لـ `true` لحظيًا فالفورم بيتبدّل بكلمة "Loading" ثانية وبيرجع بنفس القيم (الـ state مابيضيعش لأن المكوّن نفسه مااتشالش).

```tsx
      } else if (quickModal === 'technician') {
        const res = await api.post<{ data: RefItem }>('/technicians', { name: quickName.trim(), plant_id: quickPlant ? Number(quickPlant) : null });
        await loadRefs();
        setTechnicianId(String(res.data.id));
        notify(`تمت إضافة "${res.data.name}"`);
      }
      setQuickModal(null);
      setQuickName('');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to add', 'error');
    }
  };
```

- **فني:** `POST /technicians` بالاسم والمصنع (اختياري). بعدها تحديث القوائم واختيار الفني الجديد.
- في الحالتين: نقفل النافذة ونمسح الاسم. أي خطأ (مثلًا اسم مكرر) → رسالة حمرا والنافذة تفضل مفتوحة.

#### شاشة التحميل والمدة المنسقة (سطور 271–279)

```tsx
  if (loadingRefs) { return (<div className="card card-body" ...>{tr('loading')}</div>); }
  const durParts = formatDurationParts(preview.duration, lang);
```

- قبل وصول القوائم، بنعرض "Loading" بدل فورم فاضي.
- `formatDurationParts` بترجع `primary` = الدقايق (مثلًا "320 دقيقة") و `secondary` = الساعات والدقايق (مثلًا "5 ساعة 20 دقيقة"، أو فاضي لو أقل من ساعة). ولو المدة `null` → `primary = '–'`.

#### الكارت 1: الماكينة والموقع (سطور 298–390)

```tsx
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => {
                      setQuickPlant(plantId || String(plants[0]?.id || ''));
                      setQuickDept(departmentId || String(departments[0]?.id || ''));
                      setQuickType(machineTypeId || String(types[0]?.id || ''));
                      setQuickModal('machine');
                    }}>
                    <Plus size={13} /> {tr('quickAdd')}
                  </button>
```

- زرار Quick Add للماكينة: بيملا مسبقًا اختيارات النافذة من اختيارات الفورم الحالية (أو أول عنصر)، ويفتح النافذة. `type="button"` عشان مايتعاملش كزرار submit.

```tsx
                <select className={`select ${errors.machine_id ? 'error' : ''}`} value={machineId} onChange={(e) => handleMachineChange(e.target.value)}>
                  <option value="">— اختر المعدة —</option>
                  {machines.map((m) => (<option key={m.id} value={m.id}>{m.name} {m.plant_name ? `(${m.plant_name})` : ''}</option>))}
                </select>
                {errors.machine_id && <span className="field-error">{errors.machine_id}</span>}
```

- كل ماكينة مكتوب جنبها مصنعها بين قوسين (عشان لو في ماكينتين بنفس الاسم في مصنعين).
- **نمط الأخطاء الموحّد:** الحقل بياخد كلاس `error` (إطار أحمر) لو له خطأ في `errors`، وتحته `<span className="field-error">` بالرسالة. النمط ده متكرر في كل حقول الفورم.
- بعدها شبكة 3 أعمدة (`form-grid-3`): **المصنع / القسم / نوع الماكينة** — كل واحد `select` عادي بأول خيار `—` وبنفس نمط الأخطاء، و `onChange` بيحدّث الـ state مباشرة.

#### الكارت 2: التوقيت والمسئول (سطور 393–482)

```tsx
                    <input type="date" ... value={startDate}
                      onChange={(e) => {
                        setStartDate(e.target.value);
                        if (!endDate || endDate < e.target.value) setEndDate(e.target.value);
                      }} />
                    <input type="time" ... value={startTime} onChange={(e) => setStartTime(e.target.value)} />
```

- **تاريخ البداية:** لما يتغير، لو تاريخ النهاية فاضي أو **قبل** البداية الجديدة، بنحركه معاه تلقائيًا (مقارنة النصوص `YYYY-MM-DD` بتشتغل صح لأن الصيغة مرتبة). ده بيمنع حالة "النهاية قبل البداية" اللي بتحصل لو غيّرت البداية لبكرة ونسيت النهاية.
- **تاريخ/وقت النهاية:** نفس الحقول، لكن بياخدوا كلاس `error` لو في `errors.end_at` **أو** `preview.timeInvalid` — يعني الإطار الأحمر بيظهر **فورًا** وانت بتكتب، مش بس عند الحفظ. وتحتهم الرسالة (رسالة الحفظ لو موجودة، وإلا "وقت النهاية قبل البداية").
- **الفني:** نفس نمط الماكينة: زرار Quick Add (بيملا `quickPlant` من المصنع الحالي ويفتح نافذة `'technician'`) و `select` بالفنيين.

#### الكارت 3: الوصف والاقتراحات والتأثير (سطور 485–588)

```tsx
              <div className="field suggestions-box">
                <textarea className={`textarea ${errors.description ? 'error' : ''}`} value={description}
                  onFocus={() => setShowSuggestions(true)}
                  onBlur={() => setTimeout(() => setShowSuggestions(false), 180)}
                  onChange={(e) => setDescription(e.target.value)} placeholder="..." />
```

- لما تدخل على مربع الوصف (`onFocus`) تظهر الاقتراحات. لما تخرج منه (`onBlur`) بتختفي **بعد 180ms** — التأخير ده عشان لو ضغطت على اقتراح، الضغطة تلحق تتسجل قبل ما القائمة تختفي.

```tsx
                {showSuggestions && suggestions.length > 0 && (
                  <div className="suggestions-list">
                    {suggestions.map((s) => (
                      <button key={s.text} type="button" className="suggestion-item"
                        onMouseDown={(e) => { e.preventDefault(); setDescription(s.text); setShowSuggestions(false); }}>
                        <span dir="auto">{s.text}</span>
                        <span className="chip chip-neutral num">×{s.freq}</span>
                      </button>
                    ))}
                  </div>
                )}
```

- كل اقتراح زرار فيه النص وعدد مرات تكراره `×freq`.
- `onMouseDown` بدل `onClick`، و `e.preventDefault()` — ده بيمنع مربع النص يفقد التركيز (blur) فالاختيار بيتم بشكل مضمون. الاختيار بيحط النص في الوصف ويقفل القائمة.
- اختيار وصف سابق بالظبط معناه إن المفتاح الموحّد هيطابق السابق، وده بيخلّي تحليل التكرار (صفحة Duplicates) دقيق.

- **الحل:** `textarea` اختيارية (placeholder بيقول "يمكن إكماله لاحقاً").

```tsx
                  <div className="segmented" style={{ width: 'fit-content' }}>
                    <button type="button" className={!productionEffect ? 'active' : ''}
                      onClick={() => { setProductionEffect(false); setProductionMinutes(''); }}>{tr('no')}</button>
                    <button type="button" className={productionEffect ? 'active' : ''}
                      onClick={() => {
                        setProductionEffect(true);
                        if (!productionMinutes && preview.duration !== null) setProductionMinutes(String(preview.duration));
                      }}>{tr('yes')}</button>
                  </div>
```

- **تأثير على الإنتاج (حقل شرطي):**
  - "لا" → `false` ونمسح المدة.
  - "نعم" → `true`، ولو حقل المدة فاضي بنملاه مبدئيًا **بمدة العطل كلها** (افتراض منطقي: الإنتاج وقف طول العطل)، وتقدر تعدّله.

```tsx
                {productionEffect && (
                  <div className="field">
                    <label className="field-label">{tr('prodDuration')} <span className="req">*</span></label>
                    <input type="number" min={0} className={`input num ${errors.production_effect_minutes ? 'error' : ''}`}
                      value={productionMinutes} onChange={(e) => setProductionMinutes(e.target.value)} />
                    {errors.production_effect_minutes && <span className="field-error">...</span>}
                  </div>
                )}
```

- حقل المدة **بيظهر ومطلوب بس لما "نعم"** (علامة `*`). `type="number"` و `min={0}`.

#### لوحة الملخص الفوري (سطور 592–668)

```tsx
        <aside className="card sticky-summary">
            ... {tr('duration')}: <div className="num" style={{ fontSize: 20, fontWeight: 700 }}>{durParts.primary}</div>
                {durParts.secondary && <div className="field-hint num">{durParts.secondary}</div>}
            ... التصنيف: {preview.classification ? <span className={`chip ${preview.classification === 'Major' ? 'chip-major' : 'chip-minor'}`}>{preview.classification}</span> : <span>–</span>}
            {preview.uniqueKey && ( ... {tr('uniqueKey')} <div dir="auto" style={{ wordBreak: 'break-word', ... }}>{preview.uniqueKey}</div> )}
```

- `sticky-summary` بيخلّي اللوحة ثابتة على الشاشة وانت بتنزل في الفورم (على الديسكتوب).
- **المدة** بخط كبير (دقايق) وتحتها الساعات. **التصنيف** chip ملوّن أو `–`. **المفتاح الموحّد** يظهر بس لما يتبني، و `wordBreak` عشان المفاتيح الطويلة تلف.

```tsx
            {repeatCount > 0 && (
              <div className="alert-info"><Repeat size={16} />
                <span>هذا العطل تكرر {repeatCount} مرة من قبل (يمكن الحفظ بشكل طبيعي).</span></div>
            )}
            {preview.timeInvalid && (
              <div className="alert-warning"><AlertCircle size={16} /><span>تأكد أن النهاية بعد البداية.</span></div>
            )}
```

- **تنبيه التكرار** (أزرق معلوماتي، مش خطأ): قاعدة العمل إن التكرار **مايمنعش** الحفظ أبدًا.
- **تحذير الوقت** (برتقالي) لو النهاية قبل البداية.

```tsx
              <button className="btn btn-primary" disabled={submitting} onClick={() => submit(false)}>... {tr('save')}</button>
              <button className="btn btn-secondary" disabled={submitting} onClick={() => submit(true)}>... {tr('saveAndAnother')}</button>
              <button className="btn btn-ghost" disabled={submitting} onClick={() => navigate('/breakdowns')}>{tr('cancel')}</button>
```

- الأزرار الثلاثة، كلها معطلة أثناء الحفظ. `submit(false)` = حفظ ورجوع، `submit(true)` = حفظ وتفريغ للإدخال التالي، إلغاء = رجوع بدون حفظ.

#### نافذة الإضافة السريعة (سطور 672–737)

- تظهر لما `quickModal` مش `null`. الضغط على الخلفية يقفلها، والضغط جوّا لأ (`stopPropagation`).
- العنوان حسب النوع: "إضافة معدة سريعة" أو "إضافة فني سريع".
- **الاسم** (مطلوب، `autoFocus` عشان المؤشر يقف فيه على طول).
- **المصنع** (`quickPlant`) — بخيار فاضي `—`.
- **للماكينة بس:** القسم (`quickDept`) ونوع الماكينة (`quickType`) — من غير خيار فاضي لأنهم إجباريين للماكينة.
- إلغاء → يقفل. حفظ → `handleQuickAdd`.

### ملخص منطق صفحة إضافة العطل

```mermaid
flowchart TD
  A["فتح الصفحة: تحميل 5 قوائم نشطة"] --> B["اختيار ماكينة → ملء المصنع/القسم/النوع"]
  B --> C["كتابة الأوقات والوصف"]
  C --> D["preview (فوري): المدة + التصنيف + المفتاح المطبّع"]
  C --> E["بعد 350ms: GET check-duplicate → تنبيه تكرار"]
  C --> F["بعد 200ms: GET suggestions → قائمة اقتراحات"]
  D --> G["حفظ: تحقق محلي"]
  G -- "أخطاء" --> H["عرض الأخطاء تحت الحقول"]
  G -- "سليم" --> I["POST /breakdowns (السيرفر يعيد الحساب)"]
  I -- "خطأ بحقل" --> H
  I -- "نجاح + حفظ وإضافة آخر" --> J["تفريغ حقول العطل مع إبقاء التاريخ/المصنع/الفني"]
  I -- "نجاح + حفظ" --> K["الرجوع لـ /breakdowns"]
```

---

## client/src/pages/SettingsPage.tsx

### الصفحة دي بتعمل إيه من وجهة نظر المستخدم؟

صفحة **الإعدادات** (`/settings`) فيها تابات، وبعضها للأدمن بس:

| التاب | مين يشوفه | وظيفته |
|---|---|---|
| **Calculation Rules** (قواعد الحساب) | الكل | حد التصنيف بالدقايق (افتراضي 300)، قاعدة العطل اللي مدته = الحد (Minor مطابق للإكسل أو Major)، وعدد ساعات العمل في اليوم (افتراضي 24 — بيأثر على الدقايق المتاحة والـ Availability والـ MTBF) |
| **Reference Lists** (القوائم المرجعية) | الكل | إدارة المصانع / الأقسام / أنواع الماكينات: إضافة اسم جديد، وتعطيل/إعادة تفعيل (soft delete) مع عرض عدد الماكينات والأعطال لكل عنصر |
| **Excel Import** (استيراد إكسل) | الأدمن بس | رفع ملف `.xlsx` → **فحص مسبق (Dry-run)** يعرض الأعداد والملاحظات **من غير ما يحفظ حاجة** → زرار تأكيد يعمل **Commit** فعلي |
| **User Accounts** (الحسابات والنشاط) | الأدمن بس | إنشاء حساب جديد (مهندس أو أدمن)، جدول الحسابات (عدد مرات الدخول، آخر دخول، تعطيل/تفعيل)، وسجل آخر 50 حركة (دخول، عمليات على الأعطال، استيراد) بالـ IP |
| **Password** (كلمة المرور) | الكل | تغيير كلمة المرور الخاصة بالمستخدم الحالي |

ممكن تفتح تاب معين مباشرة من الرابط، مثلًا `/settings?tab=users` (أيقونة المستخدمين في الشريط العلوي للأدمن بتفتح كده).

> الإخفاء في الواجهة للراحة بس؛ الحماية الحقيقية في السيرفر: مسارات `/import/excel` و `/auth/users` و `/auth/activity` بترجع `403 Forbidden` لأي حد مش أدمن.

### المتغيرات (State)

| المتغير | بيشيل إيه |
|---|---|
| `tab` | التاب الحالي: `'rules'` / `'lists'` / `'import'` / `'users'` / `'password'` |
| `threshold` | حد التصنيف (نص من حقل رقمي) |
| `boundary` | قاعدة الحد: `'minor'` / `'major'` |
| `hours` | ساعات العمل في اليوم (نص) |
| `savingRules` | جاري حفظ القواعد |
| `listType` | نوع القائمة المعروضة: `'plants'` / `'departments'` / `'machine-types'` (وهو نفسه اسم مسار الـ API) |
| `listRows` | صفوف القائمة (`id, name, is_active, machine_count, breakdown_count`) |
| `newName` | الاسم الجديد اللي هيتضاف للقائمة |
| `file` | ملف الإكسل المختار |
| `dryRun` | نتيجة الفحص المسبق (اسم الشيت، الأعداد، الملاحظات) |
| `importing` | جاري الفحص أو الاستيراد |
| `importDone` | أعداد ما تم استيراده فعلًا بعد الـ Commit |
| `usersList` | قائمة الحسابات |
| `activityLog` | سجل النشاط (آخر 50) |
| `newUser` | بيانات الحساب الجديد `{ username, display_name, password, role }` |
| `passForm` | فورم تغيير كلمة المرور `{ current_password, new_password }` |

### الكود بالترتيب

#### الاستيرادات (سطور 1–6)

- أيقونات: `CheckCircle2` (تأكيد)، `KeyRound` (كلمة مرور)، `Plus`، `Power` (تعطيل)، `RotateCw` (إعادة تفعيل)، `Save`، `Upload` (رفع ملف)، `Users`.
- `formatNumber` لتنسيق الأعداد.

#### الأنواع (سطور 8–50)

- `ListRow`: عنصر قائمة مرجعية + `machine_count` (كام ماكينة مربوطة بيه) + `breakdown_count` (كام عطل).
- `UserRow`: الحساب: `username`، `display_name`، `role`، `is_active`، `last_login_at`، `login_count`. (السيرفر مابيرجّعش أي بيانات كلمات مرور.)
- `ActivityRow`: سطر من جدول `audit_log`: `entity` (مثلًا `auth` أو `breakdowns`)، `entity_id`، `action` (مثلًا `login`، `create`، `remove`)، `actor_username`، `ip_address`، `user_agent`، `changed_at`.
- `DryRunResult`: نتيجة الفحص: `sheet` (اسم الشيت اللي اتقرا)، `counts` (أعداد الأعطال، المصانع، الأقسام، الأنواع، الماكينات، الفنيين، إدخالات أيام الإجازة)، `issues` (أول الملاحظات: رقم الصف، النوع، الرسالة)، `total_issues` (العدد الكلي للملاحظات).

#### المكوّن واختيار التاب من الـ URL (سطور 52–69)

```tsx
export function SettingsPage() {
  const { lang, tr, user, settings, refreshSettings, notify } = useApp();
  const [searchParams, setSearchParams] = useSearchParams();
  const isAdmin = user?.role === 'admin';
  const [tab, setTab] = useState<'rules' | 'lists' | 'import' | 'users' | 'password'>(() => {
    const qTab = searchParams.get('tab');
    if (qTab === 'users' && isAdmin) return 'users';
    if (qTab === 'import' && isAdmin) return 'import';
    if (qTab === 'lists' || qTab === 'password') return qTab;
    return 'rules';
  });
```

- من الـ context: `settings` (الإعدادات الحالية) و `refreshSettings()` (إعادة جلبها من السيرفر بعد الحفظ، عشان كل الصفحات — زي معاينة التصنيف في إضافة العطل — تستخدم القيم الجديدة).
- التاب المبدئي من `?tab=`: تابات الأدمن (`users`, `import`) تتقبل **بس لو المستخدم أدمن**؛ غير كده بنرجع لـ `rules`. ده بيمنع مهندس يكتب `?tab=import` في الرابط ويشوف التاب.
- (`setSearchParams` متعرّف بس مش مستخدم — التنقل بين التابات بالأزرار مش بيحدّث الـ URL.)

```tsx
  useEffect(() => {
    const qTab = searchParams.get('tab');
    if (qTab === 'users' && isAdmin) setTab('users');
    else if (qTab === 'import' && isAdmin) setTab('import');
    else if (qTab === 'lists' || qTab === 'password' || qTab === 'rules') setTab(qTab);
  }, [searchParams, isAdmin]);
```

- لو الـ URL اتغير والصفحة مفتوحة (مثلًا ضغطت أيقونة المستخدمين في الشريط العلوي وانت أصلًا في الإعدادات)، بنزامن التاب. وكمان لو بيانات `user` وصلت متأخر (فـ `isAdmin` اتحول `true`)، الـ effect بيتعاد ويفتح تاب الأدمن المطلوب.

#### state القواعد ومزامنتها (سطور 71–100)

```tsx
  const [threshold, setThreshold] = useState(String(settings.classification_threshold_minutes));
  const [boundary, setBoundary] = useState<'minor' | 'major'>(settings.classification_boundary_rule);
  const [hours, setHours] = useState(String(settings.hours_per_day));
  const [savingRules, setSavingRules] = useState(false);
  ...
  useEffect(() => {
    setThreshold(String(settings.classification_threshold_minutes));
    setBoundary(settings.classification_boundary_rule);
    setHours(String(settings.hours_per_day));
  }, [settings]);
```

- حقول الفورم بتبدأ بنسخة من الإعدادات الحالية (كنصوص لأن الـ inputs بتتعامل بنصوص).
- الـ effect: لو `settings` في الـ context اتحدثت (أول تحميل أو بعد `refreshSettings`)، نحدّث الحقول. ده مهم لأن ممكن الصفحة تترسم قبل ما الإعدادات توصل من السيرفر.
- باقي الـ state (سطور 77–94) متشرح في الجدول فوق. لاحظ `newUser.role` بيبدأ `'engineer'` (الأقل صلاحية افتراضيًا — اختيار آمن).

#### `loadList` و `loadUsers` (سطور 102–115)

```tsx
  const loadList = async (type = listType) => {
    const res = await api.get<{ data: ListRow[] }>(`/${type}?is_active=all`);
    setListRows(res.data);
  };
```

- `GET /plants` أو `/departments` أو `/machine-types` بـ `is_active=all` (عشان نشوف المتعطل كمان ونقدر نرجّعه). اسم النوع هو نفسه المسار، فدالة واحدة بتخدم التلاتة.
- الـ parameter الافتراضي `type = listType`، بس بنمرره صريح عشان نتفادى قيمة قديمة.

```tsx
  const loadUsers = async () => {
    if (!isAdmin) return;
    const [uRes, aRes] = await Promise.all([api.get('/auth/users'), api.get('/auth/activity')]);
    setUsersList(uRes.data);
    setActivityLog(aRes.data);
  };
```

- للأدمن بس: الحسابات + سجل النشاط بالتوازي.

#### الـ Effect: التحميل حسب التاب (سطور 117–120)

```tsx
  useEffect(() => {
    if (tab === 'lists') loadList(listType);
    if (tab === 'users' && isAdmin) loadUsers();
  }, [tab, listType, isAdmin]);
```

- **تحميل كسول (Lazy):** بنجيب بيانات التاب بس لما تفتحه — مش كل البيانات عند فتح الصفحة. وتغيير `listType` (مصانع → أقسام) بيعيد التحميل.

#### `saveRules` (سطور 122–137)

```tsx
  const saveRules = async () => {
    setSavingRules(true);
    try {
      await api.put('/settings', {
        classification_threshold_minutes: Number(threshold),
        classification_boundary_rule: boundary,
        hours_per_day: Number(hours),
      });
      await refreshSettings();
      notify('تم حفظ الإعدادات بنجاح.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save settings', 'error');
    } finally {
      setSavingRules(false);
    }
  };
```

- `PUT /settings` بالقيم بعد تحويلها لأرقام. السيرفر بيتحقق منها ويحفظها في جدول `settings`.
- بعدها `refreshSettings()` يحدّث الـ context للتطبيق كله، ورسالة نجاح.
- ولأن `put` عملية كتابة، **كاش الـ GET بيتمسح كله** — فأي صفحة تحليل تفتحها بعد كده هتتحسب بالقواعد الجديدة فورًا (من غير ما تستنى الـ 30 ثانية).
- أثر التغيير: التصنيف (Major/Minor) والـ MTTR/MTBF وغيرها بتتحسب في السيرفر وقت الطلب بالقواعد الحالية.

#### `addListItem` و `toggleListItem` (سطور 139–154)

```tsx
  const addListItem = async () => {
    if (!newName.trim()) return;
    try {
      await api.post(`/${listType}`, { name: newName.trim() });
      setNewName('');
      notify('تمت الإضافة بنجاح.');
      loadList(listType);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to add', 'error');
    }
  };
```

- `POST /plants` (أو الأقسام/الأنواع) بالاسم بعد قص المسافات. نجاح → نمسح الحقل ونعيد تحميل القائمة. فشل (مثلًا اسم موجود) → رسالة السيرفر بالأحمر.

```tsx
  const toggleListItem = async (row: ListRow) => {
    await api.post(`/${listType}/${row.id}/${row.is_active ? 'deactivate' : 'reactivate'}`);
    loadList(listType);
  };
```

- التبديل بين التعطيل والتفعيل: المسار بيتبني حسب الحالة الحالية (`/plants/3/deactivate` أو `/plants/3/reactivate`). **مفيش حذف نهائي** — العنصر المتعطل بيختفي من قوائم الإدخال الجديد بس، والتاريخ والتحليلات بتفضل سليمة.
- ملحوظة: الدالة دي مفيهاش `try/catch`، فلو السيرفر رفض، مش هتظهر رسالة للمستخدم (الخطأ هيروح للـ console بس).

#### `runDryImport` — الفحص المسبق (سطور 156–172)

```tsx
  const runDryImport = async (selectedFile: File) => {
    setFile(selectedFile);
    setImportDone(null);
    setImporting(true);
    try {
      const fd = new FormData();
      fd.append('file', selectedFile);
      fd.append('mode', 'dry_run');
      const res = await api.post<DryRunResult>('/import/excel', fd);
      setDryRun(res);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to read Excel file', 'error');
      setDryRun(null);
    } finally {
      setImporting(false);
    }
  };
```

- بيتنفذ **تلقائيًا بمجرد اختيار الملف**.
- `FormData` = طريقة رفع الملفات (multipart). `api.post` بيلاحظ إن الـ body نوعه `FormData` فـ **مابيحطش** `Content-Type: application/json` وبيسيب المتصفح يحط الـ boundary الصح (شوف `request` في `api/client.ts`).
- `mode = 'dry_run'` → السيرفر بيقرا الشيت بمكتبة `xlsx`، يحسب كام عطل/مصنع/ماكينة/فني هيتضاف، ويرصد الملاحظات (مثلًا مدة فاضية هتتسجل 0) — **من غير ما يكتب أي حاجة في قاعدة البيانات**.
- بنمسح `importDone` القديم عشان مايتلخبطش مع ملف جديد.

#### `commitImport` — الاستيراد الفعلي (سطور 174–190)

```tsx
  const commitImport = async () => {
    if (!file) return;
    setImporting(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('mode', 'commit');
      const res = await api.post<{ imported: DryRunResult['counts'] }>('/import/excel', fd);
      setImportDone(res.imported);
      setDryRun(null);
      notify('تم استيراد بيانات شيت الإكسيل بنجاح!');
    } catch (err) { notify(..., 'error'); } finally { setImporting(false); }
  };
```

- نفس الملف تاني لكن بـ `mode = 'commit'` → السيرفر يحفظ فعلًا ويرجّع `imported` (الأعداد الفعلية).
- نخفي المعاينة ونعرض رسالة النجاح بالأعداد. والكاش اتمسح (عملية كتابة)، فكل الصفحات هتشوف البيانات الجديدة.
- **ليه خطوتين؟** عشان المستخدم يتأكد من الأعداد والملاحظات قبل ما يكتب مئات السجلات في قاعدة البيانات.

#### `createUser` و `toggleUser` (سطور 192–210)

```tsx
  const createUser = async () => {
    try {
      await api.post('/auth/users', newUser);
      setNewUser({ username: '', display_name: '', password: '', role: 'engineer' });
      notify('تم إنشاء الحساب بنجاح.');
      loadUsers();
    } catch (err) { notify(..., 'error'); }
  };
```

- `POST /auth/users` بالبيانات (السيرفر يعمل hash لكلمة المرور بـ `scrypt` وملح عشوائي — مابتتخزنش كنص). نجاح → تفريغ الفورم (والدور يرجع `engineer`) وإعادة تحميل الجدول.
- **مفيش تسجيل عام (Sign-up)** في النظام؛ دي الطريقة الوحيدة لإنشاء حساب، وللأدمن بس.

```tsx
  const toggleUser = async (u: UserRow) => {
    try { await api.post(`/auth/users/${u.id}/toggle`); loadUsers(); }
    catch (err) { notify(..., 'error'); }
  };
```

- `POST /auth/users/:id/toggle` → تعطيل/تفعيل الحساب (الحساب المتعطل مايقدرش يدخل).

#### `changePassword` (سطور 212–220)

```tsx
  const changePassword = async () => {
    try {
      await api.post('/auth/change-password', passForm);
      setPassForm({ current_password: '', new_password: '' });
      notify('تم تغيير كلمة المرور بنجاح.');
    } catch (err) { notify(..., 'error'); }
  };
```

- `POST /auth/change-password` بالكلمة الحالية والجديدة. السيرفر بيتأكد إن الحالية صح وإن الجديدة 6 حروف على الأقل. نجاح → تفريغ الحقول (عشان مايفضلش أي نص حساس في الذاكرة/الشاشة).

#### الـ JSX: الهيدر وأزرار التابات (سطور 224–259)

- الوصف بيختلف للأدمن (بيذكر الاستيراد والحسابات) عن المهندس.
- أزرار التابات: كل زرار `setTab(...)` وبياخد كلاس `active` لو هو الحالي. زرارا **Excel Import** و **User Accounts** ملفوفين بـ `{isAdmin && (...)}` فمابيظهروش لغير الأدمن.

#### تاب 1: القواعد (سطور 262–304)

```tsx
              <input type="number" min={1} className="input num" value={threshold} onChange={(e) => setThreshold(e.target.value)} />
              <select className="select" value={boundary} onChange={(e) => setBoundary(e.target.value as 'minor' | 'major')}>
                <option value="minor">Minor (مطابق للإكسيل)</option>
                <option value="major">Major</option>
              </select>
              <input type="number" min={1} max={24} className="input num" value={hours} onChange={(e) => setHours(e.target.value)} />
              <button className="btn btn-primary" disabled={savingRules} onClick={saveRules}>...</button>
```

- **حد التصنيف** (≥ 1)، **قاعدة الحد** (Minor موصوفة إنها "مطابقة للإكسيل")، **ساعات اليوم** (1 إلى 24)، وزرار حفظ معطل أثناء الحفظ.

#### تاب 2: القوائم المرجعية (سطور 307–376)

```tsx
            <div className="segmented">
              <button className={listType === 'plants' ? 'active' : ''} onClick={() => setListType('plants')}>{tr('plant')}</button>
              <button ... onClick={() => setListType('departments')}>{tr('department')}</button>
              <button ... onClick={() => setListType('machine-types')}>{tr('machineType')}</button>
            </div>
              <input className="input" placeholder="اسم جديد..." value={newName} onChange={(e) => setNewName(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && addListItem()} />
              <button className="btn btn-primary btn-sm" onClick={addListItem}>... إضافة</button>
```

- مفتاح من 3 أزرار لنوع القائمة (التغيير بيعيد التحميل عن طريق الـ effect).
- حقل الاسم الجديد: الضغط على **Enter** بيضيف مباشرة (`onKeyDown`)، أو زرار "إضافة".

```tsx
                {listRows.map((row) => (
                  <tr key={row.id}>
                    <td dir="auto">{row.name}</td>
                    <td className="num-col num">{formatNumber(row.machine_count)}</td>
                    <td className="num-col num">{formatNumber(row.breakdown_count)}</td>
                    <td><span className={`chip ${row.is_active ? 'chip-success' : 'chip-neutral'}`}>{row.is_active ? tr('active') : tr('inactive')}</span></td>
                    <td><button className="icon-btn" style={{ color: row.is_active ? 'var(--danger-600)' : 'var(--success-600)' }}
                        onClick={() => toggleListItem(row)} title={row.is_active ? tr('deactivate') : tr('reactivate')}>
                        {row.is_active ? <Power size={15} /> : <RotateCw size={15} />}</button></td>
                  </tr>
                ))}
```

- لكل عنصر: الاسم، عدد الماكينات، عدد الأعطال، الحالة (chip أخضر "نشط" أو رمادي "غير نشط")، وزرار التبديل: أحمر بأيقونة Power لو نشط (تعطيل)، أخضر بأيقونة تدوير لو متعطل (إعادة تفعيل).

#### تاب 3: استيراد الإكسل (سطور 379–459) — أدمن بس

```tsx
      {tab === 'import' && isAdmin && (
```

- شرط مزدوج: التاب **و** أدمن (حماية إضافية حتى لو `tab` اتظبط بطريقة ما).

```tsx
            <label style={{ border: '2px dashed var(--border-strong)', ... cursor: 'pointer' }}>
              <Upload size={28} />
              <span>{file ? file.name : 'اضغط لاختيار ملف Excel (.xlsx)'}</span>
              <input type="file" accept=".xlsx,.xls" style={{ display: 'none' }}
                onChange={(e) => { const f = e.target.files?.[0]; if (f) runDryImport(f); }} />
            </label>
```

- منطقة رفع بإطار متقطع. الـ `<input type="file">` نفسه **مخفي**، ولأنه جوّا `<label>`، الضغط على أي مكان في المنطقة بيفتح نافذة اختيار الملف (سلوك HTML قياسي). `accept` بيفلتر ملفات الإكسل.
- بعد الاختيار: يظهر اسم الملف، ويتنفذ `runDryImport` فورًا.

```tsx
            {dryRun && (
              ... معاينة الشيت: {dryRun.sheet}
                  <div className="form-grid-3 num"> الأعطال / المصانع / الأقسام / الأنواع / الماكينات / الفنيين : الأعداد </div>
                  {dryRun.total_issues > 0 && (<div className="alert-warning">تم رصد {dryRun.total_issues} ملاحظة بسيطة في بعض الصفوف (مثل مدة فارغة سيتم استيرادها كـ 0).</div>)}
                  <button className="btn btn-primary" disabled={importing} onClick={commitImport}>تأكيد الاستيراد وحفظ البيانات</button>
            )}
```

- **كارت المعاينة:** اسم الشيت، شبكة بالأعداد الستة، تحذير بعدد الملاحظات لو موجودة، وزرار **التأكيد** (معطل أثناء العملية) اللي بيعمل `commitImport`.

```tsx
            {importDone && (<div className="alert-info">تم استيراد {importDone.breakdowns} عطل و {importDone.machines} معدة و {importDone.technicians} فني بنجاح!</div>)}
```

- رسالة النجاح النهائية بالأعداد الفعلية.

#### تاب 4: الحسابات والنشاط (سطور 462–617) — أدمن بس

**فورم إنشاء حساب (464–520):**
- 3 حقول في شبكة: اسم المستخدم (`dir="ltr"` لأنه لاتيني عادةً)، الاسم المعروض، كلمة المرور (`type="password"` فبتظهر نقط).
- كل حقل بيحدّث `newUser` بنمط **النسخ والدمج**: `setNewUser({ ...newUser, username: e.target.value })` — بننسخ الكائن كله ونغيّر حقل واحد (الـ state في React لازم يتستبدل مش يتعدل في مكانه).
- قائمة الدور: **مهندس** (كل الصلاحيات ماعدا استيراد/تصدير الإكسل وإدارة الحسابات) أو **أدمن/مطور** (كامل). وزرار "إنشاء الحساب" → `createUser`.

**جدول الحسابات (522–573):**

```tsx
                  {usersList.map((u) => (
                    <tr key={u.id}>
                      <td className="num">{u.username}</td>
                      <td>{u.display_name}</td>
                      <td><span className={`chip ${u.role === 'admin' ? 'chip-warning' : 'chip-neutral'}`}>{u.role === 'admin' ? 'مطور (كامل + Excel)' : 'مهندس (بدون رفع/تحميل Excel)'}</span></td>
                      <td className="num-col num">{formatNumber(u.login_count)}</td>
                      <td className="num field-hint">{u.last_login_at ? String(u.last_login_at).replace('T', ' ').slice(0, 16) : '–'}</td>
                      <td><span className={`chip ${u.is_active ? 'chip-success' : 'chip-neutral'}`}>...</span></td>
                      <td>{u.id !== user?.id && (<button className="icon-btn" onClick={() => toggleUser(u)} ...>...</button>)}</td>
                    </tr>
                  ))}
```

- الدور كـ chip (الأدمن بلون مميز)، عدد مرات الدخول، آخر دخول (بنفس تحويل ISO لـ `YYYY-MM-DD HH:MM`)، الحالة.
- **زرار التعطيل مايظهرش في صف المستخدم نفسه** (`u.id !== user?.id`) — عشان الأدمن مايقفلش حسابه بالغلط ويتقفل برّه النظام.

**سجل النشاط (575–615):**

```tsx
                  {activityLog.length === 0 ? (
                    <tr><td colSpan={5} ...>{tr('noData')}</td></tr>
                  ) : (
                    activityLog.map((a) => (
                      <tr key={a.id}>
                        <td className="num field-hint">{String(a.changed_at).replace('T', ' ').slice(0, 19)}</td>
                        <td className="num">{a.actor_username || '–'}</td>
                        <td><span className={`chip ${a.action === 'login' ? 'chip-success' : 'chip-neutral'}`}>{a.action}</span></td>
                        <td className="num">{a.entity}{a.entity_id ? ` #${a.entity_id}` : ''}</td>
                        <td className="num field-hint">{a.ip_address || '–'}</td>
                      </tr>
                    ))
                  )}
```

- آخر 50 حركة: الوقت بالثواني (أول 19 حرف)، المستخدم، الإجراء (عمليات الدخول بلون أخضر)، الكيان ورقمه (مثلًا `breakdowns #120`)، والـ IP. لو فاضي → صف واحد "لا توجد بيانات" على عرض الجدول (`colSpan={5}`).

#### تاب 5: كلمة المرور (سطور 620–651)

- حقلين `type="password"` و `dir="ltr"`: الكلمة الحالية، والجديدة (مكتوب إنها 6 حروف على الأقل). كل حقل بيحدّث `passForm` بنفس نمط النسخ والدمج. زرار "تحديث كلمة المرور" → `changePassword`.
- التاب ده متاح **للكل** (أدمن ومهندس)، وكل واحد بيغيّر كلمته هو بس.

### ملخص منطق صفحة الإعدادات

```mermaid
flowchart TD
  A["فتح /settings?tab=..."] --> B{"تاب أدمن والمستخدم مش أدمن؟"}
  B -- "أيوه" --> C["رجوع لتاب rules"]
  B -- "لأ" --> D["فتح التاب المطلوب"]
  D --> E["rules: PUT /settings ثم refreshSettings"]
  D --> F["lists: GET /type?is_active=all + POST إضافة + deactivate/reactivate"]
  D --> G["import: اختيار ملف → POST dry_run → معاينة → POST commit"]
  D --> H["users: GET users + activity، POST إنشاء/toggle"]
  D --> I["password: POST change-password"]
  E --> J["أي كتابة تمسح كاش الـ GET (30ث)"]
  F --> J
  G --> J
  H --> J
```

---

## خلاصة عامة للصفحات الكبيرة

| النمط المتكرر | فين بيظهر | ليه |
|---|---|---|
| قراءة/كتابة الفلاتر في الـ URL (`useSearchParams`) | Analysis, Breakdowns, Settings | الرابط قابل للمشاركة، والـ Refresh مايضيعش الاختيارات، والـ drill-down بين الصفحات |
| علم `cancelled` في الـ effects | Analysis, Compare | منع الرد القديم يكتب فوق الجديد |
| `Promise.all` | كل الصفحات | إرسال الطلبات المستقلة في نفس الوقت = أسرع |
| Debounce بـ `setTimeout` + `clearTimeout` | Breakdowns (200ms)، Add (350ms للتكرار، 200ms للاقتراحات) | تقليل الطلبات أثناء الكتابة |
| `useMemo` للحسابات المحلية | Analysis, Compare, Add | الفلترة/المعاينة بدون طلب سيرفر وبدون إعادة حساب زيادة |
| `yearsReady` | Analysis | تحميل الصفحة مرة واحدة بالسنة الافتراضية الصح |
| كاش GET لمدة 30 ثانية يتمسح مع أي كتابة | كل الصفحات (عن طريق `api/client.ts`) | تنقل فوري بين الصفحات بدون بيانات قديمة بعد التعديل |
| Soft delete (إزالة/تعطيل بدل حذف) | Breakdowns, Settings Lists, Users | الحفاظ على التاريخ وسلامة التحليلات |
| الإخفاء حسب الدور في الواجهة + الحماية في السيرفر | Analysis (Export), Settings (Import/Users) | تجربة استخدام نظيفة + أمان حقيقي (403 من السيرفر) |
| `dir="ltr"` على الرسوم و `dir="auto"` على الأسماء | Analysis, Compare, Breakdowns | الرسوم ماتتقلبش في العربي، والأسماء العربي/الإنجليزي تتعرض صح |
| جدول على الديسكتوب + كروت على الموبايل | Analysis, Compare, Breakdowns | تصميم متجاوب (Responsive) |

