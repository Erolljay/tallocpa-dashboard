// Makes the key pair for phone alerts (docs/SETUP.md, "Phone alerts"). Run once:
//   node scripts/generate-vapid-keys.mjs
// and paste both values into Vercel. Do not save them in the repository or send them in a chat.
import { createECDH } from "node:crypto";

const pair = createECDH("prime256v1");
pair.generateKeys();
const secret = pair.getPrivateKey();
const padded = Buffer.concat([Buffer.alloc(32 - secret.length), secret]);

console.log(`VAPID_PUBLIC_KEY=${pair.getPublicKey("base64url")}`);
console.log(`VAPID_PRIVATE_KEY=${padded.toString("base64url")}`);
