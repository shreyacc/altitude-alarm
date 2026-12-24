package expo.modules.altitudealarm

import android.os.Handler
import android.os.Looper

/** In-memory live status shared between RingingService, RingingActivity and the JS module. */
object RingingState {
  data class Status(
    val active: Boolean = false,
    val sensorAvailable: Boolean = true,
    val baseCaptured: Boolean = false,
    val directionDown: Boolean = true,
    val progressMeters: Float = 0f,
    val requiredMeters: Float = 0f,
    /** Non-null while the user is at the target and the cooldown is counting down. */
    val cooldownLeftMs: Long? = null,
    /** Why ringing last ended: "target", "emergency" or null. */
    val lastStopReason: String? = null,
  )

  @Volatile
  var status: Status = Status()
    private set

  private val listeners = mutableSetOf<(Status) -> Unit>()
  private val main = Handler(Looper.getMainLooper())

  fun update(transform: (Status) -> Status) {
    status = transform(status)
    val snapshot = status
    main.post { listeners.toList().forEach { it(snapshot) } }
  }

  fun addListener(l: (Status) -> Unit) {
    main.post { listeners.add(l); l(status) }
  }

  fun removeListener(l: (Status) -> Unit) {
    main.post { listeners.remove(l) }
  }
}
