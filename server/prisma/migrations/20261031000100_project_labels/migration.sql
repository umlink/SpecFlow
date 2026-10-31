-- CreateTable
CREATE TABLE `project_labels` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `project_id` CHAR(36) NOT NULL,
    `name` VARCHAR(32) NOT NULL,
    `color` VARCHAR(20) NOT NULL,
    `version` INTEGER UNSIGNED NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `uk_label_project_name`(`tenant_id`, `project_id`, `name`),
    UNIQUE INDEX `uk_label_scope_id`(`tenant_id`, `project_id`, `id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `requirement_labels` (
    `tenant_id` CHAR(36) NOT NULL,
    `project_id` CHAR(36) NOT NULL,
    `item_id` CHAR(36) NOT NULL,
    `label_id` CHAR(36) NOT NULL,

    INDEX `idx_req_labels_item`(`tenant_id`, `project_id`, `item_id`),
    INDEX `idx_req_labels_label`(`tenant_id`, `project_id`, `label_id`),
    PRIMARY KEY (`item_id`, `label_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `task_labels` (
    `tenant_id` CHAR(36) NOT NULL,
    `project_id` CHAR(36) NOT NULL,
    `item_id` CHAR(36) NOT NULL,
    `label_id` CHAR(36) NOT NULL,

    INDEX `idx_task_labels_item`(`tenant_id`, `project_id`, `item_id`),
    INDEX `idx_task_labels_label`(`tenant_id`, `project_id`, `label_id`),
    PRIMARY KEY (`item_id`, `label_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE UNIQUE INDEX `uk_project_scope_id` ON `projects`(`tenant_id`, `id`);

-- CreateIndex
CREATE UNIQUE INDEX `uk_req_scope_id` ON `requirements`(`tenant_id`, `project_id`, `id`);

-- CreateIndex
CREATE UNIQUE INDEX `uk_task_scope_id` ON `tasks`(`tenant_id`, `project_id`, `id`);

-- AddForeignKey
ALTER TABLE `project_labels` ADD CONSTRAINT `project_labels_tenant_id_project_id_fkey` FOREIGN KEY (`tenant_id`, `project_id`) REFERENCES `projects`(`tenant_id`, `id`) ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `requirement_labels` ADD CONSTRAINT `requirement_labels_tenant_id_project_id_item_id_fkey` FOREIGN KEY (`tenant_id`, `project_id`, `item_id`) REFERENCES `requirements`(`tenant_id`, `project_id`, `id`) ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `requirement_labels` ADD CONSTRAINT `requirement_labels_tenant_id_project_id_label_id_fkey` FOREIGN KEY (`tenant_id`, `project_id`, `label_id`) REFERENCES `project_labels`(`tenant_id`, `project_id`, `id`) ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `task_labels` ADD CONSTRAINT `task_labels_tenant_id_project_id_item_id_fkey` FOREIGN KEY (`tenant_id`, `project_id`, `item_id`) REFERENCES `tasks`(`tenant_id`, `project_id`, `id`) ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `task_labels` ADD CONSTRAINT `task_labels_tenant_id_project_id_label_id_fkey` FOREIGN KEY (`tenant_id`, `project_id`, `label_id`) REFERENCES `project_labels`(`tenant_id`, `project_id`, `id`) ON DELETE CASCADE ON UPDATE RESTRICT;

