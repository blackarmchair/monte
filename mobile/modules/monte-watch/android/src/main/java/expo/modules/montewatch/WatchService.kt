package expo.modules.montewatch

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import com.facebook.react.HeadlessJsTaskService
import com.facebook.react.bridge.Arguments
import com.facebook.react.jstasks.HeadlessJsTaskConfig

/**
 * Runs the JS task "MonteWatch" with no screen, in the foreground so Android lets it keep going
 * through a game. The task ends when no game of the user's is live, and the service with it.
 */
class WatchService : HeadlessJsTaskService() {
  private var running = false

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    // Within five seconds of startForegroundService, whatever happens next.
    try {
      ServiceCompat.startForeground(
        this,
        NOTIFICATION_ID,
        notification(this, status),
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE else 0
      )
    } catch (e: Exception) {
      Log.w(Watch.TAG, "couldn't go to the foreground: ${e.message}")
      if (!running) stopSelf()
      return START_NOT_STICKY
    }
    if (!running) {
      running = true
      // No timeout: the task decides when it's done. Allowed with the app open, where it shares the app's JS.
      startTask(HeadlessJsTaskConfig("MonteWatch", Arguments.createMap(), 0, true))
    }
    // Killed mid-game, Android starts it again and the loop picks up.
    return START_STICKY
  }

  override fun onHeadlessJsTaskFinish(taskId: Int) {
    running = false
    super.onHeadlessJsTaskFinish(taskId)
  }

  override fun onDestroy() {
    running = false
    status = DEFAULT_STATUS
    super.onDestroy()
  }

  companion object {
    private const val CHANNEL = "watch"
    private const val NOTIFICATION_ID = 7301
    private const val DEFAULT_STATUS = "Checking for alerts"
    @Volatile private var status = DEFAULT_STATUS

    /** What the permanent notification says, e.g. "Watching DAL at SEA". */
    fun setStatus(context: Context, text: String) {
      if (text == status) return
      status = text
      val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      // Only while the service shows one: posting it otherwise would leave a notification nothing removes.
      if (manager.activeNotifications.any { it.id == NOTIFICATION_ID }) manager.notify(NOTIFICATION_ID, notification(context, text))
    }

    private fun notification(context: Context, text: String): Notification {
      val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        // Low: no sound, no peek. It's there because Android requires it, not to say anything.
        manager.createNotificationChannel(NotificationChannel(CHANNEL, "Watching games", NotificationManager.IMPORTANCE_LOW).apply { setShowBadge(false) })
      }
      val open = context.packageManager.getLaunchIntentForPackage(context.packageName)?.let {
        PendingIntent.getActivity(context, 0, it, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
      }
      return NotificationCompat.Builder(context, CHANNEL)
        .setSmallIcon(R.drawable.ic_monte_watch)
        .setContentTitle("Monte")
        .setContentText(text)
        .setOngoing(true)
        .setOnlyAlertOnce(true)
        .setPriority(NotificationCompat.PRIORITY_LOW)
        .setContentIntent(open)
        .build()
    }
  }
}
