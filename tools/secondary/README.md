# Meetzo secondary replica

The primary remains the only production writer. The secondary receives a SQLite
online backup and a photo mirror over SSH. It never promotes itself or changes
production DNS. A lost secondary cannot delete primary data. Replication is
asynchronous, so the secondary may lag or be incomplete during a transfer.

## Installation

1. On the secondary, install `rsync` and create `/srv/meetzo-replica/incoming`
   owned by `ubuntu`, mode `0700`. Keep SSH restricted to trusted source IPs.
2. Generate a dedicated Ed25519 key on the primary. Add its public key to the
   secondary's `~ubuntu/.ssh/authorized_keys` with the prefix
   `restrict,command="/usr/bin/rrsync -wo /srv/meetzo-replica/incoming"`.
   This key must never be granted an unrestricted shell.
3. Pin the secondary's SSH host key in
   `/home/ubuntu/.ssh/meetzo_replica_known_hosts` after verifying it through the
   independently authenticated administrative SSH connection.
4. Copy `replicate.py` to `/opt/meetzo/replica/` on the primary. Create
   `/etc/meetzo-replica.env` with `REPLICA_HOST=<secondary IPv4>` and install the
   service and timer under `/etc/systemd/system/`. Run the service once, inspect
   its journal and the receiver manifest, then enable the timer.

The default paths assume the standard Meetzo installation. `PRIMARY_DB`,
`PRIMARY_PHOTOS`, `REPLICA_KEY`, and `REPLICA_KNOWN_HOSTS` may override them.
Python 3.11+, rsync, and OpenSSH are required. A failed transfer exits nonzero.
Monitor the timer and the age of `incoming/manifest.json` on the secondary.
The manifest covers the database checksum and records the last successful run.
Run `python3 verify.py /srv/meetzo-replica/incoming --max-age 300` on the
secondary to check freshness, the checksum and SQLite integrity. A transfer
overlapping verification can require a retry.
Install `verify.py` at `/opt/meetzo/ops/verify.py` and enable the included
`meetzo-replica-verify.timer` on the secondary for periodic local checks.
Run `python3 drill.py <server-directory> <snapshot>` to test a staged build
against a disposable copy on loopback with background workers disabled.

For a time-limited deployment, install the window-end service and timer on
each host after replacing `@WINDOW_END@` with a UTC systemd calendar timestamp.
Schedule the primary's replication timer disable shortly before the secondary's
shutdown. The secondary must use EC2's default stop-on-OS-shutdown behavior.
Stopping EC2 leaves EBS storage charges in place. Review billing and either
extend the window or remove unused resources through an authorized process.

## Recovery

Verify the manifest checksum and `PRAGMA integrity_check` on a copy of the
database. Copy the verified database and photos into an isolated recovery
directory before testing the application. The mirror is not a historical
backup. Continue the primary's existing backup and verification timers.

Before promoting a secondary, an operator must fence the primary writer and
reconcile any unreplicated writes. Do not start a second production writer or
route production traffic to it automatically. Restore secrets through the
approved secret-management process and validate health before changing DNS.
