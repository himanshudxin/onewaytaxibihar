const { execSync } = require('child_process');
const https = require('https');
const fs = require('fs');
const path = require('path');

const TOKEN = process.env.EXPO_TOKEN || '';
if (!TOKEN) {
  console.error('EXPO_TOKEN environment variable is required.');
  process.exit(1);
}
const ROOT = path.resolve(__dirname, '..');
const TARGET_BUILDS = {
  driver: {
    id: 'a811ed8d-7301-463b-bedd-96e458ba9de2',
    targets: [
      path.join(ROOT, 'downloads', 'driver-latest.apk'),
      path.join(ROOT, 'OneWayTaxiDriver-Latest.apk')
    ],
    vercelSource: '/downloads/driver-latest.apk',
    htmlId: 'drv-size'
  },
  passenger: {
    id: '7905cb5c-5ce4-45c0-b421-48da400a40d9',
    targets: [
      path.join(ROOT, 'downloads', 'passenger-latest.apk'),
      path.join(ROOT, 'OneWayTaxiBihar-Latest.apk')
    ],
    vercelSource: '/downloads/passenger-latest.apk',
    htmlId: 'pax-size'
  }
};

function downloadFile(fileUrl, destPath) {
  return new Promise((resolve, reject) => {
    const get = (u) => {
      https.get(u, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          return get(res.headers.location);
        }
        if (res.statusCode !== 200) {
          return reject(new Error('HTTP ' + res.statusCode + ' for ' + u));
        }
        const tmp = destPath + '.tmp';
        const out = fs.createWriteStream(tmp);
        res.pipe(out);
        out.on('finish', () => {
          out.close(() => {
            fs.renameSync(tmp, destPath);
            resolve(fs.statSync(destPath).size);
          });
        });
        out.on('error', reject);
      }).on('error', reject);
    };
    get(fileUrl);
  });
}

(async () => {
  const out = execSync(
    'npx --yes eas-cli build:list --limit 8 --json --non-interactive',
    {
      cwd: path.join(ROOT, 'mobile'),
      env: { ...process.env, EXPO_TOKEN: TOKEN },
      encoding: 'utf8'
    }
  );
  const builds = JSON.parse(out);
  const statusMap = {};

  for (const [role, cfg] of Object.entries(TARGET_BUILDS)) {
    const b = builds.find(x => x.id === cfg.id);
    if (!b) {
      statusMap[role] = { status: 'NOT_FOUND' };
      continue;
    }
    const buildUrl = b.artifacts && (b.artifacts.buildUrl || b.artifacts.applicationArchiveUrl);
    statusMap[role] = { status: b.status, buildUrl: buildUrl || null, error: b.error || null };
    console.log(role.toUpperCase() + ': ' + b.status + (buildUrl ? ' -> ' + buildUrl : ''));

    if (b.status === 'FINISHED' && buildUrl && process.argv.includes('--download')) {
      const size = await downloadFile(buildUrl, cfg.targets[0]);
      for (let i = 1; i < cfg.targets.length; i++) {
        fs.copyFileSync(cfg.targets[0], cfg.targets[i]);
      }
      const mbStr = (size / (1024 * 1024)).toFixed(1) + ' MB';
      statusMap[role].sizeMB = mbStr;
      console.log('Downloaded ' + role + ' APK: ' + mbStr + ' -> ' + cfg.targets[0]);
    }
  }

  console.log('EAS_BUILD_STATUS=' + JSON.stringify(statusMap));
})().catch(e => {
  console.error(e);
  process.exit(1);
});
