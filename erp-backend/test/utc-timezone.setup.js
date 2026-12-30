// Runs in the parent before workers fork, so these env changes reach every e2e suite.
module.exports = async () => {
  // Same frame as production (see src/common/utc-timezone.ts).
  process.env.TZ = 'UTC';
  // Optional separate e2e database, so test tenants never land in the dev DB (local .env: DB_DATABASE_E2E=...).
  require('dotenv').config({ quiet: true });
  if (process.env.DB_DATABASE_E2E) {
    process.env.DB_DATABASE = process.env.DB_DATABASE_E2E;
  }
};
