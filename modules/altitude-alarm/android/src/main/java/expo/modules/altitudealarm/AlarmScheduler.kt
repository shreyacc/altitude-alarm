package expo.modules.altitudealarm

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import android.util.Log
import java.util.Calendar

/**
 * Only the earliest enabled alarm is registered with AlarmManager. When it fires, every alarm
 * that is due moves on to its next ring (a one-time alarm turns off) and the next earliest one is
 * registered.
 */
object AlarmScheduler {
  private const val TAG = "AltitudeAlarm"
  private const val REQUEST_CODE = 1001
  private const val MISSED_ALARM_GRACE_MS = 2 * 60 * 60 * 1000L
  /** An alarm set for the current minute rings this long after being set (Android clamps exact alarms to at least 5 s ahead). */
  private const val CURRENT_MINUTE_DELAY_MS = 5_000L
  /** AlarmManager may deliver a moment early or late; alarms this close to now count as due. */
  private const val DUE_TOLERANCE_MS = 2_000L

  fun canScheduleExact(context: Context): Boolean {
    val am = context.getSystemService(AlarmManager::class.java)
    return Build.VERSION.SDK_INT < Build.VERSION_CODES.S || am.canScheduleExactAlarms()
  }

  /**
   * The next time hour:minute falls on one of [days] (bit 0 = Sunday; 0 means any day, for an
   * alarm that rings once): today if it is still ahead, otherwise the next matching day.
   *
   * [includeCurrentMinute] is for the user setting an alarm: picking the minute it is right now
   * means "now", so it rings straight away. Moving an alarm on after it rang must leave it off,
   * or an alarm would ring twice in its own minute.
   */
  fun nextOccurrence(
    hour: Int,
    minute: Int,
    days: Int,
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
    if (includeCurrentMinute && now >= today && now < today + 60_000L && ringsOn(days, cal)) {
      return now + CURRENT_MINUTE_DELAY_MS
    }
    if (today <= now) cal.add(Calendar.DAY_OF_YEAR, 1)
    repeat(7) {
      if (ringsOn(days, cal)) return cal.timeInMillis
      cal.add(Calendar.DAY_OF_YEAR, 1)
    }
    return cal.timeInMillis // not reached: any non-empty day mask matches within a week
  }

  private fun ringsOn(days: Int, cal: Calendar): Boolean =
    days == 0 || (days shr (cal.get(Calendar.DAY_OF_WEEK) - Calendar.SUNDAY)) and 1 == 1

  /** Saves a new or edited alarm. An enabled alarm gets its next ring time. Returns what was saved. */
  @Synchronized
  fun save(context: Context, alarm: AlarmStore.Alarm): AlarmStore.Alarm {
    val saved = if (alarm.enabled) {
      if (!canScheduleExact(context)) throw IllegalStateException("Exact alarm permission is not granted")
      alarm.copy(nextTriggerAt = nextOccurrence(alarm.hour, alarm.minute, alarm.days, includeCurrentMinute = true))
    } else {
      alarm.copy(nextTriggerAt = 0L)
    }
    AlarmStore(context).upsertAlarm(saved)
    reschedule(context)
    return saved
  }

  @Synchronized
  fun delete(context: Context, id: String) {
    AlarmStore(context).deleteAlarm(id)
    reschedule(context)
  }

  /** Registers the earliest enabled alarm with AlarmManager, or cancels when none is on. */
  @Synchronized
  fun reschedule(context: Context) {
    val next = AlarmStore(context).loadAlarms()
      .filter { it.enabled && it.nextTriggerAt > 0 }
      .minByOrNull { it.nextTriggerAt }
    val am = context.getSystemService(AlarmManager::class.java)
    if (next == null) {
      am.cancel(fireIntent(context))
      return
    }
    if (!canScheduleExact(context)) {
      Log.w(TAG, "Exact alarm permission missing; alarm not registered")
      return
    }
    // setAlarmClock: exact, fires in Doze, and shows the alarm icon in the status bar.
    am.setAlarmClock(AlarmManager.AlarmClockInfo(next.nextTriggerAt, showIntent(context)), fireIntent(context))
  }

  /**
   * AlarmManager fired. Moves every due alarm on to its next ring and registers the next one.
   * Returns the alarm to ring, or null if nothing was due.
   */
  @Synchronized
  fun onFired(context: Context): AlarmStore.Alarm? {
    val store = AlarmStore(context)
    val now = System.currentTimeMillis()
    val all = store.loadAlarms()
    val due = all.filter { it.enabled && it.nextTriggerAt in 1..(now + DUE_TOLERANCE_MS) }
    if (due.isNotEmpty()) store.saveAlarms(all.map { if (it in due) advance(it, now) else it })
    reschedule(context)
    return due.maxByOrNull { it.nextTriggerAt }
  }

  /**
   * After a reboot, an app update or a clock change: AlarmManager forgets alarms on reboot, and
   * the wall-clock time of each alarm has to be worked out again. Returns an alarm that was
   * missed in the last couple of hours (it should ring now), or null.
   */
  @Synchronized
  fun restore(context: Context): AlarmStore.Alarm? {
    val store = AlarmStore(context)
    val now = System.currentTimeMillis()
    var missed: AlarmStore.Alarm? = null
    val updated = store.loadAlarms().map { a ->
      when {
        !a.enabled -> a
        a.nextTriggerAt in 1..now -> {
          if (now - a.nextTriggerAt <= MISSED_ALARM_GRACE_MS && a.nextTriggerAt > (missed?.nextTriggerAt ?: 0L)) {
            missed = a
          }
          advance(a, now)
        }
        else -> a.copy(nextTriggerAt = nextOccurrence(a.hour, a.minute, a.days, now))
      }
    }
    store.saveAlarms(updated)
    reschedule(context)
    return missed
  }

  /** The alarm after it rang (or was missed): its next ring, or off for a one-time alarm. */
  private fun advance(a: AlarmStore.Alarm, now: Long): AlarmStore.Alarm =
    if (a.repeats) {
      a.copy(nextTriggerAt = nextOccurrence(a.hour, a.minute, a.days, maxOf(now, a.nextTriggerAt)))
    } else {
      a.copy(enabled = false, nextTriggerAt = 0L)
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
