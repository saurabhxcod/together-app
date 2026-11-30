package com.together

import android.app.AppOpsManager
import android.app.admin.DevicePolicyManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Process
import android.provider.Settings
import com.facebook.react.bridge.*
import java.util.Calendar

/**
 * The single bridge between React Native and all native capabilities:
 * secure storage, usage stats, the blocked-app set, permission checks and
 * deep-links into system settings, the protection service, and device admin.
 */
class TogetherModule(private val ctx: ReactApplicationContext) : ReactContextBaseJavaModule(ctx) {
  override fun getName() = "TogetherNative"

  private fun prefs() = Prefs.get(ctx)

  // ---- secure storage (used by JS for the auth token, server url, etc.) ----
  @ReactMethod fun setItem(key: String, value: String?, promise: Promise) {
    prefs().edit().apply { if (value == null) remove(key) else putString(key, value) }.apply()
    promise.resolve(true)
  }
  @ReactMethod fun getItem(key: String, promise: Promise) {
    promise.resolve(prefs().getString(key, null))
  }
  @ReactMethod fun setMonitoring(enabled: Boolean, promise: Promise) {
    prefs().edit().putBoolean("monitoring", enabled).apply()
    if (enabled) LocationService.start(ctx) else LocationService.stop(ctx)
    promise.resolve(true)
  }

  // ---- blocked package set (written after each usage sync) ----
  @ReactMethod fun setBlockedPackages(arr: ReadableArray, promise: Promise) {
    val set = HashSet<String>()
    for (i in 0 until arr.size()) arr.getString(i)?.let { set.add(it) }
    Prefs.setBlockedPackages(ctx, set)
    promise.resolve(true)
  }

  // ---- installed apps ----
  @ReactMethod fun getInstalledApps(promise: Promise) {
    val pm = ctx.packageManager
    val launch = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
    val result = Arguments.createArray()
    val seen = HashSet<String>()
    for (ri in pm.queryIntentActivities(launch, 0)) {
      val pkg = ri.activityInfo.packageName
      if (pkg == ctx.packageName || !seen.add(pkg)) continue
      val map = Arguments.createMap()
      map.putString("packageName", pkg)
      map.putString("appName", ri.loadLabel(pm).toString())
      map.putBoolean("system", (ri.activityInfo.applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_SYSTEM) != 0)
      result.pushMap(map)
    }
    promise.resolve(result)
  }

  // ---- usage stats for today (per package, foreground ms) ----
  @ReactMethod fun getTodayUsage(promise: Promise) {
    if (!hasUsageAccess()) { promise.reject("NO_PERMISSION", "Usage access not granted"); return }
    val usm = ctx.getSystemService(Context.USAGE_STATS_SERVICE) as android.app.usage.UsageStatsManager
    val cal = Calendar.getInstance().apply {
      set(Calendar.HOUR_OF_DAY, 0); set(Calendar.MINUTE, 0); set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0)
    }
    val start = cal.timeInMillis
    val end = System.currentTimeMillis()
    val stats = usm.queryUsageStats(android.app.usage.UsageStatsManager.INTERVAL_DAILY, start, end)
    val out = Arguments.createArray()
    var total = 0L
    val merged = HashMap<String, Long>()
    stats?.forEach { merged[it.packageName] = (merged[it.packageName] ?: 0L) + it.totalTimeInForeground }
    val pm = ctx.packageManager
    for ((pkg, ms) in merged) {
      if (ms <= 0) continue
      total += ms
      val map = Arguments.createMap()
      map.putString("packageName", pkg)
      map.putDouble("usageMs", ms.toDouble())
      map.putString("appName", try { pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0)).toString() } catch (e: Exception) { pkg })
      out.pushMap(map)
    }
    val res = Arguments.createMap()
    res.putArray("apps", out)
    res.putDouble("totalMs", total.toDouble())
    res.putString("timezone", java.util.TimeZone.getDefault().id)
    promise.resolve(res)
  }

  // ---- permission status ----
  private fun hasUsageAccess(): Boolean {
    val appOps = ctx.getSystemService(Context.APP_OPS_SERVICE) as AppOpsManager
    val mode = appOps.unsafeCheckOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), ctx.packageName)
    return mode == AppOpsManager.MODE_ALLOWED
  }
  private fun hasAccessibility(): Boolean {
    val enabled = Settings.Secure.getString(ctx.contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES) ?: return false
    return enabled.split(':').any { it.contains(ctx.packageName) }
  }
  private fun isAdminActive(): Boolean {
    val dpm = ctx.getSystemService(Context.DEVICE_POLICY_SERVICE) as DevicePolicyManager
    return dpm.isAdminActive(ComponentName(ctx, AdminReceiver::class.java))
  }
  private fun hasLocationPermission(): Boolean =
    ctx.checkSelfPermission(android.Manifest.permission.ACCESS_FINE_LOCATION) == android.content.pm.PackageManager.PERMISSION_GRANTED ||
    ctx.checkSelfPermission(android.Manifest.permission.ACCESS_COARSE_LOCATION) == android.content.pm.PackageManager.PERMISSION_GRANTED

  @ReactMethod fun getPermissions(promise: Promise) {
    val map = Arguments.createMap()
    map.putBoolean("usageAccess", hasUsageAccess())
    map.putBoolean("accessibility", hasAccessibility())
    map.putBoolean("deviceAdmin", isAdminActive())
    map.putBoolean("location", hasLocationPermission())
    val lm = ctx.getSystemService(Context.LOCATION_SERVICE) as android.location.LocationManager
    map.putBoolean("locationServicesOn", try {
      lm.isProviderEnabled(android.location.LocationManager.GPS_PROVIDER) ||
        lm.isProviderEnabled(android.location.LocationManager.NETWORK_PROVIDER)
    } catch (e: Exception) { false })
    promise.resolve(map)
  }

  // ---- open the relevant system settings pages ----
  private fun open(intent: Intent) {
    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    try { ctx.startActivity(intent) } catch (_: Exception) {}
  }
  @ReactMethod fun openUsageSettings(p: Promise) { open(Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS)); p.resolve(true) }
  @ReactMethod fun openAccessibilitySettings(p: Promise) { open(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)); p.resolve(true) }
  @ReactMethod fun openLocationSettings(p: Promise) { open(Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS)); p.resolve(true) }
  @ReactMethod fun openAppNotificationSettings(p: Promise) {
    open(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, ctx.packageName)); p.resolve(true)
  }
  @ReactMethod fun openBatterySettings(p: Promise) {
    open(Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:${ctx.packageName}"))); p.resolve(true)
  }
  @ReactMethod fun requestDeviceAdmin(p: Promise) {
    val intent = Intent(DevicePolicyManager.ACTION_ADD_DEVICE_ADMIN)
      .putExtra(DevicePolicyManager.EXTRA_DEVICE_ADMIN, ComponentName(ctx, AdminReceiver::class.java))
      .putExtra(DevicePolicyManager.EXTRA_ADD_EXPLANATION,
        "Together uses device admin so the app can't be removed without the account password.")
    open(intent); p.resolve(true)
  }
  @ReactMethod fun removeDeviceAdmin(p: Promise) {
    val dpm = ctx.getSystemService(Context.DEVICE_POLICY_SERVICE) as DevicePolicyManager
    try { dpm.removeActiveAdmin(ComponentName(ctx, AdminReceiver::class.java)) } catch (_: Exception) {}
    p.resolve(true)
  }

  // Launcher deep-link route (set when the blocker bounced the user here).
  @ReactMethod fun consumeLaunchRoute(p: Promise) {
    val intent = ctx.currentActivity?.intent
    val route: String? = intent?.getStringExtra("route")
    val pkg: String? = intent?.getStringExtra("blockedPackage")
    intent?.removeExtra("route")
    intent?.removeExtra("blockedPackage")
    if (route == null) { p.resolve(null); return }
    val m = Arguments.createMap()
    m.putString("route", route)
    m.putString("blockedPackage", pkg)
    p.resolve(m)
  }
}
