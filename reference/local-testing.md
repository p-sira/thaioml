# Local CI checks

Install dependencies with `make setup`, install Chromium with `npx playwright install chromium`, and enable the repository's Git hooks with `make install-hooks`. Docker must be running for backend integration tests, which use a disposable PostgreSQL 17 container.

The pre-commit hook checks staged whitespace and runs fast tests for the backend and/or webapp affected by the staged paths, targeting under 15 seconds. Backend tests run without PostgreSQL; webapp tests include all `.test.ts` and `.test.js` suites. Shared code or configuration changes run both groups; changes confined to internal reference or agent documentation need only the whitespace check. A failing check stops the commit.

The pre-push hook targets under 30 seconds and runs the full backend suite with disposable PostgreSQL plus the fast webapp suites and the core editor, revision, dashboard, Studio access and article-preview component suites. A failing check stops the push. The time targets are typical wall-clock budgets, not timeouts or permission to ignore failures.

GitHub Actions and `make test-ci` still run every test, including the remaining component suites and Chromium. No tests are deleted. Browser tests start and stop their own servers with Clerk and analytics disabled; stop existing development servers on ports 3000 and 8080 first. Local browser checks do not retry failures.

The local CI runner overlaps backend tests with frontend checks. It runs Jest before Playwright to avoid concurrent generation of the same content files. Browser tests skip social preview image generation; the normal development and build commands still generate those images.

Run `./scripts/test-ci.sh --commit` or `./scripts/test-ci.sh --push` to reproduce the hook groups, or `make test-ci` to perform all three full checks without committing. Run `make test`, `make test-backend`, `make test-webapp`, or `make test-e2e` for individual development checks. `make test` does not provision PostgreSQL; the ingestion integration tests require `SNOMED_TEST_DATABASE_URL` and otherwise skip.

The hooks test the working tree. Include all relevant changes in the commit, and push the checked-out revision with a clean working tree for results that correspond to the pushed code.
