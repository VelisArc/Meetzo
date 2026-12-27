# Member 360 access

The member drawer loads `/api/admin/ecosystem/user-360/:uid` with the current
administrator's effective role, including any API-key role restrictions.
Wallet balances and creator earnings require `economy.read`. Consent and data
rights requests require `privacy.read`. Trust and safety incidents require
`safety.read`. These permissions are assigned by the server's role map.

The response identifies restricted and unavailable sections separately. It is
never cacheable. Privileged reads create an audit record containing the actor,
role and member ID, without copying the sensitive section contents.

Run `npm --prefix meetzo-server run test:member-360-access` to check role
filtering, telemetry and the audit record on a migrated database.
