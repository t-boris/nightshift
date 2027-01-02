// What the window says about the revision the app was built from (#103). The executor inside the package reads it
// from the file the build wrote and reports it in `status --json`; the window and the menu bar only show that answer.

/** What to draw for the `build` part of the status: null for a copy that is not a package (nothing to show). */
export function buildView (build) {
  if (!build) return null
  if (build.damaged) {
    return { text: 'unknown', title: `The build information of this app cannot be read: ${build.damaged}`, copy: null, dirty: false, damaged: true }
  }
  return {
    text: build.label,
    // The full value is what a person copies: on a dirty build it ends in -dirty, so it is never taken for a commit.
    copy: build.full,
    dirty: build.dirty,
    damaged: false,
    title: `${build.full}\nClick to copy the full revision${build.dirty ? '\nBuilt from a tree with changes that were not committed' : ''}`
  }
}

/** Put the full value on the clipboard. Where the window may not, the caller shows the value to select by hand. */
export async function copyBuild (view, clipboard) {
  if (!view?.copy) return 'none'
  try {
    await clipboard.writeText(view.copy)
    return 'copied'
  } catch {
    return 'manual'
  }
}
