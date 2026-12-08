# PC lock

Keeps a Windows PC game closed until a dundundun unlock is open, the way the Switch is held shut
by Screen Time. A script on the PC asks the dundundun server (`GET /pc/status`) every 30 seconds
and stops the game's processes while the answer is no. The answer is the app's own
`statusOfUnlock`, so the PC agrees with the Rewards screen about when it opens.

## Set it up

1. **In the app**, make an unlock for it (Rewards, Unlocks), e.g. "Fortnite", with the share of
   the day's work that opens it. A new unlock can share the Switch's rules or have its own.
2. **On the server**, set the PC token and deploy (`mcp/DEPLOY.md`, step 10).
3. **On the PC**, copy this `pc/` folder over, open PowerShell as administrator in it and run:

   ```powershell
   powershell -ExecutionPolicy Bypass -File .\install.ps1
   ```

   It asks for the server address, the unlock's name and the PC token. It registers a task named
   "dundundun PC lock" that runs as SYSTEM at startup.

Check it: `Get-Content "$env:ProgramData\dundundun-pc-lock\log.txt" -Tail 20` shows each change
between open and locked and each process it stopped. Remove it with `.\install.ps1 -Uninstall`.

## How it behaves

- **Anything but a clear "open" is locked**: a wrong unlock name, a bad token, a server error.
- **If the server can't be reached**, the last "open" answer holds until the start of the next
  logical day (`validUntil`), so a Wi-Fi drop mid-match doesn't end it. With no earlier "open",
  it is locked.
- **It stops the game with no warning.** An unlock only closes again before play has started
  (unticking a task) or at the day change, so this is rare, but it is a hard stop.
- **Process names** are in `config.json` (`%ProgramData%\dundundun-pc-lock`). The defaults are
  Fortnite's and the Epic launcher's; if the game is still running, find its name in Task Manager
  and add it.

## What it can't stop

It is friction, not a wall. Someone with administrator rights on the PC can stop the task or
uninstall it, and a game played on another device isn't covered. To make it harder, play on a
standard account and keep the administrator password out of reach. A router-level block lives
outside the PC and is the stronger option if this gets bypassed.

## Not tested here

The script was written without a Windows machine, so the first run on the PC is its first test.
The server half has tests (`mcp/src/__tests__/pcStatus.test.ts`).
