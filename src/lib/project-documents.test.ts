import { describe, expect, it } from 'vitest';
import {
  buildDocumentPath,
  formatDocumentSize,
  MAX_DOCUMENT_SIZE_BYTES,
  resolveDocumentMime,
  validateDocumentFile,
} from './project-documents';

describe('project documents', () => {
  it('accepts a PDF of exactly 20 MB and rejects a file above that limit', () => {
    expect(validateDocumentFile({ name: 'contrato.pdf', type: 'application/pdf', size: MAX_DOCUMENT_SIZE_BYTES })).toBeNull();
    expect(validateDocumentFile({ name: 'contrato.pdf', type: 'application/pdf', size: MAX_DOCUMENT_SIZE_BYTES + 1 }))
      .toBe('"contrato.pdf" ultrapassa o limite de 20 MB.');
  });

  it('rejects unsupported and empty files', () => {
    expect(validateDocumentFile({ name: 'malware.exe', type: 'application/octet-stream', size: 100 }))
      .toContain('não é uma imagem, PDF, Word ou Excel');
    expect(validateDocumentFile({ name: 'foto.jpg', type: 'image/jpeg', size: 0 })).toBe('O arquivo está vazio.');
  });

  it('recognizes common extensions when the browser omits MIME type', () => {
    expect(resolveDocumentMime({ name: 'Planta.DOCX', type: '' }))
      .toBe('application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    expect(resolveDocumentMime({ name: 'ambiente.webp', type: '' })).toBe('image/webp');
  });

  it('creates a safe tenant-scoped storage path without changing the document id', () => {
    expect(buildDocumentPath('owner-1', 'doc-1', 'Suíte #01 — planta final.PDF'))
      .toBe('owner-1/doc-1/Suite-01-planta-final.pdf');
  });

  it('formats file sizes for the document list', () => {
    expect(formatDocumentSize(1536)).toBe('1,5 KB');
    expect(formatDocumentSize(2 * 1024 * 1024)).toBe('2,0 MB');
  });
});
