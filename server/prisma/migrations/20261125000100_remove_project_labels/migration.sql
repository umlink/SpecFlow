-- Keep valid task and requirement write receipts replayable after the response schemas shrink.
DELETE FROM `idempotency_keys` WHERE `scope` = 'label.create';

UPDATE `idempotency_keys`
SET `response_json` = JSON_REMOVE(`response_json`, '$.labels', '$.task.labels', '$.requirement.labels')
WHERE `scope` IN ('task.create', 'requirement.create', 'requirement.update', 'developer.task.complete', 'developer.task.state')
  AND JSON_CONTAINS_PATH(`response_json`, 'one', '$.labels', '$.task.labels', '$.requirement.labels') = 1;

-- A developer task import commits up to eight tasks in a single receipt.
UPDATE `idempotency_keys`
SET `response_json` = JSON_REMOVE(
  `response_json`,
  '$.createdTasks[0].labels', '$.createdTasks[1].labels', '$.createdTasks[2].labels', '$.createdTasks[3].labels',
  '$.createdTasks[4].labels', '$.createdTasks[5].labels', '$.createdTasks[6].labels', '$.createdTasks[7].labels'
)
WHERE `scope` = 'developer.tasks.create'
  AND JSON_CONTAINS_PATH(`response_json`, 'one', '$.createdTasks[*].labels') = 1;

DROP TABLE `requirement_labels`, `task_labels`, `project_labels`;
