import { onScopeDispose, ref } from 'vue'
import { desktopApp } from '../map-editor/model/desktop'
import { setSteamId } from './steam'

/** Signing in inside the app: Steam opens in the user's own browser, and this waits for its answer. */
export function useAppSignIn() {
  const app = desktopApp()
  const isWaiting = ref(false)
  const problem = ref('')

  async function signIn() {
    if (!app) return
    isWaiting.value = true
    problem.value = ''
    try {
      const answer = await app.signIn()
      if (answer.id) setSteamId(answer.id)
      problem.value = answer.problem ?? ''
    } finally {
      isWaiting.value = false
    }
  }

  const cancel = () => app?.cancelSignIn()
  // Nobody would take the answer once the window is closed.
  const leave = () => isWaiting.value && cancel()
  if (app) {
    addEventListener('pagehide', leave)
    onScopeDispose(() => removeEventListener('pagehide', leave))
  }

  return { isWaiting, problem, signIn, cancel }
}
