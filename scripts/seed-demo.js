const { getDb, closeDb } = require('../database/db');
const { ensureInitialSeed } = require('../database/seed');

(async () => {
  try {
    getDb();
    const res = await ensureInitialSeed('http://localhost:3000');
    console.log(
      res.seeded
        ? 'Initial demo Registrar, Student wallets, and mined blockchain certificates seeded successfully.'
        : 'Database already initialized and seeded.'
    );
  } catch (err) {
    console.error('Seed error:', err);
    process.exitCode = 1;
  } finally {
    closeDb();
  }
})();
