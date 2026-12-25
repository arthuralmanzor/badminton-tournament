-- What someone who watches types to keep score. Null until a phone that keeps score sets it.
ALTER TABLE tournaments ADD COLUMN pass TEXT;
-- Tries at the passcode, counted from this time in milliseconds since 1970.
ALTER TABLE tournaments ADD COLUMN tries INTEGER NOT NULL DEFAULT 0;
ALTER TABLE tournaments ADD COLUMN tries_from INTEGER NOT NULL DEFAULT 0;
