package online.meetzo.app.utils

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.graphics.Rect
import android.media.FaceDetector as PlatformFaceDetector
import android.net.Uri
import android.os.Build
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.face.Face
import com.google.mlkit.vision.face.FaceDetection
import com.google.mlkit.vision.face.FaceDetectorOptions
import com.google.mlkit.vision.face.FaceLandmark
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlin.coroutines.resume
import kotlin.math.abs

sealed class PhotoVerifyResult {
    data object Ok : PhotoVerifyResult()
    data class Rejected(val reason: String) : PhotoVerifyResult()
}

/**
 * Zero-cost on-device photo verification run ONLY on newly picked / replaced gallery photos
 * before upload. Checks:
 *  1) minimum resolution (200x200)
 *  2) human face presence (ML Kit unbundled face detector, with OS fallback)
 *  3) solo portrait check (no group photos, no tiny/distant faces)
 *  4) brightness (not pitch dark or blown out)
 *  5) Laplacian edge sharpness inside the face region (not blurry)
 */
object PhotoVerifier {

    private val mlKitDetector by lazy {
        val opts = FaceDetectorOptions.Builder()
            .setPerformanceMode(FaceDetectorOptions.PERFORMANCE_MODE_ACCURATE)
            .setLandmarkMode(FaceDetectorOptions.LANDMARK_MODE_ALL)
            .setClassificationMode(FaceDetectorOptions.CLASSIFICATION_MODE_ALL)
            .setMinFaceSize(0.10f)
            .build()
        FaceDetection.getClient(opts)
    }

    suspend fun verifyUri(context: Context, uri: Uri): PhotoVerifyResult = withContext(Dispatchers.Default) {
        val (bitmap, origWidth, origHeight) = decodeScaledBitmap(context, uri, 640)
            ?: return@withContext PhotoVerifyResult.Rejected(
                "Wrong image file — please select a valid JPG or PNG photo."
            )

        try {
            if (origWidth < 200 || origHeight < 200) {
                return@withContext PhotoVerifyResult.Rejected(
                    "Image resolution is too small — please choose a clearer photo (at least 200×200)."
                )
            }

            val whole = computeRegionQuality(bitmap, Rect(0, 0, bitmap.width, bitmap.height))
            if (whole.brightness < 28.0) {
                return@withContext PhotoVerifyResult.Rejected(
                    "This photo is too dark — please choose a well-lit photo."
                )
            }
            if (whole.brightness > 242.0) {
                return@withContext PhotoVerifyResult.Rejected(
                    "This photo is overexposed or washed out — please choose a clearer photo."
                )
            }

            val mlResult = runCatching { detectFacesMlKit(bitmap) }
            if (mlResult.isSuccess) {
                return@withContext evaluateMlKitFaces(bitmap, mlResult.getOrThrow())
            }

            // Graceful fallback when GMS ML Kit face model is unavailable offline
            return@withContext evaluatePlatformFaces(bitmap)
        } finally {
            bitmap.recycle()
        }
    }

    private fun evaluateMlKitFaces(bitmap: Bitmap, faces: List<Face>): PhotoVerifyResult {
        if (faces.isEmpty()) {
            return PhotoVerifyResult.Rejected(
                "Wrong photo — no clear human face found. Upload a solo photo clearly showing your face."
            )
        }
        if (faces.size > 1) {
            return PhotoVerifyResult.Rejected(
                "Group photo detected — please upload a solo photo showing only your face."
            )
        }

        val face = faces.first()
        val box = face.boundingBox
        val wRatio = box.width().toFloat() / bitmap.width.coerceAtLeast(1)
        val hRatio = box.height().toFloat() / bitmap.height.coerceAtLeast(1)
        if (wRatio < 0.12f || hRatio < 0.12f) {
            return PhotoVerifyResult.Rejected(
                "Your face is too small or far away — please upload a closer portrait."
            )
        }

        if (abs(face.headEulerAngleY) > 45f || abs(face.headEulerAngleZ) > 40f) {
            return PhotoVerifyResult.Rejected(
                "Your face is turned away too much — upload a photo where your face is clearly visible."
            )
        }

        val leftEye = face.getLandmark(FaceLandmark.LEFT_EYE)?.position
        val rightEye = face.getLandmark(FaceLandmark.RIGHT_EYE)?.position
        val nose = face.getLandmark(FaceLandmark.NOSE_BASE)?.position
        if (leftEye == null || rightEye == null || nose == null) {
            return PhotoVerifyResult.Rejected(
                "Your face is partially hidden — please choose a photo where both eyes and face are clearly visible."
            )
        }

        val clampedBox = Rect(
            box.left.coerceIn(0, bitmap.width - 1),
            box.top.coerceIn(0, bitmap.height - 1),
            box.right.coerceIn(1, bitmap.width),
            box.bottom.coerceIn(1, bitmap.height)
        )
        val quality = computeRegionQuality(bitmap, clampedBox)
        if (quality.brightness < 34.0) {
            return PhotoVerifyResult.Rejected(
                "This photo is too dark — please use a well-lit photo so your face is clearly visible."
            )
        }
        if (quality.brightness > 238.0) {
            return PhotoVerifyResult.Rejected(
                "This photo is overexposed — please choose a clearer photo."
            )
        }
        if (quality.sharpness < 45.0) {
            return PhotoVerifyResult.Rejected(
                "This photo is too blurry — please upload a sharper, focused photo."
            )
        }

        return PhotoVerifyResult.Ok
    }

    private fun evaluatePlatformFaces(bitmap: Bitmap): PhotoVerifyResult {
        val evenWidth = (bitmap.width and 1.inv()).coerceAtLeast(2)
        val rgb565 = Bitmap.createScaledBitmap(bitmap, evenWidth, bitmap.height, true)
            .copy(Bitmap.Config.RGB_565, false)
        try {
            val found = arrayOfNulls<PlatformFaceDetector.Face>(3)
            val count = PlatformFaceDetector(rgb565.width, rgb565.height, 3).findFaces(rgb565, found)
            if (count <= 0) {
                return PhotoVerifyResult.Rejected(
                    "Wrong photo — no clear human face found. Upload a solo photo clearly showing your face."
                )
            }
            if (count > 1) {
                return PhotoVerifyResult.Rejected(
                    "Group photo detected — please upload a solo photo showing only your face."
                )
            }
            val face = found[0]!!
            val eyeDistRatio = face.eyesDistance() / rgb565.width.coerceAtLeast(1)
            if (eyeDistRatio < 0.06f) {
                return PhotoVerifyResult.Rejected(
                    "Your face is too small or far away — please upload a closer portrait."
                )
            }
            val mid = android.graphics.PointF()
            face.getMidPoint(mid)
            val halfW = (face.eyesDistance() * 1.4f).toInt().coerceAtLeast(12)
            val roi = Rect(
                (mid.x.toInt() - halfW).coerceIn(0, rgb565.width - 1),
                (mid.y.toInt() - halfW).coerceIn(0, rgb565.height - 1),
                (mid.x.toInt() + halfW).coerceIn(1, rgb565.width),
                (mid.y.toInt() + halfW).coerceIn(1, rgb565.height)
            )
            val quality = computeRegionQuality(bitmap, roi)
            if (quality.brightness < 34.0) {
                return PhotoVerifyResult.Rejected(
                    "This photo is too dark — please use a well-lit photo so your face is clearly visible."
                )
            }
            if (quality.sharpness < 45.0) {
                return PhotoVerifyResult.Rejected(
                    "This photo is too blurry — please upload a sharper, focused photo."
                )
            }
            return PhotoVerifyResult.Ok
        } finally {
            rgb565.recycle()
        }
    }

    private suspend fun detectFacesMlKit(bitmap: Bitmap): List<Face> = suspendCancellableCoroutine { cont ->
        val inputImage = InputImage.fromBitmap(bitmap, 0)
        mlKitDetector.process(inputImage)
            .addOnSuccessListener { faces ->
                if (cont.isActive) cont.resume(faces)
            }
            .addOnFailureListener { err ->
                if (cont.isActive) cont.resumeWith(Result.failure(err))
            }
    }

    private data class QualityMetrics(val sharpness: Double, val brightness: Double)

    private fun computeRegionQuality(bitmap: Bitmap, rect: Rect): QualityMetrics {
        val w = rect.width()
        val h = rect.height()
        if (w < 8 || h < 8) return QualityMetrics(0.0, 0.0)

        val pixels = IntArray(w * h)
        bitmap.getPixels(pixels, 0, w, rect.left, rect.top, w, h)

        val gray = DoubleArray(w * h)
        var sumLuma = 0.0
        for (i in pixels.indices) {
            val c = pixels[i]
            val r = (c shr 16) and 0xFF
            val g = (c shr 8) and 0xFF
            val b = c and 0xFF
            val luma = 0.299 * r + 0.587 * g + 0.114 * b
            gray[i] = luma
            sumLuma += luma
        }
        val brightness = sumLuma / pixels.size

        var lapSum = 0.0
        var lapSqSum = 0.0
        var count = 0
        for (y in 1 until h - 1) {
            val row = y * w
            for (x in 1 until w - 1) {
                val i = row + x
                val lap = 4.0 * gray[i] - gray[i - 1] - gray[i + 1] - gray[i - w] - gray[i + w]
                lapSum += lap
                lapSqSum += lap * lap
                count++
            }
        }
        if (count == 0) return QualityMetrics(0.0, brightness)
        val meanLap = lapSum / count
        val variance = (lapSqSum / count - meanLap * meanLap).coerceAtLeast(0.0)
        return QualityMetrics(sharpness = variance, brightness = brightness)
    }

    private fun decodeScaledBitmap(
        context: Context,
        uri: Uri,
        maxSide: Int
    ): Triple<Bitmap, Int, Int>? = runCatching {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            var origW = 0
            var origH = 0
            val source = ImageDecoder.createSource(context.contentResolver, uri)
            val bmp = ImageDecoder.decodeBitmap(source) { decoder, info, _ ->
                origW = info.size.width
                origH = info.size.height
                decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
                decoder.isMutableRequired = false
                val scale = minOf(1f, maxSide.toFloat() / maxOf(origW, origH, 1))
                decoder.setTargetSize(
                    (origW * scale).toInt().coerceAtLeast(1),
                    (origH * scale).toInt().coerceAtLeast(1)
                )
            }
            Triple(bmp, origW, origH)
        } else {
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            context.contentResolver.openInputStream(uri)?.use {
                BitmapFactory.decodeStream(it, null, bounds)
            }
            val origW = bounds.outWidth
            val origH = bounds.outHeight
            if (origW <= 0 || origH <= 0) return null
            var sample = 1
            while (origW / sample > maxSide * 2 || origH / sample > maxSide * 2) {
                sample *= 2
            }
            val opts = BitmapFactory.Options().apply {
                inSampleSize = sample
                inPreferredConfig = Bitmap.Config.ARGB_8888
            }
            val decoded = context.contentResolver.openInputStream(uri)?.use {
                BitmapFactory.decodeStream(it, null, opts)
            } ?: return null
            val scale = minOf(1f, maxSide.toFloat() / maxOf(decoded.width, decoded.height, 1))
            val scaled = if (scale < 1f) {
                Bitmap.createScaledBitmap(
                    decoded,
                    (decoded.width * scale).toInt().coerceAtLeast(1),
                    (decoded.height * scale).toInt().coerceAtLeast(1),
                    true
                ).also { if (it !== decoded) decoded.recycle() }
            } else {
                decoded
            }
            Triple(scaled, origW, origH)
        }
    }.getOrNull()
}
