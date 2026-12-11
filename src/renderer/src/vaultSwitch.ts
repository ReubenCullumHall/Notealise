// What must happen in the open folder before the app moves to another one: typing, a recording and a
// text or CSV file's change saved HERE. App registers it; Settings → More → "Reset to a blank test vault"
// and "Replay the first-run walkthrough" ask it first. Main switches folder before the window reloads,
// so whatever the reload's own save wrote went into the throwaway folder, and a recording held the
// reload and closed the window instead (bug scan 2026-12-11, item 8).

let guard: () => Promise<boolean> = async () => true

export function setVaultSwitchGuard(fn: () => Promise<boolean>): void {
  guard = fn
}

/** True when everything was saved where it is; false when something couldn't be (the user was told). */
export function saveBeforeVaultSwitch(): Promise<boolean> {
  return guard()
}
