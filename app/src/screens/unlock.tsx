import React, { useState, useEffect, useRef } from 'react';
import { View, Text, TouchableOpacity, AppState } from 'react-native';
import { Screen, Card, Button, Input, H1, H2, Sub, Banner, Pill } from '../ui';
import { colors, font, radius } from '../theme';
import { api } from '../api';
import { useApp } from '../store';
import { Native } from '../native';
import { syncUsage } from './main';

// Shown when the blocker bounced the user out of a limited app, or opened from
// the dashboard. Requests an OTP (delivered to the primary owner) and verifies it.
export const Otp: React.FC = () => {
  const { params, back, reset, user } = useApp();
  const [requestId, setRequestId] = useState<string | null>(null);
  const [otp, setOtp] = useState('');
  const [err, setErr] = useState('');
  const [info, setInfo] = useState('');
  const [loading, setLoading] = useState(false);
  const [requesting, setRequesting] = useState(false);

  const requestUnlock = async () => {
    setRequesting(true); setErr(''); setInfo('');
    try {
      const r = await api.post('/unlock/request', { applicationId: params.applicationId });
      setRequestId(r.request.requestId);
      setInfo('Code sent to the primary owner. Ask them for it, then enter it below.');
    } catch (e: any) { setErr(e.message); } finally { setRequesting(false); }
  };

  const verify = async () => {
    if (!requestId) return;
    setLoading(true); setErr('');
    try {
      await api.post('/unlock/verify', { requestId, otp: otp.trim() });
      await syncUsage();
      reset('dashboard');
    } catch (e: any) { setErr(e.message); } finally { setLoading(false); }
  };

  return (
    <Screen>
      <TouchableOpacity onPress={back}><Text style={{ color: colors.primary, marginBottom: 10 }}>‹ Back</Text></TouchableOpacity>
      <View style={{ width: 64, height: 64, borderRadius: 20, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center', marginBottom: 16 }}>
        <Text style={{ fontSize: 30 }}>🔒</Text>
      </View>
      <H1>{params?.applicationName || 'App'} is restricted</H1>
      <Sub>You've reached today's limit. Request a one-time code — only the primary owner receives it.</Sub>
      {err ? <Banner text={err} tone="error" /> : null}
      {info ? <Banner text={info} tone="success" /> : null}
      <Card>
        {!requestId ? (
          <Button title="Request unlock code" onPress={requestUnlock} loading={requesting} />
        ) : (
          <>
            <Input label="One-time code" value={otp} onChangeText={(t) => setOtp(t.replace(/\D/g, ''))} placeholder="123456"
              keyboardType="number-pad" maxLength={6} autoFocus style={{ fontSize: 26, letterSpacing: 8, textAlign: 'center', height: 60 }} />
            <Button title="Unlock" onPress={verify} loading={loading} disabled={otp.length !== 6} />
            <TouchableOpacity onPress={requestUnlock} style={{ marginTop: 12 }}>
              <Text style={[font.dim, { textAlign: 'center' }]}>Request a new code</Text>
            </TouchableOpacity>
          </>
        )}
      </Card>
      <Text style={[font.small, { textAlign: 'center' }]}>Codes expire in 5 minutes and work once.</Text>
    </Screen>
  );
};

// The primary owner's inbox of live OTPs (pulled from the backend).
export const OwnerCodes: React.FC<{ compact?: boolean }> = ({ compact }) => {
  const [otps, setOtps] = useState<any[]>([]);
  const poll = async () => {
    try { const r = await api.get('/notifications/pull'); if (r.otps) setOtps(r.otps.filter((o: any) => o.expiresAt > Date.now())); } catch {}
  };
  useEffect(() => {
    poll();
    const t = setInterval(poll, 5000);
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') poll(); });
    return () => { clearInterval(t); sub.remove(); };
  }, []);
  if (!otps.length) return null;
  return (
    <Card style={{ borderColor: colors.accent + '55' }}>
      <H2>Unlock codes to share</H2>
      {otps.map((o) => (
        <View key={o.id} style={{ marginTop: 10, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <View style={{ flex: 1 }}>
            <Text style={font.body}>{o.requesterName} · {o.applicationName}</Text>
            <Text style={font.small}>Expires {new Date(o.expiresAt).toLocaleTimeString()}</Text>
          </View>
          <Text style={{ fontSize: 24, fontWeight: '800', letterSpacing: 4, color: colors.accent }}>{o.otp}</Text>
        </View>
      ))}
    </Card>
  );
};
