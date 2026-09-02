$env:CLOUDFLARE_API_TOKEN = "cfut_5vCkh6LyGJbvbr41e0l31IuB0UHBVK40cqQEW4vn3b9b8ff5"
$env:INTERNAL_SECRET = "meetzo-internal-2026"
$env:VAPID_PUBLIC_KEY = "BEanhHsmvHWiBYZnNB3kSGzACGAi-EtRuR6kYqPLSoCPkoePBaMGZDF3WKTrC_iTn9GUF_m1NCZ1TfrBpt2y58c"
$env:VAPID_PRIVATE_KEY = "9x119qY3_vfUGh0DyXhBJ5-WGTUsx5ExomzUyqF4Iqw"

Write-Output $env:INTERNAL_SECRET | npx wrangler secret put INTERNAL_SECRET
Write-Output $env:VAPID_PUBLIC_KEY | npx wrangler secret put VAPID_PUBLIC_KEY
Write-Output $env:VAPID_PRIVATE_KEY | npx wrangler secret put VAPID_PRIVATE_KEY

npx wrangler deploy
