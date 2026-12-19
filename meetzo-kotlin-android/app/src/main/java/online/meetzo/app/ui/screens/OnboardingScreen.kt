package online.meetzo.app.ui.screens

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.IntentSenderRequest
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.displayCutout
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.union
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.AddAPhoto
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.LocationOn
import androidx.compose.material.icons.filled.MyLocation
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RangeSlider
import androidx.compose.material3.Slider
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.livedata.observeAsState
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.hilt.navigation.compose.hiltViewModel
import coil.compose.AsyncImage
import kotlinx.coroutines.launch
import online.meetzo.app.networking.apis.ProfileUserData
import online.meetzo.app.networking.apis.UpdateProfileRequest
import online.meetzo.app.utils.GeoHelper
import online.meetzo.app.utils.GpsErrorCode
import online.meetzo.app.utils.GpsException
import online.meetzo.app.utils.I18nManager
import online.meetzo.app.ui.components.MeetzoRangeSlider
import online.meetzo.app.ui.components.MeetzoSlider
import online.meetzo.app.utils.ImageCompressor
import online.meetzo.app.utils.PhotoVerifier
import online.meetzo.app.utils.PhotoVerifyResult
import online.meetzo.app.utils.ProfileCatalog
import online.meetzo.app.utils.ProfileOptions
import online.meetzo.app.viewmodel.AuthViewModel
import online.meetzo.app.viewmodel.UserViewModel

/**
 * Full 9-step onboarding wizard matching `meetzo-mobile/src/components/onboarding/OnboardingModal.tsx`.
 * Steps:
 * 0. Name (>= 2 chars)
 * 1. Age (18..60)
 * 2. Location (Mandatory high-precision GPS lock <= 1km + reverse geocode + country/city)
 * 3. Gender
 * 4. Photos (1..6 uploaded to R2 via POST /api/photo)
 * 5. Lifestyle (optional bio, height, occupation, education, habits)
 * 6. Languages & Favorites (languages >= 1)
 * 7. Interests (optional)
 * 8. Looking For & Age Range (18..60)
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun OnboardingScreen(
    onComplete: (ProfileUserData) -> Unit,
    onDismiss: (() -> Unit)? = null
) {
    val userViewModel: UserViewModel = hiltViewModel()
    val authViewModel: AuthViewModel = hiltViewModel()

    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    var step by remember { mutableIntStateOf(0) }
    val totalSteps = 9

    var fullName by remember { mutableStateOf("") }
    var ageText by remember { mutableStateOf("") }
    var latitude by remember { mutableStateOf<Double?>(null) }
    var longitude by remember { mutableStateOf<Double?>(null) }
    var locationCountry by remember { mutableStateOf("") }
    var city by remember { mutableStateOf("") }
    var gpsStatus by remember { mutableStateOf<String?>(null) }
    var gpsErrorCode by remember { mutableStateOf<GpsErrorCode?>(null) }
    var gpsResolution by remember { mutableStateOf<IntentSenderRequest?>(null) }
    var gpsLoading by remember { mutableStateOf(false) }

    var gender by remember { mutableStateOf("") }
    val photos = remember { mutableStateListOf<String>() }
    var uploadingPhoto by remember { mutableStateOf(false) }

    var bio by remember { mutableStateOf("") }
    var heightText by remember { mutableStateOf("") }
    var includeHeight by remember { mutableStateOf(false) }
    var occupation by remember { mutableStateOf("") }
    var education by remember { mutableStateOf("") }
    var smoking by remember { mutableStateOf("") }
    var drinking by remember { mutableStateOf("") }
    var exercise by remember { mutableStateOf("") }
    var diet by remember { mutableStateOf("") }
    var chronotype by remember { mutableStateOf("") }
    var kids by remember { mutableStateOf("") }
    var politics by remember { mutableStateOf("") }
    var religion by remember { mutableStateOf("") }
    var ethnicity by remember { mutableStateOf("") }
    var zodiac by remember { mutableStateOf("") }

    val languages = remember { mutableStateListOf<String>() }
    val favorites = remember { mutableStateListOf<String>() }
    val interests = remember { mutableStateListOf<String>() }

    var lookingFor by remember { mutableStateOf("") }
    var ageMinText by remember { mutableStateOf("") }
    var ageMaxText by remember { mutableStateOf("") }

    var saving by remember { mutableStateOf(false) }
    var errorMessage by remember { mutableStateOf<String?>(null) }

    fun captureLocation() {
        scope.launch {
            gpsLoading = true
            gpsErrorCode = null
            gpsResolution = null
            errorMessage = null
            gpsStatus = "Getting precise GPS location..."
            try {
                GeoHelper.getAccuratePosition(context).onSuccess { fix ->
                    gpsStatus = "Finding your country..."
                    val geo = GeoHelper.reverseGeocode(fix.latitude, fix.longitude, requireCountry = true)
                    val country = geo?.let { ProfileCatalog.countryFromGeocode(it.country, it.countryCode) }
                    if (geo == null || country == null) {
                        gpsErrorCode = GpsErrorCode.UNAVAILABLE
                        gpsStatus = "GPS is ready, but we couldn't identify your country. Check your internet connection and retry."
                    } else {
                        latitude = fix.latitude
                        longitude = fix.longitude
                        locationCountry = country
                        if (city.isBlank()) city = geo.city
                        gpsStatus = "Location confirmed (±${GeoHelper.formatAccuracy(fix.accuracyMeters)})"
                    }
                }.onFailure { err ->
                    val gpsErr = err as? GpsException
                    gpsErrorCode = gpsErr?.code ?: GpsErrorCode.UNAVAILABLE
                    gpsResolution = gpsErr?.resolvable?.let { IntentSenderRequest.Builder(it.resolution).build() }
                    gpsStatus = err.message ?: "Unable to capture GPS fix."
                }
            } finally {
                gpsLoading = false
            }
        }
    }

    val gpsResolutionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.StartIntentSenderForResult()
    ) { result ->
        if (result.resultCode == Activity.RESULT_OK) {
            captureLocation()
        }
    }

    val permissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { perms ->
        val granted = perms[Manifest.permission.ACCESS_FINE_LOCATION] == true ||
            perms[Manifest.permission.ACCESS_COARSE_LOCATION] == true
        if (granted) captureLocation()
        else {
            gpsErrorCode = GpsErrorCode.PERMISSION
            gpsStatus = "Allow location and choose Precise to find nearby matches."
        }
    }

    val photoPickerLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.PickVisualMedia()
    ) { uri ->
        if (uri == null) return@rememberLauncherForActivityResult
        scope.launch {
            uploadingPhoto = true
            errorMessage = null
            when (val verify = PhotoVerifier.verifyUri(context, uri)) {
                is PhotoVerifyResult.Rejected -> {
                    errorMessage = verify.reason
                    uploadingPhoto = false
                    return@launch
                }
                PhotoVerifyResult.Ok -> Unit
            }
            val bytes = ImageCompressor.compressUriToJpegBytes(context, uri)
            if (bytes == null) {
                errorMessage = "Could not read selected photo."
            } else {
                userViewModel.uploadPhotoBytes(bytes, "image/jpeg")
                    .onSuccess { resp ->
                        if (resp.url.isNotBlank() && photos.size < 6) {
                            photos.add(resp.url)
                        }
                    }
                    .onFailure { err -> errorMessage = err.message ?: "Photo upload failed" }
            }
            uploadingPhoto = false
        }
    }

    val parsedAge = ageText.toIntOrNull()
    val parsedHeight = heightText.toIntOrNull()
    val parsedAgeMin = ageMinText.toIntOrNull()?.takeIf { it in 18..60 }
    val parsedAgeMax = ageMaxText.toIntOrNull()?.takeIf { it in 18..60 }
    val ageRangeValid = parsedAgeMin != null && parsedAgeMax != null && parsedAgeMin <= parsedAgeMax
    val canProceed = when (step) {
        0 -> fullName.trim().length >= 2
        1 -> parsedAge != null && parsedAge in 18..60
        2 -> !gpsLoading && latitude != null && longitude != null && locationCountry.isNotBlank()
        3 -> gender.isNotBlank()
        4 -> photos.isNotEmpty() && !uploadingPhoto
        5 -> !includeHeight || parsedHeight != null && parsedHeight in 140..215
        6 -> languages.isNotEmpty()
        7 -> interests.isNotEmpty()
        8 -> lookingFor.isNotBlank() && ageRangeValid
        else -> true
    }

    fun finishOnboarding() {
        scope.launch {
            saving = true
            errorMessage = null
            val req = UpdateProfileRequest(
                fullName = fullName.trim(),
                age = parsedAge,
                gender = gender,
                lookingFor = lookingFor,
                ageMin = parsedAgeMin,
                ageMax = parsedAgeMax,
                bio = bio.trim().ifBlank { null },
                location = locationCountry.trim(),
                city = city.trim(),
                latitude = latitude,
                longitude = longitude,
                height = if (includeHeight) parsedHeight else null,
                occupation = occupation.trim().ifBlank { null },
                education = education.trim().ifBlank { null },
                interests = interests.toList(),
                photos = photos.toList(),
                smoking = smoking.ifBlank { null },
                drinking = drinking.ifBlank { null },
                exercise = exercise.ifBlank { null },
                diet = diet.ifBlank { null },
                chronotype = chronotype.ifBlank { null },
                kids = kids.ifBlank { null },
                politics = politics.ifBlank { null },
                religion = religion.ifBlank { null },
                ethnicity = ethnicity.ifBlank { null },
                languages = languages.toList(),
                zodiac = zodiac.ifBlank { null },
                favorites = favorites.toList(),
                locale = I18nManager.currentLocale
            )
            userViewModel.updateProfile(req)
                .onSuccess { profile ->
                    if (profile.hasCompletedOnboarding) {
                        onComplete(profile)
                        authViewModel.loadCurrentUser()
                    } else if (profile.location.isBlank()) {
                        step = 2
                        locationCountry = ""
                        errorMessage = "Your location didn't save. Confirm your country and try again."
                    } else {
                        errorMessage = "Your profile is incomplete. Check your name, age, gender and photo, then try again."
                    }
                }
                .onFailure { errorMessage = it.message ?: "Failed to save profile" }
            saving = false
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
            .windowInsetsPadding(
                WindowInsets.statusBars
                    .union(WindowInsets.displayCutout)
                    .only(WindowInsetsSides.Top + WindowInsetsSides.Horizontal)
            )
    ) {
        // Header + Progress
        Row(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            if (step > 0) {
                IconButton(onClick = { step-- }) {
                    Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                }
            } else {
                Spacer(Modifier.width(48.dp))
            }
            Column(modifier = Modifier.weight(1f), horizontalAlignment = Alignment.CenterHorizontally) {
                Text(
                    text = "Step ${step + 1} of $totalSteps",
                    fontSize = 12.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = MaterialTheme.colorScheme.primary
                )
                Spacer(Modifier.height(6.dp))
                LinearProgressIndicator(
                    progress = { (step + 1).toFloat() / totalSteps },
                    modifier = Modifier.fillMaxWidth().height(6.dp).clip(RoundedCornerShape(3.dp))
                )
            }
            if (onDismiss != null) {
                IconButton(onClick = onDismiss) {
                    Icon(Icons.Filled.Close, contentDescription = "Browse First")
                }
            } else {
                Spacer(Modifier.width(48.dp))
            }
        }

        Column(
            modifier = Modifier
                .weight(1f)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 24.dp, vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            when (step) {
                0 -> {
                    StepHeader("What's your name?", "This is how you'll appear on Meetzo.")
                    OutlinedTextField(
                        value = fullName,
                        onValueChange = { fullName = it.take(50) },
                        label = { Text("First name or full name") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                }
                1 -> {
                    StepHeader("How old are you?", "Enter your age between 18 and 60 to use Meetzo.")
                    OutlinedTextField(
                        value = ageText,
                        onValueChange = { ageText = it.filter(Char::isDigit).take(2) },
                        label = { Text("Age (18 - 60)") },
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    if (ageText.isNotEmpty() && (parsedAge == null || parsedAge !in 18..60)) {
                        Text("Please enter an age between 18 and 60.", color = MaterialTheme.colorScheme.error, fontSize = 13.sp)
                    }
                }
                2 -> {
                    StepHeader("Where are you located?", "Meetzo verifies live GPS (under 1 km accuracy) to show real people nearby.")
                    Button(
                        onClick = {
                            if (!GeoHelper.hasLocationPermission(context)) {
                                permissionLauncher.launch(
                                    arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)
                                )
                            } else {
                                captureLocation()
                            }
                        },
                        enabled = !gpsLoading,
                        modifier = Modifier.fillMaxWidth().height(52.dp),
                        shape = RoundedCornerShape(16.dp)
                    ) {
                        if (gpsLoading) {
                            CircularProgressIndicator(modifier = Modifier.size(20.dp), strokeWidth = 2.dp, color = MaterialTheme.colorScheme.onPrimary)
                            Spacer(Modifier.width(8.dp))
                            Text("Getting GPS fix...")
                        } else {
                            Icon(Icons.Filled.MyLocation, contentDescription = null)
                            Spacer(Modifier.width(8.dp))
                            Text(if (gpsErrorCode != null) "Retry location" else if (latitude != null) "Refresh GPS location" else "Enable & lock GPS location")
                        }
                    }

                    gpsStatus?.let { msg ->
                        Surface(
                            color = if (gpsErrorCode != null) MaterialTheme.colorScheme.errorContainer else MaterialTheme.colorScheme.tertiaryContainer,
                            shape = RoundedCornerShape(12.dp),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                Text(
                                    msg,
                                    fontSize = 13.sp,
                                    color = if (gpsErrorCode != null) MaterialTheme.colorScheme.onErrorContainer else MaterialTheme.colorScheme.onTertiaryContainer
                                )
                                if (gpsErrorCode == GpsErrorCode.GPS_OFF) {
                                    OutlinedButton(onClick = {
                                        val request = gpsResolution
                                        if (request != null) gpsResolutionLauncher.launch(request)
                                        else context.startActivity(Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS))
                                    }) { Text("Open Location Settings") }
                                } else if (gpsErrorCode == GpsErrorCode.PERMISSION || gpsErrorCode == GpsErrorCode.LOW_ACCURACY) {
                                    OutlinedButton(onClick = {
                                        val appUri = Uri.fromParts("package", context.packageName, null)
                                        context.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, appUri))
                                    }) { Text("Open app permissions") }
                                }
                            }
                        }
                    }

                    OutlinedTextField(
                        value = locationCountry,
                        onValueChange = { },
                        readOnly = true,
                        label = { Text("Country (verified by GPS)") },
                        leadingIcon = { Icon(Icons.Filled.LocationOn, contentDescription = null) },
                        modifier = Modifier.fillMaxWidth()
                    )
                    Text("Your country is set from your verified GPS location.", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)

                    OutlinedTextField(
                        value = city,
                        onValueChange = { city = it },
                        label = { Text("City / Neighborhood (optional)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                }
                3 -> {
                    StepHeader("How do you identify?", "Select the option that best represents you.")
                    ProfileOptions.genders.forEach { (key, label) ->
                        val selected = gender == key
                        Surface(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(14.dp))
                                .border(
                                    width = if (selected) 2.dp else 1.dp,
                                    color = if (selected) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outline,
                                    shape = RoundedCornerShape(14.dp)
                                )
                                .clickable { gender = key },
                            color = if (selected) MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.4f) else MaterialTheme.colorScheme.surface
                        ) {
                            Row(
                                modifier = Modifier.padding(16.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween
                            ) {
                                Text(label, fontWeight = FontWeight.Medium, fontSize = 16.sp)
                                if (selected) Icon(Icons.Filled.Check, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                            }
                        }
                    }
                }
                4 -> {
                    StepHeader("Add your best photos", "Add at least 1 photo (up to 6). Tap + to pick from gallery.")
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp),
                        maxItemsInEachRow = 3
                    ) {
                        photos.forEachIndexed { index, url ->
                            Box(
                                modifier = Modifier
                                    .width(102.dp)
                                    .aspectRatio(0.78f)
                                    .clip(RoundedCornerShape(14.dp))
                                    .background(MaterialTheme.colorScheme.surfaceVariant)
                            ) {
                                AsyncImage(
                                    model = url,
                                    contentDescription = "Photo ${index + 1}",
                                    contentScale = ContentScale.Crop,
                                    modifier = Modifier.fillMaxSize()
                                )
                                IconButton(
                                    onClick = { photos.removeAt(index) },
                                    modifier = Modifier
                                        .align(Alignment.TopEnd)
                                        .padding(4.dp)
                                        .size(26.dp)
                                        .background(MaterialTheme.colorScheme.scrim.copy(alpha = 0.65f), CircleShape)
                                ) {
                                    Icon(Icons.Filled.Close, contentDescription = "Remove", tint = MaterialTheme.colorScheme.onPrimary, modifier = Modifier.size(15.dp))
                                }
                            }
                        }
                        if (photos.size < 6) {
                            Box(
                                modifier = Modifier
                                    .width(102.dp)
                                    .aspectRatio(0.78f)
                                    .clip(RoundedCornerShape(14.dp))
                                    .border(1.5.dp, MaterialTheme.colorScheme.primary, RoundedCornerShape(14.dp))
                                    .clickable(enabled = !uploadingPhoto) {
                                        photoPickerLauncher.launch(
                                            PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)
                                        )
                                    },
                                contentAlignment = Alignment.Center
                            ) {
                                if (uploadingPhoto) CircularProgressIndicator(modifier = Modifier.size(24.dp))
                                else Icon(Icons.Filled.AddAPhoto, contentDescription = "Add photo", tint = MaterialTheme.colorScheme.primary)
                            }
                        }
                    }
                }
                5 -> {
                    StepHeader("Lifestyle & details", "Optional — fill in what you'd like people to know.")
                    OutlinedTextField(
                        value = bio,
                        onValueChange = { bio = it.take(500) },
                        label = { Text("Short bio (${bio.length}/500)") },
                        minLines = 3,
                        modifier = Modifier.fillMaxWidth()
                    )
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween, modifier = Modifier.fillMaxWidth()) {
                        Text(if (includeHeight) "Height" else "Height (optional)")
                        TextButton(onClick = {
                            if (includeHeight) heightText = ""
                            includeHeight = !includeHeight
                        }) {
                            Text(if (includeHeight) "Clear" else "Enter height")
                        }
                    }
                    if (includeHeight) {
                        OutlinedTextField(
                            value = heightText,
                            onValueChange = { heightText = it.filter(Char::isDigit).take(3) },
                            label = { Text("Height in cm (140–215)") },
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth()
                        )
                        if (heightText.isNotBlank() && (parsedHeight == null || parsedHeight !in 140..215)) {
                            Text("Enter a height from 140 to 215 cm.", color = MaterialTheme.colorScheme.error, fontSize = 13.sp)
                        }
                    }
                    OutlinedTextField(value = occupation, onValueChange = { occupation = it }, label = { Text("Occupation") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(value = education, onValueChange = { education = it }, label = { Text("Education") }, singleLine = true, modifier = Modifier.fillMaxWidth())

                    ChipSelectorRow("Smoking", ProfileOptions.smoking, smoking) { smoking = it }
                    ChipSelectorRow("Drinking", ProfileOptions.drinking, drinking) { drinking = it }
                    ChipSelectorRow("Exercise", ProfileOptions.exercise, exercise) { exercise = it }
                    ChipSelectorRow("Diet", ProfileOptions.diet, diet) { diet = it }
                    ChipSelectorRow("Sleep Style", ProfileOptions.chronotypes, chronotype) { chronotype = it }
                    ChipSelectorRow("Children", ProfileOptions.kids, kids) { kids = it }
                    ChipSelectorRow("Politics", ProfileOptions.politics, politics) { politics = it }
                    ChipSelectorRow("Religion", ProfileOptions.religions, religion) { religion = it }
                    ChipSelectorRow("Ethnicity", ProfileOptions.ethnicities, ethnicity) { ethnicity = it }
                    ChipSelectorRow("Zodiac", ProfileOptions.zodiacs, zodiac) { zodiac = it }
                }
                6 -> {
                    StepHeader("Languages & favorites", "Pick at least 1 language you speak.")
                    Text("Languages (${languages.size} selected)", fontWeight = FontWeight.SemiBold)
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        ProfileOptions.languages.forEach { (key, label) ->
                            val selected = key in languages
                            FilterChip(
                                selected = selected,
                                onClick = {
                                    if (selected) languages.remove(key) else languages.add(key)
                                },
                                label = { Text(label) }
                            )
                        }
                    }
                    Spacer(Modifier.height(6.dp))
                    Text("Favorite vibes (optional)", fontWeight = FontWeight.SemiBold)
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        ProfileOptions.popularFavorites.forEach { fav ->
                            val selected = fav in favorites
                            FilterChip(
                                selected = selected,
                                onClick = { if (selected) favorites.remove(fav) else favorites.add(fav) },
                                label = { Text(fav) }
                            )
                        }
                    }
                }
                7 -> {
                    StepHeader("Your interests", "Choose at least one interest so we can find common ground.")
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        ProfileOptions.popularInterests.forEach { tag ->
                            val selected = tag in interests
                            FilterChip(
                                selected = selected,
                                onClick = { if (selected) interests.remove(tag) else interests.add(tag) },
                                label = { Text(tag) }
                            )
                        }
                    }
                }
                8 -> {
                    StepHeader("Who would you like to meet?", "Choose your match preference and age range. You can change them later.")
                    ProfileOptions.lookingFor.forEach { (key, label) ->
                        val selected = lookingFor == key
                        Surface(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(14.dp))
                                .border(
                                    width = if (selected) 2.dp else 1.dp,
                                    color = if (selected) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outline,
                                    shape = RoundedCornerShape(14.dp)
                                )
                                .clickable { lookingFor = key },
                            color = if (selected) MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.4f) else MaterialTheme.colorScheme.surface
                        ) {
                            Row(
                                modifier = Modifier.padding(16.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween
                            ) {
                                Text(label, fontWeight = FontWeight.Medium, fontSize = 16.sp)
                                if (selected) Icon(Icons.Filled.Check, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                            }
                        }
                    }
                    Spacer(Modifier.height(8.dp))
                    Text("Preferred age range (18–60)", fontWeight = FontWeight.SemiBold)
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        OutlinedTextField(
                            value = ageMinText,
                            onValueChange = { ageMinText = it.filter(Char::isDigit).take(2) },
                            label = { Text("Minimum age") },
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                            singleLine = true,
                            modifier = Modifier.weight(1f)
                        )
                        OutlinedTextField(
                            value = ageMaxText,
                            onValueChange = { ageMaxText = it.filter(Char::isDigit).take(2) },
                            label = { Text("Maximum age") },
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                            singleLine = true,
                            modifier = Modifier.weight(1f)
                        )
                    }
                    if ((ageMinText.isNotBlank() || ageMaxText.isNotBlank()) && !ageRangeValid) {
                        Text("Enter ages from 18 to 60, with minimum not above maximum.", color = MaterialTheme.colorScheme.error, fontSize = 13.sp)
                    }
                }
            }

            errorMessage?.let {
                Text(it, color = MaterialTheme.colorScheme.error, fontSize = 13.sp)
            }
        }

        Surface(shadowElevation = 8.dp, color = MaterialTheme.colorScheme.surface) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .windowInsetsPadding(
                        WindowInsets.navigationBars
                            .union(WindowInsets.ime)
                            .only(WindowInsetsSides.Bottom + WindowInsetsSides.Horizontal)
                    )
                    .padding(horizontal = 24.dp, vertical = 14.dp),
                horizontalArrangement = Arrangement.spacedBy(12.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                if (step == 5) {
                    OutlinedButton(
                        onClick = { step++ },
                        enabled = canProceed,
                        modifier = Modifier.weight(1f).height(50.dp),
                        shape = RoundedCornerShape(14.dp)
                    ) { Text("Skip") }
                }
                Button(
                    onClick = {
                        if (step < totalSteps - 1) step++
                        else finishOnboarding()
                    },
                    enabled = canProceed && !saving,
                    modifier = Modifier.weight(1.6f).height(50.dp),
                    shape = RoundedCornerShape(14.dp)
                ) {
                    if (saving) {
                        CircularProgressIndicator(modifier = Modifier.size(20.dp), strokeWidth = 2.dp, color = MaterialTheme.colorScheme.onPrimary)
                    } else {
                        Text(if (step == totalSteps - 1) "Finish & Start Exploring" else "Continue", fontWeight = FontWeight.SemiBold)
                    }
                }
            }
        }
    }

}

@Composable
private fun StepHeader(title: String, subtitle: String) {
    Column {
        Text(title, fontSize = 26.sp, fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.onBackground)
        Spacer(Modifier.height(4.dp))
        Text(subtitle, fontSize = 14.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ChipSelectorRow(
    title: String,
    options: List<Pair<String, String>>,
    selectedKey: String,
    onSelect: (String) -> Unit
) {
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(title, fontWeight = FontWeight.Medium, fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            options.forEach { (key, label) ->
                FilterChip(
                    selected = selectedKey == key,
                    onClick = { onSelect(if (selectedKey == key) "" else key) },
                    label = { Text(label, fontSize = 12.sp) }
                )
            }
        }
    }
}
