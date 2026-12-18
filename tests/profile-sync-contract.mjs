import assert from "node:assert/strict";
import { PROFILE_SYNC_CONSENT_VERSION, fieldDefinition, profileFields, safeValue, validSelection } from "../lib/profile-sync/contract.ts";

assert.equal(PROFILE_SYNC_CONSENT_VERSION, "negosyodepot-profile-sync-v1");
assert.equal(profileFields.length, 6);
assert.equal(fieldDefinition("verified_email").visibilities.join(","), "private");
assert.equal(validSelection({ name: "chapter", visibility: "members" }), true);
assert.equal(validSelection({ name: "verified_email", visibility: "public" }), false);
assert.equal(validSelection({ name: "unknown", visibility: "private" }), false);
assert.equal(safeValue({ id: "org-stable-id", displayName: "Synthetic Business" }), "Synthetic Business");
assert.equal(safeValue(["must", "not", "render"]), null);
console.log("Profile sync contract passed: allowed fields, visibility bounds, and safe display values.");
