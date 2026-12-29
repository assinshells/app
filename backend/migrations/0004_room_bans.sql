-- until — кінець 10-хвилинного заслання; permanent — кімната закрита до зняття.
CREATE TABLE IF NOT EXISTS room_bans (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    room TEXT NOT NULL,
    until TIMESTAMPTZ NOT NULL,
    permanent BOOLEAN NOT NULL DEFAULT FALSE,
    issued_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    PRIMARY KEY (user_id, room)
);
