# KeePass (KDBX) plan

Status: draft for review, 2026-12-03. No code yet.

## Goal

Replace KeePass for a person who uses it on a computer, unlocks by fingerprint, keeps the file
in a Dropbox folder, and fills passwords in Chrome. Later, the same file on Android.

## Decisions proposed

- New MIT library (working name vaultkit), no UI framework: KDBX 4 and 3.1 read and write.
  Phase 0 compares kdbxweb (last npm release 2022) with our own reader and writer on
  maintained crypto (WebCrypto, hash-wasm or @noble for Argon2 and ChaCha20).
- Omnitext and the Chrome extension both use this library.
- Unknown XML fields, custom data, icons and history survive a save.
- Entry values stay protected in memory where possible; JavaScript cannot guarantee wiping.

## Safety rules

1. Recovery snapshots hold encrypted bytes only. No text history, shared editing, or raw text view.
2. Save: encrypt, decrypt again in memory and compare, keep a backup, write, read back and compare.
   Android opens the file with "wt" (truncate then write), so the backup must exist first.
3. Before saving, compare the disk file with the one we opened. If it changed, merge by entry UUID,
   times and history, as KeePass does, and never overwrite silently. Also merge a Dropbox
   "conflicted copy" on request.
4. Lock on delay, sleep and close. Unsaved work must survive a lock, encrypted.
5. Android: FLAG_SECURE while open, sensitive clipboard flag; check allowBackup covers no secret.
6. Web: the github.io origin is shared by all our project pages, so offer no fingerprint unlock
   there. It needs an origin of its own.
7. Tests use generated vaults only. The owner's vault and password never enter the AI context.

## Fingerprint

WebAuthn PRF gives a secret after a fingerprint check; that secret encrypts the vault key kept on
the device. So fingerprint unlock does store the key, encrypted. The password is always the fallback.
Search results disagree on Touch ID PRF in Chrome on macOS. Spike on this Intel Mac.
Android uses the Keystore with BiometricPrompt, not WebAuthn.

## Chrome extension

The extension opens the vault itself (own origin, own file handle), so Omnitext need not be open.
It is an additional reader first: suggest, fill, copy codes. Saving new logins comes after merging.

- Fill only after a click, only in the frame whose site matches the entry URL. No automatic submit.
- Exact host by default; subdomain matching by registrable domain (public suffix list); https only.
- Secrets stay in the extension, and only the chosen login reaches the page.
- Unknowns: does a file permission last across Chrome restarts for an extension, can a worker read
  it, and does PRF work in an extension page. Web search did not answer these.
- Fallback if file access fails: the extension asks an open Omnitext tab, or a small native helper.
- Import: Chrome's password CSV export. The CSV is plain text, so tell the person to delete it.
- The person turns off Chrome's own password offers to avoid two popups.

## Phases and gates

0. Spikes: library choice; PRF on the Mac; extension file access. Gate: owner picks the design.
1. Library with KeePassXC-made test vaults, both directions; merge; damaged-file tests.
2. Omnitext editor: groups, search, entries, generator, TOTP, history, attachments, safe save.
3. Chrome extension: unlock, suggest, fill, TOTP, Chrome CSV import.
4. Fingerprint in the extension, and save new logins.
5. Android: edit, fingerprint, then an Autofill service as its own project.

An independent review of the crypto and the extension comes before recommending it to the public.

## Phase 0 results

Library, 2026-12-03 (kdbxweb 2.1.1, made-up vault): opens and saves KDBX 4 with Argon2id, refuses a
wrong password and a damaged file. Elements it does not know are dropped on save, in entries and in
Meta, which breaks "what we do not understand survives". npm audit reports its xmldom as high severity.
Proposal: our own reader and writer that keeps the XML tree, on WebCrypto and hash-wasm.
Argon2id in wasm on the Intel Mac: 64 MB x10 about 1.7 s, 256 MB x4 about 3.4 s.

Fingerprint and file access, 2026-12-03 (owner's Intel Mac, test extension, Chrome 157 then 158):
- PRF works in an extension page with Touch ID, the same secret each time, also after a restart and
  Chrome's update. The key reports the "hybrid" transport, so it may be a synced passkey: to settle.
- Before the restart, the page, the worker and an offscreen document could all read the file, and the
  last two could save it. After the restart every one was back to "prompt", without access.
- After one "Allow again" click, reading was granted but writing was still "prompt". The worker's
  save failed; the offscreen one went through. Why is not known: probably a second Chrome question.
- Chrome asks again for a stored file once its permission is gone, and then offers "Allow on every
  visit". With that choice the page, the worker and an offscreen document could read and save after a
  restart, without a click. (The earlier runs chose "this time".)
- Where the test key is stored is still open (it may sync).

Decision: the extension works on the real file and asks for "on every visit" once. An encrypted copy in
its own storage is only a backup for when the permission is lost. Saves always merge with the file.
Library: our own (owner agreed, nothing better found). keepass-rs, experimental at saving, serves as an
independent check in the tests.
A native helper stays the fallback.

The owner's file is version 3 (2026-12-03): it is saved as version 3, and Manage offers the upgrade to 4.

## Chrome extension, 2026-12-03

Built in `~/dev/omnitext-passwords` (local git, not published): fingerprint, suggestions, filling, codes, Chrome import.
- The file is opened again for each need; only its composite key stays, in storage.session.
- The choice is made in the extension's own window, never in the page. Pages only get a key icon.
- Tested in a throwaway Chrome with a virtual fingerprint reader; not yet with real Touch ID or a real disk file.
