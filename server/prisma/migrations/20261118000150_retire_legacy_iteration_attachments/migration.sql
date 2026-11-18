CREATE TEMPORARY TABLE `legacy_iteration_attachment_ids` (
  `id` CHAR(36) NOT NULL PRIMARY KEY
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

START TRANSACTION;

INSERT INTO `legacy_iteration_attachment_ids` (`id`)
SELECT DISTINCT ref.attachment_id
FROM `attachment_references` ref
INNER JOIN `iterations` iteration
  ON iteration.id = ref.document_id AND iteration.tenant_id = ref.tenant_id
  AND iteration.project_id = ref.project_id
WHERE ref.document_type = 'iteration' AND iteration.status IN ('planned', 'active', 'completed');

DELETE ref FROM `attachment_references` ref
INNER JOIN `iterations` iteration
  ON iteration.id = ref.document_id AND iteration.tenant_id = ref.tenant_id
  AND iteration.project_id = ref.project_id
WHERE ref.document_type = 'iteration' AND iteration.status IN ('planned', 'active', 'completed');

DELETE candidate FROM `legacy_iteration_attachment_ids` candidate
INNER JOIN `attachment_references` ref ON ref.attachment_id = candidate.id;

UPDATE `attachments` attachment
INNER JOIN `legacy_iteration_attachment_ids` candidate ON candidate.id = attachment.id
SET attachment.status = 'deleted', attachment.deleted_at = UTC_TIMESTAMP(3),
    attachment.updated_at = UTC_TIMESTAMP(3)
WHERE attachment.status <> 'deleted';

INSERT INTO `jobs` (`id`, `type`, `payload_json`, `status`, `run_at`, `dedupe_key`, `created_at`, `updated_at`)
SELECT UUID(), 'attachment_delete_retry', JSON_OBJECT('attachmentId', id), 'pending',
       UTC_TIMESTAMP(3), CONCAT('attachment.delete.', id), UTC_TIMESTAMP(3), UTC_TIMESTAMP(3)
FROM `legacy_iteration_attachment_ids`
ON DUPLICATE KEY UPDATE status = 'pending', run_at = UTC_TIMESTAMP(3), attempts = 0,
  run_token = NULL, locked_by = NULL, locked_at = NULL, lease_expires_at = NULL,
  last_error = NULL, updated_at = UTC_TIMESTAMP(3);

COMMIT;

DROP TEMPORARY TABLE `legacy_iteration_attachment_ids`;
