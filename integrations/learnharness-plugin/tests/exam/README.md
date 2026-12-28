# The exam

It shows what the board makes of a request, from the first prompt to the last picture, without a model in the program: every prompt that the app would send is laid down as a file, and whoever sits the exam writes the answer into another file.

It runs the real backend (`src/backend/main.ts` in the stand-in host of `tests/board-kit.ts`) with the real engine and the calls that the page makes. No prompt, check or limit of tries is written a second time here.

## Set up

Needs Node 22.18 or newer, `npm ci` in the plugin, and a Python with `engine/requirements.txt`. An extra pack in `engine/packs/` is used when it is there.

```sh
node --no-warnings tests/exam/cli.ts start <folder> <python>    # makes the folder ready; <folder>/next.sh and <folder>/consume.sh
node --no-warnings tests/exam/cli.ts check <folder>             # are the cases in order?
```

The folder stands outside the repository. In it:

- `cases.ts`: `export const cases: Case[]`, see `types.ts` for every field. `expect`, `contrast` and any field that `types.ts` does not name in `SENT` are for whoever writes and marks the exam. They are cut off before anything runs, and appear in no prompt and no result.
- `lessons/<lesson>`: Markdown. Turns stand under the lines `## TUTOR` and `## LEARNER`; without them the whole file is what the tutor said last.
- `profiles/<profile>.md`: `GOAL:`, `BECOMING:` and `KNOWS:` as in the page. A text without these goes in as a note.
- `priors/<id>.json`: the board that already stands, when `prior` in the case only describes it: `{"asked", "title", "say", "concept", "steps": [{"box", "params", "caption", "look"}]}`. The checks of the app hold for it too; what they refuse is printed. `missing` is not read here.

## Sit it

```sh
<folder>/next.sh <id>            # DONE, or two lines: the next prompt file, and the file for its answer
<folder>/next.sh <id>.author     # the same for the new box, once <id> is DONE and says that one is ordered
<folder>/consume.sh <id> ...     # results/<id>/result.json, sheet.png and new-box.py
```

Read the prompt file, open the pictures that it names, write the bare answer into the answer file, call `next.sh` again. An answer that the app refuses comes back as the next prompt, with the reasons. The first two lines of a prompt file are ours. A profile is read first: its prompt is under `answers/profiles` and serves all cases of the same profile and language.

At most 14 cases get a new box, in the order in which `<id>.author` is first called. The others are recorded as refused by the limit of the exam. To begin a case again, delete `answers/<id>` and `boxes/<id>.*`. When something changed after an answer was given (the code, the case, an earlier answer), `next.sh` says CHANGED and which answer no longer belongs to its prompt.

Different cases may be worked on at the same time, one case only by one at a time.

`result.json`: what was sent (`sent`), every call (`calls`), the first plan, the one that passed the checks and how often it was sent back (`plan`), what the reader changed (`reader`), the boards `first`, `settled` and `final` with all words, facts, warnings, fit and sliders, and the new box (`newBox`: whether it took the place, or was only offered and why). `sheet.png` shows these boards in the wide and the narrow view at the first, middle and last moment. A box that was only offered stands apart under a red bar.

## Where it differs from the app

- **Time.** Nobody is late: an answer may take hours, no call is given up, and there is no fallback for a slow model or one that fails. Every step starts the backend anew and plays the given answers again. What the engine drew is kept in `.engine`, and a run that had to draw is repeated before its prompt is laid down, so the limits of the app for pictures and numbers never drop one of them.
- **Order.** The author of a new box starts when the reader is done with the board; in the app the two may overlap. The first prompt that needs the reader waits for the picture.
- **The learner** looks on for 20 seconds and touches nothing, so a box that may take the place always does. In the app a touch turns it into an offer. For a box that was only offered, the click on "Show it" is made at the end, to see what it would show.
- **A fresh installation** for each case: no boxes from other cases, no earlier boards, no ideas or connections, no limit of new boxes a day.
- **The model** always sees pictures, and one answers for all parts. An answer may be of any length. Pictures are JPEG files next to the prompt, the same bytes as in the message.
- **The page is not run.** Its part is repeated in `request()` in `run.ts`: "passage" sends the marked text as the request, "now" sends the words of the button with the tutor's last message, and in both `ask` is not sent. The view is narrow, and wide for the tutor; the theme is dark; the language is that of the case. `view` and `theme` in the case change this. Words that the page itself takes for a button, and those with a ready picture, are refused by `check`, for no model is asked about them.
- **"tutor"** begins at its tool call: what the tutor thinks before, and says after, is not a part of it. Only the marked passage goes with the call, as in the app; `lesson` is then for the reader of the exam.
- **A prior** is planned by the file and read by nobody; its new box, if it would want one, is never begun.
- **The sheets** always show both views in three moments. A box of the learner's gets the additional close moments that the engine gives its reader.
