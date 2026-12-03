# Meetzo Ecosystem Expansion - Deployment Checklist

**Version:** 2.33.0  
**Date:** December 3, 2026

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

### Step 1: Staging Deployment
```bash
# 1. Switch to staging branch or set staging env
git checkout staging
git pull origin staging

# 2. Run migration on staging DB
npm run migrate

# 3. Restart staging server
pm2 restart meetzo-staging

# 4. Run smoke tests
npm run test:smoke
```

### Step 2: Production Deployment
```bash
# 1. Switch to production branch
git checkout main
git pull origin main

# 2. Run migration on production DB
npm run migrate

# 3. Build production server
npm run build

# 4. Restart production server
pm2 restart meetzo

# 5. Monitor logs
pm2 logs meetzo
```

### Step 3: Web Deployment (Cloudflare Pages)
```bash
# The web app uses static export, which doesn't need server changes
# Just ensure API calls point to api.meetzo.online
```

### Step 4: Mobile App Update
```bash
# No mobile app binary changes required
# All new features available via API
```

---

## Post-Deployment Verification

### Health Checks
- [ ] `/health` endpoint responding
- [ ] Database connections active
- [ ] WebSocket connections working
- [ ] New endpoints returning correct data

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
# 1. Identify the issue
tail -f /var/log/meetzo/*.log

# 2. Stop the server
pm2 stop meetzo

# 3. Restore previous version
git checkout HEAD~1
npm run build

# 4. Restore previous database state (if schema changes)
# This depends on your backup strategy

# 5. Restart server
pm2 start dist/index.js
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