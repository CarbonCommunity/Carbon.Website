/** The part of JSON Schema that the commands describe what they take with. */
export interface Schema {
  type: 'object' | 'array' | 'string' | 'number' | 'integer' | 'boolean'
  description?: string
  enum?: readonly string[]
  minimum?: number
  maximum?: number
  minLength?: number
  maxLength?: number
  items?: Schema
  minItems?: number
  maxItems?: number
  properties?: Record<string, Schema>
  required?: readonly string[]
  additionalProperties?: false
}

const nameOf = (at: string) => at || 'The input'

/** What an object is made of, for who got it wrong. */
const partsOf = ({ properties = {}, required = [] }: Schema) => Object.keys(properties).map((x) => (required.includes(x) ? `${x} (needed)` : x)).join(', ') || 'nothing'

/** What is wrong with a value, in words an AI can go by. Empty when nothing is. */
export function faultIn(value: unknown, schema: Schema, at = ''): string {
  const { type } = schema
  if (type === 'object') {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return `${nameOf(at)} has to be an object.`
    const { properties = {}, required = [] } = schema
    const missing = required.find((key) => (value as Record<string, unknown>)[key] === undefined)
    for (const [key, own] of Object.entries(value)) {
      if (!Object.hasOwn(properties, key)) return `There is no “${key}”${at ? ` in ${at}` : ''}. It takes: ${partsOf(schema)}.`
      const fault = own === undefined ? '' : faultIn(own, properties[key], at ? `${at}.${key}` : key)
      if (fault) return fault
    }
    return missing ? `${at ? `${at}.` : ''}${missing} is missing. ${nameOf(at)} takes: ${partsOf(schema)}.` : ''
  }
  if (type === 'array') {
    if (!Array.isArray(value)) return `${nameOf(at)} has to be a list.`
    const { minItems = 0, maxItems = Infinity, items } = schema
    if (value.length < minItems || value.length > maxItems) return `${nameOf(at)} has to have ${minItems === maxItems ? minItems : maxItems === Infinity ? `at least ${minItems}` : `${minItems} to ${maxItems}`} items, and has ${value.length}.`
    for (const [i, x] of value.entries()) {
      const fault = items ? faultIn(x, items, `${at}[${i}]`) : ''
      if (fault) return fault
    }
    return ''
  }
  if (type === 'string') {
    if (typeof value !== 'string') return `${nameOf(at)} has to be text.`
    if (schema.enum && !schema.enum.includes(value)) return `${nameOf(at)} can’t be “${value}”. It is one of: ${schema.enum.join(', ')}.`
    if (value.length < (schema.minLength ?? 0)) return `${nameOf(at)} is empty.`
    return value.length > (schema.maxLength ?? 4000) ? `${nameOf(at)} is too long.` : ''
  }
  if (type === 'boolean') return typeof value === 'boolean' ? '' : `${nameOf(at)} has to be true or false.`
  if (typeof value !== 'number' || !Number.isFinite(value) || (type === 'integer' && !Number.isInteger(value))) return `${nameOf(at)} has to be a ${type === 'integer' ? 'whole ' : ''}number.`
  const { minimum = -Infinity, maximum = Infinity } = schema
  return value < minimum || value > maximum ? `${nameOf(at)} has to be ${minimum === -Infinity ? `at most ${maximum}` : maximum === Infinity ? `at least ${minimum}` : `${minimum} to ${maximum}`}, and is ${value}.` : ''
}
