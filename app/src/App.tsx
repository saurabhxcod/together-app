import React, { useEffect, useState, useCallback } from 'react';
import { View, Text, ActivityIndicator, StatusBar, TouchableOpacity, PermissionsAndroid, Platform } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { colors, font } from './theme';
import { AppProvider, useApp, Route } from './store';
import { api } from './api';
import { Native } from './native';
import { Welcome, Login, Register } from './screens/auth';
import { Permissions, CoupleStart, CreateCouple, JoinCouple, PairingSuccess } from './screens/onboarding';
import { Dashboard } from './screens/main';
import { Apps } from './screens/apps';
import { Otp } from './screens/unlock';
import { LocationScreen } from './screens/location';
import { Analytics } from './screens/analytics';
import { Settings } from './screens/settings';

const TABS: { route: Route; label: string; icon: string }[] = [
  { route: 'dashboard', label: 'Home', icon: '🏠' },
  { route: 'apps', label: 'Apps', icon: '📱' },
  { route: 'location', label: 'Location', icon: '📍' },
  { route: 'settings', label: 'Settings', icon: '⚙️' },
];

function deviceIdFor(uid: string) { return `and-${uid.slice(0, 8)}-${Platform.OS}`; }

// Ensures a stable device id, requests runtime perms, registers the device, and
// starts the native protection service.
async function registerDevice(uid: string) {
  if (!Native.available) return;
  let deviceId = await Native.getItem('deviceId');
  if (!deviceId) { deviceId = deviceIdFor(uid) + '-' + Math.random().toString(36).slice(2, 6); await Native.setItem('deviceId', deviceId); }
  try {
    const perms: any = [PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION, PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION];
    if (Number(Platform.Version) >= 33) perms.push(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
    await PermissionsAndroid.requestMultiple(perms);
  } catch {}
  const p = await Native.getPermissions();
  await api.post('/devices', { deviceId, platform: 'android', model: '', permissions: { usageAccess: p.usageAccess, accessibility: p.accessibility, notifications: true } }).catch(() => {});
  await Native.setMonitoring((await Native.getItem('monitoring')) !== 'false');
}

const Splash: React.FC = () => {
  const { reset, setUser, setCouple } = useApp();
  const [error, setError] = useState('');

  const boot = useCallback(async () => {
    setError('');
    await api.init();
    if (!api.getToken()) { reset('welcome'); return; }
    try {
      const { user } = await api.get('/me');
      setUser(user);
      await registerDevice(user.uid);
      const { couple } = await api.get('/couples/me');
      setCouple(couple);
      const launch = await Native.consumeLaunchRoute();
      if (launch?.route === 'restricted' && launch.blockedPackage) {
        reset('dashboard');
        return; // dashboard surfaces the restricted app + unlock button
      }
      if (!couple) reset('permissions');
      else if (couple.status !== 'connected') reset(user.role === 'primary' ? 'createCouple' : 'coupleStart');
      else reset('dashboard');
    } catch (e: any) {
      if (/session|token|exists/i.test(e.message)) { await api.setToken(null); reset('welcome'); }
      else setError(e.message);
    }
  }, []);

  useEffect(() => { boot(); }, [boot]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center', padding: 24 }}>
      <View style={{ width: 72, height: 72, borderRadius: 22, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', marginBottom: 20 }}>
        <Text style={{ fontSize: 34 }}>💜</Text>
      </View>
      <Text style={[font.h1, { marginBottom: 8 }]}>Together</Text>
      {error ? (
        <>
          <Text style={[font.dim, { textAlign: 'center', marginBottom: 16 }]}>{error}</Text>
          <TouchableOpacity onPress={boot}><Text style={{ color: colors.primary, fontWeight: '700' }}>Retry</Text></TouchableOpacity>
        </>
      ) : <ActivityIndicator color={colors.primary} />}
    </View>
  );
};

const SCREENS: Record<Route, React.FC> = {
  splash: Splash, welcome: Welcome, login: Login, register: Register,
  permissions: Permissions, coupleStart: CoupleStart, createCouple: CreateCouple,
  joinCouple: JoinCouple, pairingSuccess: PairingSuccess,
  dashboard: Dashboard, apps: Apps, location: LocationScreen, analytics: Analytics,
  partner: Dashboard, settings: Settings, coupleManage: Settings, restricted: Otp, otp: Otp,
};

const TabBar: React.FC = () => {
  const { route, reset } = useApp();
  return (
    <View style={{ flexDirection: 'row', borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.surface, paddingBottom: 6 }}>
      {TABS.map((t) => {
        const active = route === t.route;
        return (
          <TouchableOpacity key={t.route} onPress={() => reset(t.route)} style={{ flex: 1, alignItems: 'center', paddingVertical: 10 }}>
            <Text style={{ fontSize: 20, opacity: active ? 1 : 0.5 }}>{t.icon}</Text>
            <Text style={{ fontSize: 11, marginTop: 2, color: active ? colors.primary : colors.textFaint, fontWeight: active ? '700' : '500' }}>{t.label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
};

const Router: React.FC = () => {
  const { route } = useApp();
  const Current = SCREENS[route] || Splash;
  const showTabs = ['dashboard', 'apps', 'location', 'settings', 'analytics'].includes(route);
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={{ flex: 1 }}><Current /></View>
      {showTabs ? <TabBar /> : null}
    </View>
  );
};

const App: React.FC = () => (
  <SafeAreaProvider>
    <StatusBar barStyle="light-content" />
    <AppProvider initialRoute="splash">
      <Router />
    </AppProvider>
  </SafeAreaProvider>
);

export default App;
