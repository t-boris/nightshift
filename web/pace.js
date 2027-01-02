// How long a page waits before it asks the site again. Every answer is read from the database, so a page that nobody
// looks at, or a site that is failing, is asked rarely. Pure functions: nothing here touches the document.

// A page in the background still counts and announces what waits for the owner, only later than an open one.
const HIDDEN_MS = 30000
const SLOWEST_MS = 30000

/** The wait before the next request, from the usual wait, whether the page is hidden and how many requests failed in a row. */
export function pollDelay (usual, { hidden = false, failures = 0 } = {}) {
  const wait = Math.min(usual * 2 ** Math.min(failures, 10), SLOWEST_MS)
  return hidden ? Math.max(wait, HIDDEN_MS) : wait
}
