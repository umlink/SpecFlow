DELETE FROM `idempotency_keys`
WHERE JSON_CONTAINS_PATH(
  `response_json`, 'one',
  '$.task.hasCloseSnapshot',
  '$.requirement.hasCloseSnapshot',
  '$.createdTasks[*].hasCloseSnapshot'
) = 1;
