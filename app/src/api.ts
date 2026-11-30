import { Native } from './native';

// Lightweight API client. Token + server URL persist in native secure storage so
// the background service can reuse them. Falls back to a default LAN server URL
// that the user can change on the login screen.
let token: string | null = null;
let serverUrl = 'http://10.0.2.2:4000'; // Android emulator -> host machine

export const api = {
  async init() {
    token = await Native.getItem('token');
    const saved = await Native.getItem('serverUrl');
    if (saved) serverUrl = saved;
  },
  getServerUrl() { return serverUrl; },
  async setServerUrl(url: string) {
    serverUrl = url.trim().replace(/\/+$/, '');
    await Native.setItem('serverUrl', serverUrl);
  },
  getToken() { return token; },
  async setToken(t: string | null) {
    token = t;
    await Native.setItem('token', t);
  },

  async req(method: string, path: string, body?: any): Promise<any> {
    let res: Response;
    try {
      res = await fetch(serverUrl + path, {
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch (e: any) {
      throw new Error(`Can't reach the server at ${serverUrl}. Check the address and that your phone is on the same network.`);
    }
    let json: any = null;
    try { json = await res.json(); } catch {}
    if (!res.ok) throw new Error((json && json.error) || `Request failed (${res.status})`);
    return json;
  },

  get(p: string) { return this.req('GET', p); },
  post(p: string, b?: any) { return this.req('POST', p, b); },
  put(p: string, b?: any) { return this.req('PUT', p, b); },
  patch(p: string, b?: any) { return this.req('PATCH', p, b); },
  del(p: string, b?: any) { return this.req('DELETE', p, b); },
};
