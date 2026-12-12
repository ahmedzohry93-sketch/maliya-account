import { z } from 'zod';
export const journalLineSchema = z.object({ code: z.string().trim().min(1), debit: z.number().finite().nonnegative(), credit: z.number().finite().nonnegative() });
export const journalDraftSchema = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(s => { const d = new Date(s); return !Number.isNaN(d.getTime()) && d.toISOString().slice(0,10) === s; }, 'التاريخ غير صالح'), description: z.string().trim().min(1).max(2000), reference: z.string().max(200).default(''), lines: z.array(journalLineSchema).min(2).max(200) });
export type JournalDraft = z.infer<typeof journalDraftSchema>;
export type JournalAccount = { id: string; code: string; name: string; parent_id: string | null; is_active: boolean; type: string };
export function draftErrors(entry: JournalDraft, accounts: JournalAccount[]): string[] {
 const errors: string[] = [];
 let debit=0, credit=0;
 for (const l of entry.lines) {
  const a=accounts.find(a=>a.code===l.code);
  if (!a || !a.is_active || !a.parent_id || accounts.some(c=>c.parent_id===a.id)) errors.push(`الحساب ${l.code} غير صالح للترحيل`);
  if (!Number.isFinite(l.debit) || !Number.isFinite(l.credit) || l.debit<0 || l.credit<0 || (l.debit>0)===(l.credit>0)) errors.push(`البند ${l.code} يجب أن يكون مدينًا أو دائنًا فقط`);
  if (Math.abs(l.debit*100-Math.round(l.debit*100))>1e-6 || Math.abs(l.credit*100-Math.round(l.credit*100))>1e-6) errors.push('المبالغ بحد أقصى منزلتان عشريتان');
  debit+=Math.round(l.debit*100); credit+=Math.round(l.credit*100);
 }
 if (debit!==credit || debit<=0) errors.push('القيد غير متوازن أو قيمته صفر');
 return [...new Set(errors)];
}
export function parseJournalRows(rows: Record<string, unknown>[], accounts: JournalAccount[]) {
 const groups=new Map<string, JournalDraft>(); const errors: string[]=[];
 const value=(r: Record<string,unknown>,en:string,ar:string)=>r[en]??r[ar];
 rows.forEach((r,index)=>{
  try {
   const key=String(value(r,'entry','القيد')??'').trim(); if(!key) throw new Error('رقم التجميع مفقود');
   const rawDate=value(r,'date','التاريخ');
   const date=rawDate instanceof Date?rawDate.toISOString().slice(0,10):String(rawDate??'').trim();
   const description=String(value(r,'description','البيان')??'').trim();
   const reference=String(value(r,'reference','المرجع')??'').trim();
   const line=journalLineSchema.parse({code:String(value(r,'account','الحساب')??'').trim(),debit:Number(value(r,'debit','مدين')??0),credit:Number(value(r,'credit','دائن')??0)});
   const prev=groups.get(key);
   if(prev) { if(prev.date!==date || prev.description!==description || prev.reference!==reference) throw new Error('تاريخ أو بيان أو مرجع غير موحد للقيد'); prev.lines.push(line); }
   else groups.set(key,{date,description,reference,lines:[line]});
  } catch(e) { errors.push(`الصف ${index+2}: ${e instanceof Error?e.message:'بيانات غير صالحة'}`); }
 });
 const entries=[...groups.values()];
 if(entries.length===0) errors.push('الملف لا يحتوي قيودًا');
 if(entries.length>100 || rows.length>2000) errors.push('الحد الأقصى 100 قيد و2000 بند لكل ملف');
 entries.forEach((e,i)=>{ const parsed=journalDraftSchema.safeParse(e); if(!parsed.success) errors.push(`القيد ${i+1}: تاريخ أو بيان أو عدد بنود غير صالح`); errors.push(...draftErrors(e,accounts).map(s=>`القيد ${i+1}: ${s}`)); });
 return {entries,errors};
}
