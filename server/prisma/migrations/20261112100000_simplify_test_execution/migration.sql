-- DropForeignKey
ALTER TABLE `test_runs` DROP FOREIGN KEY `test_runs_owner_id_fkey`;

-- DropForeignKey
ALTER TABLE `test_runs` DROP FOREIGN KEY `test_runs_created_by_fkey`;

-- DropForeignKey
ALTER TABLE `test_runs` DROP FOREIGN KEY `test_runs_tenant_id_fkey`;

-- DropForeignKey
ALTER TABLE `test_runs` DROP FOREIGN KEY `test_runs_project_id_fkey`;

-- DropForeignKey
ALTER TABLE `test_runs` DROP FOREIGN KEY `test_runs_requirement_id_fkey`;

-- DropForeignKey
ALTER TABLE `test_runs` DROP FOREIGN KEY `test_runs_basis_id_fkey`;

-- DropForeignKey
ALTER TABLE `test_runs` DROP FOREIGN KEY `test_runs_token_id_fkey`;

-- DropForeignKey
ALTER TABLE `test_runs` DROP FOREIGN KEY `test_runs_iteration_id_fkey`;

-- DropForeignKey
ALTER TABLE `test_run_items` DROP FOREIGN KEY `test_run_items_run_id_fkey`;

-- DropForeignKey
ALTER TABLE `test_run_items` DROP FOREIGN KEY `test_run_items_case_scope_fkey`;

-- DropForeignKey
ALTER TABLE `test_case_clarifications` DROP FOREIGN KEY `test_case_clarifications_actor_id_fkey`;

-- DropForeignKey
ALTER TABLE `test_case_clarifications` DROP FOREIGN KEY `test_case_clarifications_resolved_by_fkey`;

-- DropForeignKey
ALTER TABLE `test_case_clarifications` DROP FOREIGN KEY `test_case_clarifications_case_id_fkey`;

-- DropForeignKey
ALTER TABLE `test_case_clarifications` DROP FOREIGN KEY `test_clarifications_requirement_id_fkey`;

-- DropForeignKey
ALTER TABLE `test_case_clarifications` DROP FOREIGN KEY `test_clarifications_token_id_fkey`;

-- DropForeignKey
ALTER TABLE `test_case_clarifications` DROP FOREIGN KEY `test_clarifications_run_id_fkey`;

-- DropForeignKey
ALTER TABLE `test_case_clarifications` DROP FOREIGN KEY `test_clarifications_run_item_id_fkey`;

-- DropForeignKey
ALTER TABLE `test_case_clarifications` DROP FOREIGN KEY `test_clarifications_supersedes_issue_id_fkey`;

-- AlterTable
ALTER TABLE `defects` DROP COLUMN `source_case_version`,
    DROP COLUMN `source_evidence_json`,
    DROP COLUMN `source_failed_step_id`,
    DROP COLUMN `source_observed_md`,
    DROP COLUMN `source_run_context_json`,
    DROP COLUMN `source_test_run_id`,
    DROP COLUMN `source_test_run_item_id`;

-- AlterTable
ALTER TABLE `personal_access_tokens` DROP COLUMN `allow_test_execution`;

-- AlterTable
ALTER TABLE `test_cases` DROP COLUMN `clarity_revision`,
    ADD COLUMN `execution_status` VARCHAR(16) NOT NULL DEFAULT 'pending';

-- DropTable
DROP TABLE `test_runs`;

-- DropTable
DROP TABLE `test_run_items`;

-- DropTable
DROP TABLE `test_case_clarifications`;

-- CreateIndex
CREATE INDEX `idx_defects_test_case` ON `defects`(`tenant_id`, `project_id`, `source_test_case_id`, `updated_at`, `id`);

-- CreateIndex
CREATE INDEX `idx_test_cases_execution` ON `test_cases`(`tenant_id`, `project_id`, `execution_status`, `updated_at`, `id`);

