/**
 * Meta places a fixed set of sample templates on every new WhatsApp
 * account (hello_world, the jaspers_market_* set, the sample_* set).
 * They cannot be edited or deleted on Meta's side, and they only clutter
 * the template pickers, so the sync leaves them out of the local catalog.
 */
export function isMetaSampleTemplate(name: string): boolean {
  return (
    name === 'hello_world' ||
    name.startsWith('jaspers_market_') ||
    name.startsWith('sample_')
  )
}
