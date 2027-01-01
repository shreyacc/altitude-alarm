package expo.modules.altitudealarm

import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.hardware.Sensor
import android.hardware.SensorManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import java.util.UUID

class AltitudeAlarmModule : Module() {

  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("AltitudeAlarm")

    Function("hasBarometer") {
      context.getSystemService(SensorManager::class.java).getDefaultSensor(Sensor.TYPE_PRESSURE) != null
    }

    /** Every alarm, oldest first. */
    Function("getAlarms") {
      AlarmStore(context).loadAlarms().map { it.toMap() }
    }

    /**
     * Adds an alarm (no id) or replaces the one with that id, and registers the next ring.
     * floorDiffMeters = target altitude - start altitude. A time later today rings today; the
     * current minute rings right away. Returns the alarm as saved.
     */
    AsyncFunction("saveAlarm") { input: AlarmInput ->
      require(input.hour in 0..23 && input.minute in 0..59) { "Invalid time ${input.hour}:${input.minute}" }
      require(input.days in 0..AlarmStore.ALL_DAYS) { "Invalid days ${input.days}" }
      require(input.cooldownSeconds in 0..3600) { "Invalid cooldown ${input.cooldownSeconds}" }
      require(input.floorDiffMeters.isFinite() && input.floorDiffMeters != 0.0) { "Invalid altitude difference" }
      val existing = input.id?.let { AlarmStore(context).findAlarm(it) }
      AlarmScheduler.save(
        context,
        AlarmStore.Alarm(
          id = existing?.id ?: UUID.randomUUID().toString(),
          hour = input.hour,
          minute = input.minute,
          days = input.days,
          floorDiffMeters = input.floorDiffMeters.toFloat(),
          cooldownSeconds = input.cooldownSeconds,
          enabled = input.enabled,
          nextTriggerAt = 0L,
          extra = input.extra,
          createdAt = existing?.createdAt ?: System.currentTimeMillis(),
        ),
      ).toMap()
    }

    /** Turns an alarm on (from its next time) or off. Returns it, or null if it no longer exists. */
    AsyncFunction("setAlarmEnabled") { id: String, enabled: Boolean ->
      val a = AlarmStore(context).findAlarm(id) ?: return@AsyncFunction null
      AlarmScheduler.save(context, a.copy(enabled = enabled)).toMap()
    }

    AsyncFunction("deleteAlarm") { id: String ->
      AlarmScheduler.delete(context, id)
    }

    /** When an alarm saved at nowMs would first ring (the same rule as saveAlarm). */
    Function("previewTrigger") { hour: Int, minute: Int, days: Int, nowMs: Double ->
      AlarmScheduler.nextOccurrence(hour, minute, days, nowMs.toLong(), includeCurrentMinute = true).toDouble()
    }

    /** The wake-up streak (cheap: recomputed only when the history changes). */
    Function("getStreak") {
      val s = Streaks.current(context)
      mapOf(
        "current" to s.current,
        "best" to s.best,
        "today" to s.today?.name?.lowercase(),
        "daysWithAlarms" to s.daysWithAlarms,
        "freezesLeft" to s.freezesLeft,
        "freezesPerMonth" to Streaks.FREEZES_PER_MONTH,
      )
    }

    /** The app tells native code whether the user has Pro (streak freezes, Pro quote packs). */
    Function("setProActive") { active: Boolean ->
      val store = AlarmStore(context)
      if (store.proActive != active) store.proActive = active
    }

    /** Every logged wake-up, oldest first. */
    Function("getWakeLog") {
      AlarmStore(context).loadWakes().map {
        mapOf(
          "alarmId" to it.alarmId,
          "startedAt" to it.startedAt.toDouble(),
          "stoppedAt" to it.stoppedAt.toDouble(),
          "reason" to it.reason,
          "cooldownSeconds" to it.cooldownSeconds,
        )
      }
    }

    // ---- Morning quotes ----

    Function("getQuotePacks") {
      Quotes.packs(context).map {
        mapOf("id" to it.id, "name" to it.name, "description" to it.description, "pro" to it.pro, "quotes" to it.quotes)
      }
    }

    Function("getEnabledQuotePacks") {
      Quotes.enabledPackIds(context)
    }

    /** The packs to show quotes from; unknown ids are dropped, and an empty list turns quotes off. */
    Function("setEnabledQuotePacks") { ids: List<String> ->
      Quotes.setEnabledPackIds(context, ids)
    }

    /** Start ringing right now without touching the alarms. */
    AsyncFunction("startTestRing") { floorDiffMeters: Double, cooldownSeconds: Int ->
      RingingService.start(context, floorDiffMeters.toFloat(), cooldownSeconds, isTest = true)
    }

    Function("getRingingStatus") {
      val s = RingingState.status
      val persisted = AlarmStore(context).loadRinging()
      mapOf(
        "active" to (s.active || persisted != null),
        "alarmId" to persisted?.alarmId,
        "isTest" to (persisted?.isTest ?: false),
        "progressMeters" to s.progressMeters.toDouble(),
        "requiredMeters" to s.requiredMeters.toDouble(),
        "cooldownLeftMs" to s.cooldownLeftMs?.toDouble(),
        "lastStopReason" to s.lastStopReason,
      )
    }

    /** Debug builds only: stop ringing immediately. */
    Function("debugStopRinging") {
      if (!RingingActivity.isDebuggable(context)) throw IllegalStateException("Only available in debug builds")
      RingingService.emergencyStop(context, reason = AlarmStore.STOP_DEBUG)
    }

    Function("openRingingScreen") {
      context.startActivity(RingingActivity.intent(context))
    }

    // ---- Permission checks ----

    Function("getPermissionStatus") {
      val nm = context.getSystemService(NotificationManager::class.java)
      mapOf(
        "notifications" to nm.areNotificationsEnabled(),
        "exactAlarms" to AlarmScheduler.canScheduleExact(context),
        "fullScreen" to (Build.VERSION.SDK_INT < 34 || nm.canUseFullScreenIntent()),
      )
    }

    Function("openFullScreenIntentSettings") {
      if (Build.VERSION.SDK_INT >= 34) {
        openSettings(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, withPackageUri = true)
      }
    }

    Function("openExactAlarmSettings") {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        openSettings(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, withPackageUri = true)
      }
    }

    Function("openNotificationSettings") {
      val i = Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
        .putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      context.startActivity(i)
    }

    // Wraps a wheel's scroll view and plays a tick sound natively as rows pass the centre.
    View(WheelSoundView::class) {
      Prop("rowHeightPx") { view: WheelSoundView, px: Int -> view.rowHeightPx = px }
      Prop("lapRows") { view: WheelSoundView, rows: Int -> view.lapRows = rows }
    }
  }

  private fun openSettings(action: String, withPackageUri: Boolean) {
    val i = Intent(action).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    if (withPackageUri) i.data = Uri.parse("package:${context.packageName}")
    context.startActivity(i)
  }

  private fun AlarmStore.Alarm.toMap() = mapOf(
    "id" to id,
    "hour" to hour,
    "minute" to minute,
    "days" to days,
    "floorDiffMeters" to floorDiffMeters.toDouble(),
    "cooldownSeconds" to cooldownSeconds,
    "enabled" to enabled,
    "nextTriggerAt" to nextTriggerAt.toDouble(),
    "extra" to extra,
    "createdAt" to createdAt.toDouble(),
  )
}

/** An alarm as the app sends it to saveAlarm. */
class AlarmInput : Record {
  /** Missing for a new alarm. */
  @Field val id: String? = null
  @Field val hour: Int = 7
  @Field val minute: Int = 0
  /** Bit 0 = Sunday … bit 6 = Saturday; 0 rings once. */
  @Field val days: Int = 0
  @Field val floorDiffMeters: Double = 0.0
  @Field val cooldownSeconds: Int = 8
  @Field val enabled: Boolean = true
  /** JSON the app keeps with the alarm. */
  @Field val extra: String = ""
}
