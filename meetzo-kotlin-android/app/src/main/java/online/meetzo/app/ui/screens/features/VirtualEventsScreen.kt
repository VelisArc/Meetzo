package online.meetzo.app.ui.screens.features

import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack

import online.meetzo.app.networking.apis.*

import androidx.compose.foundation.*
import androidx.compose.foundation.shape.*
import androidx.compose.ui.*
import androidx.compose.ui.graphics.*
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.*
import androidx.compose.ui.text.style.*
import androidx.compose.ui.unit.*

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.compose.rememberNavController
import coil.compose.AsyncImage
import coil.request.ImageRequest
import kotlinx.coroutines.launch
import online.meetzo.app.R
import online.meetzo.app.networking.apis.VirtualEventsApiService
import online.meetzo.app.networking.apis.VirtualEventsApiService.*
import androidx.compose.material3.TopAppBar

import online.meetzo.app.ui.theme.MeetzoTheme
import online.meetzo.app.utils.DeviceInfo
import online.meetzo.app.viewmodel.VirtualEventsViewModel
import online.meetzo.app.viewmodel.VirtualEventsViewModel.*

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun VirtualEventsScreen(
    navController: androidx.navigation.NavController = rememberNavController(),
    viewModel: VirtualEventsViewModel = hiltViewModel()
) {
    val uiState by viewModel.uiState.collectAsStateWithLifecycle()

    LaunchedEffect(Unit) {
        viewModel.loadEvents()
    }

    Scaffold(
        topBar = {
            TopAppBar(
            title = { Text(stringResource(R.string.virtual_events_title)) },
            navigationIcon = { IconButton(onClick = { navController.popBackStack() }) { Icon(imageVector = Icons.AutoMirrored.Filled.ArrowBack, contentDescription = null) } },
                actions = {
                    IconButton(onClick = { viewModel.showFilters() }) {
                        Icon(
                            painter = painterResource(R.drawable.ic_filter),
                            contentDescription = stringResource(R.string.filters)
                        )
                    }
                    IconButton(onClick = { viewModel.showCreateEvent() }) {
                        Icon(
                            painter = painterResource(R.drawable.ic_plus),
                            contentDescription = stringResource(R.string.create_event)
                        )
                    }
                }
            )
        }
    ) { padding ->
        Box(Modifier
            .fillMaxSize()
            .padding(padding)
        ) {
            Column(modifier = Modifier.fillMaxSize()) {
                // Search and Filter Bar
                SearchFilterBar(
                    searchQuery = uiState.searchQuery,
                    onSearchChange = { viewModel.setSearchQuery(it) },
                    selectedCategory = uiState.selectedCategory,
                    selectedEventType = uiState.selectedEventType,
                    selectedStatus = uiState.selectedStatus,
                    upcomingOnly = uiState.upcomingOnly,
                    onCategoryChange = { viewModel.setCategory(it) },
                    onEventTypeChange = { viewModel.setEventType(it) },
                    onStatusChange = { viewModel.setStatus(it) },
                    onUpcomingToggle = { viewModel.setUpcomingOnly(it) }
                )

                // Events List
                if (uiState.isLoading && uiState.events.isEmpty()) {
                    Box(
                        modifier = Modifier.fillMaxSize(),
                        contentAlignment = Alignment.Center
                    ) {
                        CircularProgressIndicator()
                    }
                } else if (uiState.events.isEmpty()) {
                    Box(
                        modifier = Modifier
                            .fillMaxSize()
                            .padding(16.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        EmptyState(
                            icon = R.drawable.ic_calendar,
                            titleRes = R.string.no_events,
                            descRes = R.string.no_events_desc,
                            actionTextRes = R.string.create_event,
                            onActionClick = { viewModel.showCreateEvent() }
                        )
                    }
                } else {
                    EventsList(
                        events = uiState.events,
                        onEventClick = { event ->
                            viewModel.showEventDetail(event)
                        },
                        onLoadMore = {
                            if (!uiState.isLoadingMore && uiState.hasMore) {
                                viewModel.loadMoreEvents()
                            }
                        },
                        isLoadingMore = uiState.isLoadingMore,
                        hasMore = uiState.hasMore
                    )
                }
            }
        }

        if (uiState.showEventDetail && uiState.selectedEvent != null) {
            val detailEvent = uiState.selectedEvent!!
            var detailMsg by remember(detailEvent.id) { mutableStateOf<String?>(null) }
            var acting by remember(detailEvent.id) { mutableStateOf(false) }
            val isRegistered = detailEvent.attendeeStatus == "registered" || detailEvent.attendeeStatus == "checked_in"
            AlertDialog(
                onDismissRequest = { viewModel.hideEventDetail() },
                title = { Text(detailEvent.title, fontWeight = FontWeight.Bold) },
                text = {
                    Column(
                        modifier = Modifier.verticalScroll(rememberScrollState()),
                        verticalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Text(
                            "${getEventTypeLabel(detailEvent.eventType)} · ${getCategoryLabel(detailEvent.category)}",
                            style = MaterialTheme.typography.labelMedium,
                            color = MaterialTheme.colorScheme.primary
                        )
                        if (detailEvent.description.isNotBlank()) {
                            Text(detailEvent.description, style = MaterialTheme.typography.bodyMedium)
                        }
                        Text(
                            "${formatDateTime(detailEvent.startTime)} · ${formatTimeRange(detailEvent.startTime, detailEvent.endTime)}",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                        Text(
                            "Host: ${detailEvent.hostName} · ${detailEvent.registeredCount}/${detailEvent.maxParticipants} spots",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                        detailMsg?.let { msg ->
                            Text(msg, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.primary)
                        }
                    }
                },
                confirmButton = {
                    Button(
                        enabled = !acting,
                        onClick = {
                            acting = true
                            if (isRegistered) {
                                viewModel.cancelRegistration(detailEvent.id) { ok ->
                                    acting = false
                                    detailMsg = if (ok) "Registration cancelled." else "Unable to cancel registration."
                                }
                            } else {
                                viewModel.registerForEvent(detailEvent.id) { ok, status ->
                                    acting = false
                                    detailMsg = if (ok) "Registered (${status ?: "confirmed"})!" else (status ?: "Unable to register.")
                                }
                            }
                        }
                    ) {
                        Text(if (isRegistered) "Cancel RSVP" else "RSVP / Join")
                    }
                },
                dismissButton = {
                    TextButton(onClick = { viewModel.hideEventDetail() }) { Text("Close") }
                }
            )
        }

        if (viewModel.showFilters) {
            AlertDialog(
                onDismissRequest = { viewModel.hideFilters() },
                title = { Text("Event Filters") },
                text = {
                    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text("Status", style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.SemiBold)
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            listOf("scheduled" to "Upcoming", "live" to "Live", "ended" to "Past").forEach { (value, label) ->
                                androidx.compose.material3.FilterChip(
                                    selected = uiState.selectedStatus == value,
                                    onClick = { viewModel.setStatus(value) },
                                    label = { Text(label) }
                                )
                            }
                        }
                        Text("Format", style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.SemiBold)
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            listOf(null to "All", "speed_dating" to "Speed Dating", "mixer" to "Mixer", "workshop" to "Workshop", "game_night" to "Game Night").forEach { (value, label) ->
                                androidx.compose.material3.FilterChip(
                                    selected = uiState.selectedEventType == value,
                                    onClick = { viewModel.setEventType(value) },
                                    label = { Text(label) }
                                )
                            }
                        }
                    }
                },
                confirmButton = {
                    Button(onClick = { viewModel.hideFilters() }) { Text("Apply") }
                },
                dismissButton = {
                    TextButton(onClick = {
                        viewModel.setCategory(null)
                        viewModel.setEventType(null)
                        viewModel.setStatus("scheduled")
                        viewModel.hideFilters()
                    }) { Text("Reset") }
                }
            )
        }

        if (viewModel.showCreateEvent) {
            var title by remember { mutableStateOf("") }
            var description by remember { mutableStateOf("") }
            var eventType by remember { mutableStateOf("mixer") }
            var category by remember { mutableStateOf("social") }
            var creating by remember { mutableStateOf(false) }
            var createErr by remember { mutableStateOf<String?>(null) }
            AlertDialog(
                onDismissRequest = { viewModel.hideCreateEvent() },
                title = { Text(stringResource(R.string.create_event)) },
                text = {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedTextField(
                            value = title,
                            onValueChange = { title = it.take(100) },
                            label = { Text("Event title") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth()
                        )
                        OutlinedTextField(
                            value = description,
                            onValueChange = { description = it.take(500) },
                            label = { Text("Description") },
                            minLines = 2,
                            modifier = Modifier.fillMaxWidth()
                        )
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            listOf("mixer" to "Mixer", "speed_dating" to "Speed Dating", "game_night" to "Games", "workshop" to "Workshop").forEach { (id, label) ->
                                androidx.compose.material3.FilterChip(
                                    selected = eventType == id,
                                    onClick = { eventType = id },
                                    label = { Text(label) }
                                )
                            }
                        }
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            listOf("social" to "Social", "dating" to "Dating", "learning" to "Learning").forEach { (id, label) ->
                                androidx.compose.material3.FilterChip(
                                    selected = category == id,
                                    onClick = { category = id },
                                    label = { Text(label) }
                                )
                            }
                        }
                        createErr?.let { err ->
                            Text(err, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
                        }
                    }
                },
                confirmButton = {
                    Button(
                        enabled = title.trim().length >= 3 && !creating,
                        onClick = {
                            creating = true
                            createErr = null
                            val now = java.time.Instant.now().plusSeconds(3600)
                            val end = now.plusSeconds(5400)
                            viewModel.createEvent(
                                CreateEventRequest(
                                    title = title.trim(),
                                    description = description.trim(),
                                    eventType = eventType,
                                    category = category,
                                    startTime = now.toString(),
                                    endTime = end.toString()
                                )
                            ) { ok, err ->
                                creating = false
                                if (!ok) createErr = err ?: "Could not create event"
                            }
                        }
                    ) { Text(if (creating) "Creating..." else "Create") }
                },
                dismissButton = {
                    TextButton(onClick = { viewModel.hideCreateEvent() }) { Text("Cancel") }
                }
            )
        }
    }
}

@Composable
fun SearchFilterBar(
    searchQuery: String,
    onSearchChange: (String) -> Unit,
    selectedCategory: String?,
    selectedEventType: String?,
    selectedStatus: String,
    upcomingOnly: Boolean,
    onCategoryChange: (String?) -> Unit,
    onEventTypeChange: (String?) -> Unit,
    onStatusChange: (String) -> Unit,
    onUpcomingToggle: (Boolean) -> Unit
) {
    Column(modifier = Modifier
        .fillMaxWidth()
        .padding(16.dp)
        .padding(bottom = 8.dp)
    ) {
        // Search
        TextField(
            value = searchQuery,
            onValueChange = onSearchChange,
            modifier = Modifier.fillMaxWidth(),
            placeholder = { Text(stringResource(R.string.search_events)) },
            leadingIcon = { Icon(painterResource(R.drawable.ic_search), contentDescription = null) },
            singleLine = true,
            shape = RoundedCornerShape(12.dp),
            colors = TextFieldDefaults.colors(
                focusedContainerColor = MaterialTheme.colorScheme.surface,
                unfocusedContainerColor = MaterialTheme.colorScheme.surface,
                focusedIndicatorColor = MaterialTheme.colorScheme.primary,
                unfocusedIndicatorColor = MaterialTheme.colorScheme.outlineVariant
            )
        )

        // Filters
        Spacer(Modifier.height(12.dp))
        @OptIn(ExperimentalLayoutApi::class)
        FlowRow(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            FilterChip(
                text = stringResource(R.string.all_categories),
                selected = selectedCategory == null,
                onClick = { onCategoryChange(null) }
            )
            FilterChip(
                text = stringResource(R.string.dating),
                selected = selectedCategory == "dating",
                onClick = { onCategoryChange("dating") }
            )
            FilterChip(
                text = stringResource(R.string.social),
                selected = selectedCategory == "social",
                onClick = { onCategoryChange("social") }
            )
            FilterChip(
                text = stringResource(R.string.learning),
                selected = selectedCategory == "learning",
                onClick = { onCategoryChange("learning") }
            )
        }

        Spacer(Modifier.height(8.dp))
        @OptIn(ExperimentalLayoutApi::class)
        FlowRow(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            listOf("speed_dating", "mixer", "workshop", "watch_party", "game_night", "discussion").forEach { type ->
                FilterChip(
                    text = getEventTypeLabel(type),
                    selected = selectedEventType == type,
                    onClick = { onEventTypeChange(if (selectedEventType == type) null else type) }
                )
            }
        }

        Spacer(Modifier.height(8.dp))
        @OptIn(ExperimentalLayoutApi::class)
        FlowRow(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            listOf("scheduled", "live", "ended").forEach { status ->
                FilterChip(
                    text = getStatusLabel(status),
                    selected = selectedStatus == status,
                    onClick = { onStatusChange(status) }
                )
            }
            FilterChip(
                text = "Upcoming only",
                selected = upcomingOnly,
                onClick = { onUpcomingToggle(!upcomingOnly) }
            )
        }
    }
}

@Composable
fun FilterChip(text: String, selected: Boolean, onClick: () -> Unit) {
    FilterChip(
        selected = selected,
        onClick = onClick,
        label = { Text(text) },
        colors = FilterChipDefaults.filterChipColors(
            selectedContainerColor = MaterialTheme.colorScheme.primaryContainer,
            selectedLabelColor = MaterialTheme.colorScheme.onPrimaryContainer,
            containerColor = MaterialTheme.colorScheme.surfaceContainerHighest,
            labelColor = MaterialTheme.colorScheme.onSurfaceVariant
        ),
        shape = RoundedCornerShape(20.dp)
    )
}

@Composable
fun EventsList(
    events: List<VirtualEvent>,
    onEventClick: (VirtualEvent) -> Unit,
    onLoadMore: () -> Unit,
    isLoadingMore: Boolean,
    hasMore: Boolean
) {
    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        items(events) { event ->
            EventCard(event = event, onClick = { onEventClick(event) })
        }
        if (hasMore) {
            item {
                if (isLoadingMore) {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(16.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        CircularProgressIndicator()
                    }
                } else {
                    TextButton(
                        onClick = onLoadMore,
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(16.dp)
                    ) {
                        Text(stringResource(R.string.load_more))
                    }
                }
            }
        }
    }
}

@Composable
@OptIn(ExperimentalLayoutApi::class)
fun EventCard(event: VirtualEvent, onClick: () -> Unit) {
    Card(
        modifier = Modifier.fillMaxWidth(),
        onClick = onClick,
        elevation = CardDefaults.cardElevation(defaultElevation = 4.dp),
        shape = RoundedCornerShape(16.dp)
    ) {
        Column {
            // Thumbnail
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(180.dp)
            ) {
                event.thumbnailUrl?.let { url ->
                    AsyncImage(
                        model = ImageRequest.Builder(LocalContext.current).data(url).build(),
                        contentDescription = null,
                        contentScale = ContentScale.Crop,
                        modifier = Modifier.fillMaxSize()
                    )
                }
                if (event.thumbnailUrl == null) {
                    Box(
                        modifier = Modifier
                            .fillMaxSize()
                            .background(MaterialTheme.colorScheme.primaryContainer),
                        contentAlignment = Alignment.Center
                    ) {
                        Icon(
                            painter = painterResource(getEventTypeIcon(event.eventType)),
                            contentDescription = null,
                            tint = MaterialTheme.colorScheme.onPrimaryContainer,
                            modifier = Modifier.size(64.dp),
                        )
                    }
                }

                // Status badge
                Box(
                    modifier = Modifier
                        .align(Alignment.TopEnd)
                        .padding(12.dp)
                ) {
                    StatusBadge(status = event.status)
                }

                // Type & Category badges
                Box(
                    modifier = Modifier
                        .align(Alignment.BottomStart)
                        .padding(12.dp)
                ) {
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        TypeBadge(
                            text = getEventTypeLabel(event.eventType),
                            icon = getEventTypeIcon(event.eventType)
                        )
                        TypeBadge(
                            text = getCategoryLabel(event.category),
                            icon = getCategoryIcon(event.category)
                        )
                    }
                }
            }

            // Event Info
            Column(modifier = Modifier.padding(16.dp)) {
                Text(
                    text = event.title,
                    style = MaterialTheme.typography.titleMedium,
                    color = MaterialTheme.colorScheme.primary,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis
                )
                Spacer(Modifier.height(4.dp))
                Text(
                    text = event.description,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis
                )
                Spacer(Modifier.height(12.dp))
                EventInfoRow(
                    hostName = event.hostName,
                    hostPhotos = event.hostPhotos,
                    startTime = event.startTime,
                    endTime = event.endTime,
                    location = event.location,
                    currentParticipants = event.currentParticipants,
                    maxParticipants = event.maxParticipants,
                    entryFeeCredits = event.entryFeeCredits,
                    tags = event.tags
                )
            }
        }
    }
}

@Composable
@OptIn(ExperimentalLayoutApi::class)
fun EventInfoRow(
    hostName: String,
    hostPhotos: List<String>,
    startTime: String,
    endTime: String,
    location: String?,
    currentParticipants: Int,
    maxParticipants: Int,
    entryFeeCredits: Int,
    tags: List<String>
) {
    Column {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            hostPhotos.firstOrNull()?.let { photo ->
                AsyncImage(
                    model = ImageRequest.Builder(LocalContext.current).data(photo).build(),
                    contentDescription = hostName,
                    modifier = Modifier.size(32.dp).clip(CircleShape),
                    contentScale = ContentScale.Crop
                )
            }
            Text(
                text = hostName,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
        Spacer(Modifier.height(8.dp))
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            InfoItem(icon = R.drawable.ic_calendar, text = formatDateTime(startTime))
            InfoItem(icon = R.drawable.ic_clock, text = formatTimeRange(startTime, endTime))
            location?.let {
                InfoItem(icon = R.drawable.ic_map_pin, text = it)
            }
        }
        Spacer(Modifier.height(8.dp))
        Row(
            horizontalArrangement = Arrangement.spacedBy(16.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            InfoItem(
                icon = R.drawable.ic_users,
                text = stringResource(R.string.participants, currentParticipants, maxParticipants)
            )
            val progress = if (maxParticipants > 0) currentParticipants.toFloat() / maxParticipants else 0f
            Box(
                modifier = Modifier
                    .weight(1f)
                    .height(4.dp)
                    .padding(horizontal = 8.dp)
                    .background(MaterialTheme.colorScheme.surfaceContainerHighest, RoundedCornerShape(2.dp))
            ) {
                Box(
                    modifier = Modifier
                        .fillMaxHeight()
                        .fillMaxWidth(progress.coerceIn(0f, 1f))
                        .background(MaterialTheme.colorScheme.primary, RoundedCornerShape(2.dp))
                )
            }
        }
        if (entryFeeCredits > 0) InfoItem(
            icon = R.drawable.ic_ticket,
            text = stringResource(R.string.entry_fee, entryFeeCredits),
            iconTint = MaterialTheme.colorScheme.tertiary
        )
        if (tags.isNotEmpty()) FlowRow(
            modifier = Modifier.padding(top = 8.dp),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            tags.forEach { tag ->
                Surface(
                    color = MaterialTheme.colorScheme.primaryContainer,
                    shape = RoundedCornerShape(16.dp)
                ) {
                    Text(
                        tag,
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onPrimaryContainer,
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
                    )
                }
            }
        }
    }
}

@Composable
fun InfoItem(icon: Int, text: String, iconTint: Color = MaterialTheme.colorScheme.onSurfaceVariant) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(4.dp)
    ) {
        Icon(
            painter = painterResource(icon),
            contentDescription = null,
            tint = iconTint,
                modifier = Modifier.size(16.dp),
        )
        Text(
            text = text,
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
    }
}

@Composable
fun StatusBadge(status: String) {
    val (backgroundColor, textColor) = when (status) {
        "live" -> MaterialTheme.colorScheme.primary to MaterialTheme.colorScheme.onPrimary
        "scheduled" -> MaterialTheme.colorScheme.secondaryContainer to MaterialTheme.colorScheme.onSecondaryContainer
        "ended" -> MaterialTheme.colorScheme.surfaceContainerHighest to MaterialTheme.colorScheme.onSurfaceVariant
        "cancelled" -> MaterialTheme.colorScheme.errorContainer to MaterialTheme.colorScheme.onErrorContainer
        else -> MaterialTheme.colorScheme.surfaceContainerHighest to MaterialTheme.colorScheme.onSurfaceVariant
    }

    Box(
        modifier = Modifier
            .background(backgroundColor, RoundedCornerShape(12.dp))
            .padding(horizontal = 8.dp, vertical = 4.dp)
    ) {
        Text(
            text = getStatusLabel(status),
            style = MaterialTheme.typography.labelSmall,
            color = textColor,
            fontWeight = FontWeight.Bold
        )
    }
}

@Composable
fun TypeBadge(text: String, icon: Int) {
    Box(
        modifier = Modifier
            .background(MaterialTheme.colorScheme.primaryContainer, RoundedCornerShape(12.dp))
            .padding(horizontal = 8.dp, vertical = 4.dp)
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Icon(
                painter = painterResource(icon),
                contentDescription = null,
                tint = MaterialTheme.colorScheme.onPrimaryContainer,
                modifier = Modifier.size(14.dp),
            )
            Spacer(Modifier.width(4.dp))
            Text(
                text = text,
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onPrimaryContainer,
                fontWeight = FontWeight.Medium
            )
        }
    }
}

@Composable
fun EmptyState(icon: Int, titleRes: Int, descRes: Int, actionTextRes: Int, onActionClick: () -> Unit) {
    Column(
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Icon(
            painter = painterResource(icon),
            contentDescription = null,
            tint = MaterialTheme.colorScheme.primary.copy(alpha = 0.3f),
                modifier = Modifier.size(64.dp),
        )
        Spacer(Modifier.height(16.dp))
        Text(
            text = stringResource(titleRes),
            style = MaterialTheme.typography.titleMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
        Spacer(Modifier.height(8.dp))
        Text(
            text = stringResource(descRes),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.7f),
            textAlign = TextAlign.Center
        )
        Spacer(Modifier.height(24.dp))
        Button(onClick = onActionClick) {
            Text(stringResource(actionTextRes))
        }
    }
}

fun getEventTypeIcon(type: String): Int {
    return when (type) {
        "speed_dating" -> R.drawable.ic_heart
        "mixer" -> R.drawable.ic_users
        "workshop" -> R.drawable.ic_book_open
        "watch_party" -> R.drawable.ic_video
        "game_night" -> R.drawable.ic_gamepad
        "discussion" -> R.drawable.ic_message_square
        else -> R.drawable.ic_sparkles
    }
}

fun getEventTypeLabel(type: String): String {
    return when (type) {
        "speed_dating" -> "Speed Dating"
        "mixer" -> "Mixer"
        "workshop" -> "Workshop"
        "watch_party" -> "Watch Party"
        "game_night" -> "Game Night"
        "discussion" -> "Discussion"
        else -> "Custom"
    }
}

fun getCategoryIcon(category: String): Int {
    return when (category) {
        "dating" -> R.drawable.ic_heart
        "social" -> R.drawable.ic_users
        "learning" -> R.drawable.ic_book_open
        "entertainment" -> R.drawable.ic_video
        "wellness" -> R.drawable.ic_dumbbell
        "professional" -> R.drawable.ic_trophy
        "hobby" -> R.drawable.ic_coffee
        else -> R.drawable.ic_sparkles
    }
}

fun getCategoryLabel(category: String): String {
    return when (category) {
        "dating" -> "Dating"
        "social" -> "Social"
        "learning" -> "Learning"
        "entertainment" -> "Entertainment"
        "wellness" -> "Wellness"
        "professional" -> "Professional"
        "hobby" -> "Hobby"
        else -> "Other"
    }
}

fun getStatusLabel(status: String): String {
    return when (status) {
        "live" -> "Live"
        "scheduled" -> "Upcoming"
        "ended" -> "Ended"
        "cancelled" -> "Cancelled"
        else -> status
    }
}

fun formatDateTime(isoString: String): String {
    return try {
        val instant = java.time.Instant.parse(isoString)
        val zone = java.time.ZoneId.systemDefault()
        val formatter = java.time.format.DateTimeFormatter.ofPattern("EEE, MMM d, yyyy")
        instant.atZone(zone).format(formatter)
    } catch (e: Exception) {
        isoString
    }
}

fun formatTimeRange(start: String, end: String): String {
    return try {
        val startInstant = java.time.Instant.parse(start)
        val endInstant = java.time.Instant.parse(end)
        val zone = java.time.ZoneId.systemDefault()
        val timeFormatter = java.time.format.DateTimeFormatter.ofPattern("HH:mm")
        "${startInstant.atZone(zone).format(timeFormatter)} - ${endInstant.atZone(zone).format(timeFormatter)}"
    } catch (e: Exception) {
        "$start - $end"
    }
}
