package online.meetzo.app.ui.components

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage
import online.meetzo.app.BuildConfig
import online.meetzo.app.ui.theme.*

data class HeroStat(val label: String, val value: String)

data class PodiumEntry(
    val rank: Int,
    val title: String,
    val subtitle: String,
    val metric: String,
    val isOwn: Boolean = false,
    val uid: String = "",
    val avatarUrl: String? = null,
    val secondaryUid: String = "",
    val secondaryAvatarUrl: String? = null,
    val tier: String = ""
)

@Composable
fun MeetzoUserAvatar(
    photoUrl: String?,
    name: String,
    size: Dp = 40.dp,
    borderColor: Color = Color.White,
    onClick: (() -> Unit)? = null
) {
    val initial = name.trim().firstOrNull()?.uppercaseChar()?.toString() ?: "?"
    val normalizedUrl = remember(photoUrl) {
        val raw = photoUrl?.trim().orEmpty()
        when {
            raw.isBlank() -> null
            raw.startsWith("http://", ignoreCase = true) || raw.startsWith("https://", ignoreCase = true) -> raw
            raw.startsWith("/") -> BuildConfig.API_URL.trimEnd('/') + raw
            else -> null
        }
    }
    var loadFailed by remember(normalizedUrl) { mutableStateOf(false) }

    Box(
        modifier = Modifier
            .size(size)
            .clip(CircleShape)
            .background(MeetzoRoseSoft)
            .border(1.5.dp, borderColor, CircleShape)
            .let { mod -> if (onClick != null) mod.clickable(onClick = onClick) else mod },
        contentAlignment = Alignment.Center
    ) {
        Text(
            text = initial,
            fontWeight = FontWeight.Bold,
            fontSize = (size.value * 0.38f).sp,
            color = MeetzoRoseDark
        )
        if (!normalizedUrl.isNullOrBlank() && !loadFailed) {
            AsyncImage(
                model = normalizedUrl,
                contentDescription = name,
                contentScale = ContentScale.Crop,
                onError = { loadFailed = true },
                modifier = Modifier.fillMaxSize()
            )
        }
    }
}

@Composable
fun PremiumHeroBanner(
    title: String,
    subtitle: String,
    badgeText: String? = null,
    icon: ImageVector = Icons.Filled.AutoAwesome,
    gradientColors: List<Color> = listOf(MeetzoInk, MeetzoPlum, MeetzoRoyalDark),
    stats: List<HeroStat> = emptyList(),
    modifier: Modifier = Modifier,
    actionContent: (@Composable () -> Unit)? = null
) {
    Surface(
        modifier = modifier.fillMaxWidth(),
        shape = RoundedCornerShape(24.dp),
        shadowElevation = 6.dp,
        border = BorderStroke(1.dp, MeetzoGold.copy(alpha = 0.35f))
    ) {
        Box(
            modifier = Modifier
                .background(Brush.linearGradient(gradientColors))
                .padding(20.dp)
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.Top
                ) {
                    Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        badgeText?.let { badge ->
                            Surface(
                                color = MeetzoGold.copy(alpha = 0.2f),
                                shape = RoundedCornerShape(999.dp),
                                border = BorderStroke(1.dp, MeetzoGold.copy(alpha = 0.55f))
                            ) {
                                Text(
                                    text = badge.uppercase(),
                                    color = MeetzoGoldLight,
                                    fontSize = 10.sp,
                                    fontWeight = FontWeight.Bold,
                                    letterSpacing = 1.sp,
                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
                                )
                            }
                        }
                        Text(
                            text = title,
                            color = Color.White,
                            fontSize = 24.sp,
                            fontWeight = FontWeight.ExtraBold,
                            lineHeight = 28.sp
                        )
                        Text(
                            text = subtitle,
                            color = Color.White.copy(alpha = 0.8f),
                            fontSize = 13.sp,
                            lineHeight = 18.sp
                        )
                    }
                    Spacer(Modifier.width(12.dp))
                    Box(
                        modifier = Modifier
                            .size(50.dp)
                            .clip(RoundedCornerShape(16.dp))
                            .background(Color.White.copy(alpha = 0.14f))
                            .border(1.dp, Color.White.copy(alpha = 0.2f), RoundedCornerShape(16.dp)),
                        contentAlignment = Alignment.Center
                    ) {
                        Icon(icon, contentDescription = null, tint = MeetzoGoldLight, modifier = Modifier.size(26.dp))
                    }
                }

                if (stats.isNotEmpty()) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        stats.forEach { stat ->
                            Surface(
                                color = Color.White.copy(alpha = 0.10f),
                                shape = RoundedCornerShape(14.dp),
                                border = BorderStroke(1.dp, Color.White.copy(alpha = 0.14f)),
                                modifier = Modifier.weight(1f)
                            ) {
                                Column(
                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 8.dp),
                                    horizontalAlignment = Alignment.CenterHorizontally
                                ) {
                                    Text(
                                        text = stat.value,
                                        color = Color.White,
                                        fontWeight = FontWeight.ExtraBold,
                                        fontSize = 16.sp,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                    Text(
                                        text = stat.label,
                                        color = Color.White.copy(alpha = 0.72f),
                                        fontSize = 11.sp,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                }
                            }
                        }
                    }
                }

                actionContent?.invoke()
            }
        }
    }
}

@Composable
fun AnimatedXpBar(
    label: String,
    current: Int,
    target: Int,
    progressColor: Color = MeetzoGold,
    trackColor: Color = Color.White.copy(alpha = 0.20f),
    textColor: Color = Color.White,
    modifier: Modifier = Modifier
) {
    val safeTarget = target.coerceAtLeast(1)
    val rawProgress = (current.toFloat() / safeTarget).coerceIn(0f, 1f)
    val animated by animateFloatAsState(targetValue = rawProgress, animationSpec = tween(600), label = "xp_bar")
    Column(modifier = modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            Text(label, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = textColor)
            Text("$current / $safeTarget", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = textColor.copy(alpha = 0.9f))
        }
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(8.dp)
                .clip(RoundedCornerShape(999.dp))
                .background(trackColor)
        ) {
            Box(
                modifier = Modifier
                    .fillMaxWidth(animated)
                    .fillMaxHeight()
                    .clip(RoundedCornerShape(999.dp))
                    .background(Brush.horizontalGradient(listOf(progressColor, MeetzoGoldLight)))
            )
        }
    }
}

@Composable
fun MetallicRankBadge(rank: Int, size: Dp = 36.dp) {
    val (bgBrush, borderColor, textColor) = when (rank) {
        1 -> Triple(
            Brush.linearGradient(listOf(Color(0xFFFDE68A), MeetzoGold)),
            Color(0xFFB45309),
            Color(0xFF451A03)
        )
        2 -> Triple(
            Brush.linearGradient(listOf(Color(0xFFF1F5F9), Color(0xFF94A3B8))),
            Color(0xFF64748B),
            Color(0xFF0F172A)
        )
        3 -> Triple(
            Brush.linearGradient(listOf(Color(0xFFFDBA74), Color(0xFFB45309))),
            Color(0xFF78350F),
            Color.White
        )
        else -> Triple(
            Brush.linearGradient(listOf(MaterialTheme.colorScheme.surfaceVariant, MaterialTheme.colorScheme.surfaceVariant)),
            MaterialTheme.colorScheme.outline,
            MaterialTheme.colorScheme.onSurface
        )
    }

    Box(
        modifier = Modifier
            .size(size)
            .clip(CircleShape)
            .background(bgBrush)
            .border(1.5.dp, borderColor, CircleShape),
        contentAlignment = Alignment.Center
    ) {
        Text(
            text = if (rank <= 3) "#$rank" else "$rank",
            fontSize = if (rank <= 9) 13.sp else 11.sp,
            fontWeight = FontWeight.ExtraBold,
            color = textColor
        )
    }
}

@Composable
fun MetallicLeaderboardPodium(
    entries: List<PodiumEntry>,
    modifier: Modifier = Modifier,
    onEntryClick: ((PodiumEntry) -> Unit)? = null
) {
    if (entries.isEmpty()) return
    val top3 = entries.take(3)
    val ordered = when (top3.size) {
        1 -> listOf(top3[0])
        2 -> listOf(top3[1], top3[0])
        else -> listOf(top3[1], top3[0], top3[2])
    }

    Surface(
        modifier = modifier.fillMaxWidth(),
        shape = RoundedCornerShape(20.dp),
        color = MaterialTheme.colorScheme.surface,
        tonalElevation = 2.dp,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(10.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.Bottom
        ) {
            ordered.forEach { entry ->
                val isFirst = entry.rank == 1
                val highlightBg = when (entry.rank) {
                    1 -> MeetzoGold.copy(alpha = 0.14f)
                    2 -> MeetzoSilver.copy(alpha = 0.12f)
                    else -> MeetzoBronze.copy(alpha = 0.10f)
                }
                val strokeColor = when {
                    entry.isOwn -> MaterialTheme.colorScheme.primary
                    entry.rank == 1 -> MeetzoGold
                    entry.rank == 2 -> MeetzoSilver
                    else -> MeetzoBronze.copy(alpha = 0.7f)
                }
                Surface(
                    modifier = Modifier
                        .weight(1f)
                        .let { mod ->
                            if (onEntryClick != null && (entry.uid.isNotBlank() || entry.secondaryUid.isNotBlank())) {
                                mod.clickable { onEntryClick(entry) }
                            } else mod
                        },
                    shape = RoundedCornerShape(16.dp),
                    color = highlightBg,
                    border = BorderStroke(if (entry.isOwn) 1.5.dp else 1.dp, strokeColor)
                ) {
                    Column(
                        modifier = Modifier.padding(horizontal = 6.dp, vertical = if (isFirst) 12.dp else 8.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                            if (isFirst) {
                                Icon(Icons.Filled.EmojiEvents, contentDescription = null, tint = MeetzoGold, modifier = Modifier.size(16.dp))
                            }
                            MetallicRankBadge(entry.rank, size = if (isFirst) 26.dp else 22.dp)
                        }
                        if (!entry.secondaryAvatarUrl.isNullOrBlank() || entry.secondaryUid.isNotBlank()) {
                            Box(Modifier.width(if (isFirst) 68.dp else 56.dp), contentAlignment = Alignment.Center) {
                                Box(Modifier.align(Alignment.CenterStart)) {
                                    MeetzoUserAvatar(entry.avatarUrl, entry.title, size = if (isFirst) 38.dp else 32.dp)
                                }
                                Box(Modifier.align(Alignment.CenterEnd)) {
                                    MeetzoUserAvatar(entry.secondaryAvatarUrl, entry.title, size = if (isFirst) 38.dp else 32.dp)
                                }
                            }
                        } else {
                            MeetzoUserAvatar(entry.avatarUrl, entry.title, size = if (isFirst) 44.dp else 36.dp)
                        }
                        Text(
                            text = entry.title,
                            fontWeight = FontWeight.Bold,
                            fontSize = 12.sp,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            textAlign = TextAlign.Center
                        )
                        if (entry.tier.isNotBlank()) {
                            Text(
                                text = entry.tier,
                                fontSize = 10.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = MaterialTheme.colorScheme.primary,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        } else if (entry.subtitle.isNotBlank()) {
                            Text(
                                text = entry.subtitle,
                                fontSize = 10.sp,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                textAlign = TextAlign.Center
                            )
                        }
                        Text(
                            text = entry.metric,
                            fontWeight = FontWeight.ExtraBold,
                            fontSize = 11.sp,
                            color = if (entry.rank == 1) MeetzoGoldDark else MaterialTheme.colorScheme.onSurface,
                            maxLines = 1
                        )
                    }
                }
            }
        }
    }
}

@Composable
fun PremiumNoticeBanner(
    message: String,
    isError: Boolean = false,
    onDismiss: (() -> Unit)? = null
) {
    Surface(
        color = if (isError) MaterialTheme.colorScheme.errorContainer else Color(0xFFECFDF5),
        contentColor = if (isError) MaterialTheme.colorScheme.onErrorContainer else Color(0xFF065F46),
        shape = RoundedCornerShape(14.dp),
        border = BorderStroke(1.dp, if (isError) MaterialTheme.colorScheme.error.copy(alpha = 0.3f) else Color(0xFF10B981).copy(alpha = 0.35f)),
        modifier = Modifier.fillMaxWidth()
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Icon(
                imageVector = if (isError) Icons.Filled.ErrorOutline else Icons.Filled.CheckCircle,
                contentDescription = null,
                modifier = Modifier.size(18.dp)
            )
            Text(message, fontSize = 13.sp, fontWeight = FontWeight.Medium, modifier = Modifier.weight(1f))
            onDismiss?.let {
                IconButton(onClick = it, modifier = Modifier.size(24.dp)) {
                    Icon(Icons.Filled.Close, contentDescription = "Dismiss", modifier = Modifier.size(16.dp))
                }
            }
        }
    }
}

@Composable
fun PremiumEmptyState(
    icon: ImageVector,
    title: String,
    subtitle: String,
    actionLabel: String? = null,
    onAction: (() -> Unit)? = null,
    modifier: Modifier = Modifier
) {
    Surface(
        modifier = modifier.fillMaxWidth(),
        shape = RoundedCornerShape(20.dp),
        color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
    ) {
        Column(
            modifier = Modifier.padding(horizontal = 24.dp, vertical = 32.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Box(
                modifier = Modifier
                    .size(56.dp)
                    .clip(CircleShape)
                    .background(MaterialTheme.colorScheme.surfaceVariant),
                contentAlignment = Alignment.Center
            ) {
                Icon(icon, contentDescription = null, tint = MeetzoGoldDark, modifier = Modifier.size(28.dp))
            }
            Text(title, fontSize = 17.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center)
            Text(subtitle, fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center)
            if (actionLabel != null && onAction != null) {
                Spacer(Modifier.height(4.dp))
                Button(onClick = onAction, shape = RoundedCornerShape(999.dp)) {
                    Text(actionLabel)
                }
            }
        }
    }
}

@Composable
fun BrowseOnlySetupBanner(
    modifier: Modifier = Modifier,
    message: String = "View-only mode · Finish your profile setup to unlock rewards, claims & interactive actions.",
    actionLabel: String = "Complete Setup",
    onCompleteSetup: () -> Unit
) {
    Surface(
        modifier = modifier.fillMaxWidth(),
        shape = RoundedCornerShape(16.dp),
        color = Color(0xFFFFFBEB),
        border = BorderStroke(1.dp, Color(0xFFF59E0B).copy(alpha = 0.45f))
    ) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Icon(Icons.Filled.Lock, contentDescription = null, tint = Color(0xFFB45309), modifier = Modifier.size(18.dp))
            Text(
                text = message,
                fontSize = 12.sp,
                lineHeight = 16.sp,
                fontWeight = FontWeight.Medium,
                color = Color(0xFF78350F),
                modifier = Modifier.weight(1f)
            )
            Button(
                onClick = onCompleteSetup,
                shape = RoundedCornerShape(999.dp),
                contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp),
                modifier = Modifier.height(32.dp)
            ) {
                Text(actionLabel, fontSize = 11.sp, fontWeight = FontWeight.Bold, maxLines = 1, softWrap = false)
            }
        }
    }
}
