const bcrypt = require('bcryptjs');

// Seeds the two fixed accounts (Saurabh = primary/admin, Chumcha = partner),
// already paired into one couple. Idempotent: runs only if they don't exist.
// Login works with the name ("Saurabh"/"Chumcha") or the email, password 17042026.
async function seed(store) {
  const PASSWORD = process.env.SEED_PASSWORD || '17042026';
  const existing = await store.get('users', 'saurabh');
  if (existing) return;

  const hash = await bcrypt.hash(PASSWORD, 10);
  const now = Date.now();
  await store.set('users', 'saurabh', {
    uid: 'saurabh', name: 'Saurabh', email: 'saurabh@together.app', passwordHash: hash,
    profileImage: null, coupleId: 'together-couple', role: 'primary', timezone: 'Asia/Kolkata', createdAt: now,
  });
  await store.set('users', 'chumcha', {
    uid: 'chumcha', name: 'Chumcha', email: 'chumcha@together.app', passwordHash: hash,
    profileImage: null, coupleId: 'together-couple', role: 'partner', timezone: 'Asia/Kolkata', createdAt: now,
  });
  await store.set('couples', 'together-couple', {
    coupleId: 'together-couple', primaryUserId: 'saurabh', partnerUserId: 'chumcha',
    invitationCode: null, invitationExpiry: 0, invitationUsed: true,
    settings: { unlockMinutes: 60, partnerCanEditLimits: true },
    createdAt: now, pairedAt: now,
  });
  console.log('[seed] Created Saurabh + Chumcha (paired). Login with name + password.');
}

module.exports = { seed };
