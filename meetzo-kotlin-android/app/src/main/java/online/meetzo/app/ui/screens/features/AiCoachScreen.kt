package online.meetzo.app.ui.screens.features

import androidx.activity.compose.BackHandler
import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Add
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.ui.text.input.ImeAction

import online.meetzo.app.networking.apis.*

import androidx.compose.foundation.*
import androidx.compose.foundation.shape.*
import androidx.compose.ui.*
import androidx.compose.ui.graphics.*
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
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.compose.rememberNavController
import coil.compose.AsyncImage
import coil.request.ImageRequest
import kotlinx.coroutines.launch
import online.meetzo.app.R
import online.meetzo.app.networking.apis.AiCoachApiService
import online.meetzo.app.networking.apis.AiCoachApiService.*
import androidx.compose.material3.TopAppBar
import online.meetzo.app.viewmodel.AiCoachViewModel
import online.meetzo.app.viewmodel.AiCoachViewModel.*
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AiCoachScreen(
    navController: androidx.navigation.NavController = rememberNavController(),
    initialMatchId: String? = null,
    initialPartnerName: String? = null,
    viewModel: AiCoachViewModel = hiltViewModel()
) {
    val uiState by viewModel.uiState.collectAsStateWithLifecycle()
    val scrollState = rememberLazyListState()
    var sessionTitleInput by remember { mutableStateOf("") }

    LaunchedEffect(Unit) {
        viewModel.loadSessions()
    }

    LaunchedEffect(initialMatchId, initialPartnerName) {
        if (!initialMatchId.isNullOrBlank()) {
            val label = initialPartnerName?.takeIf { it.isNotBlank() } ?: "Match"
            viewModel.createSession(
                title = "Coaching for $label",
                matchId = initialMatchId
            )
        }
    }

    BackHandler(enabled = uiState.activeSession != null) {
        viewModel.clearActiveSession()
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = {
                    Text(
                        uiState.activeSession?.title ?: stringResource(R.string.ai_coach_title),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                },
                navigationIcon = {
                    IconButton(onClick = {
                        if (uiState.activeSession != null) {
                            viewModel.clearActiveSession()
                        } else {
                            navController.popBackStack()
                        }
                    }) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                    }
                },
                actions = {
                    IconButton(onClick = { viewModel.showNewSessionDialog() }) {
                        Icon(Icons.Filled.Add, contentDescription = "New coaching session")
                    }
                }
            )
        }
    ) { padding ->
        Box(Modifier
            .fillMaxSize()
            .padding(padding)
            .consumeWindowInsets(padding)
            .imePadding()
        ) {
            if (uiState.showWelcome) {
                WelcomeScreen(onQuickAdviceClick = { category ->
                    viewModel.getQuickAdvice(category)
                })
            } else if (uiState.activeSession != null) {
                ChatScreen(
                    session = uiState.activeSession!!,
                    messages = uiState.messages,
                    isLoading = uiState.isLoading,
                    onSendMessage = { message ->
                        viewModel.sendMessage(message)
                    },
                    scrollState = scrollState
                )
            } else {
                SessionsListScreen(
                    sessions = uiState.sessions,
                    onSessionClick = { session ->
                        viewModel.loadSession(session.id)
                    },
                    onNewSessionClick = { viewModel.showNewSessionDialog() },
                    onSessionArchiveChange = { session ->
                        viewModel.setSessionArchived(session.id, session.status != "archived")
                    },
                )
            }

            if (uiState.showQuickAdviceLoading) {
                uiState.loadingCategory?.let { category ->
                    QuickAdviceLoadingOverlay(category = category)
                }
            }
        }
    }

    if (uiState.showNewSessionDialog) {
        AlertDialog(
            onDismissRequest = { viewModel.hideNewSessionDialog() },
            title = { Text(stringResource(R.string.create_session)) },
            text = {
                OutlinedTextField(
                    value = sessionTitleInput,
                    onValueChange = { sessionTitleInput = it },
                    label = { Text("Session topic") },
                    placeholder = { Text("e.g., First message ideas") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
            },
            confirmButton = {
                Button(
                    onClick = {
                        val title = sessionTitleInput.trim().ifBlank { "Dating Coach Session" }
                        sessionTitleInput = ""
                        viewModel.createSession(title = title)
                    }
                ) {
                    Text(stringResource(R.string.create_session))
                }
            },
            dismissButton = {
                TextButton(onClick = { viewModel.hideNewSessionDialog() }) {
                    Text("Cancel")
                }
            }
        )
    }
}

@Composable
fun WelcomeScreen(onQuickAdviceClick: (String) -> Unit) {
    val quickCategories = listOf(
        QuickCategory("profile", R.string.quick_advice_profile, R.string.quick_advice_profile_desc, R.drawable.ic_user),
        QuickCategory("messaging", R.string.quick_advice_messaging, R.string.quick_advice_messaging_desc, R.drawable.ic_message_square),
        QuickCategory("dates", R.string.quick_advice_dates, R.string.quick_advice_dates_desc, R.drawable.ic_heart),
        QuickCategory("relationships", R.string.quick_advice_relationships, R.string.quick_advice_relationships_desc, R.drawable.ic_shield),
        QuickCategory("confidence", R.string.quick_advice_confidence, R.string.quick_advice_confidence_desc, R.drawable.ic_sparkles),
    )

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(16.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Icon(
            painter = painterResource(R.drawable.ic_bot),
            contentDescription = null,
            tint = MaterialTheme.colorScheme.primary,
                modifier = Modifier.size(80.dp),
        )
        Spacer(Modifier.height(24.dp))
        Text(
            text = stringResource(R.string.ai_coach_welcome_title),
            style = MaterialTheme.typography.headlineMedium,
            color = MaterialTheme.colorScheme.primary,
            textAlign = TextAlign.Center
        )
        Spacer(Modifier.height(8.dp))
        Text(
            text = stringResource(R.string.ai_coach_welcome_desc),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center
        )
        Spacer(Modifier.height(32.dp))
        Text(
            text = stringResource(R.string.quick_advice_title),
            style = MaterialTheme.typography.titleMedium,
            color = MaterialTheme.colorScheme.primary
        )
        Spacer(Modifier.height(16.dp))
        LazyRow(
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            contentPadding = PaddingValues(horizontal = 16.dp)
        ) {
            items(quickCategories) { category ->
                QuickAdviceCard(category = category, onClick = { onQuickAdviceClick(category.id) })
            }
        }
    }
}

data class QuickCategory(
    val id: String,
    val labelRes: Int,
    val descRes: Int,
    val iconRes: Int
)

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun QuickAdviceCard(category: QuickCategory, onClick: () -> Unit) {
    Card(
        modifier = Modifier
            .size(140.dp, 160.dp)
            .fillMaxHeight()
            .clickable(onClick = onClick),
        elevation = CardDefaults.cardElevation(defaultElevation = 4.dp),
        shape = RoundedCornerShape(16.dp)
    ) {
        Column(
            modifier = Modifier.fillMaxSize(),
            verticalArrangement = Arrangement.Center,
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Icon(
                painter = painterResource(category.iconRes),
                contentDescription = null,
                tint = MaterialTheme.colorScheme.primary,
                modifier = Modifier.size(48.dp),
            )
            Spacer(Modifier.height(12.dp))
            Text(
                text = stringResource(category.labelRes),
                style = MaterialTheme.typography.titleSmall,
                color = MaterialTheme.colorScheme.primary,
                textAlign = TextAlign.Center
            )
            Spacer(Modifier.height(4.dp))
            Text(
                text = stringResource(category.descRes),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
                maxLines = 2
            )
        }
    }
}

@Composable
fun SessionsListScreen(
    sessions: List<CoachSession>,
    onSessionClick: (CoachSession) -> Unit,
    onNewSessionClick: () -> Unit,
    onSessionArchiveChange: (CoachSession) -> Unit,
) {
    Column(modifier = Modifier.fillMaxSize().padding(16.dp)) {
        if (sessions.isEmpty()) {
            Box(
                modifier = Modifier.fillMaxSize(),
                contentAlignment = Alignment.Center
            ) {
                Column(
                    horizontalAlignment = Alignment.CenterHorizontally
                ) {
                    Icon(
                        painter = painterResource(R.drawable.ic_message_square),
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.primary.copy(alpha = 0.3f),
                modifier = Modifier.size(64.dp),
                    )
                    Spacer(Modifier.height(16.dp))
                    Text(
                        text = stringResource(R.string.no_sessions),
                        style = MaterialTheme.typography.titleMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    Spacer(Modifier.height(8.dp))
                    Text(
                        text = stringResource(R.string.no_sessions_desc),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.7f),
                        textAlign = TextAlign.Center
                    )
                    Spacer(Modifier.height(24.dp))
                    Button(onClick = onNewSessionClick) {
                        Text(stringResource(R.string.create_session))
                    }
                }
            }
        } else {
            LazyColumn(
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                items(sessions) { session ->
                    SessionCard(
                        session = session,
                        onClick = { onSessionClick(session) },
                        onArchiveChange = { onSessionArchiveChange(session) },
                    )
                }
            }
        }
    }
}

@Composable
fun SessionCard(session: CoachSession, onClick: () -> Unit, onArchiveChange: () -> Unit) {
    Card(
        modifier = Modifier.fillMaxWidth(),
        onClick = onClick,
        elevation = CardDefaults.cardElevation(defaultElevation = 2.dp),
        shape = RoundedCornerShape(16.dp)
    ) {
        Row(
            modifier = Modifier.padding(16.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Icon(
                painter = painterResource(R.drawable.ic_message_square),
                contentDescription = null,
                tint = MaterialTheme.colorScheme.primary,
                modifier = Modifier.size(40.dp),
            )
            Spacer(Modifier.width(16.dp))
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = session.title,
                    style = MaterialTheme.typography.titleMedium,
                    color = MaterialTheme.colorScheme.primary
                )
                Spacer(Modifier.height(4.dp))
                Text(
                    text = stringResource(
                        R.string.session_info,
                        session.updatedAt
                    ),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
            TextButton(onClick = onArchiveChange) {
                Text(stringResource(if (session.status == "archived") R.string.resume_session else R.string.archive_session))
            }
        }
    }
}

@Composable
fun ChatScreen(
    session: CoachSession,
    messages: List<CoachMessage>,
    isLoading: Boolean,
    onSendMessage: (String) -> Unit,
    scrollState: LazyListState
) {
    Column(modifier = Modifier.fillMaxSize()) {
        LazyColumn(
            state = scrollState,
            modifier = Modifier
                .fillMaxSize()
                .weight(1f)
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
            reverseLayout = false
        ) {
            items(messages) { message ->
                MessageBubble(message = message, onSuggestionClick = onSendMessage)
            }
            if (isLoading) {
                item {
                    LoadingBubble()
                }
            }
        }
        MessageInput(onSendMessage = onSendMessage)
    }
}

@Composable
fun MessageBubble(message: CoachMessage, onSuggestionClick: (String) -> Unit = {}) {
    val isUser = message.role == "user"
    val metadata = message.metadata

    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = if (isUser) Arrangement.End else Arrangement.Start
    ) {
        Box(
            modifier = Modifier
                .wrapContentSize()
                .widthIn(max = 320.dp)
        ) {
            Column {
                if (!isUser) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(
                            painter = painterResource(R.drawable.ic_bot),
                            contentDescription = null,
                            tint = MaterialTheme.colorScheme.primary,
                modifier = Modifier.size(24.dp),
                        )
                        Spacer(Modifier.width(8.dp))
                        Text(
                            text = stringResource(R.string.ai_assistant),
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.primary
                        )
                    }
                }

                Card(
                    modifier = Modifier.fillMaxWidth(),
                    colors = CardDefaults.cardColors(
                        containerColor = if (isUser) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.surfaceContainerHighest
                    ),
                    shape = RoundedCornerShape(16.dp)
                ) {
                    Column(modifier = Modifier.padding(16.dp)) {
                        Text(
                            text = message.content,
                            style = MaterialTheme.typography.bodyMedium,
                            color = if (isUser) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.onSurface
                        )

                        metadata?.let { meta ->
                            Column(modifier = Modifier.padding(top = 12.dp)) {
                                meta.actionItems?.takeIf { it.isNotEmpty() }?.let { items ->
                                    ActionItemsCard(items = items)
                                }
                                meta.suggestions?.takeIf { it.isNotEmpty() }?.let { suggestions ->
                                    SuggestionsChips(suggestions = suggestions, onSuggestionClick = onSuggestionClick)
                                }
                                meta.followUpQuestions?.takeIf { it.isNotEmpty() }?.let { questions ->
                                    FollowUpQuestionsChips(questions = questions, onQuestionClick = onSuggestionClick)
                                }
                                meta.confidence?.let { confidence ->
                                    ConfidenceIndicator(confidence = confidence)
                                }
                            }
                        }
                    }
                }

                if (isUser) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.End
                    ) {
                        Text(
                            text = formatTime(message.timestamp),
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.6f)
                        )
                    }
                }
            }
        }
    }
}

@Composable
fun ActionItemsCard(items: List<String>) {
    Card(
        modifier = Modifier.fillMaxWidth(),
        colors = CardDefaults.cardColors(
            containerColor = MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.5f)
        ),
        shape = RoundedCornerShape(12.dp)
    ) {
        Column(modifier = Modifier.padding(12.dp)) {
            Row {
                Icon(
                    painter = painterResource(R.drawable.ic_shield),
                    contentDescription = null,
                    tint = MaterialTheme.colorScheme.primary,
                modifier = Modifier.size(16.dp),
                )
                Spacer(Modifier.width(8.dp))
                Text(
                    text = stringResource(R.string.action_items),
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.primary
                )
            }
            Spacer(Modifier.height(8.dp))
            Column {
                items.forEach { item ->
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(vertical = 4.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Box(
                            modifier = Modifier.size(6.dp),
                            contentAlignment = Alignment.Center
                        ) {
                            Box(modifier = Modifier
                                .size(4.dp)
                                .background(MaterialTheme.colorScheme.primary, RoundedCornerShape(2.dp))
                            )
                        }
                        Spacer(Modifier.width(8.dp))
                        Text(
                            text = item,
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurface
                        )
                    }
                }
            }
        }
    }
}

@Composable
@OptIn(ExperimentalLayoutApi::class)
fun SuggestionsChips(suggestions: List<String>, onSuggestionClick: (String) -> Unit = {}) {
    Column(modifier = Modifier.padding(top = 8.dp)) {
        Text(
            text = stringResource(R.string.suggestions),
            style = MaterialTheme.typography.labelMedium,
            color = MaterialTheme.colorScheme.primary
        )
        Spacer(Modifier.height(8.dp))
        FlowRow(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
            maxItemsInEachRow = 3
        ) {
            suggestions.forEach { suggestion ->
                SuggestionChip(text = suggestion, onClick = { onSuggestionClick(suggestion) })
            }
        }
    }
}

@Composable
fun SuggestionChip(text: String, onClick: () -> Unit = {}) {
    androidx.compose.material3.SuggestionChip(
        onClick = onClick,
        modifier = Modifier.padding(bottom = 4.dp),
        label = { Text(text, style = MaterialTheme.typography.labelSmall, maxLines = 1, overflow = TextOverflow.Ellipsis) },
    )
}

@Composable
@OptIn(ExperimentalLayoutApi::class)
fun FollowUpQuestionsChips(questions: List<String>, onQuestionClick: (String) -> Unit = {}) {
    Column(modifier = Modifier.padding(top = 8.dp)) {
        Text(
            text = stringResource(R.string.follow_up_questions),
            style = MaterialTheme.typography.labelMedium,
            color = MaterialTheme.colorScheme.primary
        )
        Spacer(Modifier.height(8.dp))
        FlowRow(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
            maxItemsInEachRow = 2
        ) {
            questions.forEach { question ->
                SuggestionChip(text = question, onClick = { onQuestionClick(question) })
            }
        }
    }
}

@Composable
fun ConfidenceIndicator(confidence: Double) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(top = 12.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Text(
            text = stringResource(R.string.confidence, (confidence * 100).toInt()),
            style = MaterialTheme.typography.labelSmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
        Box(
            modifier = Modifier
                .width(80.dp)
                .height(4.dp)
                .background(MaterialTheme.colorScheme.surfaceContainerHighest, RoundedCornerShape(2.dp))
        ) {
            Box(
                modifier = Modifier
                    .fillMaxHeight()
                    .fillMaxWidth(confidence.toFloat().coerceIn(0f, 1f))
                    .background(MaterialTheme.colorScheme.primary, RoundedCornerShape(2.dp))
            )
        }
    }
}

@Composable
fun LoadingBubble() {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.Start
    ) {
        Card(
            colors = CardDefaults.cardColors(
                containerColor = MaterialTheme.colorScheme.surfaceContainerHighest
            ),
            shape = RoundedCornerShape(16.dp)
        ) {
            Row(
                modifier = Modifier.padding(16.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Icon(
                    painter = painterResource(R.drawable.ic_bot),
                    contentDescription = null,
                    tint = MaterialTheme.colorScheme.primary,
                modifier = Modifier.size(24.dp),
                )
                Spacer(Modifier.width(12.dp))
                LoadingDots()
            }
        }
    }
}

@Composable
fun LoadingDots() {
    Row {
        repeat(3) { i ->
            Box(
                modifier = Modifier
                    .size(8.dp)
                    .background(
                        MaterialTheme.colorScheme.primary.copy(alpha = 0.5f),
                        RoundedCornerShape(4.dp)
                    )
                    .animateContentSize()
            )
            Spacer(Modifier.width(4.dp))
        }
    }
}

@Composable
fun MessageInput(onSendMessage: (String) -> Unit) {
    var text by remember { mutableStateOf("") }

    Card(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 10.dp),
        elevation = CardDefaults.cardElevation(defaultElevation = 4.dp),
        shape = RoundedCornerShape(16.dp)
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            OutlinedTextField(
                value = text,
                onValueChange = { text = it },
                modifier = Modifier.weight(1f),
                maxLines = 3,
                placeholder = { Text(stringResource(R.string.message_placeholder)) },
                shape = RoundedCornerShape(12.dp),
                colors = OutlinedTextFieldDefaults.colors(
                    focusedBorderColor = MaterialTheme.colorScheme.primary,
                    unfocusedBorderColor = MaterialTheme.colorScheme.outlineVariant
                ),
                keyboardOptions = KeyboardOptions(
                    imeAction = ImeAction.Send
                ),
                keyboardActions = KeyboardActions(
                    onSend = {
                        if (text.isNotBlank()) {
                            onSendMessage(text)
                            text = ""
                        }
                    },
                    onDone = {
                        if (text.isNotBlank()) {
                            onSendMessage(text)
                            text = ""
                        }
                    }
                )
            )
            Spacer(Modifier.width(8.dp))
            IconButton(
                onClick = {
                    if (text.isNotBlank()) {
                        onSendMessage(text)
                        text = ""
                    }
                },
                enabled = text.isNotBlank()
            ) {
                Icon(
                    painter = painterResource(R.drawable.ic_send),
                    contentDescription = stringResource(R.string.send),
                    tint = MaterialTheme.colorScheme.primary
                )
            }
        }
    }
}

@Composable
fun QuickAdviceLoadingOverlay(category: String) {
    Box(
        modifier = Modifier.fillMaxSize(),
        contentAlignment = Alignment.Center
    ) {
        Card(
            modifier = Modifier.padding(24.dp),
            elevation = CardDefaults.cardElevation(defaultElevation = 8.dp),
            shape = RoundedCornerShape(20.dp)
        ) {
            Column(
                modifier = Modifier.padding(32.dp),
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                LoadingDots()
                Spacer(Modifier.height(16.dp))
                Text(
                    text = stringResource(R.string.getting_advice, category),
                    style = MaterialTheme.typography.titleMedium,
                    color = MaterialTheme.colorScheme.primary,
                    textAlign = TextAlign.Center
                )
            }
        }
    }
}

fun formatTime(isoString: String): String {
    return try {
        java.time.Instant.parse(isoString)
            .atZone(java.time.ZoneId.systemDefault())
            .format(java.time.format.DateTimeFormatter.ofPattern("HH:mm"))
    } catch (e: Exception) {
        ""
    }
}
