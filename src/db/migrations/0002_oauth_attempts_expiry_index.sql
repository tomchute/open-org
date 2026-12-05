-- Review A-7: the purge of expired sign-in attempts ran a full scan of the table on every sign-in start.
CREATE INDEX oauth_attempts_expires ON oauth_attempts (expires_at);
