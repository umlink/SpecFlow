CREATE TABLE `project_webhooks` (
  `tenant_id` CHAR(36) NOT NULL,
  `project_id` CHAR(36) NOT NULL,
  `enabled` BOOLEAN NOT NULL DEFAULT FALSE,
  `provider` VARCHAR(16) NOT NULL,
  `encrypted_url` TEXT NOT NULL,
  `version` INT UNSIGNED NOT NULL,
  `last_delivery` VARCHAR(20) NULL,
  `last_delivery_at` DATETIME(3) NULL,
  PRIMARY KEY (`tenant_id`, `project_id`),
  CONSTRAINT `project_webhooks_project_fkey` FOREIGN KEY (`tenant_id`, `project_id`)
    REFERENCES `projects` (`tenant_id`, `id`) ON DELETE CASCADE ON UPDATE RESTRICT
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
