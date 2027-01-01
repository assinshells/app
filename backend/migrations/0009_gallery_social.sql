-- Коментарі, лайки/дизлайки та позначки прочитаного для фотогалереї.
CREATE TABLE IF NOT EXISTS user_gallery_comments (
    id BIGSERIAL PRIMARY KEY,
    photo_id BIGINT NOT NULL REFERENCES user_gallery_photos(id) ON DELETE CASCADE,
    author_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    parent_id BIGINT REFERENCES user_gallery_comments(id) ON DELETE CASCADE,
    body VARCHAR(500) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_gallery_comments_photo ON user_gallery_comments(photo_id, id);
CREATE INDEX IF NOT EXISTS idx_gallery_comments_author ON user_gallery_comments(author_id, photo_id);

CREATE TABLE IF NOT EXISTS user_gallery_reactions (
    photo_id BIGINT NOT NULL REFERENCES user_gallery_photos(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    value SMALLINT NOT NULL CHECK (value IN (-1, 1)),
    PRIMARY KEY (photo_id, user_id)
);

CREATE TABLE IF NOT EXISTS user_gallery_comment_reads (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    photo_id BIGINT NOT NULL REFERENCES user_gallery_photos(id) ON DELETE CASCADE,
    last_read_id BIGINT NOT NULL,
    PRIMARY KEY (user_id, photo_id)
);
