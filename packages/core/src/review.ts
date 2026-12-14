/**
 * The review gate. An item (word or question) is published only when the owner explicitly kept it:
 * approved is true AND the owner reached it in review (reviewed is true).
 *
 * Generation writes every item with approved: true as a starting default, and no reviewed flag.
 * The default alone never publishes, so a word the owner has not reached in the deck stays out.
 */
export function isKept(item: { approved: boolean; reviewed?: boolean }): boolean {
  return item.approved === true && item.reviewed === true;
}
