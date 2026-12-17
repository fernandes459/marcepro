DROP POLICY "Tenant users can read project documents" ON public.project_documents;
CREATE POLICY "Tenant users can read project documents"
ON public.project_documents FOR SELECT TO authenticated
USING (public.can_access_data((select auth.uid()), user_id));

DROP POLICY "Tenant users can add project documents" ON public.project_documents;
CREATE POLICY "Tenant users can add project documents"
ON public.project_documents FOR INSERT TO authenticated
WITH CHECK (
  public.can_access_data((select auth.uid()), user_id)
  AND user_id = public.get_data_owner_id((select auth.uid()))
  AND (client_id IS NULL OR EXISTS (
    SELECT 1 FROM public.clients c
    WHERE c.id = client_id AND public.can_access_data((select auth.uid()), c.user_id)
  ))
  AND (budget_id IS NULL OR EXISTS (
    SELECT 1 FROM public.budgets b
    WHERE b.id = budget_id AND public.can_access_data((select auth.uid()), b.user_id)
  ))
  AND (client_id IS NULL OR budget_id IS NULL OR EXISTS (
    SELECT 1 FROM public.budgets b
    WHERE b.id = budget_id AND b.client_id = client_id
  ))
);

DROP POLICY "Tenant users can edit project documents" ON public.project_documents;
CREATE POLICY "Tenant users can edit project documents"
ON public.project_documents FOR UPDATE TO authenticated
USING (public.can_access_data((select auth.uid()), user_id))
WITH CHECK (public.can_access_data((select auth.uid()), user_id));

DROP POLICY "Tenant users can delete project documents" ON public.project_documents;
CREATE POLICY "Tenant users can delete project documents"
ON public.project_documents FOR DELETE TO authenticated
USING (public.can_access_data((select auth.uid()), user_id));

DROP POLICY "Tenant users can read private project files" ON storage.objects;
CREATE POLICY "Tenant users can read private project files"
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'project-documents'
  AND EXISTS (
    SELECT 1 FROM public.project_documents d
    WHERE d.storage_path = name AND public.can_access_data((select auth.uid()), d.user_id)
  )
);

DROP POLICY "Tenant users can upload private project files" ON storage.objects;
CREATE POLICY "Tenant users can upload private project files"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'project-documents'
  AND (storage.foldername(name))[1] = public.get_data_owner_id((select auth.uid()))::text
);

DROP POLICY "Tenant users can delete private project files" ON storage.objects;
CREATE POLICY "Tenant users can delete private project files"
ON storage.objects FOR DELETE TO authenticated
USING (
  bucket_id = 'project-documents'
  AND EXISTS (
    SELECT 1 FROM public.project_documents d
    WHERE d.storage_path = name AND public.can_access_data((select auth.uid()), d.user_id)
  )
);