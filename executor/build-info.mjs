// The revision a packaged copy was built from (#103).
//
// `desktop/build-info.mjs` writes one small file into the Mac package when it is built, from the source tree that is
// being packaged. The copy of the executor inside the package reads that file and nothing else: it does not ask Git
// (a package has no .git, and an enclosing repository would give a wrong answer) and it does not look at the
// environment, so the value cannot be changed by whoever runs the app.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/** The file inside the package, next to the executor folder (Contents/Resources/build-info.json in the .app). */
export const BUILD_INFO_FILE = 'build-info.json'

const COMMIT = /^[0-9a-f]{40}$/

/** A build made from a tree with uncommitted changes never passes for the clean commit. */
export const describeBuild = ({ commit, dirty }) => ({
  commit,
  short: commit.slice(0, 7),
  dirty,
  // What a person reads, and what they copy: the marker is part of both, so a dirty build cannot be mistaken for a commit.
  label: dirty ? `${commit.slice(0, 7)}-dirty` : commit.slice(0, 7),
  full: dirty ? `${commit}-dirty` : commit
})

/** Check the content of the file. The writer and the reader use the same rule, so a file one accepts the other accepts. */
export function parseBuildInfo (text) {
  let data
  try { data = JSON.parse(text) } catch { throw new Error('The build information of this package is not valid JSON') }
  if (data?.schema !== 1) throw new Error('The build information of this package is of a kind this program does not know')
  if (!COMMIT.test(data.commit ?? '')) throw new Error('The build information of this package has no full 40-character commit')
  if (typeof data.dirty !== 'boolean') throw new Error('The build information of this package does not say whether the tree was clean')
  return { commit: data.commit, dirty: data.dirty }
}

/** The exact bytes that are written, so that two builds of one clean commit are the same file. */
export const serializeBuildInfo = ({ commit, dirty }) => `${JSON.stringify({ schema: 1, commit, dirty }, null, 2)}\n`

/**
 * The build information of the package whose `executor` folder sits in `directory`, or null for a copy that is not a
 * package (a Git checkout has none). A file that is there but damaged is an error, never a quiet fall back to Git.
 */
export function readBuildInfo (directory) {
  const path = join(directory, BUILD_INFO_FILE)
  if (!existsSync(path)) return null
  return describeBuild(parseBuildInfo(readFileSync(path, 'utf8')))
}
