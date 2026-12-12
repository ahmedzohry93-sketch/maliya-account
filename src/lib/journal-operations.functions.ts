import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { journalDraftSchema } from './journal-operations';
export const getJournalAccounts = createServerFn({method:'GET'}).middleware([requireSupabaseAuth]).handler(async({context})=>{
 const {data,error}=await context.supabase.from('accounts').select('id,code,name,parent_id,is_active,type').order('code');
 if(error) throw new Error('تعذر قراءة الحسابات'); return data;
});
export const saveJournalDrafts = createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator((v:unknown)=>z.object({entries:z.array(journalDraftSchema).min(1).max(100),request:z.string().uuid()}).parse(v)).handler(async({data,context})=>{
 const r=await context.supabase.rpc('save_accounting_drafts',{_entries:data.entries,_request:data.request});
 if(r.error) throw new Error(r.error.message); return z.array(z.string().uuid()).parse(r.data);
});
export const previewClosing = createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator((v:unknown)=>z.object({year:z.number().int().min(2000).max(2200),account:z.string().uuid()}).parse(v)).handler(async({data,context})=>{
 const r=await context.supabase.rpc('preview_annual_closing',{_year:data.year,_account:data.account});
 if(r.error) throw new Error(r.error.message); return journalDraftSchema.parse(r.data);
});
export const approveClosing = createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator((v:unknown)=>z.object({year:z.number().int(),account:z.string().uuid(),preview:journalDraftSchema,request:z.string().uuid()}).parse(v)).handler(async({data,context})=>{
 const r=await context.supabase.rpc('approve_annual_closing',{_year:data.year,_account:data.account,_preview:data.preview,_request:data.request});
 if(r.error) throw new Error(r.error.message); return r.data;
});
