export function getShortSmsSummary(body: string): string {
  if (!body) return "New transaction SMS detected";
  const lower = body.toLowerCase();

  let amount = "";
  const amtMatch = body.match(/(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)/i);
  if (amtMatch) amount = `₹${amtMatch[1]}`;

  let merchant = "";
  const merchantMatch = body.match(
    /(?:at|to|from|info)\s+([A-Za-z0-9@._ -]+?)(?=\s+via|\s+on|\s+ref|\s+txn|\s+avl|[.]|$)/i
  );
  if (merchantMatch) merchant = merchantMatch[1].trim();

  const isDebit =
    lower.includes("debited") ||
    lower.includes("spent") ||
    lower.includes("paid") ||
    lower.includes("sent") ||
    lower.includes("charged") ||
    lower.includes("withdrawn");

  if (amount) {
    return `${isDebit ? "Spent" : "Received"} ${amount}${merchant ? ` at ${merchant}` : ""}`;
  }
  return "New transaction SMS detected";
}
