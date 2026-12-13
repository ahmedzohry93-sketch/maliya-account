import { describe, it, expect } from 'vitest';
import { draftErrors, parseJournalRows, journalDraftSchema, type JournalDraft } from '../lib/journal-operations';
const accounts=[{id:'root',code:'1',name:'الأصول',parent_id:null,is_active:true,type:'asset'},{id:'cash',code:'11',name:'الصندوق',parent_id:'root',is_active:true,type:'asset'},{id:'custody',code:'12',name:'العهدة',parent_id:'root',is_active:true,type:'asset'}];
const entry:JournalDraft={date:'2025-12-31',description:'صرف عهدة',reference:'',lines:[{code:'12',debit:100,credit:0},{code:'11',debit:0,credit:100}]};
describe('مسودات واستيراد اليومية',()=>{
 it('يقبل قيدًا متوازنًا على حسابات فرعية',()=>expect(draftErrors(entry,accounts)).toEqual([]));
 it('يرفض القيد غير المتوازن',()=>expect(draftErrors({...entry,lines:[entry.lines[0]!,{code:'11',debit:0,credit:90}]},accounts)).toContain('القيد غير متوازن أو قيمته صفر'));
 it('يرفض الحسابات الرئيسية',()=>expect(draftErrors({...entry,lines:[{code:'1',debit:100,credit:0},entry.lines[1]!]},accounts)).toContain('الحساب 1 غير صالح للترحيل'));
 it('يرفض الحساب الأب ذي أبناء',()=>expect(draftErrors(entry,[...accounts,{id:'child',code:'111',name:'فرعي',parent_id:'cash',is_active:true,type:'asset'}])).toContain('الحساب 11 غير صالح للترحيل'));
 it('يرفض الحساب غير النشط',()=>expect(draftErrors(entry,accounts.map(a=>({...a,is_active:false})))).toContain('الحساب 11 غير صالح للترحيل'));
 it('يرفض المدين والدائن في نفس البند',()=>expect(draftErrors({...entry,lines:[{code:'11',debit:100,credit:100},{code:'12',debit:0,credit:0}]},accounts)).toContain('البند 11 يجب أن يكون مدينًا أو دائنًا فقط'));
 it('يرفض المبالغ بأكثر من منزلتين',()=>expect(draftErrors({...entry,lines:[{code:'12',debit:1.001,credit:0},{code:'11',debit:0,credit:1.001}]},accounts)).toContain('المبالغ بحد أقصى منزلتان عشريتان'));
 it('يتحقق من التاريخ الفعلي',()=>expect(journalDraftSchema.safeParse({...entry,date:'2025-02-30'}).success).toBe(false));
 it('يجمع بنود الملف العربي إلى قيد واحد',()=>{const r=parseJournalRows([{'القيد':'A','التاريخ':'2025-12-31','البيان':'صرف عهدة','الحساب':'12','مدين':100,'دائن':0},{'القيد':'A','التاريخ':'2025-12-31','البيان':'صرف عهدة','الحساب':'11','مدين':0,'دائن':100}],accounts);expect(r.errors).toEqual([]);expect(r.entries).toEqual([entry]);});
 it('يرفض اختلاف التاريخ بين بنود القيد',()=>{const r=parseJournalRows([{entry:'A',date:'2025-12-31',description:'قيد',account:'12',debit:100},{entry:'A',date:'2025-12-30',description:'قيد',account:'11',credit:100}],accounts);expect(r.errors.some(e=>e.includes('غير موحد'))).toBe(true);});
 it('يرفض الملف الفارغ',()=>expect(parseJournalRows([],accounts).errors).toContain('الملف لا يحتوي قيودًا'));
});
