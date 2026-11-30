package com.together

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import org.json.JSONObject

/**
 * Foreground service that keeps running while the user is paired and monitoring
 * is on. It:
 *   - reports location to /location so the backend can evaluate the 15 m geofence,
 *   - sends a /heartbeat on a timer so the backend can detect data/airplane/power off,
 *   - watches for GPS being switched off and reports it as a tamper event.
 * Being a foreground service with a persistent notification lets it survive the
 * RN app being closed, subject to OS battery policy.
 */
class LocationService : Service() {
  private val handler = Handler(Looper.getMainLooper())
  private var lastLocation: Location? = null
  private lateinit var lm: LocationManager

  private val locationListener = object : LocationListener {
    override fun onLocationChanged(location: Location) { lastLocation = location }
    @Deprecated("deprecated") override fun onStatusChanged(p: String?, s: Int, e: android.os.Bundle?) {}
    override fun onProviderEnabled(provider: String) {}
    override fun onProviderDisabled(provider: String) {}
  }

  // Detects the user turning off location services entirely.
  private val providerReceiver = object : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
      val on = isLocationOn()
      val body = JSONObject().put("deviceId", Prefs.deviceId(context) ?: return)
      Thread {
        Net.post(context, "/tamper", body.put("kind", if (on) "location_on" else "location_off"))
      }.start()
    }
  }

  private val heartbeatRunnable = object : Runnable {
    override fun run() {
      report()
      handler.postDelayed(this, 60_000) // every minute
    }
  }

  override fun onCreate() {
    super.onCreate()
    lm = getSystemService(Context.LOCATION_SERVICE) as LocationManager
    startForeground(NOTIF_ID, buildNotification())
    try {
      registerReceiver(providerReceiver, IntentFilter(LocationManager.PROVIDERS_CHANGED_ACTION))
    } catch (_: Exception) {}
    requestUpdates()
    handler.post(heartbeatRunnable)
  }

  private fun isLocationOn(): Boolean = try {
    lm.isProviderEnabled(LocationManager.GPS_PROVIDER) || lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER)
  } catch (e: Exception) { false }

  private fun requestUpdates() {
    val hasFine = checkSelfPermission(android.Manifest.permission.ACCESS_FINE_LOCATION) ==
      android.content.pm.PackageManager.PERMISSION_GRANTED
    val hasCoarse = checkSelfPermission(android.Manifest.permission.ACCESS_COARSE_LOCATION) ==
      android.content.pm.PackageManager.PERMISSION_GRANTED
    if (!hasFine && !hasCoarse) return
    try {
      if (lm.isProviderEnabled(LocationManager.GPS_PROVIDER))
        lm.requestLocationUpdates(LocationManager.GPS_PROVIDER, 30_000L, 5f, locationListener, Looper.getMainLooper())
      if (lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER))
        lm.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, 30_000L, 5f, locationListener, Looper.getMainLooper())
      lm.getLastKnownLocation(LocationManager.GPS_PROVIDER)?.let { lastLocation = it }
        ?: lm.getLastKnownLocation(LocationManager.NETWORK_PROVIDER)?.let { lastLocation = it }
    } catch (e: SecurityException) {}
  }

  private fun report() {
    val ctx = applicationContext
    val deviceId = Prefs.deviceId(ctx) ?: return
    val loc = lastLocation
    Thread {
      if (loc != null) {
        Net.post(ctx, "/location", JSONObject()
          .put("deviceId", deviceId).put("lat", loc.latitude).put("lng", loc.longitude)
          .put("accuracy", loc.accuracy.toDouble()))
      }
      Net.post(ctx, "/heartbeat", JSONObject().put("deviceId", deviceId))
    }.start()
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    requestUpdates()
    return START_STICKY // OS restarts the service if it is killed
  }

  override fun onDestroy() {
    try { lm.removeUpdates(locationListener) } catch (_: Exception) {}
    try { unregisterReceiver(providerReceiver) } catch (_: Exception) {}
    handler.removeCallbacks(heartbeatRunnable)
    super.onDestroy()
  }

  override fun onBind(intent: Intent?): IBinder? = null

  private fun buildNotification(): Notification {
    val mgr = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      mgr.createNotificationChannel(
        NotificationChannel(CHANNEL, "Together protection", NotificationManager.IMPORTANCE_LOW)
          .apply { description = "Keeps shared limits and location sharing active." })
    }
    val pi = PendingIntent.getActivity(
      this, 0, packageManager.getLaunchIntentForPackage(packageName),
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O)
      Notification.Builder(this, CHANNEL) else @Suppress("DEPRECATION") Notification.Builder(this)
    return builder
      .setContentTitle("Together is active")
      .setContentText("Sharing location & keeping shared limits on.")
      .setSmallIcon(android.R.drawable.ic_menu_mylocation)
      .setOngoing(true)
      .setContentIntent(pi)
      .build()
  }

  companion object {
    private const val CHANNEL = "together_protection"
    private const val NOTIF_ID = 7701

    fun start(ctx: Context) {
      val i = Intent(ctx, LocationService::class.java)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) ctx.startForegroundService(i) else ctx.startService(i)
    }
    fun stop(ctx: Context) {
      ctx.stopService(Intent(ctx, LocationService::class.java))
    }
  }
}
