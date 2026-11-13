-- Replace the manually-confirmed testing baseline with immutable requirement
-- source snapshots. Existing snapshot IDs remain valid for historical links.
ALTER TABLE `requirements` DROP FOREIGN KEY `requirements_current_test_basis_fkey`;
ALTER TABLE `test_basis_snapshots` DROP FOREIGN KEY `test_basis_snapshots_parent_basis_fkey`;
ALTER TABLE `test_basis_snapshots` DROP FOREIGN KEY `test_basis_snapshots_request_id_fkey`;
ALTER TABLE `test_basis_snapshots` DROP FOREIGN KEY `test_basis_snapshots_tenant_id_fkey`;
ALTER TABLE `test_basis_snapshots` DROP FOREIGN KEY `test_basis_snapshots_project_id_fkey`;
ALTER TABLE `test_basis_snapshots` DROP FOREIGN KEY `test_basis_snapshots_requirement_id_fkey`;
ALTER TABLE `test_basis_snapshots` DROP FOREIGN KEY `test_basis_snapshots_actor_id_fkey`;
ALTER TABLE `test_cases` DROP FOREIGN KEY `test_cases_origin_basis_fkey`;
ALTER TABLE `test_cases` DROP FOREIGN KEY `test_cases_reviewed_basis_fkey`;

ALTER TABLE `requirements`
  DROP INDEX `uk_requirements_current_test_basis`,
  CHANGE COLUMN `current_test_basis_id` `current_source_snapshot_id` CHAR(36) NULL,
  DROP COLUMN `testing_revision`,
  DROP COLUMN `testing_source_revision`,
  ADD COLUMN `content_change_revision` INT UNSIGNED NOT NULL DEFAULT 0,
  ADD COLUMN `last_test_generation_snapshot_id` CHAR(36) NULL,
  ADD UNIQUE INDEX `uk_requirements_current_source_snapshot` (`current_source_snapshot_id`);

RENAME TABLE `test_basis_snapshots` TO `requirement_source_snapshots`;
ALTER TABLE `requirement_source_snapshots`
  CHANGE COLUMN `parent_basis_id` `parent_source_snapshot_id` CHAR(36) NULL,
  CHANGE COLUMN `basis_hash` `content_hash` CHAR(64) NOT NULL,
  DROP COLUMN `coverage_issues_json`,
  DROP INDEX `uk_test_basis_seq`,
  DROP INDEX `idx_test_basis_requirement`,
  ADD UNIQUE INDEX `uk_requirement_source_snapshot_seq` (`requirement_id`, `seq`),
  ADD INDEX `idx_requirement_source_snapshot_requirement` (`tenant_id`, `project_id`, `requirement_id`, `created_at`, `id`);

-- The legacy raw basis remains accessible as historical source information. A
-- later content write captures the complete current source manifest.
UPDATE `requirement_source_snapshots`
SET `snapshot_json` = JSON_OBJECT(
  'schemaVersion', 1,
  'contentChangeRevision', 0,
  'legacyBasis', `snapshot_json`
);

ALTER TABLE `test_cases`
  CHANGE COLUMN `origin_basis_id` `source_snapshot_id` CHAR(36) NULL,
  DROP COLUMN `reviewed_basis_id`;

ALTER TABLE `requirement_source_snapshots`
  ADD CONSTRAINT `requirement_source_snapshots_tenant_id_fkey`
    FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`)
    ON DELETE RESTRICT ON UPDATE RESTRICT,
  ADD CONSTRAINT `requirement_source_snapshots_project_id_fkey`
    FOREIGN KEY (`project_id`) REFERENCES `projects` (`id`)
    ON DELETE RESTRICT ON UPDATE RESTRICT,
  ADD CONSTRAINT `requirement_source_snapshots_requirement_id_fkey`
    FOREIGN KEY (`requirement_id`) REFERENCES `requirements` (`id`)
    ON DELETE RESTRICT ON UPDATE RESTRICT,
  ADD CONSTRAINT `requirement_source_snapshots_actor_id_fkey`
    FOREIGN KEY (`actor_id`) REFERENCES `users` (`id`)
    ON DELETE RESTRICT ON UPDATE RESTRICT,
  ADD CONSTRAINT `requirement_source_snapshots_parent_fkey`
    FOREIGN KEY (`parent_source_snapshot_id`) REFERENCES `requirement_source_snapshots` (`id`)
    ON DELETE RESTRICT ON UPDATE RESTRICT,
  ADD CONSTRAINT `requirement_source_snapshots_request_id_fkey`
    FOREIGN KEY (`request_id`) REFERENCES `ai_requests` (`id`)
    ON DELETE SET NULL ON UPDATE RESTRICT;

ALTER TABLE `requirements`
  ADD CONSTRAINT `requirements_current_source_snapshot_fkey`
    FOREIGN KEY (`current_source_snapshot_id`) REFERENCES `requirement_source_snapshots` (`id`)
    ON DELETE SET NULL ON UPDATE RESTRICT,
  ADD CONSTRAINT `requirements_last_test_generation_snapshot_fkey`
    FOREIGN KEY (`last_test_generation_snapshot_id`) REFERENCES `requirement_source_snapshots` (`id`)
    ON DELETE SET NULL ON UPDATE RESTRICT;

ALTER TABLE `test_cases`
  ADD CONSTRAINT `test_cases_source_snapshot_fkey`
    FOREIGN KEY (`source_snapshot_id`) REFERENCES `requirement_source_snapshots` (`id`)
    ON DELETE SET NULL ON UPDATE RESTRICT;

-- Internal snapshot document types exceed the former 20-character limit.
ALTER TABLE `attachment_references` MODIFY COLUMN `document_type` VARCHAR(32) NOT NULL;

-- Existing requirements without a former baseline receive a revision-zero
-- manifest. It is deliberately silent: only subsequent effective edits notify.
INSERT INTO `requirement_source_snapshots` (
  `id`,`tenant_id`,`project_id`,`requirement_id`,`seq`,`parent_source_snapshot_id`,
  `content_hash`,`snapshot_json`,`origin`,`actor_id`,`request_id`,`created_at`
)
SELECT UUID(), r.`tenant_id`, r.`project_id`, r.`id`, 0, NULL,
  SHA2(CONCAT_WS('\n',r.`title`,COALESCE(r.`description_md`,''),COALESCE(r.`acceptance_criteria_md`,'')),256),
  JSON_OBJECT(
    'schemaVersion', 1,
    'contentChangeRevision', 0,
    'requirement', JSON_OBJECT(
      'title', r.`title`,
      'descriptionMd', r.`description_md`,
      'acceptanceCriteriaMd', r.`acceptance_criteria_md`
    ),
    'sources', COALESCE((
      SELECT JSON_ARRAYAGG(JSON_OBJECT(
        'resourceId', rr.`id`, 'kind', rr.`category`, 'name', rr.`name`,
        'attachmentId', rr.`attachment_id`, 'contentRevision', rr.`content_revision`,
        'sha256', a.`sha256`
      ))
      FROM `requirement_resources` rr
      LEFT JOIN `attachments` a ON a.`id`=rr.`attachment_id`
      WHERE rr.`requirement_id`=r.`id` AND rr.`node_type`='file'
        AND rr.`category` IN ('prd','prototype')
    ), JSON_ARRAY())
  ),
  'migration', r.`created_by`, NULL, UTC_TIMESTAMP(3)
FROM `requirements` r
WHERE NOT EXISTS (
  SELECT 1 FROM `requirement_source_snapshots` s WHERE s.`requirement_id`=r.`id`
);

UPDATE `requirements` r
INNER JOIN `requirement_source_snapshots` s ON s.`requirement_id`=r.`id` AND s.`seq`=0
SET r.`current_source_snapshot_id`=s.`id`
WHERE r.`current_source_snapshot_id` IS NULL;

INSERT INTO `attachment_references` (
  `id`,`tenant_id`,`project_id`,`attachment_id`,`document_type`,`document_id`,`reference_type`,`created_by`,`created_at`
)
SELECT UUID(), r.`tenant_id`, r.`project_id`, rr.`attachment_id`, 'requirement_source_snapshot',
  r.`current_source_snapshot_id`, 'mount', r.`created_by`, UTC_TIMESTAMP(3)
FROM `requirements` r
INNER JOIN `requirement_resources` rr ON rr.`requirement_id`=r.`id`
INNER JOIN `attachments` a ON a.`id`=rr.`attachment_id` AND a.`tenant_id`=r.`tenant_id` AND a.`project_id`=r.`project_id`
WHERE r.`current_source_snapshot_id` IS NOT NULL AND rr.`node_type`='file'
  AND rr.`category` IN ('prd','prototype') AND rr.`attachment_id` IS NOT NULL
ON DUPLICATE KEY UPDATE `id`=`attachment_references`.`id`;

-- Old basis-point/document references no longer satisfy the source-reference
-- contract. The original raw basis remains in the snapshot legacy payload.
UPDATE `test_cases` SET `source_refs_json`=JSON_ARRAY();

CREATE TABLE `requirement_content_changes` (
  `id` CHAR(36) NOT NULL,
  `tenant_id` CHAR(36) NOT NULL,
  `project_id` CHAR(36) NOT NULL,
  `requirement_id` CHAR(36) NOT NULL,
  `revision` INT UNSIGNED NOT NULL,
  `source_kind` VARCHAR(16) NOT NULL,
  `resource_id` CHAR(36) NULL,
  `source_name` VARCHAR(200) NULL,
  `action` VARCHAR(16) NOT NULL,
  `changed_fields_json` JSON NOT NULL,
  `before_snapshot_id` CHAR(36) NULL,
  `after_snapshot_id` CHAR(36) NOT NULL,
  `actor_id` CHAR(36) NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE INDEX `uk_requirement_content_change_revision` (`requirement_id`, `revision`),
  INDEX `idx_requirement_content_change_requirement` (`tenant_id`, `project_id`, `requirement_id`, `revision`),
  CONSTRAINT `requirement_content_changes_tenant_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `requirement_content_changes_project_fkey` FOREIGN KEY (`project_id`) REFERENCES `projects` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `requirement_content_changes_requirement_fkey` FOREIGN KEY (`requirement_id`) REFERENCES `requirements` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `requirement_content_changes_actor_fkey` FOREIGN KEY (`actor_id`) REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `requirement_change_reads` (
  `tenant_id` CHAR(36) NOT NULL,
  `project_id` CHAR(36) NOT NULL,
  `requirement_id` CHAR(36) NOT NULL,
  `user_id` CHAR(36) NOT NULL,
  `last_seen_revision` INT UNSIGNED NOT NULL DEFAULT 0,
  `seen_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`requirement_id`, `user_id`),
  INDEX `idx_requirement_change_read_user` (`tenant_id`, `project_id`, `user_id`),
  CONSTRAINT `requirement_change_reads_tenant_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `requirement_change_reads_project_fkey` FOREIGN KEY (`project_id`) REFERENCES `projects` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `requirement_change_reads_requirement_fkey` FOREIGN KEY (`requirement_id`) REFERENCES `requirements` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `requirement_change_reads_user_fkey` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `requirement_change_notification_buffers` (
  `tenant_id` CHAR(36) NOT NULL,
  `project_id` CHAR(36) NOT NULL,
  `requirement_id` CHAR(36) NOT NULL,
  `first_revision` INT UNSIGNED NOT NULL,
  `last_revision` INT UNSIGNED NOT NULL,
  `last_changed_at` DATETIME(3) NOT NULL,
  `notify_after` DATETIME(3) NOT NULL,
  `actor_ids_json` JSON NOT NULL,
  PRIMARY KEY (`requirement_id`),
  INDEX `idx_requirement_change_notification_notify_after` (`notify_after`),
  INDEX `idx_requirement_change_notification_scope_revision` (`tenant_id`, `project_id`, `last_revision`),
  CONSTRAINT `requirement_change_notification_buffers_tenant_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `requirement_change_notification_buffers_project_fkey` FOREIGN KEY (`project_id`) REFERENCES `projects` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `requirement_change_notification_buffers_requirement_fkey` FOREIGN KEY (`requirement_id`) REFERENCES `requirements` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- The two new staged capabilities inherit enablement/model/budget settings from
-- the former testing generator. Custom legacy prompt templates are deliberately
-- not carried forward because their obsolete baseline contract is incompatible.
INSERT INTO `ai_feature_configs` (
  `id`,`tenant_id`,`feature`,`enabled`,`provider_id`,`model`,`temperature`,
  `context_tokens`,`max_output_tokens`,`prompt_template`,`version`,`updated_by`,`created_at`,`updated_at`
)
SELECT UUID(), `tenant_id`, 'test_case_impact_analysis', `enabled`, `provider_id`, `model`, `temperature`,
  `context_tokens`, `max_output_tokens`, NULL, 0, `updated_by`, UTC_TIMESTAMP(3), UTC_TIMESTAMP(3)
FROM `ai_feature_configs` WHERE `feature`='test_case_generation'
ON DUPLICATE KEY UPDATE `feature`=VALUES(`feature`);

INSERT INTO `ai_feature_configs` (
  `id`,`tenant_id`,`feature`,`enabled`,`provider_id`,`model`,`temperature`,
  `context_tokens`,`max_output_tokens`,`prompt_template`,`version`,`updated_by`,`created_at`,`updated_at`
)
SELECT UUID(), `tenant_id`, 'test_case_increment_generation', `enabled`, `provider_id`, `model`, `temperature`,
  `context_tokens`, `max_output_tokens`, NULL, 0, `updated_by`, UTC_TIMESTAMP(3), UTC_TIMESTAMP(3)
FROM `ai_feature_configs` WHERE `feature`='test_case_generation'
ON DUPLICATE KEY UPDATE `feature`=VALUES(`feature`);

UPDATE `ai_feature_configs`
SET `prompt_template`=NULL, `version`=`version`+1, `updated_at`=UTC_TIMESTAMP(3)
WHERE `feature`='test_case_generation' AND `prompt_template` IS NOT NULL;

UPDATE `ai_requests`
SET `status`='invalid', `finished_at`=UTC_TIMESTAMP(3), `error_code`='TEST_CASE_PROTOCOL_RETIRED'
WHERE `feature`='test_case_generation' AND `confirmed_at` IS NULL
  AND `status` IN ('processing','success');
