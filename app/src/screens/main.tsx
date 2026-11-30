import React, { useState, useEffect, useCallback, useRef } from 'react';
import { View, Text, TouchableOpacity, AppState, RefreshControl, ScrollView, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Card, Button, Input, H1, H2, Sub, Banner, Pill, Progress, fmtDuration } from '../ui';
import { colors, font, radius, space } from '../theme';
import { api } from '../api';
import { useApp } from '../store';
import { Native } from '../native';
import { OwnerCodes } from './unlock';

const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

// Pushes locally measured usage to the backend and mirrors the restricted set
// into native storage so the blocker enforces it even when JS is not running.
export async function syncUsage(): Promise<any[]> {
  const usage = await Native.getTodayUsage();
  const restrictions = (await api.get('/restrictions').catch(() => ({ restrictions: [] }))).restrictions || [];
  const limited = new Set(restrictions.filter((r: any) => r.isEnabled).map((r: any) => r.applicationId));
  const records = usage.apps
    .filter((a) => limited.has(a.packageName))
    .map((a) => ({ applicationId: a.packageName, applicationName: a.appName, usageDuration: a.usageMs }));
  let result = restrictions;
  if (Native.available) {
    const r = await api.post('/usage', { date: todayStr(), timezone: usage.timezone, records, totalScreenTime: usage.totalMs });
    result = r.restrictions;
  }
  const blocked = result.filter((r: any) => r.status === 'restricted').map((r: any) => r.applicationId);
  await Native.setBlockedPackages(blocked);
  return result;
}

const StatTile: React.FC<{ label: string; value: string; color?: string }> = ({ label, value, color = colors.text }) => (
  <View style={{ flex: 1 }}>
    <Text style={{ fontSize: 22, fontWeight: '800', color }}>{value}</Text>
    <Text style={font.small}>{label}</Text>
  </View>
);

const statusColor = (s: string) =>
  s === 'restricted' ? colors.danger : s === 'approaching' ? colors.warn : s === 'unlocked' ? colors.accent : colors.primary;

export const Dashboard: React.FC = () => {
  const { user, couple, go } = useApp();
  const [restrictions, setRestrictions] = useState<any[]>([]);
  const [status, setStatus] = useState<any[]>([]);
  const [activity, setActivity] = useState<any[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    setErr('');
    try {
      const res = await syncUsage();
      setRestrictions(res);
      const [loc, act] = await Promise.all([
        api.get('/location/status').catch(() => ({ devices: [] })),
        api.get('/activity').catch(() => ({ activity: [] })),
      ]);
      setStatus(loc.devices || []);
      setActivity(act.activity || []);
    } catch (e: any) { setErr(e.message); }
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 20000);
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') load(); });
    return () => { clearInterval(t); sub.remove(); };
  }, [load]);

  const totalMs = restrictions.reduce((a, r) => a + (r.usedMs || 0), 0);
  const restricted = restrictions.filter((r) => r.status === 'restricted');
  const partnerDev = status.find((d) => d.userId !== user?.uid);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 40 }}
        refreshControl={<RefreshControl refreshing={refreshing} tintColor={colors.primary}
          onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}>
        <Text style={[font.label, { marginTop: 8 }]}>WELCOME BACK</Text>
        <H1>{user?.name || 'Hi'} 👋</H1>
        <Sub>{couple?.status === 'connected' ? 'Connected with your partner.' : 'Not paired yet.'}</Sub>
        {err ? <Banner text={err} tone="error" /> : null}

        <OwnerCodes />

        <Card>
          <View style={{ flexDirection: 'row' }}>
            <StatTile label="Today's screen time" value={fmtDuration(totalMs)} />
            <StatTile label="Limited apps" value={String(restrictions.length)} color={colors.primary} />
            <StatTile label="Restricted now" value={String(restricted.length)} color={restricted.length ? colors.danger : colors.accent} />
          </View>
        </Card>

        {restricted.length ? (
          <Card style={{ borderColor: colors.danger + '55' }}>
            <H2>Restricted right now</H2>
            {restricted.map((r) => (
              <View key={r.applicationId} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10 }}>
                <Text style={font.body}>{r.applicationName}</Text>
                <TouchableOpacity onPress={() => go('otp', { applicationId: r.applicationId, applicationName: r.applicationName })}
                  style={{ backgroundColor: colors.primary, borderRadius: radius.pill, paddingHorizontal: 14, paddingVertical: 7 }}>
                  <Text style={{ color: colors.white, fontWeight: '700', fontSize: 13 }}>Unlock</Text>
                </TouchableOpacity>
              </View>
            ))}
          </Card>
        ) : null}

        <Card>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <H2>Your apps</H2>
            <TouchableOpacity onPress={() => go('apps')}><Text style={{ color: colors.primary, fontWeight: '700' }}>Manage</Text></TouchableOpacity>
          </View>
          {restrictions.length === 0 ? <Text style={font.dim}>No limits yet. Tap Manage to add some.</Text> :
            restrictions.map((r) => {
              const limitMs = r.dailyLimit * 60000;
              return (
                <View key={r.applicationId} style={{ marginTop: 12 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 }}>
                    <Text style={font.body}>{r.applicationName}</Text>
                    <Text style={font.small}>{fmtDuration(r.usedMs)} / {fmtDuration(limitMs)}</Text>
                  </View>
                  <Progress value={limitMs ? r.usedMs / limitMs : 0} color={statusColor(r.status)} />
                </View>
              );
            })}
        </Card>

        <Card>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <H2>Partner & location</H2>
            <TouchableOpacity onPress={() => go('location')}><Text style={{ color: colors.primary, fontWeight: '700' }}>Open</Text></TouchableOpacity>
          </View>
          {partnerDev ? (
            <View style={{ marginTop: 10, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Pill text={partnerDev.online ? '● Online' : '○ Offline'} color={partnerDev.online ? colors.accent : colors.textFaint} />
              {partnerDev.geofenceState ? <Pill text={partnerDev.geofenceState === 'outside' ? 'Away' : 'In area'} color={partnerDev.geofenceState === 'outside' ? colors.warn : colors.accent} /> : null}
              {partnerDev.locationOff ? <Pill text="Location off" color={colors.danger} /> : null}
            </View>
          ) : <Text style={[font.dim, { marginTop: 8 }]}>Partner hasn't set up their device yet.</Text>}
        </Card>

        {activity.length ? (
          <Card>
            <H2>Recent activity</H2>
            {activity.slice(0, 6).map((a) => (
              <View key={a.id} style={{ marginTop: 10, borderLeftWidth: 2, borderLeftColor: colors.border, paddingLeft: 10 }}>
                <Text style={font.body}>{a.message}</Text>
                <Text style={font.small}>{new Date(a.createdAt).toLocaleString()}</Text>
              </View>
            ))}
          </Card>
        ) : null}

        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Button title="Analytics" variant="ghost" onPress={() => go('analytics')} style={{ flex: 1 }} />
          <Button title="Settings" variant="ghost" onPress={() => go('settings')} style={{ flex: 1 }} />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};

export { todayStr };
