// Text from an index, shown in a terminal or a menu.

/** Control characters become spaces: an index is signed, but not trusted to keep escapes out of a terminal. */
export const plain = (s: string): string => s.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ");
