package expo.modules.montewatch

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.PowerManager
import android.provider.Settings
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class MonteWatchModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("MonteWatch")

    /** Turn the watch on and run a check now. False when Android wouldn't start it (an alarm will). */
    Function("start") {
      Watch.setOn(context, true)
      val started = Watch.start(context)
      if (!started) Watch.rearm(context)
      started
    }

    /** Turn it off: no alarm, no service. */
    Function("stop") {
      Watch.setOn(context, false)
      Watch.cancel(context)
      context.stopService(Intent(context, WatchService::class.java))
    }

    /** When to wake next (epoch ms). Replaces the alarm already set. */
    Function("scheduleAt") { atMs: Double ->
      if (Watch.isOn(context)) Watch.schedule(context, atMs.toLong())
    }

    Function("setStatus") { text: String ->
      WatchService.setStatus(context, text)
    }

    /** Whether Android lets Monte run and use the network while the phone dozes. */
    Function("batteryExempt") {
      (context.getSystemService(Context.POWER_SERVICE) as PowerManager).isIgnoringBatteryOptimizations(context.packageName)
    }

    /** Android's own "let this app run in the background?" prompt. */
    Function("askBatteryExempt") {
      val ask = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:${context.packageName}"))
      try {
        (appContext.currentActivity ?: context).startActivity(ask.apply { if (appContext.currentActivity == null) addFlags(Intent.FLAG_ACTIVITY_NEW_TASK) })
        true
      } catch (e: Exception) {
        false
      }
    }
  }
}
