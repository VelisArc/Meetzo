package online.meetzo.app.ui.screens.chat

import android.content.Context
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonPrimitive
import online.meetzo.app.networking.apis.IceServerConfig
import org.json.JSONObject
import org.webrtc.AudioSource
import org.webrtc.AudioTrack
import org.webrtc.Camera1Enumerator
import org.webrtc.Camera2Enumerator
import org.webrtc.CameraEnumerator
import org.webrtc.EglBase
import org.webrtc.IceCandidate
import org.webrtc.MediaConstraints
import org.webrtc.PeerConnection
import org.webrtc.PeerConnectionFactory
import org.webrtc.SdpObserver
import org.webrtc.SessionDescription
import org.webrtc.SurfaceTextureHelper
import org.webrtc.VideoCapturer
import org.webrtc.VideoSource
import org.webrtc.VideoTrack
import java.io.Closeable
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

/** Owns one real WebRTC peer connection and its camera/microphone resources. */
internal class WebRtcCallSession(
    context: Context,
    private val iceServerConfigs: List<IceServerConfig>,
    private val withVideo: Boolean,
    private val isIncoming: Boolean,
    private val onSignal: (type: String, data: JSONObject) -> Unit,
    private val onConnectionState: (connected: Boolean, status: String) -> Unit,
    private val onLocalVideoTrack: (VideoTrack?) -> Unit,
    private val onRemoteVideoTrack: (VideoTrack?) -> Unit,
    private val onError: (String) -> Unit,
    private val onFatalFailure: () -> Unit
) : Closeable {
    private val appContext = context.applicationContext
    private val mainHandler = Handler(Looper.getMainLooper())
    private val eglBase: EglBase = EglBase.create()
    val eglContext: EglBase.Context get() = eglBase.eglBaseContext

    private val audioManager = appContext.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    private val signalingScope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val originalAudioMode = audioManager.mode
    private val wasSpeakerEnabled = audioManager.isSpeakerphoneOn
    private val originalCommunicationDevice = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        audioManager.communicationDevice
    } else {
        null
    }

    private var factory: PeerConnectionFactory? = null
    private var peerConnection: PeerConnection? = null
    private var audioSource: AudioSource? = null
    private var audioTrack: AudioTrack? = null
    private var videoSource: VideoSource? = null
    private var videoCapturer: VideoCapturer? = null
    private var textureHelper: SurfaceTextureHelper? = null
    private var localTrack: VideoTrack? = null
    private var remoteTrack: VideoTrack? = null
    @Volatile private var hasRemoteDescription = false
    @Volatile private var remoteDescriptionChanging = false
    @Volatile private var remoteRestartDescriptionReady = true
    @Volatile private var closed = false
    private var hasConnected = false
    private var recoveryInFlight = false
    private var restartAttempts = 0
    private var fatalFailureSent = false
    private var disconnectTimer: Runnable? = null
    private var recoveryTimer: Runnable? = null
    private val pendingCandidates = mutableListOf<IceCandidate>()

    fun initialize() {
        check(!closed) { "Call session has already ended" }
        ensureFactoryInitialized(appContext)
        val peerFactory = PeerConnectionFactory.builder().createPeerConnectionFactory()
        factory = peerFactory

        val configuredIceServers = iceServerConfigs.flatMap(::toPeerIceServers)
        require(configuredIceServers.isNotEmpty()) { "The call server did not provide any ICE routes." }
        val rtcConfig = PeerConnection.RTCConfiguration(configuredIceServers).apply {
            sdpSemantics = PeerConnection.SdpSemantics.UNIFIED_PLAN
        }
        peerConnection = peerFactory.createPeerConnection(rtcConfig, createObserver())
            ?: error("Could not create a WebRTC peer connection.")

        val source = peerFactory.createAudioSource(MediaConstraints())
        audioSource = source
        val track = peerFactory.createAudioTrack("meetzo-audio", source).apply {
            setEnabled(true)
        }
        audioTrack = track
        peerConnectionOrThrow().addTrack(track, listOf("meetzo-call"))

        if (withVideo) createCameraTrack(peerFactory)

        audioManager.mode = AudioManager.MODE_IN_COMMUNICATION
        setSpeakerEnabled(withVideo)
    }

    fun setMuted(muted: Boolean) {
        audioTrack?.setEnabled(!muted)
    }

    fun setCameraEnabled(enabled: Boolean) {
        localTrack?.setEnabled(enabled)
    }

    fun setSpeakerEnabled(enabled: Boolean) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            val requestedType = if (enabled) AudioDeviceInfo.TYPE_BUILTIN_SPEAKER else AudioDeviceInfo.TYPE_BUILTIN_EARPIECE
            val device = audioManager.availableCommunicationDevices.firstOrNull { it.type == requestedType }
            if (device != null) audioManager.setCommunicationDevice(device)
            else if (!enabled) audioManager.clearCommunicationDevice()
        } else {
            audioManager.isSpeakerphoneOn = enabled
        }
    }

    suspend fun createOffer(iceRestart: Boolean = false, signalType: String = "offer") {
        if (iceRestart) {
            restartCount++
            synchronized(pendingCandidates) { remoteRestartDescriptionReady = false }
            peerConnectionOrThrow().restartIce()
        }
        val constraints = MediaConstraints().apply {
            if (iceRestart) mandatory.add(MediaConstraints.KeyValuePair("IceRestart", "true"))
        }
        val offer = createSessionDescription { observer ->
            peerConnectionOrThrow().createOffer(observer, constraints)
        }
        setLocalDescription(offer)
        onSignal(signalType, offer.toJson())
    }

    suspend fun acceptOffer(offerData: JSONObject, answerSignalType: String = "answer") {
        val iceRestart = answerSignalType == "ice_restart_answer"
        if (iceRestart) {
            if (!beginRecovery(continueIfInFlight = true)) {
                throw IllegalStateException("The call could not recover its network connection.")
            }
            restartCount++
        }
        setRemoteDescription(
            offerData.toSessionDescription(SessionDescription.Type.OFFER),
            isIceRestart = iceRestart
        )
        val answer = createSessionDescription { observer ->
            peerConnectionOrThrow().createAnswer(observer, MediaConstraints())
        }
        setLocalDescription(answer)
        onSignal(answerSignalType, answer.toJson())
    }

    suspend fun acceptAnswer(answerData: JSONObject, isIceRestart: Boolean = false) {
        setRemoteDescription(
            answerData.toSessionDescription(SessionDescription.Type.ANSWER),
            isIceRestart = isIceRestart
        )
    }

    fun addRemoteCandidate(candidateData: JSONObject, isIceRestart: Boolean = false) {
        if (closed) return
        val candidateText = candidateData.optString("candidate")
        if (candidateText.isBlank()) return
        val candidate = IceCandidate(
            candidateData.optString("sdpMid").takeIf(String::isNotBlank),
            candidateData.optInt("sdpMLineIndex", 0),
            candidateText
        )
        synchronized(pendingCandidates) {
            if (!hasRemoteDescription || remoteDescriptionChanging || (isIceRestart && !remoteRestartDescriptionReady)) {
                if (pendingCandidates.size < MAX_PENDING_CANDIDATES) pendingCandidates += candidate
                return
            }
        }
        peerConnection?.addIceCandidate(candidate)
    }

    /** Called when the peer receiving the restart request owns the new offer. */
    fun requestIceRestart() = recoverIce()

    fun failIceRecovery(message: String) = endAfterRecoveryFailure(message)

    private fun recoverIce() {
        if (closed) return
        mainHandler.post {
            if (!beginRecovery()) return@post
            if (isIncoming) {
                onSignal("ice_restart_request", JSONObject())
            } else {
                signalingScope.launch {
                    runCatching { createOffer(iceRestart = true, signalType = "ice_restart_offer") }
                        .onFailure { endAfterRecoveryFailure(it.message ?: "The call could not reconnect.") }
                }
            }
        }
    }

    private fun beginRecovery(continueIfInFlight: Boolean = false): Boolean {
        if (closed) return false
        if (recoveryInFlight) return continueIfInFlight
        if (restartAttempts >= MAX_ICE_RESTARTS) {
            endAfterRecoveryFailure("The call lost its network connection.")
            return false
        }

        restartAttempts++
        recoveryInFlight = true
        synchronized(pendingCandidates) { remoteRestartDescriptionReady = false }
        onConnectionState(false, "Reconnecting…")
        recoveryTimer?.let(mainHandler::removeCallbacks)
        val timer = Runnable {
            recoveryTimer = null
            if (closed || !recoveryInFlight) return@Runnable
            recoveryInFlight = false
            if (restartAttempts < MAX_ICE_RESTARTS) recoverIce()
            else endAfterRecoveryFailure("The call lost its network connection.")
        }
        recoveryTimer = timer
        mainHandler.postDelayed(timer, ICE_RESTART_TIMEOUT_MS)
        return true
    }

    private fun onIceConnected() {
        hasConnected = true
        recoveryInFlight = false
        disconnectTimer?.let(mainHandler::removeCallbacks)
        recoveryTimer?.let(mainHandler::removeCallbacks)
        disconnectTimer = null
        recoveryTimer = null
        onConnectionState(true, "Connected")
    }

    private fun onIceDisconnected() {
        onConnectionState(false, "Reconnecting…")
        if (!hasConnected || disconnectTimer != null) return
        val timer = Runnable {
            disconnectTimer = null
            if (!closed && peerConnection?.iceConnectionState() == PeerConnection.IceConnectionState.DISCONNECTED) {
                recoverIce()
            }
        }
        disconnectTimer = timer
        mainHandler.postDelayed(timer, ICE_DISCONNECT_GRACE_MS)
    }

    private fun endAfterRecoveryFailure(message: String) {
        if (closed || fatalFailureSent) return
        fatalFailureSent = true
        recoveryInFlight = false
        disconnectTimer?.let(mainHandler::removeCallbacks)
        recoveryTimer?.let(mainHandler::removeCallbacks)
        disconnectTimer = null
        recoveryTimer = null
        onSignal("end_call", JSONObject())
        postToMain {
            onError(message)
            onFatalFailure()
        }
    }

    private fun createCameraTrack(peerFactory: PeerConnectionFactory) {
        val enumerator: CameraEnumerator = if (Camera2Enumerator.isSupported(appContext)) {
            Camera2Enumerator(appContext)
        } else {
            Camera1Enumerator(true)
        }
        val cameraName = enumerator.deviceNames.firstOrNull(enumerator::isFrontFacing)
            ?: enumerator.deviceNames.firstOrNull(enumerator::isBackFacing)
            ?: error("No camera is available on this device.")
        val capturer = enumerator.createCapturer(cameraName, null)
            ?: error("Could not open the camera.")
        videoCapturer = capturer
        val helper = SurfaceTextureHelper.create("MeetzoCameraCapture", eglContext)
        textureHelper = helper
        val source = peerFactory.createVideoSource(capturer.isScreencast)
        videoSource = source
        capturer.initialize(helper, appContext, source.capturerObserver)
        capturer.startCapture(VIDEO_WIDTH, VIDEO_HEIGHT, VIDEO_FPS)
        val track = peerFactory.createVideoTrack("meetzo-video", source).apply { setEnabled(true) }
        localTrack = track
        peerConnection?.addTrack(track, listOf("meetzo-call"))
        postToMain { onLocalVideoTrack(track) }
    }

    private fun createObserver() = object : PeerConnection.Observer {
        override fun onSignalingChange(state: PeerConnection.SignalingState) = Unit

        override fun onIceConnectionChange(state: PeerConnection.IceConnectionState) {
            when (state) {
                PeerConnection.IceConnectionState.CONNECTED,
                PeerConnection.IceConnectionState.COMPLETED -> postToMain(::onIceConnected)
                PeerConnection.IceConnectionState.CHECKING -> postToMain {
                    onConnectionState(false, if (recoveryInFlight) "Reconnecting…" else "Connecting…")
                }
                PeerConnection.IceConnectionState.DISCONNECTED -> postToMain(::onIceDisconnected)
                PeerConnection.IceConnectionState.FAILED -> recoverIce()
                else -> Unit
            }
        }

        override fun onIceConnectionReceivingChange(receiving: Boolean) = Unit
        override fun onIceGatheringChange(state: PeerConnection.IceGatheringState) = Unit

        override fun onIceCandidate(candidate: IceCandidate) {
            val signalType = if (restartCount > 0) "ice_restart_candidate" else "ice_candidate"
            onSignal(signalType, JSONObject().apply {
                put("candidate", candidate.sdp)
                put("sdpMid", candidate.sdpMid)
                put("sdpMLineIndex", candidate.sdpMLineIndex)
            })
        }

        override fun onIceCandidatesRemoved(candidates: Array<out IceCandidate>) = Unit
        override fun onAddStream(stream: org.webrtc.MediaStream) {
            stream.videoTracks.firstOrNull()?.let(::publishRemoteVideoTrack)
        }

        override fun onRemoveStream(stream: org.webrtc.MediaStream) {
            if (stream.videoTracks.any { it.id() == remoteTrack?.id() }) publishRemoteVideoTrack(null)
        }

        override fun onDataChannel(channel: org.webrtc.DataChannel) = Unit
        override fun onRenegotiationNeeded() = Unit

        override fun onAddTrack(receiver: org.webrtc.RtpReceiver, streams: Array<out org.webrtc.MediaStream>) {
            (receiver.track() as? VideoTrack)?.let(::publishRemoteVideoTrack)
        }

        override fun onTrack(transceiver: org.webrtc.RtpTransceiver) {
            (transceiver.receiver.track() as? VideoTrack)?.let(::publishRemoteVideoTrack)
        }
    }

    private fun publishRemoteVideoTrack(track: VideoTrack?) {
        remoteTrack = track
        postToMain { onRemoteVideoTrack(track) }
    }

    private suspend fun createSessionDescription(
        create: (SdpObserver) -> Unit
    ): SessionDescription = suspendCancellableCoroutine { continuation ->
        create(object : SdpObserver {
            override fun onCreateSuccess(description: SessionDescription) {
                if (continuation.isActive) continuation.resume(description)
            }

            override fun onSetSuccess() = Unit
            override fun onCreateFailure(error: String) {
                if (continuation.isActive) continuation.resumeWithException(IllegalStateException(error))
            }

            override fun onSetFailure(error: String) {
                if (continuation.isActive) continuation.resumeWithException(IllegalStateException(error))
            }
        })
    }

    private suspend fun setLocalDescription(description: SessionDescription) {
        suspendCancellableCoroutine<Unit> { continuation ->
            peerConnectionOrThrow().setLocalDescription(object : SdpObserver {
                override fun onCreateSuccess(description: SessionDescription) = Unit
                override fun onSetSuccess() {
                    if (continuation.isActive) continuation.resume(Unit)
                }

                override fun onCreateFailure(error: String) {
                    if (continuation.isActive) continuation.resumeWithException(IllegalStateException(error))
                }

                override fun onSetFailure(error: String) {
                    if (continuation.isActive) continuation.resumeWithException(IllegalStateException(error))
                }
            }, description)
        }
    }

    private suspend fun setRemoteDescription(description: SessionDescription, isIceRestart: Boolean = false) {
        synchronized(pendingCandidates) {
            remoteDescriptionChanging = true
            if (isIceRestart) remoteRestartDescriptionReady = false
        }
        suspendCancellableCoroutine<Unit> { continuation ->
            peerConnectionOrThrow().setRemoteDescription(object : SdpObserver {
                override fun onCreateSuccess(description: SessionDescription) = Unit
                override fun onSetSuccess() {
                    synchronized(pendingCandidates) {
                        hasRemoteDescription = true
                        remoteDescriptionChanging = false
                        remoteRestartDescriptionReady = true
                    }
                    flushPendingCandidates()
                    if (continuation.isActive) continuation.resume(Unit)
                }

                override fun onCreateFailure(error: String) {
                    synchronized(pendingCandidates) { remoteDescriptionChanging = false }
                    if (continuation.isActive) continuation.resumeWithException(IllegalStateException(error))
                }

                override fun onSetFailure(error: String) {
                    synchronized(pendingCandidates) { remoteDescriptionChanging = false }
                    if (continuation.isActive) continuation.resumeWithException(IllegalStateException(error))
                }
            }, description)
        }
    }

    private fun flushPendingCandidates() {
        val candidates = synchronized(pendingCandidates) {
            if (!hasRemoteDescription || remoteDescriptionChanging || !remoteRestartDescriptionReady) return
            pendingCandidates.toList().also { pendingCandidates.clear() }
        }
        candidates.forEach { peerConnection?.addIceCandidate(it) }
    }

    private fun peerConnectionOrThrow(): PeerConnection =
        checkNotNull(peerConnection) { "The call has not been initialized." }

    private fun postToMain(action: () -> Unit) {
        mainHandler.post {
            if (!closed) action()
        }
    }

    override fun close() {
        if (closed) return
        closed = true
        signalingScope.cancel()
        disconnectTimer?.let(mainHandler::removeCallbacks)
        recoveryTimer?.let(mainHandler::removeCallbacks)
        disconnectTimer = null
        recoveryTimer = null
        runCatching { videoCapturer?.stopCapture() }
        peerConnection?.close()
        peerConnection?.dispose()
        videoCapturer?.dispose()
        textureHelper?.dispose()
        localTrack?.dispose()
        remoteTrack?.dispose()
        audioTrack?.dispose()
        videoSource?.dispose()
        audioSource?.dispose()
        factory?.dispose()
        eglBase.release()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            val previousDevice = originalCommunicationDevice
            if (previousDevice != null && audioManager.availableCommunicationDevices.any { it.id == previousDevice.id }) {
                audioManager.setCommunicationDevice(previousDevice)
            } else {
                audioManager.clearCommunicationDevice()
            }
        } else {
            audioManager.isSpeakerphoneOn = wasSpeakerEnabled
        }
        audioManager.mode = originalAudioMode
    }

    @Volatile
    private var restartCount = 0

    private fun toPeerIceServers(config: IceServerConfig): List<PeerConnection.IceServer> {
        val urls = when (val value = config.urls) {
            is JsonArray -> value.mapNotNull { (it as? JsonPrimitive)?.contentOrNull() }
            is JsonPrimitive -> listOfNotNull(value.contentOrNull())
            else -> emptyList()
        }.filter(String::isNotBlank)
        if (urls.isEmpty()) return emptyList()
        return listOf(
            PeerConnection.IceServer.builder(urls)
                .setUsername(config.username.orEmpty())
                .setPassword(config.credential.orEmpty())
                .createIceServer()
        )
    }

    private fun JsonPrimitive.contentOrNull(): String? = if (isString) content else null

    private fun SessionDescription.toJson() = JSONObject()
        .put("type", type.canonicalForm())
        .put("sdp", description)

    private fun JSONObject.toSessionDescription(defaultType: SessionDescription.Type) =
        SessionDescription(
            runCatching { SessionDescription.Type.fromCanonicalForm(optString("type", defaultType.canonicalForm())) }
                .getOrDefault(defaultType),
            optString("sdp")
        )

    companion object {
        private const val VIDEO_WIDTH = 960
        private const val VIDEO_HEIGHT = 540
        private const val VIDEO_FPS = 24
        private const val MAX_PENDING_CANDIDATES = 100
        private const val MAX_ICE_RESTARTS = 2
        private const val ICE_DISCONNECT_GRACE_MS = 5_000L
        private const val ICE_RESTART_TIMEOUT_MS = 20_000L
        private val factoryLock = Any()

        @Volatile
        private var factoryInitialized = false

        private fun ensureFactoryInitialized(context: Context) {
            if (factoryInitialized) return
            synchronized(factoryLock) {
                if (factoryInitialized) return
                PeerConnectionFactory.initialize(
                    PeerConnectionFactory.InitializationOptions.builder(context)
                        .createInitializationOptions()
                )
                factoryInitialized = true
            }
        }
    }
}
