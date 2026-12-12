ALTER TABLE public.journal_entries ADD COLUMN operation_key text, ADD COLUMN closing_year integer;
CREATE UNIQUE INDEX journal_operation_key_unique ON public.journal_entries(operation_key) WHERE operation_key IS NOT NULL;
CREATE UNIQUE INDEX journal_closing_year_unique ON public.journal_entries(closing_year) WHERE closing_year IS NOT NULL AND NOT is_deleted AND status <> 'cancelled';
CREATE OR REPLACE FUNCTION public.save_accounting_drafts(_entries jsonb, _request uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE e jsonb; l jsonb; aid uuid; eid uuid; idx integer:=0; ids jsonb:='[]'; d numeric; c numeric;
BEGIN
 IF auth.uid() IS NULL OR NOT public.has_permission(auth.uid(),'journal.create') OR NOT public.has_permission(auth.uid(),'journal.view') THEN RAISE EXCEPTION 'لا تملك صلاحية إنشاء وعرض القيود'; END IF;
 IF _request IS NULL OR jsonb_typeof(_entries)<>'array' OR jsonb_array_length(_entries) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'عدد القيود غير صالح'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(_request::text,0));
 FOR e IN SELECT value FROM jsonb_array_elements(_entries) LOOP
 idx:=idx+1;
 SELECT id INTO eid FROM journal_entries WHERE operation_key=_request::text||':'||idx;
 IF eid IS NOT NULL THEN ids:=ids||jsonb_build_array(eid); CONTINUE; END IF;
 IF coalesce(e->>'description','')='' OR length(e->>'description')>2000 OR coalesce(e->>'date','') !~ '^\d{4}-\d{2}-\d{2}$' OR jsonb_typeof(e->'lines')<>'array' OR jsonb_array_length(e->'lines') NOT BETWEEN 2 AND 200 THEN RAISE EXCEPTION 'بيانات القيد غير مكتملة'; END IF;
 d:=0;c:=0;
 FOR l IN SELECT value FROM jsonb_array_elements(e->'lines') LOOP
 SELECT id INTO aid FROM accounts a WHERE a.code=l->>'code' AND a.is_active AND a.parent_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM accounts ch WHERE ch.parent_id=a.id);
 IF aid IS NULL THEN RAISE EXCEPTION 'الحساب غير موجود أو رئيسي أو غير نشط: %',l->>'code'; END IF;
 IF (l->>'debit') IS NULL OR (l->>'credit') IS NULL OR (l->>'debit') !~ '^\d+(\.\d{1,2})?$' OR (l->>'credit') !~ '^\d+(\.\d{1,2})?$' THEN RAISE EXCEPTION 'المبالغ يجب أن تكون موجبة وبمنزلتين عشريتين'; END IF;
 IF ((l->>'debit')::numeric>0) = ((l->>'credit')::numeric>0) THEN RAISE EXCEPTION 'كل بند يجب أن يكون مدينًا أو دائنًا فقط'; END IF;
 d:=d+(l->>'debit')::numeric;c:=c+(l->>'credit')::numeric;
 END LOOP;
 IF d<>c OR d<=0 THEN RAISE EXCEPTION 'القيد غير متوازن'; END IF;
 INSERT INTO journal_entries(entry_date,description,reference,entry_type,status,created_by,operation_key) VALUES((e->>'date')::date,e->>'description',nullif(e->>'reference',''),'general','draft',auth.uid(),_request::text||':'||idx) RETURNING id INTO eid;
 INSERT INTO journal_lines(entry_id,account_id,debit,credit,description,line_order) SELECT eid,a.id,(v.value->>'debit')::numeric,(v.value->>'credit')::numeric,e->>'description',v.ordinality::integer-1 FROM jsonb_array_elements(e->'lines') WITH ORDINALITY v JOIN accounts a ON a.code=v.value->>'code';
 ids:=ids||jsonb_build_array(eid);
 END LOOP;
 RETURN ids;
END $$;
REVOKE ALL ON FUNCTION public.save_accounting_drafts(jsonb,uuid) FROM PUBLIC,anon; GRANT EXECUTE ON FUNCTION public.save_accounting_drafts(jsonb,uuid) TO authenticated;
CREATE OR REPLACE FUNCTION public.preview_annual_closing(_year integer,_account uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE result jsonb; total numeric; destination text;
BEGIN
 IF auth.uid() IS NULL OR NOT public.has_permission(auth.uid(),'journal.view') OR NOT public.has_permission(auth.uid(),'journal.approve') THEN RAISE EXCEPTION 'لا تملك صلاحية إقفال السنة'; END IF;
 IF _year NOT BETWEEN 2000 AND extract(year from current_date)::integer OR make_date(_year,12,31)>current_date THEN RAISE EXCEPTION 'اختر سنة مكتملة'; END IF;
 IF EXISTS(SELECT 1 FROM journal_entries WHERE closing_year=_year AND NOT is_deleted AND status<>'cancelled') THEN RAISE EXCEPTION 'تم إقفال هذه السنة مسبقًا'; END IF;
 SELECT a.code INTO destination FROM accounts a WHERE a.id=_account AND a.type='equity' AND a.is_active AND a.parent_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM accounts ch WHERE ch.parent_id=a.id);
 IF destination IS NULL THEN RAISE EXCEPTION 'اختر حساب حقوق ملكية فرعيًا نشطًا لترحيل النتيجة'; END IF;
 IF EXISTS(SELECT 1 FROM journal_entries WHERE entry_date BETWEEN make_date(_year,1,1) AND make_date(_year,12,31) AND status='draft' AND NOT is_deleted AND NOT is_archived) THEN RAISE EXCEPTION 'توجد قيود مسودة في السنة؛ راجعها قبل الإقفال'; END IF;
 WITH balances AS (SELECT a.code,sum(l.debit-l.credit) b FROM accounts a JOIN journal_lines l ON a.id=l.account_id JOIN journal_entries e ON e.id=l.entry_id WHERE a.type IN ('revenue','expense') AND e.status='posted' AND NOT e.is_deleted AND e.entry_date BETWEEN make_date(_year,1,1) AND make_date(_year,12,31) GROUP BY a.code HAVING sum(l.debit-l.credit)<>0)
 SELECT coalesce(jsonb_agg(jsonb_build_object('code',code,'debit',greatest(-b,0),'credit',greatest(b,0)) ORDER BY code),'[]'),coalesce(sum(b),0) INTO result,total FROM balances;
 IF jsonb_array_length(result)=0 THEN RAISE EXCEPTION 'لا توجد أرصدة إيرادات أو مصروفات لإقفالها'; END IF;
 IF total<>0 THEN result:=result||jsonb_build_array(jsonb_build_object('code',destination,'debit',greatest(total,0),'credit',greatest(-total,0))); END IF;
 RETURN jsonb_build_object('date',make_date(_year,12,31)::text,'description','إقفال السنة المالية '||_year,'reference','CLOSE-'||_year,'lines',result);
END $$;
REVOKE ALL ON FUNCTION public.preview_annual_closing(integer,uuid) FROM PUBLIC,anon; GRANT EXECUTE ON FUNCTION public.preview_annual_closing(integer,uuid) TO authenticated;
CREATE OR REPLACE FUNCTION public.approve_annual_closing(_year integer,_account uuid,_preview jsonb,_request uuid) RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE p jsonb; ids jsonb; eid uuid;
BEGIN
 IF NOT public.has_permission(auth.uid(),'journal.create') OR NOT public.has_permission(auth.uid(),'journal.approve') THEN RAISE EXCEPTION 'لا تملك صلاحية اعتماد الإقفال'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('annual-closing-'||_year,0));
 SELECT id INTO eid FROM journal_entries WHERE operation_key=_request::text||':1' AND closing_year=_year;
 IF eid IS NOT NULL THEN RETURN eid; END IF;
 p:=public.preview_annual_closing(_year,_account);
 IF p IS DISTINCT FROM _preview THEN RAISE EXCEPTION 'تغيرت الأرصدة؛ أعد المعاينة قبل الاعتماد'; END IF;
 ids:=public.save_accounting_drafts(jsonb_build_array(p),_request);eid:=(ids->>0)::uuid;
 UPDATE journal_entries SET status='posted',entry_type='closing',closing_year=_year,approved_by=auth.uid(),approved_at=now() WHERE id=eid;
 RETURN eid;
END $$;
REVOKE ALL ON FUNCTION public.approve_annual_closing(integer,uuid,jsonb,uuid) FROM PUBLIC,anon; GRANT EXECUTE ON FUNCTION public.approve_annual_closing(integer,uuid,jsonb,uuid) TO authenticated;