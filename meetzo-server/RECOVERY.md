# Production recovery

Backups contain account data and deployment secrets. Restrict access to the
backup directory and its offsite copy. Configure `BACKUP_OFFSITE_DIR` on a
separate volume or managed destination and monitor the backup and verification
timers. Keep the successful manifest alongside the corresponding artifacts.
Each run also saves a timestamped manifest. If a backup process is killed,
inspect the PID in `.backup.lock` and remove the lock only after confirming
that no backup is running.
For the systemd backup unit, add the offsite mount to `ReadWritePaths` in a
service drop-in and set `BACKUP_OFFSITE_DIR` there. Ensure the service user
can write the mount and that the mount is present before the backup runs.

## Recovery procedure

Run on the systemd host with permission to manage the Meetzo service and write
the data directory. Supply the same absolute `DB_PATH` and `PHOTOS_DIR` as
the service. Set `BACKUP_DIR` to the backup directory. For a historical set,
set `BACKUP_MANIFEST` to its matching saved manifest, stored alongside its
artifacts. The default manifest is `latest.json`. The verification drill also
accepts `BACKUP_MANIFEST` and uses the files named by that manifest.

1. Inspect the manifest and run `node scripts/restore.cjs --dry-run` to check
   the database, checksums and backup age. The default age limit is 36 hours.
   Use `--allow-old` only when deliberately recovering an older set.
2. Run `node scripts/restore.cjs` and confirm the replacement. The script stages
   the files before stopping the configured systemd unit, takes a SQLite online
   rollback copy, and installs the staged database and photo directory.
   `RESTORE_SYSTEMD_UNIT` overrides `meetzo.service`. Use `--database-only`
   only when intentionally keeping the existing photos.
3. Check the service status, API health, and representative photos. The previous
   database and photo directory remain beside the live data with a
   `before-restore` suffix. Retain them until recovery is confirmed.

The environment file is never automatically applied. Restore configuration
separately through the deployment's secret management process if required.
The script attempts rollback on installation errors. If SQLite sidecars remain
or service control fails, inspect the service and retained files before taking
further action. A service reporting active does not establish application
health. Use the scheduled restore drill to exercise application startup against
an isolated copy.

When the service was running, restore waits for a successful Meetzo readiness
response after restarting it. Set `RESTORE_READY_URL` to the service's
loopback HTTP readiness endpoint if it differs from
`http://127.0.0.1:8080/ready`. Set `RESTORE_READY_TIMEOUT_MS` to change the
30-second default. A failed readiness check triggers the rollback attempt.
Backup creation, restore and verification share photo archive validation.
Run `npm --prefix meetzo-server run test:backup-archive` for the local
archive checks.

The restore drill boots on loopback with `RESTORE_DRILL_MODE=true`. This mode
disables migrations, background dispatch and maintenance, rejects application
routes and WebSocket upgrades, and serves readiness and liveness probes only.
The drill checks a unique instance ID on `/ready` so an occupied port cannot
produce a false success. Build the server before running `npm run verify:backup`.

Use `/health` for process liveness and `/ready` for load-balancer readiness.
Readiness checks the profile schema and returns 503 during shutdown or when
the database cannot be read. Shutdown stops accepting traffic, closes chat
connections, waits for the active ecosystem sweep and HTTP requests, and
flushes maintenance logs. The process exits unsuccessfully if draining exceeds
20 seconds.
