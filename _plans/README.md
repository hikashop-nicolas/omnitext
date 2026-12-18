# Omnitext plans

## Active

- [CONSOLIDATION.md](CONSOLIDATION.md): post-2.16 priorities for reliability, speed, shared editor tests, usability and phone-to-PC transfer.

- **AUDIT_2026-07.md** — living tracker of OPEN items across omnitext + richdoc +
  sheetedit. Fixed items move out to `archive/AUDIT_2026-07_SHIPPED.md`.
  This is the main "what to do next" list.
- **PLAY_STORE.md** — published. Standing runbook for shipping a release, plus the
  console answers and listing copy. The publication checklist itself is done and
  archived.
- **COLLABORATION_PLAN.md** — draft, not started: live multi-peer editing with no
  server, targeting sheetedit, richdoc and subedit rather than text alone. Binds per
  editor; shares logical edits over an immutable base file. Phased with go/no-go gates.
- **TAURI_PLAN.md** — deferred: desktop app (Windows/Linux/macOS) via Tauri with OS
  file association. Pick up after web polish.
- **SCORE_PLAN.md**: in progress, sheet music (MuseScore, MusicXML, MIDI, ABC,
  Guitar Pro) viewing, playback and note entry via the scoredit lib (OSMD per system,
  webaudio-tinysynth). Phase 0 spike done 2026-11-10.
- **SCORE_COLLAB_PLAN.md**: draft for review, scores in a shared session: editing
  together (one shared entry per bar of a part, ordered bar inserts), following the
  conductor's playback, and sound in sync across devices after measuring it.
- **AUDIO_TO_SCORE_PLAN.md**: draft for review, transcribing a recording into a score
  (Basic Pitch notes, Beat This! bars, Spleeter stems for songs). Spike and model
  bake-off done 2026-11-15; next is measuring on the phone.
- **FORMAT_COVERAGE_REPORT.md** — 2026-07-10 gap analysis and library survey that
  grounds the next round of format work. Reference, not a checklist.

## Archive (shipped / historical, kept as design record)

- `plan.md`, `plan-review.md` — the founding design + its adversarial review. The
  app is built well past these.
- `GEO_EDITOR_PLAN.md`, `GEO_EDITOR_ENHANCEMENTS_PLAN.md` — GeoJS map editor; Phases
  A-J all shipped.
- `ANDROID_PLAN.md` — Capacitor Android build; shipped (CI publishes signed APK).
- `AUDIT_2026-07_SHIPPED.md` — companion shipped-log for AUDIT_2026-07.md.
- `PLAY_STORE_PUBLICATION.md` — the Google Play publication checklist, completed.
