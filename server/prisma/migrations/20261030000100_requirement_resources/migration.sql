-- AlterTable
ALTER TABLE `requirements` ADD COLUMN `prd_version` INTEGER UNSIGNED NOT NULL DEFAULT 0,
    ADD COLUMN `resource_version` INTEGER UNSIGNED NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE `attachments` ADD COLUMN `intended_requirement_id` CHAR(36) NULL,
    ADD COLUMN `purpose` VARCHAR(32) NOT NULL DEFAULT 'general';

-- CreateTable
CREATE TABLE `requirement_resources` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `project_id` CHAR(36) NOT NULL,
    `requirement_id` CHAR(36) NOT NULL,
    `category` VARCHAR(16) NOT NULL,
    `node_type` VARCHAR(16) NOT NULL,
    `parent_id` CHAR(36) NULL,
    `name` VARCHAR(200) NOT NULL,
    `normalized_name` VARCHAR(200) NOT NULL,
    `sort_order` INTEGER NOT NULL DEFAULT 0,
    `attachment_id` CHAR(36) NULL,
    `content_revision` INTEGER UNSIGNED NOT NULL DEFAULT 1,
    `version` INTEGER UNSIGNED NOT NULL DEFAULT 1,
    `created_by` CHAR(36) NOT NULL,
    `updated_by` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_resource_tree`(`tenant_id`, `project_id`, `requirement_id`, `category`, `parent_id`, `sort_order`, `id`),
    INDEX `idx_resource_attachment`(`attachment_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `requirement_ai_conversations` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `project_id` CHAR(36) NOT NULL,
    `requirement_id` CHAR(36) NOT NULL,
    `owner_id` CHAR(36) NOT NULL,
    `title` VARCHAR(200) NOT NULL,
    `version` INTEGER UNSIGNED NOT NULL DEFAULT 1,
    `next_sequence` INTEGER UNSIGNED NOT NULL DEFAULT 1,
    `in_flight_request_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `deleted_at` DATETIME(3) NULL,

    UNIQUE INDEX `uq_conversation_request`(`in_flight_request_id`),
    INDEX `idx_conversation_list`(`tenant_id`, `project_id`, `requirement_id`, `owner_id`, `deleted_at`, `updated_at`, `id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `requirement_ai_messages` (
    `id` CHAR(36) NOT NULL,
    `conversation_id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `project_id` CHAR(36) NOT NULL,
    `sequence` INTEGER UNSIGNED NOT NULL,
    `role` VARCHAR(16) NOT NULL,
    `content_md` MEDIUMTEXT NOT NULL,
    `ai_request_id` CHAR(36) NULL,
    `reply_to_id` CHAR(36) NULL,
    `status` VARCHAR(16) NOT NULL,
    `source_manifest_json` JSON NULL,
    `context_hash` CHAR(64) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `completed_at` DATETIME(3) NULL,

    INDEX `idx_message_request`(`ai_request_id`),
    UNIQUE INDEX `uq_conversation_sequence`(`conversation_id`, `sequence`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `requirement_preview_tickets` (
    `id` CHAR(36) NOT NULL,
    `token_hash` CHAR(64) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `project_id` CHAR(36) NOT NULL,
    `requirement_id` CHAR(36) NOT NULL,
    `resource_id` CHAR(36) NOT NULL,
    `content_revision` INTEGER UNSIGNED NOT NULL,
    `actor_id` CHAR(36) NOT NULL,
    `session_id` CHAR(36) NOT NULL,
    `token_version` INTEGER UNSIGNED NOT NULL,
    `expires_at` DATETIME(3) NOT NULL,
    `consumed_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `uq_preview_token`(`token_hash`),
    INDEX `idx_preview_expiry`(`expires_at`),
    INDEX `idx_preview_resource`(`requirement_id`, `resource_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `requirement_resources` ADD CONSTRAINT `requirement_resources_requirement_id_fkey` FOREIGN KEY (`requirement_id`) REFERENCES `requirements`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `requirement_ai_conversations` ADD CONSTRAINT `requirement_ai_conversations_requirement_id_fkey` FOREIGN KEY (`requirement_id`) REFERENCES `requirements`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `requirement_ai_messages` ADD CONSTRAINT `requirement_ai_messages_conversation_id_fkey` FOREIGN KEY (`conversation_id`) REFERENCES `requirement_ai_conversations`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
