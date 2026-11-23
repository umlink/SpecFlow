CREATE TEMPORARY TABLE `iteration_attachment_ids` (
  `id` CHAR(36) NOT NULL PRIMARY KEY
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

START TRANSACTION;

INSERT INTO `iteration_attachment_ids` (`id`)
SELECT DISTINCT `attachment_id`
FROM `attachment_references`
WHERE `document_type` = 'iteration';

DELETE FROM `attachment_references` WHERE `document_type` = 'iteration';

DELETE candidate FROM `iteration_attachment_ids` candidate
INNER JOIN `attachment_references` ref ON ref.attachment_id = candidate.id;

UPDATE `attachments` attachment
INNER JOIN `iteration_attachment_ids` candidate ON candidate.id = attachment.id
SET attachment.status = 'deleted', attachment.deleted_at = UTC_TIMESTAMP(3),
    attachment.updated_at = UTC_TIMESTAMP(3)
WHERE attachment.status <> 'deleted';

INSERT INTO `jobs` (`id`, `type`, `payload_json`, `status`, `run_at`, `dedupe_key`, `created_at`, `updated_at`)
SELECT UUID(), 'attachment_delete_retry', JSON_OBJECT('attachmentId', attachment.id), 'pending',
       UTC_TIMESTAMP(3), CONCAT('attachment.delete.', attachment.id), UTC_TIMESTAMP(3), UTC_TIMESTAMP(3)
FROM `iteration_attachment_ids` candidate
INNER JOIN `attachments` attachment ON attachment.id = candidate.id
WHERE attachment.cleaned_at IS NULL
ON DUPLICATE KEY UPDATE status = 'pending', run_at = UTC_TIMESTAMP(3), attempts = 0,
  run_token = NULL, locked_by = NULL, locked_at = NULL, lease_expires_at = NULL,
  last_error = NULL, updated_at = UTC_TIMESTAMP(3);

COMMIT;

DROP TEMPORARY TABLE `iteration_attachment_ids`;
