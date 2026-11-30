const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { createApp } = require('./app');
const { createStore } = require('./store');
const { seed } = require('./seed');

// Secrets: use env vars in production; otherwise generate once and keep them in
// data/secrets.json so sessions survive restarts.
function loadSecrets() {
  if (process.env.JWT_SECRET && process.env.OTP_PEPPER) {
    return { jwtSecret: process.env.JWT_SECRET, otpPepper: process.env.OTP_PEPPER };
  }
  const file = path.join(__dirname, '..', 'data', 'secrets.json');
  if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'));
  const s = { jwtSecret: crypto.randomBytes(48).toString('hex'), otpPepper: crypto.randomBytes(48).toString('hex') };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(s), { mode: 0o600 });
  return s;
}

const { store, admin } = createStore();
const app = createApp({ store, admin, enableMonitors: true, ...loadSecrets() });
const port = Number(process.env.PORT) || 4000;
seed(store).catch((e) => console.warn('[seed]', e.message));
app.listen(port, '0.0.0.0', () => {
  const nets = Object.values(require('os').networkInterfaces()).flat()
    .filter((n) => n && n.family === 'IPv4' && !n.internal).map((n) => `http://${n.address}:${port}`);
  console.log(`Together backend listening on port ${port}`);
  if (nets.length) console.log(`Enter one of these as the server address in the app:\n  ${nets.join('\n  ')}`);
});
