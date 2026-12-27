# Strength Companion user guide

Strength Companion is a training log that runs in your web browser and works offline. Everything you log stays on your device unless you turn on a backup. This guide walks through every part of the app.

Screenshots are taken at phone width with demo data.

## Contents

1. [Getting started](#getting-started)
2. [Finding your way around](#finding-your-way-around)
3. [Logging a workout](#logging-a-workout)
4. [Focused workout mode](#focused-workout-mode)
5. [Rest timer](#rest-timer)
6. [EMOM workouts](#emom-workouts)
7. [StrongLifts 5×5](#stronglifts-55)
8. [Custom programs](#custom-programs)
9. [Weekly schedule](#weekly-schedule)
10. [Templates](#templates)
11. [Exercise library](#exercise-library)
12. [History and calendar](#history-and-calendar)
13. [Progress charts](#progress-charts)
14. [Plate calculator](#plate-calculator)
15. [Settings](#settings)
16. [Backup and restore](#backup-and-restore)
17. [Troubleshooting](#troubleshooting)

---

## Getting started

### Open the app

Open the app's web address in your browser. The first visit downloads the app (about 130 KB). After that it works with no internet connection.

### Install it on your phone (recommended)

Installing puts an icon on your home screen and opens the app full screen, without the browser bars.

- **iPhone / iPad (Safari):** tap the Share button, then **Add to Home Screen**.
- **Android (Chrome):** tap the ⋮ menu, then **Install app** or **Add to Home screen**.
- **Desktop (Chrome / Edge):** click the install icon at the right end of the address bar.

### Your data lives on this device

Workouts are stored in the browser on the device you use. They don't sync between your phone and your computer on their own, and clearing the browser's site data deletes them. Set up a backup early. See [Backup and restore](#backup-and-restore).

---

## Finding your way around

The tabs across the top are:

| Tab | What it's for |
|---|---|
| **Workout** | Today's session: start, log and complete workouts |
| **Program** | StrongLifts settings, your custom programs and the weekly schedule |
| **Templates** | Saved workouts you can start again |
| **Exercises** | Your exercise library |
| **History** | Every completed workout |
| **Calendar** | Workouts by month |
| **Progress** | Charts for each exercise |
| **Plates** | Plate calculator |
| **Settings** | Plates you own, bar weight, rest timer, backup download |
| **Backup** | Full backups, Google Drive, WebDAV and snapshots |

On a phone, the less common tabs are in the **More ▾** menu at the right. While a menu tab is open, the More button shows its name.

---

## Logging a workout

### Ways to start

On the **Workout** tab:

- **Today's schedule panel.** If you've assigned a workout to today in the [weekly schedule](#weekly-schedule), it appears at the top with a **Start today's workout** button. Otherwise the panel shows the next workout from your active program.
- **From template** starts a saved [template](#templates).
- **Custom workout** starts a blank workout so you can add any exercises.

Starting something new while a workout is in progress asks before replacing it.

<p><img src="images/workout-today.png" alt="Workout tab showing today's scheduled EMOM day with a Start today's workout button" width="300"></p>

### Workout details

- **Workout name** and **Date**. The date defaults to today. Change it to log a session from another day.
- **Session RPE (optional):** how hard the whole session felt, from 1 to 10.
- **EMOM:** turns the workout into an interval workout. See [EMOM workouts](#emom-workouts).

### Adding exercises

Tap **Add exercise** to open the picker. Narrow the list with the search box or the **Category** and **Equipment** chips. The number on each chip shows how many exercises match your other filters.

When you add an exercise you've done before, its sets, weights and warm-ups are filled in from the last time.

### Logging sets

Each exercise card has **Warm-up sets** and **Working sets**. Each set row has:

- **Weight** in pounds
- **Reps** (warm-ups) or **Actual reps** (working sets): change this to what you really did
- A **checkbox**: tick it when the set is done

Only ticked working sets count toward progress charts and program progression. Warm-ups are never counted.

<p><img src="images/workout-logging.png" alt="An exercise card with warm-up and working sets, some ticked, and last session's note" width="300"></p>

### Shortcuts on each exercise

| Button | What it does |
|---|---|
| **Add warm-up set** | Adds a warm-up row |
| **Add set** / **Remove last set** | Adds or removes a working set |
| **Plates** | Opens the plate calculator for this weight and this exercise's bar |
| **All +5 / All −5 / All +2.5 / All −2.5** | Moves every working set by that amount, keeping the differences between sets |
| **Remove** | Takes the exercise out of this workout |

**Changing the first working set's weight** copies that weight to every working set of that exercise. You can still change later sets on their own afterward, for example for a back-off set.

### Notes

- **Notes for this exercise:** pain, form cues, seat settings and so on. Next time you do the exercise, the last note appears as a reminder above the sets.
- **Workout notes:** how the session went overall.

### Completing the workout

Tap **Complete workout & create backup**. This will:

1. Save the workout to History.
2. Update program weights if it was a program workout (see [StrongLifts](#stronglifts-55) and [Custom programs](#custom-programs)).
3. Take a local snapshot.
4. Run whichever backups you've turned on (file download, Google Drive, WebDAV).

### Nothing is lost if you close the app

The workout in progress saves itself as you go. If you reload, close the app or your phone dies, it's restored the next time you open the app.

---

## Focused workout mode

Program and template workouts open in **focused mode**: one exercise at a time, full screen. For a custom workout, tap **Start focused workout** under the exercise list.

- The top shows **Exercise 2 of 5** and a progress bar of finished exercises.
- When you tick the last working set of an exercise, the next exercise opens automatically.
- **Previous** and **Next exercise** move between exercises by hand. Next asks first if sets are still unticked.
- **← Workout overview** goes back to the full list with every exercise.
- On the last exercise, **Finish workout & create backup** completes the session.

<p><img src="images/focused-mode.png" alt="Focused mode showing one exercise, with the rest timer running at the bottom" width="300"></p>

---

## Rest timer

When you tick a set, a rest timer can start at the bottom of the screen.

- **−30s / +30s** shorten or lengthen the rest. **Skip** ends it.
- When it ends, the phone vibrates (where supported) and beeps.
- Turn auto-start on or off and set the rest times for working sets and warm-ups on the **Settings** tab.
- Each custom program can set its own rest times in the program editor.
- The rest timer is off during EMOM workouts, because the EMOM timer runs the pace.

---

## EMOM workouts

EMOM means "every minute on the minute". At the start of each minute you do your reps, and whatever time is left in the minute is your rest. Strength Companion runs the clock, beeps for you and moves through the exercises in order.

### How the app thinks about EMOM

**Each working set is one interval.** If an exercise has 10 working sets, you'll do it for 10 minutes. The interval is 60 seconds by default and can be anything from 10 to 600 seconds, for example 120 for "every 2 minutes". Exercises run back to back with no break between them.

### Three ways to set one up

1. **Any workout:** on the Workout tab, tick **EMOM** and set the **Interval (seconds)**. Add exercises and set the number of working sets (minutes) for each.
2. **Program day:** in a [custom program](#custom-programs), tick **EMOM day** on a day. The **Sets** field becomes **Minutes**, up to 60 per exercise.
3. **Template:** save an EMOM workout as a template and it stays an EMOM workout. The app also includes a built-in [Kettlebell EMOM](#built-in-kettlebell-emom).

### Running the timer

1. Start the workout. Program and template workouts open in focused mode. For a custom workout, tap **Start EMOM workout**.
2. Tap **Start EMOM** on the timer panel.
3. A **10 second "Get ready"** countdown gives you time to pick up the weight.
4. Work through the intervals. The timer starts at the current exercise's first unticked set.

<p>
  <img src="images/emom-ready.png" alt="EMOM timer ready to start, showing 1:00 and the first exercise" width="300">
  <img src="images/emom-upnext.png" alt="EMOM timer in the 10-second warning on the last minute of swings, with the Up next box showing goblet squats" width="300">
</p>

*Left: ready to start. Right: last minute of swings, inside the 10-second warning, with the **Up next** box.*

### What you'll hear and see

| When | Sound | Screen |
|---|---|---|
| 10 seconds left | Two short beeps | Timer turns orange |
| 3, 2, 1 | One beep each second | Timer turns red |
| New interval starts | One long high beep (and a vibration) | Timer resets |
| Whole workout finished | Three-tone chime | "EMOM complete" |

The 10-second warning is skipped for intervals of 12 seconds or less.

The panel also shows:

- **Minute 3 of 10** (or **Interval 3 of 10** if the interval isn't 60 s)
- What to do right now: exercise, reps and weight
- The set you're on, outlined in the list below
- **Total left** for the whole workout
- **Up next** box: on the last set of each exercise, a box under the timer shows the next exercise with its minutes, reps, weight and equipment, so you can get the right weight ready. On the very last set of the workout it reads **Last set of the workout**.

### Sets are ticked for you

When an interval ends, that set is ticked off with the reps that were filled in. **If you came up short, change the reps or untick the set.** Progress and program progression use what's logged.

### Timer buttons

- **Pause / Resume:** while paused you can move between exercises. If you resume on a different exercise, the timer starts there with a fresh 10-second lead-in.
- **Skip:** ends the current interval now and moves on.
- **Stop:** stops the timer. Ticked sets stay ticked. **Start EMOM** starts again from the first unticked set.
- **Previous / Next exercise** are locked while the timer is running.
- Going back to the **Workout overview** pauses the timer.

### Tips for EMOM

- **Keep the app on screen.** The screen stays awake while the timer runs (on browsers that support it). If you switch to another app, the timer still keeps time and catches up when you come back, but beeps during that gap may be missed.
- **iPhone:** the silent switch mutes the beeps. Flip it to ring and turn the volume up.
- **Want to try it fast?** Set the interval to 15 seconds and give each exercise 2 sets.
- **Holds:** for exercises with "hold" in the name, the reps box means **seconds**, and the timer says "sec" instead of "reps".

### Built-in Kettlebell EMOM

On the **Templates** tab you'll find **Kettlebell EMOM**, a 30-minute session:

| Exercise | Minutes | Each minute |
|---|---|---|
| Kettlebell swing | 10 | 10 reps |
| Kettlebell goblet squat | 8 | 8 reps |
| Kettlebell suitcase hold | 6 | 20 seconds per arm |
| Kettlebell row (bent over, one arm) | 6 | 8 reps per arm |

For per-arm exercises, **do both arms inside the same minute**: for example, hold 20 s on the left, 20 s on the right, then rest.

Weights start blank. Enter them the first time and they're filled in from then on. The template can't be deleted, but you can change it: start it, adjust the minutes or reps, then **Save as template** using the same name.

---

## StrongLifts 5×5

A built-in beginner barbell program. It can't be deleted.

### The workouts

- **Workout A:** Squat 5×5, Bench press 5×5, Barbell row 5×5
- **Workout B:** Squat 5×5, Overhead press 5×5, Deadlift 1×5

Workouts alternate A, B, A, B…

### How weights move

- **Success** (every set done with 5 reps): the weight goes up next time, by +5 lb, or +10 lb for deadlift.
- **Missed reps:** you repeat the same weight.
- **Three failures in a row:** the weight drops by 10% (a deload).

### Settings (Program tab → StrongLifts → Settings)

- Which workout is next (A or B)
- The working weight and the "add on success" amount for each lift
- Default bar weight and rounding
- Failures before deload and the deload percentage
- **Add warm-up sets automatically:** an empty-bar set plus sets at about 40%, 60% and 80% of the working weight

---

## Custom programs

Build your own multi-day program on the **Program** tab with **New program**.

### Building a program

<p>
  <img src="images/program-editor-emom.png" alt="Program editor with an EMOM day: interval field and exercises measured in minutes" width="300">
  <img src="images/program-editor-weight.png" alt="Program editor showing the Increase the weight automatically checkbox unticked for kettlebell exercises" width="300">
</p>

- **Program name** and **rest times** for working sets and warm-ups.
- **Days:** add as many as you like, and rename each one. Days run in order and then start over.
- **Exercises:** add them one at a time with **Add exercise**, or all at once with **Add from template**. Reorder them with ↑ ↓.
- **EMOM day:** turns the day into an [EMOM](#emom-workouts) workout with its own interval.

Each exercise has:

| Field | Meaning |
|---|---|
| **Sets** (or **Minutes** on EMOM days) | Number of working sets |
| **Weight (lb)** | Starting weight. Leave blank to pick it during the first workout |
| **Min reps / Max reps** | The rep range you work within |
| **Increase the weight automatically** | Whether the app adds weight when you top out the rep range |
| **Add on success (lb)** | How much to add (only shown when the box above is ticked) |
| **Add warm-up sets** | Generates warm-ups from the working weight |

### How progression works (double progression)

You work inside a rep range, for example 8 to 12 reps:

1. Start at the bottom of the range.
2. Each session, try to beat your reps at the same weight. Next time, your sets are filled in with the reps you hit.
3. When **every set reaches the max reps**, the weight goes up by **Add on success** and your reps go back to the bottom of the range.
4. If you miss sets or fall below the min reps, you repeat the weight.

### Turning off automatic weight increases

Kettlebells and fixed dumbbells jump in big steps, so you can't just add 5 lb. Untick **Increase the weight automatically** and the weight stays where it is until you change it yourself. Next time starts from the reps you actually did, so you keep building reps.

The box starts **unticked** for kettlebell exercises and for every exercise on an EMOM day. Barbell and other exercises start ticked.

### Managing programs

<p><img src="images/programs.png" alt="Programs tab with StrongLifts and a custom Kettlebell strength program" width="300"></p>

- **Make active:** the active program is what the Workout tab offers on days with nothing scheduled. You can also switch programs from the Workout tab.
- **Edit**, **Duplicate** and **Delete** are on each program card. Deleting a program never affects past workouts.

---

## Weekly schedule

At the bottom of the **Program** tab, choose what happens on each day of the week:

- **Use active program:** offer the next day of your active program
- **Rest day:** the Workout tab says it's a rest day
- **StrongLifts 5×5:** continues the A/B rotation
- **A specific custom program day**, for example "Upper/Lower — Upper"

On the day, the Workout tab shows the scheduled workout with a **Start today's workout** button.

<p><img src="images/weekly-schedule.png" alt="Weekly schedule with StrongLifts, kettlebell days and a rest day assigned" width="300"></p>

---

## Templates

A template is a saved workout: its exercises, sets, reps, warm-ups and EMOM setting.

<p><img src="images/templates.png" alt="Templates tab with the built-in Kettlebell EMOM and a user template" width="300"></p>

- **Save one:** build a workout, then tap **Save as template** and give it a name. Using an existing name replaces that template.
- **Start one:** use **Start** on the Templates tab, or **From template** on the Workout tab.
- **Weights:** when you start a template, each exercise uses the weights from the last time you did it, or the template's weights if you've never done it. Templates never add weight on their own.
- **Change one:** start it, edit the workout, and save it again with the same name.
- **Rename / Delete** are on each card. Built-in templates can't be deleted.

Exercises you've since deleted from your library are skipped, and you'll see a message saying how many.

---

## Exercise library

The **Exercises** tab lists every exercise you can use. New installs come with about 150 built-in exercises: barbell, trap bar, dumbbell, kettlebell, EZ-bar, landmine, cable, machine and bodyweight lifts, plus jumps, carries, grip, neck, core and conditioning work.

### Finding exercises

<p><img src="images/exercises.png" alt="Exercise library filtered to kettlebell exercises" width="300"></p>

Use the search box and the **Category** and **Equipment** chips. The line underneath shows how many exercises match. **Clear filters** resets everything.

### Adding and editing

Tap **Add exercise**, or **Edit** on any exercise:

- **Name**, **Category**, **Equipment**
- **Notes, setup and form cues:** shown on the exercise during workouts
- **Bar weight (lb, optional):** for a bar other than your default, for example 15 for a curl bar. Leave it blank to use the default bar.
- **Working sets** and **Target reps:** used when you add the exercise to a custom workout for the first time

**Delete** is inside the edit dialog. Past workouts and progress keep the exercise. If templates or programs use it, the app tells you before you delete, and they'll skip it afterward.

### Getting back built-in exercises

**Add missing built-in exercises** adds any built-in exercise you don't have. It never changes exercises you already have or have edited.

### Importing exercises

**Import exercise library** loads a JSON file. The format is described in the [README](../README.md#exercise-import-format). Exercises with a matching ID are updated; a new exercise with the same name as an existing one is skipped.

---

## History and calendar

### History

Every completed workout, newest first. Each card shows the date, the exercises with working sets completed and the top set, your notes, the session RPE, and "EMOM" for interval workouts.

**Delete** removes a workout from history, the calendar and progress charts. Program weights don't change.

<p><img src="images/history.png" alt="History showing a Kettlebell EMOM and a StrongLifts workout" width="300"></p>

### Calendar

- Use **‹ ›** to change month and **Today** to jump back.
- Days with workouts are shaded. **A** or **B** marks a StrongLifts workout; a dot marks any other workout.
- Tap a day to see its workouts below the calendar.
- **Log a workout on this date** sets the Workout tab's date to that day, for filling in a session you forgot to log.

<p><img src="images/calendar.png" alt="Calendar for December with A/B and dot markers and a selected day" width="300"></p>

---

## Progress charts

Pick an exercise and what to show:

- **Top set weight:** the heaviest ticked working set each session
- **Estimated 1RM:** an estimate of your one-rep max, from the Epley formula (weight × (1 + reps ÷ 30))

Below the chart you'll see the start, latest, change and best values, then your last 10 sessions with any notes. Only ticked working sets count.

<p><img src="images/progress.png" alt="Progress chart of barbell squat top set weight rising over a month" width="300"></p>

---

## Plate calculator

1. Choose the exercise, so the app uses its bar, or use the default bar.
2. Enter the **target weight**, or tap a quick button for your StrongLifts weights.
3. The app shows the plates **per side**, from the inside out.

It only uses the plates you own (set them in Settings). Among equal options it picks the fewest plates, then prefers 45s. If you can't load the exact weight, it shows the closest weight under the target and how far short it is.

The **Plates** button on any exercise during a workout opens the calculator with that weight already filled in.

<p><img src="images/plates.png" alt="Plate calculator loading 225 lb with two 45 lb plates per side" width="300"></p>

---

## Settings

Settings save as soon as you change them.

<p><img src="images/settings.png" alt="Settings tab with the plate inventory" width="300"></p>

- **Plates you own:** enter the **total** count of each plate size, counting both sides. 4 plates means 2 per side; an odd plate is a spare. **Reset to defaults** restores the starting set.
- **Default bar:** used by any exercise without its own bar weight.
- **Rest timer:** auto-start when you tick a set, plus the rest times for working sets and warm-ups.
- **Backup file download:** download a backup file every time you complete a workout. It's off by default because some phones block automatic downloads.

---

## Backup and restore

Your data is only on this device, so keep a copy somewhere else.

<p><img src="images/backup.png" alt="Backup tab with full backup and restore" width="300"></p>

### Full backup

**Download full backup** saves a JSON file with your exercises, programs, templates, settings and history. Keep it somewhere safe, like cloud storage or email.

### Restore

**Restore full backup** loads a backup file and **replaces all current data**. Before it does, the app saves a safety snapshot of your current data, so you can undo the restore from the snapshot list.

Use this to move to a new phone or browser: download a backup on the old one and restore it on the new one.

### Automatic snapshots

Every completed workout saves a snapshot on this device. The app keeps the latest 10, plus the last 3 safety snapshots taken before restores. You can **Restore** or **Download** any of them.

Snapshots live on the same device as your data. If the phone is lost or the browser data is cleared, they go too.

### Google Drive backup

Uploads a backup to **My Drive / Strength Companion Backups** after each workout and keeps the latest 10.

- **One-time setup:** you need a Google OAuth client ID. Step-by-step instructions are in the [README](../README.md#google-drive-setup).
- Paste the client ID, tap **Connect Google Drive**, tick **Automatically back up…**, then **Save backup settings**.
- The app can only see files it created. It can't see the rest of your Drive.
- **Reconnect after reopening the app.** Google's sign-in only lasts for the current session. If a backup can't upload, it waits and uploads after you reconnect.
- **Restore from Google Drive:** tap **Refresh Drive backup list**, pick a backup, then **Restore selected Drive backup**.

### WebDAV / custom cloud

For a WebDAV server (such as Nextcloud) or your own HTTPS endpoint. The app uploads each backup there as a file. The server must allow uploads from the browser (CORS). **Test custom cloud** checks the connection.

### A good backup routine

- Turn on Google Drive or WebDAV if you can.
- Every few weeks, also tap **Download full backup** and store the file somewhere off the device.

---

## Troubleshooting

**I don't see the latest version after an update.**
The app keeps itself cached for offline use. Close the app or tab completely and open it again; a second reload may be needed. On a computer, **Ctrl+Shift+R** (Cmd+Shift+R on Mac) forces a fresh load.

**No sound from the rest timer or EMOM beeps.**
- iPhone: turn off the silent switch and turn the volume up.
- Sound only starts after you've tapped something in the app, a browser rule. Starting the EMOM timer counts.
- Keep the app on screen. Background tabs may skip beeps.

**The screen turns off during EMOM.**
Keeping the screen on isn't supported in every browser. Increase your phone's screen timeout for training sessions.

**My workout in progress disappeared.**
It should come back when you reopen the app. If you started a new workout and confirmed replacing the old one, the old one is gone.

**I logged a workout on the wrong date.**
Delete it from History, then use the Calendar's **Log a workout on this date** and log it again.

**My data is missing on another device.**
Data doesn't sync between devices. Move it with a backup: download on one device, restore on the other.

**The app moved to a new web address and my data is gone.**
Data belongs to the address it was saved under. Open the old address, download a full backup, then restore it at the new address.

**"Database upgrade is blocked by another open tab."**
Close other tabs with the app open, then reload.
