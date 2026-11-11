ALTER TABLE `requirement_ai_conversations`
  ADD COLUMN `current_draft_json` JSON NULL,
  ADD COLUMN `draft_version` INT UNSIGNED NOT NULL DEFAULT 0;

ALTER TABLE `requirement_ai_messages`
  ADD COLUMN `intent` VARCHAR(16) NOT NULL DEFAULT 'discussion',
  ADD COLUMN `payload_json` JSON NULL;
