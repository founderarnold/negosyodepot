import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

const run = (command, args, options = {}) => {
  const result = spawnSync(command, args, {
    cwd: process.cwd(),
    encoding: "utf8",
    ...options,
  });
  if (result.status !== 0) {
    if (result.stdout) process.stderr.write(result.stdout);
    if (result.stderr) process.stderr.write(result.stderr);
    process.exit(result.status || 1);
  }
};

run(process.execPath, [
  "node_modules/supabase/dist/supabase.js",
  "db",
  "reset",
]);

for (const path of [
  "supabase/tests/fulfillment_foundation_structural.sql",
  "supabase/tests/fulfillment_foundation_rls.sql",
  "supabase/tests/operations_contract_structural.sql",
  "supabase/tests/operations_contract_rls.sql",
  "supabase/tests/brand_owner_journey_structural.sql",
  "supabase/tests/brand_owner_journey_rls.sql",
  "supabase/tests/hub_operator_journey_structural.sql",
  "supabase/tests/hub_operator_journey_rls.sql",
  "supabase/tests/logistics_journey_structural.sql",
  "supabase/tests/logistics_journey_rls.sql",
  "supabase/tests/b2b_directory_structural.sql",
  "supabase/tests/b2b_directory_rls.sql",
  "supabase/tests/business_acquisition_structural.sql",
  "supabase/tests/business_acquisition_rls.sql",
  "supabase/tests/transaction_layer_structural.sql",
  "supabase/tests/transaction_layer_rls.sql",
  "supabase/tests/scoped_administration_structural.sql",
  "supabase/tests/scoped_administration_rls.sql",
  "supabase/tests/security_integration_reservations.sql",
]) {
  run(
    "docker",
    [
      "exec",
      "-i",
      "supabase_db_negosyodepot-phase1",
      "psql",
      "-v",
      "ON_ERROR_STOP=1",
      "-U",
      "postgres",
      "-d",
      "postgres",
    ],
    { input: readFileSync(path, "utf8") },
  );
}

console.log(
  "Local Supabase migration, structural controls, and behavioral RLS tests passed.",
);
