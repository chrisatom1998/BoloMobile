# Adding lessons

One lesson teaches one phrase. You give Bolo the phrase and a few lines about it, and the app builds
everything else: the "before you start" page, the hear it / say it / reply to Asha turns, the answer
sheets with their "Good to know" tip, and the finish screen. You never design screens.

## The easy way

On the Mac, in the BoloMobile folder, run:

```
npm run lesson:add
```

It asks eight questions, one at a time, each with an example:

| Question | Example |
| --- | --- |
| Which plan does it go in? | Eat with ease (or "A new plan") |
| Lesson title | Ask for the bill |
| The phrase in English | Please bring the bill. |
| The phrase in Hindi letters | बिल ले आइए। |
| How it sounds, in English letters | Bill le aaiye. |
| The moment it is for, in English | You have finished eating and the waiter walks past your table. |
| The same moment in Hindi (Asha says it) | आपने खाना खा लिया है और वेटर आपकी मेज़ के पास से गुज़रता है। |
| One "Good to know" line | "Le aaiye" is a polite way to ask someone to bring something. |

If an answer has a problem (for example the phrase is already taught, or the Hindi is typed in English
letters), it says so and asks again. Nothing is saved until you answer "y" to "Save this lesson?".

When you finish, it does two more things by itself:

1. Records Asha's voice for the new lines (this needs the internet).
2. Checks that each new lesson builds correctly in the app.

Then the lesson is ready to go out in a pull request like any other change.

You can also just ask Claude: "add a lesson for 'Where is the bathroom?' to Get around town". Claude
writes the Hindi, fills in the same answers, makes the picture, records Asha's voice and runs the same
checks.

## Where a lesson can go

- **An existing plan.** The lesson goes at the end, so "Eat with ease" becomes 11 lessons.
- **A new plan.** The generator asks for the plan's name, a one-line description, a kind (Food, Travel,
  Everyday, Health, Social or Work), a level, a place and three Hindi words. A new plan shows in the
  app once it has **3 lessons**, because each turn shows the phrase beside two others from the same plan.

## The lesson builder page

There is also a web page that does the same job with a form, a live preview, a "Write the Hindi for
me" button and an "Add to the app" button that opens the pull request for you. Ask Claude for the
"Bolo lesson builder" link.

## Pictures

Each built-in lesson opens with a wide picture of the situation. An added lesson can have one too. It
is optional: without one, the lesson shows Asha instead.

The picture is made automatically. When you press "Add to the app" on the lesson builder page without
dropping a picture in, Claude makes one in the house style. To do the same yourself, run:

```
npm run lesson:picture
```

It makes a picture for every added lesson that has none, saves it in the right size and connects it to
the lesson. It needs an OpenAI key (`OPENAI_API_KEY`) and ffmpeg. Look at each picture before it ships.
To try one again: `npm run lesson:picture -- --lesson "Ask for the bill" --redo`.

You can still bring your own picture. The lesson builder page writes a picture prompt in the house
style, takes the picture you drop back in, and sends it along with the lesson. By hand: save the picture as
`assets/images/lessons/added/<name>.webp` (553 by 272, about twice as wide as tall), add
`"image": "<name>.webp"` to the lesson's block in `src/data/added-lessons.json`, then run
`npm run lesson:images`.

## Other commands

| Command | What it does |
| --- | --- |
| `npm run lesson:list` | Shows every plan and the lessons you have added. |
| `npm run lesson:check` | Checks the added lessons and lists anything to fix, in plain words. |
| `npm run lesson:images` | Refreshes the list that tells the app which picture goes with which added lesson. |
| `npm run lesson:picture` | Makes a picture for every added lesson that has none. |
| `npm run lesson:audio` | Records Asha's voice for any new lines. Off a Mac it needs ffmpeg. |

## Fixing or removing a lesson

Added lessons live in one file: `src/data/added-lessons.json`. Each lesson is one block of eight lines.
Change the words between the quotes, or delete the block (and the comma before it), then run
`npm run lesson:check`. If you changed any Hindi, run `npm run lesson:audio` too.

Removing a lesson that learners have already finished does not break their progress, but lessons after
it in the same plan move up one place, so do it before a release rather than after.

## What gets checked

- Every answer is filled in, the Hindi is in Hindi letters and the rest is in English letters.
- The phrase is not already taught, and no other lesson in the plan has the same English meaning.
- A new plan has at least three lessons and three single Hindi words.
- Asha has a recording for every new Hindi line.
- The app can build every turn, including the fill-the-gap reply.

The same checks run on every pull request, so a lesson with a mistake or a missing recording cannot
reach the app.
