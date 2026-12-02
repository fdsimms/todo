# Sending workouts to a trainer's Google Sheet

dundundun can add each finished workout to a tab of a Google Sheet, so a
trainer who keeps the log there gets it without anyone typing. The app adds
one row per exercise:

| Date | Workout | Exercise | Sets | Notes |
|---|---|---|---|---|
| 2026-12-02 | Pull / Push / Legs | Goblet squat | 95 × 10, 9, 9 | |
| 2026-12-02 | Pull / Push / Legs | Pull-up | BW × 5, 5, 4 | grip felt off |

Sets are the weight once, then the reps. A weight change starts a new group
(`35 × 4 · 30 × 6, 8, 8`), a warm-up is marked, `BW` is body weight, and weights
are in the unit the workouts screen uses, one dumbbell's weight. A workout sent
again (after an edit) replaces its rows.

## Set up (once, about five minutes)

1. Open the sheet, then **Extensions > Apps Script**.
2. Delete what is there and paste the contents of `Code.gs`.
3. Replace `PASTE_A_LONG_RANDOM_TOKEN_HERE` with a long random string (a password
   manager makes one). Keep a copy for the app.
4. **Deploy > New deployment**, type **Web app**. Set **Execute as: Me** and
   **Who has access: Anyone**. Deploy, then approve the permissions Google asks for.
5. Copy the **Web app URL** (it ends in `/exec`). Opening it in a browser should
   say the script is deployed.
6. In the app, **Settings > Workouts > Trainer's sheet**: turn on **Send workouts
   to a Google Sheet**, paste the URL and the token.

The tab `dundundun` is created by the first workout. The sheet's other tabs are
never touched.

## Things to know

- Anyone who has both the URL and the token can add rows. The URL alone does
  nothing. Don't paste either into a chat or a screenshot. To cut access off,
  change `TOKEN` in the script and deploy a new version, or delete the deployment.
- Changing the script later needs **Deploy > Manage deployments > Edit > New
  version**; saving alone doesn't update the live address.
- The data goes to Google through the sheet owner's account. The app sends
  nothing while the switch is off, and nothing in demo mode.
- A workout that can't be sent (no signal at the gym) waits on the phone and goes
  out the next time the app opens or comes to the front.
