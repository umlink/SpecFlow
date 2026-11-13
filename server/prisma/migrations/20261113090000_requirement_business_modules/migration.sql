ALTER TABLE `requirements` ADD COLUMN `business_modules_version` INTEGER UNSIGNED NOT NULL DEFAULT 0;

CREATE TABLE `requirement_business_modules` (
  `id` CHAR(36) NOT NULL,
  `tenant_id` CHAR(36) NOT NULL,
  `project_id` CHAR(36) NOT NULL,
  `requirement_id` CHAR(36) NOT NULL,
  `name` VARCHAR(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  `version` INTEGER UNSIGNED NOT NULL DEFAULT 0,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE INDEX `uk_business_module_scope` (`tenant_id`,`project_id`,`requirement_id`,`id`),
  UNIQUE INDEX `uk_business_module_name` (`requirement_id`,`name`),
  INDEX `idx_business_module_project` (`tenant_id`,`project_id`,`id`),
  CONSTRAINT `requirement_business_modules_requirement_fkey` FOREIGN KEY (`tenant_id`,`project_id`,`requirement_id`) REFERENCES `requirements` (`tenant_id`,`project_id`,`id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `test_cases`
  ADD COLUMN `business_module_id` CHAR(36) NULL,
  ADD COLUMN `assignee_id` CHAR(36) NULL,
  ADD INDEX `idx_test_cases_module` (`tenant_id`,`project_id`,`business_module_id`,`updated_at`,`id`),
  ADD INDEX `idx_test_cases_assignee` (`tenant_id`,`project_id`,`assignee_id`,`updated_at`,`id`),
  ADD INDEX `test_cases_business_module_scope` (`tenant_id`,`project_id`,`requirement_id`,`business_module_id`),
  ADD CONSTRAINT `test_cases_business_module_fkey` FOREIGN KEY (`tenant_id`,`project_id`,`requirement_id`,`business_module_id`) REFERENCES `requirement_business_modules` (`tenant_id`,`project_id`,`requirement_id`,`id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  ADD CONSTRAINT `test_cases_assignee_id_fkey` FOREIGN KEY (`assignee_id`) REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

UPDATE `test_cases` SET `assignee_id` = `created_by`;
