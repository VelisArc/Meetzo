package online.meetzo.app.ui.screens.profile

import android.Manifest
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.MyLocation
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.livedata.observeAsState
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.hilt.navigation.compose.hiltViewModel
import kotlinx.coroutines.launch
import online.meetzo.app.networking.apis.UpdateProfileRequest
import online.meetzo.app.ui.components.MeetzoRangeSlider
import online.meetzo.app.utils.GeoLocationResult
import online.meetzo.app.utils.LocationHelper
import online.meetzo.app.utils.ProfileOptions
import online.meetzo.app.viewmodel.UserViewModel

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun ProfileEditScreen(
    onBack: () -> Unit,
    onSaved: () -> Unit
) {
    val viewModel: UserViewModel = hiltViewModel()
    val profile by viewModel.myProfile.observeAsState()
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val snackbarHostState = remember { SnackbarHostState() }

    var fullName by remember { mutableStateOf("") }
    var ageText by remember { mutableStateOf("") }
    var bio by remember { mutableStateOf("") }
    var interestsText by remember { mutableStateOf("") }
    var favoritesText by remember { mutableStateOf("") }
    var education by remember { mutableStateOf("") }
    var occupation by remember { mutableStateOf("") }
    var height by remember { mutableStateOf("") }
    var city by remember { mutableStateOf("") }
    var location by remember { mutableStateOf("") }
    var latitude by remember { mutableStateOf<Double?>(null) }
    var longitude by remember { mutableStateOf<Double?>(null) }
    var gender by remember { mutableStateOf<String?>(null) }
    var lookingFor by remember { mutableStateOf<String?>(null) }
    var ageMin by remember { mutableIntStateOf(18) }
    var ageMax by remember { mutableIntStateOf(40) }
    var smoking by remember { mutableStateOf<String?>(null) }
    var drinking by remember { mutableStateOf<String?>(null) }
    var exercise by remember { mutableStateOf<String?>(null) }
    var diet by remember { mutableStateOf<String?>(null) }
    var kids by remember { mutableStateOf<String?>(null) }
    var religion by remember { mutableStateOf<String?>(null) }
    var zodiac by remember { mutableStateOf<String?>(null) }
    var languages by remember { mutableStateOf<List<String>>(emptyList()) }
    var icebreakerQ by remember { mutableStateOf("") }
    var icebreakerA by remember { mutableStateOf("") }

    var initialized by remember { mutableStateOf(false) }
    var isSaving by remember { mutableStateOf(false) }

    LaunchedEffect(Unit) {
        if (profile == null) viewModel.loadMyProfile()
    }

    LaunchedEffect(profile) {
        val p = profile
        if (!initialized && p != null) {
            fullName = p.fullName
            ageText = p.age?.toString().orEmpty()
            bio = p.bio
            interestsText = p.interests.joinToString(", ")
            favoritesText = p.favorites.joinToString(", ")
            education = p.education
            occupation = p.occupation
            height = p.height?.toString().orEmpty()
            city = p.city
            location = p.location
            latitude = p.latitude
            longitude = p.longitude
            gender = p.gender
            lookingFor = p.lookingFor
            ageMin = (p.ageMin ?: 18).coerceIn(18, 60)
            ageMax = (p.ageMax ?: 45).coerceIn(ageMin, 60)
            smoking = p.smoking
            drinking = p.drinking
            exercise = p.exercise
            diet = p.diet
            kids = p.kids
            religion = p.religion
            zodiac = p.zodiac
            languages = p.languages
            icebreakerQ = p.icebreakerQuestion.orEmpty()
            icebreakerA = p.icebreakerAnswer.orEmpty()
            initialized = true
        }
    }

    fun detectGps() {
        scope.launch {
            when (val res = LocationHelper.getAccuratePosition(context)) {
                is GeoLocationResult.Success -> {
                    latitude = res.latitude
                    longitude = res.longitude
                    if (res.city.isNotBlank()) city = res.city
                    if (res.country.isNotBlank()) location = res.country
                    snackbarHostState.showSnackbar("Location updated to ${res.city}, ${res.country}")
                }
                GeoLocationResult.GpsDisabled -> snackbarHostState.showSnackbar("Please turn ON device Location/GPS")
                GeoLocationResult.PermissionDenied -> snackbarHostState.showSnackbar("Location permission denied")
                is GeoLocationResult.Error -> snackbarHostState.showSnackbar(res.message)
            }
        }
    }

    val locPermLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { g ->
        if (g.values.any { it }) detectGps()
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Edit profile") },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = MaterialTheme.colorScheme.background)
            )
        },
        snackbarHost = { SnackbarHost(snackbarHostState) },
        containerColor = MaterialTheme.colorScheme.background
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .consumeWindowInsets(padding)
                .imePadding()
                .verticalScroll(rememberScrollState())
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            OutlinedTextField(value = fullName, onValueChange = { fullName = it }, label = { Text("Full name") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(
                    value = ageText,
                    onValueChange = { ageText = it.filter(Char::isDigit).take(2) },
                    label = { Text("Age (18 - 60)") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                    singleLine = true,
                    modifier = Modifier.weight(1f)
                )
                OutlinedTextField(
                    value = height,
                    onValueChange = { height = it.filter(Char::isDigit).take(3) },
                    label = { Text("Height (cm)") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                    singleLine = true,
                    modifier = Modifier.weight(1f)
                )
            }

            OutlinedTextField(value = bio, onValueChange = { bio = it }, label = { Text("Bio") }, minLines = 3, modifier = Modifier.fillMaxWidth())
            OutlinedTextField(value = occupation, onValueChange = { occupation = it }, label = { Text("Occupation") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            OutlinedTextField(value = education, onValueChange = { education = it }, label = { Text("Education") }, singleLine = true, modifier = Modifier.fillMaxWidth())

            OutlinedButton(
                onClick = {
                    if (LocationHelper.hasLocationPermission(context)) detectGps()
                    else locPermLauncher.launch(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION))
                },
                modifier = Modifier.fillMaxWidth()
            ) {
                Icon(Icons.Filled.MyLocation, null)
                Spacer(Modifier.width(8.dp))
                Text("Update GPS Location")
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(value = city, onValueChange = { city = it }, label = { Text("City") }, singleLine = true, modifier = Modifier.weight(1f))
                OutlinedTextField(value = location, onValueChange = { location = it }, label = { Text("Country") }, singleLine = true, modifier = Modifier.weight(1f))
            }

            OutlinedTextField(value = interestsText, onValueChange = { interestsText = it }, label = { Text("Interests (comma separated)") }, modifier = Modifier.fillMaxWidth())
            OutlinedTextField(value = favoritesText, onValueChange = { favoritesText = it }, label = { Text("Favorites (comma separated)") }, modifier = Modifier.fillMaxWidth())

            EditChipSection("Gender", ProfileOptions.genders, gender) { gender = it }
            EditChipSection("Looking for", ProfileOptions.lookingFor, lookingFor) { lookingFor = it }
            Text("Preferred Age Range: $ageMin – $ageMax", fontWeight = FontWeight.Medium, fontSize = 14.sp)
            MeetzoRangeSlider(
                value = ageMin.toFloat().coerceIn(18f, 60f)..ageMax.toFloat().coerceIn(ageMin.toFloat().coerceIn(18f, 60f), 60f),
                onValueChange = { r -> ageMin = r.start.toInt().coerceIn(18, 60); ageMax = r.endInclusive.toInt().coerceIn(ageMin, 60) },
                valueRange = 18f..60f
            )

            EditChipSection("Drinking", ProfileOptions.drinking, drinking) { drinking = it }
            EditChipSection("Smoking", ProfileOptions.smoking, smoking) { smoking = it }
            EditChipSection("Exercise", ProfileOptions.exercise, exercise) { exercise = it }
            EditChipSection("Diet", ProfileOptions.diet, diet) { diet = it }
            EditChipSection("Kids", ProfileOptions.kids, kids) { kids = it }
            EditChipSection("Religion", ProfileOptions.religions, religion) { religion = it }
            EditChipSection("Zodiac", ProfileOptions.zodiacs, zodiac) { zodiac = it }

            Text("Languages", fontWeight = FontWeight.Medium, fontSize = 14.sp)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                ProfileOptions.languages.forEach { (k, l) ->
                    val sel = k in languages
                    FilterChip(selected = sel, onClick = { languages = if (sel) languages - k else languages + k }, label = { Text(l, fontSize = 12.sp) })
                }
            }

            OutlinedTextField(value = icebreakerQ, onValueChange = { icebreakerQ = it }, label = { Text("Profile Icebreaker Question") }, modifier = Modifier.fillMaxWidth())
            OutlinedTextField(value = icebreakerA, onValueChange = { icebreakerA = it }, label = { Text("Icebreaker Answer") }, modifier = Modifier.fillMaxWidth())

            Spacer(Modifier.height(8.dp))
            Button(
                onClick = {
                    val parsedAge = ageText.trim().toIntOrNull()
                    if (ageText.isNotBlank() && (parsedAge == null || parsedAge !in 18..60)) {
                        scope.launch { snackbarHostState.showSnackbar("Age must be between 18 and 60.") }
                        return@Button
                    }
                    val interestList = interestsText.split(',').map { it.trim() }.filter { it.isNotEmpty() }
                    val favList = favoritesText.split(',').map { it.trim() }.filter { it.isNotEmpty() }
                    val request = UpdateProfileRequest(
                        fullName = fullName.trim().ifBlank { null },
                        age = parsedAge,
                        bio = bio.trim(),
                        interests = interestList,
                        favorites = favList,
                        education = education.trim(),
                        occupation = occupation.trim(),
                        height = height.toIntOrNull(),
                        city = city.trim(),
                        location = location.trim(),
                        country = location.trim(),
                        latitude = latitude,
                        longitude = longitude,
                        gender = gender,
                        lookingFor = lookingFor,
                        ageMin = ageMin,
                        ageMax = ageMax,
                        smoking = smoking,
                        drinking = drinking,
                        exercise = exercise,
                        diet = diet,
                        kids = kids,
                        religion = religion,
                        zodiac = zodiac,
                        languages = languages,
                        icebreakerQuestion = icebreakerQ.trim().ifBlank { null },
                        icebreakerAnswer = icebreakerA.trim().ifBlank { null }
                    )
                    scope.launch {
                        isSaving = true
                        val result = viewModel.updateProfile(request)
                        isSaving = false
                        if (result.isSuccess) onSaved()
                        else snackbarHostState.showSnackbar(result.exceptionOrNull?.message ?: "Could not save profile")
                    }
                },
                enabled = !isSaving,
                shape = RoundedCornerShape(14.dp),
                modifier = Modifier.fillMaxWidth().height(50.dp)
            ) {
                Text(if (isSaving) "Saving..." else "Save changes")
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun EditChipSection(
    title: String,
    options: List<Pair<String, String>>,
    selected: String?,
    onSelect: (String?) -> Unit
) {
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(title, fontWeight = FontWeight.Medium, fontSize = 14.sp)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            options.forEach { (k, l) ->
                FilterChip(selected = selected == k, onClick = { onSelect(if (selected == k) null else k) }, label = { Text(l, fontSize = 12.sp) })
            }
        }
    }
}
