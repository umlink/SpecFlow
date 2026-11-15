ALTER TABLE `attachments` ADD COLUMN `prototype_bundle_json` JSON NULL;
ALTER TABLE `requirement_preview_tickets` ADD COLUMN `preview_token_hash` CHAR(64) NULL, ADD UNIQUE INDEX `uq_preview_session_token` (`preview_token_hash`);
