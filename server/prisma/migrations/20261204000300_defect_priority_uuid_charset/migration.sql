-- UUID parameters are ASCII so each target can use its own Unicode table collation.
DROP PROCEDURE IF EXISTS specflow_edit_defect_priority;

-- The service holds the authorized project's and defect's locks and owns commit.
CREATE PROCEDURE specflow_edit_defect_priority(
  IN p_tenant_id CHAR(36) CHARACTER SET ascii,
  IN p_project_id CHAR(36) CHARACTER SET ascii,
  IN p_defect_id CHAR(36) CHARACTER SET ascii,
  IN p_version INT UNSIGNED,
  IN p_priority VARCHAR(8),
  IN p_actor_id CHAR(36) CHARACTER SET ascii,
  IN p_source VARCHAR(16),
  IN p_history_id CHAR(36) CHARACTER SET ascii,
  IN p_audit_id CHAR(36) CHARACTER SET ascii
)
SQL SECURITY INVOKER
MODIFIES SQL DATA
BEGIN
  DECLARE v_updated INT;

  UPDATE defects
  SET priority = p_priority,
      version = version + 1,
      updated_at = UTC_TIMESTAMP(3)
  WHERE id = p_defect_id AND tenant_id = p_tenant_id AND project_id = p_project_id
    AND version = p_version AND status <> 'closed';

  SET v_updated = ROW_COUNT();

  IF v_updated = 1 THEN
    INSERT INTO defect_status_histories (
      id, tenant_id, project_id, defect_id, defect_version, from_status, to_status,
      action, actor_id, source
    )
    SELECT p_history_id, tenant_id, project_id, id, version, status, status,
      'edit', p_actor_id, p_source
    FROM defects WHERE id = p_defect_id;

    INSERT INTO audit_logs (
      id, tenant_id, actor_user_id, action, object_type, object_id, result, metadata
    )
    VALUES (
      p_audit_id, p_tenant_id, p_actor_id, 'defect.update', 'defect',
      p_defect_id, 'success', JSON_OBJECT()
    );
  END IF;

  SELECT v_updated AS updated;
END;
