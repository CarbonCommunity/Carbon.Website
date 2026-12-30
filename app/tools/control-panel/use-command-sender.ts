import { ref } from 'vue'
import { usePanel } from './panel'
import { messageOf, toast } from './toasts'

const HISTORY = 60

/** A line for the console, and running it. The answer arrives in the log. */
export function useCommandSender(onSent?: () => void) {
  const { entry, session } = usePanel()
  const text = ref('')

  function run() {
    const command = text.value.trim()
    if (!command) return
    try {
      session.run(command)
    } catch (error) {
      toast('bad', `The command wasn’t sent. ${messageOf(error)}`)
      return
    }
    entry.saved.CommandHistory = [command, ...entry.saved.CommandHistory.filter((x) => x !== command)].slice(0, HISTORY)
    text.value = ''
    onSent?.()
  }

  return { text, run }
}
