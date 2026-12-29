import { Category } from "../models/Category";
import { PaymentMode } from "../models/PaymentMode";
import { parseSmsRules } from "../utils/smsRules";
import { env } from "../config/env";
import { isValidObjectId } from "../utils/validators";
import { logger } from "../utils/logger";

export interface ParsedTransactionResult {
  type: "income" | "expense";
  amount: number;
  description: string;
  category: string;
  subcategory: string | null;
  paymentMode: string;
  subPaymentMode?: string | null;
  parserUsed: string;
  geminiError?: string | null;
}

export const parseTransactionText = async (
  text: string,
  userId: any
): Promise<ParsedTransactionResult> => {
  let geminiError: string | null = null;
  const categories = await Category.find({
    $or: [{ user: userId }, { isGlobal: true }],
    deleted: { $ne: true },
  });
  const paymentModes = await PaymentMode.find({
    $or: [{ user: userId }, { isGlobal: true }],
    deleted: { $ne: true },
  });

  if (env.geminiApiKey) {
    try {
      const categoriesPromptList = categories.map((c) => ({
        _id: c._id.toString(),
        name: c.name,
        type: c.type,
        subcategories: c.subcategories.map((s: any) => ({
          _id: s._id.toString(),
          name: s.name,
        })),
      }));

      const paymentModesPromptList = paymentModes.map((m) => ({
        name: m.name,
        subPaymentModes: m.subPaymentModes
          .filter((s: any) => !m.isGlobal || s.user?.toString() === userId.toString())
          .map((s: any) => s.name),
      }));

      const prompt = `You are an expert financial transaction parser. Parse the following input text (natural speech transcription or bank/UPI SMS) into a structured JSON transaction object.

CRITICAL: If the user states a mathematical addition (e.g., "1200 + 120" or "1200 rupees plus 120 rupees"), evaluate it and set "amount" to the final sum.

DIRECTION RULES:
- The verb next to the amount decides type. Use the earliest real transaction phrase.
- "debited", "paid to", "sent to", "withdrawn", "spent", "purchase of", and "received by <merchant>" are expense.
- "credited to your account", "received from", "deposited", "salary", and "transferred to your account" are income.
- "transferred to <name or VPA>" is an expense.
- A later disclaimer such as "will be credited back", or the word "cashback" inside a debit SMS, is NOT income.
- Ignore available balance, Avl Bal, and Bal figures.

Available categories:
${JSON.stringify(categoriesPromptList)}

Available payment modes:
${JSON.stringify(paymentModesPromptList)}

Respond ONLY with valid JSON:
{
  "type": "income" | "expense",
  "amount": number,
  "description": "Short description",
  "category": "Matching category _id from the list above",
  "subcategory": "Matching subcategory _id from that category, or null",
  "paymentMode": "Matching payment mode name, default 'UPI'",
  "subPaymentMode": "Matching sub-payment mode name, or null"
}

Text to parse:
${JSON.stringify(text.slice(0, 1000))}`;

      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${env.geminiApiKey}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { responseMimeType: "application/json" },
          }),
        }
      );

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`Gemini API status ${response.status}: ${errorText.slice(0, 300)}`);
      }

      const result: any = await response.json();
      const parsedText = result.candidates?.[0]?.content?.parts?.[0]?.text;

      if (parsedText) {
        const raw = JSON.parse(parsedText.trim());
        const validType = raw?.type === "income" ? "income" : "expense";
        const validAmount = Number.isFinite(Number(raw?.amount)) && Number(raw?.amount) > 0 ? Number(raw.amount) : 0;

        // Validate category/subcategory IDs returned by LLM actually belong to available list
        let matchedCat = categories.find((c) => c._id.toString() === String(raw?.category || ""));
        if (!matchedCat) {
          matchedCat = categories.find((c) => c.type === validType) || categories[0];
        }

        let validSubId: string | null = null;
        if (matchedCat && isValidObjectId(raw?.subcategory)) {
          const exists = matchedCat.subcategories.some((s: any) => s._id.toString() === raw.subcategory);
          if (exists) validSubId = raw.subcategory;
        }

        return {
          type: validType,
          amount: validAmount,
          description: typeof raw?.description === "string" ? raw.description.trim().slice(0, 120) : "",
          category: matchedCat ? matchedCat._id.toString() : "",
          subcategory: validSubId,
          paymentMode: typeof raw?.paymentMode === "string" && raw.paymentMode.trim() ? raw.paymentMode.trim() : "UPI",
          subPaymentMode:
            typeof raw?.subPaymentMode === "string" && raw.subPaymentMode.trim()
              ? raw.subPaymentMode.trim()
              : null,
          parserUsed: "Gemini 2.5 Flash API",
        };
      }
    } catch (err: any) {
      geminiError = err?.message || "Unknown Gemini API error";
      logger.warn("gemini_parse_fallback", { reason: geminiError });
    }
  }

  // Offline / fallback rule-based parser
  const rules = parseSmsRules(text);
  const lowerText = text.toLowerCase();
  let matchedCategory = categories.find((c) => c.type === rules.type) || categories[0];
  let matchedSubcategory: string | null = null;
  let foundMatch = false;

  for (const cat of categories) {
    if (cat.subcategories?.length) {
      for (const sub of cat.subcategories) {
        if (lowerText.includes(sub.name.toLowerCase())) {
          matchedCategory = cat;
          matchedSubcategory = sub._id.toString();
          foundMatch = true;
          break;
        }
      }
    }
    if (foundMatch) break;
  }

  if (!foundMatch && rules.categoryName) {
    const named = categories.find((c) => c.name.toLowerCase() === rules.categoryName.toLowerCase());
    if (named) matchedCategory = named;
  }

  let description = rules.merchant || text.trim();
  if (!rules.merchant && text.length > 40) {
    description = text.slice(0, 37) + "...";
  }

  return {
    type: rules.type,
    amount: rules.amount,
    description,
    category: matchedCategory ? matchedCategory._id.toString() : "",
    subcategory: matchedSubcategory,
    paymentMode: rules.paymentMode,
    subPaymentMode: rules.subPaymentMode || null,
    parserUsed: "Local Rule-Based Parser",
    geminiError,
  };
};
