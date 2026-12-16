package online.meetzo.app.ui.screens.ecosystem

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.hilt.navigation.compose.hiltViewModel
import kotlinx.coroutines.launch
import online.meetzo.app.networking.apis.*
import online.meetzo.app.viewmodel.TravelViewModel

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TravelModeScreen(onBack: () -> Unit) {
    val vm: TravelViewModel = hiltViewModel()
    val scope = rememberCoroutineScope()

    var selectedTab by remember { mutableIntStateOf(0) } // 0 Passport, 1 Trips, 2 Discover
    var loading by remember { mutableStateOf(true) }
    var busy by remember { mutableStateOf(false) }
    var notice by remember { mutableStateOf<String?>(null) }

    var summary by remember { mutableStateOf<TravelSummaryResponse?>(null) }
    var trips by remember { mutableStateOf<List<TravelTripDto>>(emptyList()) }
    var alerts by remember { mutableStateOf<List<TravelSafetyAlertDto>>(emptyList()) }
    var discover by remember { mutableStateOf<TravelDiscoverResponse?>(null) }

    var homeCity by remember { mutableStateOf("") }
    var homeCountry by remember { mutableStateOf("") }
    var currentCity by remember { mutableStateOf("") }
    var currentCountry by remember { mutableStateOf("") }
    var travelMode by remember { mutableStateOf(false) }
    var autoExpand by remember { mutableStateOf(true) }

    var tripTitle by remember { mutableStateOf("") }
    var destCity by remember { mutableStateOf("") }
    var destCountry by remember { mutableStateOf("") }
    var startDate by remember { mutableStateOf("2026-12-20") }
    var endDate by remember { mutableStateOf("2026-12-25") }
    var searchCity by remember { mutableStateOf("") }

    fun loadAll() {
        scope.launch {
            loading = true
            vm.getSummary().onSuccess { sum ->
                summary = sum
                homeCity = sum.profile.homeCity.orEmpty()
                homeCountry = sum.profile.homeCountry.orEmpty()
                currentCity = sum.profile.currentCity.orEmpty()
                currentCountry = sum.profile.currentCountry.orEmpty()
                travelMode = sum.profile.travelMode == 1
                autoExpand = sum.profile.autoExpandMatches != 0
            }.onFailure { notice = it.message }
            vm.getTrips().onSuccess { list ->
                trips = list
                list.firstOrNull()?.let { first ->
                    vm.getTripAlerts(first.id).onSuccess { alerts = it }
                }
            }
            vm.discover(null).onSuccess { d ->
                discover = d
                if (searchCity.isBlank() && d.city.isNotBlank()) searchCity = d.city
            }
            loading = false
        }
    }

    LaunchedEffect(Unit) { loadAll() }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Travel Mode & Safety") },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                    }
                },
                actions = {
                    IconButton(onClick = { loadAll() }) {
                        Icon(Icons.Filled.Refresh, contentDescription = "Refresh")
                    }
                }
            )
        }
    ) { padding ->
        Column(Modifier.fillMaxSize().padding(padding)) {
            TabRow(selectedTabIndex = selectedTab) {
                listOf("Passport", "My Trips", "Explore").forEachIndexed { idx, title ->
                    Tab(selected = selectedTab == idx, onClick = { selectedTab = idx }, text = { Text(title) })
                }
            }

            if (loading) {
                Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    CircularProgressIndicator()
                }
            } else {
                LazyColumn(
                    Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(16.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    notice?.let { msg ->
                        item {
                            Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.primaryContainer)) {
                                Text(msg, modifier = Modifier.padding(12.dp), fontSize = 13.sp)
                            }
                        }
                    }

                    when (selectedTab) {
                        0 -> {
                            item {
                                Card(Modifier.fillMaxWidth()) {
                                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                        Text("Travel Passport", fontWeight = FontWeight.Bold, fontSize = 18.sp)
                                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                            Text("Enable Travel Mode")
                                            Switch(checked = travelMode, onCheckedChange = { travelMode = it })
                                        }
                                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                            Text("Auto-expand matches")
                                            Switch(checked = autoExpand, onCheckedChange = { autoExpand = it })
                                        }
                                        OutlinedTextField(value = homeCity, onValueChange = { homeCity = it }, label = { Text("Home City") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                                        OutlinedTextField(value = homeCountry, onValueChange = { homeCountry = it }, label = { Text("Home Country") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                                        OutlinedTextField(value = currentCity, onValueChange = { currentCity = it }, label = { Text("Destination City") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                                        OutlinedTextField(value = currentCountry, onValueChange = { currentCountry = it }, label = { Text("Destination Country") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                                        Button(
                                            onClick = {
                                                scope.launch {
                                                    busy = true
                                                    vm.upsertProfile(
                                                        TravelProfileUpsertRequest(
                                                            homeCity = homeCity.ifBlank { null },
                                                            homeCountry = homeCountry.ifBlank { null },
                                                            currentCity = currentCity.ifBlank { null },
                                                            currentCountry = currentCountry.ifBlank { null },
                                                            travelMode = if (travelMode) 1 else 0,
                                                            destinationCities = listOfNotNull(currentCity.takeIf { it.isNotBlank() }),
                                                            autoExpandMatches = if (autoExpand) 1 else 0
                                                        )
                                                    ).onSuccess { notice = "Travel passport updated!"; loadAll() }
                                                        .onFailure { notice = it.message ?: "Could not save passport." }
                                                    busy = false
                                                }
                                            },
                                            enabled = !busy,
                                            modifier = Modifier.fillMaxWidth()
                                        ) { Text("Save Passport") }
                                    }
                                }
                            }
                        }
                        1 -> {
                            item {
                                Card(Modifier.fillMaxWidth()) {
                                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                        Text("Plan a Trip", fontWeight = FontWeight.Bold, fontSize = 17.sp)
                                        OutlinedTextField(value = tripTitle, onValueChange = { tripTitle = it }, label = { Text("Trip Title") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                                        OutlinedTextField(value = destCity, onValueChange = { destCity = it }, label = { Text("Destination City") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                                        OutlinedTextField(value = destCountry, onValueChange = { destCountry = it }, label = { Text("Destination Country") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                                        OutlinedTextField(value = startDate, onValueChange = { startDate = it }, label = { Text("Start Date (YYYY-MM-DD)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                                        OutlinedTextField(value = endDate, onValueChange = { endDate = it }, label = { Text("End Date (YYYY-MM-DD)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                                        Button(
                                            onClick = {
                                                scope.launch {
                                                    busy = true
                                                    vm.createTrip(
                                                        CreateTravelTripRequest(
                                                            title = tripTitle.trim(),
                                                            destinationCity = destCity.trim(),
                                                            destinationCountry = destCountry.ifBlank { "India" },
                                                            startDate = startDate.trim(),
                                                            endDate = endDate.trim()
                                                        )
                                                    ).onSuccess {
                                                        tripTitle = ""; destCity = ""; destCountry = ""
                                                        notice = "Trip created with safety checklist!"
                                                        loadAll()
                                                    }.onFailure { notice = it.message ?: "Failed to create trip." }
                                                    busy = false
                                                }
                                            },
                                            enabled = !busy && tripTitle.isNotBlank() && destCity.isNotBlank(),
                                            modifier = Modifier.fillMaxWidth()
                                        ) { Text("Create Trip") }
                                    }
                                }
                            }
                            items(trips, key = { it.id }) { trip ->
                                Card(Modifier.fillMaxWidth()) {
                                    Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                            Text(trip.title, fontWeight = FontWeight.Bold)
                                            AssistChip(onClick = {}, label = { Text(trip.status.uppercase()) })
                                        }
                                        Text("${trip.destinationCity}, ${trip.destinationCountry} · ${trip.startDate} → ${trip.endDate}", fontSize = 12.sp)
                                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                            if (trip.status == "planned") {
                                                Button(onClick = {
                                                    scope.launch { vm.updateTripStatus(trip.id, "ongoing"); loadAll() }
                                                }) { Text("Start") }
                                            }
                                            OutlinedButton(onClick = {
                                                scope.launch {
                                                    vm.checkInSafe(trip.id, "safe")
                                                        .onSuccess { notice = "Safe check-in recorded!" }
                                                        .onFailure { notice = it.message }
                                                }
                                            }) { Text("Check In Safe") }
                                            IconButton(onClick = {
                                                scope.launch { vm.deleteTrip(trip.id); loadAll() }
                                            }) { Icon(Icons.Filled.Delete, contentDescription = "Delete", tint = MaterialTheme.colorScheme.error) }
                                        }
                                    }
                                }
                            }
                            if (alerts.isNotEmpty()) {
                                item { Text("Safety Alerts (${alerts.size})", fontWeight = FontWeight.Bold, fontSize = 16.sp) }
                                items(alerts, key = { it.id }) { alert ->
                                    Card(Modifier.fillMaxWidth()) {
                                        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                            Text(alert.title, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                                            alert.description?.let { Text(it, fontSize = 12.sp) }
                                            if (alert.isRead == 0) {
                                                TextButton(onClick = {
                                                    scope.launch { vm.markAlertRead(alert.id); loadAll() }
                                                }) { Text("Acknowledge") }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                        2 -> {
                            item {
                                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                                    OutlinedTextField(
                                        value = searchCity,
                                        onValueChange = { searchCity = it },
                                        label = { Text("Destination City") },
                                        singleLine = true,
                                        modifier = Modifier.weight(1f)
                                    )
                                    Button(onClick = {
                                        scope.launch {
                                            vm.discover(searchCity.trim())
                                                .onSuccess { discover = it }
                                                .onFailure { notice = it.message }
                                        }
                                    }) { Text("Explore") }
                                }
                            }
                            val members = discover?.matches.orEmpty()
                            if (members.isEmpty()) {
                                item { Text("No members found in ${discover?.city ?: "this destination"} yet.") }
                            } else {
                                items(members, key = { it.uid }) { m ->
                                    Card(Modifier.fillMaxWidth()) {
                                        Column(Modifier.padding(14.dp)) {
                                            Text("${m.fullName}${m.age?.let { ", $it" } ?: ""}", fontWeight = FontWeight.Bold)
                                            Text(m.city, fontSize = 12.sp)
                                            if (m.bio.isNotBlank()) Text(m.bio, fontSize = 12.sp)
                                        }
                                    }
                                }
                            }
                            val venues = discover?.venues.orEmpty()
                            if (venues.isNotEmpty()) {
                                item { Text("Recommended Date Venues", fontWeight = FontWeight.Bold, fontSize = 16.sp) }
                                items(venues, key = { it.id }) { v ->
                                    Card(Modifier.fillMaxWidth()) {
                                        Column(Modifier.padding(12.dp)) {
                                            Text(v.name, fontWeight = FontWeight.SemiBold)
                                            Text("${v.category} · ${v.address}", fontSize = 12.sp)
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
