# Strength Companion

An offline-first strength training PWA built with plain HTML, CSS, and JavaScript.

## Current foundation

- IndexedDB storage (separate stores for exercises, programs, workouts, settings, backups)
- Starter 5×5 exercise library
- Custom exercise create/edit
- Exercise library JSON import
- Individual warm-up and working sets
- Per-set weight and actual reps
- Add/remove sets during a session
- Global weight adjustment that preserves differences between sets
- Previous workout values prefilled set-by-set
- Workout history
- Automatic local snapshot after completing a workout (keeps latest 10)
- StrongLifts 5x5 program: A/B rotation, auto warm-ups, +5 lb (+10 lb deadlift) progression, repeat on failure, deload after 3 failures
- In-progress workout autosaves and is restored after a reload or app close
- Progress chart per exercise (top set or estimated 1RM) and a plate calculator (lb) that uses the plates you own (set counts in Settings)
- Ready-made exercise library for adjustable dumbbells, kettlebells, barbell and EZ-bar: `examples/exercises-library.json` (import it from the Exercises tab)
- Custom workout templates: save any workout as a template, start it later with weights from your last session
- Per-exercise notes: a notes box on every exercise in a workout, shown in history and progress, with last session's note as a reminder next time
- Calendar view of workouts with per-day details and a shortcut to log a workout on a chosen date
- Add-exercise picker can be filtered by category chips, equipment chips and a search box
- Custom programs: build multi-day programs from your exercise library with double progression (work up a rep range, then add weight); switch the active program from the Workout tab or the Program tab; add exercises to a program day from a saved template
- Rest timer (auto-starts when a set is checked, +/-30s, vibrate and beep)
- Custom workouts via the Custom workout button
- Snapshot restore: restore or download any automatic snapshot; a safety snapshot of your current data is taken before every restore
- Full JSON export and restore
- Backup after every completed workout: optional file download to the device and optional cloud upload (HTTPS PUT, e.g. WebDAV) with offline retry
- Service worker for offline app shell

## Run locally

```sh
make serve
```

Then open http://localhost:8000. IndexedDB and service workers require localhost or HTTPS; do not open index.html directly as a file.

A sample import file is included at `examples/exercises-example.json`.

## Exercise import format

Import either a JSON array or an object with an `exercises` array:

```json
{
  "app": "Strength Companion",
  "formatVersion": 1,
  "exercises": [
    {
      "id": "barbell-squat",
      "name": "Barbell squat",
      "category": "Legs",
      "equipment": "Barbell",
      "instructions": "Brace, descend under control, and stand.",
      "defaultSets": 5,
      "defaultReps": 5,
      "barWeight": 45
    }
  ]
}
```

Fields other than `name` are optional. `barWeight` (lb) overrides the default bar for that exercise (for example 15 for a curl bar); leave it out to use the default. Missing set/rep targets default to 5. Importing an exercise with an existing ID updates it; a duplicate name with a different ID is skipped.

## Important storage note

Data is stored in this browser on this device. Automatic snapshots are also stored in IndexedDB on the same device; they are not off-device backups. Export a full backup periodically and keep it somewhere safe. Browser storage persistence is requested when supported, but the browser may not grant it.

## Current limitations / next development steps

This is an initial working foundation, not the finished program manager. Program creation, A/B scheduling, progression suggestions, rest timer, set-level history/statistics, snapshot restore UI, and backup integrity checks remain to be implemented. Test carefully before relying on it as the only copy of training data.
