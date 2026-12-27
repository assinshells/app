-- ID повідомлень, на які посилається повідомлення (клік по часу в чаті).
ALTER TABLE messages ADD COLUMN IF NOT EXISTS ref_ids BIGINT[] NOT NULL DEFAULT '{}';
