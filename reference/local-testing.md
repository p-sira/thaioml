# Local CI checks

Install dependencies with `make setup`, install Chromium with `npx playwright install chromium`, and enable the repository's pre-commit hook with `make install-hooks`. Docker must be running (the backend integration tests use a disposable PostgreSQL 17 container).

The hook checks staged whitespace and runs the same backend, webapp, and Chromium test suites as GitHub Actions. It stops the commit if any check fails. Browser tests start and stop their own servers with Clerk and analytics disabled; stop existing development servers on ports 3000 and 8080 first. Local checks do not retry failed browser tests.

Run `make test-ci` to perform all three checks without committing. Run `make test`, `make test-backend`, `make test-webapp`, or `make test-e2e` for individual development checks. `make test` does not provision PostgreSQL; the ingestion integration tests require `SNOMED_TEST_DATABASE_URL` and otherwise skip.

The hook tests the working tree, so include all relevant changes in the commit and avoid unrelated uncommitted changes when checking a revision.
