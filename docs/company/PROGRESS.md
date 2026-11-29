# التقدّم — Linklest

آخر تحديث: 29 نوفمبر 2026.

## ✅ جاهز للنشر — شغّل deploy.sh وشوف الموقع

**نقطة النشر الثانية (المرحلة 4، الجزء الأول): الروابط، الفلوس، العروض، لوحة القيادة.**

1. **الكومِت المتوقّع:** `c81b3af`
2. **الأوامر:**
   ```
   ssh root@SERVER
   cd /var/www/aiwebvideo && ./deploy.sh
   ```
   (`SERVER` = عنوان سيرفر Hostinger عندك.)
3. **التأكد:**
   - افتح `https://aiwebvideo.com/api/health` لازم تشوف `"product":"Linklest"` و `"commit":"c81b3af"`.
     (السكربت نفسه يكتب في الآخر `Running commit c81b3af`.)
   - افتح `https://aiwebvideo.com/admin` بحساب الأدمن: لوحة القيادة الجديدة (الإيرادات، تكلفة Gemini، الهامش، الأسعار).
   - افتح الموقع في نافذة خاصة (Incognito): لازم تشوف صفحة واحدة زي ChatGPT، الشعار الجديد، "Paste a link. Get a video."،
     وأربع أفكار روابط تحت الصندوق. جرّب: الصق رابط منتج واكتب "make a TikTok ad".
4. **إذا توقّف `deploy.sh` بخطأ:** انسخ آخر 30 سطر وابعتهم لي.

**شيء جديد يفحصه السكربت:** `GEMINI_API_KEY` لازم يكون موجود في `/var/www/aiwebvideo/.env.local`
(كان مطلوب أصلاً حتى يشتغل الـ AI؛ الآن السكربت يتوقف ويخبرك بدل ما الموقع يشتغل بدون ذكاء).

**نسخة احتياطية:** قبل أي تغيير حفظنا الموقع القديم كاملاً في الفرع `backup/pre-linklest-20261129` (الكومِت `98ae91b`).
للرجوع له في أي وقت: `DEPLOY_REF=backup/pre-linklest-20261129 ./deploy.sh`

## الجديد في النشر الثاني

- **أفكار الروابط واضحة:** أول ما تلصق رابط: صورة الصفحة واسمها + **سعر الرسالة قبل الإرسال** + ٣–٤ أفكار تناسب نوع الصفحة
  (منتج: إعلان تيك توك، مراجعة زبون، ريلز…؛ عقار: جولة؛ مطعم: ريلز المنيو…). أفضل فكرة ملوّنة وتنبعت بضغطة.
  الصفحة الأولى فيها ٤ بطاقات أفكار (شو تلصق ← شو بتاخذ). والـ AI يحكي بأي موضوع ويقترح فكرة رابط لما تناسب.
- **ما في خسارة:** قراءة الرابط لها سعر (١ رصيد) ولا تدخل بالمجاني؛ كل رسالة لها سقف تكلفة (ما تصرف أكثر من ٦٠٪ من ثمنها)؛
  المحادثات الطويلة ما تغلى؛ زر "أنشئ الفيديو" ما يشتغل مرتين حتى لو انضغط مرتين.
- **الدفع:** السعر المكتوب = اللي بيدفعه الزبون في PayPal (شامل الرسوم). صلّحنا خطأ كان ممكن يخلي اشتراك PayPal ينسحب بدون رصيد
  (شوف `DECISIONS_FOR_OWNER.md` §4). صفحة **الفوترة**: الخطة، المدفوعات، وإلغاء صادق بخطوة واحدة.
- **بطاقة "رصيدك ما بكفي":** تقول كم ناقصك وتقترح أصغر باقة بتكفي بضغطة واحدة، وبعد الدفع بترجع لنفس المحادثة مع "أهلاً بك في Pro".
- **العروض:** +٥٠٪ رصيد على أول شراء (بدل العداد التنازلي القديم)، و**ادعُ صديقك**: ٥٠ رصيد لكل واحد بعد أول شراء للصديق.
  الاسترداد يسحب الهدايا تلقائياً. وكل فيديو تشاركه يحمل رابط الدعوة.
- **لوحة القيادة `/admin`:** الإيرادات، تكلفة Gemini، الهامش لكل عملية (الأحمر = أقل من ٧٠٪)، رحلة المستخدم، تعديل الأسعار
  والعروض والنماذج وزر إيقاف الذكاء — بدون نشر. الدليل بالعربي: `ADMIN_GUIDE_AR.md`.

## ما الجديد في النشر الأول

- **الاسم والشعار:** Linklest في كل مكان (الأيقونة، التبويب، صورة المشاركة، الإيميلات). لا يوجد "AiWebVideo" ولا "Linkreel" أمام الناس.
- **صفحة واحدة مثل ChatGPT/Claude:** قائمة المحادثات على اليسار (اليوم، أمس، آخر 7 أيام…)، بحث، تثبيت، إعادة تسمية،
  مشاركة، حذف. الصندوق في الوسط: إرفاق صور/PDF، مايك، اختيار النموذج (Linklest Fast / Linklest Pro مع سعر كل رسالة)، إرسال/إيقاف.
- **الـ AI يفكر أمامك:** "Thinking…" مع حركة الشعار، ثم "Thought for 6 s" وتقدر تفتحها. خطوات حيّة ("Reading allbirds.com")،
  والجواب يُكتب حرفاً حرفاً.
- **الرابط ← فيديو داخل المحادثة:** بطاقة الرابط (صورة، سعر) ← أفكار Hooks ← سكربت ← ستوريبورد تقدر تعدّل مشاهده ← زر
  **Create · N credits** ← شريط تقدّم ← الفيديو للتحميل والمشاركة. الـ AI لا يقدر يصرف رصيد لحاله أبداً؛ الصرف بضغطتك فقط.
- **الزائر بدون حساب:** يحكي مع الـ AI ويحلّل رابطين مجاناً، ثم بطاقة "سجّل مجاناً". التسجيل نافذة (Google أو كود على الإيميل)،
  والمحادثة تكمل بعد التسجيل بدون ما يضيع شيء.
- **الرصيد:** كل رسالة لها سعر ثابت؛ إذا فشلت الرسالة يرجع الرصيد تلقائياً؛ لا خصم مرتين لنفس الرسالة. أرصدة المستخدمين
  القدامى كما هي تماماً (الترحيل يعدّهم قبل وبعد ويتوقف إن اختلف رقم).
- **عربي/إنجليزي** (من الإعدادات) مع اتجاه RTL، ووضع فاتح/داكن.
- **الصفحات القديمة** (`/pricing`، `/dashboard`، `/studio`…) تحوّل تلقائياً (301) للصفحة الجديدة، فلا يضيع ترتيب جوجل.
- **الفيديو والصوت:** على نماذج Gemini الحالية (Omni Flash للفيديو، 3.8 Flash TTS للصوت). Veo القديم توقف عند جوجل في أكتوبر.

## الحالة بالإنجليزية (للمطورين)

| Phase | Status |
| --- | --- |
| 0 — urgent model fixes, audit | Done (`aa8ded4`): Omni video, Flash TTS, one model config; `AUDIT.md` |
| 1 — design | Done: logo, icons, tokens, one-page layout (`UX_SPEC.md`) |
| 2 — new face | **Done, on `main` (`9a7ae62`), CI green (typecheck + 440 tests + build)** |
| 3 — link engine | Mostly done: link → hooks → script → storyboard → confirm → render → download/share. Left: edit by chat on a finished video, edit-my-message branches, continue after a cut stream |
| 4 — tools, pricing, offers | **In progress.** Done: link ideas front and centre, link price on the chip, spending cap per message, history compaction, one-start storyboards, first-purchase +50% (timer removed), invite friends, honest PayPal totals, subscription-payment fix, welcome moment. Next: billing modal (history, cancel), annual plan (owner §4), image/voice/room tools, watermark loop with the free video (owner §8) |
| 5 — hardening | Planned: admin cockpit (models, prices, margins, alerts), CSP, DNS pinning, E2E, Lighthouse, evals |
| 6 — review rounds | Planned |

CI workflow: every change goes to `ci/linklest`; `main` only moves when that exact commit is green (see `DECISION_LOG.md`).
