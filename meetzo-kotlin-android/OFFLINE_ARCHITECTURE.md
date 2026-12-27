# Offline-First Architecture - Meetzo Android

## Overview

This document describes the comprehensive offline-first architecture implemented for the Meetzo Android application. The architecture ensures that the app remains fully functional without network connectivity, with intelligent background synchronization when connectivity is restored.

## Current integration and recovery

The offline repository refreshes profiles, matches, notifications and privacy
settings through their existing API services. Chat uses `ChatRepository` and
its account-scoped durable outbox. Payment receipts and other server-owned data
must use their dedicated APIs. A download without an implemented endpoint
reports failure instead of advancing the last successful sync time.

Pending operations are scoped to the account that queued them. The version 2
database migration preserves older unowned operations as failed records because
their account cannot be established safely. They are never sent automatically.
Profile and privacy-setting changes are written with their queue entries in one
Room transaction. Refreshes preserve dirty local values, and acknowledgements
only clear matching local changes. Settings and preferences use a composite
account and key primary key.

The queue serializes dispatch and persists retry counts and errors. Interrupted
in-progress work is eligible for recovery. Failed operations remain stored for
inspection. Chat delivery retries use stable message IDs.

## Architecture Components

### 1. Core Architecture (`OfflineFirstArchitecture.kt`)

The main architecture file contains:

- **NetworkMonitor**: Real-time connectivity monitoring with lifecycle awareness
- **SyncEngine**: Core synchronization engine managing all background sync operations
- **OfflineDatabase**: Room database with entities for all data types
- **ConflictResolver**: Intelligent conflict resolution strategies
- **CacheManager**: Multi-tier cache with TTL and LRU eviction
- **WorkManager Integration**: Periodic and immediate sync workers

### 2. Mobile Repository (`MobileRepository.kt`)

Unified data layer coordinating all repositories with offline-first patterns:

- Single source of truth for all data operations
- Optimistic UI updates with automatic conflict resolution
- Reactive UI updates via LiveData/Flow
- Cross-repository queries and transactions

### 3. Hilt Modules

- `RepositoryModule.kt`: Provides all offline components via dependency injection
- `AppModule.kt`: Provides application scope and legacy database
- `NetworkModule.kt`: Provides Retrofit services

## Key Features

### Offline-First Data Access

1. **Local-First Reads**: All data reads return cached data immediately
2. **Optimistic Writes**: Mutations update local DB instantly, queue for sync
3. **Background Sync**: Automatic synchronization when network available
4. **Selective Sync**: Priority-based sync (Critical > High > Normal > Low > Background)

### Synchronization Strategies

| Priority | Entities | Frequency | Network |
|----------|----------|-----------|---------|
| CRITICAL | Auth, Payments | Immediate | Any |
| HIGH | Messages, Matches | Seconds | Any |
| NORMAL | Profile, Likes | Minutes | Any |
| LOW | Preferences, Settings | Hourly | Any |
| BACKGROUND | Analytics, Cache | When idle | WiFi only |

### Conflict Resolution

Five strategies available per entity type:

1. **LOCAL_WINS**: Keep local changes (offline edits preserved)
2. **SERVER_WINS**: Always accept server version
3. **LAST_WRITE_WINS**: Compare timestamps, newer wins (default)
4. **MERGE**: Attempt intelligent field-level merge
5. **MANUAL**: Flag for user resolution

### Network Awareness

- Real-time connectivity monitoring via `ConnectivityManager`
- Metered connection detection
- Automatic sync pause/resume on network changes
- WiFi-only sync for background operations

### Data Persistence

Room database with entities for:
- User Profiles
- Matches & Messages
- Likes & Swipes
- Notifications
- Preferences & Settings
- Moments & Stories
- Events & Gifts
- Purchases
- Pending Operations Queue
- Sync Metadata
- Cache Entries

## Usage Guide

### Basic Usage

```kotlin
// Get MobileRepository via Hilt
@Inject lateinit var repository: MobileRepository

// Get profile - returns cached data immediately, syncs in background
val result = repository.getMyProfile()

// Update profile - optimistic local update
repository.updateMyProfile(UpdateProfileRequest(fullName = "New Name"))

// Send message - optimistic local insert
repository.sendMessage(matchId, "Hello!")

// Force sync
repository.syncAllNow()
```

### Observing Data

```kotlin
// Reactive LiveData for matches
val matchesLiveData = repository.getMatchesLiveData()
matchesLiveData.observe(viewLifecycleOwner) { matches ->
    // Update UI
}

// Reactive LiveData for messages
val messagesLiveData = repository.getMessagesLiveData(matchId)
messagesLiveData.observe(viewLifecycleOwner) { messages ->
    // Update UI
}

// Network state
val networkState = repository.networkState
networkState.observe(viewLifecycleOwner) { state ->
    // Show/hide offline indicator
}
```

### Sync Control

```kotlin
// Check if online
if (repository.isOnline()) { ... }

// Check if on metered connection
if (repository.isOnMeteredConnection()) { ... }

// Trigger sync for specific entities
repository.syncEntities(listOf(EntityType.MESSAGES, EntityType.MATCHES))

// Check if entity needs sync
if (repository.needsSync(EntityType.USER_PROFILE)) { ... }

// Get last sync time
val lastSync = repository.getLastSyncTime(EntityType.MESSAGES)
```

### Cache Management

```kotlin
// Cache custom data
repository.cachePut("custom_key", customData, EntityType.CACHE, "entity_123")

// Retrieve cached data
val data = repository.cacheGet("custom_key")

// Clear cache for entity type
repository.clearEntityCache(EntityType.MOMENTS)
```

## Configuration

### Sync Configuration

Each entity type has a `SyncConfig`:

```kotlin
SyncConfig(
    entityType = EntityType.USER_PROFILE,
    priority = SyncPriority.HIGH,
    direction = SyncDirection.BIDIRECTIONAL,
    conflictStrategy = ConflictStrategy.LAST_WRITE_WINS,
    ttlMs = 4 * 60 * 60 * 1000, // 4 hours
    batchSize = 50,
    requiresAuth = true,
    wifiOnly = false,
    enableDeltaSync = true,
    retryPolicy = RetryPolicy.EXPONENTIAL_BACKOFF
)
```

### WorkManager Scheduling

- Periodic sync: Every 15 minutes (configurable)
- Immediate sync: On app foreground, network restore
- Daily cleanup: 24 hours
- Exponential backoff for retries

## Testing

Unit tests provided for:
- `OfflineDatabaseTest.kt`: Database operations
- `SyncEngineTest.kt`: Sync engine logic
- `ConflictResolverTest.kt`: Conflict resolution strategies
- `NetworkMonitorTest.kt`: Network monitoring

Run tests:
```bash
./gradlew :app:testDebugUnitTest
```

## Migration from Legacy

The architecture replaces:
- `OutboxDao` → `PendingOperationsDao`
- Manual sync logic → `SyncEngine`
- Simple caching → `CacheManager`
- Ad-hoc conflict handling → `ConflictResolver`

Legacy database (`AppDatabase`) is kept for backward compatibility during transition.

## Performance Considerations

1. **Database Indexes**: Created on frequently queried columns
2. **Batch Operations**: Sync processes in configurable batches
3. **Memory Cache**: LRU eviction prevents memory bloat
4. **Delta Sync**: Only changed data transferred (when supported)
5. **Background Threads**: All DB operations on IO dispatcher

## Troubleshooting

### Sync Not Working

1. Check network state: `repository.isOnline()`
2. Verify WorkManager jobs: `adb shell dumpsys jobscheduler`
3. Check sync status stream: `repository.syncStatus`
4. Review logs for `SyncEngine` tag

### Data Inconsistency

1. Check conflict resolution strategy for entity
2. Verify last sync timestamps
3. Force full sync: `repository.syncAllNow(SyncPriority.CRITICAL)`

### Memory Issues

1. Reduce cache TTL for large entities
2. Decrease batch sizes in SyncConfig
3. Enable more aggressive LRU eviction

## Future Enhancements

- [ ] Delta sync support with server etags
- [ ] Background prefetching based on user behavior
- [ ] Conflict resolution UI for MANUAL strategy
- [ ] Sync progress indicators
- [ ] Offline analytics collection
- [ ] Cross-device sync state sharing

## Dependencies

- Room 2.6.1
- WorkManager 2.9.0
- Kotlin Coroutines 1.8.1
- Kotlinx Serialization 1.6.3
- Hilt 2.51.1

## License

Part of Meetzo Android application.
