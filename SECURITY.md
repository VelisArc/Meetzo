# Meetzo Security Policy

## Supported Versions

| Version | Supported |
| ------- | --------- |
| 2.35.x  | Yes       |
| < 2.35  | No        |

## Security Architecture & Controls

- **Transport & Edge**: TLS 1.2+ enforced end-to-end across Cloudflare (`Full` / `Strict`), Nginx origin proxies, and WireGuard (`wg0`) inter-VM replication links. Direct-to-IP origin requests bypassing Cloudflare's published edge ranges are dropped at Nginx (`444`).
- **Authentication & Sessions**: Short-lived HS256 access tokens (15m) + rotating refresh tokens (30d) bound to `user_sessions` with per-account `token_version` revocation, `scrypt` (N=16384, r=8, p=1) password hashing, atomic OTP attempt limits, and optional AES-256-GCM encrypted TOTP 2FA with backup codes.
- **Rate Limiting & Abuse Guard**: Multi-layer edge (Nginx `limit_req`/`limit_conn`) and database-backed fail-closed rate limits (`authAbuseGuard` / `checkRateLimit`) with `Retry-After` headers.
- **API & Web Headers**: `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, HSTS (`max-age=63072000; includeSubDomains; preload`), `Cache-Control: no-store, private` on auth/billing/internal endpoints, and strict allowlisted CORS.
- **Child Safety & Zero-Tolerance Policy**: Zero tolerance for CSAM/CSAE, immediate removal, and escalation to authorities via `safety@meetzo.online` (see `/child-safety`).

## Reporting a Vulnerability

Please report suspected vulnerabilities privately to **security@meetzo.online** with reproduction steps, affected endpoint/client, and impact. Do not open public issues for security vulnerabilities.

- **Initial acknowledgement**: within 48 hours
- **Triage & remediation target**: critical issues within 72 hours; high/medium issues in the next scheduled release
- **Credential hygiene**: Rotate any exposed tokens (`GITHUB_PAT`, Cloudflare API tokens, signing secrets, or SSH keys) immediately if leaked.
