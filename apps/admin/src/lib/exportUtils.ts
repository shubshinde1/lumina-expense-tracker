function sanitizeSpreadsheetCell(value: unknown): string {
  const str = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

function escapeXml(unsafe: string): string {
  return unsafe.replace(/[<>&'"]/g, (c) => {
    switch (c) {
      case "<": return "&lt;";
      case ">": return "&gt;";
      case "&": return "&amp;";
      case "'": return "&apos;";
      case '"': return "&quot;";
      default: return c;
    }
  });
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.style.visibility = "hidden";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportAdminTransactionsCSV(
  list: any[],
  options: { includeUser?: boolean; filenamePrefix?: string } = {}
) {
  const includeUser = options.includeUser !== false;
  const headers = [
    ...(includeUser ? ["User Name", "User Email"] : []),
    "Category",
    "Type",
    "Description",
    "Date",
    "Amount",
    "Payment Mode",
    "Location",
  ];

  const rows = list.map((t) => [
    ...(includeUser
      ? [
          sanitizeSpreadsheetCell(t.user?.name || "Deleted User"),
          sanitizeSpreadsheetCell(t.user?.email || "N/A"),
        ]
      : []),
    sanitizeSpreadsheetCell(t.category?.name || "Other"),
    sanitizeSpreadsheetCell(t.type),
    sanitizeSpreadsheetCell(t.description || ""),
    sanitizeSpreadsheetCell(new Date(t.date).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })),
    t.amount,
    sanitizeSpreadsheetCell(t.paymentMode || "UPI"),
    sanitizeSpreadsheetCell(t.location?.address || ""),
  ]);

  const csvContent = [headers, ...rows]
    .map((e) => e.map((val) => `"${String(val).replace(/"/g, '""')}"`).join(","))
    .join("\n");

  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  triggerDownload(blob, `${options.filenamePrefix || "transactions_export"}_${new Date().toISOString().slice(0, 10)}.csv`);
}

export function exportAdminTransactionsExcel(
  list: any[],
  options: { includeUser?: boolean; sheetName?: string; filenamePrefix?: string } = {}
) {
  const includeUser = options.includeUser !== false;
  const rowsXML = list
    .map(
      (t) => `
      <Row>
        ${
          includeUser
            ? `<Cell><Data ss:Type="String">${escapeXml(sanitizeSpreadsheetCell(t.user?.name || "Deleted User"))}</Data></Cell>
        <Cell><Data ss:Type="String">${escapeXml(sanitizeSpreadsheetCell(t.user?.email || "N/A"))}</Data></Cell>`
            : ""
        }
        <Cell><Data ss:Type="String">${escapeXml(sanitizeSpreadsheetCell(t.category?.name || "Other"))}</Data></Cell>
        <Cell><Data ss:Type="String">${escapeXml(sanitizeSpreadsheetCell(t.type))}</Data></Cell>
        <Cell><Data ss:Type="String">${escapeXml(sanitizeSpreadsheetCell(t.description || ""))}</Data></Cell>
        <Cell><Data ss:Type="String">${escapeXml(new Date(t.date).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" }))}</Data></Cell>
        <Cell><Data ss:Type="Number">${Number(t.amount) || 0}</Data></Cell>
        <Cell><Data ss:Type="String">${escapeXml(sanitizeSpreadsheetCell(t.paymentMode || "UPI"))}</Data></Cell>
        <Cell><Data ss:Type="String">${escapeXml(sanitizeSpreadsheetCell(t.location?.address || ""))}</Data></Cell>
      </Row>`
    )
    .join("");

  const xmlTemplate = `<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
          xmlns:o="urn:schemas-microsoft-com:office:office"
          xmlns:x="urn:schemas-microsoft-com:office:excel"
          xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"
          xmlns:html="http://www.w3.org/TR/REC-html40">
  <Worksheet ss:Name="${escapeXml(options.sheetName || "Transactions")}">
    <Table>
      <Row>
        ${
          includeUser
            ? `<Cell><Data ss:Type="String">User Name</Data></Cell>
        <Cell><Data ss:Type="String">User Email</Data></Cell>`
            : ""
        }
        <Cell><Data ss:Type="String">Category</Data></Cell>
        <Cell><Data ss:Type="String">Type</Data></Cell>
        <Cell><Data ss:Type="String">Description</Data></Cell>
        <Cell><Data ss:Type="String">Date</Data></Cell>
        <Cell><Data ss:Type="String">Amount</Data></Cell>
        <Cell><Data ss:Type="String">Payment Mode</Data></Cell>
        <Cell><Data ss:Type="String">Location</Data></Cell>
      </Row>
      ${rowsXML}
    </Table>
  </Worksheet>
</Workbook>`;

  const blob = new Blob([xmlTemplate], { type: "application/vnd.ms-excel;charset=utf-8;" });
  triggerDownload(blob, `${options.filenamePrefix || "transactions_export"}_${new Date().toISOString().slice(0, 10)}.xls`);
}
