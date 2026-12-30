/** "AdminExtensions" reads better as "Admin Extensions". Initials stay together: "Selective EAC". */
export const moduleTitle = (name: string) => name.replace(/([a-z])([A-Z])/g, '$1 $2')

type State = 'on' | 'off' | 'always'

/** What runs from the start comes first, what is only there for plugins last. */
export const byUse = <T extends { state: State }>(modules: T[]) => {
  const order: State[] = ['on', 'off', 'always']
  return [...modules].sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state))
}
