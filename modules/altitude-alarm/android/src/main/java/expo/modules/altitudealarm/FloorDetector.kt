package expo.modules.altitudealarm

import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.SystemClock
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.sign

/**
 * Watches the barometer and decides when the user has reached the target floor.
 *
 * Works on altitude *relative to where the phone was when ringing started*, so weather
 * (which shifts absolute pressure by several hPa a day) doesn't matter over a few minutes.
 *
 * - floorDiffMeters: target minus start, from the two recorded floors (negative = go down).
 * - The target counts as reached at 80% of that distance (barometer noise, phone in hand vs pocket).
 * - The reading must stay at the target for cooldownMs; dropping back restarts the cooldown.
 */
class FloorDetector(
  context: Context,
  floorDiffMeters: Float,
  private val cooldownMs: Long,
  private var basePressure: Float?,
  private val onBaseCaptured: (Float) -> Unit,
  private val onUpdate: (progressMeters: Float, requiredMeters: Float, cooldownLeftMs: Long?) -> Unit,
  private val onReached: () -> Unit,
) : SensorEventListener {

  private val sensorManager = context.getSystemService(SensorManager::class.java)
  private val sensor: Sensor? = sensorManager.getDefaultSensor(Sensor.TYPE_PRESSURE)

  private val direction = if (floorDiffMeters == 0f) -1f else sign(floorDiffMeters)
  val requiredMeters: Float = max(MIN_REQUIRED_METERS, abs(floorDiffMeters) * TOLERANCE)

  private var smoothed: Float? = null
  private val baseSamples = ArrayList<Float>()
  private var reachedSince: Long? = null
  private var done = false

  val isAvailable: Boolean get() = sensor != null
  val directionDown: Boolean get() = direction < 0

  fun start() {
    val s = sensor ?: return
    sensorManager.registerListener(this, s, SAMPLING_PERIOD_US)
  }

  fun stop() {
    sensorManager.unregisterListener(this)
  }

  override fun onSensorChanged(event: SensorEvent) {
    if (done) return
    val p = event.values[0]
    val prev = smoothed
    val s = if (prev == null) p else prev + SMOOTHING * (p - prev)
    smoothed = s

    val base = basePressure
    if (base == null) {
      // Average the first couple of seconds as the starting point.
      baseSamples.add(p)
      if (baseSamples.size >= BASE_SAMPLE_COUNT) {
        val avg = baseSamples.average().toFloat()
        basePressure = avg
        smoothed = avg
        onBaseCaptured(avg)
      }
      onUpdate(0f, requiredMeters, null)
      return
    }

    val altNow = SensorManager.getAltitude(SensorManager.PRESSURE_STANDARD_ATMOSPHERE, s)
    val altBase = SensorManager.getAltitude(SensorManager.PRESSURE_STANDARD_ATMOSPHERE, base)
    val progress = (altNow - altBase) * direction // metres moved in the right direction

    val now = SystemClock.elapsedRealtime()
    if (progress >= requiredMeters) {
      val since = reachedSince ?: now.also { reachedSince = it }
      val left = cooldownMs - (now - since)
      if (left <= 0) {
        done = true
        onUpdate(progress, requiredMeters, 0)
        onReached()
        return
      }
      onUpdate(progress, requiredMeters, left)
    } else {
      reachedSince = null
      onUpdate(progress, requiredMeters, null)
    }
  }

  override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit

  companion object {
    private const val SAMPLING_PERIOD_US = 200_000 // 5 Hz
    private const val SMOOTHING = 0.25f
    private const val BASE_SAMPLE_COUNT = 10
    private const val TOLERANCE = 0.8f
    private const val MIN_REQUIRED_METERS = 1.0f
  }
}
