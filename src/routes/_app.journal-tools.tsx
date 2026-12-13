import { createFileRoute, Link } from '@tanstack/react-router';
import { useServerFn } from '@tanstack/react-start';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { DocToolbar, DocSheet } from '@/components/document-sheet';
import { Button } from '@/components/ui/button';
import { JournalDraftPreview } from '@/components/journal-draft-preview';
import { getJournalAccounts, saveJournalDrafts, previewClosing, approveClosing } from '@/lib/journal-operations.functions';
import { parseJournalRows, type JournalDraft } from '@/lib/journal-operations';
import { useAuth } from '@/hooks/use-auth';
import { pageMeta } from '@/lib/route-meta';
export const Route=createFileRoute('/_app/journal-tools')({head:()=>pageMeta('استيراد اليومية والإقفال السنوي','استيراد قيود Excel وCSV كمسودات، ومعاينة واعتماد الإقفال السنوي.'),component:JournalTools});
function JournalTools() {
 const {permissions}=useAuth(); const qc=useQueryClient();
 const getAccounts=useServerFn(getJournalAccounts), save=useServerFn(saveJournalDrafts), preview=useServerFn(previewClosing), approve=useServerFn(approveClosing);
 const accounts=useQuery({queryKey:['accounts','journal-tools'],queryFn:()=>getAccounts()});
 const [entries,setEntries]=useState<JournalDraft[]>([]),[errors,setErrors]=useState<string[]>([]),[request,setRequest]=useState(''),[ids,setIds]=useState<string[]>([]),[reading,setReading]=useState(false);
 const [year,setYear]=useState(String(new Date().getFullYear()-1)),[account,setAccount]=useState(''),[closing,setClosing]=useState<JournalDraft|null>(null),[closeRequest,setCloseRequest]=useState(''),[confirmed,setConfirmed]=useState(false),[closedId,setClosedId]=useState('');
 const fail=(e:Error)=>toast.error(e.message);
 const saved=useMutation({mutationFn:save,onSuccess:async(ids)=>{setIds(ids);setEntries([]);await qc.invalidateQueries();toast.success('تم حفظ القيود كمسودات للمراجعة');},onError:fail});
 const prepared=useMutation({mutationFn:preview,onSuccess:p=>{setClosing(p);setCloseRequest(crypto.randomUUID());setConfirmed(false);},onError:fail});
 const closed=useMutation({mutationFn:approve,onSuccess:async(id)=>{setClosedId(id);setClosing(null);await qc.invalidateQueries();toast.success('تم اعتماد قيد الإقفال');},onError:fail});
 const read=async(file:File|undefined)=>{
  setEntries([]);setErrors([]);setIds([]); if(!file)return;
  if(file.size>3*1024*1024){setErrors(['الحد الأقصى لحجم الملف 3 ميجابايت']);return;}
  setReading(true);
  try {const XLSX=await import('xlsx');const book=file.name.toLowerCase().endsWith('.csv')?XLSX.read(await file.text(),{type:'string',cellDates:true,raw:true}):XLSX.read(await file.arrayBuffer(),{type:'array',cellDates:true});const sheet=book.Sheets[book.SheetNames[0]??''];if(!sheet)throw new Error('الملف فارغ');const rows=XLSX.utils.sheet_to_json<Record<string,unknown>>(sheet,{defval:''});const r=parseJournalRows(rows,accounts.data??[]);setEntries(r.entries);setErrors(r.errors);setRequest(crypto.randomUUID());}catch{setErrors(['تعذر قراءة الملف؛ استخدم Excel أو CSV بالأعمدة الموضحة']);}finally{setReading(false);}
 };
 const equity=(accounts.data??[]).filter(a=>a.type==='equity'&&a.is_active&&a.parent_id&&!accounts.data?.some(c=>c.parent_id===a.id));
 const links=(list:string[])=>list.map((id,i)=><Button key={id} variant="outline" asChild><Link to="/journal-entry/$id" params={{id}}>فتح القيد {i+1}</Link></Button>);
 return <div className="space-y-3"><DocToolbar title="استيراد اليومية والإقفال السنوي"/><DocSheet title="أدوات قيود اليومية" signatures={[]}>
 {accounts.isPending?<p>جارٍ تحميل الحسابات…</p>:accounts.isError?<p role="alert">تعذر قراءة الحسابات. <Button onClick={()=>void accounts.refetch()}>إعادة المحاولة</Button></p>:<div className="space-y-6">
 <section className="space-y-3"><h2 className="text-lg font-bold">استيراد قيود اليومية</h2><p className="text-sm">يُحفظ الاستيراد كمسودات فقط. كل صف بند، ونفس رقم التجميع يجمع بنود القيد. الأعمدة: القيد، التاريخ، البيان، المرجع، الحساب، مدين، دائن. التاريخ بصيغة YYYY-MM-DD والحساب برمزه، وليس اسمه.</p><p className="text-xs text-muted-foreground">تُقبل أيضًا: entry, date, description, reference, account, debit, credit. أول ورقة فقط؛ حتى 100 قيد و2000 بند و3 ميجابايت. حافظ على أكواد الحسابات كنص.</p>
 <input aria-label="ملف استيراد اليومية" type="file" accept=".xlsx,.xls,.csv" disabled={!permissions.has('journal.create')||reading||saved.isPending} onChange={e=>void read(e.target.files?.[0])}/>
 {reading&&<p>جارٍ قراءة الملف…</p>}{errors.length>0&&<div role="alert" className="text-destructive text-sm">{errors.map((e,i)=><p key={i}>{e}</p>)}</div>}
 {entries.length>0&&<><p>معاينة {entries.length} قيد — لم تُحفظ بعد</p>{entries.map((e,i)=><JournalDraftPreview key={i} entry={e}/>)}<Button disabled={errors.length>0||saved.isPending} onClick={()=>saved.mutate({data:{entries,request}})}>{saved.isPending?'جارٍ الحفظ…':'حفظ القيود كمسودات'}</Button></>}{ids.length>0&&<div className="flex flex-wrap gap-2">{links(ids)}</div>}
 </section>
 {permissions.has('journal.approve')&&permissions.has('journal.create')&&<section className="border-t pt-4 space-y-3"><h2 className="text-lg font-bold">الإقفال السنوي</h2><p className="text-sm">تصفير أرصدة إيرادات ومصروفات السنة وترحيل النتيجة إلى حساب حقوق الملكية الذي تختاره. لا يعدل القيود السابقة ولا يقفل السنة مرتين. عالج المسودات أولًا. هذا قيد إقفال، وليس قفلًا يمنع إضافة عمليات لاحقة.</p><div className="grid sm:grid-cols-2 gap-3"><label>السنة المالية<input aria-label="السنة المالية" type="number" min="2000" className="block w-full border p-2 bg-background" value={year} disabled={closed.isPending} onChange={e=>{setYear(e.target.value);setClosing(null);setClosedId('');}}/></label><label>حساب ترحيل نتيجة السنة<select aria-label="حساب ترحيل نتيجة السنة" className="block w-full border p-2 bg-background" value={account} disabled={closed.isPending} onChange={e=>{setAccount(e.target.value);setClosing(null);setClosedId('');}}><option value="">اختر حساب حقوق الملكية</option>{equity.map(a=><option value={a.id} key={a.id}>{a.code} {a.name}</option>)}</select></label></div><Button variant="outline" disabled={!account||prepared.isPending||closed.isPending} onClick={()=>{setClosing(null);prepared.mutate({data:{year:Number(year),account}});}}>معاينة قيد الإقفال</Button>
 {closing&&<><JournalDraftPreview entry={closing}/><label className="flex items-center gap-2"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>راجعت القيد وأوافق على ترحيل إقفال السنة</label><Button disabled={!confirmed||closed.isPending} onClick={()=>closed.mutate({data:{year:Number(year),account,preview:closing,request:closeRequest}})}>{closed.isPending?'جارٍ الاعتماد…':'اعتماد وترحيل الإقفال'}</Button></>}{closedId&&links([closedId])}</section>}
 </div>}
 </DocSheet></div>;
}
