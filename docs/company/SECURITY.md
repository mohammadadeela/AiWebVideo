# Security

## Reporting a vulnerability

Email the support inbox in `artifacts/api-server/src/lib/brand.ts` (`supportEmail`) with the subject
"Security", what you found and how to reproduce it. Do not test against other people's accounts or data. We
answer within 3 working days and credit reporters who want it. There is no paid bounty yet.

## Controls in place (with where they live)

| Area | Control | Code |
| --- | --- | --- |
| Sessions | Revocable HttpOnly, Secure, SameSite cookie; `session_version` bumps sign everyone out of an account | `lib/auth.ts` |
| CSRF | Cookie-authenticated writes must come from the configured origin | `app.ts` |
| Sign-in abuse | Per-IP and per-account limits on login, sign-up codes, resends, resets, password change; codes expire and lock after failed attempts | `routes/user.ts` |
| Passwords | bcrypt, password history, change notifications | `routes/user.ts`, `lib/password-security.ts` |
| Fetching user links (SSRF) | http/https only; ports 80/443/8080/8443; every DNS answer must be public unicast (allowlist); every redirect hop re-checked; ≤ 5 hops; time and size caps; headless browser requests intercepted and checked one by one | `lib/ssrf.ts`, `lib/external-reference.ts`, `lib/rendered-page.ts` |
| Prompt injection | Page content reaches the model only inside a labelled DATA block after markup and instruction-like phrases are stripped; the assistant can only propose a plan, never spend credits or call tools; paid work needs the person's click and a server-side credit reservation | `lib/page-facts.ts`, `lib/assistant.ts`, `routes/jobs.ts` |
| Ownership (IDOR) | Every job, asset, project and export query is scoped to `req.user.id`; private files need a signed, expiring URL | `routes/jobs.ts`, `routes/studio*.ts`, `lib/asset-access.ts` |
| Money | Credits reserved under a row lock before paid work; idempotent grants; webhook signature verification and event de-duplication; refund/reversal clawback in a database trigger | `lib/queries-base.ts`, `lib/billing.ts`, `routes/paypal.ts` |
| Admin | Separate `is_admin` role checked on the server for the whole admin router; every admin change written to `admin_audit_log`; admin pages `noindex` and disallowed in robots | `routes/admin.ts`, `lib/seo.ts` |
| Uploads | Type and size limits, rate limits, images re-encoded for variants, files stored privately | `routes/uploads.ts`, `lib/media-variants.ts` |
| Headers | `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, COOP, HSTS in production, CSP `frame-ancestors 'none'; base-uri 'self'; object-src 'none'`, `Cache-Control: no-store` on every API answer | `app.ts` |
| Secrets | Only in `.env.local` on the server; `.env.example` documents every variable with placeholders; repository scanned for key patterns (none found) | `.env.example` |
| Markdown / HTML | The interface renders text, not HTML, from users and models; server-rendered SEO copy is escaped | `lib/seo.ts` |

## Known gaps, in order

1. **DNS rebinding.** The address is checked, then resolved again by the HTTP client. Close it at the network layer
   on the VPS (DEPLOY_AR.md, "firewall"): drop outbound traffic from the app user to private and metadata ranges.
2. **Full Content-Security-Policy.** Needs a browser pass over sign-in (Firebase, Google), checkout (PayPal SDK and
   card fields), maps and video embeds to build the script/style/frame allowlist. Start in Report-Only.
3. **Rate limits in memory.** Correct with one PM2 process. Move to PostgreSQL or Redis before running two.
4. **Admin two-factor.** Admin accounts rely on the password or Google sign-in. Require Google sign-in with 2-step
   verification for admin emails, or add TOTP.
5. **Free-credit farming.** Verified email is required; disposable-email blocking and device signals are not.
6. **Content moderation of outputs.** The video and image providers apply their own safety filters; the site has no
   second check or report button on results yet. The acceptable-use page gives a reporting address.

See THREAT_MODEL.md for who would attack what, and how each control answers it.
