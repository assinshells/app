-- Модерацію видалено (буде реалізована заново). УВАГА: незворотно видаляє
-- бани, обмеження, призначення модераторів і журнал модерації.
DROP TABLE IF EXISTS bans, room_confinements, moderator_rooms, moderation_log;
UPDATE users SET role = 'user' WHERE role = 'moderator';
ALTER TABLE users DROP COLUMN IF EXISTS can_review_photos;
