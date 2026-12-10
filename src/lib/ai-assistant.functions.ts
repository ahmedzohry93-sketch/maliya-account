import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

type Msg = { role: "user" | "assistant"; content: string };

export const askAssistant = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { messages: Msg[] }) => ({
    messages: (input.messages ?? []).slice(-20).map((m) => ({
      role: m.role === "assistant" ? ("assistant" as const) : ("user" as const),
      content: String(m.content ?? "").slice(0, 4000),
    })),
  }))
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const [accountsResult, linesResult] = await Promise.all([
      supabase.from("accounts").select("id, code, name, type"),
      supabase
        .from("journal_lines")
        .select("account_id, debit, credit, journal_entries!inner(status)")
        .eq("journal_entries.status", "posted"),
    ]);
    if (accountsResult.error || linesResult.error) throw new Error("تعذر قراءة أرصدة الحسابات");
    const accounts = accountsResult.data;
    const lines = linesResult.data;
    const bal = new Map<string, number>();
    (lines ?? []).forEach((l: any) => bal.set(l.account_id, (bal.get(l.account_id) ?? 0) + Number(l.debit) - Number(l.credit)));
    const summary = (accounts ?? [])
      .map((a) => `${a.code} ${a.name} (${a.type}): ${(bal.get(a.id) ?? 0).toFixed(2)}`)
      .join("\n");

    const { streamResponse } = await import("@lovable.dev/ai-gateway");
    const stream = await streamResponse({
      model: "openai/gpt-6.1-sol",
      instructions:
        "أنت مساعد محاسبي داخل نظام محاسبة عربي. أجب بالعربية بإيجاز ووضوح. ساعد في القيود المحاسبية، تفسير التقارير، والمعايير المحاسبية. استخدم بيانات الأرصدة المرفقة (مدين موجب، دائن سالب) عند السؤال عن أرقام الشركة، ولا تخترع أرقامًا.\n\nأرصدة الحسابات المرحّلة:\n" +
        (summary || "لا توجد أرصدة"),
      input: data.messages.map((m) => ({ role: m.role, content: m.content })),
    });
    let text = "";
    for await (const ev of stream) {
      if (ev.type === "response.output_text.delta") text += ev.delta;
    }
    return { text };
  });
