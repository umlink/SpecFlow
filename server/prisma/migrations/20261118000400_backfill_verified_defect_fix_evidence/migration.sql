-- The original fix callback wrote the same timestamp to the defect and its status entry.
UPDATE `defect_status_histories` history
INNER JOIN `defects` defect
  ON defect.id = history.defect_id AND defect.tenant_id = history.tenant_id
  AND defect.project_id = history.project_id AND defect.latest_ci_reported_at = history.created_at
SET history.action = 'fix_available',
    history.evidence = JSON_OBJECT(
      'commitSha', defect.latest_commit_sha,
      'branch', defect.latest_branch,
      'pullRequestUrl', defect.latest_pull_request_url,
      'ciRunUrl', defect.latest_ci_run_url,
      'clientName', defect.latest_ci_client_name,
      'checks', JSON_ARRAY()
    )
WHERE history.action = 'transition' AND history.evidence IS NULL
  AND history.from_status IN ('in_progress', 'reopened')
  AND history.to_status = 'ready_for_retest' AND history.resolution = 'fixed'
  AND history.source IN ('ci', 'mcp', 'developer-rest');
