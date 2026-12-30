-- Ключ унікальності нікнейма (modules/auth/domain/loginPolicy.js). Заповнюється
-- застосунком: у наявних акаунтів-двійників лишається NULL, вхід їм не ламається.
ALTER TABLE users ADD COLUMN IF NOT EXISTS login_key TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_login_key ON users (login_key) WHERE login_key IS NOT NULL;
