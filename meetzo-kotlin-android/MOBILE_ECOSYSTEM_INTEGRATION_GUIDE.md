# Mobile Ecosystem Integration Guide

## Overview
This guide explains how to use the new Mobile Ecosystem features in the Meetzo Android app.

## Architecture

### Layers
1. **API Layer** (`MobileApiService.kt`) - Defines Retrofit interfaces and data models
2. **Repository Layer** (`MobileRepository.kt`) - Business logic and data transformation
3. **ViewModel Layer** - UI state management
4. **UI Layer** - Compose screens

## Quick Start Examples

### 1. Device Security Analysis

```kotlin
// In ViewModel
class SecurityViewModel @Inject constructor(
    private val mobileRepo: MobileRepository
) : ViewModel() {
    
    private val _securityProfile = MutableLiveData<DeviceSecurityProfile>()
    val securityProfile: LiveData<DeviceSecurityProfile> = _securityProfile
    
    fun loadSecurityProfile(deviceId: String) {
        viewModelScope.launch {
            mobileRepo.analyzeDeviceSecurity(deviceId).onSuccess { profile ->
                _securityProfile.value = profile
            }.onFailure { error ->
                // Handle error
            }
        }
    }
}
```

### 2. Account Analytics Dashboard

```kotlin
class AnalyticsViewModel @Inject constructor(
    private val mobileRepo: MobileRepository
) : ViewModel() {
    
    val analytics = liveData {
        val result = mobileRepo.getAccountAnalytics()
        emit(result.getOrNull() ?: AccountAnalyticsData())
    }
}
```

### 3. Schedule Push Notification

```kotlin
class NotificationScheduler @Inject constructor(
    private val mobileRepo: MobileRepository
) {
    
    suspend fun scheduleMatchReminder(matchId: String, userName: String): Result<String> {
        val now = Instant.now().plus(Duration.ofMinutes(1)).toString()
        return mobileRepo.schedulePushNotification(
            title = "New Match!",
            body = "$userName liked your profile. Start a conversation!",
            scheduledFor = now,
            channel = "match",
            priority = "high"
        )
    }
}
```

### 4. Cross-Device Sync

```kotlin
@HiltViewModel
class SyncViewModel @Inject constructor(
    private val mobileRepo: MobileRepository
) : ViewModel() {
    
    val syncData = liveData {
        emit(mobileRepo.getCrossDeviceSync().getOrNull() ?: CrossDeviceSyncData())
    }
    
    fun updateTheme(theme: String) {
        viewModelScope.launch {
            mobileRepo.updateCrossDevicePreferences(
                CrossDevicePreferencesRequest(theme = theme)
            )
        }
    }
}
```

## Available Features

### Device Security
- Analyze device security profile
- Update device security status
- Track encryption, biometrics, OS version status

### Location Intelligence
- Get location-based insights
- Track frequent places
- Analyze travel patterns

### Mobile Analytics
- App session tracking
- Engagement metrics
- Feature usage statistics

### Account Analytics
- Account overview (swipes, matches, messages)
- Device metrics
- Engagement scores
- Security review status

### Push Notifications
- Schedule notifications for later
- Cancel scheduled notifications
- Support channels: match, message, event, birthday, anniversary, reminder, promotion

### Cross-Device Sync
- Sync preferences across devices
- Device management
- Unified theme/language settings

### Activity Log
- View activity history
- Filter by device

### Profile Export
- Export profile data
- GDPR data portability support

### Push Preferences
- Enable/disable notifications per channel
- Global enable/disable toggle

## Integration Points

### Settings Screen Integration
Add to `SettingsViewModel.kt`:

```kotlin
@HiltViewModel
class SettingsViewModel @Inject constructor(
    // ... existing dependencies
    private val mobileRepo: MobileRepository
) : ViewModel() {
    
    // Add account analytics
    suspend fun loadAccountAnalytics() {
        mobileRepo.getAccountAnalytics()
    }
    
    // Add device list for security
    suspend fun loadRegisteredDevices(): Result<List<RegisteredDeviceDto>> {
        return mobileRepo.getRegisteredDevices()
    }
    
    // Add push preferences
    suspend fun loadPushPreferences(): Result<PushPreferencesData> {
        return mobileRepo.getPushPreferences()
    }
}
```

### Profile Screen Integration
Add to appropriate profile ViewModel:

```kotlin
// Add profile export functionality
suspend fun exportMyProfile() = mobileRepo.exportProfile()
```

### Chat/Message Screen Integration
Add scheduled notifications:

```kotlin
fun scheduleMessageReminder(matchId: String, userName: String) {
    viewModelScope.launch {
        mobileRepo.schedulePushNotification(
            title = "New Message!",
            body = "$userName sent you a message.",
            scheduledFor = Instant.now().plus(Duration.ofMinutes(1)).toString(),
            channel = "message",
            priority = "high"
        )
    }
}
```

## Data Models

All data classes are in `online.meetzo.app.repository.MobileRepository.kt`:

- `DeviceSecurityProfile`
- `LocationIntelligenceData`
- `MobileAnalyticsData`
- `AccountAnalyticsData`
- `ScheduledNotificationDto`
- `CrossDeviceSyncData`
- `RegisteredDeviceDto`
- `MobileActivityDto`
- `ProfileExportData`
- `PushPreferencesData`

## Error Handling

All repository methods return `Result<T>`:

```kotlin
mobileRepo.getAccountAnalytics()
    .onSuccess { data ->
        // Use data
    }
    .onFailure { error ->
        // Handle error
        // error.message contains the error description
    }
```

## Testing

The repository follows the same testing pattern as other repositories:
- Use `MockWebServer` for API mocking
- Test both success and failure scenarios
- Verify proper error message handling

## Migration Notes

### From Web to Android
When migrating features from the web's `mobileEcosystem.ts`:

1. Check if the API endpoint exists in `MobileApiService.kt`
2. If not, add it with proper `@Serizlizable` data classes
3. Add a convenience method in `MobileRepository.kt`
4. Update the relevant ViewModel
5. Add UI components if needed

### JSON Serialization
Android uses `kotlinx.serialization` with `@SerialName` annotations.
Web uses standard JavaScript objects. Be careful with:
- camelCase vs snake_case field names
- Null handling (Android: nullable fields with `? = null`)
- Array vs List (both work, but be consistent)

## Common Patterns

### Loading State Management
```kotlin
private val _isLoading = MutableLiveData<Boolean>()
val isLoading: LiveData<Boolean> = _isLoading

fun loadData() {
    viewModelScope.launch {
        _isLoading.value = true
        mobileRepo.someMethod()
            .onSuccess { /* ... */ }
            .onFailure { /* ... */ }
        _isLoading.value = false
    }
}
```

### Data Transformation
```kotlin
// API returns wrapped object, we need the inner data
val data = apiCall().body?.innerObject ?: DefaultObject()
```

## Next Steps

1. **Add UI screens** for:
   - Device Security Dashboard
   - Location Insights
   - Analytics Dashboard
   - Scheduled Notifications List
   - Cross-Device Sync Settings

2. **Add navigation** in MainActivity.kt routes

3. **Add deep links** in DeepLinkParser.kt

4. **Add theming** in ThemeState.kt if needed

5. **Add localization** in I18nManager.kt if needed

## Support

For questions about the Mobile Ecosystem integration:
- Check existing screens (SettingsScreen.kt, etc.) for patterns
- Review `ECOSYSTEM_FIX_SUMMARY.md` for high-level overview
- Check server routes in `meetzo-server/src/server/mobileEcosystem*.ts`