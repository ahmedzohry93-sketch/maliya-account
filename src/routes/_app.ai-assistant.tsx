import { createFileRoute } from "@tanstack/react-router";
import { useState, useRef, useEffect } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Send, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { pageMeta } from "@/lib/route-meta";
import { askAssistant } from "@/lib/ai-assistant.functions";
import { DocToolbar } from "@/components/document-sheet";

export const Route = createFileRoute("/_app/ai-assistant")({
  head: () => pageMeta("المساعد الذكي", "مساعد محاسبي ذكي يجيب عن أسئلتك حول القيود والتقارير وأرصدة الحسابات."),
  component: AssistantPage,
});

type Msg = { role: "user" | "assistant"; content: string };

function AssistantPage() {
  const ask = useServerFn(askAssistant);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ behavior: "smooth" }); }, [messages, busy]);

  const send = async () => {
    const q = input.trim();
    if (!q || busy) return;
    const next = [...messages, { role: "user" as const, content: q }];
    setMessages(next);
    setInput("");
    setBusy(true);
    try {
      const r = await ask({ data: { messages: next } });
      setMessages([...next, { role: "assistant", content: r.text || "لم يصل رد." }]);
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
      <div className="rpt-sheet mx-auto max-w-[1000px] bg-card border border-border flex flex-col" style={{ minHeight: "60vh" }}>
        <div className="flex-1 p-4 space-y-3 overflow-y-auto">
          {messages.length === 0 && (
            <div className="text-center text-muted-foreground py-10 space-y-3">
              <Sparkles className="mx-auto h-8 w-8" />
              <p className="text-sm">اسألني عن القيود، التقارير، أو أرصدة حساباتك.</p>
              <div className="flex flex-wrap justify-center gap-2">
                {samples.map((s) => (
                  <button key={s} className="btn-secondary text-xs px-3 py-1.5 border border-border" onClick={() => setInput(s)}>{s}</button>
                ))}
              </div>
            </div>
          )}
          {messages.map((m, i) => (
            <div key={i} className={`flex ${m.role === "user" ? "justify-start" : "justify-end"}`}>
              <div className={`max-w-[85%] whitespace-pre-wrap text-sm px-3 py-2 border ${m.role === "user" ? "bg-primary text-primary-foreground border-primary" : "bg-muted border-border"}`}>
                {m.content}
              </div>
            </div>
          ))}
          {busy && <div className="text-xs text-muted-foreground">المساعد يكتب…</div>}
          <div ref={end} />
        </div>
        <form className="border-t border-border p-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); void send(); }}>
          <input className="flex-1 border border-input bg-background px-3 py-2 text-sm" placeholder="اكتب سؤالك…" value={input} onChange={(e) => setInput(e.target.value)} />
          <button type="submit" disabled={busy || !input.trim()} className="btn-primary px-4 py-2 bg-primary text-primary-foreground disabled:opacity-50 flex items-center gap-1 text-sm">
            <Send className="h-4 w-4" /> إرسال
          </button>
        </form>
      </div>
    </div>
  );
}
