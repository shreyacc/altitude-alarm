package expo.modules.altitudealarm

import android.content.Context
import android.graphics.Color

/**
 * Looks for the ringing screen. Alarm red is free; the rest come with Pro. Every text colour
 * has at least 4.5:1 contrast on both ends of its background (the accent, used only for large
 * bold text, at least 4.2:1).
 */
object Themes {
  data class Theme(
    val id: String,
    val name: String,
    val pro: Boolean,
    /** Background, top to bottom. */
    val top: String,
    val bottom: String,
    val text: String,
    /** The "Moved 1.2 m of 2.4 m" line. */
    val detail: String,
    /** Progress bar and the "Stay here" countdown. */
    val accent: String,
    val button: String,
    val buttonText: String,
  ) {
    fun color(hex: String) = Color.parseColor(hex)
  }

  const val DEFAULT = "alarm-red"

  val ALL = listOf(
    Theme(DEFAULT, "Alarm red", false, "#B71C1C", "#B71C1C", "#FFFFFF", "#FFFFFF", "#FFF59D", "#FFFFFF", "#B71C1C"),
    Theme("sunrise", "Sunrise", true, "#C2410C", "#9D174D", "#FFFFFF", "#FFFFFF", "#FDE68A", "#FFFFFF", "#9D174D"),
    Theme("night", "Night", true, "#0B1320", "#1B263B", "#E8EAED", "#AAB4C3", "#FFB703", "#2B3A55", "#E8EAED"),
    Theme("forest", "Forest", true, "#14532D", "#166534", "#FFFFFF", "#FFFFFF", "#BBF7D0", "#FFFFFF", "#14532D"),
    Theme("ocean", "Ocean", true, "#0C4A6E", "#075985", "#FFFFFF", "#FFFFFF", "#7DD3FC", "#FFFFFF", "#0C4A6E"),
  )

  fun byId(id: String?): Theme? = ALL.firstOrNull { it.id == id }

  /** The theme the user chose (kept without Pro, so it comes back with Pro). */
  fun chosenId(context: Context): String = byId(AlarmStore(context).ringTheme)?.id ?: DEFAULT

  /** What the ringing screen uses: the chosen theme, or Alarm red if it needs Pro and Pro is off. */
  fun current(context: Context): Theme {
    val t = byId(chosenId(context)) ?: ALL.first()
    return if (t.pro && !AlarmStore(context).proActive) ALL.first() else t
  }
}
