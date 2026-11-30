const crypto = require('crypto');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const rateLimit = require('express-rate-limit');

const INVITE_TTL_MS = 24 * 60 * 60 * 1000; // invitation codes live 24h
const OTP_TTL_MS = 5 * 60 * 1000; // OTPs live 5 minutes
const OTP_MAX_ATTEMPTS = 5;
const UNLOCK_REQ_WINDOW_MS = 15 * 60 * 1000;
const UNLOCK_REQ_MAX = 5; // per user per window
const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I

const now = () => Date.now();
const id = () => crypto.randomUUID();

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const fail = (status, message) => {
  throw new HttpError(status, message);
};
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function publicUser(u) {
  if (!u) return null;
  return {
    uid: u.uid, name: u.name, email: u.email, profileImage: u.profileImage || null,
    coupleId: u.coupleId || null, role: u.role || null, timezone: u.timezone || null,
    createdAt: u.createdAt,
  };
}

function createApp({ store, admin = null, jwtSecret, otpPepper, ...options }) {
  if (!jwtSecret || !otpPepper) throw new Error('jwtSecret and otpPepper are required');
  const app = express();
  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(cors());
  app.use(express.json({ limit: '256kb' }));

  // Ephemeral OTP inbox: OTPs are never written to the database in plaintext.
  // They are held in memory only until the primary owner's device pulls them
  // (or a push is sent via FCM), and dropped on expiry.
  const otpInbox = new Map(); // userId -> [{ requestId, otp, ... }]

  // ---------- helpers ----------
  const hashOtp = (otp, salt) =>
    crypto.createHmac('sha256', otpPepper).update(`${salt}:${otp}`).digest('hex');

  function inviteCode() {
    let s = '';
    for (let i = 0; i < 6; i++) s += INVITE_ALPHABET[crypto.randomInt(INVITE_ALPHABET.length)];
    return s;
  }

  async function logActivity(coupleId, userId, type, message) {
    if (!coupleId) return;
    const a = { id: id(), coupleId, userId, type, message, createdAt: now() };
    await store.set('activity', a.id, a);
  }

  async function pushToUser(userId, title, body, data = {}) {
    if (!admin) return;
    const devices = await store.find('devices', { userId });
    for (const d of devices) {
      if (!d.notificationToken) continue;
      try {
        await admin.messaging().send({
          token: d.notificationToken,
          notification: { title, body },
          data: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, String(v)])),
        });
      } catch (e) {
        console.warn('[fcm] send failed', e.code || e.message);
      }
    }
  }

  // Non-sensitive notifications are persisted until the user's device pulls them.
  async function notify(userId, type, title, body) {
    const n = { id: id(), userId, type, title, body, createdAt: now(), delivered: false };
    await store.set('notifications', n.id, n);
    await pushToUser(userId, title, body, { type });
  }

  async function getCoupleFor(user) {
    if (!user.coupleId) return null;
    return store.get('couples', user.coupleId);
  }

  function isMember(couple, uid) {
    return couple && (couple.primaryUserId === uid || couple.partnerUserId === uid);
  }

  function partnerIdOf(couple, uid) {
    if (!couple) return null;
    return couple.primaryUserId === uid ? couple.partnerUserId : couple.primaryUserId;
  }

  // A user may read their own data or their partner's (same couple) only.
  async function resolveTargetUser(req) {
    const target = req.query.userId || req.user.uid;
    if (target === req.user.uid) return req.user;
    const couple = await getCoupleFor(req.user);
    if (!isMember(couple, target)) fail(403, 'Not allowed to view this user');
    const u = await store.get('users', target);
    if (!u) fail(404, 'User not found');
    return u;
  }

  const restrictionId = (userId, appId) =>
    `${userId}_${String(appId).replace(/[^a-zA-Z0-9._-]/g, '_')}`;

  async function statusFor(userId, date) {
    const restrictions = await store.find('appRestrictions', { userId });
    const usage = date ? await store.find('usageRecords', { userId, date }) : [];
    const unlocks = (await store.find('unlockRequests', { userId, status: 'approved' }))
      .filter((u) => u.unlockUntil > now());
    return restrictions.map((r) => {
      const rec = usage.find((u) => u.applicationId === r.applicationId);
      const usedMs = rec ? rec.usageDuration : 0;
      const limitMs = r.dailyLimit * 60000;
      const unlock = unlocks.find((u) => u.applicationId === r.applicationId);
      let status = 'active';
      if (!r.isEnabled) status = 'disabled';
      else if (unlock) status = 'unlocked';
      else if (usedMs >= limitMs) status = 'restricted';
      else if (usedMs >= limitMs * 0.8) status = 'approaching';
      return {
        ...r,
        usedMs,
        remainingMs: Math.max(0, limitMs - usedMs),
        status,
        unlockUntil: unlock ? unlock.unlockUntil : null,
      };
    });
  }

  // ---------- auth ----------
  const sign = (u) => jwt.sign({ uid: u.uid }, jwtSecret, { expiresIn: '30d' });

  const auth = wrap(async (req, _res, next) => {
    const h = req.headers.authorization || '';
    const token = h.startsWith('Bearer ') ? h.slice(7) : null;
    if (!token) fail(401, 'Missing token');
    let payload;
    try {
      payload = jwt.verify(token, jwtSecret);
    } catch {
      fail(401, 'Invalid or expired session');
    }
    const user = await store.get('users', payload.uid);
    if (!user) fail(401, 'Account no longer exists');
    req.user = user;
    next();
  });

  const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false });
  const verifyLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false,
    keyGenerator: (req) => req.user?.uid || req.ip,
    message: { error: 'Too many OTP attempts. Try again later.' },
  });

  app.get('/health', (_req, res) => res.json({ ok: true, service: 'together', time: now() }));

  app.post('/auth/register', authLimiter, wrap(async (req, res) => {
    const name = String(req.body.name || '').trim();
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    if (!name || name.length > 60) fail(400, 'Please enter your name');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fail(400, 'Please enter a valid email');
    if (password.length < 8) fail(400, 'Password must be at least 8 characters');
    const existing = await store.find('users', { email });
    if (existing.length) fail(409, 'An account with this email already exists');
    const u = {
      uid: id(), name, email, passwordHash: await bcrypt.hash(password, 10),
      profileImage: null, coupleId: null, role: null,
      timezone: req.body.timezone || null, createdAt: now(),
    };
    await store.set('users', u.uid, u);
    res.status(201).json({ token: sign(u), user: publicUser(u) });
  }));

  app.post('/auth/login', authLimiter, wrap(async (req, res) => {
    // Accept either an email or a display name (case-insensitive) as the identifier.
    const identifier = String(req.body.email || req.body.name || req.body.username || '').trim();
    const lower = identifier.toLowerCase();
    let [u] = await store.find('users', { email: lower });
    if (!u) {
      const all = await store.find('users', {});
      u = all.find((x) => (x.name || '').toLowerCase() === lower) || null;
    }
    const ok = u && (await bcrypt.compare(String(req.body.password || ''), u.passwordHash));
    if (!ok) fail(401, 'Incorrect name/email or password');
    res.json({ token: sign(u), user: publicUser(u) });
  }));

  app.get('/me', auth, (req, res) => res.json({ user: publicUser(req.user) }));

  app.patch('/me', auth, wrap(async (req, res) => {
    const patch = {};
    if (req.body.name !== undefined) {
      const n = String(req.body.name).trim();
      if (!n || n.length > 60) fail(400, 'Invalid name');
      patch.name = n;
    }
    if (req.body.profileImage !== undefined) patch.profileImage = String(req.body.profileImage).slice(0, 32);
    if (req.body.timezone !== undefined) patch.timezone = String(req.body.timezone).slice(0, 64);
    const u = await store.update('users', req.user.uid, patch);
    res.json({ user: publicUser(u) });
  }));

  async function unpair(user, reason) {
    const couple = await getCoupleFor(user);
    if (!couple) return;
    const other = partnerIdOf(couple, user.uid);
    for (const uid of [couple.primaryUserId, couple.partnerUserId].filter(Boolean)) {
      await store.update('users', uid, { coupleId: null, role: null });
    }
    for (const r of await store.find('unlockRequests', { coupleId: couple.coupleId, status: 'pending' })) {
      await store.update('unlockRequests', r.requestId, { status: 'cancelled' });
    }
    for (const a of await store.find('activity', { coupleId: couple.coupleId })) await store.del('activity', a.id);
    await store.del('couples', couple.coupleId);
    if (other) await notify(other, 'unpaired', 'Couple disconnected', `${user.name} ${reason}.`);
  }

  app.delete('/me', auth, wrap(async (req, res) => {
    // Account/app removal is gated by a fixed shared code (not a real OTP send).
    if (String(req.body.code || '') !== (options.deleteCode || '06072004')) fail(403, 'Incorrect deletion code');
    const u = req.user;
    await unpair(u, 'deleted their account');
    for (const col of ['devices', 'appRestrictions', 'usageRecords', 'unlockRequests', 'notifications']) {
      for (const d of await store.find(col, { userId: u.uid })) {
        const key = d.deviceId || d.restrictionId || d.recordId || d.requestId || d.id;
        if (col === 'unlockRequests') {
          for (const o of await store.find('otpRecords', { requestId: d.requestId })) await store.del('otpRecords', o.otpId);
        }
        await store.del(col, key);
      }
    }
    otpInbox.delete(u.uid);
    await store.del('users', u.uid);
    res.json({ ok: true });
  }));

  // ---------- devices ----------
  app.post('/devices', auth, wrap(async (req, res) => {
    const deviceId = String(req.body.deviceId || '').slice(0, 128);
    if (!deviceId) fail(400, 'deviceId required');
    const existing = await store.get('devices', deviceId);
    if (existing && existing.userId !== req.user.uid) {
      // A device belongs to one account at a time; re-registering moves it.
      await store.del('devices', deviceId);
    }
    const permissions = {
      usageAccess: !!req.body.permissions?.usageAccess,
      accessibility: !!req.body.permissions?.accessibility,
      notifications: !!req.body.permissions?.notifications,
    };
    const d = {
      deviceId, userId: req.user.uid,
      platform: ['android', 'ios'].includes(req.body.platform) ? req.body.platform : 'android',
      model: String(req.body.model || '').slice(0, 80),
      permissions,
      notificationToken: req.body.notificationToken ? String(req.body.notificationToken).slice(0, 4096) : null,
      lastActiveAt: now(),
      registeredAt: existing?.registeredAt || now(),
    };
    await store.set('devices', deviceId, d);

    // Alert when a previously granted enforcement permission is switched off.
    const prev = existing && existing.userId === req.user.uid ? existing.permissions : null;
    const lost = prev && ((prev.accessibility && !permissions.accessibility) || (prev.usageAccess && !permissions.usageAccess));
    if (lost) {
      await notify(req.user.uid, 'permission', 'Permission disabled',
        'Together can no longer track or restrict apps on this device. Re-enable it in Settings.');
      const couple = await getCoupleFor(req.user);
      const other = partnerIdOf(couple, req.user.uid);
      if (other) {
        await notify(other, 'permission', 'Partner permission disabled',
          `${req.user.name} turned off a permission Together needs to enforce limits.`);
      }
      await logActivity(req.user.coupleId, req.user.uid, 'permission', `${req.user.name} disabled a device permission`);
    }
    res.json({ device: d });
  }));

  app.get('/devices', auth, wrap(async (req, res) => {
    const target = await resolveTargetUser(req);
    const devices = await store.find('devices', { userId: target.uid });
    res.json({ devices: devices.map(({ notificationToken, ...d }) => d) });
  }));

  // ---------- couples ----------
  async function coupleView(couple, viewerId) {
    const members = [];
    for (const uid of [couple.primaryUserId, couple.partnerUserId].filter(Boolean)) {
      const u = await store.get('users', uid);
      if (u) {
        const devices = await store.find('devices', { userId: uid });
        members.push({ ...publicUser(u), devices: devices.map(({ notificationToken, ...d }) => d) });
      }
    }
    const isPrimary = couple.primaryUserId === viewerId;
    return {
      coupleId: couple.coupleId,
      primaryUserId: couple.primaryUserId,
      partnerUserId: couple.partnerUserId || null,
      status: couple.partnerUserId ? 'connected' : 'waiting',
      // Only the owner sees the invitation code, and only while it is still usable.
      invitationCode: isPrimary && !couple.partnerUserId ? couple.invitationCode : null,
      invitationExpiry: isPrimary && !couple.partnerUserId ? couple.invitationExpiry : null,
      settings: couple.settings,
      members,
      createdAt: couple.createdAt,
      pairedAt: couple.pairedAt || null,
    };
  }

  app.post('/couples', auth, wrap(async (req, res) => {
    if (req.user.coupleId) fail(409, 'You are already part of a couple');
    const couple = {
      coupleId: id(), primaryUserId: req.user.uid, partnerUserId: null,
      invitationCode: inviteCode(), invitationExpiry: now() + INVITE_TTL_MS, invitationUsed: false,
      settings: { unlockMinutes: 60, partnerCanEditLimits: true },
      createdAt: now(),
    };
    await store.set('couples', couple.coupleId, couple);
    await store.update('users', req.user.uid, { coupleId: couple.coupleId, role: 'primary' });
    res.status(201).json({ couple: await coupleView(couple, req.user.uid) });
  }));

  app.post('/couples/invite', auth, wrap(async (req, res) => {
    const couple = await getCoupleFor(req.user);
    if (!couple) fail(404, 'No couple found');
    if (couple.primaryUserId !== req.user.uid) fail(403, 'Only the primary account owner can manage invitations');
    if (couple.partnerUserId) fail(409, 'Your couple is already complete');
    const updated = await store.update('couples', couple.coupleId, {
      invitationCode: inviteCode(), invitationExpiry: now() + INVITE_TTL_MS, invitationUsed: false,
    });
    res.json({ couple: await coupleView(updated, req.user.uid) });
  }));

  app.post('/couples/join', auth, authLimiter, wrap(async (req, res) => {
    if (req.user.coupleId) fail(409, 'You are already part of a couple');
    const code = String(req.body.code || '').trim().toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(code)) fail(400, 'Invitation codes are 6 characters');
    const [couple] = await store.find('couples', { invitationCode: code });
    if (!couple || couple.invitationUsed) fail(404, 'This invitation code is not valid');
    if (couple.invitationExpiry < now()) fail(410, 'This invitation code has expired. Ask your partner for a new one.');
    if (couple.partnerUserId) fail(409, 'This couple already has two members');
    if (couple.primaryUserId === req.user.uid) fail(400, 'You cannot join your own couple');
    const updated = await store.update('couples', couple.coupleId, {
      partnerUserId: req.user.uid, invitationUsed: true, invitationCode: null, pairedAt: now(),
    });
    await store.update('users', req.user.uid, { coupleId: couple.coupleId, role: 'partner' });
    await notify(couple.primaryUserId, 'paired', 'Partner connected', `${req.user.name} joined your couple.`);
    await notify(req.user.uid, 'paired', 'Pairing successful', 'You are now connected with your partner.');
    await logActivity(couple.coupleId, req.user.uid, 'paired', `${req.user.name} joined the couple`);
    res.json({ couple: await coupleView(updated, req.user.uid) });
  }));

  app.get('/couples/me', auth, wrap(async (req, res) => {
    const couple = await getCoupleFor(req.user);
    res.json({ couple: couple ? await coupleView(couple, req.user.uid) : null });
  }));

  app.patch('/couples/settings', auth, wrap(async (req, res) => {
    const couple = await getCoupleFor(req.user);
    if (!couple) fail(404, 'No couple found');
    if (couple.primaryUserId !== req.user.uid) fail(403, 'Only the primary account owner can change shared settings');
    const s = { ...couple.settings };
    if (req.body.unlockMinutes !== undefined) {
      const m = Number(req.body.unlockMinutes);
      if (!Number.isInteger(m) || m < 1 || m > 60) fail(400, 'Unlock duration must be 1–60 minutes');
      s.unlockMinutes = m;
    }
    if (req.body.partnerCanEditLimits !== undefined) s.partnerCanEditLimits = !!req.body.partnerCanEditLimits;
    const updated = await store.update('couples', couple.coupleId, { settings: s });
    const other = partnerIdOf(couple, req.user.uid);
    if (other) await notify(other, 'settings', 'Settings updated', `${req.user.name} updated your shared settings.`);
    await logActivity(couple.coupleId, req.user.uid, 'settings', `${req.user.name} updated shared settings`);
    res.json({ couple: await coupleView(updated, req.user.uid) });
  }));

  app.delete('/couples/me', auth, wrap(async (req, res) => {
    if (!req.user.coupleId) fail(404, 'You are not part of a couple');
    await unpair(req.user, 'disconnected the couple');
    res.json({ ok: true });
  }));

  // ---------- restrictions ----------
  app.get('/restrictions', auth, wrap(async (req, res) => {
    const target = await resolveTargetUser(req);
    res.json({ restrictions: await statusFor(target.uid, req.query.date) });
  }));

  // Replaces the caller's restriction list. Partners without edit rights may only
  // tighten limits (add apps, lower limits) — never loosen them.
  app.put('/restrictions', auth, wrap(async (req, res) => {
    const apps = Array.isArray(req.body.apps) ? req.body.apps : fail(400, 'apps must be an array');
    if (apps.length > 200) fail(400, 'Too many apps');
    const couple = await getCoupleFor(req.user);
    const restricted = couple && couple.primaryUserId !== req.user.uid && !couple.settings.partnerCanEditLimits;
    const current = await store.find('appRestrictions', { userId: req.user.uid });
    const byApp = new Map(current.map((r) => [r.applicationId, r]));
    const next = new Map();
    for (const a of apps) {
      const applicationId = String(a.applicationId || '').slice(0, 200);
      if (!applicationId) fail(400, 'applicationId required');
      const dailyLimit = Math.round(Number(a.dailyLimit));
      if (!Number.isFinite(dailyLimit) || dailyLimit < 1 || dailyLimit > 24 * 60) fail(400, 'Daily limit must be 1–1440 minutes');
      next.set(applicationId, {
        applicationId, applicationName: String(a.applicationName || applicationId).slice(0, 100),
        dailyLimit, isEnabled: a.isEnabled !== false,
      });
    }
    if (restricted) {
      for (const [appId, old] of byApp) {
        const n = next.get(appId);
        if (old.isEnabled && (!n || !n.isEnabled)) fail(403, `Your shared settings don't allow removing ${old.applicationName}`);
        if (n && old.isEnabled && n.dailyLimit > old.dailyLimit) fail(403, `Your shared settings don't allow raising the ${old.applicationName} limit`);
      }
    }
    for (const [appId, old] of byApp) {
      if (!next.has(appId)) await store.del('appRestrictions', old.restrictionId);
    }
    for (const n of next.values()) {
      const rid = restrictionId(req.user.uid, n.applicationId);
      await store.set('appRestrictions', rid, {
        restrictionId: rid, coupleId: req.user.coupleId || null, userId: req.user.uid, ...n, updatedAt: now(),
      });
    }
    await logActivity(req.user.coupleId, req.user.uid, 'limits', `${req.user.name} updated app limits`);
    res.json({ restrictions: await statusFor(req.user.uid, req.body.date) });
  }));

  // ---------- usage ----------
  app.post('/usage', auth, wrap(async (req, res) => {
    const date = String(req.body.date || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) fail(400, 'date must be YYYY-MM-DD');
    const timezone = String(req.body.timezone || req.user.timezone || 'UTC').slice(0, 64);
    const records = Array.isArray(req.body.records) ? req.body.records.slice(0, 300) : [];
    const restrictions = await store.find('appRestrictions', { userId: req.user.uid });
    for (const r of records) {
      const applicationId = String(r.applicationId || '').slice(0, 200);
      if (!applicationId) continue;
      const usageDuration = Math.max(0, Math.min(86400000, Math.round(Number(r.usageDuration) || 0)));
      const recordId = `${req.user.uid}_${date}_${applicationId}`.replace(/[^a-zA-Z0-9._-]/g, '_');
      const prev = await store.get('usageRecords', recordId);
      const rec = {
        recordId, userId: req.user.uid, applicationId,
        applicationName: String(r.applicationName || prev?.applicationName || applicationId).slice(0, 100),
        usageDuration, date, timezone, updatedAt: now(),
        notifiedApproaching: prev?.notifiedApproaching || false,
        notifiedReached: prev?.notifiedReached || false,
      };
      const limit = restrictions.find((x) => x.applicationId === applicationId && x.isEnabled);
      if (limit) {
        const limitMs = limit.dailyLimit * 60000;
        if (usageDuration >= limitMs && !rec.notifiedReached) {
          rec.notifiedReached = rec.notifiedApproaching = true;
          await notify(req.user.uid, 'limit_reached', `${limit.applicationName} restricted`,
            `You've reached today's ${limit.dailyLimit} min limit. Request an unlock if you need more time.`);
          await logActivity(req.user.coupleId, req.user.uid, 'restricted', `${limit.applicationName} reached its limit for ${req.user.name}`);
        } else if (usageDuration >= limitMs * 0.8 && !rec.notifiedApproaching) {
          rec.notifiedApproaching = true;
          const left = Math.max(1, Math.round((limitMs - usageDuration) / 60000));
          await notify(req.user.uid, 'limit_approaching', `${limit.applicationName}: ${left} min left`,
            `You're close to today's ${limit.dailyLimit} min limit.`);
        }
      }
      await store.set('usageRecords', recordId, rec);
    }
    if (req.body.totalScreenTime !== undefined) {
      const recordId = `${req.user.uid}_${date}___total__`;
      await store.set('usageRecords', recordId, {
        recordId, userId: req.user.uid, applicationId: '__total__', applicationName: 'Total',
        usageDuration: Math.max(0, Math.min(86400000, Math.round(Number(req.body.totalScreenTime) || 0))),
        date, timezone, updatedAt: now(),
      });
    }
    if (timezone !== req.user.timezone) await store.update('users', req.user.uid, { timezone });
    res.json({ restrictions: await statusFor(req.user.uid, date) });
  }));

  app.get('/usage', auth, wrap(async (req, res) => {
    const target = await resolveTargetUser(req);
    const days = Math.min(60, Math.max(1, Number(req.query.days) || 7));
    const all = await store.find('usageRecords', { userId: target.uid });
    const dates = [...new Set(all.map((r) => r.date))].sort().slice(-days);
    const set = new Set(dates);
    res.json({
      userId: target.uid,
      records: all.filter((r) => set.has(r.date)).map(({ notifiedApproaching, notifiedReached, ...r }) => r),
    });
  }));

  // ---------- OTP unlock ----------
  app.post('/unlock/request', auth, wrap(async (req, res) => {
    const couple = await getCoupleFor(req.user);
    if (!couple) fail(409, 'Connect with your partner before requesting unlocks');
    const applicationId = String(req.body.applicationId || '');
    const [restriction] = await store.find('appRestrictions', { userId: req.user.uid, applicationId });
    if (!restriction || !restriction.isEnabled) fail(404, 'This app is not restricted');

    const recent = (await store.find('unlockRequests', { userId: req.user.uid }))
      .filter((r) => r.createdAt > now() - UNLOCK_REQ_WINDOW_MS);
    if (recent.length >= UNLOCK_REQ_MAX) fail(429, 'Too many unlock requests. Please wait a few minutes.');

    // A new lock/unlock event always invalidates earlier pending OTPs for the app.
    for (const r of await store.find('unlockRequests', { userId: req.user.uid, applicationId, status: 'pending' })) {
      await store.update('unlockRequests', r.requestId, { status: 'cancelled' });
    }

    const otp = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
    const salt = crypto.randomBytes(16).toString('hex');
    const request = {
      requestId: id(), userId: req.user.uid, applicationId,
      applicationName: restriction.applicationName, coupleId: couple.coupleId,
      status: 'pending', createdAt: now(), expiresAt: now() + OTP_TTL_MS, unlockUntil: null,
    };
    await store.set('unlockRequests', request.requestId, request);
    const otpRec = {
      otpId: id(), requestId: request.requestId, hashedOtp: hashOtp(otp, salt), salt,
      expiresAt: request.expiresAt, usedAt: null, attempts: 0,
    };
    await store.set('otpRecords', otpRec.otpId, otpRec);

    // Deliver only to the primary account owner.
    const ownerId = couple.primaryUserId;
    const inbox = (otpInbox.get(ownerId) || []).filter((m) => m.expiresAt > now());
    inbox.push({
      id: id(), type: 'otp', requestId: request.requestId, otp,
      requesterName: req.user.name, applicationName: restriction.applicationName,
      title: `Unlock code for ${req.user.uid === ownerId ? 'you' : req.user.name}`,
      body: `${otp} unlocks ${restriction.applicationName} for ${couple.settings.unlockMinutes} min. Expires in 5 minutes.`,
      createdAt: now(), expiresAt: request.expiresAt,
    });
    otpInbox.set(ownerId, inbox);
    await pushToUser(ownerId, inbox[inbox.length - 1].title, inbox[inbox.length - 1].body, { type: 'otp', requestId: request.requestId });
    await logActivity(couple.coupleId, req.user.uid, 'unlock_request', `${req.user.name} requested to unlock ${restriction.applicationName}`);

    res.status(201).json({
      request: { requestId: request.requestId, applicationId, applicationName: request.applicationName, status: 'pending', expiresAt: request.expiresAt },
    });
  }));

  app.post('/unlock/verify', auth, verifyLimiter, wrap(async (req, res) => {
    const requestId = String(req.body.requestId || '');
    const otp = String(req.body.otp || '').trim();
    const request = await store.get('unlockRequests', requestId);
    if (!request || request.userId !== req.user.uid) fail(404, 'Unlock request not found');
    if (request.status !== 'pending') fail(410, 'This code has already been used or replaced. Request a new one.');
    const [otpRec] = await store.find('otpRecords', { requestId });
    if (!otpRec || otpRec.usedAt) fail(410, 'This code has already been used');
    if (otpRec.expiresAt < now()) {
      await store.update('unlockRequests', requestId, { status: 'expired' });
      await notify(req.user.uid, 'otp_expired', 'Unlock code expired', `The code for ${request.applicationName} expired. Request a new one.`);
      fail(410, 'This code has expired. Request a new one.');
    }
    if (otpRec.attempts >= OTP_MAX_ATTEMPTS) fail(429, 'Too many wrong attempts. Request a new code.');
    const candidate = Buffer.from(hashOtp(otp, otpRec.salt), 'hex');
    const expected = Buffer.from(otpRec.hashedOtp, 'hex');
    if (!/^\d{6}$/.test(otp) || !crypto.timingSafeEqual(candidate, expected)) {
      const attempts = otpRec.attempts + 1;
      await store.update('otpRecords', otpRec.otpId, { attempts });
      if (attempts >= OTP_MAX_ATTEMPTS) {
        await store.update('unlockRequests', requestId, { status: 'expired' });
        fail(429, 'Too many wrong attempts. Request a new code.');
      }
      fail(401, `Incorrect code. ${OTP_MAX_ATTEMPTS - attempts} attempt(s) left.`);
    }
    const couple = await store.get('couples', request.coupleId);
    const minutes = Math.min(60, couple?.settings?.unlockMinutes || 60); // 1 hour cap
    const unlockUntil = now() + minutes * 60000;
    // Single use: mark used and drop the hash so it can never verify again.
    await store.update('otpRecords', otpRec.otpId, { usedAt: now(), hashedOtp: 'used', attempts: otpRec.attempts + 1 });
    await store.update('unlockRequests', requestId, { status: 'approved', unlockUntil, approvedAt: now() });
    if (couple) {
      const inbox = otpInbox.get(couple.primaryUserId);
      if (inbox) otpInbox.set(couple.primaryUserId, inbox.filter((m) => m.requestId !== requestId));
      if (couple.primaryUserId !== req.user.uid) {
        await notify(couple.primaryUserId, 'unlocked', 'Unlock used', `${req.user.name} unlocked ${request.applicationName} for ${minutes} min.`);
      }
    }
    await logActivity(request.coupleId, req.user.uid, 'unlocked', `${req.user.name} unlocked ${request.applicationName} for ${minutes} min`);
    res.json({ ok: true, applicationId: request.applicationId, unlockUntil, minutes });
  }));

  app.get('/unlock/requests', auth, wrap(async (req, res) => {
    const couple = await getCoupleFor(req.user);
    if (!couple) return res.json({ requests: [] });
    const all = (await store.find('unlockRequests', { coupleId: couple.coupleId }))
      .filter((r) => couple.primaryUserId === req.user.uid || r.userId === req.user.uid)
      .sort((a, b) => b.createdAt - a.createdAt).slice(0, 30)
      .map((r) => (r.status === 'pending' && r.expiresAt < now() ? { ...r, status: 'expired' } : r));
    res.json({ requests: all });
  }));

  // Devices poll this to receive notifications (and, for the owner, OTP codes).
  app.get('/notifications/pull', auth, wrap(async (req, res) => {
    const pending = (await store.find('notifications', { userId: req.user.uid, delivered: false }))
      .sort((a, b) => a.createdAt - b.createdAt);
    for (const n of pending) await store.update('notifications', n.id, { delivered: true, deliveredAt: now() });
    // OTPs stay available for the owner until used or expired (so the owner can
    // re-open the app and still read the active code), but are never persisted.
    const otps = (otpInbox.get(req.user.uid) || []).filter((m) => m.expiresAt > now());
    otpInbox.set(req.user.uid, otps);
    const seen = req.query.seenOtps ? String(req.query.seenOtps).split(',') : [];
    res.json({
      notifications: pending.map(({ delivered, ...n }) => n),
      otps: otps.map((m) => ({ ...m, alreadySeen: seen.includes(m.id) })),
    });
  }));

  app.get('/activity', auth, wrap(async (req, res) => {
    if (!req.user.coupleId) return res.json({ activity: [] });
    const items = (await store.find('activity', { coupleId: req.user.coupleId }))
      .sort((a, b) => b.createdAt - a.createdAt).slice(0, 30);
    res.json({ activity: items });
  }));

  // ---------- location, geofence & tamper monitoring ----------
  const DEFAULT_RADIUS_M = 50;
  const HEARTBEAT_STALE_MS = 3 * 60 * 1000; // no heartbeat for 3 min => device likely off/offline

  function haversineMeters(a, b, c, d) {
    const R = 6371000, toRad = (x) => (x * Math.PI) / 180;
    const dLat = toRad(c - a), dLng = toRad(d - b);
    const s = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a)) * Math.cos(toRad(c)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
  }

  async function notifyPrimaryAbout(user, type, title, body) {
    const couple = await getCoupleFor(user);
    if (!couple) return;
    // The partner's events alert the primary owner; the owner's own events alert the partner.
    const recipient = couple.primaryUserId === user.uid ? couple.partnerUserId : couple.primaryUserId;
    if (recipient) await notify(recipient, type, title, body);
    await logActivity(couple.coupleId, user.uid, type, body);
  }

  // Set (or move) the home anchor the geofence is measured from.
  app.post('/location/anchor', auth, wrap(async (req, res) => {
    const deviceId = String(req.body.deviceId || '');
    const device = await store.get('devices', deviceId);
    if (!device || device.userId !== req.user.uid) fail(404, 'Device not found');
    const lat = Number(req.body.lat), lng = Number(req.body.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) fail(400, 'lat/lng required');
    const radius = Math.min(1000, Math.max(5, Number(req.body.radiusMeters) || DEFAULT_RADIUS_M));
    await store.update('devices', deviceId, {
      homeLat: lat, homeLng: lng, geofenceRadius: radius,
      geofenceState: 'inside', anchorSetAt: now(),
    });
    res.json({ ok: true, anchor: { lat, lng, radiusMeters: radius } });
  }));

  // Device posts its current location periodically (foreground service).
  app.post('/location', auth, wrap(async (req, res) => {
    const deviceId = String(req.body.deviceId || '');
    const device = await store.get('devices', deviceId);
    if (!device || device.userId !== req.user.uid) fail(404, 'Device not found');
    const lat = Number(req.body.lat), lng = Number(req.body.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) fail(400, 'lat/lng required');
    const accuracy = Number(req.body.accuracy) || 0;
    const patch = { lastLat: lat, lastLng: lng, lastLocationAccuracy: accuracy, lastLocationAt: now(), lastHeartbeatAt: now() };

    let breach = null;
    if (Number.isFinite(device.homeLat)) {
      const dist = haversineMeters(device.homeLat, device.homeLng, lat, lng);
      const radius = device.geofenceRadius || DEFAULT_RADIUS_M;
      const outside = dist > radius + Math.min(accuracy, radius); // forgive GPS jitter
      const prev = device.geofenceState || 'inside';
      patch.lastDistanceMeters = Math.round(dist);
      if (outside && prev !== 'outside') {
        patch.geofenceState = 'outside';
        patch.leftAt = now();
        const coords = `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
        await notifyPrimaryAbout(req.user, 'geofence_exit', `${req.user.name} left the area`,
          `Now ${Math.round(dist)} m away (limit ${radius} m). Location: ${coords} — https://maps.google.com/?q=${lat},${lng}`);
        breach = 'exit';
      } else if (!outside && prev === 'outside') {
        patch.geofenceState = 'inside';
        await notifyPrimaryAbout(req.user, 'geofence_enter', 'Back in the area',
          `${req.user.name} returned within ${radius} m.`);
        breach = 'enter';
      }
    }
    await store.update('devices', deviceId, patch);
    res.json({ ok: true, geofenceState: patch.geofenceState || device.geofenceState || 'inside', breach });
  }));

  // Lightweight heartbeat (sent more often than full location). Missing heartbeats
  // are what let us detect data/phone being turned off.
  app.post('/heartbeat', auth, wrap(async (req, res) => {
    const deviceId = String(req.body.deviceId || '');
    const device = await store.get('devices', deviceId);
    if (!device || device.userId !== req.user.uid) fail(404, 'Device not found');
    await store.update('devices', deviceId, {
      lastHeartbeatAt: now(), online: true, offlineNotified: false,
      batteryLevel: req.body.batteryLevel !== undefined ? Number(req.body.batteryLevel) : device.batteryLevel,
    });
    res.json({ ok: true });
  }));

  // Device self-reports a tamper event it could observe locally (e.g. the user
  // toggled GPS off, or tried to remove device-admin / uninstall).
  app.post('/tamper', auth, wrap(async (req, res) => {
    const deviceId = String(req.body.deviceId || '');
    const device = await store.get('devices', deviceId);
    if (!device || device.userId !== req.user.uid) fail(404, 'Device not found');
    const kind = String(req.body.kind || '');
    const messages = {
      location_off: `${req.user.name} turned off location services.`,
      location_on: `${req.user.name} turned location back on.`,
      admin_removal_attempt: `${req.user.name} tried to remove Together's device admin / uninstall the app.`,
      permission_revoked: `${req.user.name} revoked a permission Together needs.`,
      airplane_mode: `${req.user.name} enabled airplane mode.`,
      power_off: `${req.user.name}'s phone is shutting down.`,
    };
    const body = messages[kind];
    if (!body) fail(400, 'Unknown tamper kind');
    if (kind === 'location_off') await store.update('devices', deviceId, { locationOff: true });
    if (kind === 'location_on') await store.update('devices', deviceId, { locationOff: false });
    await notifyPrimaryAbout(req.user, 'tamper', 'Alert', body);
    res.json({ ok: true });
  }));

  app.get('/location/status', auth, wrap(async (req, res) => {
    const couple = await getCoupleFor(req.user);
    const uids = couple ? [couple.primaryUserId, couple.partnerUserId].filter(Boolean) : [req.user.uid];
    const out = [];
    for (const uid of uids) {
      const devices = await store.find('devices', { userId: uid });
      const u = await store.get('users', uid);
      for (const d of devices) {
        out.push({
          userId: uid, name: u?.name, deviceId: d.deviceId, platform: d.platform,
          geofenceState: d.geofenceState || null, lastDistanceMeters: d.lastDistanceMeters ?? null,
          hasAnchor: Number.isFinite(d.homeLat), radiusMeters: d.geofenceRadius || DEFAULT_RADIUS_M,
          lastLat: d.lastLat ?? null, lastLng: d.lastLng ?? null, lastLocationAt: d.lastLocationAt || null,
          lastHeartbeatAt: d.lastHeartbeatAt || null, locationOff: !!d.locationOff,
          online: d.lastHeartbeatAt ? d.lastHeartbeatAt > now() - HEARTBEAT_STALE_MS : false,
          batteryLevel: d.batteryLevel ?? null,
        });
      }
    }
    res.json({ devices: out });
  }));

  // Background sweep: any device that was online but stopped sending heartbeats
  // (data off, airplane mode, phone off, crash) alerts the other partner once.
  async function sweepOffline() {
    const devices = await store.find('devices', {});
    for (const d of devices) {
      if (!d.lastHeartbeatAt || d.offlineNotified) continue;
      if (d.lastHeartbeatAt < now() - HEARTBEAT_STALE_MS) {
        const u = await store.get('users', d.userId);
        if (u) {
          await store.update('devices', d.deviceId, { online: false, offlineNotified: true });
          await notifyPrimaryAbout(u, 'offline',
            'Phone unreachable', `${u.name}'s phone stopped responding (data off, airplane mode, or powered off).`);
        }
      }
    }
  }
  if (options.enableMonitors) {
    const t = setInterval(() => sweepOffline().catch((e) => console.warn('[sweep]', e.message)), 60000);
    if (t.unref) t.unref();
    app.locals.sweepOffline = sweepOffline;
  }

  app.use((_req, res) => res.status(404).json({ error: 'Not found' }));
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON' });
    console.error(err);
    res.status(500).json({ error: 'Something went wrong' });
  });

  return app;
}

module.exports = { createApp };
