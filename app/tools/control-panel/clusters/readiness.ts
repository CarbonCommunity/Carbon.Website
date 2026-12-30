import type { Permission } from '../../server/calls'
import { isOnline, stateOf, type ServerEntry } from '../../server/servers'
import { sessionOf } from '../session'

/** Why a server can't take part right now, in few words. Empty when it can. */
export function whyNot(entry: ServerEntry, rights: Permission[]) {
  if (!entry.saved.Bridge) return 'Only has WebRCON'
  if (stateOf(entry).status === 'signin') return 'Not signed in'
  if (!isOnline(entry)) return 'Not connected'
  const session = sessionOf(entry)!
  if (!session.data.permissions) return 'Connecting'
  if (session.isBooting) return 'Still starting'
  return rights.every((x) => session.can(x)) ? '' : 'Your account may not'
}

export const isReady = (entry: ServerEntry, rights: Permission[]) => whyNot(entry, rights) === ''
