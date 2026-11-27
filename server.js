const config = require('./config');
const { getDb } = require('./database/db');
const { ensureInitialSeed } = require('./database/seed');
const createApp = require('./app');

async function startServer() {
  getDb();
  await ensureInitialSeed(config.APP_BASE_URL);

  const app = createApp();
  const server = app.listen(config.PORT, config.HOST, () => {
    console.log('======================================================================');
    console.log(`  ${config.APP_NAME} v${config.VERSION}`);
    console.log(`  Institution : ${config.INSTITUTION.name} (${config.INSTITUTION.code})`);
    console.log(`  Motto       : "${config.INSTITUTION.motto}"`);
    console.log(`  Authority   : ${config.INSTITUTION.address}`);
    console.log(`  Local URL   : http://localhost:${config.PORT}`);
    console.log('======================================================================');
  });

  process.on('SIGINT', () => {
    server.close(() => process.exit(0));
  });
  process.on('SIGTERM', () => {
    server.close(() => process.exit(0));
  });
}

startServer().catch((err) => {
  console.error('Failed to start CertiChain server:', err);
  process.exit(1);
});
