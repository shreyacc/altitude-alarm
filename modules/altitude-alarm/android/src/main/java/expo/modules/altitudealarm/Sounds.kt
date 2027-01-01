package expo.modules.altitudealarm

import android.content.Context
import android.media.MediaPlayer
import android.net.Uri
import android.provider.OpenableColumns
import android.util.Log
import java.io.File
import java.util.UUID

/**
 * Alarm sounds the user picked (Pro). Each one is copied into device-protected storage, so it
 * plays even when the phone restarted overnight and rings before it's unlocked, and keeps working
 * if the original file is deleted. An alarm refers to its sound by file name.
 */
object Sounds {
  private const val TAG = "AltitudeAlarm"
  private const val DIR = "sounds"
  /** Longer than any alarm sound needs, small enough to copy quickly. */
  const val MAX_BYTES = 20L * 1024 * 1024

  class TooLargeException : Exception("That file is over 20 MB. Pick a shorter sound.")
  class UnplayableException : Exception("That file can't be played as a sound.")

  private fun dir(context: Context): File =
    File(context.createDeviceProtectedStorageContext().filesDir, DIR).apply { mkdirs() }

  /** The stored file for an alarm's sound, or null if there is none (then the default plays). */
  fun file(context: Context, id: String?): File? {
    if (id == null || !isValidId(id)) return null
    return File(dir(context), id).takeIf { it.isFile }
  }

  /** Ids are file names this object made: no paths. */
  fun isValidId(id: String) = id.matches(Regex("[A-Za-z0-9-]+(\\.[A-Za-z0-9]{1,5})?"))

  /** A name for the user to recognise: the file name without its extension ("Morning_Bell.ogg" → "Morning Bell"). */
  fun displayName(context: Context, uri: Uri): String? =
    context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
      if (!c.moveToFirst()) return@use null
      c.getString(0)?.substringBeforeLast('.')?.replace('_', ' ')?.trim()?.takeIf { it.isNotBlank() }
    }

  /**
   * Copies the sound at [uri] into storage and checks it plays. Returns its id. Slow for big
   * files: call off the main thread.
   */
  fun import(context: Context, uri: Uri): String {
    val type = context.contentResolver.getType(uri)
    val ext = when {
      type == null -> ""
      type.endsWith("ogg") -> ".ogg"
      type.endsWith("mpeg") || type.endsWith("mp3") -> ".mp3"
      type.endsWith("wav") || type.endsWith("x-wav") -> ".wav"
      type.endsWith("mp4") || type.endsWith("m4a") || type.endsWith("aac") -> ".m4a"
      type.endsWith("flac") -> ".flac"
      else -> ""
    }
    val id = UUID.randomUUID().toString() + ext
    val out = File(dir(context), id)
    try {
      val input = context.contentResolver.openInputStream(uri) ?: throw UnplayableException()
      input.use { src ->
        out.outputStream().use { dst ->
          val buf = ByteArray(64 * 1024)
          var total = 0L
          while (true) {
            val n = src.read(buf)
            if (n < 0) break
            total += n
            if (total > MAX_BYTES) throw TooLargeException()
            dst.write(buf, 0, n)
          }
        }
      }
      val ms = durationMs(out) ?: throw UnplayableException()
      Log.i(TAG, "Imported alarm sound $id (${out.length()} bytes, $ms ms)")
      return id
    } catch (e: Exception) {
      out.delete()
      throw e
    }
  }

  /** How long the file plays, or null if MediaPlayer can't play it. */
  fun durationMs(file: File): Int? {
    val mp = MediaPlayer()
    return try {
      mp.setDataSource(file.path)
      mp.prepare()
      mp.duration.takeIf { it > 0 }
    } catch (e: Exception) {
      Log.w(TAG, "Sound ${file.name} can't be played: ${e.message}")
      null
    } finally {
      mp.release()
    }
  }

  /** Deletes stored sounds no alarm (or the ringing one) uses any more. */
  fun cleanup(context: Context) {
    val store = AlarmStore(context)
    val keep = store.loadAlarms().mapNotNull { it.sound }.toSet() + listOfNotNull(store.loadRinging()?.sound)
    dir(context).listFiles()?.filter { it.name !in keep }?.forEach {
      Log.i(TAG, "Removing unused alarm sound ${it.name}")
      it.delete()
    }
  }
}
