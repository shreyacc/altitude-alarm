package expo.modules.altitudealarm

import android.content.Context
import android.util.Log
import org.json.JSONObject

/**
 * Morning quotes, shown when an alarm is walked off. The packs ship in
 * assets/altitude_alarm_quotes.json (readable before the phone is first unlocked, like the rest
 * of the APK). Which packs are on is stored natively; the app keeps Pro packs off without Pro.
 */
object Quotes {
  data class Pack(val id: String, val name: String, val description: String, val pro: Boolean, val quotes: List<String>)

  const val FREE_PACK = "good-morning"
  private const val ASSET = "altitude_alarm_quotes.json"
  private const val TAG = "AltitudeAlarm"

  @Volatile private var cached: List<Pack>? = null

  fun packs(context: Context): List<Pack> = cached ?: load(context).also { cached = it }

  private fun load(context: Context): List<Pack> = try {
    val json = context.assets.open(ASSET).bufferedReader().use { it.readText() }
    val arr = JSONObject(json).getJSONArray("packs")
    (0 until arr.length()).map { i ->
      val o = arr.getJSONObject(i)
      val q = o.getJSONArray("quotes")
      Pack(
        id = o.getString("id"),
        name = o.getString("name"),
        description = o.getString("description"),
        pro = o.getBoolean("pro"),
        quotes = (0 until q.length()).map { q.getString(it) },
      )
    }
  } catch (e: Exception) {
    Log.w(TAG, "Quotes unavailable", e)
    emptyList()
  }

  fun enabledPackIds(context: Context): List<String> = AlarmStore(context).quotePacks ?: listOf(FREE_PACK)

  /** Unknown ids are dropped. An empty list turns quotes off. */
  fun setEnabledPackIds(context: Context, ids: List<String>) {
    val known = packs(context).map { it.id }.toSet()
    AlarmStore(context).quotePacks = ids.filter { it in known }.distinct()
  }

  /**
   * A quote from the packs that are on, avoiding the ones shown recently; null when quotes are off.
   * Remembers it as shown.
   */
  fun pick(context: Context): String? {
    val enabled = enabledPackIds(context).toSet()
    val pool = packs(context)
      .filter { it.id in enabled }
      .flatMap { p -> p.quotes.mapIndexed { i, text -> "${p.id}:$i" to text } }
    if (pool.isEmpty()) return null
    val store = AlarmStore(context)
    val recent = store.recentQuotes.toSet()
    val (key, text) = pool.filter { it.first !in recent }.ifEmpty { pool }.random()
    // Remember up to three quarters of the pool: enough to avoid repeats, while leaving a choice.
    store.recentQuotes = (store.recentQuotes + key).takeLast(maxOf(1, pool.size * 3 / 4))
    return text
  }
}
