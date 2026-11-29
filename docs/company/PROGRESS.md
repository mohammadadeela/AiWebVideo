# التقدّم — Linklest

آخر تحديث: 29 نوفمبر 2026.

## ✅ جاهز للنشر — شغّل deploy.sh وشوف الموقع

**نقطة النشر الأولى (المرحلة 2): Linklest الجديد.**

1. **الكومِت المتوقّع:** `9a7ae62`
2. **الأوامر:**
   ```
   ssh root@SERVER
   cd /var/www/aiwebvideo && ./deploy.sh
   ```
   (`SERVER` = عنوان سيرفر Hostinger عندك.)
3. **التأكد:**
   - افتح `https://aiwebvideo.com/api/health` لازم تشوف `"product":"Linklest"` و `"commit":"9a7ae62"`.
     (السكربت نفسه يكتب في الآخر `Running commit 9a7ae62`.)
   - افتح الموقع في نافذة خاصة (Incognito): لازم تشوف صفحة واحدة زي ChatGPT، الشعار الجديد، "Paste a link. Get a video."،
     وأربع أفكار روابط تحت الصندوق. جرّب: الصق رابط منتج واكتب "make a TikTok ad".
4. **إذا توقّف `deploy.sh` بخطأ:** انسخ آخر 30 سطر وابعتهم لي.

**شيء جديد يفحصه السكربت:** `GEMINI_API_KEY` لازم يكون موجود في `/var/www/aiwebvideo/.env.local`
(كان مطلوب أصلاً حتى يشتغل الـ AI؛ الآن السكربت يتوقف ويخبرك بدل ما الموقع يشتغل بدون ذكاء).

**نسخة احتياطية:** قبل أي تغيير حفظنا الموقع القديم كاملاً في الفرع `backup/pre-linklest-20261129` (الكومِت `98ae91b`).
للرجوع له في أي وقت: `DEPLOY_REF=backup/pre-linklest-20261129 ./deploy.sh`

## ما الجديد في هذا النشر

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
