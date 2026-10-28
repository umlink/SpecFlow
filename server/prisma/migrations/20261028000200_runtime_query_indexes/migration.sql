-- Active request/attempt expiry recovery must not scan settled history.
CREATE INDEX `idx_ai_req_recovery` ON `ai_requests` (`status`, `deadline_at`);
CREATE INDEX `idx_ai_attempt_recovery` ON `ai_attempts` (`status`, `started_at`);
