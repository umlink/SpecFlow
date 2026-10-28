# BE-22 backend security and scenario review

## Scope

API 1, B01/B02/B08/B09/B10/B11, AC075/078/093/094/098/100/102/103 and all ST01-56. Actual current authorization, list/count/CSV isolation, deleted-resource replay, CSRF aliases, parent/document/reference locks. No mocked database or JWT role authority.

## Changes

Seven real Fastify/MySQL cross-module regressions passed: tokenVersion/family, forged JWT roles/current DB grants, scoped list/count/search/CSV/formula safety, personal-time dimensions/CSV refusal, deleted-comment replay, disable/restore invalidation, encoded aliases/Origin/CSRF.

Fixed storage-stream handoff errors during final DB reauthorization: listeners attach immediately; already failed streams become sanitized 503 and release capacity. Its targeted test passed 1/1 (6.77s); 12 other attachment tests were skipped in that targeted command. Job retention cutoff is clamped to no later than current time minus seven days.

## Contract and data

No new route/table/migration. Evidence: security-regression-results.json and backend-state-scenarios.json. Module verified means a related actual module self-test passed; partial explicitly lists an unverified precise combination. Full-suite green does not invent missing assertions.

## Tasks

Review guards and scope -> real regression/fixes -> all 56 scenario mappings -> root consolidated JSON -> retain frontend/cloud/load limitations.

## Results

New security regression JSON: 7/7, success=true. Targeted stream failure: 1/1. Global typecheck and scoped lint passed before final root quality gate. Dedicated krflow_test/CynosDB8.0.30 only; fixtures cleaned without reset/drop. Docker multi-replica, MySQL8.4, real Qiniu/model, 50-tenant full load and browser cross-tab behavior have not been verified.
Coverage: 34 related module verified; 22 partial combinations. This is NOT 56 complete scenario acceptances.

| Scenario | Backend evidence             | Exact limit                                                                                         |
| -------- | ---------------------------- | --------------------------------------------------------------------------------------------------- |
| ST-01    | verified_by_module_self_test | Related real HTTP/MySQL module self-test passed. Root consolidated run is recorded separately.      |
| ST-02    | partial                      | Direct completion while linked tasks execute not asserted end-to-end.                               |
| ST-03    | partial                      | Existing task continuation after cancellation is not independently asserted.                        |
| ST-04    | verified_by_module_self_test | Related real HTTP/MySQL module self-test passed. Root consolidated run is recorded separately.      |
| ST-05    | partial                      | Unrelated active iteration plus standalone old task reopen combination pending.                     |
| ST-06    | partial                      | Standalone task retaining its active iteration branch pending.                                      |
| ST-07    | partial                      | Direct active-to-planned HTTP rejection pending.                                                    |
| ST-08    | verified_by_module_self_test | Related real HTTP/MySQL module self-test passed. Root consolidated run is recorded separately.      |
| ST-09    | verified_by_module_self_test | Related real HTTP/MySQL module self-test passed. Root consolidated run is recorded separately.      |
| ST-10    | partial                      | Logging time while completed, then reopening, exact ordering pending.                               |
| ST-11    | partial                      | Late-start and cross-timezone overrun full curve fixture pending.                                   |
| ST-12    | verified_by_module_self_test | Related real HTTP/MySQL module self-test passed. Root consolidated run is recorded separately.      |
| ST-13    | partial                      | Tenant reenable plus a separately disabled member full combination pending.                         |
| ST-14    | partial                      | Owner invitation expiring exactly during disabled interval pending.                                 |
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
| ST-26    | partial                      | Other-tenant actual unread fixture for read-all isolation pending.                                  |
| ST-27    | verified_by_module_self_test | Related real HTTP/MySQL module self-test passed. Root consolidated run is recorded separately.      |
| ST-28    | verified_by_module_self_test | Related real HTTP/MySQL module self-test passed. Root consolidated run is recorded separately.      |
| ST-29    | partial                      | Backend refresh race tested; cross-tab lock and unknown response are frontend pending.              |
| ST-30    | verified_by_module_self_test | Related real HTTP/MySQL module self-test passed. Root consolidated run is recorded separately.      |
| ST-31    | partial                      | Ordinary pending acceptance versus revocation precise race pending.                                 |
| ST-32    | verified_by_module_self_test | Related real HTTP/MySQL module self-test passed. Root consolidated run is recorded separately.      |
| ST-33    | verified_by_module_self_test | Related real HTTP/MySQL module self-test passed. Root consolidated run is recorded separately.      |
| ST-34    | partial                      | Both transactions taking old consistent reads before service-level start pending.                   |
| ST-35    | partial                      | Snapshot reopen/move plus concurrent delete/time-entry insertion pending.                           |
| ST-36    | verified_by_module_self_test | Related real HTTP/MySQL module self-test passed. Root consolidated run is recorded separately.      |
| ST-37    | verified_by_module_self_test | Related real HTTP/MySQL module self-test passed. Root consolidated run is recorded separately.      |
| ST-38    | verified_by_module_self_test | Related real HTTP/MySQL module self-test passed. Root consolidated run is recorded separately.      |
| ST-39    | verified_by_module_self_test | Related real HTTP/MySQL module self-test passed. Root consolidated run is recorded separately.      |
| ST-40    | verified_by_module_self_test | Related real HTTP/MySQL module self-test passed. Root consolidated run is recorded separately.      |
| ST-41    | verified_by_module_self_test | Related real HTTP/MySQL module self-test passed. Root consolidated run is recorded separately.      |
| ST-42    | verified_by_module_self_test | Related real HTTP/MySQL module self-test passed. Root consolidated run is recorded separately.      |
| ST-43    | verified_by_module_self_test | Related real HTTP/MySQL module self-test passed. Root consolidated run is recorded separately.      |
| ST-44    | partial                      | Move/create tested; concurrent close third-party combination pending.                               |
| ST-45    | verified_by_module_self_test | Related real HTTP/MySQL module self-test passed. Root consolidated run is recorded separately.      |
| ST-46    | verified_by_module_self_test | Related real HTTP/MySQL module self-test passed. Root consolidated run is recorded separately.      |
| ST-47    | partial                      | Explicit done/cancelled move-iteration rejection HTTP assertion pending.                            |
| ST-48    | partial                      | Requirement reopen/move followed by physical delete full combination pending.                       |
| ST-49    | partial                      | Task reopen with an unplanned requirement branch pending.                                           |
| ST-50    | partial                      | Done task tested; cancelled task with same closed requirement pending.                              |
| ST-51    | partial                      | Iteration reopen then requirement reopen alignment exact chain pending.                             |
| ST-52    | verified_by_module_self_test | Related real HTTP/MySQL module self-test passed. Root consolidated run is recorded separately.      |
| ST-53    | verified_by_module_self_test | Related real HTTP/MySQL module self-test passed. Root consolidated run is recorded separately.      |
| ST-54    | partial                      | Carry rules and facts separately tested; comments/files/time together on same carried task pending. |
| ST-55    | verified_by_module_self_test | Related real HTTP/MySQL module self-test passed. Root consolidated run is recorded separately.      |
| ST-56    | verified_by_module_self_test | Related real HTTP/MySQL module self-test passed. Root consolidated run is recorded separately.      |
