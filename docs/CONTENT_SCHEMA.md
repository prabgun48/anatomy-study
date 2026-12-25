# Content format

Format version 1. The rules on this page are enforced by `js/schema.js`, which checks every unit before it is used. `content/units/demo/` is a complete sample.

## One file per unit

A unit is one JSON file with its pictures embedded, such as `unit-1.json`. The same file works in both places:

| | Imported | Published |
|---|---|---|
| How | Units & backup → Choose files | Upload it to `content/units/`, and add `unit-1` to `content/units.txt` |
| Who can see it | Only that browser | Anyone with the address |

A published unit can also be a **folder**, `content/units/unit-1/`, with `unit.json` and separate picture files. Prefer this form for a published unit with more than about 1 MB of pictures: a single file is read completely each time the site opens, while a folder's pictures are read when shown. Imported units do not have this problem, because the browser stores their pictures separately. The demo unit is a folder.

`content/units.txt` has one name per line. Lines starting with `#` are ignored. Units are listed in number order, whatever their order in the file.

`node dev/unit-tool.mjs bundle <folder> <file.json>` turns a folder into a single file. So does **Export** on the Units & backup page, which also writes in any corrections made on that device.

## Main file

```json
{
  "format": "anatomy-study-unit",
  "schemaVersion": 1,
  "unit": { "id": "unit-1", "title": "Unit 1: …", "description": "optional", "version": 1 },
  "topics": [{ "id": "directional-terms", "title": "Directional terms" }],
  "cards": [],
  "diagrams": [],
  "include": ["cards.json", "diagrams.json"],
  "images": { "images/femur.png": "data:image/png;base64,…" }
}
```

- `images` embeds the pictures. In a folder it is left out, and pictures are files instead.
- `include` works only in a folder. Each listed file is an object with any of `topics`, `cards` and `diagrams`, which are added to the main file's. Split a unit however is easiest to edit.
- `unit.title` should start with the number, such as `Unit 1: Body organization`.
- `unit.version` is a whole number. Raise it with every change. If a unit is both published and imported, the higher version is used, and the published one if they are equal.

### Ids

Ids are lowercase letters, digits and single hyphens: `greater-trochanter`. The unit id cannot be `local`. Cards and diagrams share one set of ids within a unit; hotspot ids are unique within their diagram.

**Progress and corrections are attached to ids.** Keep an id when you fix wording, answers, images or coordinates. Use a new id when the card now tests something different. Never give an old id to a new card.

## Fields every card and diagram has

| Field | Required | Meaning |
|---|---|---|
| `id` | yes | See above |
| `topic` | yes | An id from `topics` |
| `category` | yes | Study category, such as `Terminology`, `Structure`, `Function`, `Identification` |
| `note` | no | Shown after the answer |
| `source` | no | Where it came from, such as `Lecture 3, slide 12`. Shown on the Cards page |

## Text card

```json
{
  "id": "anther-role", "type": "text", "topic": "flower", "category": "Function",
  "front": "Which part of a flower produces pollen?",
  "back": "The anther",
  "answers": ["Anther", "Anthers"]
}
```

With `answers`, you type the answer. Without it, you flip the card and grade yourself.

## Image identification card

```json
{
  "id": "img-sepal", "type": "image", "topic": "flower", "category": "Identification",
  "prompt": "Name the marked structure.",
  "image": "images/flower.svg",
  "alt": "Cutaway drawing of a flower with one part marked",
  "answers": ["Sepal", "Sepals"],
  "marker": { "x": 0.7083, "y": 0.7153 },
  "masks": [{ "x": 0.1, "y": 0.8, "w": 0.2, "h": 0.05 }]
}
```

`marker` (optional) puts a pin on one point. `masks` (optional) cover printed text until the answer is shown. `alt` must describe the picture without naming the answer.

## Diagram

One diagram can be used for labeling, for occlusion, or both.

```json
{
  "id": "leaf-parts", "topic": "leaf", "category": "Identification",
  "title": "Parts of a leaf",
  "image": "images/leaf-labeled.svg",
  "alt": "Drawing of a leaf with leader lines to its parts",
  "exercises": ["label", "occlusion"],
  "occlusionStyle": "hide-all",
  "hotspots": [
    {
      "id": "blade",
      "answers": ["Blade", "Lamina", "Leaf blade"],
      "target": { "x": 0.62, "y": 0.41 },
      "mask": { "x": 0.5729, "y": 0.0611, "w": 0.0917, "h": 0.0704 },
      "hint": "optional"
    }
  ]
}
```

| Field | Meaning |
|---|---|
| `target` | A point on the structure. Labeling puts a numbered pin there |
| `mask` | A box over the printed label. Required for occlusion |
| `occlusionStyle` | `hide-all` (default) covers every label and asks for one. `hide-one` leaves the others readable, which gives them away for the cards that follow, so use it only for a few labels that need each other as context |

Every hotspot needs a `target`, a `mask` or both. In labeling, a mask with no target carries the number itself. **If the picture has printed labels, every label needs a mask**, or it will show the answer.

### Coordinates

`x`, `y`, `w` and `h` are fractions of the picture, from 0 to 1. `x` and `y` are measured from the top left corner, and for a mask they are its top left corner.

```
x = pixels from the left ÷ picture width
y = pixels from the top  ÷ picture height
```

To check them, open the diagram on the Cards page, which shows every pin and mask. **Move pins** corrects them by dragging. A correction is stored on that device and applies until a later version of the unit changes that position.

### Answers

List the preferred term first; it is the one shown. Add real synonyms, common abbreviations, and singular and plural. These differences are ignored automatically, so do not add variants for them: capitals, accents, apostrophes, punctuation, spaces and hyphens, `&` for `and`, a leading "the" or "a", and an explanation in parentheses. Do not add misspellings.

## Images

PNG, JPEG, WebP, GIF or SVG, about 1600 pixels wide so that they stay sharp when enlarged. An SVG needs `width` and `height` attributes on its `<svg>` element. Paths are relative to the unit folder; web addresses are refused, so the site never depends on another server. When a picture in a folder changes, give it a new file name, so that no device combines an old saved picture with new coordinates.

## Backup file

Made under Units & backup. You should not need to edit one.

```json
{
  "format": "anatomy-study-backup", "version": 1, "contents": "full",
  "exportedAt": "2026-09-01T18:00:00.000Z",
  "settings": { "newPerDay": 20 },
  "progress": [{ "key": "demo:leaf-parts#blade", "sched": {}, "stats": {} }],
  "cards": [{ "id": "local:…", "unitId": "unit-1", "front": "…", "back": "…" }],
  "corrections": [{ "key": "unit-1:femur-parts#head", "answers": ["…"], "place": null }],
  "unitList": [{ "id": "unit-1", "title": "Unit 1: …", "version": 1 }],
  "units": []
}
```

`contents` is `full` or `cards`. `unitList` names the units imported on that device; `units` holds the files themselves only in a "Save everything" export. Progress keys are `unit:card`, `unit:diagram` for labeling, `unit:diagram#hotspot` for occlusion, and `local:…` for cards you wrote. Deleted cards are kept as `{ "id", "deleted": true, "updatedAt" }` so that an older backup cannot bring them back.
