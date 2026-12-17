# Meetzo Deployment Checklist

**Version:** 2.35.7  
**Date:** December 17, 2026

---

## Pre-Deployment Checklist

### 1. Database Migration
- [ ] Review migration 0077 (`migrations/0077_virtual_gifts_system.sql`)
- [ ] Run migration on staging database
- [ ] Verify new tables created:
  - `virtual_gifts`
  - `gift_transactions`
  - `gift_inventories`
  - `sent_gifts`
  - `community_posts`
  - `community_post_likes`
  - `mentorship_requests`
  - `match_improvements`
- [ ] Test migration rollback procedure
- [ ] Run migration on production database

### 2. Server Build
- [ ] Run TypeScript type check: `npm run typecheck`
- [ ] Build server: `npm run build`
- [ ] Verify no compilation errors
- [ ] Check for unused imports

### 3. API Route Verification
- [ ] Test `/api/insights` - GET
- [ ] Test `/api/insights/health` - GET
- [ ] Test `/api/ai/compatibility` - GET
- [ ] Test `/api/ai/report` - GET
- [ ] Test `/api/gifts` - GET
- [ ] Test `/api/gifts/balance` - GET
- [ ] Test `/api/gifts/send` - POST
- [ ] Test `/api/gifts/history` - GET
- [ ] Test `/api/mentors` - GET
- [ ] Test `/api/mentorship/request` - POST
- [ ] Test `/api/community/feed` - GET
- [ ] Test `/api/community/post` - POST

### 4. Mobile API Verification
- [ ] Verify `getApiUrl()` resolves correctly to `https://api.meetzo.online`
- [ ] Test gift catalog loading
- [ ] Test gift sending flow
- [ ] Test mentorship discovery
- [ ] Test community feed loading
- [ ] Test AI insights retrieval
- [ ] Test relationship health check

### 5. Environment Variables
- [ ] Set `REVENUECAT_PLANS` if using IAP
- [ ] Set `TELEGRAM_BOT_TOKEN` for community features
- [ ] Set `INTERNAL_SECRET` for internal routes
- [ ] Verify `NEXT_PUBLIC_API_URL` in mobile env

### 6. Security Review
- [ ] Internal routes protected by `INTERNAL_SECRET`
- [ ] Rate limiting active on write endpoints
- [ ] CORS headers properly configured
- [ ] No sensitive data in responses

---

## Deployment Steps

### Step 1: Automatic Deployment via GitHub Actions (Recommended)
Push to `main` (or trigger **Actions → Auto Deploy (Cloudflare Pages & VM API) → Run workflow**):
- `deploy-web` runs typecheck, lint, `npm run build:static`, verifies 200+ HTML pages, and deploys `meetzo-web/out` to Cloudflare Pages (`meetzo-web`).
- `deploy-server` runs typecheck + build, SSHs to the VM (`92.4.79.213`), executes `REF=origin/main bash /opt/meetzo/repo/tools/deploy-api.sh` (which snapshots SQLite + `.env`, pulls `origin/main`, builds, runs migrations & self-tests, restarts `meetzo.service`, and verifies `/readyz`).

### Step 2: Manual Production Backend Deployment (VM Fallback)
```bash
ssh -i keys/server/meetzo-vm-key.pem ubuntu@92.4.79.213
cd /opt/meetzo/repo
bash tools/deploy-api.sh
```

### Step 3: Web Deployment Fallback (Cloudflare Pages)
```bash
# Automatic via .github/workflows/deploy.yml on push to main.
# Manual fallback from workstation:
bash tools/deploy-web.sh
```

### Step 4: Mobile App Update (Local Build)
```powershell
cd meetzo-kotlin-android
.\gradlew :app:bundleRelease
```

---

## Post-Deployment Verification

### Health Checks
- [ ] `https://api.meetzo.online/readyz` and `/api/health` return `200 OK` with expected `version` (`2.35.7`)
- [ ] `sudo systemctl status meetzo.service` active on VM
- [ ] WebSocket connections working on `wss://api.meetzo.online/chat`
- [ ] Cloudflare Pages `https://meetzo.online` serving latest commit

### Feature Verification
- [ ] Users can browse virtual gifts
- [ ] Users can send gifts to matches
- [ ] Mentorship system functional
- [ ] Community feed populated
- [ ] AI insights generating recommendations
- [ ] Relationship health scores accurate

### Performance Metrics
- [ ] API response times < 200ms
- [ ] Database query times acceptable
- [ ] No memory leaks detected
- [ ] Rate limiting working correctly

---

## Rollback Procedure

If issues are detected:

```bash
# 1. Check service logs on the VM
sudo journalctl -u meetzo.service -n 50 --no-pager

# 2. Roll back to a previous commit using tools/deploy-api.sh
cd /opt/meetzo/repo
REF=<previous-good-sha> bash tools/deploy-api.sh

# 3. Restore previous database/env snapshot from /opt/meetzo/deploy-backups/ if needed
```

---

## Monitoring

### Key Metrics to Watch
1. **API Error Rate** - Should be < 1%
2. **Database Query Time** - Should be < 100ms avg
3. **Rate Limit Hits** - Should be minimal
4. **Gift Transactions** - Track volume
5. **Mentorship Requests** - Track engagement

### Alerts to Configure
- [ ] API error rate > 2%
- [ ] Database query time > 500ms
- [ ] Server memory > 80%
- [ ] CPU usage > 80%
- [ ] Migration failures

---

## Known Limitations

1. **Gift Catalog** - Currently uses static in-memory data; production should use database
2. **Virtual Credits** - Uses `virtual_credits` column in profiles table
3. **Mentorship** - Limited to 20 results per page; pagination needed for scale
4. **Community Posts** - No moderation system implemented yet
5. **AI Insights** - Recommendations are based on simplified algorithms

---

## Support Contacts

- **Backend Team**: backend-team@meetzo.com
- **DevOps**: ops@meetzo.com
- **Database Admin**: dba@meetzo.com
- **Monitoring**: alertsPagerDuty

---

## Documentation Updates

After successful deployment:
1. Update API documentation at `docs/api.md`
2. Update mobile SDK documentation at `docs/mobile.md`
3. Update changelog at `CHANGELOG.md`
4. Announce new features to moderation team