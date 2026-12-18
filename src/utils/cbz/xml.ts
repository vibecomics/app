/** Escapes the characters XML/XHTML needs escaped in text content and attribute values. */
export const escXml = (s: string): string =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
