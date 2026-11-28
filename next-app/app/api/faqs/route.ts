import { json } from "@/lib/http";
import { faqStore } from "@/lib/commerce/store-extensions";

export const dynamic = "force-dynamic";

export async function GET() {
  const faqs = (await faqStore.visible())
    .filter((faq) => {
      const question = String(faq.question || "").toLowerCase();
      const answer = String(faq.answer || "").toLowerCase();
      return question && answer && !question.includes("auditq") && !answer.includes("temp");
    })
    .sort((a, b) => Number(a.sort || 0) - Number(b.sort || 0));
  return json({ faqs });
}
