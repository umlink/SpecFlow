CREATE TABLE `task_technical_plans` (
  `task_id` CHAR(36) NOT NULL,
  `tenant_id` CHAR(36) NOT NULL,
  `project_id` CHAR(36) NOT NULL,
  `body_md` MEDIUMTEXT NOT NULL,
  `source_hash` CHAR(64) NOT NULL,
  `revision` INT UNSIGNED NOT NULL DEFAULT 1,
  `updated_by` CHAR(36) NOT NULL,
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`task_id`),
  INDEX `idx_task_plans_scope` (`tenant_id`, `project_id`),
  UNIQUE INDEX `uk_task_plans_scope` (`tenant_id`, `project_id`, `task_id`),
  CONSTRAINT `task_technical_plans_task_fkey` FOREIGN KEY (`tenant_id`, `project_id`, `task_id`) REFERENCES `tasks` (`tenant_id`, `project_id`, `id`) ON DELETE CASCADE ON UPDATE RESTRICT
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
