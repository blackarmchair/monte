package expo.modules.montewatch

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.PowerManager
import android.util.Log
import androidx.core.content.ContextCompat

/**
 * Monte's alerts with no server: the app wakes itself. An exact alarm (which Android delivers even
 * in Doze) starts WatchService, which runs the JS check; the JS sets the next alarm before it ends.
 * While a game with the user's players is live the service simply stays up and the JS loops.
 */
internal object Watch {
  const val TAG = "MonteWatch"
  const val ACTION_WAKE = "expo.modules.montewatch.WAKE"
  private const val PREFS = "monte-watch"
  private const val KEY_ON = "on"
  /** After a reboot or an update the alarm is gone: the first check comes this soon. */
  private const val REARM_MS = 60_000L

  private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
  fun isOn(context: Context) = prefs(context).getBoolean(KEY_ON, false)
  fun setOn(context: Context, on: Boolean) = prefs(context).edit().putBoolean(KEY_ON, on).apply()

  private fun wake(context: Context): PendingIntent =
    PendingIntent.getBroadcast(
      context,
      0,
      Intent(context, WatchReceiver::class.java).setAction(ACTION_WAKE),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )

  /** One alarm at a time: a new one replaces the last. */
  fun schedule(context: Context, atMs: Long) {
    val alarms = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
    val exact = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || alarms.canScheduleExactAlarms()
    try {
      if (exact) alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, atMs, wake(context))
      else alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, atMs, wake(context))
    } catch (e: SecurityException) {
      alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, atMs, wake(context))
    }
  }

  fun rearm(context: Context) = schedule(context, System.currentTimeMillis() + REARM_MS)

  fun cancel(context: Context) {
    (context.getSystemService(Context.ALARM_SERVICE) as AlarmManager).cancel(wake(context))
  }

  /** False when Android refused to start the service from the background; the next alarm tries again. */
  fun start(context: Context): Boolean =
    try {
      ContextCompat.startForegroundService(context, Intent(context, WatchService::class.java))
      true
    } catch (e: Exception) {
      Log.w(TAG, "couldn't start the watch: ${e.message}")
      false
    }
}

class WatchReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (!Watch.isOn(context)) return
    if (intent.action != Watch.ACTION_WAKE) return Watch.rearm(context)
    // Held until the service has the JS running (it takes its own then), or the phone can doze off in between.
    (context.getSystemService(Context.POWER_SERVICE) as PowerManager).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "monte:wake").acquire(30_000L)
    if (!Watch.start(context)) Watch.schedule(context, System.currentTimeMillis() + 5 * 60_000L)
  }
}
