CREATE TABLE `business_code_counters` (
    `tenant_id` CHAR(36) NOT NULL,
    `project_id` CHAR(36) NOT NULL,
    `kind` CHAR(1) NOT NULL,
    `last_value` INTEGER UNSIGNED NOT NULL,
    PRIMARY KEY (`tenant_id`, `project_id`, `kind`),
    INDEX `idx_business_code_project` (`project_id`),
    CONSTRAINT `business_code_counters_project_id_fkey` FOREIGN KEY (`project_id`) REFERENCES `projects` (`id`) ON DELETE CASCADE ON UPDATE RESTRICT
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `requirements` ADD COLUMN `code` VARCHAR(32) NULL;
ALTER TABLE `tasks` ADD COLUMN `code` VARCHAR(32) NULL;
ALTER TABLE `iterations` ADD COLUMN `code` VARCHAR(32) NULL;

CREATE TEMPORARY TABLE `business_code_backfill` AS
SELECT `id`, `tenant_id`, `project_id`, ROW_NUMBER() OVER (PARTITION BY `tenant_id`, `project_id` ORDER BY `created_at`, `id`) AS `sequence`
FROM `requirements`;
UPDATE `requirements` AS item
INNER JOIN `business_code_backfill` AS numbered ON numbered.id = item.id
INNER JOIN `projects` AS project ON project.id = item.project_id AND project.tenant_id = item.tenant_id
SET item.code = CONCAT(project.`key`, '-R-', numbered.sequence);
INSERT INTO `business_code_counters` (`tenant_id`, `project_id`, `kind`, `last_value`)
SELECT `tenant_id`, `project_id`, 'R', MAX(`sequence`) FROM `business_code_backfill` GROUP BY `tenant_id`, `project_id`;
DROP TEMPORARY TABLE `business_code_backfill`;

CREATE TEMPORARY TABLE `business_code_backfill` AS
SELECT `id`, `tenant_id`, `project_id`, ROW_NUMBER() OVER (PARTITION BY `tenant_id`, `project_id` ORDER BY `created_at`, `id`) AS `sequence`
FROM `tasks`;
UPDATE `tasks` AS item
INNER JOIN `business_code_backfill` AS numbered ON numbered.id = item.id
INNER JOIN `projects` AS project ON project.id = item.project_id AND project.tenant_id = item.tenant_id
SET item.code = CONCAT(project.`key`, '-T-', numbered.sequence);
INSERT INTO `business_code_counters` (`tenant_id`, `project_id`, `kind`, `last_value`)
SELECT `tenant_id`, `project_id`, 'T', MAX(`sequence`) FROM `business_code_backfill` GROUP BY `tenant_id`, `project_id`;
DROP TEMPORARY TABLE `business_code_backfill`;

CREATE TEMPORARY TABLE `business_code_backfill` AS
SELECT `id`, `tenant_id`, `project_id`, ROW_NUMBER() OVER (PARTITION BY `tenant_id`, `project_id` ORDER BY `created_at`, `id`) AS `sequence`
FROM `iterations`;
UPDATE `iterations` AS item
INNER JOIN `business_code_backfill` AS numbered ON numbered.id = item.id
INNER JOIN `projects` AS project ON project.id = item.project_id AND project.tenant_id = item.tenant_id
SET item.code = CONCAT(project.`key`, '-I-', numbered.sequence);
INSERT INTO `business_code_counters` (`tenant_id`, `project_id`, `kind`, `last_value`)
SELECT `tenant_id`, `project_id`, 'I', MAX(`sequence`) FROM `business_code_backfill` GROUP BY `tenant_id`, `project_id`;
DROP TEMPORARY TABLE `business_code_backfill`;

ALTER TABLE `requirements` MODIFY `code` VARCHAR(32) NOT NULL;
ALTER TABLE `tasks` MODIFY `code` VARCHAR(32) NOT NULL;
ALTER TABLE `iterations` MODIFY `code` VARCHAR(32) NOT NULL;
CREATE UNIQUE INDEX `uq_requirements_tenant_code` ON `requirements` (`tenant_id`, `code`);
CREATE UNIQUE INDEX `uq_tasks_tenant_code` ON `tasks` (`tenant_id`, `code`);
CREATE UNIQUE INDEX `uq_iterations_tenant_code` ON `iterations` (`tenant_id`, `code`);
