package expo.modules.altitudealarm

import android.content.Context
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId

/**
 * The wake-up streak: how many days in a row you got up for every alarm.
 *
 * A day counts when every alarm that rang that day was stopped by walking to the target floor.
 * An emergency stop breaks the streak. Days on which no alarm rang don't count either way, so an
 * alarm for weekdays only keeps its streak over the weekend.
 */
object Streaks {
  enum class Day { DONE, BROKEN, SKIPPED }

  data class Streak(
    val current: Int,
    val best: Int,
    /** How today went, or null if no alarm has rung today. */
    val today: Day?,
    /** Days on which an alarm rang. 0 means there is no history yet. */
    val daysWithAlarms: Int,
  )

  fun compute(
    wakes: List<AlarmStore.Wake>,
    zone: ZoneId = ZoneId.systemDefault(),
    today: LocalDate = LocalDate.now(zone),
  ): Streak {
    val days = wakes
      .groupBy { Instant.ofEpochMilli(it.startedAt).atZone(zone).toLocalDate() }
      .toSortedMap()
      .mapValues { (_, ws) ->
        when {
          ws.any { it.reason == AlarmStore.STOP_EMERGENCY } -> Day.BROKEN
          ws.any { it.reason == AlarmStore.STOP_TARGET } -> Day.DONE
          else -> Day.SKIPPED // only debug stops
        }
      }
    var run = 0
    var best = 0
    for (d in days.values) {
      when (d) {
        Day.DONE -> { run++; best = maxOf(best, run) }
        Day.BROKEN -> run = 0
        Day.SKIPPED -> {}
      }
    }
    return Streak(current = run, best = best, today = days[today], daysWithAlarms = days.size)
  }

  @Volatile private var cache: Triple<String?, LocalDate, Streak>? = null

  /** The streak from the stored history; recomputed only when the history or the date changed. */
  fun current(context: Context): Streak {
    val raw = AlarmStore(context).loadWakesRaw()
    val today = LocalDate.now()
    cache?.let { (r, d, s) -> if (r == raw && d == today) return s }
    return compute(AlarmStore.parseWakes(raw), today = today).also { cache = Triple(raw, today, it) }
  }
}
