package com.anonymous.controleponto

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.graphics.Rect
import android.net.Uri
import android.util.Base64
import androidx.exifinterface.media.ExifInterface
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.face.Face
import com.google.mlkit.vision.face.FaceDetection
import com.google.mlkit.vision.face.FaceDetectorOptions
import com.google.mlkit.vision.face.FaceLandmark
import java.io.FileInputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.channels.FileChannel
import kotlin.math.max
import kotlin.math.min
import org.tensorflow.lite.Interpreter

class FaceRecognitionModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

  private val detector by lazy {
    val options =
        FaceDetectorOptions.Builder()
            .setPerformanceMode(FaceDetectorOptions.PERFORMANCE_MODE_ACCURATE)
            .setLandmarkMode(FaceDetectorOptions.LANDMARK_MODE_ALL)
            .setClassificationMode(FaceDetectorOptions.CLASSIFICATION_MODE_ALL)
            .setMinFaceSize(0.18f)
            .build()

    FaceDetection.getClient(options)
  }

  private val interpreter: Interpreter by lazy {
    Interpreter(loadModel("MobileFaceNetEmbedding.tflite"), Interpreter.Options().setNumThreads(4))
  }

  override fun getName(): String = "FaceRecognition"

  @ReactMethod
  fun createEmbedding(uriString: String, promise: Promise) {
    try {
      val uri = normalizeUri(uriString)
      val image = InputImage.fromFilePath(reactContext, uri)

      detector
          .process(image)
          .addOnSuccessListener { faces ->
            try {
              val result = Arguments.createArray()
              val face = requireSingleFace(faces, image.width, image.height)
              val bitmap = loadUprightBitmap(uri)
              val crop = cropFace(bitmap, face.boundingBox)
              val embedding = runEmbeddingModel(crop)

              embedding.forEach { result.pushDouble(it.toDouble()) }
              promise.resolve(result)
            } catch (error: Exception) {
              promise.reject("FACE_PROCESSING_FAILED", error.message ?: "Falha ao processar a biometria facial.", error)
            }
          }
          .addOnFailureListener { error ->
            promise.reject("FACE_DETECTION_FAILED", error.message ?: "Falha ao detectar o rosto.", error)
          }
    } catch (error: Exception) {
      promise.reject("FACE_ENGINE_UNAVAILABLE", error.message ?: "Motor facial indisponivel.", error)
    }
  }

  @ReactMethod
  fun compareFaces(capturedUriString: String, storedBase64: String, promise: Promise) {
    try {
      val capturedUri = normalizeUri(capturedUriString)
      val capturedImage = InputImage.fromFilePath(reactContext, capturedUri)
      val storedBitmap = decodeBase64Bitmap(storedBase64)

      detector
          .process(capturedImage)
          .addOnSuccessListener { capturedFaces ->
            try {
              val capturedFace = requireSingleFace(capturedFaces, capturedImage.width, capturedImage.height)
              val capturedBitmap = loadUprightBitmap(capturedUri)
              val capturedCrop = cropFace(capturedBitmap, capturedFace.boundingBox)
              val storedImage = InputImage.fromBitmap(storedBitmap, 0)

              detector
                  .process(storedImage)
                  .addOnSuccessListener { storedFaces ->
                    try {
                      val storedFace = requireSingleFace(storedFaces, storedBitmap.width, storedBitmap.height)
                      val storedCrop = cropFace(storedBitmap, storedFace.boundingBox)
                      val score = cosineSimilarity(runEmbeddingModel(capturedCrop), runEmbeddingModel(storedCrop))
                      promise.resolve(score.toDouble())
                    } catch (error: Exception) {
                      promise.reject("STORED_FACE_INVALID", error.message ?: "Falha ao validar a biometria cadastrada.", error)
                    }
                  }
                  .addOnFailureListener { error ->
                    promise.reject("STORED_FACE_DETECTION_FAILED", error.message ?: "Falha ao detectar o rosto cadastrado.", error)
                  }
            } catch (error: Exception) {
              promise.reject("FACE_COMPARISON_FAILED", error.message ?: "Falha ao comparar as biometrias faciais.", error)
            }
          }
          .addOnFailureListener { error ->
            promise.reject("FACE_DETECTION_FAILED", error.message ?: "Falha ao detectar o rosto.", error)
          }
    } catch (error: Exception) {
      promise.reject("FACE_ENGINE_UNAVAILABLE", error.message ?: "Motor facial indisponivel.", error)
    }
  }

  private fun requireSingleFace(faces: List<Face>, imageWidth: Int, imageHeight: Int): Face {
    if (faces.isEmpty()) {
      throw IllegalArgumentException("Nenhum rosto foi detectado. Posicione o rosto no centro e tente novamente.")
    }

    if (faces.size > 1) {
      throw IllegalArgumentException("Mais de um rosto foi detectado. A captura deve ter apenas uma pessoa.")
    }

    val face = faces[0]
    validateFaceQuality(face, imageWidth, imageHeight)
    return face
  }

  private fun validateFaceQuality(face: Face, imageWidth: Int, imageHeight: Int) {
    val bounds = face.boundingBox
    val imageArea = max(1, imageWidth * imageHeight).toFloat()
    val faceArea = max(0, bounds.width()) * max(0, bounds.height())
    val faceRatio = faceArea / imageArea
    if (faceRatio < 0.08f) {
      throw IllegalArgumentException("Rosto muito pequeno na captura. Aproxime o rosto e tente novamente.")
    }

    val centerX = bounds.exactCenterX()
    val centerY = bounds.exactCenterY()
    val minCenterX = imageWidth * 0.22f
    val maxCenterX = imageWidth * 0.78f
    val minCenterY = imageHeight * 0.18f
    val maxCenterY = imageHeight * 0.82f
    if (centerX !in minCenterX..maxCenterX || centerY !in minCenterY..maxCenterY) {
      throw IllegalArgumentException("Rosto fora do centro. Enquadre o rosto dentro da marcação e tente novamente.")
    }

    val widthRatio = bounds.width().toFloat() / max(1, imageWidth).toFloat()
    val heightRatio = bounds.height().toFloat() / max(1, imageHeight).toFloat()
    if (widthRatio < 0.18f || heightRatio < 0.18f || widthRatio > 0.85f || heightRatio > 0.90f) {
      throw IllegalArgumentException("Enquadramento invalido. Posicione apenas o rosto dentro da marcação.")
    }

    val requiredLandmarks =
        listOf(
            FaceLandmark.LEFT_EYE,
            FaceLandmark.RIGHT_EYE,
            FaceLandmark.NOSE_BASE,
            FaceLandmark.MOUTH_LEFT,
            FaceLandmark.MOUTH_RIGHT
        )
    val detectedLandmarks = requiredLandmarks.count { face.getLandmark(it) != null }
    if (detectedLandmarks < requiredLandmarks.size) {
      throw IllegalArgumentException("Nenhum rosto valido foi detectado. Enquadre olhos, nariz e boca de frente para a camera.")
    }

    if (face.leftEyeOpenProbability == null || face.rightEyeOpenProbability == null) {
      throw IllegalArgumentException("Nao foi possivel validar os olhos. Olhe de frente para a camera e tente novamente.")
    }

    if (kotlin.math.abs(face.headEulerAngleY) > 35f || kotlin.math.abs(face.headEulerAngleZ) > 35f) {
      throw IllegalArgumentException("Rosto fora do angulo ideal. Olhe de frente para a camera e tente novamente.")
    }
  }

  private fun normalizeUri(uriString: String): Uri {
    val uri = Uri.parse(uriString)
    return if (uri.scheme.isNullOrBlank()) Uri.fromFile(java.io.File(uriString)) else uri
  }

  private fun loadModel(assetName: String): ByteBuffer {
    reactContext.assets.openFd(assetName).use { descriptor ->
      FileInputStream(descriptor.fileDescriptor).use { stream ->
        val channel = stream.channel
        return channel.map(FileChannel.MapMode.READ_ONLY, descriptor.startOffset, descriptor.declaredLength)
      }
    }
  }

  private fun decodeBase64Bitmap(value: String): Bitmap {
    val base64Value = if (value.contains(",")) value.substringAfter(",") else value
    val bytes = Base64.decode(base64Value, Base64.DEFAULT)
    return BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
        ?: throw IllegalArgumentException("Nao foi possivel abrir a biometria cadastrada.")
  }

  private fun loadUprightBitmap(uri: Uri): Bitmap {
    val raw =
        reactContext.contentResolver.openInputStream(uri)?.use { input ->
          BitmapFactory.decodeStream(input)
        } ?: throw IllegalArgumentException("Nao foi possivel abrir a imagem capturada.")

    val rotation = readExifRotation(uri)
    if (rotation == 0) return raw

    val matrix = Matrix()
    matrix.postRotate(rotation.toFloat())
    val rotated = Bitmap.createBitmap(raw, 0, 0, raw.width, raw.height, matrix, true)
    if (rotated != raw) raw.recycle()
    return rotated
  }

  private fun readExifRotation(uri: Uri): Int {
    return try {
      val orientation =
          reactContext.contentResolver.openInputStream(uri)?.use { input ->
            ExifInterface(input).getAttributeInt(
                ExifInterface.TAG_ORIENTATION,
                ExifInterface.ORIENTATION_NORMAL
            )
          } ?: ExifInterface.ORIENTATION_NORMAL

      when (orientation) {
        ExifInterface.ORIENTATION_ROTATE_90 -> 90
        ExifInterface.ORIENTATION_ROTATE_180 -> 180
        ExifInterface.ORIENTATION_ROTATE_270 -> 270
        else -> 0
      }
    } catch (_: Exception) {
      0
    }
  }

  private fun cropFace(bitmap: Bitmap, bounds: Rect): Bitmap {
    val paddingX = (bounds.width() * 0.22f).toInt()
    val paddingY = (bounds.height() * 0.28f).toInt()
    val left = max(0, bounds.left - paddingX)
    val top = max(0, bounds.top - paddingY)
    val right = min(bitmap.width, bounds.right + paddingX)
    val bottom = min(bitmap.height, bounds.bottom + paddingY)
    val width = right - left
    val height = bottom - top

    if (width < 40 || height < 40) {
      throw IllegalArgumentException("Rosto muito pequeno na captura. Aproxime o rosto e tente novamente.")
    }

    val cropped = Bitmap.createBitmap(bitmap, left, top, width, height)
    return Bitmap.createScaledBitmap(cropped, MODEL_INPUT_SIZE, MODEL_INPUT_SIZE, true)
  }

  private fun runEmbeddingModel(faceBitmap: Bitmap): FloatArray {
    val inputTensor = interpreter.getInputTensor(0)
    val input = ByteBuffer.allocateDirect(inputTensor.numBytes())
    input.order(ByteOrder.nativeOrder())

    val pixels = IntArray(MODEL_INPUT_SIZE * MODEL_INPUT_SIZE)
    faceBitmap.getPixels(pixels, 0, MODEL_INPUT_SIZE, 0, 0, MODEL_INPUT_SIZE, MODEL_INPUT_SIZE)

    for (index in pixels.indices) {
      putNormalizedRgb(input, pixels[index])
    }
    input.rewind()

    val outputShape = interpreter.getOutputTensor(0).shape()
    val outputSize = outputShape.drop(1).fold(1) { acc, value -> acc * value }
    val output = Array(1) { FloatArray(outputSize) }

    synchronized(interpreter) {
      interpreter.run(input, output)
    }

    return l2Normalize(output[0])
  }

  private fun putNormalizedRgb(input: ByteBuffer, pixel: Int) {
    val red = (pixel shr 16) and 0xFF
    val green = (pixel shr 8) and 0xFF
    val blue = pixel and 0xFF
    input.putFloat((red - 127.5f) / 128.0f)
    input.putFloat((green - 127.5f) / 128.0f)
    input.putFloat((blue - 127.5f) / 128.0f)
  }

  private fun l2Normalize(values: FloatArray): FloatArray {
    var sum = 0.0
    for (value in values) {
      sum += (value * value).toDouble()
    }

    val norm = kotlin.math.sqrt(sum).toFloat()
    if (norm <= 0f) return values
    return FloatArray(values.size) { index -> values[index] / norm }
  }

  private fun cosineSimilarity(first: FloatArray, second: FloatArray): Float {
    if (first.isEmpty() || first.size != second.size) return 0f

    var dot = 0f
    for (index in first.indices) {
      dot += first[index] * second[index]
    }

    return max(0f, min(1f, dot))
  }

  companion object {
    private const val MODEL_INPUT_SIZE = 112
  }
}
