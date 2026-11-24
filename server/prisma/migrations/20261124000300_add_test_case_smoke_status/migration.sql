ALTER TABLE `test_cases`
  ADD COLUMN `smoke_status` VARCHAR(16) NOT NULL DEFAULT 'pending',
  ADD COLUMN `smoke_note` TEXT NULL;
