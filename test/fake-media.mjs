#!/usr/bin/env node
// Stand-in for ffmpeg, whisper-cli and the capture program, chosen by the name it is started with.
// "Sound" is text: each line of a file is one heard passage.
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'

const args = process.argv.slice(2)
const role = basename(process.argv[1])
const value = name => args[args.indexOf(name) + 1]

if (role === 'ffmpeg') {
  const input = value('-i')
  if (readFileSync(input, 'utf8').startsWith('NOT SOUND')) {
    console.error('Invalid data found when processing input')
    process.exit(1)
  }
  if (args.at(-1) !== '-') copyFileSync(input, args.at(-1))
} else if (role === 'whisper-cli') {
  const heard = readFileSync(value('-f'), 'utf8').trim()
  if (heard.startsWith('HANG')) setTimeout(() => {}, 600000)
  else {
    const transcription = heard.split('\n').filter(Boolean).map((text, i) => ({ offsets: { from: i * 4000, to: i * 4000 + 3000 }, text: ` ${text}` }))
    writeFileSync(`${value('-of')}.json`, JSON.stringify({ transcription }))
  }
} else {
  const directory = args[0]
  if (process.env.NIGHTSHIFT_FAKE_CAPTURE_REFUSE) {
    console.log('Recording a call needs permission to hear this computer')
    process.exit(1)
  }
  writeFileSync(join(directory, 'mic.m4a'), 'we need export to CSV\n')
  if (args.includes('--system') && !existsSync(join(directory, 'system.m4a'))) {
    writeFileSync(join(directory, 'system.m4a'), 'the export must not include emails\n')
  }
  console.log('started')
  process.on('SIGINT', () => process.exit(0))
  setInterval(() => {}, 1000)
}
