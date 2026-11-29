/**
 * Screenshots of the built site at phone and desktop widths, printed into the CI log as base64 JPEG so a reviewer
 * who cannot run a browser can still look at every changed screen. Serves artifacts/aiwebvideo/dist/public with a
 * stub API (visitor, empty gallery). No live service is contacted.
 * Run after a build: node browser-checks/screens.cjs [/route ...]
 */
const fs = require("fs"), http = require("http"), path = require("path");
const { chromium } = require("playwright");

const ROOT = path.resolve(__dirname, "../../aiwebvideo/dist/public");
const ROUTES = process.argv.slice(2).length ? process.argv.slice(2) : ["/", "/pricing", "/refund-policy", "/no-such-page"];
const WIDTHS = [[390, 844], [1440, 900]];
const types = { ".js": "text/javascript", ".html": "text/html", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".woff2": "font/woff2", ".json": "application/json", ".webmanifest": "application/manifest+json" };
const SIGNED_IN = process.env.SIGNED_IN === "1";
const now = new Date().toISOString();
const ME = { id: "u1", email: "owner@example.com", plan: "free", creditsBalance: 125, isAdmin: false, accountStatus: "active", authProvider: "email", supportsPasswordChange: true };
const STUBS = {
  "/api/marketing": { heading: "Made with", description: "", videos: { showcase: [], examples: [] } },
  "/api/assistant/status": { enabled: true },
  "/api/health": { status: "ok" },
  ...(SIGNED_IN ? {
    "/api/auth/me": ME,
    "/api/user/me": ME,
    "/api/user/jobs": { jobs: [
      { id: "11111111-1111-4111-8111-111111111111", title: "Air Runner ad · mystore.com", status: "done", progress: 100, updatedAt: now, createdAt: now, pinned: false, sourceUrl: "https://mystore.com/p/air", mode: "video" },
      { id: "22222222-2222-4222-8222-222222222222", title: "Cafe opening promo", status: "rendering", progress: 46, updatedAt: now, createdAt: now, pinned: false, sourceUrl: "https://cafe.example", mode: "video" },
    ] },
    "/api/user/usage": { balance: 125, thisMonth: { creditsUsed: 40, productions: 2 }, recent: [] },
    "/api/growth/welcome": { active: false, starterCredits: 25, discountPercent: 20, balanceDisplay: 125 },
  } : {}),
};

const server = http.createServer((req, res) => {
  const pathname = new URL(req.url, "http://localhost").pathname;
  if (pathname.startsWith("/api/")) {
    const body = STUBS[pathname];
    res.writeHead(body ? 200 : pathname === "/api/user/me" ? 401 : 404, { "content-type": "application/json" });
    return res.end(JSON.stringify(body ?? { error: "stub", code: "STUB" }));
  }
  let file = path.join(ROOT, pathname);
  if (!file.startsWith(ROOT + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(ROOT, "index.html");
  res.writeHead(200, { "content-type": types[path.extname(file)] ?? "application/octet-stream" });
  fs.createReadStream(file).pipe(res);
});

(async () => {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  let problems = 0;
  for (const route of ROUTES) {
    for (const [width, height] of WIDTHS) {
      const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
      const errors = [];
      page.on("pageerror", (error) => errors.push(String(error).slice(0, 300)));
      await page.goto(`${base}${route}`, { waitUntil: "networkidle" }).catch((error) => errors.push(String(error)));
      await page.waitForTimeout(1500);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      const shot = await page.screenshot({ type: "jpeg", quality: 55 });
      const name = `${(route.replace(/\//g, "_") || "_home").replace(/^_/, "") || "home"}${SIGNED_IN ? "_in" : ""}_${width}`;
      console.log(`=====SCREEN ${name} overflow=${overflow} errors=${errors.length}=====`);
      for (const error of errors) console.log(`PAGE ERROR ${name}: ${error}`);
      const data = shot.toString("base64");
      for (let i = 0; i < data.length; i += 8000) console.log(`B64 ${name} ${data.slice(i, i + 8000)}`);
      console.log(`=====END ${name}=====`);
      if (overflow > 0 || errors.length) problems += 1;
      await page.close();
    }
  }
  await browser.close();
  server.close();
  console.log(problems ? `${problems} screen(s) with overflow or page errors` : "all screens clean");
})().catch((error) => { console.error(error); process.exit(1); });
