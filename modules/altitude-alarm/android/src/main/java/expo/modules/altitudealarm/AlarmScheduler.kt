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

  fun canScheduleExact(context: Context): Boolean {
    val am = context.getSystemService(AlarmManager::class.java)
    return Build.VERSION.SDK_INT < Build.VERSION_CODES.S || am.canScheduleExactAlarms()
  }

  /** Next time hour:minute occurs, strictly in the future. */
  fun nextOccurrence(hour: Int, minute: Int, now: Long = System.currentTimeMillis()): Long {
    val cal = Calendar.getInstance().apply {
      timeInMillis = now
      set(Calendar.HOUR_OF_DAY, hour)
      set(Calendar.MINUTE, minute)
      set(Calendar.SECOND, 0)
      set(Calendar.MILLISECOND, 0)
    }
    if (cal.timeInMillis <= now) cal.add(Calendar.DAY_OF_YEAR, 1)
    return cal.timeInMillis
  }

  /** Schedules (or re-schedules) the stored alarm. Returns the trigger time. */
  fun schedule(context: Context, alarm: AlarmStore.Alarm): Long {
    if (!canScheduleExact(context)) {
      throw IllegalStateException("Exact alarm permission is not granted")
    }
    val triggerAt = nextOccurrence(alarm.hour, alarm.minute)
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
