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

class AltitudeAlarmModule : Module() {

  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("AltitudeAlarm")

    Function("hasBarometer") {
      context.getSystemService(SensorManager::class.java).getDefaultSensor(Sensor.TYPE_PRESSURE) != null
    }

    /**
     * Schedules the alarm. floorDiffMeters = target altitude - start altitude. Returns trigger time
     * (ms). A time later today rings today; the current minute rings right away.
     */
    AsyncFunction("scheduleAlarm") { hour: Int, minute: Int, floorDiffMeters: Double, cooldownSeconds: Int, repeatDaily: Boolean ->
      AlarmScheduler.schedule(
        context,
        AlarmStore.Alarm(hour, minute, floorDiffMeters.toFloat(), cooldownSeconds, repeatDaily, 0L),
        includeCurrentMinute = true,
      ).toDouble()
    }

    /** When an alarm set at nowMs for hour:minute would first ring (same rule as scheduleAlarm). */
    Function("previewTrigger") { hour: Int, minute: Int, nowMs: Double ->
      AlarmScheduler.nextOccurrence(hour, minute, nowMs.toLong(), includeCurrentMinute = true).toDouble()
    }

    AsyncFunction("cancelAlarm") {
      AlarmScheduler.cancel(context)
    }

    Function("getAlarm") {
      val a = AlarmStore(context).loadAlarm() ?: return@Function null
      mapOf(
        "hour" to a.hour,
        "minute" to a.minute,
        "floorDiffMeters" to a.floorDiffMeters.toDouble(),
        "cooldownSeconds" to a.cooldownSeconds,
        "repeatDaily" to a.repeatDaily,
        "nextTriggerAt" to a.nextTriggerAt.toDouble(),
      )
    }

    /** Start ringing right now without touching the scheduled alarm. */
    AsyncFunction("startTestRing") { floorDiffMeters: Double, cooldownSeconds: Int ->
      RingingService.start(context, floorDiffMeters.toFloat(), cooldownSeconds, isTest = true)
    }

    Function("getRingingStatus") {
      val s = RingingState.status
      val persisted = AlarmStore(context).loadRinging() != null
      mapOf(
        "active" to (s.active || persisted),
        "progressMeters" to s.progressMeters.toDouble(),
        "requiredMeters" to s.requiredMeters.toDouble(),
        "cooldownLeftMs" to s.cooldownLeftMs?.toDouble(),
        "lastStopReason" to s.lastStopReason,
      )
    }

    /** Debug builds only: stop ringing immediately. */
    Function("debugStopRinging") {
      if (!RingingActivity.isDebuggable(context)) throw IllegalStateException("Only available in debug builds")
      RingingService.emergencyStop(context, reason = "debug")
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
}
