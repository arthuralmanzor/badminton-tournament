-- A second code for each tournament, which can read it and never change it.
ALTER TABLE tournaments ADD COLUMN watch TEXT;
UPDATE tournaments SET watch = upper(hex(randomblob(4)));
CREATE UNIQUE INDEX tournaments_watch ON tournaments (watch);
