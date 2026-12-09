# Open Badges 3.0 credentials

Every verified skill with a public page (`/v/{id}`) and every valid assessment credential can also be downloaded as a signed **Open Badges 3.0** credential (a W3C verifiable credential). Badge wallets, résumé platforms and hiring systems can check it on their own: they read the credential, fetch Nexus's public key from `/.well-known/did.json` and check the signature.

## Turning it on (the owner, once)

1. On your computer, in any folder, run this one command (it needs only Node, which you already have):

   ```bash
   node -e "const c=require('crypto');const k=c.generateKeyPairSync('ed25519');console.log('OB_ISSUER_PRIVATE_KEY='+k.privateKey.export({type:'pkcs8',format:'der'}).toString('base64'));console.log('OB_ISSUER_KEY_ID=key-'+new Date().toISOString().slice(0,7))"
   ```

   It prints two lines.

2. In Vercel, Project → Settings → Environment Variables, add (Production, and Preview if you want it there too):
   - `OB_ISSUER_PRIVATE_KEY` — type **Secret** — the long value after `OB_ISSUER_PRIVATE_KEY=`.
   - `OB_ISSUER_KEY_ID` — type **Config** (a plain variable) — the value after `OB_ISSUER_KEY_ID=`, such as `key-2026-12`.
3. Redeploy. Then open `https://<your domain>/.well-known/did.json`: it should show a short document with `"crv": "Ed25519"`. The "Download Open Badge" button now appears on `/v/{id}` pages.

Keep the private key only in Vercel. Don't paste it into chats, email or files. `NEXT_PUBLIC_APP_URL` must be the real domain: the issuer is `did:web:<that domain>`.

**Changing the key later:** generate a new pair with the same command and replace both values. Badges downloaded before the change no longer verify, so only do this if the key may have leaked.

## What happens without the key

The site works exactly as before: `/v/{id}/credential.json` and `.jwt` answer 503 "not available yet" (JSON), `/.well-known/did.json` answers 404, and the download button is hidden.

## What the credential contains

- `/v/{id}/credential.json` — the credential as readable JSON. `/v/{id}/credential.jwt` — the same credential signed as a VC-JWT (EdDSA / Ed25519), which is what "Download Open Badge" saves. `{id}` is a skill page id or an assessment credential id (`NX-XXXX-XXXX-XXXX`).
- Issuer: `did:web:<domain>`, named Nexus. Subject: the holder's name and their public passport link. Achievement: the skill and level (or the assessment and level), what it took and the badge image.
- Dates: from the verified date, valid for 12 months (assessment credentials: their own issue and expiry dates, 24 months).
- Never: evidence, the AI's reasoning, email addresses or internal ids.
- It exists only while the `/v/{id}` page exists (public passport, public and published verified skill), or, for an assessment credential, while it is valid or expired (not revoked or replaced). Making a skill or passport private removes it at once. A badge already downloaded stays signed, but its end date still applies.

## Checking a badge

The 1EdTech Open Badges validator can check a downloaded `.jwt`. By hand: split the JWT at the dots; the header names the key (`kid` = `did:web:<domain>#<key id>`); the key is in `/.well-known/did.json`; verify the Ed25519 signature over `header.payload`.
