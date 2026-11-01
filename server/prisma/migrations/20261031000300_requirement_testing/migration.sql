-- Requirement testing increment (TC r2): five tables + incremental fields.
-- See .project-flow/changes/requirement-testing.md.

-- CreateTable
CREATE TABLE `test_basis_snapshots` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `project_id` CHAR(36) NOT NULL,
    `requirement_id` CHAR(36) NOT NULL,
    `seq` INT UNSIGNED NOT NULL,
    `parent_basis_id` CHAR(36) NULL,
    `basis_hash` CHAR(64) NOT NULL,
    `snapshot_json` JSON NOT NULL,
    `coverage_issues_json` JSON NOT NULL,
    `origin` VARCHAR(16) NOT NULL,
    `actor_id` CHAR(36) NOT NULL,
    `request_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    PRIMARY KEY (`id`),
    UNIQUE INDEX `uk_test_basis_seq`(`requirement_id`, `seq`),
    INDEX `idx_test_basis_requirement`(`tenant_id`, `project_id`, `requirement_id`, `created_at`, `id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `test_cases` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `project_id` CHAR(36) NOT NULL,
    `requirement_id` CHAR(36) NOT NULL,
    `code` VARCHAR(32) NOT NULL,
    `title` VARCHAR(200) NOT NULL,
    `objective_md` TEXT NULL,
    `priority` VARCHAR(8) NOT NULL,
    `method` VARCHAR(16) NOT NULL,
    `precondition_md` TEXT NULL,
    `test_data_md` TEXT NULL,
    `steps_json` JSON NOT NULL,
    `source_refs_json` JSON NOT NULL,
    `applicability_md` TEXT NULL,
    `state` VARCHAR(16) NOT NULL DEFAULT 'active',
    `origin_basis_id` CHAR(36) NULL,
    `reviewed_basis_id` CHAR(36) NULL,
    `version` INT UNSIGNED NOT NULL DEFAULT 0,
    `clarity_revision` INT UNSIGNED NOT NULL DEFAULT 0,
    `created_by` CHAR(36) NOT NULL,
    `updated_by` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    PRIMARY KEY (`id`),
    UNIQUE INDEX `uq_test_cases_tenant_code`(`tenant_id`, `code`),
    INDEX `idx_test_cases_requirement`(`tenant_id`, `project_id`, `requirement_id`, `updated_at`, `id`),
    INDEX `idx_test_cases_project_updated`(`tenant_id`, `project_id`, `updated_at`, `id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `test_runs` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `project_id` CHAR(36) NOT NULL,
    `requirement_id` CHAR(36) NOT NULL,
    `basis_id` CHAR(36) NOT NULL,
    `channel` VARCHAR(8) NOT NULL,
    `origin` VARCHAR(16) NOT NULL,
    `owner_id` CHAR(36) NOT NULL,
    `token_id` CHAR(36) NULL,
    `iteration_id` CHAR(36) NULL,
    `iteration_name` VARCHAR(120) NULL,
    `context_json` JSON NOT NULL,
    `context_hash` CHAR(64) NOT NULL,
    `status` VARCHAR(16) NOT NULL DEFAULT 'pending',
    `version` INT UNSIGNED NOT NULL DEFAULT 0,
    `claim_id` CHAR(36) NULL,
    `lease_expires_at` DATETIME(3) NULL,
    `started_at` DATETIME(3) NULL,
    `finished_at` DATETIME(3) NULL,
    `created_by` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    PRIMARY KEY (`id`),
    INDEX `idx_test_runs_requirement`(`tenant_id`, `project_id`, `requirement_id`, `status`, `id`),
    INDEX `idx_test_runs_iteration`(`tenant_id`, `project_id`, `iteration_id`, `created_at`, `id`),
    INDEX `idx_test_runs_project`(`tenant_id`, `project_id`, `created_at`, `id`),
    INDEX `idx_test_runs_owner`(`tenant_id`, `owner_id`, `status`, `id`),
    INDEX `idx_test_runs_channel`(`tenant_id`, `project_id`, `channel`, `status`, `id`),
    INDEX `idx_test_runs_lease`(`status`, `lease_expires_at`, `id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `test_run_items` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `project_id` CHAR(36) NOT NULL,
    `run_id` CHAR(36) NOT NULL,
    `case_id` CHAR(36) NOT NULL,
    `case_version` INT UNSIGNED NOT NULL,
    `clarity_revision` INT UNSIGNED NOT NULL,
    `case_snapshot_json` JSON NOT NULL,
    `status` VARCHAR(16) NOT NULL DEFAULT 'not_run',
    `version` INT UNSIGNED NOT NULL DEFAULT 0,
    `observed_md` TEXT NULL,
    `failed_step_id` VARCHAR(64) NULL,
    `evidence_json` JSON NULL,
    `started_at` DATETIME(3) NULL,
    `finished_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    PRIMARY KEY (`id`),
    UNIQUE INDEX `uk_test_run_items`(`run_id`, `case_id`),
    INDEX `idx_test_run_items_case`(`case_id`, `created_at`, `id`),
    INDEX `idx_test_run_items_case_status`(`case_id`, `status`, `id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `test_case_clarifications` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `project_id` CHAR(36) NOT NULL,
    `requirement_id` CHAR(36) NOT NULL,
    `case_id` CHAR(36) NOT NULL,
    `case_version` INT UNSIGNED NOT NULL,
    `step_id` VARCHAR(64) NULL,
    `issue_type` VARCHAR(32) NOT NULL,
    `question_md` TEXT NOT NULL,
    `observation_md` TEXT NULL,
    `expected_md` TEXT NULL,
    `source_channel` VARCHAR(8) NOT NULL,
    `actor_id` CHAR(36) NOT NULL,
    `token_id` CHAR(36) NULL,
    `run_id` CHAR(36) NULL,
    `run_item_id` CHAR(36) NULL,
    `state` VARCHAR(16) NOT NULL DEFAULT 'open',
    `version` INT UNSIGNED NOT NULL DEFAULT 0,
    `resolution` VARCHAR(24) NULL,
    `resolution_reason_md` TEXT NULL,
    `resolved_by` CHAR(36) NULL,
    `resolved_at` DATETIME(3) NULL,
    `supersedes_issue_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    PRIMARY KEY (`id`),
    INDEX `idx_test_clarifications_case_state`(`tenant_id`, `project_id`, `case_id`, `state`, `id`),
    INDEX `idx_test_clarifications_requirement`(`tenant_id`, `project_id`, `requirement_id`, `state`, `id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AlterTable (requirements: testing baseline pointers)
ALTER TABLE `requirements` ADD COLUMN `testing_revision` INT UNSIGNED NOT NULL DEFAULT 0,
    ADD COLUMN `testing_source_revision` INT UNSIGNED NOT NULL DEFAULT 0,
    ADD COLUMN `current_test_basis_id` CHAR(36) NULL;

-- AlterTable (ai_requests: persisted validated output for server-side replay)
ALTER TABLE `ai_requests` ADD COLUMN `response_json` JSON NULL;

-- AlterTable (PAT: explicit test execution authorization)
ALTER TABLE `personal_access_tokens` ADD COLUMN `allow_test_execution` BOOLEAN NOT NULL DEFAULT false;

-- AddForeignKey
ALTER TABLE `test_basis_snapshots` ADD CONSTRAINT `test_basis_snapshots_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `test_basis_snapshots` ADD CONSTRAINT `test_basis_snapshots_project_id_fkey` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `test_basis_snapshots` ADD CONSTRAINT `test_basis_snapshots_requirement_id_fkey` FOREIGN KEY (`requirement_id`) REFERENCES `requirements`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `test_cases` ADD CONSTRAINT `test_cases_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `test_cases` ADD CONSTRAINT `test_cases_project_id_fkey` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `test_cases` ADD CONSTRAINT `test_cases_requirement_id_fkey` FOREIGN KEY (`requirement_id`) REFERENCES `requirements`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `test_runs` ADD CONSTRAINT `test_runs_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `test_runs` ADD CONSTRAINT `test_runs_project_id_fkey` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `test_runs` ADD CONSTRAINT `test_runs_requirement_id_fkey` FOREIGN KEY (`requirement_id`) REFERENCES `requirements`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `test_run_items` ADD CONSTRAINT `test_run_items_run_id_fkey` FOREIGN KEY (`run_id`) REFERENCES `test_runs`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `test_case_clarifications` ADD CONSTRAINT `test_case_clarifications_case_id_fkey` FOREIGN KEY (`case_id`) REFERENCES `test_cases`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `test_cases` ADD CONSTRAINT `test_cases_created_by_fkey` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `test_cases` ADD CONSTRAINT `test_cases_updated_by_fkey` FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `test_basis_snapshots` ADD CONSTRAINT `test_basis_snapshots_actor_id_fkey` FOREIGN KEY (`actor_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `test_runs` ADD CONSTRAINT `test_runs_owner_id_fkey` FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `test_runs` ADD CONSTRAINT `test_runs_created_by_fkey` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `test_case_clarifications` ADD CONSTRAINT `test_case_clarifications_actor_id_fkey` FOREIGN KEY (`actor_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `test_case_clarifications` ADD CONSTRAINT `test_case_clarifications_resolved_by_fkey` FOREIGN KEY (`resolved_by`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
