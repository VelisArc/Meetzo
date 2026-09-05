Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

foreach ($name in @("CLOUDFLARE_API_TOKEN", "INTERNAL_SECRET", "VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY")) {
  if ([string]::IsNullOrWhiteSpace([Environment]::GetEnvironmentVariable($name))) {
    throw "Missing required environment variable: $name"
  }
}

Write-Output $env:INTERNAL_SECRET | npx wrangler secret put INTERNAL_SECRET
Write-Output $env:VAPID_PUBLIC_KEY | npx wrangler secret put VAPID_PUBLIC_KEY
Write-Output $env:VAPID_PRIVATE_KEY | npx wrangler secret put VAPID_PRIVATE_KEY

npx wrangler deploy
