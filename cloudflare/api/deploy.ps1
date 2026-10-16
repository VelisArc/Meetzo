#Requires -Version 5.1
<#
.SYNOPSIS
  Deploys the Meetzo Cloudflare backend: API worker + chat worker.

.DESCRIPTION
  Order matters and is enforced here:
    1. Verify Cloudflare auth (a bad token must fail BEFORE anything changes)
    2. Apply D1 migrations --remote (the worker must never outrun the schema)
    3. Upload secrets (from environment variables only — never the repo)
    4. Deploy meetzo-api
    5. Deploy meetzo-chat-edge (root config; DO migrations live there)
    6. Smoke-test both /health endpoints

.PARAMETER SkipMigrations
  Escape hatch for a pure code redeploy when migrations were applied
  separately. Default: migrations run.

.EXAMPLE
  $env:CLOUDFLARE_API_TOKEN = "..."
  $env:INTERNAL_SECRET = "..."
  $env:TELEGRAM_BOT_TOKEN = "..."
  $env:VAPID_PUBLIC_KEY = "..."
  $env:VAPID_PRIVATE_KEY = "..."
  .\deploy.ps1
#>
[CmdletBinding()]
param(
  [switch]$SkipMigrations
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

# Operate on the script's directory, never the caller's CWD: running from the
# repo root would pick up the chat worker's config with the wrong bindings.
Push-Location $PSScriptRoot
try {
  $accountId = "d8d855fbcdc9d4ffb4d0b7ba22c03fd1"
  $databaseName = "meetzo-db"
  $apiBase = "https://meetzo-api.gamermanoj1432.workers.dev"
  $chatBase = "https://meetzo-chat-edge.gamermanoj1432.workers.dev"

  # 1. Fail fast on missing configuration.
  foreach ($name in @("CLOUDFLARE_API_TOKEN", "INTERNAL_SECRET", "TELEGRAM_BOT_TOKEN")) {
    if ([string]::IsNullOrWhiteSpace([Environment]::GetEnvironmentVariable($name))) {
      throw "Missing required environment variable: $name"
    }
  }

  # 2. Verify auth BEFORE mutating anything.
  npx --yes wrangler whoami
  if ($LASTEXITCODE -ne 0) {
    throw "wrangler whoami failed - check CLOUDFLARE_API_TOKEN."
  }

  # 3. Schema first: the deployed worker must never reference tables or
  #    columns that do not exist yet.
  if (-not $SkipMigrations) {
    Write-Host "Applying D1 migrations to '$databaseName' (remote)..."
    npx --yes wrangler d1 migrations apply $databaseName --remote
    if ($LASTEXITCODE -ne 0) { throw "D1 migrations failed - aborting before deploy." }
  }

  # 4. Secrets from the environment. INTERNAL_SECRET + TELEGRAM_BOT_TOKEN are
  #    required; the VAPID pair is optional (push can be disabled).
  $secrets = [ordered]@{
    "INTERNAL_SECRET"    = $env:INTERNAL_SECRET
    "TELEGRAM_BOT_TOKEN" = $env:TELEGRAM_BOT_TOKEN
  }
  if (-not [string]::IsNullOrWhiteSpace($env:VAPID_PUBLIC_KEY)) { $secrets["VAPID_PUBLIC_KEY"] = $env:VAPID_PUBLIC_KEY }
  if (-not [string]::IsNullOrWhiteSpace($env:VAPID_PRIVATE_KEY)) { $secrets["VAPID_PRIVATE_KEY"] = $env:VAPID_PRIVATE_KEY }

  foreach ($key in $secrets.Keys) {
    Write-Host "Setting secret $key ..."
    # Write-Host -NoNewline: Write-Output appends CRLF on Windows PowerShell,
    # which some wrangler versions bake into the secret value.
    Write-Host -NoNewline $secrets[$key] | npx --yes wrangler secret put $key
    if ($LASTEXITCODE -ne 0) { throw "Failed to set secret $key" }
  }

  # 5. Deploy the API worker (this directory's wrangler.toml).
  Write-Host "Deploying meetzo-api ..."
  npx --yes wrangler deploy
  if ($LASTEXITCODE -ne 0) { throw "meetzo-api deploy failed" }

  # 6. Deploy the chat worker from the repository root.
  Write-Host "Deploying meetzo-chat-edge ..."
  Push-Location (Join-Path $PSScriptRoot "..\..")
  try { npx --yes wrangler deploy }
  finally { Pop-Location }
  if ($LASTEXITCODE -ne 0) { throw "meetzo-chat-edge deploy failed" }

  # 7. Smoke test both entry points (deep health also probes D1 + R2).
  $apiHealth = Invoke-RestMethod "$apiBase/api/health" -TimeoutSec 30
  if (-not $apiHealth.ok) { throw "meetzo-api health check failed" }
  $chatHealth = Invoke-RestMethod "$chatBase/health" -TimeoutSec 30
  if (-not $chatHealth.ok) { throw "meetzo-chat-edge health check failed" }

  Write-Host "Deploy complete. api=$($apiHealth.version) chat=ok"
}
finally {
  Pop-Location
}
