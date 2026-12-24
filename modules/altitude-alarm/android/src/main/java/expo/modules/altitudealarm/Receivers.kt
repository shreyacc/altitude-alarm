package expo.modules.altitudealarm

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** Fired by AlarmManager at the scheduled time. */
class AlarmReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val alarm = AlarmStore(context).loadAlarm() ?: return
    RingingService.start(context, alarm.floorDiffMeters, alarm.cooldownSeconds, isTest = false)
  }
}

/**
 * After a reboot: if the alarm was ringing when the phone went off, ring again immediately.
 * Otherwise re-register the scheduled alarm (AlarmManager forgets alarms on reboot).
 */
class BootReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val store = AlarmStore(context)
    if (store.loadRinging() != null) {
      RingingService.resume(context)
    } else {
      AlarmScheduler.restore(context)
    }
  }
}
