// Runs the listings, franchise, business sale, supplier profile, buying requirement, service package, inbox, points, franchise payback and inbox reply-counts-read migrations, their row level security tests and their rollbacks against a throwaway PostgreSQL database.
// Needs `psql` and LISTINGS_TEST_DATABASE_URL: an admin connection to a disposable server (never a real project).
// Example: LISTINGS_TEST_DATABASE_URL=postgres://postgres@localhost:5432/postgres npm run test:db
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";

const admin = process.env.LISTINGS_TEST_DATABASE_URL;
if (!admin) {
  console.log("listings-db: skipped (set LISTINGS_TEST_DATABASE_URL to a disposable PostgreSQL server to run it)");
  process.exit(0);
}
if (/supabase\.(co|com)|pooler\.supabase/.test(admin)) {
  console.error("listings-db: refusing to run against a Supabase project; use a disposable local server.");
  process.exit(1);
}

const name = `nd_listings_test_${randomBytes(4).toString("hex")}`;
// Swap the database name in the URL (works for host and unix-socket forms, e.g. postgres://postgres@/postgres?host=/tmp).
const dbUrl = admin.replace(/^(postgres(?:ql)?:\/\/[^/]*)\/[^?]*/, `$1/${name}`);
if (dbUrl === admin) {
  console.error("listings-db: LISTINGS_TEST_DATABASE_URL must name a database, e.g. postgres://postgres@localhost:5432/postgres");
  process.exit(1);
}
const psql = (url, args) => {
  const r = spawnSync("psql", [url, "-X", "-q", "-t", "-v", "ON_ERROR_STOP=1", ...args], { encoding: "utf8" });
  return { ok: r.status === 0, out: `${r.stdout ?? ""}${r.stderr ?? ""}` };
};

let failed = false;
const step = (label, url, args, expect, shouldFail = false) => {
  const r = psql(url, args);
  if (shouldFail) {
    if (r.ok) { failed = true; console.error(`listings-db: ${label}: expected a failure\n${r.out}`); return false; }
    console.log(`listings-db: ${label} ok`);
    return true;
  }
  if (!r.ok || (expect && !r.out.includes(expect))) {
    failed = true;
    console.error(`listings-db: ${label} failed\n${r.out}`);
    return false;
  }
  console.log(`listings-db: ${label} ok`);
  return true;
};

if (!step("create test database", admin, ["-c", `create database ${name}`])) process.exit(1);
try {
  step("bootstrap Supabase stand-in", dbUrl, ["-f", "supabase/tests/bootstrap_local_catalog.sql"])
    && step("apply listings migration", dbUrl, ["-f", "supabase/migrations/20261218000001_listings.sql"])
    && step("row level security tests", dbUrl, ["-f", "supabase/tests/listings_rls.sql"], "All listings RLS tests passed")
    && step("apply franchise migration", dbUrl, ["-f", "supabase/migrations/20261219000001_franchise.sql"])
    && step("franchise row level security tests", dbUrl, ["-f", "supabase/tests/franchise_rls.sql"], "All franchise RLS tests passed")
    && step("franchise rollback", dbUrl, ["-f", "supabase/rollbacks/20261219000001_franchise.rollback.sql"])
    && step("re-apply franchise after rollback", dbUrl, ["-f", "supabase/migrations/20261219000001_franchise.sql"])
    && step("franchise rollback again", dbUrl, ["-f", "supabase/rollbacks/20261219000001_franchise.rollback.sql"])
    && step("rollback", dbUrl, ["-f", "supabase/rollbacks/20261218000001_listings.rollback.sql"])
    && step("re-apply after rollback", dbUrl, ["-f", "supabase/migrations/20261218000001_listings.sql"])
    && step("re-apply franchise on top", dbUrl, ["-f", "supabase/migrations/20261219000001_franchise.sql"])
    && step("apply business sale migration", dbUrl, ["-f", "supabase/migrations/20261220000001_business_sale.sql"])
    && step("business sale row level security tests", dbUrl, ["-f", "supabase/tests/business_sale_rls.sql"], "All business sale RLS tests passed")
    && step("business sale rollback", dbUrl, ["-f", "supabase/rollbacks/20261220000001_business_sale.rollback.sql"])
    && step("re-apply business sale after rollback", dbUrl, ["-f", "supabase/migrations/20261220000001_business_sale.sql"])
    && step("apply deal room migration", dbUrl, ["-f", "supabase/migrations/20261220000002_deal_room.sql"])
    && step("deal room row level security tests", dbUrl, ["-f", "supabase/tests/deal_room_rls.sql"], "All deal room RLS tests passed")
    && step("deal room rollback", dbUrl, ["-f", "supabase/rollbacks/20261220000002_deal_room.rollback.sql"])
    && step("re-apply deal room after rollback", dbUrl, ["-f", "supabase/migrations/20261220000002_deal_room.sql"])
    && step("apply supplier profile migration", dbUrl, ["-f", "supabase/migrations/20261221000001_supplier_profile.sql"])
    && step("supplier row level security tests", dbUrl, ["-f", "supabase/tests/supplier_rls.sql"], "All supplier RLS tests passed")
    && step("supplier profile rollback", dbUrl, ["-f", "supabase/rollbacks/20261221000001_supplier_profile.rollback.sql"])
    && step("re-apply supplier profile after rollback", dbUrl, ["-f", "supabase/migrations/20261221000001_supplier_profile.sql"])
    && step("apply buying requirements migration", dbUrl, ["-f", "supabase/migrations/20261222000001_buying_requirements.sql"])
    && step("buying requirement row level security tests", dbUrl, ["-f", "supabase/tests/buying_requirements_rls.sql"], "All buying requirement RLS tests passed")
    && step("buying requirements rollback", dbUrl, ["-f", "supabase/rollbacks/20261222000001_buying_requirements.rollback.sql"])
    && step("re-apply buying requirements after rollback", dbUrl, ["-f", "supabase/migrations/20261222000001_buying_requirements.sql"])
    && step("apply service packages migration", dbUrl, ["-f", "supabase/migrations/20261223000001_service_packages.sql"])
    && step("service package row level security tests", dbUrl, ["-f", "supabase/tests/service_packages_rls.sql"], "All service package RLS tests passed")
    && step("service packages rollback", dbUrl, ["-f", "supabase/rollbacks/20261223000001_service_packages.rollback.sql"])
    && step("re-apply service packages after rollback", dbUrl, ["-f", "supabase/migrations/20261223000001_service_packages.sql"])
    && step("apply inbox migration", dbUrl, ["-f", "supabase/migrations/20261224000001_inbox.sql"])
    && step("inbox row level security tests", dbUrl, ["-f", "supabase/tests/inbox_rls.sql"], "All inbox RLS tests passed")
    && step("inbox rollback", dbUrl, ["-f", "supabase/rollbacks/20261224000001_inbox.rollback.sql"])
    && step("re-apply inbox after rollback", dbUrl, ["-f", "supabase/migrations/20261224000001_inbox.sql"])
    && step("apply points migration", dbUrl, ["-f", "supabase/migrations/20261225000001_points.sql"])
    && step("points row level security tests", dbUrl, ["-f", "supabase/tests/points_rls.sql"], "All points RLS tests passed")
    && step("points rollback", dbUrl, ["-f", "supabase/rollbacks/20261225000001_points.rollback.sql"])
    && step("re-apply points after rollback", dbUrl, ["-f", "supabase/migrations/20261225000001_points.sql"])
    && step("apply franchise payback migration", dbUrl, ["-f", "supabase/migrations/20261226000001_franchise_payback.sql"])
    && step("franchise payback tests", dbUrl, ["-f", "supabase/tests/franchise_payback.sql"], "All payback tests passed")
    && step("franchise payback rollback", dbUrl, ["-f", "supabase/rollbacks/20261226000001_franchise_payback.rollback.sql"])
    && step("re-apply franchise payback after rollback", dbUrl, ["-f", "supabase/migrations/20261226000001_franchise_payback.sql"])
    // Replying counts as reading (23 Dec 2026). The test must fail before the migration (it proves the old bug).
    && step("inbox reply test fails before the fix", dbUrl, ["-f", "supabase/tests/inbox_reply_read.sql"], "", true)
    && step("apply inbox reply-counts-read migration", dbUrl, ["-f", "supabase/migrations/20261227000001_inbox_reply_counts_read.sql"])
    && step("inbox reply tests", dbUrl, ["-f", "supabase/tests/inbox_reply_read.sql"], "All inbox reply tests passed")
    && step("inbox row level security tests still pass", dbUrl, ["-f", "supabase/tests/inbox_rls.sql"], "All inbox RLS tests passed")
    && step("inbox reply-counts-read rollback", dbUrl, ["-f", "supabase/rollbacks/20261227000001_inbox_reply_counts_read.rollback.sql"])
    && step("inbox row level security tests after rollback", dbUrl, ["-f", "supabase/tests/inbox_rls.sql"], "All inbox RLS tests passed")
    && step("re-apply inbox reply-counts-read after rollback", dbUrl, ["-f", "supabase/migrations/20261227000001_inbox_reply_counts_read.sql"]);
} finally {
  psql(admin, ["-c", `drop database if exists ${name}`]);
}
process.exit(failed ? 1 : 0);
