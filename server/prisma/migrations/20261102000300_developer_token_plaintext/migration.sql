-- The token owner can read the value again; token_hash remains the lookup key.
ALTER TABLE `personal_access_tokens` ADD COLUMN `token_value` VARCHAR(64) NULL;
