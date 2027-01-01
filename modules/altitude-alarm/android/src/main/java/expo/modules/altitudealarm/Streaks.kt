package expo.modules.altitudealarm

import android.content.Context
import android.util.Log
import java.time.Instant
import java.time.LocalDate
import java.time.YearMonth
import java.time.ZoneId

/**
 * The wake-up streak: how many days in a row you got up for every alarm.
 *
 * A day counts when every alarm that rang that day was stopped by walking to the target floor.
 * An emergency stop breaks the streak, unless a streak freeze (Pro) covered that day: then the
 * day counts neither way. Days on which no alarm rang don't count either way, so an alarm for
 * weekdays only keeps its streak over the weekend.
 */
object Streaks {
  enum class Day { DONE, BROKEN, SKIPPED, FROZEN }

  /** Streak freezes Pro gives each calendar month. Unused ones don't carry over. */
  const val FREEZES_PER_MONTH = 2

  data class Streak(
    val current: Int,
    val best: Int,
    /** How today went, or null if no alarm has rung today. */
    val today: Day?,
    /** Days on which an alarm rang. 0 means there is no history yet. */
    val daysWithAlarms: Int,
    /** Streak freezes left this calendar month (whether or not the user has Pro). */
    val freezesLeft: Int,
  )

  private const val TAG = "AltitudeAlarm"

  fun compute(
    wakes: List<AlarmStore.Wake>,
    frozen: Set<LocalDate> = emptySet(),
    zone: ZoneId = ZoneId.systemDefault(),
    today: LocalDate = LocalDate.now(zone),
  ): Streak {
    val days = wakes
      .groupBy { dayOf(it.startedAt, zone) }
      .toSortedMap()
      .mapValues { (date, ws) ->
        when {
          ws.any { it.reason == AlarmStore.STOP_EMERGENCY } -> if (date in frozen) Day.FROZEN else Day.BROKEN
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
        Day.SKIPPED, Day.FROZEN -> {}
      }
    }
    return Streak(
      current = run,
      best = best,
      today = days[today],
      daysWithAlarms = days.size,
      freezesLeft = freezesLeft(frozen, YearMonth.from(today)),
    )
  }

  fun freezesLeft(frozen: Set<LocalDate>, month: YearMonth): Int =
    maxOf(0, FREEZES_PER_MONTH - frozen.count { YearMonth.from(it) == month })

  fun dayOf(epochMs: Long, zone: ZoneId = ZoneId.systemDefault()): LocalDate =
    Instant.ofEpochMilli(epochMs).atZone(zone).toLocalDate()

  /**
   * After a real alarm was emergency-stopped (and logged): covers its day with a streak freeze if
   * the user has Pro, has one left that month and has a streak to keep. One freeze covers every
   * emergency stop that day. Returns whether the day is covered.
   */
  fun freezeIfUseful(context: Context, alarmStartedAt: Long): Boolean {
    val store = AlarmStore(context)
    val day = dayOf(alarmStartedAt)
    val frozen = frozenDays(store)
    if (day in frozen) return true
    if (!store.proActive) return false
    if (freezesLeft(frozen, YearMonth.from(day)) == 0) return false
    // Nothing to keep: the streak was already 0 (or the only done alarm was earlier today).
    if (compute(store.loadWakes(), frozen + day, today = day).current == 0) return false
    store.frozenDays = store.frozenDays + day.toString()
    Log.i(TAG, "Streak freeze used for $day")
    return true
  }

  private fun frozenDays(store: AlarmStore): Set<LocalDate> = parseDays(store.frozenDays)

  private fun parseDays(raw: List<String>): Set<LocalDate> =
    raw.mapNotNull { runCatching { LocalDate.parse(it) }.getOrNull() }.toSet()

  @Volatile private var cache: Pair<List<Any?>, Streak>? = null

  /** The streak from the stored history; recomputed only when the history, freezes or date changed. */
  fun current(context: Context): Streak {
    val store = AlarmStore(context)
    val raw = store.loadWakesRaw()
    val frozenRaw = store.loadFrozenDaysRaw()
    val today = LocalDate.now()
    val key = listOf(raw, frozenRaw, today)
    cache?.let { (k, s) -> if (k == key) return s }
    return compute(AlarmStore.parseWakes(raw), frozenDays(store), today = today).also { cache = key to it }
  }
}
