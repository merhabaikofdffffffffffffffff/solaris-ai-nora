ALTER TABLE users ADD COLUMN username TEXT;

WITH ranked AS (
  SELECT id,
    lower(substr(email, 1, instr(email, '@') - 1)) AS base,
    ROW_NUMBER() OVER (
      PARTITION BY lower(substr(email, 1, instr(email, '@') - 1))
      ORDER BY created_at, id
    ) - 1 AS duplicate_index
  FROM users
  WHERE username IS NULL
)
UPDATE users
SET username = (
  SELECT CASE
    WHEN duplicate_index = 0 THEN substr(base, 1, 30)
    ELSE substr(base, 1, 28) || '_' || duplicate_index
  END
  FROM ranked
  WHERE ranked.id = users.id
)
WHERE username IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS users_username_idx ON users(username);
