package expo.modules.altitudealarm

import android.content.Context
import android.content.SharedPreferences

/**
 * Persists the alarm settings and the "currently ringing" state.
 * Uses device-protected storage so it can be read right after a reboot,
 * before the user unlocks the phone (LOCKED_BOOT_COMPLETED).
 */
class AlarmStore(context: Context) {
  private val prefs: SharedPreferences =
    context.createDeviceProtectedStorageContext()
      .getSharedPreferences("altitude_alarm", Context.MODE_PRIVATE)

  data class Alarm(
    val hour: Int,
    val minute: Int,
    /** Signed metres: target altitude minus start altitude. Negative means "go down". */
    val floorDiffMeters: Float,
    val cooldownSeconds: Int,
    val repeatDaily: Boolean,
    val nextTriggerAt: Long,
  )

  data class Ringing(
    val floorDiffMeters: Float,
    val cooldownSeconds: Int,
    val isTest: Boolean,
    /** Pressure (hPa) recorded when ringing started; null until the first readings arrive. */
    val basePressure: Float?,
    val startedAt: Long,
  )

  // ---- Scheduled alarm ----

  fun saveAlarm(alarm: Alarm) {
    prefs.edit()
      .putBoolean("alarm_enabled", true)
      .putInt("alarm_hour", alarm.hour)
      .putInt("alarm_minute", alarm.minute)
      .putFloat("alarm_diff", alarm.floorDiffMeters)
      .putInt("alarm_cooldown", alarm.cooldownSeconds)
      .putBoolean("alarm_repeat", alarm.repeatDaily)
      .putLong("alarm_next", alarm.nextTriggerAt)
      .apply()
  }

  fun loadAlarm(): Alarm? {
    if (!prefs.getBoolean("alarm_enabled", false)) return null
    return Alarm(
      hour = prefs.getInt("alarm_hour", 7),
      minute = prefs.getInt("alarm_minute", 0),
      floorDiffMeters = prefs.getFloat("alarm_diff", -3f),
      cooldownSeconds = prefs.getInt("alarm_cooldown", 8),
      repeatDaily = prefs.getBoolean("alarm_repeat", false),
      nextTriggerAt = prefs.getLong("alarm_next", 0L),
    )
  }

  fun clearAlarm() {
    prefs.edit().putBoolean("alarm_enabled", false).apply()
  }

  // ---- Ringing state ----

  fun saveRinging(r: Ringing) {
    val e = prefs.edit()
      .putBoolean("ring_active", true)
      .putFloat("ring_diff", r.floorDiffMeters)
      .putInt("ring_cooldown", r.cooldownSeconds)
      .putBoolean("ring_test", r.isTest)
      .putLong("ring_started", r.startedAt)
    if (r.basePressure != null) e.putFloat("ring_base", r.basePressure) else e.remove("ring_base")
    e.commit() // synchronous: must survive an immediate power-off
  }

  fun loadRinging(): Ringing? {
    if (!prefs.getBoolean("ring_active", false)) return null
    return Ringing(
      floorDiffMeters = prefs.getFloat("ring_diff", -3f),
      cooldownSeconds = prefs.getInt("ring_cooldown", 8),
      isTest = prefs.getBoolean("ring_test", false),
      basePressure = if (prefs.contains("ring_base")) prefs.getFloat("ring_base", 0f) else null,
      startedAt = prefs.getLong("ring_started", 0L),
    )
  }

  fun setBasePressure(p: Float) {
    prefs.edit().putFloat("ring_base", p).commit()
  }

  fun clearRinging() {
    prefs.edit().putBoolean("ring_active", false).remove("ring_base").commit()
  }

  // ---- Volume to restore after ringing ----

  fun saveOriginalVolume(v: Int) {
    if (!prefs.contains("orig_volume")) prefs.edit().putInt("orig_volume", v).apply()
  }

  fun takeOriginalVolume(): Int? {
    if (!prefs.contains("orig_volume")) return null
    val v = prefs.getInt("orig_volume", 0)
    prefs.edit().remove("orig_volume").apply()
    return v
  }
}
