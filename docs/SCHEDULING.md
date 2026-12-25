# Scheduling and mistake tracking

Every number below is in `CONFIG` at the top of `js/srs.js`.

## Algorithm

This is SM-2, the published SuperMemo 2 method, with short learning steps added in front. Each card has an **interval** in days and an **ease**, which starts at 2.5.

**New cards** go through two steps, 1 minute and 10 minutes.

| Rating | Result |
|---|---|
| Again | Back to the 1-minute step |
| Hard | Repeat this step. On the first step, wait 5.5 minutes |
| Good | Next step; after the last one, due tomorrow |
| Easy | Skip the steps, due in 4 days |

**Review cards**, where *late* is the number of days overdue:

| Rating | New interval | Ease |
|---|---|---|
| Again | 1 day, after a 10-minute relearning step | −0.20 |
| Hard | interval × 1.2 | −0.15 |
| Good | (interval + late ÷ 2) × ease | no change |
| Easy | (interval + late) × ease × 1.3 | +0.15 |

- Hard is always at least one day longer than the last interval, Good longer than Hard, and Easy longer than Good, until the cap.
- Ease never drops below 1.3. Intervals never exceed 180 days, so every card returns within a school year.
- A study day starts at 4:00 am. A card rated at 11 pm with a 1-day interval is ready the next morning.
- Cards in the 1- and 10-minute steps are shown up to 20 minutes early when nothing else is left, rather than making you wait. The study page counts them as due for the same reason.

Example with Good every time: 1 day, 3, 8, 20, 50, 125, 180.

## New cards

New cards come in the order of units and topics, with your own cards first in each topic. The daily limit is 20 across all units; change it under Units & backup. After reaching it, the study page offers 10 more.

**How much work is that?** A simulated school year with ten units of 100 cards, one every three weeks, no studying at weekends, and about one card in eight forgotten, came to 53 answers on a typical school day and 161 on the heaviest. With 150 cards per unit it was 85 and 297. That is a good reason to keep units lean.

## What counts as one card

- Each text or image card.
- Each hidden label in image occlusion, so a hard label returns more often than an easy one.
- Each **whole** labeling diagram. The suggested rating is Good for all correct, Hard for 80% or more, and Again below that. If the diagram comes back in the same session, it asks only for the labels that were still wrong. On its next day it asks for all of them.

## Practice modes

Cram, Missed and Difficult never read or change due dates. They do update the mistake history. Again brings the card back after four others, Hard brings it back at the end, and Good or Easy finishes it.

## Missed and difficult

- **Missed**: you rated it Again, or got a diagram label wrong. It leaves the list when you rate it Good or Easy in a *later* session. Getting it right a minute after missing it does not count.
- **Difficult**: at least 3 of its last 8 ratings were Again or Hard.
