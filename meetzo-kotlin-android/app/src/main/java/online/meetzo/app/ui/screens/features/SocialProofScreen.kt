package online.meetzo.app.ui.screens.features

import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavController
import androidx.navigation.compose.rememberNavController
import online.meetzo.app.viewmodel.SocialProofViewModel

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SocialProofScreen(
    navController: NavController = rememberNavController(),
    viewModel: SocialProofViewModel = hiltViewModel()
) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    LaunchedEffect(Unit) { viewModel.loadData() }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Social proof") },
                navigationIcon = {
                    TextButton(onClick = { navController.popBackStack() }) { Text("Back") }
                }
            )
        }
    ) { insets ->
        Column(
            modifier = Modifier.fillMaxSize().padding(insets).padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                SocialProofViewModel.TabType.entries.forEach { tab ->
                    TextButton(onClick = { viewModel.setActiveTab(tab) }) {
                        Text(tab.name.lowercase().replaceFirstChar(Char::uppercase), maxLines = 1, softWrap = false)
                    }
                }
            }
            Button(onClick = { viewModel.loadData() }, enabled = !state.isLoading) {
                Text(if (state.isLoading) "Refreshing…" else "Refresh")
            }
            Card(modifier = Modifier.fillMaxWidth()) {
                LazyColumn(modifier = Modifier.padding(16.dp)) {
                    item {
                        Text(
                            text = when (state.activeTab) {
                                SocialProofViewModel.TabType.BADGES -> "Verification badges"
                                SocialProofViewModel.TabType.LINKS -> "Social links"
                                SocialProofViewModel.TabType.TRUST -> "Trust score"
                                SocialProofViewModel.TabType.ENDORSEMENTS -> "Endorsements"
                            },
                            style = MaterialTheme.typography.titleMedium
                        )
                        Text(
                            text = when (state.activeTab) {
                                SocialProofViewModel.TabType.BADGES -> state.badges.toString()
                                SocialProofViewModel.TabType.LINKS -> state.socialLinks.toString()
                                SocialProofViewModel.TabType.TRUST -> state.trustScore?.toString() ?: "No trust score available"
                                SocialProofViewModel.TabType.ENDORSEMENTS -> state.endorsements.toString()
                            },
                            modifier = Modifier.padding(top = 8.dp),
                            style = MaterialTheme.typography.bodyMedium
                        )
                    }
                }
            }
        }
    }
}
