/** The number on Unread and To read in the view switch: none for 0, "999+" above 999. As Android's TabCount. */
export const tabCount = (count: number): string | null => (count <= 0 ? null : count > 999 ? "999+" : String(count));
