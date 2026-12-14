# Local CI checks

Install dependencies with `make setup`, install Chromium with `npx playwright install chromium`, and enable the repository's Git hooks with `make install-hooks`. Docker must be running for backend integration tests, which use a disposable PostgreSQL 17 container.

The pre-commit hook checks staged whitespace and runs the backend and/or webapp suites affected by the staged paths. Shared code or configuration changes run both suites; changes confined to internal reference or agent documentation need only the whitespace check. A failing check stops the commit.

The pre-push hook runs the complete backend, webapp and Chromium suites and stops the push if any check fails. Browser tests start and stop their own servers with Clerk and analytics disabled; stop existing development servers on ports 3000 and 8080 first. Local checks do not retry failed browser tests.

The local CI runner overlaps backend tests with frontend checks. It runs Jest before Playwright to avoid concurrent generation of the same content files. Browser tests skip social preview image generation; the normal development and build commands still generate those images.

Run `make test-ci` to perform all three checks without committing. Run `make test`, `make test-backend`, `make test-webapp`, or `make test-e2e` for individual development checks. `make test` does not provision PostgreSQL; the ingestion integration tests require `SNOMED_TEST_DATABASE_URL` and otherwise skip.

The hooks test the working tree. Include all relevant changes in the commit, and push the checked-out revision with a clean working tree for results that correspond to the pushed code.
