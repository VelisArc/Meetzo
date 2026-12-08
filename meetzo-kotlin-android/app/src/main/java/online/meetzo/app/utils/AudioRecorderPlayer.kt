package online.meetzo.app.utils

import android.content.Context
import android.media.MediaPlayer
import android.media.MediaRecorder
import android.os.Build
import java.io.File

/**
 * Lightweight M4A voice recorder and audio player for Voice Intros and Chat Voice Notes.
 */
class AudioRecorderPlayer(private val context: Context) {

    private var recorder: MediaRecorder? = null
    private var player: MediaPlayer? = null
    private var currentFile: File? = null

    fun startRecording(): File? {
        stopRecording()
        val outFile = File(context.cacheDir, "meetzo_voice_${System.currentTimeMillis()}.m4a")
        return try {
            val rec = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                MediaRecorder(context)
            } else {
                @Suppress("DEPRECATION")
                MediaRecorder()
            }
            rec.apply {
                setAudioSource(MediaRecorder.AudioSource.MIC)
                setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
                setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
                setAudioEncodingBitRate(96_000)
                setAudioSamplingRate(44_100)
                setMaxDuration(60_000)
                setOutputFile(outFile.absolutePath)
                prepare()
                start()
            }
            recorder = rec
            currentFile = outFile
            outFile
        } catch (_: Exception) {
            outFile.delete()
            null
        }
    }

    fun stopRecording(): File? {
        return try {
            recorder?.apply {
                stop()
                release()
            }
            recorder = null
            currentFile?.takeIf { it.exists() && it.length() > 1024 }
        } catch (_: Exception) {
            recorder?.release()
            recorder = null
            null
        }
    }

    fun playUrl(url: String, onCompletion: () -> Unit = {}, onError: () -> Unit = {}) {
        stopPlayback()
        try {
            player = MediaPlayer().apply {
                setDataSource(url)
                setOnPreparedListener { it.start() }
                setOnCompletionListener {
                    onCompletion()
                }
                setOnErrorListener { _, _, _ ->
                    onError()
                    true
                }
                prepareAsync()
            }
        } catch (_: Exception) {
            onError()
        }
    }

    fun playLocalFile(file: File, onCompletion: () -> Unit = {}, onError: () -> Unit = {}) {
        stopPlayback()
        try {
            player = MediaPlayer().apply {
                setDataSource(file.absolutePath)
                setOnPreparedListener { it.start() }
                setOnCompletionListener {
                    onCompletion()
                }
                setOnErrorListener { _, _, _ ->
                    onError()
                    true
                }
                prepareAsync()
            }
        } catch (_: Exception) {
            onError()
        }
    }

    fun stopPlayback() {
        runCatching {
            player?.stop()
        }
        runCatching {
            player?.release()
        }
        player = null
    }

    fun release() {
        stopRecording()
        stopPlayback()
    }
}
