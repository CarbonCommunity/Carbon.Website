import type { AssetFile, AssetObject } from './asset-source'

/** Something people sit on, or stand at: chairs, seats of vehicles, steering wheels. */
export interface Mount {
  /** How they sit there, see SEATED. */
  pose: number
  /** Where they do, from the root of the prefab. */
  position: [number, number, number]
  rotation: [number, number, number, number]
  /** Whether they keep what they hold in their hands. */
  canHold: boolean
}

/**
 * The clip for each way to sit, by the game's own numbers (PlayerModel.MountPoses). Where its animator has several for one, such as
 * steering to the left, this is the one for doing nothing.
 */
export const SEATED: Record<number, string> = {
  0: '3p_sitting',
  1: '3p_neutral',
  2: '3p_horse_sit',
  3: '3p_idle_stand_heli_reardoor',
  4: 'idle_stand_heli_reardoor_weapon',
  5: '3p_sit_boat_neutral',
  6: '3p_sit_boat_shooting_360',
  7: '3p_sit_generic',
  8: '3p_paddle_idle',
  9: '3p_stand_driving',
  10: '3p_sit_generic_shooting_360',
  11: '3p_sit_minicopter_idle',
  12: '3p_sit_minicopter_copilot',
  13: '3p_idle_p1',
  14: '3p_idle_p2',
  15: '3p_sit_ring_idle',
  16: '3p_sit_boogieboard_idle',
  17: '3p_sit_passenger_car',
  18: '3p_sit_beach_chair',
  19: '3p_sit_raft_nopaddle',
  20: '3p_sit_secretlabs_chair',
  21: '3p_sit_workcart',
  22: '3p_sitting_cardgame',
  23: '3p_sit_crane',
  24: '3p_sit_snowmobile_shooting_360',
  25: '3p_sit_retro_snowmobile_shooting_360',
  26: '3p_sit_driving_snowmobile',
  27: '3p_zipline_idle',
  28: '3p_sit_locomotive',
  29: '3p_sit_throne',
  30: '3p_chute_freefall',
  31: '3p_sit_dpv_idle',
  32: '3p_ballista_idle',
  33: '3p_sit_batteringram',
  34: '3p_vineswing',
  35: '3p_sit_ejectorseat',
  36: '3p_sit_beanbag',
  37: '3p_stand_steering_boat',
  38: '3p_idle_unarmed',
  128: '3p_idle_unarmed',
}
/** On a horse, and on one that gallops. */
export const RIDING = 2
export const GALLOPING = '3p_horse_sit_gallop'

const CLASS_MONOBEHAVIOUR = 114

type Vector = Mount['position']
type Rotation = Mount['rotation']

/** Null for what nobody can get on. */
export async function readMount(file: AssetFile, root: AssetObject): Promise<Mount | null> {
  const objectAt = async (pointer: any) => {
    const info = pointer?.m_FileID === 0 ? file.getObject(pointer.m_PathID) : undefined
    return info ? { info, data: await file.read(info) } : null
  }
  const top = await objectAt((await file.read(root)).m_GameObject)
  for (const { component } of top?.data.m_Component ?? []) {
    const info = component.m_FileID === 0 ? file.getObject(component.m_PathID) : undefined
    if (info?.classID !== CLASS_MONOBEHAVIOUR) continue
    const data = await file.read(info)
    if (data.mountPose === undefined) continue
    let position: Vector = [0, 0, 0]
    let rotation: Rotation = [0, 0, 0, 1]
    for (let part = await objectAt(data.mountAnchor); part && part.info.pathID !== root.pathID; part = await objectAt(part.data.m_Father)) {
      const { m_LocalPosition: p, m_LocalRotation: r, m_LocalScale: s } = part.data
      const own: Rotation = [r.x, r.y, r.z, r.w]
      const [x, y, z] = turned(own, [position[0] * s.x, position[1] * s.y, position[2] * s.z])
      position = [x + p.x, y + p.y, z + p.z]
      rotation = combined(own, rotation)
    }
    return { pose: Number(data.mountPose), position, rotation, canHold: !!data.canWieldItems }
  }
  return null
}

function combined([ax, ay, az, aw]: Rotation, [bx, by, bz, bw]: Rotation): Rotation {
  return [aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz]
}

function turned(by: Rotation, [x, y, z]: Vector): Vector {
  const out = combined(combined(by, [x, y, z, 0]), [-by[0], -by[1], -by[2], by[3]])
  return [out[0], out[1], out[2]]
}
