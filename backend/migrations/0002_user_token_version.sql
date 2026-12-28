-- Версія сесій: зростає при зміні пароля й відкликає всі видані токени.
ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 0;
