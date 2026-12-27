# Secondary release staging

After the existing `Auto Deploy (Cloudflare Pages & VM API)` workflow succeeds
on a push to `main`, the secondary workflow checks that `deploy-server` succeeded.
Web-only deployments are skipped. The primary sends an archive of that exact
commit over a dedicated restricted SSH key. A primary HEAD mismatch fails safely.

The receiver installs dependencies, type-checks, builds, verifies the replica,
and runs the isolated loopback restore drill. Only then does it atomically update
`/opt/meetzo/secondary-deploy/current` to the staged server directory. It keeps
the current release and two previous staged releases. It never starts a public
server, runs production migrations, changes DNS, or writes to the primary DB.

The workflow uses the existing `VM_HOST`, `VM_USER`, and `VM_SSH_KEY` Actions
secrets. The primary's root-installed sender is `/opt/meetzo/secondary-deploy-send.sh`.
Its host and key paths are in `/etc/meetzo-secondary-deploy.env`. The secondary
installs `receive-release.py` at `/opt/meetzo/ops/receive-release.py` and authorizes
the dedicated key with a forced command and SSH restrictions. Pin both host keys.
Changes to these installed helper scripts require an operator to reinstall them.
The receiver needs Ubuntu's Node 22, npm, Python 3 and the existing replica
verification and drill scripts. The `secondary-deploy` directory is owned by
the deployment user. A failed build or drill leaves the previous release active.

The secondary remains a cold standby. Promotion requires fencing the primary,
reconciling any unreplicated data and configuring secrets and routing manually.
