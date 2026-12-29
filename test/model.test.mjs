// The speech model is downloaded once, continues after an interruption and is used only when it is genuine.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { Executor, until } from './helpers.mjs'

const file = randomBytes(300000)
const ranges = []
let server, cut = false

before(async () => {
  server = createServer((request, response) => {
    const from = Number(request.headers.range?.match(/bytes=(\d+)-/)?.[1] ?? 0)
    ranges.push(from)
    response.writeHead(from ? 206 : 200, { 'content-length': file.length - from })
    if (!cut) return response.end(file.subarray(from))
    cut = false
    response.write(file.subarray(from, from + 100000), () => setTimeout(() => response.destroy(), 200))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
})
after(() => server.close())

function computer (sha256 = createHash('sha256').update(file).digest('hex')) {
  const executor = new Executor()
  Object.assign(executor.env, {
    NIGHTSHIFT_MODEL_URL: `http://127.0.0.1:${server.address().port}/model.bin`,
    NIGHTSHIFT_MODEL_SHA256: sha256,
    NIGHTSHIFT_MODEL_SIZE: String(file.length)
  })
  return executor
}
const status = async executor => JSON.parse((await executor.cli('status', '--json')).output)

test('an interrupted download continues and the finished model is used', async () => {
  const executor = computer()
  cut = true
  const first = await executor.cli('record', 'model', 'download')
  assert.notEqual(first.code, 0)
  assert.equal((await status(executor)).speechModel, null)
  assert.ok((await status(executor)).modelDownload.error)

  const second = await executor.cli('record', 'model', 'download')
  assert.equal(second.code, 0, second.output)
  assert.ok(ranges.at(-1) > 0, 'the second attempt asked for the rest only')
  const done = await status(executor)
  assert.deepEqual(readFileSync(done.speechModel), file)
  assert.equal(done.modelDownload, null)
  executor.remove()
})

test('a file that is not the published model is removed and not used', async () => {
  const executor = computer('0'.repeat(64))
  const result = await executor.cli('record', 'model', 'download')
  assert.notEqual(result.code, 0)
  assert.match(result.output, /not the published model/)
  const after = await status(executor)
  assert.equal(after.speechModel, null)
  assert.ok(!existsSync(`${after.home}/models/ggml-large-v3-turbo-q5_0.bin.part`))
  executor.remove()
})

test('the app starts a download that runs on its own', async () => {
  const executor = computer()
  assert.equal((await executor.cli('record', 'model', 'download', '--background')).code, 0)
  await until(async () => (await status(executor)).speechModel, 'the model')
  executor.remove()
})
