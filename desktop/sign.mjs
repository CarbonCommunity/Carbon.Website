/** Signs release/latest.json, as apps only take updates that are. The private key is in SIGNING_KEY. Needs nothing from npm: node sign.mjs 1.2.3 */
import { createHash, sign } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { isSigned } from './src/signed.ts'

const [version, folder = 'release'] = process.argv.slice(2)
if (!process.env.SIGNING_KEY) throw new Error('SIGNING_KEY is missing.')

const text = readFileSync(`${folder}/latest.json`)
const release = JSON.parse(text)
const zip = readFileSync(`${folder}/Carbon-Suite.zip`)
if (!/^\d+\.\d+\.\d+$/.test(version ?? '') || release.version !== version) throw new Error(`latest.json is for ${release.version}, not ${version}.`)
if (release.size !== zip.length || release.sha512 !== createHash('sha512').update(zip).digest('base64')) throw new Error('latest.json is for another zip.')

const signature = sign(null, text, process.env.SIGNING_KEY).toString('base64')
// With another key every app would refuse the release.
if (!isSigned(text, signature)) throw new Error('SIGNING_KEY doesn’t belong to the key in src/signed.ts.')
writeFileSync(`${folder}/latest.json.sig`, signature)
