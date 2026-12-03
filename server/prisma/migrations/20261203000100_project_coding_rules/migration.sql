CREATE TABLE `project_coding_rules` (
  `tenant_id` CHAR(36) NOT NULL,
  `project_id` CHAR(36) NOT NULL,
  `content_md` MEDIUMTEXT NOT NULL,
  `version` INT UNSIGNED NOT NULL,
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_by` CHAR(36) NOT NULL,
  PRIMARY KEY (`tenant_id`, `project_id`),
  INDEX `idx_project_coding_rules_updated_by` (`updated_by`),
  CONSTRAINT `project_coding_rules_project_fkey` FOREIGN KEY (`tenant_id`, `project_id`)
    REFERENCES `projects` (`tenant_id`, `id`) ON DELETE CASCADE ON UPDATE RESTRICT,
  CONSTRAINT `project_coding_rules_editor_fkey` FOREIGN KEY (`updated_by`)
    REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
