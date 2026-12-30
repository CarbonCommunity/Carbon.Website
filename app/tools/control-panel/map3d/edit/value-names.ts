/** What people call the usual values, by what the server calls them. */
export const VALUE_NAMES: Record<string, { name: string; about?: string }> = {
  health: { name: 'Health' },
  maxHealth: { name: 'Most health', about: 'As much health as it can have' },
  food: { name: 'Food' },
  water: { name: 'Water' },
  radiation: { name: 'Radiation' },
  bleeding: { name: 'Bleeding' },
  temperature: { name: 'Temperature' },
  name: { name: 'Name' },
  grade: { name: 'Material' },
  grounded: { name: 'Needs no support', about: 'It stays where it is, also in the air. This turns on by itself when you put something where nothing holds it. When it’s off, such a thing breaks as soon as something next to it changes' },
  code: { name: 'Code', about: 'Of its code lock: 4 digits, or empty for none. Those who had the old one have to type the new one' },
  guestCode: { name: 'Guest code', about: 'Of its code lock: 4 digits, or empty for none' },
  slots: { name: 'Slots' },
  amount: { name: 'Amount' },
  fuel: { name: 'Fuel', about: 'Low grade fuel in its tank' },
  shopName: { name: 'Shop name' },
  bagName: { name: 'Bag name' },
  bagOwner: { name: 'Belongs to', about: 'The Steam ID of who can wake up here' },
  owner: { name: 'Owner', about: 'The Steam ID of who built or placed it. 0 is no one' },
  skin: { name: 'Skin', about: 'The number of its skin in the Steam Workshop. 0 is none' },
  saved: { name: 'Saved', about: 'It is still there after the server restarts' },
}

/** Materials of building blocks, by what the game calls them. */
export const GRADES: Record<string, string> = { Twigs: 'Twigs', Wood: 'Wood', Stone: 'Stone', Metal: 'Metal', TopTier: 'Armored' }
