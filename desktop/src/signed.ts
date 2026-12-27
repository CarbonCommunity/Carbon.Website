import { createPublicKey, verify } from 'node:crypto'

/** The public half of the key releases are signed with. The other half is only in the environment `suite-release` on GitHub, see Releases in the README. */
const KEY = 'MCowBQYDK2VwAyEAR7AFyz8F3hi8+dDHaLv1la43xa4K0RFtr7Wl7upWFEQ='

/** Whether a release was signed with it. */
export const isSigned = (release: Uint8Array, signature: string) =>
  verify(null, release, createPublicKey({ key: Buffer.from(KEY, 'base64'), format: 'der', type: 'spki' }), Buffer.from(signature, 'base64'))
