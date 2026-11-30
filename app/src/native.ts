import { NativeModules, Platform } from 'react-native';

// Bridge to the Kotlin TogetherNative module. On platforms/simulators where the
// native module is absent (e.g. iOS in this build), calls degrade gracefully so
// the JS UI still runs.
type Perms = {
  usageAccess: boolean;
  accessibility: boolean;
  deviceAdmin: boolean;
  location: boolean;
  locationServicesOn: boolean;
};
type UsageApp = { packageName: string; appName: string; usageMs: number };
type InstalledApp = { packageName: string; appName: string; system: boolean };

const N = NativeModules.TogetherNative as any;
const android = Platform.OS === 'android' && !!N;

export const Native = {
  available: android,

  async setItem(key: string, value: string | null) {
    if (android) return N.setItem(key, value);
  },
  async getItem(key: string): Promise<string | null> {
    if (android) return N.getItem(key);
    return null;
  },
  async setMonitoring(enabled: boolean) {
    if (android) return N.setMonitoring(enabled);
  },
  async setBlockedPackages(pkgs: string[]) {
    if (android) return N.setBlockedPackages(pkgs);
  },
  async getInstalledApps(): Promise<InstalledApp[]> {
    if (android) return N.getInstalledApps();
    return [];
  },
  async getTodayUsage(): Promise<{ apps: UsageApp[]; totalMs: number; timezone: string }> {
    if (android) return N.getTodayUsage();
    return { apps: [], totalMs: 0, timezone: 'UTC' };
  },
  async getPermissions(): Promise<Perms> {
    if (android) return N.getPermissions();
    return { usageAccess: false, accessibility: false, deviceAdmin: false, location: false, locationServicesOn: false };
  },
  openUsageSettings() { if (android) N.openUsageSettings(); },
  openAccessibilitySettings() { if (android) N.openAccessibilitySettings(); },
  openLocationSettings() { if (android) N.openLocationSettings(); },
  openAppNotificationSettings() { if (android) N.openAppNotificationSettings(); },
  openBatterySettings() { if (android) N.openBatterySettings(); },
  requestDeviceAdmin() { if (android) N.requestDeviceAdmin(); },
  removeDeviceAdmin() { if (android) N.removeDeviceAdmin(); },
  async consumeLaunchRoute(): Promise<{ route: string; blockedPackage?: string } | null> {
    if (android) return N.consumeLaunchRoute();
    return null;
  },
};

export type { Perms, UsageApp, InstalledApp };
