CREATE TABLE tournaments (
  code TEXT PRIMARY KEY,
  -- Goes up by one with every save.
  rev INTEGER NOT NULL,
  -- The tournament as the phones save it, in JSON.
  doc TEXT NOT NULL,
  -- Both in milliseconds since 1970.
  created INTEGER NOT NULL,
  updated INTEGER NOT NULL
) WITHOUT ROWID;
