import React, { useState, useEffect } from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { Screen, Card, H1, H2, Sub, Banner, Progress, fmtDuration } from '../ui';
import { colors, font } from '../theme';
import { api } from '../api';
import { useApp } from '../store';

function groupByDate(records: any[]) {
  const byDate: Record<string, number> = {};
  for (const r of records) {
    if (r.applicationId === '__total__') byDate[r.date] = r.usageDuration;
  }
  // fall back to summing app usage if no explicit total
  for (const r of records) {
    if (r.applicationId !== '__total__' && byDate[r.date] === undefined) byDate[r.date] = (byDate[r.date] || 0) + r.usageDuration;
  }
  return Object.entries(byDate).sort(([a], [b]) => a.localeCompare(b));
}

export const Analytics: React.FC = () => {
  const { back, user } = useApp();
  const [mine, setMine] = useState<any[]>([]);
  const [partner, setPartner] = useState<any[]>([]);
  const [partnerName, setPartnerName] = useState('Partner');
  const [err, setErr] = useState('');

  useEffect(() => {
    (async () => {
      try {
        const couple = (await api.get('/couples/me')).couple;
        const partnerId = couple?.primaryUserId === user?.uid ? couple?.partnerUserId : couple?.primaryUserId;
        const [a] = await Promise.all([api.get('/usage?days=7')]);
        setMine(a.records || []);
        if (partnerId) {
          const p = await api.get(`/usage?userId=${partnerId}&days=7`).catch(() => ({ records: [] }));
          setPartner(p.records || []);
          const pm = couple.members?.find((m: any) => m.uid === partnerId);
          if (pm) setPartnerName(pm.name);
        }
      } catch (e: any) { setErr(e.message); }
    })();
  }, []);

  const myDays = groupByDate(mine);
  const partnerDays = groupByDate(partner);
  const max = Math.max(1, ...myDays.map(([, v]) => v), ...partnerDays.map(([, v]) => v));

  const appTotals: Record<string, { name: string; ms: number }> = {};
  for (const r of mine) {
    if (r.applicationId === '__total__') continue;
    appTotals[r.applicationId] = { name: r.applicationName, ms: (appTotals[r.applicationId]?.ms || 0) + r.usageDuration };
  }
  const topApps = Object.values(appTotals).sort((a, b) => b.ms - a.ms).slice(0, 6);
  const appMax = Math.max(1, ...topApps.map((a) => a.ms));

  const Bars: React.FC<{ days: [string, number][]; color: string }> = ({ days, color }) => (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: 120, gap: 8, marginTop: 10 }}>
      {days.slice(-7).map(([d, v]) => (
        <View key={d} style={{ flex: 1, alignItems: 'center' }}>
          <Text style={[font.small, { marginBottom: 4 }]}>{fmtDuration(v)}</Text>
          <View style={{ width: '70%', height: Math.max(4, (v / max) * 90), backgroundColor: color, borderRadius: 6 }} />
          <Text style={[font.small, { marginTop: 4 }]}>{d.slice(5)}</Text>
        </View>
      ))}
    </View>
  );

  return (
    <Screen>
      <TouchableOpacity onPress={back}><Text style={{ color: colors.primary, marginBottom: 10 }}>‹ Back</Text></TouchableOpacity>
      <H1>Analytics</H1>
      <Sub>Last 7 days of screen time, and how you compare.</Sub>
      {err ? <Banner text={err} tone="error" /> : null}
      <Card>
        <H2>Your daily screen time</H2>
        {myDays.length ? <Bars days={myDays} color={colors.primary} /> : <Text style={font.dim}>No data yet.</Text>}
      </Card>
      {partnerDays.length ? (
        <Card>
          <H2>{partnerName}'s daily screen time</H2>
          <Bars days={partnerDays} color={colors.accent} />
        </Card>
      ) : null}
      <Card>
        <H2>Your top apps</H2>
        {topApps.length ? topApps.map((a) => (
          <View key={a.name} style={{ marginTop: 12 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 }}>
              <Text style={font.body}>{a.name}</Text><Text style={font.small}>{fmtDuration(a.ms)}</Text>
            </View>
            <Progress value={a.ms / appMax} />
          </View>
        )) : <Text style={font.dim}>No app usage recorded yet.</Text>}
      </Card>
    </Screen>
  );
};
