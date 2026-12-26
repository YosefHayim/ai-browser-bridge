// Reads one field of a JSON message from a site we do not control.
// The field must belong to the message itself. A name such as "__proto__", or
// one from the prototype chain, is never followed.

export function pickOwnField(fields: unknown, fieldName: string): unknown {
  const isObject = typeof fields == "object" && fields != null;

  if (isObject == false) {
    return undefined;
  }

  const hasField = Object.hasOwn(fields, fieldName);

  if (hasField == false) {
    return undefined;
  }

  return Reflect.get(fields, fieldName);
}
