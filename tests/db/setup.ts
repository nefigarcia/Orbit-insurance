// Hard guard: integration tests write and delete rows, so they only run against the isolated
// test database selected by `node scripts/with-db-env.mjs --test`.
if (process.env.ORBIT_TEST_DATABASE !== "1") {
  throw new Error("DB tests must be run with `npm run test:db` (isolated TEST_DATABASE_URL only).");
}
