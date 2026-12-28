DROP TABLE IF EXISTS office_tasks;
DROP TABLE IF EXISTS calls;
DROP TABLE IF EXISTS estimates;
DROP TABLE IF EXISTS customers;

CREATE TABLE customers (
  id INTEGER PRIMARY KEY,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  time_zone TEXT NOT NULL DEFAULT 'America/Denver',
  do_not_call INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE estimates (
  id TEXT PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  job TEXT NOT NULL,
  includes TEXT NOT NULL,
  not_included TEXT NOT NULL DEFAULT '',
  total_cents INTEGER NOT NULL,
  sent_on TEXT NOT NULL,
  valid_until TEXT NOT NULL,
  -- open, accepted, declined, with_office, no_reply, stopped
  status TEXT NOT NULL DEFAULT 'open',
  attempts INTEGER NOT NULL DEFAULT 0,
  next_call_on TEXT
);

-- One row per call. The call id is the key, so saving twice cannot count twice.
CREATE TABLE calls (
  call_id TEXT PRIMARY KEY,
  estimate_id TEXT NOT NULL REFERENCES estimates(id),
  outcome TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  saved_by TEXT NOT NULL,          -- agent, or safety_net when the call ended without a result
  ended_because TEXT,
  seconds INTEGER,
  transcript TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE office_tasks (
  id INTEGER PRIMARY KEY,
  estimate_id TEXT NOT NULL REFERENCES estimates(id),
  call_id TEXT NOT NULL,
  what TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  done INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  UNIQUE (call_id, what)
);
