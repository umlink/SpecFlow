-- Strengthen requirement-testing history references and tenant/project scope integrity.
ALTER TABLE `requirements`
  ADD UNIQUE INDEX `uk_requirements_current_test_basis` (`current_test_basis_id`),
  ADD CONSTRAINT `requirements_current_test_basis_fkey`
    FOREIGN KEY (`current_test_basis_id`) REFERENCES `test_basis_snapshots` (`id`)
    ON DELETE SET NULL ON UPDATE RESTRICT;

ALTER TABLE `test_basis_snapshots`
  ADD CONSTRAINT `test_basis_snapshots_parent_basis_fkey`
    FOREIGN KEY (`parent_basis_id`) REFERENCES `test_basis_snapshots` (`id`)
    ON DELETE RESTRICT ON UPDATE RESTRICT,
  ADD CONSTRAINT `test_basis_snapshots_request_id_fkey`
    FOREIGN KEY (`request_id`) REFERENCES `ai_requests` (`id`)
    ON DELETE SET NULL ON UPDATE RESTRICT;

ALTER TABLE `test_cases`
  ADD UNIQUE INDEX `uk_test_cases_scope_id` (`tenant_id`, `project_id`, `id`),
  ADD CONSTRAINT `test_cases_origin_basis_fkey`
    FOREIGN KEY (`origin_basis_id`) REFERENCES `test_basis_snapshots` (`id`)
    ON DELETE SET NULL ON UPDATE RESTRICT,
  ADD CONSTRAINT `test_cases_reviewed_basis_fkey`
    FOREIGN KEY (`reviewed_basis_id`) REFERENCES `test_basis_snapshots` (`id`)
    ON DELETE SET NULL ON UPDATE RESTRICT;

ALTER TABLE `test_runs`
  ADD CONSTRAINT `test_runs_basis_id_fkey`
    FOREIGN KEY (`basis_id`) REFERENCES `test_basis_snapshots` (`id`)
    ON DELETE RESTRICT ON UPDATE RESTRICT,
  ADD CONSTRAINT `test_runs_token_id_fkey`
    FOREIGN KEY (`token_id`) REFERENCES `personal_access_tokens` (`id`)
    ON DELETE SET NULL ON UPDATE RESTRICT,
  ADD CONSTRAINT `test_runs_iteration_id_fkey`
    FOREIGN KEY (`iteration_id`) REFERENCES `iterations` (`id`)
    ON DELETE SET NULL ON UPDATE RESTRICT;

ALTER TABLE `test_run_items`
  ADD CONSTRAINT `test_run_items_case_scope_fkey`
    FOREIGN KEY (`tenant_id`, `project_id`, `case_id`)
    REFERENCES `test_cases` (`tenant_id`, `project_id`, `id`)
    ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE `test_case_clarifications`
  ADD CONSTRAINT `test_clarifications_requirement_id_fkey`
    FOREIGN KEY (`requirement_id`) REFERENCES `requirements` (`id`)
    ON DELETE RESTRICT ON UPDATE RESTRICT,
  ADD CONSTRAINT `test_clarifications_token_id_fkey`
    FOREIGN KEY (`token_id`) REFERENCES `personal_access_tokens` (`id`)
    ON DELETE SET NULL ON UPDATE RESTRICT,
  ADD CONSTRAINT `test_clarifications_run_id_fkey`
    FOREIGN KEY (`run_id`) REFERENCES `test_runs` (`id`)
    ON DELETE SET NULL ON UPDATE RESTRICT,
  ADD CONSTRAINT `test_clarifications_run_item_id_fkey`
    FOREIGN KEY (`run_item_id`) REFERENCES `test_run_items` (`id`)
    ON DELETE SET NULL ON UPDATE RESTRICT,
  ADD CONSTRAINT `test_clarifications_supersedes_issue_id_fkey`
    FOREIGN KEY (`supersedes_issue_id`) REFERENCES `test_case_clarifications` (`id`)
    ON DELETE SET NULL ON UPDATE RESTRICT;
