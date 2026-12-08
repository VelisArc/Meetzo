package online.meetzo.app.ui.screens.ecosystem

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.Card
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import online.meetzo.app.networking.apis.SharedDatePlanResponse
import online.meetzo.app.viewmodel.WellnessSafetyViewModel

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SharedSafetyPlanScreen(token: String, onBack: () -> Unit) {
    val viewModel: WellnessSafetyViewModel = hiltViewModel()
    var plan by remember(token) { mutableStateOf<SharedDatePlanResponse?>(null) }
    var error by remember(token) { mutableStateOf<String?>(null) }
    var loading by remember(token) { mutableStateOf(true) }

    LaunchedEffect(token) {
        viewModel.getSharedDatePlan(token)
            .onSuccess { plan = it }
            .onFailure { error = it.message ?: "This safety plan link is invalid or expired." }
        loading = false
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Shared Safety Plan") },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                    }
                }
            )
        }
    ) { padding ->
        Box(
            modifier = Modifier.fillMaxSize().padding(padding).padding(20.dp),
            contentAlignment = if (loading) Alignment.Center else Alignment.TopCenter
        ) {
            when {
                loading -> CircularProgressIndicator()
                plan == null -> Text(
                    error ?: "This safety plan link is invalid or expired.",
                    color = MaterialTheme.colorScheme.error
                )
                else -> SharedPlanDetails(plan!!)
            }
        }
    }
}

@Composable
private fun SharedPlanDetails(plan: SharedDatePlanResponse) {
    Card(modifier = Modifier.fillMaxWidth()) {
        Column(
            modifier = Modifier.padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Text(
                text = plan.title ?: if (plan.kind == "wellness") "Wellness Plan" else "Date Safety Plan",
                style = MaterialTheme.typography.titleLarge,
                fontWeight = FontWeight.Bold
            )
            plan.description?.takeIf(String::isNotBlank)?.let { Text(it) }
            plan.venueLabel?.takeIf(String::isNotBlank)?.let { Text("Place: $it") }
            plan.scheduledAt?.takeIf(String::isNotBlank)?.let { Text("Scheduled: $it") }
            plan.status?.takeIf(String::isNotBlank)?.let { Text("Status: ${it.replace('_', ' ')}") }
            plan.checkedInAt?.takeIf(String::isNotBlank)?.let { Text("Checked in: $it") }
            plan.venueUrl?.takeIf(String::isNotBlank)?.let { Text("Venue: $it") }
            if (plan.customSafetyItems.isNotEmpty()) {
                Text("Safety notes", fontWeight = FontWeight.SemiBold)
                plan.customSafetyItems.forEach { Text("• $it") }
            }
            plan.expiresAt?.takeIf(String::isNotBlank)?.let { Text("Link expires: $it", style = MaterialTheme.typography.bodySmall) }
        }
    }
}
