package online.meetzo.app.ui.screens.chat

import android.Manifest
import android.app.Activity
import android.content.pm.PackageManager
import android.os.Handler
import android.os.Looper
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Call
import androidx.compose.material.icons.filled.CallEnd
import androidx.compose.material.icons.filled.Hearing
import androidx.compose.material.icons.filled.Mic
import androidx.compose.material.icons.filled.MicOff
import androidx.compose.material.icons.filled.Videocam
import androidx.compose.material.icons.filled.VideocamOff
import androidx.compose.material.icons.filled.VolumeUp
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.core.view.WindowCompat
import androidx.hilt.navigation.compose.hiltViewModel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import online.meetzo.app.networking.apis.ProfileUserData
import online.meetzo.app.socket.ChatSocketManager
import online.meetzo.app.ui.components.ProfileAvatar
import online.meetzo.app.viewmodel.ChatViewModel
import online.meetzo.app.viewmodel.UserViewModel
import org.json.JSONObject
import org.webrtc.EglBase
import org.webrtc.RendererCommon
import org.webrtc.SurfaceViewRenderer
import org.webrtc.VideoTrack

/** Native audio/video calling over WebRTC, with Meetzo WebSocket signaling. */
@Composable
fun CallScreen(
    matchId: String,
    targetUid: String,
    callMode: String,
    isIncoming: Boolean = false,
    onEndCall: () -> Unit
) {
    val chatViewModel: ChatViewModel = hiltViewModel()
    val userViewModel: UserViewModel = hiltViewModel()
    val socketManager = remember { ChatSocketManager.getInstance() }
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val cleanupHandler = remember { Handler(Looper.getMainLooper()) }
    val isVideoCall = callMode.equals("video", ignoreCase = true)
    val requiredPermissions = remember(isVideoCall) {
        if (isVideoCall) arrayOf(Manifest.permission.RECORD_AUDIO, Manifest.permission.CAMERA)
        else arrayOf(Manifest.permission.RECORD_AUDIO)
    }

    var partner by remember { mutableStateOf<ProfileUserData?>(null) }
    val sessionState = remember { mutableStateOf<WebRtcCallSession?>(null) }
    var session by sessionState
    var localVideoTrack by remember { mutableStateOf<VideoTrack?>(null) }
    var remoteVideoTrack by remember { mutableStateOf<VideoTrack?>(null) }
    var callStatus by remember { mutableStateOf(if (isIncoming) "Incoming $callMode call" else "Calling…") }
    var callError by remember { mutableStateOf("") }
    var connected by remember { mutableStateOf(false) }
    var accepted by remember { mutableStateOf(false) }
    var starting by remember { mutableStateOf(false) }
    var ended by remember { mutableStateOf(false) }
    var fatalFailure by remember { mutableStateOf(false) }
    var muted by remember { mutableStateOf(false) }
    var speakerOn by remember { mutableStateOf(isVideoCall) }
    var cameraOn by remember { mutableStateOf(isVideoCall) }
    var elapsedSeconds by remember { mutableIntStateOf(0) }

    suspend fun startCall() {
        if (starting || session != null || ended) return
        starting = true
        callError = ""
        callStatus = "Preparing call…"
        var created: WebRtcCallSession? = null
        try {
            val iceRes = chatViewModel.getIceServers()
            val iceServers = iceRes.dataOrNull
                ?: throw (iceRes.exceptionOrNull ?: IllegalStateException("Could not load ICE servers"))
            created = WebRtcCallSession(
                context = context,
                iceServerConfigs = iceServers,
                withVideo = isVideoCall,
                isIncoming = isIncoming,
                onSignal = { type, data -> socketManager.sendWebRtcSignal(matchId, targetUid, type, data) },
                onConnectionState = { isConnected, status ->
                    connected = isConnected
                    callStatus = status
                    if (isConnected) callError = ""
                },
                onLocalVideoTrack = { localVideoTrack = it },
                onRemoteVideoTrack = { remoteVideoTrack = it },
                onError = { message -> callError = message },
                onFatalFailure = { fatalFailure = true }
            )
            created.initialize()
            session = created
            accepted = isIncoming
            callStatus = if (isIncoming) "Connecting…" else "Ringing…"
            val callData = JSONObject().put("type", if (isVideoCall) "video" else "audio")
                .put("mode", if (isVideoCall) "video" else "audio")
            socketManager.sendWebRtcSignal(
                matchId,
                targetUid,
                if (isIncoming) "call_accepted" else "call_request",
                callData
            )
        } catch (error: Exception) {
            created?.close()
            session = null
            localVideoTrack = null
            remoteVideoTrack = null
            callStatus = "Call could not start"
            callError = error.message?.takeIf(String::isNotBlank)
                ?: "Could not access the call service. Check your connection and permissions."
            starting = false
            return
        }
        starting = false
    }

    val permissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { results ->
        val granted = requiredPermissions.all { permission ->
            results[permission] == true ||
                ContextCompat.checkSelfPermission(context, permission) == PackageManager.PERMISSION_GRANTED
        }
        if (granted) scope.launch { startCall() }
        else {
            callStatus = "Permission needed to call"
            callError = if (isVideoCall) {
                "Allow microphone and camera access to start this video call."
            } else {
                "Allow microphone access to start this audio call."
            }
        }
    }

    fun requestCallPermissions() {
        val missing = requiredPermissions.filter {
            ContextCompat.checkSelfPermission(context, it) != PackageManager.PERMISSION_GRANTED
        }
        if (missing.isEmpty()) scope.launch { startCall() }
        else permissionLauncher.launch(missing.toTypedArray())
    }

    fun finishCall(signalType: String?) {
        if (ended) return
        ended = true
        signalType?.let { socketManager.sendWebRtcSignal(matchId, targetUid, it) }
        if (!isIncoming && session != null) {
            val callRecord = JSONObject()
                .put("type", "call_record")
                .put("callType", if (isVideoCall) "video" else "audio")
                .put("duration", elapsedSeconds)
                .put("status", if (connected) "completed" else "missed")
            scope.launch { socketManager.sendMessage(matchId, targetUid, callRecord.toString()) }
        }
        val sessionToClose = session
        session = null
        localVideoTrack = null
        remoteVideoTrack = null
        connected = false
        sessionToClose?.let { cleanupHandler.postDelayed({ it.close() }, VIDEO_RENDERER_RELEASE_DELAY_MS) }
        onEndCall()
    }

    val currentFinishCall = rememberUpdatedState<(String?) -> Unit> { signalType -> finishCall(signalType) }
    val currentErrorHandler = rememberUpdatedState<(Throwable) -> Unit> { error ->
        callStatus = "Call connection failed"
        callError = error.message?.takeIf(String::isNotBlank) ?: "The call could not be connected."
    }

    LaunchedEffect(fatalFailure) {
        if (fatalFailure) currentFinishCall.value(null)
    }

    LaunchedEffect(matchId, targetUid) {
        userViewModel.getProfile(targetUid).onSuccess { partner = it }
        requestCallPermissions()
    }

    LaunchedEffect(matchId, targetUid, isIncoming) {
        socketManager.events.collect { event ->
            if (event !is ChatSocketManager.ChatSocketEvent.WebRtcSignal) return@collect
            if (event.matchId != matchId || event.fromUid != targetUid) return@collect
            if (event.type == "call_declined" || event.type == "end_call") {
                currentFinishCall.value(null)
                return@collect
            }
            val activeSession = sessionState.value ?: return@collect
            try {
                when (event.type) {
                    "call_accepted" -> if (!isIncoming) {
                        accepted = true
                        callStatus = "Connecting…"
                        activeSession.createOffer()
                    }
                    "offer" -> if (isIncoming) activeSession.acceptOffer(event.data)
                    "answer" -> if (!isIncoming) activeSession.acceptAnswer(event.data)
                    "ice_candidate" -> activeSession.addRemoteCandidate(event.data)
                    "ice_restart_candidate" -> activeSession.addRemoteCandidate(event.data, isIceRestart = true)
                    "ice_restart_request" -> if (!isIncoming) {
                        activeSession.requestIceRestart()
                    }
                    "ice_restart_offer" -> if (isIncoming) {
                        activeSession.acceptOffer(event.data, answerSignalType = "ice_restart_answer")
                    }
                    "ice_restart_answer" -> if (!isIncoming) {
                        activeSession.acceptAnswer(event.data, isIceRestart = true)
                    }
                }
            } catch (error: Exception) {
                if (event.type.startsWith("ice_restart_")) {
                    activeSession.failIceRecovery(
                        error.message?.takeIf(String::isNotBlank) ?: "The call could not reconnect."
                    )
                } else {
                    currentErrorHandler.value(error)
                    if (event.type in setOf("call_accepted", "offer", "answer")) {
                        currentFinishCall.value("end_call")
                    }
                }
            }
        }
    }

    LaunchedEffect(isIncoming, accepted) {
        if (!isIncoming && !accepted) {
            delay(45_000)
            if (!accepted && !connected && !ended) finishCall("call_declined")
        }
    }

    LaunchedEffect(connected) {
        while (connected) {
            delay(1000)
            elapsedSeconds++
        }
    }

    DisposableEffect(matchId, targetUid) {
        onDispose {
            if (!ended) socketManager.sendWebRtcSignal(matchId, targetUid, "end_call")
            sessionState.value?.let { active ->
                cleanupHandler.postDelayed({ active.close() }, VIDEO_RENDERER_RELEASE_DELAY_MS)
            }
        }
    }

    val durationText = "%02d:%02d".format(elapsedSeconds / 60, elapsedSeconds % 60)
    val eglContext = session?.eglContext
    val view = LocalView.current

    DisposableEffect(view) {
        val window = (view.context as? Activity)?.window
        val controller = window?.let { WindowCompat.getInsetsController(it, view) }
        val prevLightStatus = controller?.isAppearanceLightStatusBars
        val prevLightNav = controller?.isAppearanceLightNavigationBars
        controller?.isAppearanceLightStatusBars = false
        controller?.isAppearanceLightNavigationBars = false
        onDispose {
            if (prevLightStatus != null) controller.isAppearanceLightStatusBars = prevLightStatus
            if (prevLightNav != null) controller.isAppearanceLightNavigationBars = prevLightNav
        }
    }

    Box(Modifier.fillMaxSize().background(Color(0xFF111827))) {
        if (isVideoCall && eglContext != null && remoteVideoTrack != null) {
            VideoTrackRenderer(
                track = remoteVideoTrack,
                eglContext = eglContext,
                modifier = Modifier.fillMaxSize(),
                mirror = false
            )
        }

        if (isVideoCall && eglContext != null && localVideoTrack != null && cameraOn) {
            VideoTrackRenderer(
                track = localVideoTrack,
                eglContext = eglContext,
                modifier = Modifier
                    .align(Alignment.BottomEnd)
                    .navigationBarsPadding()
                    .padding(end = 20.dp, bottom = 124.dp)
                    .size(width = 112.dp, height = 158.dp),
                mirror = true,
                mediaOverlay = true
            )
        }

        Column(
            modifier = Modifier
                .fillMaxSize()
                .systemBarsPadding()
                .padding(horizontal = 24.dp, vertical = 16.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.SpaceBetween
        ) {
            Column(
                modifier = Modifier.fillMaxWidth().padding(top = 16.dp),
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                if (!isVideoCall || remoteVideoTrack == null) {
                    ProfileAvatar(
                        url = partner?.primaryPhoto,
                        name = partner?.fullName ?: "M",
                        size = if (isVideoCall) 92.dp else 112.dp
                    )
                }
                Spacer(Modifier.height(16.dp))
                Text(
                    text = partner?.fullName?.ifBlank { "Meetzo Member" } ?: "Meetzo Member",
                    fontSize = 25.sp,
                    fontWeight = FontWeight.Bold,
                    color = Color.White
                )
                Spacer(Modifier.height(8.dp))
                Text(
                    text = if (connected) durationText else callStatus,
                    fontSize = 16.sp,
                    color = Color.White.copy(alpha = 0.8f)
                )
                if (starting) {
                    Spacer(Modifier.height(14.dp))
                    CircularProgressIndicator(color = Color.White, modifier = Modifier.size(24.dp))
                }
                if (callError.isNotBlank()) {
                    Spacer(Modifier.height(12.dp))
                    Text(
                        text = callError,
                        color = Color(0xFFFFC5C5),
                        fontSize = 13.sp,
                        modifier = Modifier.padding(horizontal = 12.dp)
                    )
                }
            }

            if (isIncoming && !accepted) {
                Row(horizontalArrangement = Arrangement.spacedBy(32.dp), verticalAlignment = Alignment.CenterVertically) {
                    if (callError.isNotBlank() && !starting) {
                        FloatingActionButton(
                            onClick = { requestCallPermissions() },
                            containerColor = Color(0xFF22C55E),
                            shape = CircleShape
                        ) {
                            Icon(Icons.Filled.Call, contentDescription = "Retry call setup", tint = Color.White)
                        }
                    }
                    FloatingActionButton(
                        onClick = { finishCall("call_declined") },
                        containerColor = Color(0xFFEF4444),
                        shape = CircleShape
                    ) {
                        Icon(Icons.Filled.CallEnd, contentDescription = "Decline call", tint = Color.White)
                    }
                }
            } else {
                Row(
                    modifier = Modifier.fillMaxWidth().padding(bottom = 20.dp),
                    horizontalArrangement = Arrangement.SpaceEvenly,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    IconButton(
                        onClick = {
                            muted = !muted
                            session?.setMuted(muted)
                        },
                        modifier = Modifier.size(56.dp).background(Color.White.copy(alpha = 0.16f), CircleShape)
                    ) {
                        Icon(
                            if (muted) Icons.Filled.MicOff else Icons.Filled.Mic,
                            contentDescription = if (muted) "Unmute microphone" else "Mute microphone",
                            tint = Color.White
                        )
                    }
                    IconButton(
                        onClick = {
                            speakerOn = !speakerOn
                            session?.setSpeakerEnabled(speakerOn)
                        },
                        modifier = Modifier.size(56.dp).background(Color.White.copy(alpha = 0.16f), CircleShape)
                    ) {
                        Icon(
                            if (speakerOn) Icons.Filled.VolumeUp else Icons.Filled.Hearing,
                            contentDescription = if (speakerOn) "Use speaker" else "Use earpiece",
                            tint = Color.White
                        )
                    }
                    if (isVideoCall) {
                        IconButton(
                            onClick = {
                                cameraOn = !cameraOn
                                session?.setCameraEnabled(cameraOn)
                            },
                            modifier = Modifier.size(56.dp).background(Color.White.copy(alpha = 0.16f), CircleShape)
                        ) {
                            Icon(
                                if (cameraOn) Icons.Filled.Videocam else Icons.Filled.VideocamOff,
                                contentDescription = if (cameraOn) "Turn camera off" else "Turn camera on",
                                tint = Color.White
                            )
                        }
                    }
                    FloatingActionButton(
                        onClick = { finishCall("end_call") },
                        containerColor = Color(0xFFEF4444),
                        shape = CircleShape
                    ) {
                        Icon(Icons.Filled.CallEnd, contentDescription = "End call", tint = Color.White)
                    }
                }
            }
        }
    }
}

private const val VIDEO_RENDERER_RELEASE_DELAY_MS = 120L

@Composable
private fun VideoTrackRenderer(
    track: VideoTrack?,
    eglContext: EglBase.Context,
    modifier: Modifier,
    mirror: Boolean,
    mediaOverlay: Boolean = false
) {
    val attachedTrack = remember { arrayOfNulls<VideoTrack>(1) }

    AndroidView(
        factory = { viewContext ->
            SurfaceViewRenderer(viewContext).apply {
                init(eglContext, null)
                setEnableHardwareScaler(true)
                setScalingType(RendererCommon.ScalingType.SCALE_ASPECT_FILL)
                setMirror(mirror)
                if (mediaOverlay) setZOrderMediaOverlay(true)
            }
        },
        modifier = modifier,
        update = { renderer ->
            if (attachedTrack[0] !== track) {
                attachedTrack[0]?.removeSink(renderer)
                attachedTrack[0] = track
                track?.addSink(renderer)
            }
        },
        onRelease = { renderer ->
            attachedTrack[0]?.removeSink(renderer)
            attachedTrack[0] = null
            renderer.release()
        }
    )
}
