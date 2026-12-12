const { describe, it, before } = require('node:test');
const assert = require('node:assert');
const http = require('http');
const fs = require('fs');
const path = require('path');

process.env.USE_LOCAL_DB = 'true';
process.env.MONGODB_URI = '';
process.env.DATABASE_URL = '';
process.env.POSTGRES_URL = '';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'security_regression_test_secret_2026_strong';
process.env.NODE_ENV = 'test';

const ROOT = path.resolve(__dirname, '..');
const apiHandler = require('../api/index.js');
const leadsHandler = require('../api/leads.js');
const dbService = require('../services/db.js');
const securityService = require('../services/security.js');

async function callHandler(handlerFn, { url = '/', method = 'GET', headers = {}, body = null } = {}) {
  const { Readable } = require('stream');
  const bodyStr = body ? JSON.stringify(body) : '';
  const req = Readable.from(bodyStr ? [Buffer.from(bodyStr)] : []);
  req.url = url;
  req.method = method;
  req.headers = {
    host: 'onewaytaxibihar.com',
    'content-type': 'application/json',
    ...Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]))
  };
  req.connection = { remoteAddress: '10.0.0.5' };
  req.socket = req.connection;

  const chunks = [];
  const resHeaders = {};
  const res = {
    statusCode: 200,
    setHeader(k, v) { resHeaders[k.toLowerCase()] = String(v); },
    getHeader(k) { return resHeaders[k.toLowerCase()]; },
    end(chunk) { if (chunk) chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk); }
  };

  await handlerFn(req, res);
  const text = Buffer.concat(chunks).toString('utf8');
  let data = text;
  try { data = JSON.parse(text); } catch (e) {}
  return { status: res.statusCode, headers: resHeaders, data };
}

describe('OneWayTaxiBihar Security Regression Suite', () => {
  let db;
  let adminToken;
  let paxAToken;
  let paxBToken;
  let bookingId;

  before(async () => {
    await dbService.initDatabase().catch(() => {});
    db = dbService.getDb();
    db.drivers = db.drivers || [];
    if (!db.drivers.find(d => d.phone === '9876543210')) {
      db.drivers.push({
        id: 'drv_sec_1',
        name: 'Secure Driver',
        phone: '9876543210',
        pin: '7890',
        status: 'approved',
        isVerified: true,
        isAvailable: true
      });
    }
    await dbService.saveDbAsync(db);

    const admRes = await callHandler(apiHandler, {
      url: '/api/admin/login',
      method: 'POST',
      body: { username: 'admin', password: process.env.ADMIN_INITIAL_PASSWORD || 'harharmahadev@1' }
    });
    adminToken = admRes.data.token;
    assert(adminToken, 'Expected adminToken');

    const pARes = await callHandler(apiHandler, {
      url: '/api/auth/login',
      method: 'POST',
      body: { name: 'Pax A', phone: '9876511111' }
    });
    paxAToken = pARes.data.token;

    const pBRes = await callHandler(apiHandler, {
      url: '/api/auth/login',
      method: 'POST',
      body: { name: 'Pax B', phone: '9876522222' }
    });
    paxBToken = pBRes.data.token;

    const bkRes = await callHandler(apiHandler, {
      url: '/api/bookings',
      method: 'POST',
      headers: { Authorization: `Bearer ${paxAToken}` },
      body: {
        passengerName: 'Pax A',
        passengerPhone: '9876511111',
        origin: 'Patna',
        dest: 'Gaya',
        cabType: 'Sedan',
        pickupDate: '2026-12-20',
        pickupTime: '10:00 AM',
        couponDiscount: 1500
      }
    });
    assert.strictEqual(bkRes.status, 201);
    bookingId = bkRes.data.booking.bookingId;
    assert.strictEqual(bkRes.data.booking.couponDiscount || 0, 0, 'Client couponDiscount override must be ignored');
  });

  it('SEC-01: Blocks unauthenticated GET/POST status/DELETE on /api/leads (including "deleteit")', async () => {
    const getUnauth = await callHandler(leadsHandler, { url: '/api/leads', method: 'GET' });
    assert.strictEqual(getUnauth.status, 401);

    const statusUnauth = await callHandler(leadsHandler, {
      url: '/api/leads/status',
      method: 'POST',
      body: { leadId: 'lead_1', status: 'BOOKED' }
    });
    assert.strictEqual(statusUnauth.status, 401);

    const delBackdoor = await callHandler(leadsHandler, {
      url: '/api/leads?id=lead_1&password=deleteit',
      method: 'DELETE',
      body: { id: 'lead_1', password: 'deleteit' }
    });
    assert.strictEqual(delBackdoor.status, 403);

    const getAdmin = await callHandler(leadsHandler, {
      url: '/api/leads',
      method: 'GET',
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.strictEqual(getAdmin.status, 200);
    assert.strictEqual(getAdmin.data.success, true);
  });

  it('SEC-02: Enforces strict CORS allowlist (never reflects untrusted origins with credentials)', async () => {
    const evil = await callHandler(apiHandler, {
      url: '/api/health',
      method: 'GET',
      headers: { Origin: 'https://attacker.example.com' }
    });
    assert.notStrictEqual(evil.headers['access-control-allow-origin'], 'https://attacker.example.com');
    assert.strictEqual(evil.headers['access-control-allow-credentials'], undefined);

    const legit = await callHandler(apiHandler, {
      url: '/api/health',
      method: 'GET',
      headers: { Origin: 'https://onewaytaxibihar.com' }
    });
    assert.strictEqual(legit.headers['access-control-allow-origin'], 'https://onewaytaxibihar.com');
    assert.strictEqual(legit.headers['access-control-allow-credentials'], 'true');
  });

  it('SEC-03: Requires auth and booking ownership on /api/bookings/settle-payment', async () => {
    const noAuth = await callHandler(apiHandler, {
      url: '/api/bookings/settle-payment',
      method: 'POST',
      body: { bookingId, paymentId: 'pay_fake', amountPaid: 2000 }
    });
    assert.strictEqual(noAuth.status, 401);

    const wrongUser = await callHandler(apiHandler, {
      url: '/api/bookings/settle-payment',
      method: 'POST',
      headers: { Authorization: `Bearer ${paxBToken}` },
      body: { bookingId, paymentId: 'pay_idor', amountPaid: 2000 }
    });
    assert.strictEqual(wrongUser.status, 403);
  });

  it('SEC-04: Rejects test OTP codes, driver PIN fallbacks, drv_offline_ tokens & x-bypass-csrf when NODE_ENV=production', async () => {
    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      const otpBypass = await callHandler(apiHandler, {
        url: '/api/auth/verify-otp',
        method: 'POST',
        body: { phone: '9876543210', otp: '1234', role: 'driver' }
      });
      assert.strictEqual(otpBypass.status, 400);

      const drvEmptyPin = await callHandler(apiHandler, {
        url: '/api/driver/login',
        method: 'POST',
        body: { phone: '9876543210', pin: '' }
      });
      assert.strictEqual(drvEmptyPin.status, 400);

      const drvBackdoorPin = await callHandler(apiHandler, {
        url: '/api/driver/login',
        method: 'POST',
        body: { phone: '9876543210', pin: '1234' }
      });
      assert.strictEqual(drvBackdoorPin.status, 401);

      const drvLast4Pin = await callHandler(apiHandler, {
        url: '/api/driver/login',
        method: 'POST',
        body: { phone: '9876543210', pin: '3210' }
      });
      assert.strictEqual(drvLast4Pin.status, 401);

      const offlineToken = await callHandler(apiHandler, {
        url: '/api/driver/trips?phone=9876543210',
        method: 'GET',
        headers: { Authorization: 'Bearer drv_offline_9876543210' }
      });
      assert(offlineToken.status === 401 || offlineToken.status === 403, `Expected 401/403, got ${offlineToken.status}`);

      // Driver JWT must NEVER be accepted as Admin JWT (privilege escalation guard)
      const driverJwt = securityService.createJwt({ driverId: 'drv_sec_1', phone: '+91 9876543210', role: 'driver' });
      const privEsc = await callHandler(apiHandler, {
        url: '/api/admin/bookings',
        method: 'GET',
        headers: { Authorization: `Bearer ${driverJwt}` }
      });
      assert(privEsc.status === 401 || privEsc.status === 403, `Driver JWT accepted by admin route: ${privEsc.status}`);

      const csrfSpoof = await callHandler(apiHandler, {
        url: '/api/bookings',
        method: 'POST',
        headers: { 'x-bypass-csrf': 'test-runner' },
        body: { passengerName: 'Spoof', passengerPhone: '9876500000' }
      });
      assert.strictEqual(csrfSpoof.status, 403);
      assert.strictEqual(csrfSpoof.data.error, 'CSRF_TOKEN_INVALID');
    } finally {
      process.env.NODE_ENV = prevEnv;
    }
  });

  it('SEC-05: Static hygiene — db.json excluded, preview hidden, no hardcoded EXPO_TOKEN, no fallbackAdmin, XSS escaped', () => {
    const vercelIgnore = fs.readFileSync(path.join(ROOT, '.vercelignore'), 'utf8');
    assert(vercelIgnore.includes('data/db.json*'), '.vercelignore must exclude data/db.json*');
    assert(vercelIgnore.includes('data/backups/'), '.vercelignore must exclude data/backups/');

    const vercelJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
    assert(vercelJson.rewrites.some(r => r.source.includes('db.json')), 'vercel.json must block /data/db.json');
    assert(vercelJson.redirects.some(r => r.source.includes('three-apps-preview')), 'vercel.json must redirect preview page');

    const scripts = ['build-cloud-apk.js', 'build-ios-bundle.js', 'build-production-bundle.js', 'download-latest-apk.js', 'sync-eas-apks.js'];
    for (const s of scripts) {
      const content = fs.readFileSync(path.join(ROOT, 'scripts', s), 'utf8');
      assert(!content.includes('7eWhz'), `Hardcoded EXPO_TOKEN found in scripts/${s}`);
    }

    const adminCtx = fs.readFileSync(path.join(ROOT, 'mobile', 'apps', 'admin', 'src', 'context', 'AdminContext.tsx'), 'utf8');
    assert(!adminCtx.includes('fallbackAdmin'), 'fallbackAdmin bypass must be removed');

    const adminHtml = fs.readFileSync(path.join(ROOT, 'admin.html'), 'utf8');
    assert(adminHtml.includes('escapeHtml(String(message ?? ""))'), 'showToast in admin.html must escape message');
  });
});
