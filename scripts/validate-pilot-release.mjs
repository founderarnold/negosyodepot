import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const requiredApprovalRoles = ["owner", "security", "privacy", "operations", "accounting", "legal", "product"];
const requiredAutomaticControls = ["source_control", "tests", "database_migrations", "preview_smoke", "backup_restore"];
const requiredPartnerTypes = new Set(["brand_owner", "hub_operator", "logistics_partner", "b2b_provider"]);
const requiredEnvironmentVariables = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "SSO_SECRET_NEGOSYODEPOT",
  "NEXT_PUBLIC_FULFILLMENT_ENABLED",
  "PILOT_ACCESS_MODE",
  "PILOT_ALLOWED_SUBJECT_HASHES",
  "RATE_LIMIT_SALT",
];
const placeholder = /(\[|\]|fill[ _-]?in|tbd|todo|changeme|example\.com|your[-_ ]|pending approval)/i;
const sha = /^[0-9a-f]{7,40}$/i;
const sha256 = /^[0-9a-f]{64}$/i;

const text = (value) => typeof value === "string" ? value.trim() : "";
const validDate = (value) => Boolean(text(value)) && !Number.isNaN(Date.parse(value));
const complete = (value) => Boolean(text(value)) && !placeholder.test(value);

export function validatePilotRelease(config, { checkEnvironment = false, environment = process.env } = {}) {
  const errors = [];
  const requireValue = (condition, message) => { if (!condition) errors.push(message); };
  requireValue(config?.schemaVersion === 1, "schemaVersion must be 1");
  requireValue(config?.releaseStatus === "approved", "releaseStatus must be approved");
  requireValue(config?.approvalPolicy?.mode === "hybrid", "approvalPolicy.mode must be hybrid");
  requireValue(config?.pilot?.nationwide === false, "pilot.nationwide must be false");
  requireValue(Array.isArray(config?.pilot?.geographies) && config.pilot.geographies.length > 0, "at least one owner-approved pilot geography is required");
  for (const [index, geography] of (config?.pilot?.geographies ?? []).entries()) {
    requireValue(["city_or_municipality", "province"].includes(geography?.level), `pilot.geographies[${index}].level is invalid`);
    requireValue(complete(geography?.name) && !/^(philippines|nationwide)$/i.test(text(geography?.name)), `pilot.geographies[${index}].name must be a limited approved area`);
    requireValue(complete(geography?.region), `pilot.geographies[${index}].region is required`);
  }
  requireValue(Array.isArray(config?.pilot?.partnerTypes) && config.pilot.partnerTypes.length > 0, "at least one partner type is required");
  for (const type of config?.pilot?.partnerTypes ?? []) requireValue(requiredPartnerTypes.has(type), `unsupported pilot partner type: ${type}`);
  requireValue(config?.pilot?.recordPolicy === "approved_msmes_and_authorized_or_synthetic_records_only", "pilot.recordPolicy must restrict records to approved MSMEs and authorized or synthetic records");
  requireValue(config?.pilot?.accessMode === "allowlist", "pilot.accessMode must be allowlist");
  requireValue(Array.isArray(config?.pilot?.approvedSubjectHashes) && config.pilot.approvedSubjectHashes.length > 0, "approvedSubjectHashes must contain at least one pilot actor");
  for (const hash of config?.pilot?.approvedSubjectHashes ?? []) requireValue(sha256.test(text(hash)), "every approvedSubjectHash must be a SHA-256 value");

  for (const [name, policy] of Object.entries({
    operatingPolicy: config?.operatingPolicy,
    privacyRetentionPolicy: config?.privacyRetentionPolicy,
    incidentProcess: config?.incidentProcess,
  })) {
    requireValue(complete(policy?.version), `${name}.version is required`);
    requireValue(complete(policy?.document), `${name}.document is required`);
    requireValue(complete(policy?.approvedBy), `${name}.approvedBy is required`);
    requireValue(validDate(policy?.approvedAt), `${name}.approvedAt must be a date`);
  }
  requireValue(Number.isInteger(config?.privacyRetentionPolicy?.retentionDays) && config.privacyRetentionPolicy.retentionDays > 0, "privacyRetentionPolicy.retentionDays must be a positive integer");
  requireValue(complete(config?.incidentProcess?.incidentCommander), "incidentProcess.incidentCommander is required");
  requireValue(complete(config?.incidentProcess?.escalationContact), "incidentProcess.escalationContact is required");

  requireValue(Array.isArray(config?.reviewerRoster) && config.reviewerRoster.length > 0, "reviewerRoster is required");
  for (const [index, reviewer] of (config?.reviewerRoster ?? []).entries()) {
    requireValue(complete(reviewer?.name), `reviewerRoster[${index}].name is required`);
    requireValue(complete(reviewer?.role), `reviewerRoster[${index}].role is required`);
    requireValue(complete(reviewer?.contact), `reviewerRoster[${index}].contact is required`);
  }
  for (const key of ["primary", "privacy", "security"]) requireValue(complete(config?.supportContacts?.[key]), `supportContacts.${key} is required`);

  const approvals = new Map((config?.approvals ?? []).map((approval) => [text(approval?.role).toLowerCase(), approval]));
  for (const role of requiredApprovalRoles) {
    const approval = approvals.get(role);
    requireValue(complete(approval?.name), `${role} approval name is required`);
    requireValue(validDate(approval?.approvedAt), `${role} approval date is required`);
    requireValue(approval?.method === "manual", `${role} approval must be a manual named sign-off`);
    requireValue(complete(approval?.evidenceRef), `${role} approval evidenceRef is required`);
  }

  const technicalApprovals = new Map((config?.technicalApprovals ?? []).map((approval) => [text(approval?.control), approval]));
  for (const control of requiredAutomaticControls) {
    const approval = technicalApprovals.get(control);
    requireValue(approval?.method === "automatic", `${control} technical approval must be automatic`);
    requireValue(approval?.status === "passed", `${control} technical approval must pass`);
    requireValue(sha.test(text(approval?.gitCommit)), `${control} technical approval must identify a Git commit`);
    requireValue(approval?.gitCommit === config?.deployment?.gitCommit, `${control} technical approval must match deployment.gitCommit`);
    requireValue(validDate(approval?.completedAt), `${control} technical approval completedAt is required`);
    requireValue(complete(approval?.evidenceRef), `${control} technical approval evidenceRef is required`);
  }

  requireValue(/^https:\/\//.test(text(config?.deployment?.productionUrl)), "deployment.productionUrl must use HTTPS");
  requireValue(sha.test(text(config?.deployment?.gitCommit)), "deployment.gitCommit must be a Git commit SHA");
  requireValue(sha.test(text(config?.deployment?.rollbackCommit)), "deployment.rollbackCommit must be a Git commit SHA");
  requireValue(config?.deployment?.gitCommit !== config?.deployment?.rollbackCommit, "gitCommit and rollbackCommit must differ");
  requireValue(complete(config?.deployment?.vercelProject), "deployment.vercelProject is required");
  requireValue(complete(config?.deployment?.backup?.identifier), "deployment.backup.identifier is required");
  requireValue(validDate(config?.deployment?.backup?.createdAt), "deployment.backup.createdAt must be a date");
  requireValue(config?.deployment?.backup?.restoreRehearsed === true, "backup restore must be rehearsed");
  requireValue(complete(config?.deployment?.backup?.rollbackTarget), "backup.rollbackTarget is required");
  requireValue(Array.isArray(config?.deployment?.migrations), "deployment.migrations must be an array");
  for (const migration of config?.deployment?.migrations ?? []) {
    requireValue(/^20\d{10}_[a-z0-9_]+\.sql$/.test(text(migration?.id)), "migration id must be a timestamped SQL filename");
    requireValue(migration?.additive === true && migration?.tested === true, `migration ${migration?.id ?? "unknown"} must be additive and tested`);
  }
  if (config?.deployment?.dns?.changeRequired === true) {
    requireValue(config.deployment.dns.currentValuesRecorded === true, "current DNS values must be recorded before a change");
    requireValue(Number.isInteger(config.deployment.dns.ttlSeconds) && config.deployment.dns.ttlSeconds > 0, "DNS TTL is required");
    requireValue(complete(config.deployment.dns.rollbackTarget), "DNS rollback target is required");
    requireValue(complete(config.deployment.dns.verificationPlan), "DNS verification plan is required");
  }
  requireValue(Array.isArray(config?.deployment?.requiredEnvironmentVariables), "requiredEnvironmentVariables must be listed");
  for (const name of requiredEnvironmentVariables) requireValue(config?.deployment?.requiredEnvironmentVariables?.includes(name), `requiredEnvironmentVariables is missing ${name}`);

  if (checkEnvironment) {
    for (const name of requiredEnvironmentVariables) requireValue(complete(environment[name]), `environment is missing ${name}`);
    requireValue(environment.NEXT_PUBLIC_FULFILLMENT_ENABLED === "true", "NEXT_PUBLIC_FULFILLMENT_ENABLED must be true for the approved pilot deployment");
    requireValue(environment.PILOT_ACCESS_MODE === "allowlist", "PILOT_ACCESS_MODE must be allowlist");
    const configuredHashes = (environment.PILOT_ALLOWED_SUBJECT_HASHES ?? "").split(",").map((value) => value.trim()).filter(Boolean);
    requireValue(configuredHashes.length === config?.pilot?.approvedSubjectHashes?.length, "environment allowlist count must match the approved release config");
    requireValue(configuredHashes.every((hash) => config?.pilot?.approvedSubjectHashes?.includes(hash)), "environment allowlist must exactly match the approved release config");
  }
  return errors;
}

function main() {
  const args = process.argv.slice(2);
  const checkEnvironment = args.includes("--check-env");
  const path = args.find((arg) => !arg.startsWith("--")) ?? process.env.PILOT_RELEASE_CONFIG ?? "config/pilot-release.json";
  let config;
  try { config = JSON.parse(readFileSync(path, "utf8")); }
  catch { console.error(`Pilot release blocked: could not read valid JSON from ${path}`); process.exit(1); }
  const errors = validatePilotRelease(config, { checkEnvironment });
  if (errors.length) {
    console.error(`Pilot release blocked (${errors.length} issue${errors.length === 1 ? "" : "s"}):`);
    for (const error of errors) console.error(`- ${error}`);
    process.exit(1);
  }
  console.log(`Pilot release gate passed for ${config.releaseId}. No secret values were printed.`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
