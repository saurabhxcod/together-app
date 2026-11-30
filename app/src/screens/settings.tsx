import React, { useState, useEffect } from 'react';
import { View, Text, TouchableOpacity, Modal, Switch } from 'react-native';
import { Screen, Card, Button, Input, H1, H2, Sub, Banner, Pill } from '../ui';
import { colors, font, radius } from '../theme';
import { api } from '../api';
import { useApp } from '../store';
import { Native, Perms } from '../native';
import { DELETE_CODE, LOCATION_OFF_CODE } from '../codes';

// Gates a protected action behind a fixed code (no real OTP is sent). Used for
// turning location/protection off and for deleting the account / allowing uninstall.
function useCodeGate() {
  const [visible, setVisible] = useState(false);
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [onOk, setOnOk] = useState<() => void>(() => () => {});
  const [title, setTitle] = useState('');
  const [expected, setExpected] = useState('');

  const ask = (t: string, exp: string, cb: () => void) => {
    setTitle(t); setExpected(exp); setOnOk(() => cb); setCode(''); setErr(''); setVisible(true);
  };

  const confirm = () => {
    if (code.trim() !== expected) { setErr('Incorrect code.'); return; }
    setVisible(false);
    onOk();
  };

  const node = (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={() => setVisible(false)}>
      <View style={{ flex: 1, backgroundColor: '#000A', justifyContent: 'center', padding: 24 }}>
        <Card style={{ marginBottom: 0 }}>
          <H2>{title}</H2>
          <Text style={[font.dim, { marginBottom: 14 }]}>Enter the code to continue.</Text>
          {err ? <Banner text={err} tone="error" /> : null}
          <Input label="Code" value={code} onChangeText={(t) => setCode(t.replace(/\D/g, ''))} secureTextEntry
            keyboardType="number-pad" autoFocus placeholder="••••••"
            style={{ fontSize: 22, letterSpacing: 6, textAlign: 'center', height: 56 }} />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Button title="Cancel" variant="ghost" onPress={() => setVisible(false)} style={{ flex: 1 }} />
            <Button title="Confirm" variant="danger" onPress={confirm} style={{ flex: 1 }} />
          </View>
        </Card>
      </View>
    </Modal>
  );
  return { ask, node };
}

const Row: React.FC<{ title: string; desc?: string; right?: React.ReactNode; onPress?: () => void; danger?: boolean }> =
({ title, desc, right, onPress, danger }) => (
  <TouchableOpacity disabled={!onPress} onPress={onPress}
    style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: colors.border }}>
    <View style={{ flex: 1, paddingRight: 12 }}>
      <Text style={[font.h3, danger ? { color: colors.danger } : null]}>{title}</Text>
      {desc ? <Text style={[font.small, { marginTop: 3, lineHeight: 17 }]}>{desc}</Text> : null}
    </View>
    {right}
  </TouchableOpacity>
);

export const Settings: React.FC = () => {
  const { back, reset, user, couple } = useApp();
  const gate = useCodeGate();
  const [perms, setPerms] = useState<Perms | null>(null);
  const [monitoring, setMonitoring] = useState(true);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  useEffect(() => { (async () => {
    setPerms(await Native.getPermissions());
    setMonitoring((await Native.getItem('monitoring')) !== 'false');
  })(); }, []);

  const logout = async () => { await api.setToken(null); reset('splash'); };

  const toggleMonitoring = (v: boolean) => {
    // Turning protection OFF needs the location code and alerts the partner.
    if (!v) {
      gate.ask('Turn off protection', LOCATION_OFF_CODE, async () => {
        setMonitoring(false);
        await Native.setItem('monitoring', 'false');
        await Native.setMonitoring(false);
        const deviceId = await Native.getItem('deviceId');
        if (deviceId) api.post('/tamper', { deviceId, kind: 'permission_revoked' }).catch(() => {});
        setMsg('Protection paused. Your partner was notified.');
      });
    } else {
      setMonitoring(true);
      Native.setItem('monitoring', 'true');
      Native.setMonitoring(true);
    }
  };

  // Turning location off requires code 000000; partner is notified by the watcher.
  const turnOffLocation = () => gate.ask('Turn off location', LOCATION_OFF_CODE, () => {
    Native.openLocationSettings();
  });

  // Deleting / uninstalling requires code 06072004.
  const deleteAccount = () => gate.ask('Delete account', DELETE_CODE, async () => {
    try { await api.del('/me', { code: DELETE_CODE }); await api.setToken(null); Native.setMonitoring(false); Native.removeDeviceAdmin(); reset('splash'); }
    catch (e: any) { setErr(e.message); }
  });

  const allowUninstall = () => gate.ask('Allow uninstall', DELETE_CODE, () => {
    Native.removeDeviceAdmin();
    setMsg('Device admin removed. The app can now be uninstalled.');
    Native.getPermissions().then(setPerms);
  });

  const unpair = () => gate.ask('Disconnect couple', DELETE_CODE, async () => {
    try { await api.del('/couples/me'); setMsg('Disconnected.'); } catch (e: any) { setErr(e.message); }
  });

  return (
    <Screen>
      {gate.node}
      <TouchableOpacity onPress={back}><Text style={{ color: colors.primary, marginBottom: 10 }}>‹ Back</Text></TouchableOpacity>
      <H1>Settings</H1>
      <Sub>{user?.name} · {user?.email} · {user?.role === 'primary' ? 'Primary owner' : 'Partner'}</Sub>
      {err ? <Banner text={err} tone="error" /> : null}
      {msg ? <Banner text={msg} tone="success" /> : null}

      <Card>
        <H2>Protection</H2>
        <Row title="Monitoring & location sharing" desc="Keeps limits enforced and location shared. Turning off needs code 000000."
          right={<Switch value={monitoring} onValueChange={toggleMonitoring} trackColor={{ true: colors.primary }} />} />
        <Row title="Turn off location" desc="Opens system location settings. Code 000000 required; partner is notified." onPress={turnOffLocation} danger />
      </Card>

      <Card>
        <H2>Permissions</H2>
        <Row title="Usage access" right={<Pill text={perms?.usageAccess ? 'On' : 'Off'} color={perms?.usageAccess ? colors.accent : colors.danger} />} onPress={Native.openUsageSettings} />
        <Row title="Accessibility (blocking)" right={<Pill text={perms?.accessibility ? 'On' : 'Off'} color={perms?.accessibility ? colors.accent : colors.danger} />} onPress={Native.openAccessibilitySettings} />
        <Row title="Device admin (anti-uninstall)" right={<Pill text={perms?.deviceAdmin ? 'On' : 'Off'} color={perms?.deviceAdmin ? colors.accent : colors.danger} />} onPress={Native.requestDeviceAdmin} />
        <Row title="Allow uninstall" desc="Removes anti-uninstall protection. Code 06072004 required." onPress={allowUninstall} danger />
        <Row title="Notifications" onPress={Native.openAppNotificationSettings} />
        <Row title="Battery optimization" onPress={Native.openBatterySettings} />
      </Card>

      <Card>
        <H2>Couple</H2>
        <Row title="Connection" desc={couple?.status === 'connected' ? 'Connected' : 'Not paired'} right={<Pill text={couple?.status === 'connected' ? 'Linked' : 'Open'} color={colors.primary} />} />
        <Row title="Disconnect couple" desc="Unpairs both devices. Code 06072004 required." onPress={unpair} danger />
      </Card>

      <Card>
        <H2>Account</H2>
        <Row title="Log out" onPress={logout} />
        <Row title="Delete account" desc="Removes your data and unpairs. Code 06072004 required." onPress={deleteAccount} danger />
      </Card>

      <Text style={[font.small, { textAlign: 'center', marginTop: 4 }]}>Together · private, two-person wellbeing</Text>
    </Screen>
  );
};
