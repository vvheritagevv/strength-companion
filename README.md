# Strength Companion

An offline-first strength training PWA built with plain HTML, CSS, and JavaScript.

New to the app? Read the [user guide](docs/USER_GUIDE.md).

## Current foundation

- IndexedDB storage (separate stores for exercises, programs, workouts, settings, backups)
- Built-in library of about 150 exercises out of the box (`js/exercise-library.js`): barbell, trap bar, dumbbell, kettlebell, EZ-bar, landmine, cable, machine and bodyweight lifts, plus power/jumps, carries, grip, neck, core and conditioning work suited to team and wrestling offseason training. Existing installs can add any missing ones from the Exercises tab without touching exercises they've edited
- Custom exercise create/edit/delete (past workouts and progress keep deleted exercises)
- Exercise library JSON import
- Individual warm-up and working sets
- Per-set weight and actual reps
- Add/remove sets during a session
- Global weight adjustment that preserves differences between sets
- Previous workout values prefilled set-by-set
- Workout history, with delete from History or the Calendar
- Automatic local snapshot after completing a workout (keeps latest 10)
- Built-in StrongLifts 5x5 program: protected from deletion, A/B rotation, auto warm-ups, weight-only progression (+5 lb / +10 lb deadlift), repeat on failure, deload after 3 failures
- Focused workout mode: program/template workouts open one exercise at a time; completing all working sets advances to the next exercise, with previous/next navigation and a workout overview
- Changing the first working-set weight for an exercise updates every working set for that exercise; later sets can still be adjusted individually
- Weekly program schedule: assign StrongLifts, a specific custom-program day, or a rest day to each weekday; the Workout tab identifies today's scheduled workout
- In-progress workout autosaves and is restored after a reload or app close
- Progress chart per exercise (top set or estimated 1RM) and a plate calculator (lb) that uses the plates you own (set counts in Settings); among equally loaded combinations it prefers fewer plates, then 45 lb plates
- Home-gym exercise library for adjustable dumbbells, kettlebells, barbell and EZ-bar: `examples/exercises-library.json` (import it from the Exercises tab; most of it is already in the built-in library)
- Custom workout templates: save any workout as a template, start it later with weights from your last session
- Per-exercise notes: a notes box on every exercise in a workout, shown in history and progress, with last session's note as a reminder next time
- Calendar view of workouts with per-day details and a shortcut to log a workout on a chosen date
- Exercise library and add-exercise picker can both be filtered by category chips, equipment chips and a search box; the library shows matching-result counts and has a clear-filters control
- Custom programs: build multi-day programs from your exercise library with double progression (work up a rep range, then add weight); switch the active program from the Workout tab or the Program tab; add exercises to a program day from a saved template
- Rest timer (optionally auto-starts when a set is checked, +/-30s, vibrate and beep); on/off and rest times are on the Settings page
- EMOM workouts: turn on EMOM for any workout (Workout tab), mark a custom program day as an EMOM day, or save an EMOM workout as a template. Each working set is one interval (60 s by default, 10–600 s), so 10 working sets means 10 minutes on that exercise. The timer in the focused workout screen has a 10 s lead-in, a double beep with 10 s left, 3-2-1 countdown beeps, a go tone at each new interval and a finish chime. It checks off each set when its interval ends, runs the exercises back to back, and keeps the screen awake while it runs
- Built-in Kettlebell EMOM template (30 min): swings 10 min × 10, goblet squats 8 min × 8, suitcase holds 6 min × 20 s per arm, bent-over rows 6 min × 8 per arm. Both arms are done inside each minute. Weights come from your last session. It can't be deleted; save a workout over it with the same name to change it
- Custom workouts via the Custom workout button
- Snapshot restore: restore or download any automatic snapshot; a safety snapshot of your current data is taken before every restore
- Full JSON export and restore
- Backup after every completed workout: optional file download (off by default, toggled in Settings), optional WebDAV/custom HTTPS endpoint, and optional Google Drive upload
- Google Drive backups use a visible `My Drive/Strength Companion Backups` folder; restore can load a selected Drive backup
- Google Drive uses Google's browser OAuth token flow and the narrow `drive.file` permission; access tokens remain in memory and are never written to local storage
- Google Drive keeps the latest 10 dated backups; older app-created backups are deleted after a successful upload
- Google Drive automatic uploads work while the current page session has a valid Google authorization; reconnect after reload or token expiry, and queued uploads resume after reconnect
- Existing local snapshots and full JSON export/restore remain available independently of Google Drive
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

## Google Drive setup

Google Drive requires a one-time OAuth client ID for the website origin. The application does not contain a client secret and does not send workout data through a Strength Companion server; the browser communicates directly with Google.

1. Open the [Google Cloud Console](https://console.cloud.google.com/) and create or select a project.
2. In **APIs & Services → Library**, enable **Google Drive API**.
3. Configure the Google Auth Platform / OAuth consent screen. For a personal installation, choose **External** if prompted and add your Google account as a test user while the app is in testing mode.
4. In **Data Access**, add the scope `https://www.googleapis.com/auth/drive.file`.
5. Under **Clients**, create an **OAuth client ID** of type **Web application**.
6. Add authorized JavaScript origins for each place you use the app. For local testing, add `http://localhost:8000`. For GitHub Pages, add the origin only (for example `https://your-user.github.io`); do not include the repository path.
7. Copy the client ID (it ends in `.apps.googleusercontent.com`) into **Backup → Google Drive backup → Google OAuth client ID**.
8. Click **Connect Google Drive**, approve the requested permission, enable automatic backup, and click **Save backup settings**.

The only Drive scope requested is `https://www.googleapis.com/auth/drive.file`, which limits the app to files it creates or files explicitly opened/shared with it. The app creates its own visible backup folder. No Google password, client secret, or long-lived refresh token is stored by the app. Google access tokens are short-lived and held in memory only, so reconnect after a page reload or token expiry. This is a browser-only design; it does not provide unattended background uploads when the app is closed.

Google's OAuth configuration and consent-screen policies can change. Consult Google's current [Identity Services token model guide](https://developers.google.com/identity/oauth2/web/guides/use-token-model), [OAuth client setup](https://developers.google.com/identity/oauth2/web/guides/get-google-api-clientid), and [Drive API scope guide](https://developers.google.com/workspace/drive/api/guides/api-specific-auth) if the Cloud Console labels differ.

## Important storage note

Data is stored in this browser on this device. Automatic snapshots are also stored in IndexedDB on the same device; they are not off-device backups. Google Drive provides an off-device copy once connected and uploaded, but keep a periodic downloaded JSON backup too. Browser storage persistence is requested when supported, but the browser may not grant it.

## Current limitations / next development steps

The Google Drive integration is implemented in the browser code but has not yet been tested against a live Google account; it cannot be activated until you create and enter your OAuth client ID. The app also cannot upload while it is closed, and Google requires reconnecting after a page reload or access-token expiry. Test backup and restore with a disposable/test dataset before relying on it as the only off-device copy of training data.
