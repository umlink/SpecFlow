-- AlterTable
ALTER TABLE `tasks` ADD COLUMN `parent_task_id` CHAR(36) NULL;

-- CreateIndex
CREATE INDEX `idx_tasks_parent` ON `tasks`(`tenant_id`, `project_id`, `parent_task_id`);

-- AddForeignKey
ALTER TABLE `tasks` ADD CONSTRAINT `tasks_tenant_id_project_id_parent_task_id_fkey` FOREIGN KEY (`tenant_id`, `project_id`, `parent_task_id`) REFERENCES `tasks`(`tenant_id`, `project_id`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

