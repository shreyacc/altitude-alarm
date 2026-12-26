package expo.modules.altitudealarm

import android.content.Context
import android.media.AudioManager
import android.os.Build
import android.os.SystemClock
import android.provider.Settings
import android.util.Log
import android.view.MotionEvent
import android.view.SoundEffectConstants
import android.view.View
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView
import kotlin.math.abs

/**
 * Wraps a wheel's scroll view and plays the picker tick sound each time a new row reaches the centre.
 *
 * It runs on the UI thread, inside the scroll update itself, so the tick lands in the same frame as
 * the movement no matter how busy JavaScript is. Ticks only play while the wheel is being touched or
 * is still moving from a touch, so programmatic jumps (loading saved values, re-centring) are silent.
 */
class WheelSoundView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  /** Row height in physical pixels (must match the JS layout exactly). */
  var rowHeightPx = 0
  /** Values per lap for looping wheels (a jump by whole laps is a silent re-centre), 0 otherwise. */
  var lapRows = 0

  private var scroller: View? = null
  private var lastRow = Int.MIN_VALUE
  private var lastY = 0
  private var lastScrollAt = 0L
  /** Smoothed scroll speed in px/s, to pick the slow or the fast tick like Samsung's pickers do. */
  private var speed = 0f
  private var touching = false
  private var armed = false
  private var lastMoveAt = 0L
  private var lastTickAt = 0L
  private var spinRows = 0
  private var spinTicks = 0

  private val debug by lazy { RingingActivity.isDebuggable(context) }

  /** Disarms once the wheel has been still for a moment after the finger lifted. */
  private val disarm = object : Runnable {
    override fun run() {
      if (touching) return
      val idle = SystemClock.uptimeMillis() - lastMoveAt
      if (idle < IDLE_MS) {
        postDelayed(this, IDLE_MS - idle)
        return
      }
      if (armed && debug && spinRows > 0) Log.d(TAG, "spin rows=$spinRows ticks=$spinTicks")
      armed = false
    }
  }

  override fun onViewAdded(child: View) {
    super.onViewAdded(child)
    if (scroller != null) return
    scroller = child
    lastY = child.scrollY
    lastRow = rowOf(lastY)
    child.setOnScrollChangeListener { _, _, y, _, _ -> onScrolled(y) }
  }

  override fun onViewRemoved(child: View) {
    super.onViewRemoved(child)
    if (child === scroller) {
      child.setOnScrollChangeListener(null)
      scroller = null
    }
  }

  override fun dispatchTouchEvent(ev: MotionEvent): Boolean {
    when (ev.actionMasked) {
      MotionEvent.ACTION_DOWN -> {
        removeCallbacks(disarm)
        touching = true
        if (!armed) {
          spinRows = 0
          spinTicks = 0
        }
        armed = true
        speed = 0f
        scroller?.let { lastRow = rowOf(it.scrollY) }
        WheelSound.prepare(context)
      }
      MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
        touching = false
        // Wait for the fling, the snap, or (after a tap) the animated scroll to the tapped row.
        lastMoveAt = SystemClock.uptimeMillis()
        removeCallbacks(disarm)
        postDelayed(disarm, IDLE_MS)
      }
    }
    return super.dispatchTouchEvent(ev)
  }

  override fun onDetachedFromWindow() {
    removeCallbacks(disarm)
    super.onDetachedFromWindow()
  }

  private fun rowOf(y: Int): Int = if (rowHeightPx > 0) Math.round(y.toFloat() / rowHeightPx) else 0

  private fun onScrolled(y: Int) {
    if (rowHeightPx <= 0) return
    val now = SystemClock.uptimeMillis()
    trackSpeed(y, now)
    val row = rowOf(y)
    if (armed) lastMoveAt = now
    if (row == lastRow) return
    val delta = row - lastRow
    lastRow = row
    if (!armed) return
    if (lapRows > 0 && delta % lapRows == 0) return // re-centre: same value, no tick
    spinRows++
    if (now - lastTickAt < MIN_GAP_MS) return
    lastTickAt = now
    val played = WheelSound.play(this, fast = speed > FAST_PX_PER_S)
    if (played) spinTicks++
    // Debug builds: wall-clock time of each tick, to compare with the audio service's own history.
    if (debug) Log.v(TAG, "tick at=${System.currentTimeMillis()} row=$row speed=${speed.toInt()} played=$played")
  }

  private fun trackSpeed(y: Int, now: Long) {
    val dy = y - lastY
    val dt = now - lastScrollAt
    lastY = y
    lastScrollAt = now
    // A whole-lap jump is a silent re-centre, not movement.
    if (lapRows > 0 && abs(dy) >= lapRows * rowHeightPx / 2) return
    speed = when {
      dt > 100 -> 0f // was still: starts slow
      dt > 0 -> speed * 0.5f + abs(dy) * 1000f / dt * 0.5f
      else -> speed
    }
  }

  companion object {
    private const val TAG = "AltitudeAlarm"
    private const val IDLE_MS = 300L
    /** At most one tick per frame, like Samsung's pickers. */
    private const val MIN_GAP_MS = 15L
    /** Above this speed Samsung's pickers switch to their fast tick. */
    private const val FAST_PX_PER_S = 1000f
  }
}

/**
 * The tick sound. On Samsung phones it's the system's own picker tick (the slow and fast sounds
 * Samsung's Clock wheels play), which follows the phone's "Touch sounds" setting and system volume.
 * Other phones get the standard touch click.
 */
object WheelSound {
  private const val TAG = "AltitudeAlarm"
  /** One UI's AudioManager.SOUND_TIME_PICKER_SLOW / _FAST, if the fields can't be read by name. */
  private const val SAMSUNG_SLOW_FALLBACK = 105
  private const val SAMSUNG_FAST_FALLBACK = 104

  private class Ids(val slow: Int, val fast: Int)

  private val samsung: Ids? by lazy {
    if (!Build.MANUFACTURER.equals("samsung", ignoreCase = true)) return@lazy null
    try {
      val c = AudioManager::class.java
      Ids(c.getField("SOUND_TIME_PICKER_SLOW").getInt(null), c.getField("SOUND_TIME_PICKER_FAST").getInt(null))
    } catch (t: Throwable) {
      Log.d(TAG, "Picker sound ids not readable ($t), using One UI defaults")
      Ids(SAMSUNG_SLOW_FALLBACK, SAMSUNG_FAST_FALLBACK)
    }
  }

  private var audio: AudioManager? = null
  private var assistant: Any? = null
  private var fastOpen: java.lang.reflect.Method? = null
  private var assistantTried = false

  /**
   * Called on touch-down. On Samsung, asks for the audio path to be kept open so the first tick isn't
   * delayed, as Samsung's own pickers do (the system turns it off again by itself).
   */
  fun prepare(context: Context) {
    if (samsung == null) return
    if (!assistantTried) {
      assistantTried = true
      try {
        val cls = Class.forName("com.samsung.android.media.SemSoundAssistantManager")
        assistant = cls.getConstructor(Context::class.java).newInstance(context.applicationContext)
        fastOpen = cls.getMethod("setFastAudioOpenMode", Boolean::class.javaPrimitiveType)
      } catch (t: Throwable) {
        Log.d(TAG, "Fast audio open mode unavailable: $t")
      }
    }
    try {
      fastOpen?.invoke(assistant, true)
    } catch (t: Throwable) {
      Log.d(TAG, "Fast audio open mode failed: $t")
      fastOpen = null
    }
  }

  /** Plays one tick, unless touch sounds are off in the phone's settings. Returns true if requested. */
  fun play(view: View, fast: Boolean): Boolean {
    val ids = samsung
    if (ids == null) {
      view.playSoundEffect(SoundEffectConstants.CLICK)
      return true
    }
    val ctx = view.context
    if (Settings.System.getInt(ctx.contentResolver, Settings.System.SOUND_EFFECTS_ENABLED, 1) == 0) return false
    val am = audio ?: ctx.getSystemService(AudioManager::class.java)?.also { audio = it } ?: return false
    am.playSoundEffect(if (fast) ids.fast else ids.slow)
    return true
  }
}
