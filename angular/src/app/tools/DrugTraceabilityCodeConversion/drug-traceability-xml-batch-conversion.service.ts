import { Injectable } from '@angular/core';
import { buildZipArchive, ZipArchiveEntry } from './zip-archive';
import { errorMessage, parseXmlDocument, serializeXmlDocument } from './xml-utils';

export interface BatchConversionOptions {
  /** Empty values leave the corresponding Data attribute unchanged. */
  actor: string;
  /** ActDate attribute value, formatted as "yyyy-MM-dd HH:mm:ss". Empty leaves it unchanged. */
  actDate: string;
  /** Empty values leave the corresponding Data attribute unchanged. */
  toCorpID: string;
  /** Both Event attributes are required and always written to every Event node. */
  eventName: string;
  eventMainAction: string;
}

/** One successfully converted XML document. */
export interface ConvertedXmlFile {
  fileName: string;
  xml: string;
  /** Number of Data nodes whose attributes were converted. */
  dataCount: number;
}

export interface BatchConversionFailure {
  fileName: string;
  reason: string;
}

export interface BatchConversionResult {
  files: ConvertedXmlFile[];
  failures: BatchConversionFailure[];
  /** Number of files converted successfully. */
  successCount: number;
  /** Number of files submitted for conversion. */
  fileCount: number;
}

export type BatchConversionProgressCallback = (processed: number, total: number) => void;

/**
 * Remove whitespace and quotes from user-entered Event attribute values.
 * Event Name and MainAction are written into XML attributes, so these
 * characters must never reach the document.
 */
export function sanitizeEventAttribute(value: string): string {
  return value.replace(/[\s"'“”‘’]/g, '');
}

@Injectable({ providedIn: 'root' })
export class DrugTraceabilityXmlBatchConversionService {
  /**
   * Convert every file's Event Name/MainAction and every Data node's
   * Actor/ActDate/ToCorpID. A file that cannot be read or does not contain
   * the expected nodes is reported in `failures` and does not stop the
   * remaining files from being processed.
   */
  async convert(
    files: File[],
    options: BatchConversionOptions,
    onProgress?: BatchConversionProgressCallback,
  ): Promise<BatchConversionResult> {
    const converted: ConvertedXmlFile[] = [];
    const failures: BatchConversionFailure[] = [];
    const sanitizedOptions: BatchConversionOptions = {
      ...options,
      actor: options.actor.trim(),
      actDate: options.actDate.trim(),
      toCorpID: options.toCorpID.trim(),
      eventName: sanitizeEventAttribute(options.eventName),
      eventMainAction: sanitizeEventAttribute(options.eventMainAction),
    };
    let successCount = 0;

    for (const [index, file] of files.entries()) {
      try {
        const content = await file.text();
        converted.push(convertDocument(file.name, content, sanitizedOptions));
        successCount++;
      } catch (error) {
        failures.push({
          fileName: file.name,
          reason: errorMessage(error),
        });
      }

      onProgress?.(index + 1, files.length);
    }

    return { files: converted, failures, successCount, fileCount: files.length };
  }

  /** Bundle converted files into a ZIP so the whole batch downloads at once. */
  buildZip(files: ConvertedXmlFile[]): Blob {
    const encoder = new TextEncoder();
    const usedNames = new Set<string>();
    const entries: ZipArchiveEntry[] = files.map((file) => ({
      name: uniqueFileName(file.fileName, usedNames),
      data: encoder.encode(file.xml),
    }));

    return new Blob([buildZipArchive(entries)], { type: 'application/zip' });
  }
}

function convertDocument(
  fileName: string,
  content: string,
  options: BatchConversionOptions,
): ConvertedXmlFile {
  const doc = parseXmlDocument(content);

  const eventNodes = doc.getElementsByTagNameNS('*', 'Event');
  if (eventNodes.length === 0) {
    throw new Error('未找到 Event 节点');
  }

  const dataNodes = doc.getElementsByTagNameNS('*', 'Data');
  if (dataNodes.length === 0) {
    throw new Error('未找到 Data 节点');
  }

  for (let i = 0; i < eventNodes.length; i++) {
    eventNodes[i].setAttribute('Name', options.eventName);
    eventNodes[i].setAttribute('MainAction', options.eventMainAction);
  }

  for (let i = 0; i < dataNodes.length; i++) {
    const node = dataNodes[i];
    // Data nodes may carry different attribute sets, so empty options must
    // leave whatever is already on the node untouched.
    if (options.actor) node.setAttribute('Actor', options.actor);
    if (options.actDate) node.setAttribute('ActDate', options.actDate);
    if (options.toCorpID) node.setAttribute('ToCorpID', options.toCorpID);
  }

  return {
    fileName,
    xml: serializeXmlDocument(doc),
    dataCount: dataNodes.length,
  };
}

/** Keep ZIP entry names unique when different folders contain the same name. */
function uniqueFileName(fileName: string, used: Set<string>): string {
  if (!used.has(fileName)) {
    used.add(fileName);
    return fileName;
  }

  const dot = fileName.lastIndexOf('.');
  const base = dot > 0 ? fileName.slice(0, dot) : fileName;
  const extension = dot > 0 ? fileName.slice(dot) : '';

  let index = 2;
  let candidate = `${base} (${index})${extension}`;
  while (used.has(candidate)) {
    index++;
    candidate = `${base} (${index})${extension}`;
  }
  used.add(candidate);
  return candidate;
}
