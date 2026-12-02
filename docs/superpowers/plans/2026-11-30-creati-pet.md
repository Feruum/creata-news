# Creati Website Pet Implementation Plan

**Goal:** Bring the approved pixel-art cat to the public Creata News site and both shared admin modes.

**Architecture:** A shared client component in `@creata/brand` owns the pet artwork, preferences, movement and input. A pure model chooses activities and constrains position. Mount it once in the public root layout and in the shared admin provider.

**Tech Stack:** React, TypeScript, CSS sprite atlas, pointer events, browser animation frames, Bun tests.

- [x] Prepare the transparent 16-pose atlas from the approved character art.
- [x] Test and implement the activity and viewport model: walk, rest, sleep, curiosity, stretch, groom, reactions, and clamping after drag/resize.
- [x] Build the pet overlay with interruptible autonomous movement, mouse/touch drag, keyboard interactions, localized pause/hide/restore controls, and reduced-motion handling.
- [x] Mount once in the public site and shared Editorial/Hermes application.
- [x] Run model tests and public/Hermes browser checks for visible sprites, roaming, drag (mouse and touch), pause, hide/restore, and narrow viewports.
- [x] Verify Editorial integration in the browser; initial run passed.
- [ ] Repeat full Editorial/Hermes workspace type checks after unrelated in-progress editor changes are complete (missing bulk-intake module, ArticleWorkspace export, and QuickIntake prop).

The ImageGen atlas is packaged as a transparent 256×256 PNG, with 16 equally sized 64×64 cells, in `packages/brand/assets/creati-pet.png`. The approved #23 design retains its three lavender forehead stripes, indigo coat, cream eyes and paws, and striped tail. The asset is shared across Next and Vite without external requests.

Verification: 144 repository unit tests passed, brand and public TypeScript checks passed, three public browser tests and one Hermes browser test passed. Editorial passed before concurrent editor changes introduced an unrelated Vite error overlay; the pet-specific source was not involved.
