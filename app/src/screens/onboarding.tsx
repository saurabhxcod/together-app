import React, { useState, useEffect, useCallback } from 'react';
import { View, Text, TouchableOpacity, AppState } from 'react-native';
import { Screen, Card, Button, Input, H1, H2, Sub, Banner, Pill } from '../ui';
import { colors, font, radius } from '../theme';
import { api } from '../api';
import { useApp } from '../store';
import { Native, Perms } from '../native';

const PermRow: React.FC<{ title: string; desc: string; granted: boolean; onPress: () => void; required?: boolean }> =
({ title, desc, granted, onPress, required }) => (
  <View style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.border }}>
    <View style={{ flex: 1, paddingRight: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Text style={font.h3}>{title}</Text>
        {!required ? <Pill text="optional" color={colors.textFaint} /> : null}
      </View>
      <Text style={[font.small, { marginTop: 4, lineHeight: 17 }]}>{desc}</Text>
    </View>
    {granted
      ? <Pill text="✓ Granted" color={colors.accent} />
      : <TouchableOpacity onPress={onPress} style={{ backgroundColor: colors.primarySoft, borderRadius: radius.pill, paddingHorizontal: 14, paddingVertical: 8 }}>
          <Text style={{ color: colors.primary, fontWeight: '700', fontSize: 13 }}>Grant</Text>
        </TouchableOpacity>}
  </View>
);

export const Permissions: React.FC = () => {
  const { go } = useApp();
  const [perms, setPerms] = useState<Perms | null>(null);

  const refresh = useCallback(async () => setPerms(await Native.getPermissions()), []);
  useEffect(() => {
    refresh();
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') refresh(); });
    return () => sub.remove();
  }, [refresh]);

  const p = perms;
  return (
    <Screen>
      <View style={{ marginTop: 30 }}>
        <H1>Permissions</H1>
        <Sub>Together needs these to track usage, enforce limits, and share location. You stay in control — grant them in Settings and come back.</Sub>
      </View>
      {!Native.available ? <Banner text="Native features are only available on the Android build. The UI still works here for preview." /> : null}
      <Card>
        <PermRow title="Usage access" desc="Measure how long limited apps are used each day." granted={!!p?.usageAccess} onPress={Native.openUsageSettings} required />
        <PermRow title="Accessibility" desc="Detect when a limited app opens so it can be restricted." granted={!!p?.accessibility} onPress={Native.openAccessibilitySettings} required />
        <PermRow title="Location" desc="Share your location so your partner is alerted if you leave the agreed area." granted={!!p?.location && !!p?.locationServicesOn} onPress={Native.openLocationSettings} required />
        <PermRow title="Device admin" desc="Prevents the app from being uninstalled without the account password." granted={!!p?.deviceAdmin} onPress={Native.requestDeviceAdmin} />
        <View style={{ height: 8 }} />
        <PermRow title="Battery (no limits)" desc="Let Together keep running in the background reliably." granted={false} onPress={Native.openBatterySettings} />
      </Card>
      <Button title="Continue" onPress={() => go('coupleStart')} />
      <TouchableOpacity onPress={refresh} style={{ marginTop: 12 }}>
        <Text style={[font.dim, { textAlign: 'center' }]}>Refresh status</Text>
      </TouchableOpacity>
    </Screen>
  );
};

export const CoupleStart: React.FC = () => {
  const { go } = useApp();
  return (
    <Screen>
      <View style={{ marginTop: 60 }}><H1>Connect with your partner</H1><Sub>One of you creates the couple and shares a code. The other joins with it.</Sub></View>
      <Card>
        <H2>Create a couple</H2>
        <Text style={[font.dim, { marginBottom: 14 }]}>You'll become the primary owner and receive unlock codes.</Text>
        <Button title="Create & get a code" onPress={() => go('createCouple')} />
      </Card>
      <Card>
        <H2>Join a couple</H2>
        <Text style={[font.dim, { marginBottom: 14 }]}>Enter the 6-character code your partner shares.</Text>
        <Button title="Enter a code" variant="ghost" onPress={() => go('joinCouple')} />
      </Card>
    </Screen>
  );
};

export const CreateCouple: React.FC = () => {
  const { reset, setCouple } = useApp();
  const [code, setCode] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true); setErr('');
    try {
      let r = await api.get('/couples/me');
      if (!r.couple) r = await api.post('/couples');
      else if (!r.couple.invitationCode && r.couple.status === 'waiting') r = await api.post('/couples/invite');
      setCouple(r.couple);
      if (r.couple.status === 'connected') { reset('splash'); return; }
      setCode(r.couple.invitationCode);
    } catch (e: any) { setErr(e.message); } finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, []);

  // Poll so we advance automatically once the partner joins.
  useEffect(() => {
    const t = setInterval(async () => {
      try { const r = await api.get('/couples/me'); if (r.couple?.status === 'connected') { setCouple(r.couple); reset('pairingSuccess'); } } catch {}
    }, 4000);
    return () => clearInterval(t);
  }, []);

  return (
    <Screen>
      <View style={{ marginTop: 40 }}><H1>Your invite code</H1><Sub>Share this with your partner. It expires in 24 hours and works once.</Sub></View>
      {err ? <Banner text={err} tone="error" /> : null}
      <Card style={{ alignItems: 'center', paddingVertical: 36 }}>
        <Text style={{ fontSize: 44, fontWeight: '800', letterSpacing: 10, color: colors.primary }}>{loading ? '····' : code || '—'}</Text>
        <Text style={[font.small, { marginTop: 14 }]}>Waiting for your partner to join…</Text>
      </Card>
      <Button title="Generate a new code" variant="ghost" onPress={load} loading={loading} />
    </Screen>
  );
};

export const JoinCouple: React.FC = () => {
  const { reset, setCouple } = useApp();
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(false);
  const submit = async () => {
    setErr(''); setLoading(true);
    try {
      const r = await api.post('/couples/join', { code: code.trim().toUpperCase() });
      setCouple(r.couple);
      reset('pairingSuccess');
    } catch (e: any) { setErr(e.message); } finally { setLoading(false); }
  };
  return (
    <Screen>
      <View style={{ marginTop: 40 }}><H1>Enter invite code</H1><Sub>Ask your partner for the 6-character code from their app.</Sub></View>
      {err ? <Banner text={err} tone="error" /> : null}
      <Card>
        <Input label="Invite code" value={code} onChangeText={(t) => setCode(t.toUpperCase())} placeholder="ABC123" autoCapitalize="characters" maxLength={6}
          style={{ fontSize: 24, letterSpacing: 6, textAlign: 'center', height: 60 }} autoFocus />
        <Button title="Join" onPress={submit} loading={loading} disabled={code.length !== 6} />
      </Card>
    </Screen>
  );
};

export const PairingSuccess: React.FC = () => {
  const { reset } = useApp();
  return (
    <Screen scroll={false} style={{ justifyContent: 'center', alignItems: 'center' }}>
      <View style={{ width: 90, height: 90, borderRadius: 28, backgroundColor: colors.accent + '22', alignItems: 'center', justifyContent: 'center', marginBottom: 24 }}>
        <Text style={{ fontSize: 44 }}>🎉</Text>
      </View>
      <H1>You're connected</H1>
      <Text style={[font.dim, { textAlign: 'center', marginBottom: 32, paddingHorizontal: 20 }]}>You and your partner are now paired. Set up your app limits from the dashboard.</Text>
      <Button title="Go to dashboard" onPress={() => reset('dashboard')} style={{ alignSelf: 'stretch' }} />
    </Screen>
  );
};
