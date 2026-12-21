/**
 * Enable Node's diagnostic report for the server process. Imported first by server.js.
 *
 * `docker kill --signal=SIGUSR2 frontend-frontend-1` writes a report to /tmp: the main
 * thread's JavaScript and native stacks and the open libuv handles. Capture one before
 * restarting a hung container; see docs/services/frontend.md in the strategies repository.
 *
 * Node includes every environment variable in a report by default, and the container's
 * environment holds every secret. Only the `--report-exclude-env` startup flag leaves them
 * out of the worker threads' sections as well (Sentry starts one); setting
 * `process.report.excludeEnv` at runtime covers the main thread only. The Dockerfile sets the
 * flag in `NODE_OPTIONS`. Without it, reports stay off rather than leak secrets.
 */
if (process.report.excludeEnv) {
	process.report.directory = '/tmp';
	process.report.reportOnSignal = true;
} else {
	console.warn('Diagnostic reports are off: start Node with --report-exclude-env to enable them');
}
