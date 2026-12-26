package expo.modules.altitudealarm

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import java.util.Calendar

object AlarmScheduler {
  private const val REQUEST_CODE = 1001
  private const val MISSED_ALARM_GRACE_MS = 2 * 60 * 60 * 1000L
  /** An alarm set for the current minute rings this long after being set (Android clamps exact alarms to at least 5 s ahead). */
  private const val CURRENT_MINUTE_DELAY_MS = 5_000L

  fun canScheduleExact(context: Context): Boolean {
    val am = context.getSystemService(AlarmManager::class.java)
    return Build.VERSION.SDK_INT < Build.VERSION_CODES.S || am.canScheduleExactAlarms()
  }

  /**
   * Next time hour:minute occurs: today if it is still ahead, otherwise tomorrow.
   *
   * [includeCurrentMinute] is for the user setting an alarm: picking the minute it is right now
   * means "today", so it rings straight away rather than tomorrow. Rescheduling after a ring must
   * leave it off, or an alarm that stops within its own minute would ring again.
   */
  fun nextOccurrence(
    hour: Int,
    minute: Int,
    now: Long = System.currentTimeMillis(),
    includeCurrentMinute: Boolean = false,
  ): Long {
    val cal = Calendar.getInstance().apply {
      timeInMillis = now
      set(Calendar.HOUR_OF_DAY, hour)
      set(Calendar.MINUTE, minute)
      set(Calendar.SECOND, 0)
      set(Calendar.MILLISECOND, 0)
    }
    val today = cal.timeInMillis
    if (today > now) return today
    if (includeCurrentMinute && now < today + 60_000L) return now + CURRENT_MINUTE_DELAY_MS
    cal.add(Calendar.DAY_OF_YEAR, 1)
    return cal.timeInMillis
  }

  /** Schedules (or re-schedules) the stored alarm. Returns the trigger time. */
  fun schedule(context: Context, alarm: AlarmStore.Alarm, includeCurrentMinute: Boolean = false): Long {
    if (!canScheduleExact(context)) {
      throw IllegalStateException("Exact alarm permission is not granted")
    }
    val triggerAt = nextOccurrence(alarm.hour, alarm.minute, includeCurrentMinute = includeCurrentMinute)
    val am = context.getSystemService(AlarmManager::class.java)
    // setAlarmClock: exact, fires in Doze, and shows the alarm icon in the status bar.
    am.setAlarmClock(AlarmManager.AlarmClockInfo(triggerAt, showIntent(context)), fireIntent(context))
    AlarmStore(context).saveAlarm(alarm.copy(nextTriggerAt = triggerAt))
    return triggerAt
  }

  fun cancel(context: Context) {
    context.getSystemService(AlarmManager::class.java).cancel(fireIntent(context))
    AlarmStore(context).clearAlarm()
  }

  /** Called after boot / time change: alarms set with AlarmManager do not survive a reboot. */
  fun restore(context: Context) {
    val alarm = AlarmStore(context).loadAlarm() ?: return
    if (!canScheduleExact(context)) return
    val now = System.currentTimeMillis()
    if (alarm.nextTriggerAt in 1..now) {
      if (now - alarm.nextTriggerAt <= MISSED_ALARM_GRACE_MS) {
        // Missed it while the phone was off: ring now.
        RingingService.start(context, alarm.floorDiffMeters, alarm.cooldownSeconds, isTest = false)
        return
      }
      if (!alarm.repeatDaily) {
        AlarmStore(context).clearAlarm()
        return
      }
    }
    schedule(context, alarm)
  }

  private fun fireIntent(context: Context): PendingIntent =
    PendingIntent.getBroadcast(
      context, REQUEST_CODE,
      Intent(context, AlarmReceiver::class.java),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

  private fun showIntent(context: Context): PendingIntent {
    val launch = context.packageManager.getLaunchIntentForPackage(context.packageName)
      ?: Intent()
    return PendingIntent.getActivity(
      context, REQUEST_CODE + 1, launch,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
  }
}
