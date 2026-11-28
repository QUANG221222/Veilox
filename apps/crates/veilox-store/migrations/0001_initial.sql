CREATE TABLE settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  revision INTEGER NOT NULL CHECK (revision BETWEEN 1 AND 4294967295),
  email_action TEXT NOT NULL CHECK (email_action IN ('redact', 'block')),
  history_generation INTEGER NOT NULL CHECK (history_generation >= 0),
  database_id BLOB NOT NULL CHECK (length(database_id) = 16)
) STRICT;

INSERT INTO settings VALUES (1, 1, 'redact', 0, randomblob(16));

CREATE TABLE history (
  id INTEGER PRIMARY KEY,
  timestamp_seconds INTEGER NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('desktop', 'chrome')),
  action TEXT NOT NULL CHECK (action IN ('allow', 'redact', 'block')),
  finding_count INTEGER NOT NULL CHECK (finding_count >= 0),
  policy_revision INTEGER NOT NULL CHECK (policy_revision BETWEEN 1 AND 4294967295)
) STRICT;
