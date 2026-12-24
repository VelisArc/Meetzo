package online.meetzo.app.ui.components

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import online.meetzo.app.R
import online.meetzo.app.networking.apis.PublicAnnouncement
import online.meetzo.app.utils.I18nManager

@Composable
fun MeetzoTopBar(
    likesRemaining: Int?,
    isPremium: Boolean,
    unreadNotifications: Int,
    claimableRewards: Int = 0,
    activeFilterCount: Int,
    onLogoClick: () -> Unit = {},
    onOpenFilters: () -> Unit,
    onOpenNotifications: () -> Unit,
    onOpenPremium: () -> Unit,
    onOpenActivity: () -> Unit,
    onOpenDrawer: () -> Unit
) {
    var likesMenuOpen by remember { mutableStateOf(false) }

    Surface(
        color = MaterialTheme.colorScheme.surface,
        tonalElevation = 0.dp,
        shadowElevation = 2.dp
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .statusBarsPadding()
                .padding(horizontal = 14.dp, vertical = 9.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(4.dp)
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                modifier = Modifier
                    .weight(1f)
                    .clip(RoundedCornerShape(10.dp))
                    .clickable(onClick = onLogoClick)
                    .padding(vertical = 2.dp, horizontal = 2.dp)
            ) {
                Image(
                    painter = painterResource(id = R.drawable.meetzo_logo),
                    contentDescription = "Meetzo",
                    contentScale = ContentScale.Fit,
                    modifier = Modifier.size(28.dp)
                )
                Spacer(Modifier.width(7.dp))
                Text(
                    text = "Meetzo",
                    fontSize = 20.sp,
                    fontFamily = FontFamily.Serif,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 1,
                    softWrap = false,
                    color = MaterialTheme.colorScheme.onSurface
                )
            }

            Box {
                Surface(
                    onClick = { likesMenuOpen = true },
                    color = Color(0x1AF59E0B),
                    shape = RoundedCornerShape(50)
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(
                            Icons.Filled.LocalFireDepartment,
                            contentDescription = "Daily likes",
                            tint = Color(0xFFF59E0B),
                            modifier = Modifier.size(14.dp)
                        )
                        Spacer(Modifier.width(3.dp))
                        Text(
                            text = if (isPremium) "∞" else "${likesRemaining ?: 10}",
                            fontSize = 12.sp,
                            fontWeight = FontWeight.ExtraBold,
                            maxLines = 1,
                            color = MaterialTheme.colorScheme.onSurface
                        )
                    }
                }
                DropdownMenu(expanded = likesMenuOpen, onDismissRequest = { likesMenuOpen = false }) {
                    DropdownMenuItem(
                        text = {
                            Text(
                                if (isPremium) "Unlimited Likes active"
                                else "${likesRemaining ?: 10} free likes remaining today"
                            )
                        },
                        onClick = { likesMenuOpen = false }
                    )
                    DropdownMenuItem(
                        text = { Text("See Who Likes You") },
                        leadingIcon = { Icon(Icons.Filled.Favorite, contentDescription = null) },
                        onClick = { likesMenuOpen = false; onOpenActivity() }
                    )
                    DropdownMenuItem(
                        text = { Text("Meetzo Premium") },
                        leadingIcon = { Icon(Icons.Filled.WorkspacePremium, contentDescription = null) },
                        onClick = { likesMenuOpen = false; onOpenPremium() }
                    )
                }
            }

            IconButton(onClick = onOpenFilters, modifier = Modifier.size(36.dp)) {
                BadgedBox(badge = { if (activeFilterCount > 0) Badge { Text("$activeFilterCount") } }) {
                    Icon(Icons.Filled.Tune, contentDescription = I18nManager.t("nav.filters", "Filters"), modifier = Modifier.size(20.dp))
                }
            }

            IconButton(onClick = onOpenNotifications, modifier = Modifier.size(36.dp)) {
                BadgedBox(badge = {
                    if (unreadNotifications > 0) {
                        Badge { Text(if (unreadNotifications > 99) "99+" else "$unreadNotifications") }
                    }
                }) {
                    Icon(Icons.Filled.Notifications, contentDescription = "Notifications", modifier = Modifier.size(20.dp))
                }
            }

            IconButton(onClick = onOpenPremium, modifier = Modifier.size(36.dp)) {
                Icon(Icons.Filled.WorkspacePremium, contentDescription = "Premium", tint = Color(0xFFD97706), modifier = Modifier.size(20.dp))
            }

            IconButton(onClick = onOpenDrawer, modifier = Modifier.size(36.dp)) {
                val menuBadge = (unreadNotifications + claimableRewards).coerceAtLeast(0)
                BadgedBox(badge = {
                    if (menuBadge > 0) {
                        Badge { Text(if (menuBadge > 99) "99+" else "$menuBadge") }
                    }
                }) {
                    Icon(Icons.Filled.Menu, contentDescription = "More", modifier = Modifier.size(21.dp))
                }
            }
        }
    }
}

@Composable
fun AnnouncementBanner(announcement: PublicAnnouncement?) {
    if (announcement == null || announcement.text.isBlank()) return
    val bg = when (announcement.level.lowercase()) {
        "warning" -> Color(0xFFFEF3C7)
        "error", "critical" -> MaterialTheme.colorScheme.errorContainer
        else -> MaterialTheme.colorScheme.tertiaryContainer
    }
    val fg = when (announcement.level.lowercase()) {
        "warning" -> Color(0xFF92400E)
        "error", "critical" -> MaterialTheme.colorScheme.onErrorContainer
        else -> MaterialTheme.colorScheme.onTertiaryContainer
    }
    Surface(color = bg, modifier = Modifier.fillMaxWidth()) {
        Text(
            text = announcement.text,
            color = fg,
            fontSize = 12.sp,
            fontWeight = FontWeight.Medium,
            modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp)
        )
    }
}

@Composable
fun FeedbackModalDialog(
    open: Boolean,
    onDismiss: () -> Unit,
    onSubmit: (category: String, message: String, rating: Int) -> Unit
) {
    if (!open) return
    var category by remember { mutableStateOf("general") }
    var message by remember { mutableStateOf("") }
    var rating by remember { mutableIntStateOf(5) }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Share Feedback") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("Help us improve Meetzo.", fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    listOf("general" to "General", "bug" to "Bug", "feature" to "Idea").forEach { (k, label) ->
                        FilterChip(selected = category == k, onClick = { category = k }, label = { Text(label, fontSize = 12.sp) })
                    }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text("Rating:", fontSize = 13.sp)
                    (1..5).forEach { s ->
                        IconButton(onClick = { rating = s }, modifier = Modifier.size(32.dp)) {
                            Icon(
                                Icons.Filled.Star,
                                contentDescription = "$s stars",
                                tint = if (s <= rating) Color(0xFFF59E0B) else MaterialTheme.colorScheme.outline
                            )
                        }
                    }
                }
                OutlinedTextField(
                    value = message,
                    onValueChange = { message = it },
                    label = { Text("Your message") },
                    minLines = 3,
                    modifier = Modifier.fillMaxWidth()
                )
            }
        },
        confirmButton = {
            Button(
                onClick = { onSubmit(category, message.trim(), rating); onDismiss() },
                enabled = message.trim().length >= 4
            ) { Text("Send") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel") } }
    )
}

@Composable
fun TrialCelebrationDialog(
    open: Boolean,
    expiresAt: String?,
    onDismiss: () -> Unit
) {
    if (!open) return
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("7-Day Premium Trial Unlocked!") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("2 verified friends unlocked 7 days of Meetzo Premium for you!", fontWeight = FontWeight.SemiBold)
                Text("Enjoy Unlimited Likes, See Who Likes You, Country Filters, and Read Receipts for 7 days.")
                if (!expiresAt.isNullOrBlank()) {
                    Text("Active until: ${expiresAt.take(10)}", fontSize = 12.sp, color = MaterialTheme.colorScheme.primary)
                }
            }
        },
        confirmButton = { Button(onClick = onDismiss) { Text("Awesome, let's go!") } }
    )
}
