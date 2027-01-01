-- Видалення приватних чатів. cleared_id: повідомлення з id <= нього цей
-- користувач більше не бачить. empty_since: співрозмовник стер історію
-- (видалив і заблокував), а порожній чат має лишитися в списку.
CREATE TABLE IF NOT EXISTS private_chat_state (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    peer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    cleared_id BIGINT NOT NULL DEFAULT 0,
    empty_since TIMESTAMPTZ,
    PRIMARY KEY (user_id, peer_id)
);
