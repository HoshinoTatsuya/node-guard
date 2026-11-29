/**
 * The text of a thrown value that does not throw itself. A normal value is as
 * `String(value)` (for an error — "Name: message"). But `String()` on a value without a
 * prototype (`Object.create(null)`), with a throwing `toString` /
 * `Symbol.toPrimitive` or with a throwing `message` getter throws — and the branch
 * that handles the refusal would lose the original refusal or crash the runner with a stack.
 * In that case — `message` if it is a string, otherwise the object tag.
 */
export function valueText(value: unknown): string {
  try {
    return String(value);
  } catch {
    try {
      const message = (value as { message?: unknown } | null)?.message;
      return typeof message === 'string' ? message : Object.prototype.toString.call(value);
    } catch {
      return '[value without text]';
    }
  }
}
