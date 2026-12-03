export const XML_DECLARATION = '<?xml version="1.0" encoding="UTF-8"?>';

/**
 * Parse an XML document, throwing user-facing errors when the content is
 * empty, malformed, or has no root element.
 */
export function parseXmlDocument(content: string): XMLDocument {
  const text = content.replace(/^\uFEFF/, '');
  if (text.trim().length === 0) {
    throw new Error('文件内容为空');
  }

  const doc = new DOMParser().parseFromString(text, 'application/xml');
  const parserError = doc.querySelector('parsererror');
  if (parserError) {
    throw new Error(`XML 解析失败：${formatParserError(parserError.textContent ?? '')}`);
  }
  if (!doc.documentElement) {
    throw new Error('XML 解析失败：无法读取文档结构');
  }

  return doc;
}

/** Serialize a document with a normalized UTF-8 declaration at the top. */
export function serializeXmlDocument(doc: XMLDocument): string {
  const serialized = new XMLSerializer()
    .serializeToString(doc)
    .replace(/^\uFEFF?\s*<\?xml[^?]*\?>\s*/i, '');
  return `${XML_DECLARATION}\n${serialized}`;
}

/** Turn a browser parsererror message into a short, readable reason. */
function formatParserError(raw: string): string {
  const text = raw
    .replace(/\s+/g, ' ')
    .replace(/^This page contains the following errors:\s*/i, '')
    .replace(/\s*Below is a rendering of the page up to the first error\.?\s*$/i, '')
    .trim();

  const match = /error on line (\d+)(?: at column (\d+))?:\s*(.*)/i.exec(text);
  if (match) {
    const [, line, column, message] = match;
    const position = column ? `第 ${line} 行第 ${column} 列` : `第 ${line} 行`;
    return `${position}：${message.trim()}`;
  }

  // Other engines (e.g. jsdom) report "line:column: message".
  const shortForm = /^(\d+):(\d+):\s*(.*)$/.exec(text);
  if (shortForm) {
    return `第 ${shortForm[1]} 行第 ${shortForm[2]} 列：${shortForm[3].trim()}`;
  }

  return text;
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
