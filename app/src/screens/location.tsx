import React, { useState, useEffect, useCallback, useRef } from 'react';
import { View, Text, TouchableOpacity, AppState, Linking } from 'react-native';
import { WebView as RNWebView } from 'react-native-webview';
const WebView: any = RNWebView;
import { Screen, Card, Button, H1, H2, Sub, Banner, Pill } from '../ui';
import { colors, font, radius } from '../theme';
import { api } from '../api';
import { useApp } from '../store';
import { Native } from '../native';
import { GEOFENCE_RADIUS_M } from '../codes';

function ago(ts?: number | null) {
  if (!ts) return 'never';
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  return `${Math.round(s / 3600)}h ago`;
}

// Self-contained Leaflet + OpenStreetMap page. No API key required. We update the
// marker from RN by injecting setPos(lat,lng,label).
const MAP_HTML = `<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"/>
<style>html,body,#m{height:100%;margin:0;background:#171B22}.leaflet-tile{filter:brightness(0.85)}</style></head>
<body><div id="m"></div>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<script>
var map=L.map('m',{zoomControl:true,attributionControl:false}).setView([20,0],2);
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19}).addTo(map);
var marker=null, circle=null, done=false;
function setPos(lat,lng,label,radius){
  if(marker){marker.setLatLng([lat,lng]);}else{marker=L.marker([lat,lng]).addTo(map);}
  marker.bindPopup(label);
  if(radius){ if(circle){circle.setLatLng([lat,lng]);circle.setRadius(radius);}else{circle=L.circle([lat,lng],{radius:radius,color:'#7C6CF0',fillColor:'#7C6CF0',fillOpacity:0.12}).addTo(map);} }
  if(!done){map.setView([lat,lng],16);done=true;}
}
window.ReactNativeWebView&&window.ReactNativeWebView.postMessage('ready');
</script></body></html>`;

export const LocationScreen: React.FC = () => {
  const { back, user } = useApp();
  const [devices, setDevices] = useState<any[]>([]);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const webRef = useRef<any>(null);
  const ready = useRef(false);

  const load = useCallback(async () => {
    try {
      const r = await api.get('/location/status');
      setDevices(r.devices || []);
      const partner = (r.devices || []).find((d: any) => d.userId !== user?.uid && d.lastLat != null);
      if (partner && ready.current && webRef.current) {
        const label = `${partner.name || 'Partner'} · ${ago(partner.lastLocationAt)}`;
        webRef.current.injectJavaScript(`setPos(${partner.lastLat},${partner.lastLng},${JSON.stringify(label)},${partner.radiusMeters || 15});true;`);
      }
    } catch (e: any) { setErr(e.message); }
  }, [user]);

  useEffect(() => {
    load();
    const t = setInterval(load, 5000); // live refresh
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') load(); });
    return () => { clearInterval(t); sub.remove(); };
  }, [load]);

  const setAnchorHere = async () => {
    setErr(''); setMsg('');
    const perms = await Native.getPermissions();
    if (!perms.location || !perms.locationServicesOn) { setErr('Turn on location and grant the permission first.'); Native.openLocationSettings(); return; }
    const deviceId = await Native.getItem('deviceId');
    try {
      const r = await api.get('/location/status');
      const mine = (r.devices || []).find((d: any) => d.deviceId === deviceId && d.lastLat != null);
      if (!mine) { setErr('No location fix yet. Wait a few seconds with location on, then try again.'); return; }
      await api.post('/location/anchor', { deviceId, lat: mine.lastLat, lng: mine.lastLng, radiusMeters: GEOFENCE_RADIUS_M });
      setMsg('Safe area set to your current location (50 m radius).');
      load();
    } catch (e: any) { setErr(e.message); }
  };

  const mine = devices.filter((d) => d.userId === user?.uid);
  const partner = devices.filter((d) => d.userId !== user?.uid);
  const partnerFix = partner.find((d) => d.lastLat != null);

  const DevCard = (d: any, isMine: boolean) => (
    <Card key={d.deviceId}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <H2>{isMine ? 'Your device' : d.name || 'Partner'}</H2>
        <Pill text={d.online ? '● Online' : '○ Offline'} color={d.online ? colors.accent : colors.danger} />
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
        {d.hasAnchor ? <Pill text={d.geofenceState === 'outside' ? `Away (${d.lastDistanceMeters ?? '?'} m)` : 'In safe area'} color={d.geofenceState === 'outside' ? colors.warn : colors.accent} />
          : <Pill text="No safe area set" color={colors.textFaint} />}
        {d.locationOff ? <Pill text="Location off" color={colors.danger} /> : null}
        {d.batteryLevel != null ? <Pill text={`Battery ${d.batteryLevel}%`} color={colors.textDim} /> : null}
      </View>
      <Text style={[font.small, { marginTop: 10 }]}>Location {ago(d.lastLocationAt)} · heartbeat {ago(d.lastHeartbeatAt)}</Text>
      <Text style={[font.small, { marginTop: 2 }]}>Radius {d.radiusMeters} m{d.lastLat != null ? ` · ${d.lastLat.toFixed(5)}, ${d.lastLng.toFixed(5)}` : ''}</Text>
    </Card>
  );

  return (
    <Screen>
      <TouchableOpacity onPress={back}><Text style={{ color: colors.primary, marginBottom: 10 }}>‹ Back</Text></TouchableOpacity>
      <H1>Live location</H1>
      <Sub>Your partner's position updates live. If they leave the 50 m safe area — or their phone goes offline (data, airplane, or power off) — you're notified.</Sub>
      {err ? <Banner text={err} tone="error" /> : null}
      {msg ? <Banner text={msg} tone="success" /> : null}

      <View style={{ height: 300, borderRadius: radius.lg, overflow: 'hidden', borderWidth: 1, borderColor: colors.border, marginBottom: 14 }}>
        <WebView
          ref={webRef}
          originWhitelist={['*']}
          source={{ html: MAP_HTML }}
          onMessage={() => { ready.current = true; load(); }}
          style={{ backgroundColor: colors.surface }}
        />
        {!partnerFix ? (
          <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface + 'E6' }}>
            <Text style={font.dim}>Waiting for your partner's location…</Text>
          </View>
        ) : null}
      </View>

      {partnerFix ? (
        <Button title="Open in Maps app" variant="ghost"
          onPress={() => Linking.openURL(`geo:${partnerFix.lastLat},${partnerFix.lastLng}?q=${partnerFix.lastLat},${partnerFix.lastLng}(${encodeURIComponent(partnerFix.name || 'Partner')})`)
            .catch(() => Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${partnerFix.lastLat},${partnerFix.lastLng}`))}
          style={{ marginBottom: 14 }} />
      ) : null}

      {partner.map((d) => DevCard(d, false))}
      {partner.length === 0 ? <Card><Text style={font.dim}>Partner device not reporting yet.</Text></Card> : null}
      {mine.map((d) => DevCard(d, true))}
      <Button title="Set my current spot as safe area" onPress={setAnchorHere} />
      <Text style={[font.small, { textAlign: 'center', marginTop: 10 }]}>Turning location off alerts your partner, and is password-protected in Settings.</Text>
    </Screen>
  );
};
