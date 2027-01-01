package expo.modules.altitudealarm

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** Fired by AlarmManager at the earliest alarm's time. */
class AlarmReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val alarm = AlarmScheduler.onFired(context) ?: return
    ring(context, alarm)
  }

  companion object {
    /**
     * Rings [alarm] unless a real alarm is already ringing: that one still has to be walked off,
     * and it stops both. A test ring gives way to the real alarm.
     */
    fun ring(context: Context, alarm: AlarmStore.Alarm) {
      val current = AlarmStore(context).loadRinging()
      if (current != null && !current.isTest) return
      // The alarm's own sound and rising volume are Pro; without it the phone's alarm sound plays.
      val pro = AlarmStore(context).proActive
      RingingService.start(
        context,
        alarm.floorDiffMeters,
        alarm.cooldownSeconds,
        isTest = false,
        alarmId = alarm.id,
        sound = if (pro) alarm.sound else null,
        rampSeconds = if (pro) alarm.rampSeconds else 0,
      )
    }
  }
}

/**
 * After a reboot, an app update or a clock change. If an alarm was ringing when the phone went
 * off, ring again straight away. Then register the next alarm again (AlarmManager forgets alarms
 * on reboot) and ring one that was missed while the phone was off.
 */
class BootReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (AlarmStore(context).loadRinging() != null) RingingService.resume(context)
    val missed = AlarmScheduler.restore(context) ?: return
    AlarmReceiver.ring(context, missed)
  }
}
