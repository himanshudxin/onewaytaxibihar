const dbService = require('../services/db.js');
const securityService = require('../services/security.js');

module.exports = async (req, res) => {
  securityService.applyCorsHeaders(req, res);

  if (req.method === 'OPTIONS') {
    res.statusCode = 200;
    return res.end();
  }

  let dbStatus = {};
  try {
    await dbService.initDatabase();
    dbStatus = dbService.getDatabaseStatus();
  } catch (e) {
    dbStatus = { error: e.message };
  }

  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json');
  return res.end(JSON.stringify({
    success: true,
    status: 'ONLINE',
    version: '2026.10.17-prod',
    platform: 'OneWayTaxiBihar Production Cloud',
    domain: 'onewaytaxibihar.com',
    engine: dbStatus.engine === 'mongodb' ? 'MongoDB Atlas Active' : (dbStatus.engine || 'Local Sync Active'),
    database: dbStatus,
    timestamp: new Date().toISOString()
  }));
};
