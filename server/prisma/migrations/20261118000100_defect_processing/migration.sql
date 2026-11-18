ALTER TABLE `defects`
  DROP FOREIGN KEY `defects_iteration_id_fkey`,
  DROP FOREIGN KEY `defects_related_task_id_fkey`,
  DROP FOREIGN KEY `defects_requirement_id_fkey`;

ALTER TABLE `defects`
  DROP INDEX `idx_defects_iteration_status`,
  DROP COLUMN `iteration_id`,
  DROP COLUMN `iteration_code_snapshot`,
  DROP COLUMN `iteration_name_snapshot`,
  DROP COLUMN `related_task_id`,
  ADD CONSTRAINT `defects_requirement_id_fkey`
    FOREIGN KEY (`requirement_id`) REFERENCES `requirements` (`id`)
    ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE `defect_status_histories`
  ADD COLUMN `action` VARCHAR(24) NOT NULL DEFAULT 'transition',
  ADD COLUMN `evidence` JSON NULL;

DELETE FROM `idempotency_keys`
WHERE `scope` IN ('defect.create', 'defect.transition', 'defect.ci-callback');
