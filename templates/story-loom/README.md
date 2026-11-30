# Story Loom Template

A spatial, Nabokov-style visual loom and Tinderbox-inspired card board for authoring and assembling braided, multi-strand narratives.

Built for non-linear, associative story ideation: scatter sparks, track parallel character timelines, manage emergent narrative clustering, and compile drafts without forcing premature linear rasterization.

---

## Configuration & JSON Store Contract

The template reads configuration and persists all cards in Television's real-time JSON store (`/sdk/v1/resources.js`).

### Store Structure

```json
{
  "title": "Novel Title / Project Name",
  "subtitle": "Arc Subtitle or Thematic Framing",
  "strands": [
    { "id": "strand-a", "name": "🌿 Strand A (Character / Thread A)", "icon": "🌿" },
    { "id": "strand-b", "name": "⚔️ Strand B (Character / Thread B)", "icon": "⚔️" },
    { "id": "strand-c", "name": "🍄 Strand C (Character / Thread C)", "icon": "🍄" },
    { "id": "convergence", "name": "🏰 Convergence (Climax / Synthesis)", "icon": "🏰" }
  ],
  "cards": {
    "card_1": {
      "title": "Scene or Fragment Title",
      "strand": "strand-a",
      "phase": "phase-1",
      "pov": "Protagonist",
      "status": "spark",
      "words": 150,
      "summary": "Plot beat or sensory stakes summary.",
      "text": "Draft prose, dialogue notes, or raw associative sparks.",
      "tags": ["inciting-incident"],
      "order": 10
    }
  }
}
```

---

## Features

1. **Quick Spark Hopper:** Top-of-page text bar to immediately dump dialogue scraps or sensory observations into any strand or the Carrier Bag.
2. **Parallel Braid Lanes:** Configurable horizontal lanes showing cards in sequence. Cards can be dragged between lanes or reordered within a lane.
3. **The Carrier Bag:** Holding area at the bottom for unplaced ideas, thematic invariants, and dialogue notes waiting for a timeline home.
4. **Slide-Over Detail Drawer:** Full editor for titles, POV, phases (`prequel`, `phase-1`, `phase-2`, `phase-3`, `unplaced`), status (`spark`, `rough-draft`, `finished`, `planned`), and draft text.
5. **Compiled Outline Export:** One-click markdown export grouping all cards across phases and strands for copying into Obsidian or word processors.
