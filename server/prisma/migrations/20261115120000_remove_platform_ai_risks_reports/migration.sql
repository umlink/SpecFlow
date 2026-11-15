-- Stop old application writers before applying: MySQL DDL implicitly commits.
-- Keep formal tasks/cases, their creation audits, source snapshots and file references.
DELETE FROM `notifications` WHERE `type`='weekly_report' OR `document_type`='weekly_report';
DELETE FROM `notification_preferences` WHERE `type`='weekly_report';
UPDATE `tenant_settings` SET `notification_defaults`=JSON_REMOVE(`notification_defaults`, '$.weekly_report');
DELETE FROM `audit_logs` WHERE `object_type`='weekly_report'
  OR `action` IN ('weekly_report.create','weekly_report.delete','ai.settings.update',
    'ai.provider.create','ai.provider.update','ai.provider.delete','ai.feature.update');
DELETE FROM `idempotency_keys` WHERE `scope` IN ('weekly-report.delete',
  'requirement.analysis.create','ai.assistant.message','ai.assistant.confirm',
  'ai.breakdown.confirm','testing.generation.confirm','ai.provider.create','ai.provider.delete');
DROP TABLE `weekly_reports`;
ALTER TABLE `requirement_source_snapshots`
  DROP FOREIGN KEY `requirement_source_snapshots_request_id_fkey`,
  DROP COLUMN `request_id`;
ALTER TABLE `requirements`
  DROP FOREIGN KEY `requirements_last_test_generation_snapshot_fkey`,
  DROP COLUMN `last_test_generation_snapshot_id`;
DROP TABLE `requirement_ai_messages`;
DROP TABLE `requirement_ai_conversations`;
DROP TABLE `ai_attempts`;
DROP TABLE `ai_requests`;
DROP TABLE `ai_feature_configs`;
DROP TABLE `ai_providers`;
DROP TABLE `ai_usage_monthly`;
ALTER TABLE `tenant_settings`
  DROP COLUMN `ai_enabled`, DROP COLUMN `ai_monthly_quota`,
  DROP COLUMN `allow_time_aggregation_external`,
  DROP COLUMN `risk_overload_task_count`, DROP COLUMN `risk_overload_hours`,
  DROP COLUMN `risk_due_soon_days`, DROP COLUMN `risk_completion_threshold`,
  DROP COLUMN `risk_overtime_multiplier`;
