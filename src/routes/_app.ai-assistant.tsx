import { createFileRoute, Link } from "@tanstack/react-router";
import { useState, useRef, useEffect } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Send, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { pageMeta } from "@/lib/route-meta";
import { askAssistant, proposeJournal } from "@/lib/ai-assistant.functions";
import { DocToolbar } from "@/components/document-sheet";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/_app/ai-assistant")({
  head: () => pageMeta("المساعد الذكي", "مساعد محاسبي لقراءة الصور واقتراح قيود يومية وحفظها كمسودات للمراجعة."),
  component: AssistantPage,
});

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { saveJournalDrafts } from "@/lib/journal-operations.functions";
import type { JournalDraft } from "@/lib/journal-operations";
import { JournalDraftPreview } from "@/components/journal-draft-preview";
import { useAuth } from "@/hooks/use-auth";
type Msg = { role: "user" | "assistant"; content: string; image?: string };

function AssistantPage() {
  const ask = useServerFn(askAssistant);
  const propose = useServerFn(proposeJournal), save = useServerFn(saveJournalDrafts);
  const qc = useQueryClient(); const { permissions } = useAuth();
  const [image, setImage] = useState<string | undefined>();
  const [proposal, setProposal] = useState<JournalDraft | null>(null);
  const [request, setRequest] = useState(""); const [savedId, setSavedId] = useState("");
  const proposalMutation = useMutation({ mutationFn: propose, onSuccess: r => {setProposal(r.entry);setRequest(crypto.randomUUID());setSavedId("");setMessages(prev=>[...prev,{role:"assistant",content:r.explanation}]);}, onError: ()=>toast.error("تعذر اقتراح القيد. راجع الطلب وحاول مجددًا دون إعادة الإرسال تلقائيًا.") });
  const saveMutation = useMutation({ mutationFn: save, onSuccess: async ids => {setSavedId(ids[0]??"");setProposal(null);await qc.invalidateQueries();toast.success("حُفظ القيد كمسودة للمراجعة");}, onError: e=>toast.error(e.message) });
  const attach = async (file: File | undefined) => {
    if (!file) return;
    if (!["image/png","image/jpeg","image/webp"].includes(file.type) || file.size > 3*1024*1024) {toast.error("أرسل صورة PNG أو JPEG أو WebP حتى 3 ميجابايت");return;}
    const reader = new FileReader(); reader.onload=()=>setImage(String(reader.result)); reader.onerror=()=>toast.error("تعذر قراءة الصورة");reader.readAsDataURL(file);
  };
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ behavior: "smooth" }); }, [messages, busy]);

  const send = async () => {
    const q = input.trim();
    if ((!q && !image) || busy || proposalMutation.isPending || saveMutation.isPending) return;
    if (messages.length >= 19) { toast.error("ابدأ محادثة جديدة لاستكمال الطلبات"); return; }
    const next = [...messages, { role: "user" as const, content: q || "اقرأ الصورة المرفقة", ...(image ? { image } : {}) }];
    setProposal(null); setSavedId("");
    setMessages(next);
    setInput("");
    setBusy(true);
    try {
      const r = await ask({ data: { messages: next } });
      setMessages([...next, { role: "assistant", content: r.text || "لم يصل رد." }]); setImage(undefined);
    } catch {
      toast.error("تعذر الحصول على رد من المساعد، حاول مرة أخرى.");
      setInput(q);
      setMessages(messages);
    } finally {
      setBusy(false);
    }
  };

  const samples = ["ما رصيد الصندوق الحالي؟", "كيف أسجل قيد صرف عهدة مؤقتة لموظف؟", "اشرح الفرق بين العهدة المؤقتة والمستديمة"];

  return (
    <div className="space-y-3">
      <DocToolbar title="المساعد الذكي" />
      <div className="rpt-sheet mx-auto max-w-[1000px] min-h-[60vh] bg-card border border-border flex flex-col">
        <div className="flex-1 p-4 space-y-3 overflow-y-auto">
          {messages.length === 0 && (
            <div className="text-center text-muted-foreground py-10 space-y-3">
              <Sparkles className="mx-auto h-8 w-8" />
              <p className="text-sm">اسألني أو أرسل صورة مستند. لعمل قيد، اذكر التاريخ والمبلغ والحسابات ثم اضغط اقتراح قيد مسودة. لا يُرحّل المساعد أي قيد.</p>
              <div className="flex flex-wrap justify-center gap-2">
                {samples.map((s) => (
                  <Button key={s} variant="outline" className="h-auto whitespace-normal text-xs" onClick={() => setInput(s)}>{s}</Button>
                ))}
              </div>
            </div>
          )}
          {messages.map((m, i) => (
            <div key={i} className={`flex ${m.role === "user" ? "justify-start" : "justify-end"}`}>
              <div className={`max-w-[85%] break-words whitespace-pre-wrap text-sm px-3 py-2 border ${m.role === "user" ? "bg-primary text-primary-foreground border-primary" : "bg-muted border-border"}`}>
                {m.image && <img src={m.image} alt="صورة المستند المرسلة" className="max-h-48 max-w-full object-contain mb-2" width={240} height={180} />}
                {m.content}
              </div>
            </div>
          ))}
          {busy && <div className="text-xs text-muted-foreground">المساعد يكتب…</div>}
          <div ref={end} />
        </div>
        <div className="px-3 pb-3 space-y-2">
          {permissions.has("journal.create") && messages.some(m=>m.role==="user") && <Button variant="outline" disabled={busy || proposalMutation.isPending || saveMutation.isPending || !!savedId} onClick={()=>{const message=[...messages].reverse().find(m=>m.role==="user");if(message)proposalMutation.mutate({data:{message}});}}>{proposalMutation.isPending?"جارٍ إعداد القيد…":"اقتراح قيد مسودة"}</Button>}
          {proposal && <><JournalDraftPreview entry={proposal}/><Button disabled={saveMutation.isPending} onClick={()=>saveMutation.mutate({data:{entries:[proposal],request}})}>حفظ القيد كمسودة</Button></>}
          {savedId && <Button asChild variant="outline"><Link to="/journal-entry/$id" params={{id:savedId}}>فتح المسودة للمراجعة</Link></Button>}
          {messages.length>0 && <Button variant="ghost" disabled={busy||proposalMutation.isPending||saveMutation.isPending} onClick={()=>{setMessages([]);setProposal(null);setSavedId("");setImage(undefined);}}>محادثة جديدة</Button>}
          <label className="block text-xs">إرفاق صورة مستند<input aria-label="إرفاق صورة مستند" type="file" accept="image/png,image/jpeg,image/webp" disabled={busy||proposalMutation.isPending||saveMutation.isPending} onChange={e=>void attach(e.target.files?.[0])}/></label>
          {image && <div className="flex items-center gap-2"><img src={image} alt="معاينة الصورة قبل الإرسال" width={120} height={90} className="object-contain max-h-24"/><Button variant="ghost" onClick={()=>setImage(undefined)}>إزالة الصورة</Button></div>}
          <p className="text-xs text-muted-foreground">الصور لهذه المحادثة فقط، ولا تُرفق تلقائيًا بالقيد المحفوظ.</p>
        </div>
        <form className="border-t border-border p-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); void send(); }}>
          <input aria-label="سؤالك للمساعد" className="min-w-0 flex-1 border border-input bg-background px-3 py-2 text-sm" placeholder="اكتب سؤالك…" value={input} onChange={(e) => setInput(e.target.value)} />
          <Button type="submit" disabled={busy || proposalMutation.isPending || saveMutation.isPending || (!input.trim() && !image)}>
            <Send className="h-4 w-4" /> إرسال
          </Button>
        </form>
      </div>
    </div>
  );
}
