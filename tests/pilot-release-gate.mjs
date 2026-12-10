import assert from "node:assert/strict";
import { pilotAccessAllowed, pilotSubjectHash } from "../lib/fulfillment/config.ts";
import { validatePilotRelease } from "../scripts/validate-pilot-release.mjs";

const approvedSubject = "flame-pilot-subject-001";
const approvedHash = pilotSubjectHash(approvedSubject);
const valid = {
  schemaVersion: 1,
  releaseId: "pilot-2026-12-07-test-city",
  releaseStatus: "approved",
  approvalPolicy: { mode: "hybrid" },
  pilot: {
    nationwide: false,
    geographies: [{ level: "city_or_municipality", name: "Test City", region: "Test Region" }],
    partnerTypes: ["brand_owner", "hub_operator", "logistics_partner", "b2b_provider"],
    recordPolicy: "approved_msmes_and_authorized_or_synthetic_records_only",
    accessMode: "allowlist",
    approvedSubjectHashes: [approvedHash],
  },
  operatingPolicy: { version: "1.0", document: "private/operating-policy-v1", approvedBy: "Owner Name", approvedAt: "2026-12-07" },
  reviewerRoster: [{ name: "Reviewer Name", role: "Pilot reviewer", contact: "private roster contact" }],
  supportContacts: { primary: "private support contact", privacy: "private privacy contact", security: "private security contact" },
  privacyRetentionPolicy: { version: "1.0", document: "private/privacy-v1", approvedBy: "Privacy Name", approvedAt: "2026-12-07", retentionDays: 365 },
  incidentProcess: { version: "1.0", document: "private/incident-v1", approvedBy: "Security Name", approvedAt: "2026-12-07", incidentCommander: "Incident Name", escalationContact: "private escalation contact" },
  approvals: ["owner", "security", "privacy", "operations", "accounting", "legal", "product"].map((role) => ({ role, method: "manual", name: `${role} approver`, approvedAt: "2026-12-07", evidenceRef: `private/${role}-approval` })),
  technicalApprovals: ["source_control", "tests", "database_migrations", "preview_smoke", "backup_restore"].map((control) => ({ control, method: "automatic", status: "passed", gitCommit: "1234567890abcdef1234567890abcdef12345678", completedAt: "2026-12-07T10:30:00+08:00", evidenceRef: `ci/${control}` })),
  deployment: {
    productionUrl: "https://www.negosyodepot.com",
    vercelProject: "negosyodepot",
    gitCommit: "1234567890abcdef1234567890abcdef12345678",
    rollbackCommit: "abcdef1234567890abcdef1234567890abcdef12",
    backup: { identifier: "provider-backup-001", createdAt: "2026-12-07T10:00:00+08:00", restoreRehearsed: true, rollbackTarget: "verified-fresh-project" },
    migrations: [{ id: "202612070001_security_integration_reservations.sql", additive: true, tested: true }],
    dns: { changeRequired: false },
    requiredEnvironmentVariables: ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY", "SSO_SECRET_NEGOSYODEPOT", "NEXT_PUBLIC_FULFILLMENT_ENABLED", "PILOT_ACCESS_MODE", "PILOT_ALLOWED_SUBJECT_HASHES", "RATE_LIMIT_SALT"],
  },
};

assert.deepEqual(validatePilotRelease(valid), []);
const nationwide = structuredClone(valid);
nationwide.pilot.nationwide = true;
assert(validatePilotRelease(nationwide).some((error) => error.includes("nationwide")));
const placeholder = structuredClone(valid);
placeholder.supportContacts.primary = "[fill in]";
assert(validatePilotRelease(placeholder).some((error) => error.includes("supportContacts.primary")));
const automatedHumanApproval = structuredClone(valid);
automatedHumanApproval.approvals[0].method = "automatic";
assert(validatePilotRelease(automatedHumanApproval).some((error) => error.includes("manual named sign-off")));
const failedTechnicalApproval = structuredClone(valid);
failedTechnicalApproval.technicalApprovals[1].status = "failed";
assert(validatePilotRelease(failedTechnicalApproval).some((error) => error.includes("tests technical approval must pass")));

const environment = {
  NEXT_PUBLIC_SUPABASE_URL: "https://project.supabase.co",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "synthetic-anon-key",
  SUPABASE_SERVICE_ROLE_KEY: "synthetic-service-key",
  SSO_SECRET_NEGOSYODEPOT: "synthetic-sso-secret-at-least-32-characters",
  NEXT_PUBLIC_FULFILLMENT_ENABLED: "true",
  PILOT_ACCESS_MODE: "allowlist",
  PILOT_ALLOWED_SUBJECT_HASHES: approvedHash,
  RATE_LIMIT_SALT: "synthetic-rate-limit-salt-at-least-32-chars",
};
assert.deepEqual(validatePilotRelease(valid, { checkEnvironment: true, environment }), []);
assert(validatePilotRelease(valid, { checkEnvironment: true, environment: { ...environment, PILOT_ACCESS_MODE: "disabled" } }).some((error) => error.includes("PILOT_ACCESS_MODE")));

const beforeMode = process.env.PILOT_ACCESS_MODE;
const beforeHashes = process.env.PILOT_ALLOWED_SUBJECT_HASHES;
const beforeNodeEnv = process.env.NODE_ENV;
try {
  process.env.PILOT_ACCESS_MODE = "allowlist";
  process.env.PILOT_ALLOWED_SUBJECT_HASHES = approvedHash;
  assert.equal(pilotAccessAllowed(approvedSubject), true);
  assert.equal(pilotAccessAllowed("unapproved-subject"), false);
  process.env.PILOT_ACCESS_MODE = "disabled";
  assert.equal(pilotAccessAllowed("unapproved-subject"), true);
  process.env.NODE_ENV = "production";
  assert.equal(pilotAccessAllowed(approvedSubject), false, "production must fail closed without allowlist mode");
  process.env.PILOT_ACCESS_MODE = "allowlist";
  assert.equal(pilotAccessAllowed(approvedSubject), true);
} finally {
  if (beforeMode === undefined) delete process.env.PILOT_ACCESS_MODE; else process.env.PILOT_ACCESS_MODE = beforeMode;
  if (beforeHashes === undefined) delete process.env.PILOT_ALLOWED_SUBJECT_HASHES; else process.env.PILOT_ALLOWED_SUBJECT_HASHES = beforeHashes;
  if (beforeNodeEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = beforeNodeEnv;
}

console.log("Pilot release gate tests passed: approval validation, environment validation, and fail-closed subject allowlisting.");
