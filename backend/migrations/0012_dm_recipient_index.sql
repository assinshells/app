-- migrate:no-transaction
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_private_messages_recipient_peer
    ON private_messages (recipient_id, sender_id, id DESC);
