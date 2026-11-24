UPDATE `defects`
SET `documents_json` = JSON_REMOVE(
  `documents_json`, '$.reproStepsMd', '$.actualMd', '$.expectedMd', '$.environmentMd'
)
WHERE JSON_CONTAINS_PATH(
  `documents_json`, 'one', '$.reproStepsMd', '$.actualMd', '$.expectedMd', '$.environmentMd'
);

ALTER TABLE `defects`
  DROP COLUMN `repro_steps_md`,
  DROP COLUMN `actual_md`,
  DROP COLUMN `expected_md`,
  DROP COLUMN `environment_md`;
