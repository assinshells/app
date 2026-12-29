-- Фільтр мату й токсичності: бот-смотрящий, словники та налаштування кімнат.
ALTER TABLE users ADD COLUMN IF NOT EXISTS bot_key TEXT UNIQUE;

-- room = '' — для всього сервера
CREATE TABLE IF NOT EXISTS mod_words (
    room TEXT NOT NULL DEFAULT '',
    word TEXT NOT NULL,
    category TEXT NOT NULL,
    allow BOOLEAN NOT NULL DEFAULT FALSE,
    PRIMARY KEY (room, word)
);

CREATE TABLE IF NOT EXISTS mod_room_rules (
    room TEXT NOT NULL,
    category TEXT NOT NULL,
    enabled BOOLEAN NOT NULL,
    PRIMARY KEY (room, category)
);
