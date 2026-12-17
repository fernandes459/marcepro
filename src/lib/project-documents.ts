export const PROJECT_DOCUMENTS_BUCKET = 'project-documents';
export const MAX_DOCUMENT_SIZE_BYTES = 20 * 1024 * 1024;

export const DOCUMENT_CATEGORIES = [
  { value: 'contrato', label: 'Contrato' },
  { value: 'planta', label: 'Planta / Projeto' },
  { value: 'foto', label: 'Foto' },
  { value: 'outro', label: 'Outro' },
] as const;

export type DocumentCategory = (typeof DOCUMENT_CATEGORIES)[number]['value'];

const MIME_BY_EXTENSION: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', heic: 'image/heic', heif: 'image/heif',
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

export function documentExtension(name: string) {
  return name.split('.').pop()?.toLowerCase() || '';
}

export function resolveDocumentMime(file: Pick<File, 'name' | 'type'>) {
  return file.type || MIME_BY_EXTENSION[documentExtension(file.name)] || '';
}

export function validateDocumentFile(file: Pick<File, 'name' | 'type' | 'size'>) {
  if (file.size <= 0) return 'O arquivo está vazio.';
  if (file.size > MAX_DOCUMENT_SIZE_BYTES) return `"${file.name}" ultrapassa o limite de 20 MB.`;
  const mime = resolveDocumentMime(file);
  const allowed = mime.startsWith('image/') || Object.values(MIME_BY_EXTENSION).includes(mime);
  if (!allowed) return `"${file.name}" não é uma imagem, PDF, Word ou Excel compatível.`;
  return null;
}

export function safeDocumentFileName(name: string) {
  const extension = documentExtension(name);
  const base = name.slice(0, name.length - (extension ? extension.length + 1 : 0));
  const normalized = base.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 120) || 'arquivo';
  return extension ? `${normalized}.${extension}` : normalized;
}

export function buildDocumentPath(ownerId: string, documentId: string, fileName: string) {
  return `${ownerId}/${documentId}/${safeDocumentFileName(fileName)}`;
}

export function formatDocumentSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1).replace('.', ',')} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
}

export function documentCategoryLabel(category: string) {
  return DOCUMENT_CATEGORIES.find(item => item.value === category)?.label || 'Outro';
}
