DROP TABLE `iteration_close_snapshots`;

DELETE ref FROM `attachment_references` ref
INNER JOIN `iterations` iteration
  ON iteration.id = ref.document_id AND iteration.tenant_id = ref.tenant_id
  AND iteration.project_id = ref.project_id
WHERE ref.document_type = 'iteration' AND iteration.status IN ('planned', 'active', 'completed');

DELETE event FROM `iteration_scope_events` event
INNER JOIN `iterations` iteration
  ON iteration.id = event.iteration_id AND iteration.tenant_id = event.tenant_id
WHERE iteration.status IN ('planned', 'active', 'completed');

UPDATE `requirements` requirement
INNER JOIN `iterations` iteration ON iteration.id = requirement.iteration_id
SET requirement.iteration_id = NULL, requirement.version = requirement.version + 1
WHERE iteration.status IN ('planned', 'active', 'completed');

UPDATE `tasks` task
INNER JOIN `iterations` iteration ON iteration.id = task.iteration_id
SET task.iteration_id = NULL, task.version = task.version + 1
WHERE iteration.status IN ('planned', 'active', 'completed');

DELETE FROM `iterations` WHERE `status` IN ('planned', 'active', 'completed');

ALTER TABLE `iterations` ALTER COLUMN `status` SET DEFAULT 'not_started';
ALTER TABLE `requirements` DROP COLUMN `has_close_snapshot`;
ALTER TABLE `tasks` DROP COLUMN `has_close_snapshot`;

CREATE TABLE `iteration_status_histories` (
  `id` CHAR(36) NOT NULL,
  `iteration_id` CHAR(36) NOT NULL,
  `version` INT UNSIGNED NOT NULL,
  `from_status` VARCHAR(20) NOT NULL,
  `to_status` VARCHAR(20) NOT NULL,
  `actor_id` CHAR(36) NOT NULL,
  `reason_md` MEDIUMTEXT NULL,
  `risks` JSON NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_iteration_status_history_version` (`iteration_id`, `version`),
  CONSTRAINT `iteration_status_histories_iteration_id_fkey` FOREIGN KEY (`iteration_id`)
    REFERENCES `iterations` (`id`) ON DELETE CASCADE ON UPDATE RESTRICT,
  CONSTRAINT `iteration_status_histories_actor_id_fkey` FOREIGN KEY (`actor_id`)
    REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

DELETE FROM `idempotency_keys`
WHERE `scope` IN ('iteration.create', 'iteration.start', 'iteration.reopen', 'iteration.close', 'iteration.delete')
  OR JSON_CONTAINS_PATH(`response_json`, 'one', '$.hasCloseSnapshot', '$.currentExecution.closeSeq') = 1;
