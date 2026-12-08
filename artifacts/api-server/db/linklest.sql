-- Linklest AI core: chats, messages, AI usage metering, the visible-credit ledger, guest allowances and
-- passwordless email codes. Additive only: no existing table, column or row is dropped or rewritten, so every
-- account, balance, subscription, payment, project and file stays exactly as it was. Safe to run on every deploy.

-- Visible credits = credits_balance * 50 - credit_units_pending (×5 until Nov 2026; src/linklest/credit-scale.ts moves
-- stored visible amounts once, at the first start of the new code). Small actions (a chat message is 10 credits) are
-- charged in visible units without changing the integer internal balance that the rest of the billing system
-- (jobs, PayPal grants, refunds, clawback triggers) is built on. 0 <= pending < 50 at all times.
ALTER TABLE users ADD COLUMN IF NOT EXISTS credit_units_pending SMALLINT NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS display_name TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS locale TEXT;
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_credit_units_pending_range;
DO $$ BEGIN
  ALTER TABLE users ADD CONSTRAINT users_credit_units_pending_range_50 CHECK (credit_units_pending >= 0 AND credit_units_pending < 50);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS chats (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        UUID REFERENCES users(id) ON DELETE CASCADE,
  guest_id       TEXT,
  title          TEXT NOT NULL DEFAULT '',
  pinned         BOOLEAN NOT NULL DEFAULT FALSE,
  thumbnail_url  TEXT,
  share_id       TEXT UNIQUE,
  summary        TEXT,
  brand_kit      JSONB,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at     TIMESTAMPTZ,
  CONSTRAINT chats_owner CHECK (user_id IS NOT NULL OR guest_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS chats_user_updated_idx ON chats(user_id, updated_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS chats_guest_idx ON chats(guest_id) WHERE user_id IS NULL;

CREATE TABLE IF NOT EXISTS chat_messages (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id          UUID NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
  role             TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  text             TEXT NOT NULL DEFAULT '',
  thinking         TEXT NOT NULL DEFAULT '',
  thinking_ms      INTEGER,
  cards            JSONB NOT NULL DEFAULT '[]'::jsonb,
  attachments      JSONB NOT NULL DEFAULT '[]'::jsonb,
  -- The Gemini contents this turn added (model turns with thought signatures, function calls and responses),
  -- replayed verbatim so a multi-step conversation keeps its context.
  history          JSONB,
  mode             TEXT,
  model            TEXT,
  credits_charged  INTEGER NOT NULL DEFAULT 0,
  status           TEXT NOT NULL DEFAULT 'done',
  feedback         SMALLINT,
  feedback_reason  TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS chat_messages_chat_idx ON chat_messages(chat_id, created_at);

-- Real provider usage per action (tokens incl. thinking, cost, latency) next to what the user was charged.
CREATE TABLE IF NOT EXISTS ai_usage (
  id               BIGSERIAL PRIMARY KEY,
  user_id          UUID REFERENCES users(id) ON DELETE SET NULL,
  guest_id         TEXT,
  chat_id          UUID REFERENCES chats(id) ON DELETE SET NULL,
  message_id       UUID,
  action           TEXT NOT NULL,
  model            TEXT NOT NULL,
  input_tokens     INTEGER NOT NULL DEFAULT 0,
  output_tokens    INTEGER NOT NULL DEFAULT 0,
  thinking_tokens  INTEGER NOT NULL DEFAULT 0,
  cost_usd         NUMERIC(12, 6) NOT NULL DEFAULT 0,
  credits_charged  INTEGER NOT NULL DEFAULT 0,
  latency_ms       INTEGER,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ai_usage_created_idx ON ai_usage(created_at DESC);
CREATE INDEX IF NOT EXISTS ai_usage_user_idx ON ai_usage(user_id, created_at DESC);

-- Append-only ledger of visible-credit movements made by the AI core. (kind, ref) is unique, so retrying a
-- charge or a refund for the same message can never apply twice.
CREATE TABLE IF NOT EXISTS credit_ledger (
  id             BIGSERIAL PRIMARY KEY,
  user_id        UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  units          INTEGER NOT NULL,
  kind           TEXT NOT NULL,
  ref            TEXT,
  balance_after  INTEGER,
  note           TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS credit_ledger_kind_ref_idx ON credit_ledger(kind, ref) WHERE ref IS NOT NULL;
CREATE INDEX IF NOT EXISTS credit_ledger_user_idx ON credit_ledger(user_id, created_at DESC);

-- Free use before sign-up, counted per signed guest cookie and per network address (hashed), per day.
CREATE TABLE IF NOT EXISTS guest_usage (
  guest_key   TEXT NOT NULL,
  day         DATE NOT NULL,
  messages    INTEGER NOT NULL DEFAULT 0,
  link_reads  INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (guest_key, day)
);

-- Passwordless sign-in: one hashed 6-digit code per email at a time.
CREATE TABLE IF NOT EXISTS email_login_codes (
  email       TEXT PRIMARY KEY,
  code_hash   TEXT NOT NULL,
  expires_at  TIMESTAMPTZ NOT NULL,
  attempts    INTEGER NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Invite friends: every account gets a short code; a new account that arrived with one is linked to the inviter.
ALTER TABLE users ADD COLUMN IF NOT EXISTS referral_code TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS users_referral_code_idx ON users(referral_code) WHERE referral_code IS NOT NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS referred_by UUID REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS referred_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS users_referred_by_idx ON users(referred_by) WHERE referred_by IS NOT NULL;

INSERT INTO system_settings (key, value) VALUES
  ('linklest_pricing', '{}'::jsonb),
  ('ai_models', '{}'::jsonb),
  ('feature_flags', '{}'::jsonb)
ON CONFLICT (key) DO NOTHING;
UPDATE system_settings SET value = jsonb_set(value, '{heading}', '"Made with Linklest"'::jsonb)
WHERE key = 'marketing' AND value->>'heading' IN ('Made with Linkreel', 'Made with AiWebVideo');

-- Projects (Nov 2026): a folder of chats with shared instructions (brand, audience, rules) the AI follows in every
-- chat inside it. Deleting a project keeps its chats (they just leave the project).
CREATE TABLE IF NOT EXISTS projects (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name          TEXT NOT NULL,
  instructions  TEXT NOT NULL DEFAULT '',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS projects_user_idx ON projects(user_id, updated_at DESC);
ALTER TABLE chats ADD COLUMN IF NOT EXISTS project_id UUID REFERENCES projects(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS chats_project_idx ON chats(project_id, updated_at DESC);

-- Connectors people ask for (one row per person and connector): tells the owner which integration to build next.
CREATE TABLE IF NOT EXISTS connector_requests (
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  connector   TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, connector)
);

-- Real visitors (Nov 2026): one row per visitor per day, from the page itself (not from chat use), bots excluded.
-- The visitor id is a random first-party cookie; no address, no third party, no advertising.
CREATE TABLE IF NOT EXISTS site_visits (
  day         DATE NOT NULL,
  visitor     TEXT NOT NULL,
  first_path  TEXT,
  referrer    TEXT,
  source      TEXT,
  device      TEXT,
  country     TEXT,
  is_new      BOOLEAN NOT NULL DEFAULT FALSE,
  pageviews   INTEGER NOT NULL DEFAULT 1,
  first_seen  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (day, visitor)
);
CREATE INDEX IF NOT EXISTS site_visits_day_idx ON site_visits(day);

-- How each visitor found the site, what they came for and how far they got (Dec 2026). One row per visitor cookie.
-- The first touch (channel .. country) is written once; later visits only move last_*. The same row learns the
-- guest, the account, the first message and the first result, so sign-ups and revenue can be grouped by channel.
-- No click id value and no query string is stored. Rows without an account are removed after 13 months.
CREATE TABLE IF NOT EXISTS visitor_profiles (
  visitor       TEXT PRIMARY KEY,
  first_seen    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  channel       TEXT NOT NULL DEFAULT 'direct',
  source        TEXT,
  referrer      TEXT,
  landing       TEXT,
  utm_source    TEXT,
  utm_medium    TEXT,
  utm_campaign  TEXT,
  utm_term      TEXT,
  utm_content   TEXT,
  click_id      TEXT,
  search_query  TEXT,
  language      TEXT,
  device        TEXT,
  country       TEXT,
  last_channel  TEXT,
  last_source   TEXT,
  last_landing  TEXT,
  guest_id      TEXT,
  user_id       UUID REFERENCES users(id) ON DELETE SET NULL,
  first_prompt  TEXT,
  first_tool    TEXT,
  intent        TEXT,
  messaged_at   TIMESTAMPTZ,
  read_link_at  TIMESTAMPTZ,
  planned_at    TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS visitor_profiles_last_seen_idx ON visitor_profiles(last_seen DESC);
CREATE INDEX IF NOT EXISTS visitor_profiles_user_idx ON visitor_profiles(user_id) WHERE user_id IS NOT NULL;
-- Visitors counted before this table existed: their earliest visit becomes their first touch. The server names
-- the channel on its next start (lib/acquisition.ts, maintainVisitorProfiles).
INSERT INTO visitor_profiles (visitor, first_seen, last_seen, channel, referrer, landing, utm_source, device, country)
SELECT DISTINCT ON (v.visitor) v.visitor, v.first_seen, m.last_seen, 'unclassified', v.referrer, v.first_path, v.source, v.device, v.country
  FROM site_visits v
  JOIN (SELECT visitor, MAX(last_seen) AS last_seen FROM site_visits GROUP BY visitor) m ON m.visitor = v.visitor
 ORDER BY v.visitor, v.day ASC
ON CONFLICT (visitor) DO NOTHING;

-- Connected apps (Nov 2026): one row per person and app. Secrets (tokens, keys, webhook addresses) are encrypted with
-- AES-256-GCM before they are stored and are never sent to the browser.
CREATE TABLE IF NOT EXISTS connections (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider    TEXT NOT NULL,
  label       TEXT NOT NULL DEFAULT '',
  settings    JSONB NOT NULL DEFAULT '{}'::jsonb,
  secret      TEXT,
  status      TEXT NOT NULL DEFAULT 'connected',
  last_error  TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, provider)
);

-- Websites and apps built in the chat (Nov 2026). Text files live in each version; photos the build made or the
-- person attached are stored under the site id in media storage and listed in `assets` (path in the site → file).
CREATE TABLE IF NOT EXISTS sites (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id            UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  chat_id            UUID REFERENCES chats(id) ON DELETE SET NULL,
  kind               TEXT NOT NULL DEFAULT 'website',
  title              TEXT NOT NULL DEFAULT '',
  current_version    INTEGER NOT NULL DEFAULT 0,
  published_slug     TEXT UNIQUE,
  published_version  INTEGER,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS sites_user_idx ON sites (user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS sites_chat_idx ON sites (chat_id);

CREATE TABLE IF NOT EXISTS site_versions (
  site_id     UUID NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  version     INTEGER NOT NULL,
  files       JSONB NOT NULL DEFAULT '{}'::jsonb,
  assets      JSONB NOT NULL DEFAULT '{}'::jsonb,
  request     TEXT NOT NULL DEFAULT '',
  notes       TEXT NOT NULL DEFAULT '',
  model       TEXT,
  cost_usd    NUMERIC(10,4) NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (site_id, version)
);

-- Memory: lasting facts each person told the assistant (their brand, shop, audience, the formats they like), so the
-- next chat starts where the last one ended. One row per note, always read and written by the account's own id.
CREATE TABLE IF NOT EXISTS user_memories (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  note        TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS user_memories_user ON user_memories (user_id, created_at DESC);
ALTER TABLE users ADD COLUMN IF NOT EXISTS memory_enabled BOOLEAN NOT NULL DEFAULT TRUE;

-- Code a person gave for a video of their site (a public GitHub link or a zip): only the chosen, cleaned text that
-- the script writer needs, never the files themselves. Always read with the account's own id; removed after 14 days.
CREATE TABLE IF NOT EXISTS code_reads (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  source      TEXT NOT NULL,
  name        TEXT NOT NULL,
  files       INTEGER NOT NULL DEFAULT 0,
  digest      TEXT NOT NULL,
  paths       JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS code_reads_user ON code_reads (user_id, created_at DESC);
