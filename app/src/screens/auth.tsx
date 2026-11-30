import React, { useState } from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { Screen, Card, Button, Input, H1, Sub, Banner } from '../ui';
import { colors, font } from '../theme';
import { api } from '../api';
import { useApp } from '../store';
import { Native } from '../native';

export const Welcome: React.FC = () => {
  const { go } = useApp();
  return (
    <Screen>
      <View style={{ marginTop: 60, marginBottom: 40 }}>
        <View style={{ width: 64, height: 64, borderRadius: 20, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', marginBottom: 24 }}>
          <Text style={{ fontSize: 30 }}>💜</Text>
        </View>
        <H1>Together</H1>
        <Text style={[font.dim, { fontSize: 16, lineHeight: 24, marginTop: 8 }]}>
          A private space for two. Set shared screen-time limits, stay connected, and unlock with each other's help.
        </Text>
      </View>
      <Button title="Log in" onPress={() => go('login')} />
      <Button title="Create an account" variant="ghost" onPress={() => go('register')} style={{ marginTop: 12 }} />
      <Text style={[font.small, { textAlign: 'center', marginTop: 24 }]}>For two people only. No feeds, no strangers.</Text>
    </Screen>
  );
};

export const Login: React.FC = () => {
  const { reset, go } = useApp();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [server, setServer] = useState(api.getServerUrl());
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async () => {
    setErr(''); setLoading(true);
    try {
      await api.setServerUrl(server);
      const { token, user } = await api.post('/auth/login', { email: email.trim(), password });
      await api.setToken(token);
      reset('splash'); // splash re-evaluates where to go next
    } catch (e: any) { setErr(e.message); } finally { setLoading(false); }
  };

  return (
    <Screen>
      <View style={{ marginTop: 40 }}><H1>Welcome back</H1><Sub>Log in with the credentials you were given.</Sub></View>
      {err ? <Banner text={err} tone="error" /> : null}
      <Card>
        <Input label="Server address" value={server} onChangeText={setServer} placeholder="http://192.168.x.x:4000" keyboardType="url" />
        <Input label="Name or email" value={email} onChangeText={setEmail} placeholder="Saurabh or you@example.com" autoFocus />
        <Input label="Password" value={password} onChangeText={setPassword} placeholder="••••••••" secureTextEntry />
        <Button title="Log in" onPress={submit} loading={loading} />
      </Card>
      <TouchableOpacity onPress={() => go('register')}><Text style={[font.dim, { textAlign: 'center' }]}>No account? Create one</Text></TouchableOpacity>
    </Screen>
  );
};

export const Register: React.FC = () => {
  const { reset } = useApp();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [server, setServer] = useState(api.getServerUrl());
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async () => {
    setErr(''); setLoading(true);
    try {
      await api.setServerUrl(server);
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const { token } = await api.post('/auth/register', { name: name.trim(), email: email.trim(), password, timezone: tz });
      await api.setToken(token);
      reset('splash');
    } catch (e: any) { setErr(e.message); } finally { setLoading(false); }
  };

  return (
    <Screen>
      <View style={{ marginTop: 40 }}><H1>Create account</H1><Sub>You'll pair with your partner in the next step.</Sub></View>
      {err ? <Banner text={err} tone="error" /> : null}
      <Card>
        <Input label="Server address" value={server} onChangeText={setServer} placeholder="http://192.168.x.x:4000" keyboardType="url" />
        <Input label="Your name" value={name} onChangeText={setName} placeholder="Alex" autoCapitalize="words" />
        <Input label="Email" value={email} onChangeText={setEmail} placeholder="you@example.com" keyboardType="email-address" />
        <Input label="Password" value={password} onChangeText={setPassword} placeholder="At least 8 characters" secureTextEntry />
        <Button title="Create account" onPress={submit} loading={loading} />
      </Card>
    </Screen>
  );
};
