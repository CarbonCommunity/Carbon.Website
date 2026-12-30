import { Brush, Cable, Camera, Compass, Eye, GraduationCap, Hammer, Landmark, Mountain, MousePointer2, NotebookPen, Package, Route, ShieldCheck, Shovel, Users } from '@lucide/vue'
import type { Component } from 'vue'
import type { ClipName } from '../ui/clips'
import { FEATURES } from '../ui/features'
import { type Lesson, LESSONS } from './lessons'

export interface Tutorial {
  /** Also the anchor on the Tutorials page, so this must never change. */
  id: string
  name: string
  about: string
  icon: Component
  clip?: ClipName
  /** Goes on from the clip, and can be followed on the map. */
  lesson?: Lesson
  /** What else there is to know where no lesson says it. */
  more?: string[]
}

/** With the name of the lesson, which it has everywhere. */
function taught(id: string, icon: Component, clip?: ClipName): Tutorial {
  const lesson = LESSONS.find((x) => x.id === id)!
  return { id, name: lesson.name, about: lesson.about, icon, clip, lesson }
}
const canDo = (clip: ClipName) => FEATURES.find((x) => x.clip === clip)!.can

/** All there is to learn, in the order people need it. The page on the site has a heading for each: site/tools/map-editor/tutorials.md. */
export const TUTORIALS: Tutorial[] = [
  taught('first', GraduationCap),
  { id: 'new-map', name: 'New map', about: 'Pick a kind of land, its size, and what goes on it.', icon: Mountain, clip: 'world', more: canDo('world') },
  taught('monuments', Landmark, 'monuments'),
  { id: 'find', name: 'Finding things', about: 'A few letters are enough to get anywhere.', icon: Compass, clip: 'find', more: ['The search knows every tool, prefab and monument', 'It also takes map squares, such as H9', 'M shows the whole map, tunnels included'] },
  taught('shape', Shovel, 'shape'),
  taught('paint', Brush, 'paint'),
  taught('roads', Route, 'roads'),
  taught('place', Package, 'place'),
  taught('select', MousePointer2),
  taught('build', Hammer, 'build'),
  taught('logic', Cable, 'logic'),
  { id: 'walk', name: 'Walking around', about: 'See your map the way players will, in any weather.', icon: Eye, clip: 'see', more: canDo('see') },
  { id: 'showcase', name: 'Pictures and videos', about: 'Made right on the map, for a store page or your Discord.', icon: Camera, clip: 'show', more: canDo('show') },
  { id: 'share', name: 'Working together', about: 'Send a link, and others edit the same map with you.', icon: Users, clip: 'together', more: canDo('together') },
  { id: 'notes', name: 'Notes and measuring', about: 'Keep what is still to do on the map itself, and see how far things are apart.', icon: NotebookPen, clip: 'track', more: canDo('track') },
  { id: 'check', name: 'Mistakes and versions', about: 'Find what would go wrong on a server, and go back when something did.', icon: ShieldCheck, clip: 'safe', more: canDo('safe') },
]
