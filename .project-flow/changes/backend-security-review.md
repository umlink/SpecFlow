# BE-22 backend security and scenario review

## Scope

API 1, B01/B02/B08/B09/B10/B11, AC075/078/093/094/098/100/102/103 and all ST01-56. Actual current authorization, list/count/CSV isolation, deleted-resource replay, CSRF aliases, parent/document/reference locks. No mocked database or JWT role authority.

## Changes

Ten real Fastify/MySQL cross-module regressions passed: tokenVersion/family, forged JWT roles/current DB grants, scoped list/count/search/CSV/formula safety, personal-time dimensions/CSV refusal, deleted-comment replay, disable/restore invalidation, encoded aliases/Origin/CSRF.

Fixed storage-stream handoff errors during final DB reauthorization: listeners attach immediately; already failed streams become sanitized 503 and release capacity. Its targeted test passed 1/1 (6.77s); 12 other attachment tests were skipped in that targeted command. Job retention cutoff is clamped to no later than current time minus seven days.

## Contract and data

No new route/table/migration. Evidence: security-regression-results.json and backend-state-scenarios.json. Module verified means a related actual module self-test passed; partial explicitly lists an unverified precise combination. Full-suite green does not invent missing assertions.

## Tasks

Review guards and scope -> real regression/fixes -> all 56 scenario mappings -> final consolidated JSON -> retain frontend/cloud/load limitations.

## Results

New security regression JSON: 10/10, success=true. Targeted stream failure: 1/1. Global typecheck and scoped lint passed before final root quality gate. Dedicated krflow_test/CynosDB8.0.30 only; fixtures cleaned without reset/drop. Docker multi-replica, MySQL8.4, real Qiniu/model, 50-tenant full load and browser cross-tab behavior have not been verified.
Coverage: 54 scenarios have backend evidence: 38 existing related module mappings and 16 newly verified exact backend combinations (14 added tests). ST-21/ST-29 browser portions remain partial. This is NOT 56 complete frontend/cloud/load acceptances.

| Scenario | Backend evidence             | Exact limit                                                                                         |
| -------- | ---------------------------- | --------------------------------------------------------------------------------------------------- |
| ST-01    | verified_by_module_self_test | Related real HTTP/MySQL module self-test passed. Root consolidated run is recorded separately.      |
| ST-02    | verified_by_module_self_test | Exact extra cross-module HTTP assertions passed in security-regression-results.json (10/10).        |
| ST-03    | verified_by_module_self_test | Exact extra cross-module HTTP assertions passed in security-regression-results.json (10/10).        |
| ST-04    | verified_by_module_self_test | Related real HTTP/MySQL module self-test passed. Root consolidated run is recorded separately.      |
| ST-05 | verified_by_module_self_test | Exact backend regression: work-item-scenarios-results.json; frontend/cloud/load separate. |
| ST-06 | verified_by_module_self_test | Exact backend regression: work-item-scenarios-results.json; frontend/cloud/load separate. |
| ST-07 | verified_by_module_self_test | Exact backend regression: work-item-scenarios-results.json; frontend/cloud/load separate. |
| ST-08    | verified_by_module_self_test | Related real HTTP/MySQL module self-test passed. Root consolidated run is recorded separately.      |
| ST-09    | verified_by_module_self_test | Related real HTTP/MySQL module self-test passed. Root consolidated run is recorded separately.      |
| ST-10 | verified_by_module_self_test | Exact backend regression: work-item-write-regression-final-results.json; frontend/cloud/load separate. |
| ST-11 | verified_by_module_self_test | Exact backend regression: work-item-write-regression-final-results.json; frontend/cloud/load separate. |
| ST-12    | verified_by_module_self_test | Related real HTTP/MySQL module self-test passed. Root consolidated run is recorded separately.      |
| ST-13 | verified_by_module_self_test | Exact backend regression: workspace-scenarios-results.json; frontend/cloud/load separate. |
| ST-14 | verified_by_module_self_test | Exact backend regression: workspace-scenarios-results.json; frontend/cloud/load separate. |
| ST-15    | verified_by_module_self_test | Related real HTTP/MySQL module self-test passed. Root consolidated run is recorded separately.      |
| ST-16    | verified_by_module_self_test | Related real HTTP/MySQL module self-test passed. Root consolidated run is recorded separately.      |
| ST-17    | verified_by_module_self_test | Related real HTTP/MySQL module self-test passed. Root consolidated run is recorded separately.      |
| ST-18    | verified_by_module_self_test | Related real HTTP/MySQL module self-test passed. Root consolidated run is recorded separately.      |
| ST-19    | verified_by_module_self_test | Related real HTTP/MySQL module self-test passed. Root consolidated run is recorded separately.      |
| ST-20    | verified_by_module_self_test | Related real HTTP/MySQL module self-test passed. Root consolidated run is recorded separately.      |
| ST-21    | partial                      | Backend scope/invalidation tested; stale UI response after navigation is frontend pending.          |
| ST-22    | verified_by_module_self_test | Related real HTTP/MySQL module self-test passed. Root consolidated run is recorded separately.      |
| ST-23    | verified_by_module_self_test | Related real HTTP/MySQL module self-test passed. Root consolidated run is recorded separately.      |
| ST-24    | verified_by_module_self_test | Related real HTTP/MySQL module self-test passed. Root consolidated run is recorded separately.      |
| ST-25    | verified_by_module_self_test | Related real HTTP/MySQL module self-test passed. Root consolidated run is recorded separately.      |
| ST-26    | verified_by_module_self_test | Exact extra cross-module HTTP assertions passed in security-regression-results.json (10/10).        |
| ST-27    | verified_by_module_self_test | Related real HTTP/MySQL module self-test passed. Root consolidated run is recorded separately.      |
| ST-28    | verified_by_module_self_test | Related real HTTP/MySQL module self-test passed. Root consolidated run is recorded separately.      |
| ST-29    | partial                      | Backend refresh race tested; cross-tab lock and unknown response are frontend pending.              |
| ST-30    | verified_by_module_self_test | Related real HTTP/MySQL module self-test passed. Root consolidated run is recorded separately.      |
| ST-31 | verified_by_module_self_test | Exact backend regression: workspace-scenarios-results.json; frontend/cloud/load separate. |
| ST-32    | verified_by_module_self_test | Related real HTTP/MySQL module self-test passed. Root consolidated run is recorded separately.      |
| ST-33    | verified_by_module_self_test | Related real HTTP/MySQL module self-test passed. Root consolidated run is recorded separately.      |
| ST-34 | verified_by_module_self_test | Exact backend regression: work-item-write-regression-final-results.json; frontend/cloud/load separate. |
| ST-35 | verified_by_module_self_test | Exact backend regression: work-item-scenarios-results.json; frontend/cloud/load separate. |
| ST-36    | verified_by_module_self_test | Related real HTTP/MySQL module self-test passed. Root consolidated run is recorded separately.      |
| ST-37    | verified_by_module_self_test | Related real HTTP/MySQL module self-test passed. Root consolidated run is recorded separately.      |
| ST-38    | verified_by_module_self_test | Related real HTTP/MySQL module self-test passed. Root consolidated run is recorded separately.      |
| ST-39    | verified_by_module_self_test | Related real HTTP/MySQL module self-test passed. Root consolidated run is recorded separately.      |
| ST-40    | verified_by_module_self_test | Related real HTTP/MySQL module self-test passed. Root consolidated run is recorded separately.      |
| ST-41    | verified_by_module_self_test | Related real HTTP/MySQL module self-test passed. Root consolidated run is recorded separately.      |
| ST-42    | verified_by_module_self_test | Related real HTTP/MySQL module self-test passed. Root consolidated run is recorded separately.      |
| ST-43    | verified_by_module_self_test | Related real HTTP/MySQL module self-test passed. Root consolidated run is recorded separately.      |
| ST-44 | verified_by_module_self_test | Exact backend regression: work-item-scenarios-results.json; frontend/cloud/load separate. |
| ST-45    | verified_by_module_self_test | Related real HTTP/MySQL module self-test passed. Root consolidated run is recorded separately.      |
| ST-46    | verified_by_module_self_test | Related real HTTP/MySQL module self-test passed. Root consolidated run is recorded separately.      |
| ST-47    | verified_by_module_self_test | Exact extra cross-module HTTP assertions passed in security-regression-results.json (10/10).        |
| ST-48 | verified_by_module_self_test | Exact backend regression: work-item-scenarios-results.json; frontend/cloud/load separate. |
| ST-49 | verified_by_module_self_test | Exact backend regression: work-item-scenarios-results.json; frontend/cloud/load separate. |
| ST-50 | verified_by_module_self_test | Exact backend regression: work-item-scenarios-results.json; frontend/cloud/load separate. |
| ST-51 | verified_by_module_self_test | Exact backend regression: work-item-scenarios-results.json; frontend/cloud/load separate. |
| ST-52    | verified_by_module_self_test | Related real HTTP/MySQL module self-test passed. Root consolidated run is recorded separately.      |
| ST-53    | verified_by_module_self_test | Related real HTTP/MySQL module self-test passed. Root consolidated run is recorded separately.      |
| ST-54 | verified_by_module_self_test | Exact backend regression: carried-task-facts-results.json; frontend/cloud/load separate. |
| ST-55    | verified_by_module_self_test | Related real HTTP/MySQL module self-test passed. Root consolidated run is recorded separately.      |
| ST-56    | verified_by_module_self_test | Related real HTTP/MySQL module self-test passed. Root consolidated run is recorded separately.      |

Final full suite: 238 passed / 2 opt-in skipped / 0 failed. Added 14 targeted tests cover 16 previously partial backend combinations, with separate reports; changed write/query paths were rerun after source stabilized. See [final delivery](backend-delivery.md) and [final validation](../evidence/backend-final-validation.json). Two concurrent-capacity followup failures remain preserved; later isolated and final-source regressions passed. Engine metadata confirms an INSERT gap deadlock but cannot identify either old request. Existing finite DB retries now cover 13 further work-item/iteration write entries, and sanitized database-conflict codes include requestId.
