# رفع الموقع على Hostinger — خطوة بخطوة (بدون برمجة)

السيرفر عندك من نوع **VPS** (KVM) على Hostinger. الموقع كله برنامج واحد يعمل على المنفذ 3001، وNginx يستقبل الزوار ويمرّرهم
له، وPM2 يُبقيه شغالاً. الملف الإنجليزي الكامل للإعداد الأول هو `README-DEPLOY.md` في جذر المشروع؛ هنا الشرح بالعربي
لما تحتاجه كل يوم.

> كل أمر في صندوق رمادي: انسخه كما هو، والصقه في نافذة الأوامر (Terminal) بعد الدخول للسيرفر، ثم اضغط Enter.

## 1. الدخول للسيرفر

من hPanel في Hostinger → VPS → **Browser terminal**، أو من جهازك:

```bash
ssh root@عنوان-السيرفر
```

## 2. تحديث الموقع لآخر نسخة (الأمر الذي ستستعمله دائماً)

```bash
cd /var/www/aiwebvideo
./deploy.sh
```

ماذا يفعل هذا الأمر، بالترتيب:
1. يتأكد أنه يتصل بمستودع GitHub الصحيح.
2. يجلب آخر نسخة من الفرع `main`.
3. يحفظ ملف الأسرار `.env.local` ويعيده بعد التحديث (لا يُمسح أبداً).
4. يتأكد أن قاعدة البيانات هي قاعدة هذا الموقع وليست قاعدة موقع آخر.
5. يثبّت المكتبات، ثم يحدّث قاعدة البيانات (إضافات فقط، لا يحذف بياناتك).
6. يبني الموقع، ثم يعيد تشغيله بدون إيقاف طويل.
7. يفحص `/api/health`؛ إذا ظهرت في النهاية رسالة **healthy** فالتحديث نجح.

## 3. الرجوع لنسخة سابقة إذا حدثت مشكلة

```bash
cd /var/www/aiwebvideo
DEPLOY_REF=backup/pre-overhaul-20261129 ./deploy.sh
```

هذا يرجع الموقع لحالته **قبل** تحديث نوفمبر 2026 بالكامل. وللرجوع لأي نسخة أخرى، ضع رقم النسخة (commit) من صفحة
GitHub مكان اسم الفرع: `DEPLOY_REF=abc1234 ./deploy.sh`. للعودة للأحدث بعدها: `./deploy.sh` فقط.

## 4. التأكد أن الموقع يعمل

```bash
curl -s https://aiwebvideo.com/api/health
pm2 status
pm2 logs aiwebvideo-web --lines 50
```

- الأول يجب أن يرجع `"status":"ok"`.
- الثاني يجب أن يُظهر `aiwebvideo-web` بحالة **online**.
- الثالث يعرض آخر 50 سطراً من السجل إذا أردت معرفة سبب خطأ.

## 5. جدار الحماية (مرة واحدة، 5 دقائق) — قرار رقم 11

يمنع استعمال "لصق الرابط" للوصول إلى شبكة السيرفر الداخلية. أولاً اعرف عناوين الـ DNS والبوابة عندك:

```bash
grep nameserver /etc/resolv.conf
ip route | grep default
```

إذا كان أي عنوان منها يبدأ بـ `10.` أو `172.16` إلى `172.31` أو `192.168.`، **لا تطبّق** السطر الخاص بذلك النطاق وأرسل لنا
النتيجة. غير ذلك طبّق:

```bash
sudo iptables -I OUTPUT -d 169.254.0.0/16 -j REJECT
sudo iptables -I OUTPUT -d 10.0.0.0/8 -j REJECT
sudo iptables -I OUTPUT -d 172.16.0.0/12 -j REJECT
sudo iptables -I OUTPUT -d 192.168.0.0/16 -j REJECT
sudo iptables -I OUTPUT -d 100.64.0.0/10 -j REJECT
sudo apt-get install -y iptables-persistent
sudo netfilter-persistent save
```

قاعدة البيانات على نفس السيرفر (127.0.0.1) **لا تتأثر**. للتراجع عن أي سطر: نفس السطر مع `-D` بدل `-I`.

## 6. نقل الموقع إلى دومين جديد (بعد قرار رقم 1)

1. في Hostinger → Domains → DNS للدومين الجديد: سجل `A` يشير لعنوان السيرفر، وآخر لـ `www`.
2. على السيرفر، شهادة SSL للدومين الجديد:
   ```bash
   sudo certbot --nginx -d الدومين-الجديد.com -d www.الدومين-الجديد.com
   ```
3. في ملف `.env.local` غيّر: `NEXT_PUBLIC_APP_URL=https://الدومين-الجديد.com`
4. في المشروع غيّر `siteUrl` في `artifacts/api-server/src/lib/brand.ts` (أو اطلب منا ذلك) وارفع التحديث بـ `./deploy.sh`.
5. اجعل الدومين القديم يحوّل كل صفحة لنفس الصفحة في الجديد. في إعداد Nginx للدومين القديم:
   ```nginx
   server {
     listen 443 ssl;
     server_name aiwebvideo.com www.aiwebvideo.com;
     # (أسطر شهادة SSL القديمة تبقى كما هي)
     return 301 https://الدومين-الجديد.com$request_uri;
   }
   ```
   ثم: `sudo nginx -t && sudo systemctl reload nginx`
6. في Google Search Console أضف الدومين الجديد واستعمل أداة **Change of address**.

## 7. النسخ الاحتياطي لقاعدة البيانات (يومياً)

```bash
sudo mkdir -p /var/backups/aiwebvideo
( crontab -l 2>/dev/null; echo '30 2 * * * sudo -u postgres pg_dump aiwebvideo | gzip > /var/backups/aiwebvideo/db-$(date +\%F).sql.gz && find /var/backups/aiwebvideo -name "db-*.sql.gz" -mtime +14 -delete' ) | crontab -
```

يحفظ نسخة كل ليلة الساعة 2:30 ويحتفظ بآخر 14 يوماً. **للاسترجاع** (فقط عند الضرورة، ويمسح البيانات الحالية):

```bash
gunzip -c /var/backups/aiwebvideo/db-2026-12-01.sql.gz | sudo -u postgres psql aiwebvideo
```

ويُفضَّل نسخ مجلد النسخ إلى مكان آخر (مثلاً Google Drive) مرة في الأسبوع.

## 8. مراقبة مجانية (يُنصح بها)

- **UptimeRobot** (مجاني): راقب `https://aiwebvideo.com/api/health` كل 5 دقائق؛ يرسل لك بريداً إذا توقف الموقع.
- **Sentry** (خطة مجانية): لمعرفة الأخطاء قبل أن يشتكي الزبائن. نضيفه عندما تنشئ الحساب.

ماذا تفعل إذا توقف شيء؟ راجع `RUNBOOK.md`.
