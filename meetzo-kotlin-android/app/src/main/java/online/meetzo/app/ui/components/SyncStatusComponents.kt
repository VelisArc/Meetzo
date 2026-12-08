package online.meetzo.app.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CloudDone
import androidx.compose.material.icons.filled.CloudOff
import androidx.compose.material.icons.filled.Wifi
import androidx.compose.material.icons.filled.WifiOff
import androidx.compose.material.icons.filled.WifiTethering
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import online.meetzo.app.R
import online.meetzo.app.offline.EntityType
import online.meetzo.app.offline.NetworkState
import online.meetzo.app.offline.SyncResult
import online.meetzo.app.offline.SyncStatus
import online.meetzo.app.repository.MobileRepository
import java.text.SimpleDateFormat
import java.util.Locale

/**
 * Sync status UI component showing synchronization state
 */
@Composable
fun SyncStatusIndicator(
    repository: MobileRepository,
    modifier: Modifier = Modifier,
    showDetails: Boolean = false
) {
    val networkState by repository.networkState.collectAsState()
    var syncStatus by remember { mutableStateOf<SyncResult?>(null) }
    val lastSyncTimes = remember { mutableStateOf<Map<EntityType, Long>>(emptyMap()) }
    var isSyncing by remember { mutableStateOf(false) }
    
    // Observe sync status
    androidx.compose.runtime.LaunchedEffect(Unit) {
        repository.syncStatus.collect { result ->
            syncStatus = result
            lastSyncTimes.value = lastSyncTimes.value + (result.entityType to System.currentTimeMillis())
            isSyncing = result.status == SyncStatus.IN_PROGRESS
        }
    }

    val showIndicator = networkState != NetworkState.CONNECTED || isSyncing || showDetails
    val currentSync = syncStatus
    
    if (!showIndicator) return

    Card(
        modifier = modifier
            .fillMaxWidth()
            .padding(16.dp),
        elevation = CardDefaults.cardElevation(defaultElevation = 4.dp),
        shape = RoundedCornerShape(12.dp),
        colors = androidx.compose.material3.CardDefaults.cardColors(
            containerColor = when {
                networkState == NetworkState.DISCONNECTED -> Color(0xFFFFEBEE) // Light red
                isSyncing -> Color(0xFFF3E5F5) // Light purple
                networkState == NetworkState.CONNECTED_METERED -> Color(0xFFFFF8E1) // Light amber
                else -> Color(0xFFE8F5E9) // Light green
            }
        )
    ) {
        Column(
            modifier = Modifier.fillMaxWidth(),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    // Network status icon
                    Box(
                        modifier = Modifier.size(32.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        when {
                            networkState == NetworkState.DISCONNECTED -> {
                                Icon(
                                    imageVector = androidx.compose.material.icons.Icons.Default.WifiOff,
                                    contentDescription = "Offline",
                                    tint = Color(0xFFC62828)
                                )
                            }
                            networkState == NetworkState.CONNECTED_METERED -> {
                                Icon(
                                    imageVector = androidx.compose.material.icons.Icons.Default.WifiTethering,
                                    contentDescription = "Metered connection",
                                    tint = Color(0xFFF57F17)
                                )
                            }
                            isSyncing -> {
                                CircularProgressIndicator(
                                    modifier = Modifier.size(24.dp),
                                    color = Color(0xFF6A1B9A)
                                )
                            }
                            else -> {
                                Icon(
                                    imageVector = androidx.compose.material.icons.Icons.Default.CloudDone,
                                    contentDescription = "Synced",
                                    tint = Color(0xFF2E7D32)
                                )
                            }
                        }
                    }
                    
                    Column(
                        verticalArrangement = Arrangement.spacedBy(2.dp)
                    ) {
                        Text(
                            text = when {
                                networkState == NetworkState.DISCONNECTED -> "You're offline"
                                networkState == NetworkState.CONNECTED_METERED -> "On metered connection"
                                isSyncing -> "Syncing..."
                                syncStatus?.status == SyncStatus.CONFLICT -> "Sync conflict detected"
                                syncStatus?.status == SyncStatus.FAILED -> "Sync failed"
                                else -> "All synced"
                            },
                            fontWeight = FontWeight.Medium,
                            fontSize = 14.sp,
                            color = when {
                                networkState == NetworkState.DISCONNECTED -> Color(0xFFC62828)
                                networkState == NetworkState.CONNECTED_METERED -> Color(0xFFF57F17)
                                isSyncing -> Color(0xFF6A1B9A)
                                syncStatus?.status == SyncStatus.CONFLICT -> Color(0xFFFF6F00)
                                syncStatus?.status == SyncStatus.FAILED -> Color(0xFFC62828)
                                else -> Color(0xFF2E7D32)
                            }
                        )
                        
                        if (showDetails) {
                            Text(
                                text = getDetailText(syncStatus, networkState, lastSyncTimes.value),
                                fontSize = 12.sp,
                                color = androidx.compose.material3.MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                    }
                }
                
                if (networkState == NetworkState.DISCONNECTED) {
                    Text(
                        text = "Changes saved locally",
                        fontSize = 12.sp,
                        color = Color(0xFFC62828),
                        fontWeight = FontWeight.Medium
                    )
                }
            }
            
            if (showDetails && currentSync != null) {
                SyncDetailRow(
                    label = "Last sync",
                    value = formatTime(currentSync.timestamp)
                )
                SyncDetailRow(
                    label = "Items processed",
                    value = currentSync.itemsProcessed.toString()
                )
                SyncDetailRow(
                    label = "Successful",
                    value = currentSync.itemsSucceeded.toString(),
                    valueColor = Color(0xFF2E7D32)
                )
                if (currentSync.itemsFailed > 0) {
                    SyncDetailRow(
                        label = "Failed",
                        value = currentSync.itemsFailed.toString(),
                        valueColor = Color(0xFFC62828)
                    )
                }
                if (currentSync.conflicts.isNotEmpty()) {
                    SyncDetailRow(
                        label = "Conflicts",
                        value = currentSync.conflicts.size.toString(),
                        valueColor = Color(0xFFFF6F00)
                    )
                }
            }
        }
    }
}

@Composable
private fun SyncDetailRow(
    label: String,
    value: String,
    valueColor: androidx.compose.ui.graphics.Color = androidx.compose.material3.MaterialTheme.colorScheme.onSurface
) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        Text(text = label, fontSize = 12.sp, color = androidx.compose.material3.MaterialTheme.colorScheme.onSurfaceVariant)
        Text(text = value, fontSize = 12.sp, color = valueColor, fontWeight = FontWeight.Medium)
    }
}

private fun getDetailText(
    syncStatus: SyncResult?,
    networkState: NetworkState,
    lastSyncTimes: Map<EntityType, Long>
): String {
    return when {
        networkState == NetworkState.DISCONNECTED -> "Your changes will sync when you're back online"
        networkState == NetworkState.CONNECTED_METERED -> "Background sync limited on metered connection"
        syncStatus?.status == SyncStatus.IN_PROGRESS -> "Synchronizing ${syncStatus.entityType.name.lowercase()}..."
        syncStatus?.status == SyncStatus.CONFLICT -> "${syncStatus.conflicts.size} conflict(s) need resolution"
        syncStatus?.status == SyncStatus.FAILED -> "Error: ${syncStatus.error ?: "Unknown error"}"
        else -> {
            val lastSync = lastSyncTimes[EntityType.USER_PROFILE]
            if (lastSync != null) "Last synced ${formatRelativeTime(lastSync)}" else "Never synced"
        }
    }
}

private fun formatTime(timestamp: Long): String {
    return SimpleDateFormat("HH:mm:ss", Locale.getDefault()).format(timestamp)
}

private fun formatRelativeTime(timestamp: Long): String {
    val diff = System.currentTimeMillis() - timestamp
    return when {
        diff < 60_000 -> "just now"
        diff < 3_600_000 -> "${diff / 60_000} min ago"
        diff < 86_400_000 -> "${diff / 3_600_000} hours ago"
        else -> "${diff / 86_400_000} days ago"
    }
}

/**
 * Offline banner for top of screen
 */
@Composable
fun OfflineBanner(
    repository: MobileRepository,
    modifier: Modifier = Modifier,
    onDismiss: (() -> Unit)? = null
) {
    val networkState by repository.networkState.collectAsState()
    
    if (networkState != NetworkState.DISCONNECTED) return

    Box(
        modifier = modifier
            .fillMaxWidth()
            .background(Color(0xFFC62828))
            .padding(12.dp)
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Row(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Icon(
                    imageVector = androidx.compose.material.icons.Icons.Default.CloudOff,
                    contentDescription = "Offline",
                    tint = Color.White
                )
                Text(
                    text = "You're offline. Changes saved locally.",
                    color = Color.White,
                    fontWeight = FontWeight.Medium,
                    fontSize = 14.sp
                )
            }
            
            if (onDismiss != null) {
                androidx.compose.material3.TextButton(
                    onClick = onDismiss,
                    colors = androidx.compose.material3.ButtonDefaults.textButtonColors(
                        contentColor = Color.White
                    )
                ) {
                    Text(text = "DISMISS", color = Color.White)
                }
            }
        }
    }
}

/**
 * Sync status screen for settings
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SyncStatusScreen(repository: MobileRepository) {
    val networkState by repository.networkState.collectAsState()
    var syncStatus by remember { mutableStateOf<SyncResult?>(null) }
    val lastSyncTimes = remember { mutableStateOf<Map<EntityType, Long>>(emptyMap()) }
    var isSyncing by remember { mutableStateOf(false) }
    
    androidx.compose.runtime.LaunchedEffect(Unit) {
        repository.syncStatus.collect { result ->
            syncStatus = result
            lastSyncTimes.value = lastSyncTimes.value + (result.entityType to System.currentTimeMillis())
            isSyncing = result.status == SyncStatus.IN_PROGRESS
        }
    }
    val currentSync = syncStatus

    androidx.compose.material3.Scaffold(
        topBar = {
            androidx.compose.material3.TopAppBar(
                title = { Text("Sync Status") }
            )
        }
    ) { padding ->
        androidx.compose.foundation.layout.Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp)
        ) {
            // Network status card
            androidx.compose.material3.Card(
                modifier = Modifier.fillMaxWidth(),
                colors = androidx.compose.material3.CardDefaults.cardColors(
                    containerColor = when {
                        networkState == NetworkState.DISCONNECTED -> Color(0xFFFFEBEE)
                        networkState == NetworkState.CONNECTED_METERED -> Color(0xFFFFF8E1)
                        else -> Color(0xFFE8F5E9)
                    }
                )
            ) {
                androidx.compose.foundation.layout.Column(
                    modifier = Modifier.fillMaxWidth().padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Box(
                            modifier = Modifier.size(48.dp),
                            contentAlignment = Alignment.Center
                        ) {
                            when {
                                networkState == NetworkState.DISCONNECTED -> {
                                    Icon(
                                        imageVector = androidx.compose.material.icons.Icons.Default.WifiOff,
                                        contentDescription = "Offline",
                                        tint = Color(0xFFC62828)
                                    )
                                }
                                networkState == NetworkState.CONNECTED_METERED -> {
                                    Icon(
                                        imageVector = androidx.compose.material.icons.Icons.Default.WifiTethering,
                                        contentDescription = "Metered",
                                        tint = Color(0xFFF57F17)
                                    )
                                }
                                else -> {
                                    Icon(
                                        imageVector = androidx.compose.material.icons.Icons.Default.Wifi,
                                        contentDescription = "Online",
                                        tint = Color(0xFF2E7D32)
                                    )
                                }
                            }
                        }
                        Column {
                            Text(
                                text = when {
                                    networkState == NetworkState.DISCONNECTED -> "Offline"
                                    networkState == NetworkState.CONNECTED_METERED -> "Metered Connection"
                                    else -> "Online"
                                },
                                fontSize = 18.sp,
                                fontWeight = FontWeight.Bold
                            )
                            Text(
                                text = when {
                                    networkState == NetworkState.DISCONNECTED -> "Changes saved locally, will sync when online"
                                    networkState == NetworkState.CONNECTED_METERED -> "Background sync limited to save data"
                                    else -> "Fully connected, background sync active"
                                },
                                fontSize = 14.sp,
                                color = androidx.compose.material3.MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                    }
                }
            }

            // Sync status
            if (currentSync != null) {
                androidx.compose.material3.Card(
                    modifier = Modifier.fillMaxWidth()
                ) {
                    androidx.compose.foundation.layout.Column(
                        modifier = Modifier.fillMaxWidth().padding(16.dp),
                        verticalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        Text("Last Sync Activity", fontSize = 16.sp, fontWeight = FontWeight.Bold)
                        SyncDetailRow("Entity", currentSync.entityType.name)
                        SyncDetailRow("Direction", currentSync.direction.name)
                        SyncDetailRow("Status", currentSync.status.name)
                        SyncDetailRow("Time", formatTime(currentSync.timestamp))
                        SyncDetailRow("Processed", currentSync.itemsProcessed.toString())
                        SyncDetailRow("Successful", currentSync.itemsSucceeded.toString(), Color(0xFF2E7D32))
                        if (currentSync.itemsFailed > 0) {
                            SyncDetailRow("Failed", currentSync.itemsFailed.toString(), Color(0xFFC62828))
                        }
                        if (currentSync.conflicts.isNotEmpty()) {
                            SyncDetailRow("Conflicts", currentSync.conflicts.size.toString(), Color(0xFFFF6F00))
                        }
                        currentSync.error?.let { err ->
                            SyncDetailRow("Error", err, Color(0xFFC62828))
                        }
                    }
                }
            }

            // Entity sync times
            androidx.compose.material3.Card(
                modifier = Modifier.fillMaxWidth()
            ) {
                androidx.compose.foundation.layout.Column(
                    modifier = Modifier.fillMaxWidth().padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Text("Entity Sync Times", fontSize = 16.sp, fontWeight = FontWeight.Bold)
                    lastSyncTimes.value.toList().sortedByDescending { it.second }.forEach { (entity, time) ->
                        SyncDetailRow(entity.name, formatRelativeTime(time))
                    }
                }
            }

            // Manual sync buttons
            androidx.compose.material3.Card(
                modifier = Modifier.fillMaxWidth()
            ) {
                androidx.compose.foundation.layout.Column(
                    modifier = Modifier.fillMaxWidth().padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Text("Manual Sync", fontSize = 16.sp, fontWeight = FontWeight.Bold)
                    
                    androidx.compose.material3.Button(
                        onClick = { repository.syncAllNow() },
                        modifier = Modifier.fillMaxWidth(),
                        enabled = networkState != NetworkState.DISCONNECTED
                    ) {
                        Text("Sync All Now")
                    }
                    
                    androidx.compose.material3.OutlinedButton(
                        onClick = { repository.syncEntities(listOf(EntityType.MESSAGES, EntityType.MATCHES)) },
                        modifier = Modifier.fillMaxWidth(),
                        enabled = networkState != NetworkState.DISCONNECTED
                    ) {
                        Text("Sync Messages & Matches")
                    }
                    
                    androidx.compose.material3.OutlinedButton(
                        onClick = { repository.syncEntities(listOf(EntityType.USER_PROFILE, EntityType.PREFERENCES)) },
                        modifier = Modifier.fillMaxWidth(),
                        enabled = networkState != NetworkState.DISCONNECTED
                    ) {
                        Text("Sync Profile & Settings")
                    }
                }
            }
        }
    }
}