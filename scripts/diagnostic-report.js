/**
 * Enable Node's diagnostic report for the server process. Imported first by server.js.
 *
 * `docker kill --signal=SIGUSR2 frontend-frontend-1` writes a report to /tmp: the main
 * thread's JavaScript and native stacks and the open libuv handles. Capture one before
 * restarting a hung container; see docs/services/frontend.md in the strategies repository.
 *
 * Node includes every environment variable in a report by default, and the container's
 * environment holds every secret. So the exclusion is set here in code, before the signal
 * is enabled, instead of depending on a `--report-exclude-env` flag that a Compose
 * `command` or `NODE_OPTIONS` override could drop.
 */
process.report.excludeEnv = true;
process.report.directory = '/tmp';
process.report.reportOnSignal = true;
