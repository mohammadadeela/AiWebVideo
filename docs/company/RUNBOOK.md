# Runbook — what to do when something breaks

Commands run on the VPS from `/var/www/aiwebvideo` (see DEPLOY_AR.md for how to log in). Arabic summary under each.

## The site is down

1. `pm2 status` — is `aiwebvideo-web` online? If not: `pm2 restart aiwebvideo-web`.
2. `pm2 logs aiwebvideo-web --lines 100` — read the last error.
3. `curl -s http://127.0.0.1:3001/api/health` — answers locally? If yes and the public site does not, Nginx or SSL:
   `sudo nginx -t && sudo systemctl status nginx`, `sudo certbot renew --dry-run`.
4. Disk full? `df -h /` — clear old logs `pm2 flush`, old backups in `/var/backups/aiwebvideo`.
5. Started after a deploy? Roll back: `DEPLOY_REF=<last good commit> ./deploy.sh`.

> **بالعربي:** تأكد أن البرنامج شغّال (`pm2 status`)، أعد تشغيله، اقرأ آخر خطأ، وإذا بدأت المشكلة بعد تحديث ارجع للنسخة
> السابقة بأمر `DEPLOY_REF`.

## Productions are failing

1. Admin → Productions: filter by failed, read the error on the newest ones.
2. Common causes: Gemini/Veo key expired or out of quota (`429`, `RESOURCE_EXHAUSTED` in logs) → check the Google AI
   Studio / Cloud console billing; Playwright browser missing after a system update → re-run `./deploy.sh` (it
   reinstalls Chromium); FFmpeg missing → `sudo apt-get install -y ffmpeg`.
3. Customers are not charged for failed work: reserved credits are refunded automatically. Nothing to do for them.
4. To stop new productions while fixing: Admin → System → maintenance mode on.

> **بالعربي:** افتح لوحة الإدارة → الإنتاجات، اقرأ سبب الفشل. غالباً مفتاح Google انتهى رصيده. الزبون لا يخسر رصيده لأن
> الاسترجاع تلقائي. يمكنك إيقاف الإنتاج مؤقتاً من وضع الصيانة.

## Payments are not arriving / credits not added after paying

1. Admin → Reports → payments: is the payment there with status `paid`?
2. `pm2 logs aiwebvideo-web | grep -i paypal` — webhook errors?
3. In the PayPal developer dashboard → Webhooks → event history: were events delivered (HTTP 200)? Re-send a failed
   one from there; processing is idempotent, so a re-send never adds credits twice.
4. Check `.env.local`: `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`, `PAYPAL_ENV=live` (the webhook is registered by the server itself on start).
5. As a last resort, add the credits by hand: Admin → Users → the customer → credits (the change is logged).

> **بالعربي:** تأكد من الدفعة في تقارير الإدارة، ثم من سجل الـ Webhooks في PayPal وأعد إرسال الحدث الفاشل (آمن، لا يضاعف
> الرصيد). وإذا لزم أضف الرصيد يدوياً من لوحة المستخدمين.

## Provider costs spike

1. Admin → Overview / Reports: cost per day and per user.
2. One account producing a lot? Admin → Users → suspend while you check.
3. Turn off the free assistant without a deploy: set `ASSISTANT_ENABLED=false` in `.env.local`, then
   `pm2 reload aiwebvideo-web --update-env`.
4. Lower `maxConcurrentJobs` in Admin → System.

> **بالعربي:** راجع التكلفة اليومية في التقارير، أوقف أي حساب مشبوه، ويمكنك إيقاف المساعد المجاني بسطر واحد في ملف الإعدادات.

## Someone reports a security problem

Do not discuss it publicly. Confirm receipt, reproduce, fix on a branch, deploy, then reply. If a key may have leaked,
rotate it first (Google, PayPal, SMTP, `SESSION_SECRET` — rotating the session secret signs everyone out).
