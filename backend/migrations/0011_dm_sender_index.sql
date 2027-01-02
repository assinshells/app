-- migrate:no-transaction
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_private_messages_sender_peer
    ON private_messages (sender_id, recipient_id, id DESC);
