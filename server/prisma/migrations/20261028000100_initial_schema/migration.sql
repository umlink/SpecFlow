-- CreateTable
CREATE TABLE `users` (
    `id` CHAR(36) NOT NULL,
    `email` VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin NOT NULL,
    `username` VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin NOT NULL,
    `password_hash` VARCHAR(255) NOT NULL,
    `display_name` VARCHAR(100) NOT NULL,
    `avatar_url` VARCHAR(500) NULL,
    `platform_role` VARCHAR(20) NOT NULL DEFAULT 'none',
    `status` VARCHAR(20) NOT NULL DEFAULT 'active',
    `token_version` INTEGER UNSIGNED NOT NULL DEFAULT 0,
    `last_login_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_users_status`(`status`),
    UNIQUE INDEX `uk_users_email`(`email`),
    UNIQUE INDEX `uk_users_username`(`username`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `tenants` (
    `id` CHAR(36) NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `slug` VARCHAR(64) NOT NULL,
    `status` VARCHAR(20) NOT NULL DEFAULT 'pending',
    `owner_user_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `activated_at` DATETIME(3) NULL,
    `disabled_at` DATETIME(3) NULL,
    `disabled_by` CHAR(36) NULL,
    `version` INTEGER UNSIGNED NOT NULL DEFAULT 0,

    INDEX `idx_tenants_status`(`status`),
    INDEX `idx_tenants_owner`(`owner_user_id`),
    UNIQUE INDEX `uk_tenants_slug`(`slug`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `tenant_members` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `role` VARCHAR(20) NOT NULL,
    `status` VARCHAR(20) NOT NULL DEFAULT 'active',
    `joined_at` DATETIME(3) NOT NULL,
    `removed_at` DATETIME(3) NULL,
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_tm_user`(`user_id`),
    INDEX `idx_tm_tenant_status`(`tenant_id`, `status`),
    UNIQUE INDEX `uk_tenant_members`(`tenant_id`, `user_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `invitations` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `type` VARCHAR(20) NOT NULL,
    `email` VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin NOT NULL,
    `token_hash` CHAR(64) NOT NULL,
    `status` VARCHAR(20) NOT NULL DEFAULT 'pending',
    `expires_at` DATETIME(3) NOT NULL,
    `created_by` CHAR(36) NOT NULL,
    `used_by` CHAR(36) NULL,
    `used_at` DATETIME(3) NULL,
    `revoked_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_invitations_tenant`(`tenant_id`, `status`),
    INDEX `idx_invitations_email`(`email`),
    UNIQUE INDEX `uk_invitations_token`(`token_hash`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `refresh_tokens` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `token_hash` CHAR(64) NOT NULL,
    `family_id` CHAR(36) NOT NULL,
    `expires_at` DATETIME(3) NOT NULL,
    `revoked_at` DATETIME(3) NULL,
    `replaced_by_id` CHAR(36) NULL,
    `user_token_version` INTEGER UNSIGNED NOT NULL,
    `user_agent` VARCHAR(255) NULL,
    `ip` VARCHAR(45) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_refresh_user`(`user_id`, `expires_at`),
    INDEX `idx_refresh_family`(`family_id`),
    UNIQUE INDEX `uk_refresh_token`(`token_hash`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `password_reset_tokens` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `token_hash` CHAR(64) NOT NULL,
    `expires_at` DATETIME(3) NOT NULL,
    `used_at` DATETIME(3) NULL,
    `revoked_at` DATETIME(3) NULL,
    `created_by_platform_admin_id` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_reset_user`(`user_id`, `expires_at`),
    UNIQUE INDEX `uk_reset_token`(`token_hash`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `tenant_settings` (
    `tenant_id` CHAR(36) NOT NULL,
    `timezone` VARCHAR(64) NOT NULL DEFAULT 'Asia/Shanghai',
    `risk_overload_task_count` INTEGER UNSIGNED NOT NULL DEFAULT 5,
    `risk_overload_hours` DECIMAL(6, 2) NOT NULL DEFAULT 40,
    `risk_due_soon_days` INTEGER UNSIGNED NOT NULL DEFAULT 7,
    `risk_completion_threshold` DECIMAL(5, 4) NOT NULL DEFAULT 0.8000,
    `risk_overtime_multiplier` DECIMAL(4, 2) NOT NULL DEFAULT 1.20,
    `timesheet_step_hours` DECIMAL(4, 2) NOT NULL DEFAULT 0.50,
    `timesheet_daily_max_hours` DECIMAL(5, 2) NOT NULL DEFAULT 24.00,
    `timesheet_edit_window_days` INTEGER UNSIGNED NOT NULL DEFAULT 7,
    `workdays` JSON NOT NULL,
    `standard_daily_hours` DECIMAL(4, 2) NOT NULL DEFAULT 8.00,
    `notification_defaults` JSON NOT NULL,
    `ai_enabled` BOOLEAN NOT NULL DEFAULT false,
    `allow_time_aggregation_external` BOOLEAN NOT NULL DEFAULT false,
    `ai_monthly_quota` INTEGER UNSIGNED NOT NULL DEFAULT 1000000,
    `version` INTEGER UNSIGNED NOT NULL DEFAULT 0,
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    PRIMARY KEY (`tenant_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `audit_logs` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NULL,
    `actor_user_id` CHAR(36) NULL,
    `action` VARCHAR(64) NOT NULL,
    `object_type` VARCHAR(32) NOT NULL,
    `object_id` CHAR(36) NULL,
    `result` VARCHAR(16) NOT NULL,
    `ip` VARCHAR(45) NULL,
    `user_agent` VARCHAR(255) NULL,
    `metadata` JSON NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_audit_tenant_time`(`tenant_id`, `created_at`),
    INDEX `idx_audit_actor_time`(`actor_user_id`, `created_at`),
    INDEX `idx_audit_action`(`action`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `auth_rate_limits` (
    `key_hash` CHAR(64) NOT NULL,
    `window_start` DATETIME(3) NOT NULL,
    `scope` VARCHAR(16) NOT NULL,
    `failure_count` INTEGER UNSIGNED NOT NULL DEFAULT 0,
    `expires_at` DATETIME(3) NOT NULL,

    INDEX `idx_auth_rate_expires`(`expires_at`),
    PRIMARY KEY (`key_hash`, `window_start`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `projects` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `key` VARCHAR(16) NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `description` TEXT NULL,
    `status` VARCHAR(20) NOT NULL DEFAULT 'active',
    `leader_id` CHAR(36) NOT NULL,
    `start_date` DATE NULL,
    `end_date` DATE NULL,
    `archived_at` DATETIME(3) NULL,
    `archived_by` CHAR(36) NULL,
    `created_by` CHAR(36) NOT NULL,
    `version` INTEGER UNSIGNED NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_projects_tenant_status`(`tenant_id`, `status`),
    INDEX `idx_projects_leader`(`leader_id`),
    UNIQUE INDEX `uk_projects_tenant_key`(`tenant_id`, `key`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `project_members` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `project_id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `role` VARCHAR(20) NOT NULL,
    `status` VARCHAR(20) NOT NULL DEFAULT 'active',
    `joined_at` DATETIME(3) NOT NULL,
    `removed_at` DATETIME(3) NULL,
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_pm_user`(`user_id`),
    INDEX `idx_pm_tenant`(`tenant_id`, `user_id`),
    UNIQUE INDEX `uk_project_members`(`project_id`, `user_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `project_member_periods` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `project_id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `joined_at` DATETIME(3) NOT NULL,
    `left_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_pmp_project_user`(`tenant_id`, `project_id`, `user_id`, `joined_at`),
    INDEX `idx_pmp_user_left`(`tenant_id`, `user_id`, `left_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `requirements` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `project_id` CHAR(36) NOT NULL,
    `iteration_id` CHAR(36) NULL,
    `title` VARCHAR(200) NOT NULL,
    `description_md` MEDIUMTEXT NULL,
    `priority` VARCHAR(8) NOT NULL,
    `status` VARCHAR(20) NOT NULL DEFAULT 'draft',
    `assignee_id` CHAR(36) NULL,
    `has_close_snapshot` BOOLEAN NOT NULL DEFAULT false,
    `created_by` CHAR(36) NOT NULL,
    `version` INTEGER UNSIGNED NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_req_project_status`(`tenant_id`, `project_id`, `status`),
    INDEX `idx_req_project_iteration`(`tenant_id`, `project_id`, `iteration_id`),
    INDEX `idx_req_project_assignee`(`tenant_id`, `project_id`, `assignee_id`),
    INDEX `idx_req_project_updated`(`tenant_id`, `project_id`, `updated_at`),
    FULLTEXT INDEX `ft_req_text`(`title`, `description_md`) WITH PARSER ngram,
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `requirement_status_history` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `requirement_id` CHAR(36) NOT NULL,
    `from_status` VARCHAR(20) NULL,
    `to_status` VARCHAR(20) NOT NULL,
    `actor_id` CHAR(36) NOT NULL,
    `note` VARCHAR(255) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_rsh_req_time`(`tenant_id`, `requirement_id`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `tasks` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `project_id` CHAR(36) NOT NULL,
    `requirement_id` CHAR(36) NULL,
    `iteration_id` CHAR(36) NULL,
    `title` VARCHAR(200) NOT NULL,
    `description_md` MEDIUMTEXT NULL,
    `priority` VARCHAR(8) NOT NULL,
    `status` VARCHAR(20) NOT NULL DEFAULT 'todo',
    `assignee_id` CHAR(36) NULL,
    `estimate_hours` DECIMAL(6, 2) NULL,
    `due_date` DATE NULL,
    `blocked_reason` TEXT NULL,
    `has_close_snapshot` BOOLEAN NOT NULL DEFAULT false,
    `created_by` CHAR(36) NOT NULL,
    `version` INTEGER UNSIGNED NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_tasks_project_status`(`tenant_id`, `project_id`, `status`),
    INDEX `idx_tasks_project_iteration`(`tenant_id`, `project_id`, `iteration_id`),
    INDEX `idx_tasks_assignee_status`(`tenant_id`, `assignee_id`, `status`),
    INDEX `idx_tasks_project_due`(`tenant_id`, `project_id`, `due_date`),
    INDEX `idx_tasks_project_updated`(`tenant_id`, `project_id`, `updated_at`),
    INDEX `idx_tasks_requirement`(`tenant_id`, `requirement_id`),
    FULLTEXT INDEX `ft_task_text`(`title`, `description_md`) WITH PARSER ngram,
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `task_status_history` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `task_id` CHAR(36) NOT NULL,
    `project_id` CHAR(36) NOT NULL,
    `task_version` INTEGER UNSIGNED NOT NULL,
    `from_status` VARCHAR(20) NULL,
    `to_status` VARCHAR(20) NOT NULL,
    `actor_id` CHAR(36) NOT NULL,
    `metadata` JSON NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_tsh_task_time`(`tenant_id`, `task_id`, `created_at`),
    INDEX `idx_tsh_tenant_time`(`tenant_id`, `created_at`),
    UNIQUE INDEX `uk_tsh_task_version`(`task_id`, `task_version`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `iterations` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `project_id` CHAR(36) NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `goal_md` MEDIUMTEXT NULL,
    `status` VARCHAR(20) NOT NULL DEFAULT 'planned',
    `planned_start_date` DATE NOT NULL,
    `planned_end_date` DATE NOT NULL,
    `actual_started_at` DATETIME(3) NULL,
    `actual_ended_at` DATETIME(3) NULL,
    `created_by` CHAR(36) NOT NULL,
    `version` INTEGER UNSIGNED NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_iter_project_status`(`tenant_id`, `project_id`, `status`),
    INDEX `idx_iter_project_dates`(`tenant_id`, `project_id`, `planned_start_date`, `planned_end_date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `iteration_close_snapshots` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `iteration_id` CHAR(36) NOT NULL,
    `close_seq` INTEGER UNSIGNED NOT NULL,
    `execution_started_at` DATETIME(3) NOT NULL,
    `execution_ended_at` DATETIME(3) NOT NULL,
    `completed_count` INTEGER UNSIGNED NOT NULL,
    `cancelled_count` INTEGER UNSIGNED NOT NULL,
    `remaining_count` INTEGER UNSIGNED NOT NULL,
    `requirement_count` INTEGER UNSIGNED NOT NULL,
    `completed_requirement_count` INTEGER UNSIGNED NOT NULL,
    `cancelled_requirement_count` INTEGER UNSIGNED NOT NULL,
    `remaining_requirement_count` INTEGER UNSIGNED NOT NULL,
    `estimate_hours` DECIMAL(12, 2) NOT NULL,
    `actual_hours` DECIMAL(12, 2) NOT NULL,
    `snapshot_json` JSON NOT NULL,
    `closed_by` CHAR(36) NOT NULL,
    `closed_at` DATETIME(3) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_close_tenant`(`tenant_id`, `closed_at`),
    UNIQUE INDEX `uk_iter_close`(`iteration_id`, `close_seq`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `iteration_scope_events` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `iteration_id` CHAR(36) NOT NULL,
    `object_type` VARCHAR(16) NOT NULL,
    `task_id` CHAR(36) NULL,
    `requirement_id` CHAR(36) NULL,
    `event_type` VARCHAR(24) NOT NULL,
    `effective_date` DATE NOT NULL,
    `actor_id` CHAR(36) NOT NULL,
    `metadata` JSON NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_scope_iter_date`(`tenant_id`, `iteration_id`, `effective_date`),
    INDEX `idx_scope_task`(`task_id`),
    INDEX `idx_scope_requirement`(`requirement_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `comments` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `project_id` CHAR(36) NOT NULL,
    `document_type` VARCHAR(20) NOT NULL,
    `document_id` CHAR(36) NOT NULL,
    `author_id` CHAR(36) NOT NULL,
    `body_md` MEDIUMTEXT NOT NULL,
    `version` INTEGER UNSIGNED NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `deleted_at` DATETIME(3) NULL,
    `deleted_by` CHAR(36) NULL,

    INDEX `idx_comments_doc`(`tenant_id`, `project_id`, `document_type`, `document_id`, `created_at`),
    INDEX `idx_comments_author`(`tenant_id`, `author_id`),
    FULLTEXT INDEX `ft_comment_text`(`body_md`) WITH PARSER ngram,
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `mentions` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `comment_id` CHAR(36) NOT NULL,
    `mentioned_user_id` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_mentions_user`(`tenant_id`, `mentioned_user_id`, `created_at`),
    UNIQUE INDEX `uk_mentions`(`comment_id`, `mentioned_user_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `time_entries` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `project_id` CHAR(36) NOT NULL,
    `task_id` CHAR(36) NULL,
    `user_id` CHAR(36) NOT NULL,
    `work_date` DATE NOT NULL,
    `hours` DECIMAL(4, 2) NOT NULL,
    `note` VARCHAR(500) NULL,
    `created_by` CHAR(36) NOT NULL,
    `updated_by` CHAR(36) NOT NULL,
    `version` INTEGER UNSIGNED NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_te_project_date`(`tenant_id`, `project_id`, `work_date`),
    INDEX `idx_te_user_date`(`tenant_id`, `user_id`, `work_date`),
    INDEX `idx_te_task`(`tenant_id`, `task_id`),
    INDEX `idx_te_project_user_date`(`tenant_id`, `project_id`, `user_id`, `work_date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `time_entry_daily_totals` (
    `tenant_id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `work_date` DATE NOT NULL,
    `total_hours` DECIMAL(5, 2) NOT NULL DEFAULT 0,
    `version` INTEGER UNSIGNED NOT NULL DEFAULT 0,
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_tedt_tenant_date`(`tenant_id`, `work_date`),
    PRIMARY KEY (`tenant_id`, `user_id`, `work_date`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `attachments` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `project_id` CHAR(36) NOT NULL,
    `uploader_id` CHAR(36) NOT NULL,
    `storage_key` VARCHAR(500) NOT NULL,
    `original_name` VARCHAR(255) NOT NULL,
    `mime_type` VARCHAR(120) NOT NULL,
    `size_bytes` BIGINT UNSIGNED NOT NULL,
    `sha256` CHAR(64) NULL,
    `status` VARCHAR(16) NOT NULL DEFAULT 'temp',
    `upload_completed_at` DATETIME(3) NULL,
    `expires_at` DATETIME(3) NULL,
    `activated_at` DATETIME(3) NULL,
    `deleted_at` DATETIME(3) NULL,
    `cleaned_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_att_project`(`tenant_id`, `project_id`, `status`),
    INDEX `idx_att_uploader`(`tenant_id`, `uploader_id`, `status`),
    INDEX `idx_att_expires`(`status`, `expires_at`),
    UNIQUE INDEX `uk_attachments_storage`(`storage_key`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `attachment_references` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `project_id` CHAR(36) NOT NULL,
    `attachment_id` CHAR(36) NOT NULL,
    `document_type` VARCHAR(20) NOT NULL,
    `document_id` CHAR(36) NOT NULL,
    `reference_type` VARCHAR(16) NOT NULL DEFAULT 'mount',
    `created_by` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_att_ref_doc`(`tenant_id`, `project_id`, `document_type`, `document_id`),
    INDEX `idx_att_ref_attachment`(`attachment_id`),
    UNIQUE INDEX `uk_att_ref`(`attachment_id`, `document_type`, `document_id`, `reference_type`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `notifications` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `type` VARCHAR(24) NOT NULL,
    `actor_id` CHAR(36) NULL,
    `project_id` CHAR(36) NOT NULL,
    `document_type` VARCHAR(20) NOT NULL,
    `document_id` CHAR(36) NOT NULL,
    `title_snapshot` VARCHAR(200) NULL,
    `body_snapshot` VARCHAR(500) NULL,
    `dedupe_key` VARCHAR(160) NOT NULL,
    `source_deleted_at` DATETIME(3) NULL,
    `read_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_notif_user_time`(`tenant_id`, `user_id`, `created_at`),
    INDEX `idx_notif_user_unread`(`tenant_id`, `user_id`, `read_at`),
    INDEX `idx_notif_type`(`tenant_id`, `user_id`, `type`),
    UNIQUE INDEX `uk_notifications_dedupe`(`tenant_id`, `user_id`, `dedupe_key`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `notification_preferences` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `type` VARCHAR(24) NOT NULL,
    `enabled` BOOLEAN NOT NULL DEFAULT true,
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `uk_notif_pref`(`tenant_id`, `user_id`, `type`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `weekly_reports` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `project_id` CHAR(36) NOT NULL,
    `period_start` DATE NOT NULL,
    `period_end` DATE NOT NULL,
    `content_md` MEDIUMTEXT NOT NULL,
    `stats_json` JSON NOT NULL,
    `ai_request_id` CHAR(36) NOT NULL,
    `provider_name` VARCHAR(120) NULL,
    `model` VARCHAR(120) NULL,
    `generated_by` CHAR(36) NOT NULL,
    `generated_at` DATETIME(3) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_reports_project_time`(`tenant_id`, `project_id`, `generated_at`),
    UNIQUE INDEX `uk_report_ai_request`(`ai_request_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ai_providers` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `base_url` VARCHAR(500) NOT NULL,
    `api_key_ciphertext` TEXT NOT NULL,
    `api_key_iv` VARCHAR(64) NOT NULL,
    `api_key_tag` VARCHAR(64) NOT NULL,
    `key_version` INTEGER UNSIGNED NOT NULL DEFAULT 1,
    `enabled` BOOLEAN NOT NULL DEFAULT true,
    `timeout_ms` INTEGER UNSIGNED NOT NULL DEFAULT 60000,
    `version` INTEGER UNSIGNED NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_ai_provider_enabled`(`tenant_id`, `enabled`),
    UNIQUE INDEX `uk_ai_provider_name`(`tenant_id`, `name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ai_feature_configs` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `feature` VARCHAR(32) NOT NULL,
    `enabled` BOOLEAN NOT NULL DEFAULT false,
    `provider_id` CHAR(36) NULL,
    `model` VARCHAR(120) NULL,
    `temperature` DECIMAL(3, 2) NULL,
    `max_output_tokens` INTEGER UNSIGNED NOT NULL DEFAULT 4096,
    `prompt_template` MEDIUMTEXT NULL,
    `version` INTEGER UNSIGNED NOT NULL DEFAULT 0,
    `updated_by` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_ai_feature_provider`(`provider_id`),
    UNIQUE INDEX `uk_ai_feature`(`tenant_id`, `feature`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ai_requests` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `project_id` CHAR(36) NULL,
    `source_requirement_id` CHAR(36) NULL,
    `source_version` INTEGER UNSIGNED NULL,
    `feature` VARCHAR(32) NOT NULL,
    `request_key` VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `request_params_json` JSON NOT NULL,
    `request_month` CHAR(7) NOT NULL,
    `uses_time_aggregation` BOOLEAN NOT NULL DEFAULT false,
    `status` VARCHAR(16) NOT NULL,
    `input_hash` CHAR(64) NOT NULL,
    `provider_id` CHAR(36) NULL,
    `feature_config_id` CHAR(36) NULL,
    `model` VARCHAR(120) NULL,
    `deadline_at` DATETIME(3) NOT NULL,
    `confirmed_at` DATETIME(3) NULL,
    `error_code` VARCHAR(64) NULL,
    `started_at` DATETIME(3) NULL,
    `finished_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_ai_req_status`(`tenant_id`, `status`, `created_at`),
    UNIQUE INDEX `uk_ai_request`(`tenant_id`, `user_id`, `feature`, `request_key`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ai_attempts` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `ai_request_id` CHAR(36) NOT NULL,
    `feature` VARCHAR(32) NOT NULL,
    `usage_month` CHAR(7) NOT NULL,
    `usage_timezone` VARCHAR(64) NOT NULL,
    `estimated_input_tokens` INTEGER UNSIGNED NOT NULL,
    `output_budget_tokens` INTEGER UNSIGNED NOT NULL,
    `provider_id` CHAR(36) NULL,
    `provider_label` VARCHAR(120) NULL,
    `attempt_no` INTEGER UNSIGNED NOT NULL,
    `status` VARCHAR(16) NOT NULL,
    `http_status` INTEGER NULL,
    `latency_ms` INTEGER UNSIGNED NULL,
    `started_at` DATETIME(3) NOT NULL,
    `finished_at` DATETIME(3) NULL,
    `prompt_tokens` INTEGER UNSIGNED NULL,
    `completion_tokens` INTEGER UNSIGNED NULL,
    `total_tokens` INTEGER UNSIGNED NULL,
    `estimated_usage` BOOLEAN NOT NULL DEFAULT false,
    `error_code` VARCHAR(64) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_ai_attempt_tenant_time`(`tenant_id`, `created_at`),
    INDEX `idx_ai_attempt_feature`(`tenant_id`, `feature`, `created_at`),
    UNIQUE INDEX `uk_ai_attempt`(`ai_request_id`, `attempt_no`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ai_usage_monthly` (
    `tenant_id` CHAR(36) NOT NULL,
    `month` CHAR(7) NOT NULL,
    `feature` VARCHAR(32) NOT NULL,
    `call_count` INTEGER UNSIGNED NOT NULL,
    `attempt_count` INTEGER UNSIGNED NOT NULL,
    `success_count` INTEGER UNSIGNED NOT NULL,
    `successful_call_count` INTEGER UNSIGNED NOT NULL,
    `prompt_tokens` BIGINT UNSIGNED NOT NULL,
    `completion_tokens` BIGINT UNSIGNED NOT NULL,
    `total_tokens` BIGINT UNSIGNED NOT NULL,
    `estimated_tokens` BIGINT UNSIGNED NOT NULL,
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    PRIMARY KEY (`tenant_id`, `month`, `feature`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `jobs` (
    `id` CHAR(36) NOT NULL,
    `type` VARCHAR(40) NOT NULL,
    `payload_json` JSON NOT NULL,
    `status` VARCHAR(16) NOT NULL,
    `run_at` DATETIME(3) NOT NULL,
    `locked_by` VARCHAR(64) NULL,
    `locked_at` DATETIME(3) NULL,
    `run_token` CHAR(36) NULL,
    `lease_expires_at` DATETIME(3) NULL,
    `attempts` INTEGER UNSIGNED NOT NULL DEFAULT 0,
    `max_attempts` INTEGER UNSIGNED NOT NULL DEFAULT 5,
    `last_error` TEXT NULL,
    `dedupe_key` VARCHAR(160) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_jobs_claim`(`status`, `run_at`),
    INDEX `idx_jobs_expiry`(`status`, `lease_expires_at`),
    UNIQUE INDEX `uk_jobs_dedupe`(`dedupe_key`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `idempotency_keys` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `scope` VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `key` VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `request_hash` CHAR(64) NOT NULL,
    `status` VARCHAR(16) NOT NULL,
    `response_json` JSON NULL,
    `expires_at` DATETIME(3) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_idem_expires`(`expires_at`),
    UNIQUE INDEX `uk_idem`(`tenant_id`, `user_id`, `scope`, `key`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `tenants` ADD CONSTRAINT `tenants_owner_user_id_fkey` FOREIGN KEY (`owner_user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `tenants` ADD CONSTRAINT `tenants_disabled_by_fkey` FOREIGN KEY (`disabled_by`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `tenant_members` ADD CONSTRAINT `tenant_members_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `tenant_members` ADD CONSTRAINT `tenant_members_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `invitations` ADD CONSTRAINT `invitations_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `invitations` ADD CONSTRAINT `invitations_created_by_fkey` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `invitations` ADD CONSTRAINT `invitations_used_by_fkey` FOREIGN KEY (`used_by`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `refresh_tokens` ADD CONSTRAINT `refresh_tokens_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `password_reset_tokens` ADD CONSTRAINT `password_reset_tokens_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `password_reset_tokens` ADD CONSTRAINT `password_reset_tokens_created_by_platform_admin_id_fkey` FOREIGN KEY (`created_by_platform_admin_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `tenant_settings` ADD CONSTRAINT `tenant_settings_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `audit_logs` ADD CONSTRAINT `audit_logs_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `audit_logs` ADD CONSTRAINT `audit_logs_actor_user_id_fkey` FOREIGN KEY (`actor_user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `projects` ADD CONSTRAINT `projects_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `projects` ADD CONSTRAINT `projects_leader_id_fkey` FOREIGN KEY (`leader_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `projects` ADD CONSTRAINT `projects_archived_by_fkey` FOREIGN KEY (`archived_by`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `projects` ADD CONSTRAINT `projects_created_by_fkey` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `project_members` ADD CONSTRAINT `project_members_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `project_members` ADD CONSTRAINT `project_members_project_id_fkey` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `project_members` ADD CONSTRAINT `project_members_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `project_member_periods` ADD CONSTRAINT `project_member_periods_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `project_member_periods` ADD CONSTRAINT `project_member_periods_project_id_fkey` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `project_member_periods` ADD CONSTRAINT `project_member_periods_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `requirements` ADD CONSTRAINT `requirements_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `requirements` ADD CONSTRAINT `requirements_project_id_fkey` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `requirements` ADD CONSTRAINT `requirements_iteration_id_fkey` FOREIGN KEY (`iteration_id`) REFERENCES `iterations`(`id`) ON DELETE SET NULL ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `requirements` ADD CONSTRAINT `requirements_assignee_id_fkey` FOREIGN KEY (`assignee_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `requirements` ADD CONSTRAINT `requirements_created_by_fkey` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `requirement_status_history` ADD CONSTRAINT `requirement_status_history_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `requirement_status_history` ADD CONSTRAINT `requirement_status_history_requirement_id_fkey` FOREIGN KEY (`requirement_id`) REFERENCES `requirements`(`id`) ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `requirement_status_history` ADD CONSTRAINT `requirement_status_history_actor_id_fkey` FOREIGN KEY (`actor_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `tasks` ADD CONSTRAINT `tasks_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `tasks` ADD CONSTRAINT `tasks_project_id_fkey` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `tasks` ADD CONSTRAINT `tasks_requirement_id_fkey` FOREIGN KEY (`requirement_id`) REFERENCES `requirements`(`id`) ON DELETE SET NULL ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `tasks` ADD CONSTRAINT `tasks_iteration_id_fkey` FOREIGN KEY (`iteration_id`) REFERENCES `iterations`(`id`) ON DELETE SET NULL ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `tasks` ADD CONSTRAINT `tasks_assignee_id_fkey` FOREIGN KEY (`assignee_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `tasks` ADD CONSTRAINT `tasks_created_by_fkey` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `task_status_history` ADD CONSTRAINT `task_status_history_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `task_status_history` ADD CONSTRAINT `task_status_history_project_id_fkey` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `task_status_history` ADD CONSTRAINT `task_status_history_actor_id_fkey` FOREIGN KEY (`actor_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `iterations` ADD CONSTRAINT `iterations_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `iterations` ADD CONSTRAINT `iterations_project_id_fkey` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `iterations` ADD CONSTRAINT `iterations_created_by_fkey` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `iteration_close_snapshots` ADD CONSTRAINT `iteration_close_snapshots_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `iteration_close_snapshots` ADD CONSTRAINT `iteration_close_snapshots_iteration_id_fkey` FOREIGN KEY (`iteration_id`) REFERENCES `iterations`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `iteration_close_snapshots` ADD CONSTRAINT `iteration_close_snapshots_closed_by_fkey` FOREIGN KEY (`closed_by`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `iteration_scope_events` ADD CONSTRAINT `iteration_scope_events_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `iteration_scope_events` ADD CONSTRAINT `iteration_scope_events_actor_id_fkey` FOREIGN KEY (`actor_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `comments` ADD CONSTRAINT `comments_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `comments` ADD CONSTRAINT `comments_project_id_fkey` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `comments` ADD CONSTRAINT `comments_author_id_fkey` FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `comments` ADD CONSTRAINT `comments_deleted_by_fkey` FOREIGN KEY (`deleted_by`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `mentions` ADD CONSTRAINT `mentions_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `mentions` ADD CONSTRAINT `mentions_comment_id_fkey` FOREIGN KEY (`comment_id`) REFERENCES `comments`(`id`) ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `mentions` ADD CONSTRAINT `mentions_mentioned_user_id_fkey` FOREIGN KEY (`mentioned_user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `time_entries` ADD CONSTRAINT `time_entries_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `time_entries` ADD CONSTRAINT `time_entries_project_id_fkey` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `time_entries` ADD CONSTRAINT `time_entries_task_id_fkey` FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `time_entries` ADD CONSTRAINT `time_entries_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `time_entries` ADD CONSTRAINT `time_entries_created_by_fkey` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `time_entries` ADD CONSTRAINT `time_entries_updated_by_fkey` FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `time_entry_daily_totals` ADD CONSTRAINT `time_entry_daily_totals_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `time_entry_daily_totals` ADD CONSTRAINT `time_entry_daily_totals_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `attachments` ADD CONSTRAINT `attachments_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `attachments` ADD CONSTRAINT `attachments_project_id_fkey` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `attachments` ADD CONSTRAINT `attachments_uploader_id_fkey` FOREIGN KEY (`uploader_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `attachment_references` ADD CONSTRAINT `attachment_references_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `attachment_references` ADD CONSTRAINT `attachment_references_project_id_fkey` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `attachment_references` ADD CONSTRAINT `attachment_references_attachment_id_fkey` FOREIGN KEY (`attachment_id`) REFERENCES `attachments`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `attachment_references` ADD CONSTRAINT `attachment_references_created_by_fkey` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `notifications` ADD CONSTRAINT `notifications_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `notifications` ADD CONSTRAINT `notifications_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `notifications` ADD CONSTRAINT `notifications_actor_id_fkey` FOREIGN KEY (`actor_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `notifications` ADD CONSTRAINT `notifications_project_id_fkey` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `notification_preferences` ADD CONSTRAINT `notification_preferences_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `notification_preferences` ADD CONSTRAINT `notification_preferences_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `weekly_reports` ADD CONSTRAINT `weekly_reports_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `weekly_reports` ADD CONSTRAINT `weekly_reports_project_id_fkey` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `weekly_reports` ADD CONSTRAINT `weekly_reports_ai_request_id_fkey` FOREIGN KEY (`ai_request_id`) REFERENCES `ai_requests`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `weekly_reports` ADD CONSTRAINT `weekly_reports_generated_by_fkey` FOREIGN KEY (`generated_by`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `ai_providers` ADD CONSTRAINT `ai_providers_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `ai_feature_configs` ADD CONSTRAINT `ai_feature_configs_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `ai_feature_configs` ADD CONSTRAINT `ai_feature_configs_provider_id_fkey` FOREIGN KEY (`provider_id`) REFERENCES `ai_providers`(`id`) ON DELETE SET NULL ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `ai_feature_configs` ADD CONSTRAINT `ai_feature_configs_updated_by_fkey` FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `ai_requests` ADD CONSTRAINT `ai_requests_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `ai_requests` ADD CONSTRAINT `ai_requests_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `ai_requests` ADD CONSTRAINT `ai_requests_project_id_fkey` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `ai_requests` ADD CONSTRAINT `ai_requests_provider_id_fkey` FOREIGN KEY (`provider_id`) REFERENCES `ai_providers`(`id`) ON DELETE SET NULL ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `ai_requests` ADD CONSTRAINT `ai_requests_feature_config_id_fkey` FOREIGN KEY (`feature_config_id`) REFERENCES `ai_feature_configs`(`id`) ON DELETE SET NULL ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `ai_attempts` ADD CONSTRAINT `ai_attempts_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `ai_attempts` ADD CONSTRAINT `ai_attempts_ai_request_id_fkey` FOREIGN KEY (`ai_request_id`) REFERENCES `ai_requests`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `ai_attempts` ADD CONSTRAINT `ai_attempts_provider_id_fkey` FOREIGN KEY (`provider_id`) REFERENCES `ai_providers`(`id`) ON DELETE SET NULL ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `ai_usage_monthly` ADD CONSTRAINT `ai_usage_monthly_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `idempotency_keys` ADD CONSTRAINT `idempotency_keys_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `idempotency_keys` ADD CONSTRAINT `idempotency_keys_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- Native checks required by the logical model; Prisma cannot express these checks.
ALTER TABLE `iteration_scope_events` ADD CONSTRAINT `ck_scope_subject` CHECK (
  (`object_type` = 'task' AND `task_id` IS NOT NULL AND `requirement_id` IS NULL) OR
  (`object_type` = 'requirement' AND `requirement_id` IS NOT NULL AND `task_id` IS NULL)
);
ALTER TABLE `time_entries` ADD CONSTRAINT `ck_time_hours_positive` CHECK (`hours` > 0);
ALTER TABLE `tasks` ADD CONSTRAINT `ck_task_estimate_positive` CHECK (`estimate_hours` IS NULL OR `estimate_hours` > 0);
