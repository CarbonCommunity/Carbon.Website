/** For clicks anywhere in a panel. Pressed with the mouse, a button would keep the space bar for itself, which pauses a demo. Those who got to it with Tab stay on it. */
export function letGo(event: MouseEvent) {
  if (event.detail) (event.target as HTMLElement).closest('button')?.blur()
}
