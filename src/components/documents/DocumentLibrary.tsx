import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Download, Eye, File, FileImage, FileSpreadsheet, FileText, FolderOpen,
  Loader2, Paperclip, Trash2, UploadCloud,
} from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { SearchInput } from '@/components/SearchInput';
import { toast } from 'sonner';
import {
  buildDocumentPath, DOCUMENT_CATEGORIES, documentCategoryLabel, formatDocumentSize,
  PROJECT_DOCUMENTS_BUCKET, resolveDocumentMime, validateDocumentFile,
} from '@/lib/project-documents';

interface ProjectDocument {
  id: string;
  name: string;
  category: string;
  storage_path: string;
  mime_type: string;
  size_bytes: number;
  notes: string | null;
  created_at: string;
  client_id: string | null;
  budget_id: string | null;
  budgets?: { code: string; project_name: string | null } | null;
}

interface BudgetOption { id: string; code: string; project_name: string | null; }

interface Props {
  clientId?: string | null;
  clientName?: string | null;
  budgetId?: string | null;
  budgetLabel?: string | null;
}

function DocumentTypeIcon({ document }: { document: ProjectDocument }) {
  if (document.mime_type.startsWith('image/')) return <FileImage className="h-5 w-5 text-info" />;
  if (document.mime_type.includes('sheet') || document.mime_type.includes('excel')) return <FileSpreadsheet className="h-5 w-5 text-success" />;
  if (document.mime_type === 'application/pdf' || document.mime_type.includes('word')) return <FileText className="h-5 w-5 text-gold" />;
  return <File className="h-5 w-5 text-muted-foreground" />;
}

export default function DocumentLibrary({ clientId, clientName, budgetId, budgetLabel }: Props) {
  const { user } = useAuth();
  const inputRef = useRef<HTMLInputElement>(null);
  const [documents, setDocuments] = useState<ProjectDocument[]>([]);
  const [budgets, setBudgets] = useState<BudgetOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [category, setCategory] = useState('foto');
  const [selectedBudget, setSelectedBudget] = useState(budgetId || 'none');
  const [notes, setNotes] = useState('');

  const load = useCallback(async () => {
    if (!clientId && !budgetId) { setDocuments([]); setLoading(false); return; }
    let query = supabase.from('project_documents')
      .select('*, budgets(code, project_name)').order('created_at', { ascending: false });
    query = budgetId ? query.eq('budget_id', budgetId) : query.eq('client_id', clientId!);
    const { data, error } = await query;
    if (error) { console.error(error); toast.error('Não foi possível carregar os documentos'); }
    else setDocuments((data || []) as unknown as ProjectDocument[]);
    setLoading(false);
  }, [clientId, budgetId]);

  useEffect(() => {
    load();
    const channel = supabase.channel(`project-documents-${crypto.randomUUID()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'project_documents' }, load)
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [load]);

  useEffect(() => {
    if (!clientId) return;
    supabase.from('budgets').select('id, code, project_name').eq('client_id', clientId)
      .order('created_at', { ascending: false })
      .then(({ data, error }) => {
        if (error) console.error(error);
        else setBudgets(data || []);
      });
  }, [clientId]);

  const filtered = useMemo(() => documents.filter(document => {
    const matchesCategory = filter === 'all' || document.category === filter;
    const term = search.trim().toLowerCase();
    const matchesSearch = !term || [document.name, document.notes, document.budgets?.code, document.budgets?.project_name]
      .some(value => value?.toLowerCase().includes(term));
    return matchesCategory && matchesSearch;
  }), [documents, filter, search]);

  const uploadFiles = async (fileList: FileList | null) => {
    if (!fileList?.length || !user || uploading) return;
    const files = Array.from(fileList);
    const invalid = files.map(validateDocumentFile).find(Boolean);
    if (invalid) { toast.error(invalid); if (inputRef.current) inputRef.current.value = ''; return; }
    if (!clientId && !budgetId) { toast.error('Vincule o orçamento a um cliente ou obra antes de enviar'); return; }

    setUploading(true);
    let uploaded = 0;
    try {
      const { data: ownerId, error: ownerError } = await supabase.rpc('get_data_owner_id', { _user_id: user.id });
      if (ownerError || !ownerId) throw ownerError || new Error('Empresa não identificada');
      const linkedBudget = selectedBudget === 'none' ? null : selectedBudget;

      for (const file of files) {
        const id = crypto.randomUUID();
        const path = buildDocumentPath(ownerId, id, file.name);
        const mimeType = resolveDocumentMime(file);
        const { error: uploadError } = await supabase.storage.from(PROJECT_DOCUMENTS_BUCKET)
          .upload(path, file, { contentType: mimeType, upsert: false });
        if (uploadError) throw uploadError;

        const { error: insertError } = await supabase.from('project_documents').insert({
          id,
          user_id: ownerId,
          client_id: clientId || null,
          budget_id: linkedBudget,
          name: file.name,
          category,
          storage_path: path,
          mime_type: mimeType,
          size_bytes: file.size,
          notes: notes.trim() || null,
        });
        if (insertError) {
          await supabase.storage.from(PROJECT_DOCUMENTS_BUCKET).remove([path]);
          throw insertError;
        }
        uploaded++;
      }
      toast.success(`${uploaded} arquivo${uploaded === 1 ? '' : 's'} adicionado${uploaded === 1 ? '' : 's'}`);
      setNotes('');
      await load();
    } catch (error) {
      console.error(error);
      toast.error(uploaded ? `${uploaded} arquivo(s) enviado(s); houve falha nos demais` : 'Não foi possível enviar o arquivo');
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const openDocument = async (document: ProjectDocument, download = false) => {
    const { data, error } = await supabase.storage.from(PROJECT_DOCUMENTS_BUCKET)
      .createSignedUrl(document.storage_path, 60, download ? { download: document.name } : undefined);
    if (error || !data?.signedUrl) { toast.error('Não foi possível abrir o arquivo'); return; }
    const link = window.document.createElement('a');
    link.href = data.signedUrl;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    if (download) link.download = document.name;
    window.document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const removeDocument = async (document: ProjectDocument) => {
    if (!window.confirm(`Excluir "${document.name}"? Esta ação não pode ser desfeita.`)) return;
    const { error: storageError } = await supabase.storage.from(PROJECT_DOCUMENTS_BUCKET).remove([document.storage_path]);
    if (storageError) { toast.error('Não foi possível excluir o arquivo'); return; }
    const { error } = await supabase.from('project_documents').delete().eq('id', document.id);
    if (error) { toast.error('O arquivo foi removido, mas o registro não pôde ser atualizado'); return; }
    toast.success('Documento excluído');
    setDocuments(current => current.filter(item => item.id !== document.id));
  };

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-dashed border-primary/30 bg-primary/5 p-4 space-y-3">
        <div className="flex items-start gap-3">
          <div className="rounded-xl bg-primary/10 p-2.5"><UploadCloud className="h-5 w-5 text-primary" /></div>
          <div>
            <h3 className="font-semibold text-sm">Adicionar documentos ou fotos</h3>
            <p className="text-xs text-muted-foreground">PDF, imagens, Word ou Excel · até 20 MB por arquivo</p>
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label className="text-xs">Categoria</Label>
            <Select value={category} onValueChange={setCategory}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{DOCUMENT_CATEGORIES.map(item => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Obra vinculada</Label>
            <Select value={selectedBudget} onValueChange={setSelectedBudget} disabled={!!budgetId}>
              <SelectTrigger><SelectValue placeholder="Somente o cliente" /></SelectTrigger>
              <SelectContent>
                {!budgetId && <SelectItem value="none">Somente o cliente</SelectItem>}
                {budgetId && <SelectItem value={budgetId}>{budgetLabel || 'Obra atual'}</SelectItem>}
                {!budgetId && budgets.map(budget => <SelectItem key={budget.id} value={budget.id}>{budget.code} · {budget.project_name || 'Sem nome'}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>
        <Textarea value={notes} onChange={event => setNotes(event.target.value)} rows={2} maxLength={2000}
          placeholder="Observação opcional: versão da planta, etapa da foto, detalhes do contrato..." />
        <input ref={inputRef} type="file" multiple className="hidden"
          accept="image/*,.pdf,.doc,.docx,.xls,.xlsx" onChange={event => uploadFiles(event.target.files)} />
        <Button type="button" onClick={() => inputRef.current?.click()} disabled={uploading || (!clientId && !budgetId)} className="w-full sm:w-auto">
          {uploading ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Paperclip className="h-4 w-4 mr-2" />}
          {uploading ? 'Enviando...' : 'Escolher arquivos'}
        </Button>
      </div>

      <div className="flex flex-col gap-2 sm:flex-row">
        <SearchInput value={search} onChange={setSearch} placeholder="Buscar por nome, obra ou observação..." className="flex-1" />
        <Select value={filter} onValueChange={setFilter}>
          <SelectTrigger className="sm:w-44"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos ({documents.length})</SelectItem>
            {DOCUMENT_CATEGORIES.map(item => <SelectItem key={item.value} value={item.value}>{item.label} ({documents.filter(document => document.category === item.value).length})</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      {loading ? (
        <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-border bg-muted/20 py-10 text-center">
          <FolderOpen className="h-9 w-9 mx-auto text-muted-foreground/50" />
          <p className="mt-3 text-sm font-medium">{documents.length ? 'Nenhum arquivo encontrado' : 'Nenhum documento ainda'}</p>
          <p className="text-xs text-muted-foreground mt-1">{documents.length ? 'Ajuste a busca ou o filtro.' : `Envie o primeiro arquivo${clientName ? ` de ${clientName}` : ''}.`}</p>
        </div>
      ) : (
        <div className="space-y-2">
          {filtered.map(document => (
            <div key={document.id} className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3 sm:flex-row sm:items-center">
              <div className="flex min-w-0 flex-1 items-start gap-3">
                <div className="rounded-lg bg-muted p-2 shrink-0"><DocumentTypeIcon document={document} /></div>
                <div className="min-w-0">
                  <p className="text-sm font-medium break-words">{document.name}</p>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
                    <Badge variant="secondary" className="text-[10px]">{documentCategoryLabel(document.category)}</Badge>
                    <span>{formatDocumentSize(Number(document.size_bytes))}</span>
                    <span>{new Date(document.created_at).toLocaleDateString('pt-BR')}</span>
                    {document.budgets && <span className="font-medium text-foreground/70">{document.budgets.code} · {document.budgets.project_name || 'Obra'}</span>}
                  </div>
                  {document.notes && <p className="mt-1.5 text-xs text-muted-foreground whitespace-pre-wrap">{document.notes}</p>}
                </div>
              </div>
              <div className="flex items-center gap-1 self-end sm:self-center">
                <Button variant="ghost" size="icon" onClick={() => openDocument(document)} title="Visualizar"><Eye className="h-4 w-4" /></Button>
                <Button variant="ghost" size="icon" onClick={() => openDocument(document, true)} title="Baixar"><Download className="h-4 w-4" /></Button>
                <Button variant="ghost" size="icon" onClick={() => removeDocument(document)} title="Excluir"><Trash2 className="h-4 w-4 text-destructive" /></Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
