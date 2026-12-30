-- Пошук кімнати картинки при перевірці доступу (GET /api/images/:id).
CREATE INDEX IF NOT EXISTS idx_messages_image_id ON messages (image_id) WHERE image_id IS NOT NULL;
