import React, { useState, useEffect, useCallback } from 'react';
import { View, Text, TouchableOpacity, TextInput, FlatList, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Card, Button, H1, Sub, Banner, Pill } from '../ui';
import { colors, font, radius } from '../theme';
import { api } from '../api';
import { useApp } from '../store';
import { Native, InstalledApp } from '../native';
import { syncUsage } from './main';

const PRESETS = [15, 30, 45, 60, 90, 120];

export const Apps: React.FC = () => {
  const { back } = useApp();
  const [installed, setInstalled] = useState<InstalledApp[]>([]);
  const [limits, setLimits] = useState<Record<string, { name: string; dailyLimit: number; isEnabled: boolean }>>({});
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setErr('');
    try {
      const [apps, r] = await Promise.all([Native.getInstalledApps(), api.get('/restrictions')]);
      setInstalled(apps.sort((a, b) => a.appName.localeCompare(b.appName)));
      const m: any = {};
      for (const x of r.restrictions) m[x.applicationId] = { name: x.applicationName, dailyLimit: x.dailyLimit, isEnabled: x.isEnabled };
      setLimits(m);
    } catch (e: any) { setErr(e.message); } finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, []);

  const toggle = (app: InstalledApp) => {
    setLimits((m) => {
      const n = { ...m };
      if (n[app.packageName]) delete n[app.packageName];
      else n[app.packageName] = { name: app.appName, dailyLimit: 60, isEnabled: true };
      return n;
    });
  };
  const setLimit = (pkg: string, v: number) => setLimits((m) => ({ ...m, [pkg]: { ...m[pkg], dailyLimit: v } }));

  const save = async () => {
    setSaving(true); setErr(''); setMsg('');
    try {
      const apps = Object.entries(limits).map(([applicationId, v]) => ({
        applicationId, applicationName: v.name, dailyLimit: v.dailyLimit, isEnabled: v.isEnabled,
      }));
      await api.put('/restrictions', { apps });
      await syncUsage();
      setMsg('Saved and synced.');
    } catch (e: any) { setErr(e.message); } finally { setSaving(false); }
  };

  const filtered = installed.filter((a) => a.appName.toLowerCase().includes(query.toLowerCase()));
  const selectedCount = Object.keys(limits).length;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={{ padding: 20, paddingBottom: 10 }}>
        <TouchableOpacity onPress={back}><Text style={{ color: colors.primary, marginBottom: 10 }}>‹ Back</Text></TouchableOpacity>
        <H1>App limits</H1>
        <Sub>Pick apps and set a daily limit. When the limit is reached, the app is restricted until an unlock.</Sub>
        {err ? <Banner text={err} tone="error" /> : null}
        {msg ? <Banner text={msg} tone="success" /> : null}
        {!Native.available ? <Banner text="Installed apps appear on the Android build." /> : null}
        <TextInput value={query} onChangeText={setQuery} placeholder="Search apps" placeholderTextColor={colors.textFaint}
          style={{ backgroundColor: colors.surfaceAlt, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, color: colors.text, paddingHorizontal: 14, height: 46 }} />
      </View>
      {loading ? <ActivityIndicator color={colors.primary} style={{ marginTop: 40 }} /> : (
        <FlatList
          data={filtered}
          keyExtractor={(a) => a.packageName}
          contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 120 }}
          renderItem={({ item }) => {
            const sel = limits[item.packageName];
            return (
              <Card style={{ marginBottom: 10, padding: 14 }}>
                <TouchableOpacity onPress={() => toggle(item)} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                  <View style={{ flex: 1 }}>
                    <Text style={font.h3}>{item.appName}</Text>
                    <Text style={font.small} numberOfLines={1}>{item.packageName}</Text>
                  </View>
                  <Pill text={sel ? '✓ Limited' : '+ Add'} color={sel ? colors.accent : colors.textFaint} />
                </TouchableOpacity>
                {sel ? (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
                    {PRESETS.map((p) => (
                      <TouchableOpacity key={p} onPress={() => setLimit(item.packageName, p)}
                        style={{ borderRadius: radius.pill, paddingHorizontal: 12, paddingVertical: 6, backgroundColor: sel.dailyLimit === p ? colors.primary : colors.surfaceAlt, borderWidth: 1, borderColor: colors.border }}>
                        <Text style={{ color: sel.dailyLimit === p ? colors.white : colors.textDim, fontWeight: '600', fontSize: 13 }}>{p < 60 ? `${p}m` : `${p / 60}h`}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                ) : null}
              </Card>
            );
          }}
          ListEmptyComponent={<Text style={[font.dim, { textAlign: 'center', marginTop: 40 }]}>No apps found.</Text>}
        />
      )}
      <View style={{ position: 'absolute', bottom: 0, left: 0, right: 0, padding: 20, backgroundColor: colors.bg, borderTopWidth: 1, borderTopColor: colors.border }}>
        <Button title={`Save ${selectedCount} limit${selectedCount === 1 ? '' : 's'}`} onPress={save} loading={saving} />
      </View>
    </SafeAreaView>
  );
};
