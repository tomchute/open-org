-- Open Org Phase 1 core schema. Every external ID is TEXT; timestamps are ISO-8601 UTC text.
-- Never edit this file after it has merged: add an additive file in your own number block.

CREATE TABLE settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE people (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  google_id       TEXT UNIQUE,
  google_sub      TEXT UNIQUE,
  email           TEXT NOT NULL COLLATE NOCASE,
  display_name    TEXT NOT NULL,
  role            TEXT NOT NULL DEFAULT 'team' CHECK (role IN ('admin', 'board', 'team')),
  active          INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  inactive_reason TEXT,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL,
  deactivated_at  TEXT
);

CREATE UNIQUE INDEX people_active_email ON people (email) WHERE active = 1;

CREATE TRIGGER people_google_id_immutable
BEFORE UPDATE OF google_id ON people
FOR EACH ROW
WHEN OLD.google_id IS NOT NULL AND NEW.google_id IS NOT OLD.google_id
BEGIN
  SELECT RAISE(ABORT, 'people.google_id is immutable once set');
END;

CREATE TABLE linked_accounts (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  person_id   INTEGER NOT NULL REFERENCES people (id) ON DELETE CASCADE,
  tool        TEXT NOT NULL CHECK (tool GLOB '[a-z]*' AND length(tool) <= 32),
  username    TEXT NOT NULL,
  external_id TEXT NOT NULL,
  verified    INTEGER NOT NULL DEFAULT 0 CHECK (verified IN (0, 1)),
  source      TEXT NOT NULL CHECK (source IN ('self', 'admin')),
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  UNIQUE (tool, external_id),
  UNIQUE (person_id, tool)
);

CREATE TABLE sessions (
  id_hash      TEXT PRIMARY KEY,
  person_id    INTEGER NOT NULL REFERENCES people (id) ON DELETE CASCADE,
  csrf_token   TEXT NOT NULL,
  created_at   TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  expires_at   TEXT NOT NULL
);

CREATE TABLE oauth_attempts (
  state         TEXT PRIMARY KEY,
  purpose       TEXT NOT NULL CHECK (purpose IN ('google', 'discord')),
  person_id     INTEGER REFERENCES people (id) ON DELETE CASCADE,
  nonce         TEXT,
  code_verifier TEXT,
  created_at    TEXT NOT NULL,
  expires_at    TEXT NOT NULL
);

CREATE TABLE control_links (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  kind       TEXT NOT NULL CHECK (kind IN ('drive', 'calendar', 'discord', 'document', 'other')),
  label      TEXT NOT NULL,
  url        TEXT NOT NULL,
  source     TEXT NOT NULL DEFAULT 'admin' CHECK (source IN ('admin', 'system')),
  created_by INTEGER REFERENCES people (id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE job_runs (
  job             TEXT PRIMARY KEY,
  last_attempt_at TEXT,
  last_success_at TEXT,
  last_status     TEXT,
  last_message    TEXT
);

CREATE TABLE status_checks (
  kind       TEXT PRIMARY KEY,
  state      TEXT NOT NULL CHECK (state IN ('connected', 'not_set_up', 'problem')),
  reason     TEXT,
  checked_at TEXT NOT NULL
);

CREATE TABLE activity_log (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  at         TEXT NOT NULL,
  actor_id   INTEGER REFERENCES people (id) ON DELETE SET NULL,
  subject_id INTEGER REFERENCES people (id) ON DELETE SET NULL,
  kind       TEXT NOT NULL,
  detail     TEXT NOT NULL DEFAULT '{}'
);

CREATE INDEX activity_log_subject ON activity_log (subject_id, id);
