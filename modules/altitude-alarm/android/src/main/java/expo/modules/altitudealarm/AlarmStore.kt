package expo.modules.altitudealarm

import android.content.Context
import android.content.SharedPreferences
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

/**
 * Persists the alarms and the "currently ringing" state.
 * Uses device-protected storage so it can be read right after a reboot,
 * before the user unlocks the phone (LOCKED_BOOT_COMPLETED).
 */
class AlarmStore(context: Context) {
  private val prefs: SharedPreferences =
    context.createDeviceProtectedStorageContext()
      .getSharedPreferences("altitude_alarm", Context.MODE_PRIVATE)

  data class Alarm(
    val id: String,
    val hour: Int,
    val minute: Int,
    /** Weekdays it rings on: bit 0 = Sunday … bit 6 = Saturday. 0 = rings once. */
    val days: Int,
    /** Signed metres: target altitude minus start altitude. Negative means "go down". */
    val floorDiffMeters: Float,
    val cooldownSeconds: Int,
    val enabled: Boolean,
    /** When it rings next (ms since epoch); 0 when it's off. */
    val nextTriggerAt: Long,
    /** JSON the app keeps with the alarm, such as the recorded altitudes. Not read natively. */
    val extra: String,
    val createdAt: Long,
    /** A sound the user picked ([Sounds] id), or null for the phone's alarm sound. Pro. */
    val sound: String? = null,
    /** What the user calls that sound. */
    val soundName: String? = null,
    /** Seconds over which the volume rises to full; 0 starts at full. Pro. */
    val rampSeconds: Int = 0,
  ) {
    val repeats: Boolean get() = days != 0
  }

  data class Ringing(
    val floorDiffMeters: Float,
    val cooldownSeconds: Int,
    val isTest: Boolean,
    /** Pressure (hPa) recorded when ringing started; null until the first readings arrive. */
    val basePressure: Float?,
    val startedAt: Long,
    /** The alarm that is ringing; null for a test ring. */
    val alarmId: String?,
    /** [Sounds] id, or null for the phone's alarm sound. */
    val sound: String? = null,
    val rampSeconds: Int = 0,
  )

  // ---- Alarms ----

  fun loadAlarms(): List<Alarm> {
    val raw = prefs.getString(KEY_ALARMS, null) ?: return migrateSingleAlarm()
    return try {
      val arr = JSONArray(raw)
      (0 until arr.length()).map { fromJson(arr.getJSONObject(it)) }
    } catch (e: Exception) {
      Log.w(TAG, "Stored alarms unreadable", e)
      emptyList()
    }
  }

  fun findAlarm(id: String): Alarm? = loadAlarms().firstOrNull { it.id == id }

  /** Synchronous, like the ringing state: a reboot right after a change must see it. */
  fun saveAlarms(alarms: List<Alarm>) {
    val arr = JSONArray()
    alarms.sortedBy { it.createdAt }.forEach { arr.put(toJson(it)) }
    prefs.edit().putString(KEY_ALARMS, arr.toString()).commit()
  }

  fun upsertAlarm(alarm: Alarm) = saveAlarms(loadAlarms().filter { it.id != alarm.id } + alarm)

  fun deleteAlarm(id: String) = saveAlarms(loadAlarms().filter { it.id != id })

  /** Version 1 stored a single alarm in separate keys. Turn it into the first alarm of the list. */
  private fun migrateSingleAlarm(): List<Alarm> {
    val list = if (prefs.getBoolean("alarm_enabled", false)) {
      listOf(
        Alarm(
          id = UUID.randomUUID().toString(),
          hour = prefs.getInt("alarm_hour", 7),
          minute = prefs.getInt("alarm_minute", 0),
          days = if (prefs.getBoolean("alarm_repeat", false)) ALL_DAYS else 0,
          floorDiffMeters = prefs.getFloat("alarm_diff", -3f),
          cooldownSeconds = prefs.getInt("alarm_cooldown", 8),
          enabled = true,
          nextTriggerAt = prefs.getLong("alarm_next", 0L),
          extra = "",
          createdAt = System.currentTimeMillis(),
        )
      )
    } else {
      emptyList()
    }
    saveAlarms(list)
    prefs.edit()
      .remove("alarm_enabled").remove("alarm_hour").remove("alarm_minute").remove("alarm_diff")
      .remove("alarm_cooldown").remove("alarm_repeat").remove("alarm_next")
      .apply()
    return list
  }

  private fun toJson(a: Alarm) = JSONObject()
    .put("id", a.id)
    .put("hour", a.hour)
    .put("minute", a.minute)
    .put("days", a.days)
    .put("diff", a.floorDiffMeters.toDouble())
    .put("cooldown", a.cooldownSeconds)
    .put("enabled", a.enabled)
    .put("next", a.nextTriggerAt)
    .put("extra", a.extra)
    .put("created", a.createdAt)
    .put("sound", a.sound ?: JSONObject.NULL)
    .put("soundName", a.soundName ?: JSONObject.NULL)
    .put("ramp", a.rampSeconds)

  private fun fromJson(o: JSONObject) = Alarm(
    id = o.getString("id"),
    hour = o.getInt("hour"),
    minute = o.getInt("minute"),
    days = o.optInt("days", 0),
    floorDiffMeters = o.getDouble("diff").toFloat(),
    cooldownSeconds = o.optInt("cooldown", 8),
    enabled = o.optBoolean("enabled", true),
    nextTriggerAt = o.optLong("next", 0L),
    extra = o.optString("extra", ""),
    createdAt = o.optLong("created", 0L),
    sound = if (o.isNull("sound")) null else o.getString("sound"),
    soundName = if (o.isNull("soundName")) null else o.getString("soundName"),
    rampSeconds = o.optInt("ramp", 0),
  )

  // ---- Ringing state ----

  fun saveRinging(r: Ringing) {
    val e = prefs.edit()
      .putBoolean("ring_active", true)
      .putFloat("ring_diff", r.floorDiffMeters)
      .putInt("ring_cooldown", r.cooldownSeconds)
      .putBoolean("ring_test", r.isTest)
      .putLong("ring_started", r.startedAt)
    if (r.basePressure != null) e.putFloat("ring_base", r.basePressure) else e.remove("ring_base")
    if (r.alarmId != null) e.putString("ring_alarm", r.alarmId) else e.remove("ring_alarm")
    if (r.sound != null) e.putString("ring_sound", r.sound) else e.remove("ring_sound")
    e.putInt("ring_ramp", r.rampSeconds)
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
      alarmId = prefs.getString("ring_alarm", null),
      sound = prefs.getString("ring_sound", null),
      rampSeconds = prefs.getInt("ring_ramp", 0),
    )
  }

  fun setBasePressure(p: Float) {
    prefs.edit().putFloat("ring_base", p).commit()
  }

  fun clearRinging() {
    prefs.edit().putBoolean("ring_active", false).remove("ring_base").remove("ring_alarm").remove("ring_sound").commit()
  }

  // ---- Wake-up history: one entry per real alarm that rang (test rings aren't logged) ----

  data class Wake(
    /** The alarm that rang; null if it was deleted or rang before alarms had ids. */
    val alarmId: String?,
    val startedAt: Long,
    val stoppedAt: Long,
    /** How it stopped: [STOP_TARGET], [STOP_EMERGENCY] or [STOP_DEBUG]. */
    val reason: String,
    /** The alarm's cooldown, so the time to reach the floor can be told apart; null in early entries. */
    val cooldownSeconds: Int? = null,
  )

  /** The stored history as kept by SharedPreferences (cheap to compare for changes). */
  fun loadWakesRaw(): String? = prefs.getString(KEY_WAKES, null)

  fun loadWakes(): List<Wake> = parseWakes(loadWakesRaw())

  fun appendWake(w: Wake) {
    val arr = JSONArray()
    (loadWakes() + w).takeLast(MAX_WAKES).forEach {
      arr.put(
        JSONObject()
          .put("alarm", it.alarmId ?: JSONObject.NULL)
          .put("start", it.startedAt)
          .put("stop", it.stoppedAt)
          .put("reason", it.reason)
          .put("cooldown", it.cooldownSeconds ?: JSONObject.NULL)
      )
    }
    prefs.edit().putString(KEY_WAKES, arr.toString()).commit()
  }

  // ---- Morning quotes ----

  /** The quote packs switched on; null until the user changes them (then the free pack is on). */
  var quotePacks: List<String>?
    get() = prefs.getString(KEY_QUOTE_PACKS, null)?.let { jsonStrings(it) }
    set(v) {
      prefs.edit().apply { if (v == null) remove(KEY_QUOTE_PACKS) else putString(KEY_QUOTE_PACKS, JSONArray(v).toString()) }.apply()
    }

  /** Recently shown quotes ("pack:index"), so the same line doesn't come back too soon. */
  var recentQuotes: List<String>
    get() = prefs.getString(KEY_RECENT_QUOTES, null)?.let { jsonStrings(it) } ?: emptyList()
    set(v) {
      prefs.edit().putString(KEY_RECENT_QUOTES, JSONArray(v).toString()).apply()
    }

  // ---- Pro and streak freezes ----

  /**
   * Whether the user has Pro, as the app last knew it. Native code can't ask Google Play, so the
   * app sets this whenever it learns the answer; until then (and if Pro ends while the app stays
   * closed) the last answer stands.
   */
  var proActive: Boolean
    get() = prefs.getBoolean(KEY_PRO_ACTIVE, false)
    set(v) {
      prefs.edit().putBoolean(KEY_PRO_ACTIVE, v).commit()
    }

  /** Days (ISO dates, yyyy-mm-dd) a streak freeze covered, oldest first. */
  var frozenDays: List<String>
    get() = prefs.getString(KEY_FROZEN_DAYS, null)?.let { jsonStrings(it) } ?: emptyList()
    set(v) {
      prefs.edit().putString(KEY_FROZEN_DAYS, JSONArray(v.takeLast(MAX_FROZEN_DAYS)).toString()).commit()
    }

  fun loadFrozenDaysRaw(): String? = prefs.getString(KEY_FROZEN_DAYS, null)

  /** The ringing screen's look ([Themes] id); null until the user picks one. */
  var ringTheme: String?
    get() = prefs.getString(KEY_RING_THEME, null)
    set(v) {
      prefs.edit().putString(KEY_RING_THEME, v).apply()
    }

  private fun jsonStrings(raw: String): List<String> = try {
    val arr = JSONArray(raw)
    (0 until arr.length()).map { arr.getString(it) }
  } catch (e: Exception) {
    emptyList()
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

  companion object {
    private const val TAG = "AltitudeAlarm"
    private const val KEY_ALARMS = "alarms_v2"
    private const val KEY_WAKES = "wakes_v1"
    private const val KEY_QUOTE_PACKS = "quote_packs"
    private const val KEY_RECENT_QUOTES = "quote_recent"
    private const val KEY_PRO_ACTIVE = "pro_active"
    private const val KEY_FROZEN_DAYS = "frozen_days"
    private const val KEY_RING_THEME = "ring_theme"
    /** Years of freezes at two a month. */
    private const val MAX_FROZEN_DAYS = 120
    /** About two years of daily alarms. */
    private const val MAX_WAKES = 1000
    /** Every day of the week, in the [Alarm.days] bit mask. */
    const val ALL_DAYS = 0x7F

    const val STOP_TARGET = "target"
    const val STOP_EMERGENCY = "emergency"
    /** Debug builds' instant stop button. */
    const val STOP_DEBUG = "debug"

    fun parseWakes(raw: String?): List<Wake> {
      if (raw == null) return emptyList()
      return try {
        val arr = JSONArray(raw)
        (0 until arr.length()).map { i ->
          val o = arr.getJSONObject(i)
          Wake(
            alarmId = if (o.isNull("alarm")) null else o.getString("alarm"),
            startedAt = o.getLong("start"),
            stoppedAt = o.getLong("stop"),
            reason = o.getString("reason"),
            cooldownSeconds = if (o.has("cooldown") && !o.isNull("cooldown")) o.getInt("cooldown") else null,
          )
        }
      } catch (e: Exception) {
        Log.w(TAG, "Wake-up history unreadable", e)
        emptyList()
      }
    }
  }
}
