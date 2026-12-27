package online.meetzo.app.ui.components

import androidx.compose.foundation.layout.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Bookmark
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import online.meetzo.app.networking.apis.SavedDiscoverySearchDto
import online.meetzo.app.utils.DiscoverFilterState
import online.meetzo.app.utils.I18nManager
import online.meetzo.app.utils.SavedDiscoverySearchCodec
import online.meetzo.app.viewmodel.UserViewModel

@Composable
fun SavedDiscoverySearchPanel(
    filters: DiscoverFilterState,
    viewModel: UserViewModel,
    onSelect: (DiscoverFilterState) -> Unit
) {
    val scope = rememberCoroutineScope()
    var expanded by remember { mutableStateOf(false) }
    var searches by remember { mutableStateOf<List<SavedDiscoverySearchDto>>(emptyList()) }
    var name by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var deleting by remember { mutableStateOf<SavedDiscoverySearchDto?>(null) }
    var reload by remember { mutableIntStateOf(0) }
    fun label(key: String, fallback: String) = I18nManager.t("savedDiscovery.$key", fallback)

    if (expanded) {
        LaunchedEffect(reload) {
            busy = true
            error = null
            viewModel.getSavedDiscoverySearches()
                .onSuccess { searches = it.filters }
                .onFailure { error = it.message ?: label("loadFailed", "Could not load saved searches") }
            busy = false
        }
    }
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        TextButton(onClick = { expanded = !expanded }) {
            Icon(Icons.Filled.Bookmark, contentDescription = null)
            Spacer(Modifier.width(8.dp))
            Text(label("title", "Saved searches"))
        }
        if (expanded) {
            OutlinedTextField(
                value = name, onValueChange = { name = it.take(60) },
                label = { Text(label("name", "Search name")) }, singleLine = true,
                modifier = Modifier.fillMaxWidth()
            )
            Button(onClick = {
                val selectedName = name.trim()
                if (selectedName.isNotEmpty()) scope.launch {
                    busy = true; error = null
                    viewModel.saveDiscoverySearch(selectedName, filters)
                        .onSuccess { saved -> searches = listOf(saved) + searches.filterNot { it.id == saved.id }; name = "" }
                        .onFailure { error = it.message ?: label("saveFailed", "Could not save search") }
                    busy = false
                }
            }, enabled = !busy && name.isNotBlank()) { Text(label("save", "Save current filters")) }
            if (busy) LinearProgressIndicator(Modifier.fillMaxWidth())
            error?.let {
                Text(it, color = MaterialTheme.colorScheme.error)
                TextButton(onClick = { reload++ }, enabled = !busy) { Text(I18nManager.t("common.retry", "Try again")) }
            }
            if (!busy && error == null && searches.isEmpty()) Text(label("empty", "No saved searches yet"))
            searches.forEach { saved ->
                val decoded = remember(saved.filters) { SavedDiscoverySearchCodec.decode(saved.filters) }
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        TextButton(onClick = { decoded?.let(onSelect) }, enabled = !busy && decoded != null) { Text(saved.name) }
                        if (decoded == null) Text(label("unsupported", "These filters are only available in web search."), style = MaterialTheme.typography.bodySmall)
                    }
                    IconButton(onClick = { deleting = saved }, enabled = !busy) {
                        Icon(Icons.Filled.Delete, contentDescription = "${I18nManager.t("common.delete", "Delete")} ${saved.name}")
                    }
                }
            }
        }
    }
    deleting?.let { saved ->
        AlertDialog(
            onDismissRequest = { deleting = null },
            title = { Text(label("deleteTitle", "Delete saved search?")) },
            text = { Text(saved.name) },
            confirmButton = { TextButton(onClick = {
                deleting = null
                scope.launch {
                    busy = true; error = null
                    viewModel.deleteDiscoverySearch(saved.id)
                        .onSuccess { searches = searches.filterNot { it.id == saved.id } }
                        .onFailure { error = it.message ?: label("deleteFailed", "Could not delete search") }
                    busy = false
                }
            }) { Text(I18nManager.t("common.delete", "Delete")) } },
            dismissButton = { TextButton(onClick = { deleting = null }) { Text(I18nManager.t("common.cancel", "Cancel")) } }
        )
    }
}
