-- Очищення старих вкладень чату: байти стираються, запис і повідомлення лишаються.
ALTER TABLE chat_images ADD COLUMN IF NOT EXISTS purged_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_chat_images_retention ON chat_images (created_at) WHERE purged_at IS NULL;
