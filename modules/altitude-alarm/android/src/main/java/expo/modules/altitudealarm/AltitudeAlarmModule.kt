package expo.modules.altitudealarm

import android.app.Activity
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.hardware.Sensor
import android.hardware.SensorManager
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.util.Log
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import java.util.UUID

class AltitudeAlarmModule : Module() {

  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  /** The sound picker that is open, waiting for its result. */
  private var pendingSoundPick: Promise? = null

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
      require(input.rampSeconds in 0..300) { "Invalid ramp ${input.rampSeconds}" }
      require(input.sound == null || Sounds.isValidId(input.sound)) { "Invalid sound" }
      val existing = input.id?.let { AlarmStore(context).findAlarm(it) }
      val saved = AlarmScheduler.save(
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
          sound = input.sound,
          soundName = if (input.sound == null) null else input.soundName,
          rampSeconds = input.rampSeconds,
        ),
      )
      Sounds.cleanup(context)
      saved.toMap()
    }

    /** Turns an alarm on (from its next time) or off. Returns it, or null if it no longer exists. */
    AsyncFunction("setAlarmEnabled") { id: String, enabled: Boolean ->
      val a = AlarmStore(context).findAlarm(id) ?: return@AsyncFunction null
      AlarmScheduler.save(context, a.copy(enabled = enabled)).toMap()
    }

    AsyncFunction("deleteAlarm") { id: String ->
      AlarmScheduler.delete(context, id)
      Sounds.cleanup(context)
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

    // ---- Ringing screen themes (all but the default need Pro) ----

    Function("getRingingThemes") {
      Themes.ALL.map {
        mapOf(
          "id" to it.id,
          "name" to it.name,
          "pro" to it.pro,
          "top" to it.top,
          "bottom" to it.bottom,
          "text" to it.text,
          "detail" to it.detail,
          "accent" to it.accent,
          "button" to it.button,
          "buttonText" to it.buttonText,
        )
      }
    }

    /** The theme the user chose (the ringing screen uses the default instead while Pro is off). */
    Function("getRingingTheme") {
      Themes.chosenId(context)
    }

    Function("setRingingTheme") { id: String ->
      require(Themes.byId(id) != null) { "Unknown theme $id" }
      AlarmStore(context).ringTheme = id
    }

    /** Shows the ringing screen in that theme, with sample progress; nothing rings. */
    Function("previewRingingTheme") { id: String ->
      require(Themes.byId(id) != null) { "Unknown theme $id" }
      context.startActivity(RingingActivity.previewIntent(context, id))
    }

    /** Start ringing right now without touching the alarms. The sound and ramp need Pro. */
    AsyncFunction("startTestRing") { floorDiffMeters: Double, cooldownSeconds: Int, sound: String?, rampSeconds: Int? ->
      val pro = AlarmStore(context).proActive
      RingingService.start(
        context,
        floorDiffMeters.toFloat(),
        cooldownSeconds,
        isTest = true,
        sound = if (pro) sound?.takeIf { Sounds.isValidId(it) } else null,
        rampSeconds = if (pro) (rampSeconds ?: 0).coerceIn(0, 300) else 0,
      )
    }

    // ---- Alarm sounds (Pro) ----
    // Each picker resolves with { sound, name }: sound null means the phone's alarm sound. It
    // resolves with null when the user backs out without choosing.

    /** Android's own alarm sound picker. */
    AsyncFunction("pickSystemSound") { promise: Promise ->
      val activity = appContext.currentActivity ?: throw Exceptions.MissingActivity()
      val intent = Intent(RingtoneManager.ACTION_RINGTONE_PICKER)
        .putExtra(RingtoneManager.EXTRA_RINGTONE_TYPE, RingtoneManager.TYPE_ALARM)
        .putExtra(RingtoneManager.EXTRA_RINGTONE_SHOW_DEFAULT, true)
        .putExtra(RingtoneManager.EXTRA_RINGTONE_SHOW_SILENT, false)
        .putExtra(RingtoneManager.EXTRA_RINGTONE_TITLE, "Alarm sound")
      startPick(activity, intent, REQUEST_SYSTEM_SOUND, promise)
    }.runOnQueue(Queues.MAIN)

    /** Any audio file, through Android's file picker. */
    AsyncFunction("pickSoundFile") { promise: Promise ->
      val activity = appContext.currentActivity ?: throw Exceptions.MissingActivity()
      val intent = Intent(Intent.ACTION_OPEN_DOCUMENT)
        .addCategory(Intent.CATEGORY_OPENABLE)
        .setType("audio/*")
      startPick(activity, intent, REQUEST_SOUND_FILE, promise)
    }.runOnQueue(Queues.MAIN)

    OnActivityResult { _, payload ->
      if (payload.requestCode != REQUEST_SYSTEM_SOUND && payload.requestCode != REQUEST_SOUND_FILE) return@OnActivityResult
      val promise = pendingSoundPick ?: return@OnActivityResult
      pendingSoundPick = null
      if (payload.resultCode != Activity.RESULT_OK) {
        promise.resolve(null)
        return@OnActivityResult
      }
      val uri: Uri? = if (payload.requestCode == REQUEST_SYSTEM_SOUND) {
        @Suppress("DEPRECATION")
        payload.data?.getParcelableExtra(RingtoneManager.EXTRA_RINGTONE_PICKED_URI)
      } else {
        payload.data?.data
      }
      val ctx = context
      if (uri == null || uri == Settings.System.DEFAULT_ALARM_ALERT_URI) {
        promise.resolve(mapOf("sound" to null, "name" to null))
        return@OnActivityResult
      }
      val name = if (payload.requestCode == REQUEST_SYSTEM_SOUND) {
        RingtoneManager.getRingtone(ctx, uri)?.getTitle(ctx)
      } else {
        Sounds.displayName(ctx, uri)
      }
      // Copying can take a moment for a long file: not on the main thread.
      Thread {
        try {
          val id = Sounds.import(ctx, uri)
          promise.resolve(mapOf("sound" to id, "name" to (name ?: "Chosen sound")))
        } catch (e: Exception) {
          Log.w("AltitudeAlarm", "Could not import sound $uri", e)
          promise.reject(CodedException("ERR_SOUND", e.message ?: "That sound can't be used.", e))
        }
      }.start()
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

  private fun startPick(activity: Activity, intent: Intent, requestCode: Int, promise: Promise) {
    pendingSoundPick?.resolve(null)
    pendingSoundPick = promise
    try {
      activity.startActivityForResult(intent, requestCode)
    } catch (e: Exception) {
      pendingSoundPick = null
      promise.reject(CodedException("ERR_SOUND_PICKER", "No sound picker on this phone.", e))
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
    "sound" to sound,
    "soundName" to soundName,
    "rampSeconds" to rampSeconds,
  )

  private companion object {
    const val REQUEST_SYSTEM_SOUND = 7301
    const val REQUEST_SOUND_FILE = 7302
  }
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
  /** A sound from pickSystemSound/pickSoundFile; null for the phone's alarm sound. */
  @Field val sound: String? = null
  @Field val soundName: String? = null
  /** Seconds for the volume to rise to full; 0 starts at full. */
  @Field val rampSeconds: Int = 0
}
