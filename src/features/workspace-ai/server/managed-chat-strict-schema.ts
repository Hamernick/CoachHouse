import "server-only"

// These are the strict object and union rules used by the generated chat formats.
// Validate the serialized schema before reserving a turn; business rules still
// belong to the source validators that consume the actual reply.
export function hasStrictChatObjectShape(schema: unknown) {
  const object = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null && !Array.isArray(value)
  function valid(node: unknown): boolean {
    if (!object(node) || Object.hasOwn(node, "oneOf")) return false
    if (node.type === "object") {
      if (!object(node.properties) || node.additionalProperties !== false || !Array.isArray(node.required)) return false
      const keys = Object.keys(node.properties)
      const required = new Set(node.required)
      if (required.size !== node.required.length || required.size !== keys.length || !keys.every(key => required.has(key))) return false
      if (!Object.values(node.properties).every(valid)) return false
    }
    if (node.items !== undefined && !valid(node.items)) return false
    if (node.anyOf !== undefined && (!Array.isArray(node.anyOf) || node.anyOf.length === 0 || !node.anyOf.every(valid))) return false
    return true
  }
  return object(schema) && schema.type === "object" && schema.anyOf === undefined && valid(schema)
}
