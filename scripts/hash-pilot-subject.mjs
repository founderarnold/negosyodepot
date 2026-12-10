import { createHash } from "node:crypto";

const subject = process.argv[2];
if (!subject || process.argv.length !== 3) {
  console.error("Usage: npm run release:pilot:hash-subject -- <exact-flame-subject>");
  process.exit(1);
}

console.log(createHash("sha256").update(subject).digest("hex"));
