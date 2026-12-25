# Prompt for generating a unit

Attach two things to the chat: your class materials for the unit, and the site's `.zip`, which contains the format description and the checker. When updating a unit, also attach its current file, made with **Units & backup → Export** so that it includes your corrections.

Fill in the brackets and paste everything below the line.

---

Build a study unit for my anatomy site from the attached class materials. The attached ZIP is the site. Read `docs/CONTENT_SCHEMA.md` in it first and follow it exactly.

- Unit id: [unit-1]
- Unit title: [Unit 1: …]
- Version: [1]
- Topics, in order: [list them, or "use the headings in the materials"]
- Text cards: [none; I write my own]
- Output, named after the unit id: [one `.json` file with the pictures embedded, for importing] or [a folder with `unit.json` and separate pictures, for publishing on the site]

**What to make**

1. Read all of the materials first, including notes sheets and study guides. Use study guides and practice tests to decide what matters most.
2. Make image identification cards and diagrams. Make text cards only if I asked for them above.
3. Keep it lean: about 100 study points per unit (cards plus labels, as the checker counts them). Use one diagram per figure, and do not test the same structure from the same picture in several ways. Do not skip a structure that the materials label or list as required. If that needs more than 100, tell me.
4. For a figure with printed labels, use `"exercises": ["label", "occlusion"]` and give every printed label a mask. A masked label is always asked, so crop or paint out the labels you do not want to test. Leave `occlusionStyle` out, so that all labels are covered.
5. For a figure with no labels, use `"exercises": ["label"]` with a `target` on each structure.

**Accuracy**

6. Use only terms and facts from the materials, with my class's preferred term first in `answers`. You may add standard synonyms, plurals and abbreviations. Tell me which ones did not come from the materials.
7. Do not add misspellings as answers. Do not add an answer that could also name another structure in the unit.
8. If a label is unreadable, or the materials disagree with each other or with standard anatomy, do not guess. Leave it out and list it for me.
9. Fill in `source` with the file and slide or page.
10. `alt`, `prompt`, `title` and `hint` must not give away an answer.

**Images**

11. Take figures from my materials at the best quality available, cropped to the figure, JPEG or PNG, about 1600 pixels wide, and under 300 KB each where they stay sharp. Keep the whole unit under 20 MB. Do not use images from the web. Do not redraw anatomy yourself.
12. Work out coordinates from the final cropped image, as fractions of its width and height. A `target` goes on the structure itself, not on the label or the leader line. A `mask` covers the whole printed label with a small margin, and nothing else.
13. Draw every target and mask over each image, **look at the result**, and fix anything that is off. Do this for every image.

**Ids**

14. Name ids after what they test, such as `femur-greater-trochanter`, not numbers.
15. When updating a unit: start from the file I attached, keep every existing id whose card still tests the same thing, use new ids for new cards, never reuse an old id for something else, and raise the version by 1. My progress depends on this. List every id you removed and why.

**Before you hand it over**

16. Run `node dev/unit-tool.mjs check <file or folder>`, fix every error, and explain any warning you leave.
17. Open the unit in the site itself (run `node dev/serve.mjs`, then import the file, or put the folder in `content/units/` and its name in `content/units.txt`). Open each diagram on the Cards page and look at it once more.
18. Do not change any of the site's code. If the format cannot express something, tell me.

Then give me the file, or the folder as a ZIP, and a short report: number of cards, diagrams and labels per topic; anything in the materials you left out and why; and anything I should check with my teacher.
