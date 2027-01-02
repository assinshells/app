-- М'яке видалення: рядок лишається для розбору, клієнтам текст не віддається.
ALTER TABLE messages ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ, ADD COLUMN IF NOT EXISTS deleted_by INTEGER;
ALTER TABLE private_messages ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ, ADD COLUMN IF NOT EXISTS deleted_by INTEGER;

CREATE TABLE IF NOT EXISTS reports (
    id              BIGSERIAL PRIMARY KEY,
    reporter_id     INTEGER REFERENCES users(id) ON DELETE SET NULL,
    target_type     VARCHAR(8) NOT NULL CHECK (target_type IN ('message','dm','photo','profile')),
    target_id       BIGINT NOT NULL,
    target_user_id  INTEGER REFERENCES users(id) ON DELETE SET NULL,
    reason          VARCHAR(8) NOT NULL CHECK (reason IN ('spam','abuse','sexual','minor','other')),
    comment         VARCHAR(500) NOT NULL DEFAULT '',
    -- Копія на момент скарги: доказ переживає видалення та чистку картинок.
    snapshot_text   TEXT NOT NULL DEFAULT '',
    snapshot_mime   VARCHAR(32),
    snapshot_image  BYTEA,
    status          VARCHAR(9) NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved','dismissed')),
    resolved_by     INTEGER REFERENCES users(id) ON DELETE SET NULL,
    resolved_at     TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS reports_open_unique ON reports (reporter_id, target_type, target_id) WHERE status = 'open';
CREATE INDEX IF NOT EXISTS reports_queue ON reports (status, id DESC);

CREATE TABLE IF NOT EXISTS mod_actions (
    id              BIGSERIAL PRIMARY KEY,
    actor_id        INTEGER REFERENCES users(id) ON DELETE SET NULL,
    action          VARCHAR(32) NOT NULL,
    target_user_id  INTEGER REFERENCES users(id) ON DELETE SET NULL,
    details         JSONB NOT NULL DEFAULT '{}',
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
