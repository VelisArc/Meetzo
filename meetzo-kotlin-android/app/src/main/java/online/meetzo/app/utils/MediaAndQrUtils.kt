package online.meetzo.app.utils

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorMatrix
import android.graphics.ColorMatrixColorFilter
import android.graphics.Matrix
import android.graphics.Paint
import android.media.MediaMetadataRetriever
import android.media.MediaRecorder
import android.net.Uri
import android.os.Build
import com.google.zxing.BarcodeFormat
import com.google.zxing.EncodeHintType
import com.google.zxing.qrcode.QRCodeWriter
import java.io.ByteArrayOutputStream
import java.io.File
import java.util.UUID

object QrCodeGenerator {
    fun generateBitmap(content: String, sizePx: Int = 512): Bitmap? {
        if (content.isBlank()) return null
        return runCatching {
            val hints = mapOf(EncodeHintType.MARGIN to 1)
            val matrix = QRCodeWriter().encode(content, BarcodeFormat.QR_CODE, sizePx, sizePx, hints)
            val bitmap = Bitmap.createBitmap(sizePx, sizePx, Bitmap.Config.RGB_565)
            for (x in 0 until sizePx) {
                for (y in 0 until sizePx) {
                    bitmap.setPixel(x, y, if (matrix.get(x, y)) Color.BLACK else Color.WHITE)
                }
            }
            bitmap
        }.getOrNull()
    }
}

object ImageCompressor {
    /**
     * Reads an image [Uri], downscales if wider/taller than [maxDimension],
     * and JPEG-compresses it to stay safely under [maxBytes] (avoiding HTTP 413).
     */
    fun compressUriToJpegBytes(
        context: Context,
        uri: Uri,
        maxDimension: Int = 1600,
        maxBytes: Int = 3_500_000
    ): ByteArray? {
        return runCatching {
            val boundsOpts = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            context.contentResolver.openInputStream(uri)?.use {
                BitmapFactory.decodeStream(it, null, boundsOpts)
            }
            var sampleSize = 1
            while (boundsOpts.outWidth / sampleSize > maxDimension * 2 ||
                boundsOpts.outHeight / sampleSize > maxDimension * 2
            ) {
                sampleSize *= 2
            }
            val decodeOpts = BitmapFactory.Options().apply { inSampleSize = sampleSize }
            val decoded = context.contentResolver.openInputStream(uri)?.use {
                BitmapFactory.decodeStream(it, null, decodeOpts)
            } ?: return null

            val scaled = scaleDownIfNeeded(decoded, maxDimension)
            var quality = 88
            var bytes: ByteArray
            do {
                val out = ByteArrayOutputStream()
                scaled.compress(Bitmap.CompressFormat.JPEG, quality, out)
                bytes = out.toByteArray()
                quality -= 10
            } while (bytes.size > maxBytes && quality >= 40)

            if (scaled !== decoded) decoded.recycle()
            scaled.recycle()
            bytes
        }.getOrNull()
    }

    fun copyUriToTempFile(context: Context, uri: Uri, prefix: String = "upload", ext: String = "bin"): File? {
        return runCatching {
            val outFile = File(context.cacheDir, "${prefix}_${UUID.randomUUID()}.$ext")
            context.contentResolver.openInputStream(uri)?.use { input ->
                outFile.outputStream().use { output -> input.copyTo(output) }
            } ?: return null
            outFile
        }.getOrNull()
    }

    private fun scaleDownIfNeeded(src: Bitmap, maxDim: Int): Bitmap {
        val w = src.width
        val h = src.height
        if (w <= maxDim && h <= maxDim) return src
        val ratio = minOf(maxDim.toFloat() / w, maxDim.toFloat() / h)
        return Bitmap.createScaledBitmap(src, (w * ratio).toInt().coerceAtLeast(1), (h * ratio).toInt().coerceAtLeast(1), true)
    }

    /**
     * Crops, rotates, resizes, applies a Story filter (`original|warm|vivid|cool|mono|fade`),
     * and exports a temporary JPEG ready for `POST /api/story-media`.
     */
    fun exportEditedStoryPhoto(
        context: Context,
        uri: Uri,
        topPct: Int = 0,
        rightPct: Int = 0,
        bottomPct: Int = 0,
        leftPct: Int = 0,
        rotationDeg: Int = 0,
        sizeLimitPx: Int = 0,
        filterId: String = "original"
    ): File? {
        return runCatching {
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            context.contentResolver.openInputStream(uri)?.use {
                BitmapFactory.decodeStream(it, null, bounds)
            }
            val limit = if (sizeLimitPx > 0) sizeLimitPx else 1920
            var sampleSize = 1
            while (bounds.outWidth / sampleSize > limit * 2 || bounds.outHeight / sampleSize > limit * 2) {
                sampleSize *= 2
            }
            val decoded = context.contentResolver.openInputStream(uri)?.use {
                BitmapFactory.decodeStream(it, null, BitmapFactory.Options().apply { inSampleSize = sampleSize })
            } ?: return null

            val left = leftPct.coerceIn(0, 80)
            val right = rightPct.coerceIn(0, 80)
            val top = topPct.coerceIn(0, 80)
            val bottom = bottomPct.coerceIn(0, 80)
            val cx = ((decoded.width * left) / 100f).toInt().coerceIn(0, (decoded.width - 2).coerceAtLeast(0))
            val cy = ((decoded.height * top) / 100f).toInt().coerceIn(0, (decoded.height - 2).coerceAtLeast(0))
            val cw = ((decoded.width * (100 - left - right).coerceAtLeast(10)) / 100f)
                .toInt().coerceIn(2, (decoded.width - cx).coerceAtLeast(2))
            val ch = ((decoded.height * (100 - top - bottom).coerceAtLeast(10)) / 100f)
                .toInt().coerceIn(2, (decoded.height - cy).coerceAtLeast(2))

            val cropped = Bitmap.createBitmap(decoded, cx, cy, cw, ch)
            if (cropped !== decoded) decoded.recycle()

            val rot = ((rotationDeg % 360) + 360) % 360
            val rotated = if (rot != 0) {
                val m = Matrix().apply { postRotate(rot.toFloat()) }
                val r = Bitmap.createBitmap(cropped, 0, 0, cropped.width, cropped.height, m, true)
                if (r !== cropped) cropped.recycle()
                r
            } else {
                cropped
            }

            val scaled = scaleDownIfNeeded(rotated, limit)
            if (scaled !== rotated) rotated.recycle()

            val finalBitmap = if (filterId != "original") {
                val filtered = Bitmap.createBitmap(scaled.width, scaled.height, Bitmap.Config.ARGB_8888)
                val canvas = Canvas(filtered)
                val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                    colorFilter = ColorMatrixColorFilter(storyColorMatrix(filterId))
                }
                canvas.drawBitmap(scaled, 0f, 0f, paint)
                scaled.recycle()
                filtered
            } else {
                scaled
            }

            val outFile = File(context.cacheDir, "story_photo_${UUID.randomUUID()}.jpg")
            var quality = 90
            var written = false
            do {
                val out = ByteArrayOutputStream()
                finalBitmap.compress(Bitmap.CompressFormat.JPEG, quality, out)
                val bytes = out.toByteArray()
                if (bytes.size <= 4_500_000 || quality <= 45) {
                    outFile.writeBytes(bytes)
                    written = true
                    break
                }
                quality -= 10
            } while (quality >= 45)
            finalBitmap.recycle()
            if (written) outFile else null
        }.getOrNull()
    }

    fun storyColorMatrix(filterId: String): ColorMatrix {
        return when (filterId) {
            "warm" -> ColorMatrix().apply {
                setSaturation(1.22f)
                postConcat(
                    ColorMatrix(
                        floatArrayOf(
                            1.08f, 0.04f, 0f, 0f, 8f,
                            0.02f, 1.02f, 0f, 0f, 4f,
                            0f, 0f, 0.90f, 0f, -4f,
                            0f, 0f, 0f, 1f, 0f
                        )
                    )
                )
            }
            "vivid" -> ColorMatrix().apply {
                setSaturation(1.4f)
                postConcat(contrastColorMatrix(1.1f, 2f))
            }
            "cool" -> ColorMatrix().apply {
                setSaturation(1.06f)
                postConcat(
                    ColorMatrix(
                        floatArrayOf(
                            0.94f, 0f, 0.04f, 0f, 2f,
                            0f, 1.02f, 0.03f, 0f, 4f,
                            0.02f, 0.04f, 1.12f, 0f, 8f,
                            0f, 0f, 0f, 1f, 0f
                        )
                    )
                )
            }
            "mono" -> ColorMatrix().apply {
                setSaturation(0f)
                postConcat(contrastColorMatrix(1.12f, 0f))
            }
            "fade" -> ColorMatrix().apply {
                setSaturation(0.84f)
                postConcat(contrastColorMatrix(0.92f, 14f))
            }
            else -> ColorMatrix()
        }
    }

    private fun contrastColorMatrix(contrast: Float, translate: Float): ColorMatrix {
        val offset = ((1f - contrast) * 128f) + translate
        return ColorMatrix(
            floatArrayOf(
                contrast, 0f, 0f, 0f, offset,
                0f, contrast, 0f, 0f, offset,
                0f, 0f, contrast, 0f, offset,
                0f, 0f, 0f, 1f, 0f
            )
        )
    }

    fun probeVideoDurationSeconds(context: Context, uri: Uri): Double? {
        val retriever = MediaMetadataRetriever()
        return runCatching {
            retriever.setDataSource(context, uri)
            val ms = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull()
            ms?.let { it / 1000.0 }
        }.also {
            runCatching { retriever.release() }
        }.getOrNull()
    }
}

class VoiceNoteRecorder(private val context: Context) {
    private var recorder: MediaRecorder? = null
    private var outputFile: File? = null
    private var startedAtMs: Long = 0L

    fun start(): File? {
        stopAndDiscard()
        val file = File(context.cacheDir, "voice_${System.currentTimeMillis()}.m4a")
        return runCatching {
            val rec = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                MediaRecorder(context)
            } else {
                @Suppress("DEPRECATION")
                MediaRecorder()
            }
            rec.setAudioSource(MediaRecorder.AudioSource.MIC)
            rec.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
            rec.setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
            rec.setAudioEncodingBitRate(96_000)
            rec.setAudioSamplingRate(44_100)
            rec.setMaxDuration(10 * 60 * 1000)
            rec.setOutputFile(file.absolutePath)
            rec.prepare()
            rec.start()
            recorder = rec
            outputFile = file
            startedAtMs = System.currentTimeMillis()
            file
        }.getOrElse {
            file.delete()
            null
        }
    }

    fun stop(): Pair<File, Int>? {
        val file = outputFile ?: return null
        val durationSec = ((System.currentTimeMillis() - startedAtMs) / 1000L).toInt().coerceAtLeast(1)
        runCatching {
            recorder?.stop()
        }
        runCatching { recorder?.release() }
        recorder = null
        outputFile = null
        return if (file.exists() && file.length() > 0) file to durationSec else null
    }

    fun stopAndDiscard() {
        runCatching { recorder?.stop() }
        runCatching { recorder?.release() }
        recorder = null
        outputFile?.delete()
        outputFile = null
    }
}
