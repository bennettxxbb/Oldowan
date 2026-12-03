import { Injectable } from '@angular/core';
import { writeXlsx } from 'hucre';
import { errorMessage, parseXmlDocument } from './xml-utils';

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** A file that could not be read or contained no usable traceability codes. */
export interface ExtractionFailure {
  fileName: string;
  reason: string;
}

export interface ExtractionResult {
  /** Codes in file order; duplicates across files are preserved. */
  codes: string[];
  failures: ExtractionFailure[];
  /** Number of files parsed successfully. */
  successCount: number;
  /** Number of files submitted for extraction. */
  fileCount: number;
}

export type ExtractionProgressCallback = (processed: number, total: number) => void;

@Injectable({ providedIn: 'root' })
export class DrugTraceabilityCodeExtractionService {
  /**
   * Extract every Code attribute of every Data node from a batch of XML
   * files. A file that cannot be read or parsed is reported in `failures`
   * and does not stop the remaining files from being processed.
   */
  async extract(files: File[], onProgress?: ExtractionProgressCallback): Promise<ExtractionResult> {
    const codes: string[] = [];
    const failures: ExtractionFailure[] = [];
    let successCount = 0;

    for (const [index, file] of files.entries()) {
      let content: string;
      try {
        content = await file.text();
      } catch (error) {
        failures.push({
          fileName: file.name,
          reason: `无法读取文件：${errorMessage(error)}`,
        });
        onProgress?.(index + 1, files.length);
        continue;
      }

      try {
        for (const code of extractCodes(content)) {
          codes.push(code);
        }
        successCount++;
      } catch (error) {
        failures.push({
          fileName: file.name,
          reason: errorMessage(error),
        });
      }

      onProgress?.(index + 1, files.length);
    }

    return { codes, failures, successCount, fileCount: files.length };
  }

  /**
   * Build a one-column workbook of codes with no header row. This is exactly
   * the format the conversion tool's Excel parser expects.
   */
  async buildXlsx(codes: string[]): Promise<Blob> {
    const data = await writeXlsx({
      sheets: [{ name: '追溯码', rows: codes.map((code) => [code]) }],
    });

    // Copy into a fresh Uint8Array so the blob part is backed by a plain ArrayBuffer.
    return new Blob([new Uint8Array(data)], { type: XLSX_MIME });
  }
}

/**
 * Parse one XML document and return every Data node's Code value.
 * Throws with a user-facing reason when the file is not a valid
 * traceability XML document.
 */
function extractCodes(content: string): string[] {
  const doc = parseXmlDocument(content);

  // The wildcard namespace also matches Data nodes in documents that
  // declare a default or prefixed namespace.
  const dataNodes = doc.getElementsByTagNameNS('*', 'Data');
  if (dataNodes.length === 0) {
    throw new Error('未找到 Data 节点');
  }

  const codes: string[] = [];
  for (let i = 0; i < dataNodes.length; i++) {
    const code = dataNodes[i].getAttribute('Code')?.trim();
    if (!code) {
      throw new Error(`第 ${i + 1} 个 Data 节点缺少 Code 属性`);
    }
    codes.push(code);
  }

  return codes;
}
