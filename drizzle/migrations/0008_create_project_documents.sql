CREATE TABLE public.project_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  company_id uuid,
  client_id uuid REFERENCES public.clients(id),
  budget_id uuid REFERENCES public.budgets(id),
  name text NOT NULL,
  category text NOT NULL DEFAULT 'outro',
  storage_path text NOT NULL UNIQUE,
  mime_type text NOT NULL,
  size_bytes bigint NOT NULL,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT project_documents_link_check CHECK (client_id IS NOT NULL OR budget_id IS NOT NULL),
  CONSTRAINT project_documents_category_check CHECK (category IN ('contrato', 'planta', 'foto', 'outro')),
  CONSTRAINT project_documents_size_check CHECK (size_bytes > 0 AND size_bytes <= 20971520),
  CONSTRAINT project_documents_name_check CHECK (char_length(name) BETWEEN 1 AND 240),
  CONSTRAINT project_documents_notes_check CHECK (notes IS NULL OR char_length(notes) <= 2000)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.project_documents TO authenticated;
GRANT ALL ON public.project_documents TO service_role;

ALTER TABLE public.project_documents ENABLE ROW LEVEL SECURITY;

CREATE INDEX project_documents_client_idx ON public.project_documents(client_id, created_at DESC);
CREATE INDEX project_documents_budget_idx ON public.project_documents(budget_id, created_at DESC);
CREATE INDEX project_documents_owner_idx ON public.project_documents(user_id, created_at DESC);

CREATE POLICY "Tenant users can read project documents"
ON public.project_documents FOR SELECT TO authenticated
USING (public.can_access_data(auth.uid(), user_id));

CREATE POLICY "Tenant users can add project documents"
ON public.project_documents FOR INSERT TO authenticated
WITH CHECK (
  public.can_access_data(auth.uid(), user_id)
  AND user_id = public.get_data_owner_id(auth.uid())
  AND (client_id IS NULL OR EXISTS (
    SELECT 1 FROM public.clients c
    WHERE c.id = client_id AND public.can_access_data(auth.uid(), c.user_id)
  ))
  AND (budget_id IS NULL OR EXISTS (
    SELECT 1 FROM public.budgets b
    WHERE b.id = budget_id AND public.can_access_data(auth.uid(), b.user_id)
  ))
  AND (client_id IS NULL OR budget_id IS NULL OR EXISTS (
    SELECT 1 FROM public.budgets b
    WHERE b.id = budget_id AND b.client_id = client_id
  ))
);

CREATE POLICY "Tenant users can edit project documents"
ON public.project_documents FOR UPDATE TO authenticated
USING (public.can_access_data(auth.uid(), user_id))
WITH CHECK (public.can_access_data(auth.uid(), user_id));

CREATE POLICY "Tenant users can delete project documents"
ON public.project_documents FOR DELETE TO authenticated
USING (public.can_access_data(auth.uid(), user_id));

CREATE TRIGGER trg_auto_company_id_project_documents
BEFORE INSERT ON public.project_documents
FOR EACH ROW EXECUTE FUNCTION public.auto_set_company_id();

CREATE POLICY "Tenant users can read private project files"
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'project-documents'
  AND EXISTS (
    SELECT 1 FROM public.project_documents d
    WHERE d.storage_path = name AND public.can_access_data(auth.uid(), d.user_id)
  )
);

CREATE POLICY "Tenant users can upload private project files"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'project-documents'
  AND (storage.foldername(name))[1] = public.get_data_owner_id(auth.uid())::text
);

CREATE POLICY "Tenant users can delete private project files"
ON storage.objects FOR DELETE TO authenticated
USING (
  bucket_id = 'project-documents'
  AND EXISTS (
    SELECT 1 FROM public.project_documents d
    WHERE d.storage_path = name AND public.can_access_data(auth.uid(), d.user_id)
  )
);

ALTER PUBLICATION supabase_realtime ADD TABLE public.project_documents;