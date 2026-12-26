export interface DateRange {
  startDate: string;
  endDate: string;
}

export function formatIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Returns a date range ending `offsetDays` ago (default 2 days ago to account for GSC lag).
 */
export function getRecentDateRange(
  days: number,
  offsetDays = 2,
  now = new Date(),
): DateRange {
  const end = new Date(now);
  end.setUTCDate(end.getUTCDate() - offsetDays);
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - (days - 1));
  return {
    startDate: formatIsoDate(start),
    endDate: formatIsoDate(end),
  };
}

/**
 * Returns the immediately preceding date range of equal length.
 */
export function getPreviousDateRange(range: DateRange): DateRange {
  const start = new Date(`${range.startDate}T00:00:00Z`);
  const end = new Date(`${range.endDate}T00:00:00Z`);
  const spanDays =
    Math.round((end.getTime() - start.getTime()) / 86_400_000) + 1;

  const prevEnd = new Date(start);
  prevEnd.setUTCDate(prevEnd.getUTCDate() - 1);
  const prevStart = new Date(prevEnd);
  prevStart.setUTCDate(prevStart.getUTCDate() - (spanDays - 1));

  return {
    startDate: formatIsoDate(prevStart),
    endDate: formatIsoDate(prevEnd),
  };
}

export function formatNumber(n: number): string {
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 }).format(n);
}

export function formatPercent(ratio: number, digits = 1): string {
  return `${(ratio * 100).toFixed(digits)}%`;
}

export function formatDelta(current: number, previous: number): string {
  if (previous === 0) {
    return current === 0 ? "0%" : "+∞%";
  }
  const pct = ((current - previous) / previous) * 100;
  const sign = pct > 0 ? "+" : "";
  return `${sign}${pct.toFixed(1)}%`;
}

export function markdownTable(headers: string[], rows: string[][]): string {
  const escapeCell = (value: string) => value.replace(/\|/g, "\\|").replace(/\n/g, " ");
  const headerLine = `| ${headers.map(escapeCell).join(" | ")} |`;
  const sepLine = `| ${headers.map(() => "---").join(" | ")} |`;
  const bodyLines = rows.map((row) => `| ${row.map(escapeCell).join(" | ")} |`);
  return [headerLine, sepLine, ...bodyLines].join("\n");
}

export interface McpTextResult {
  [key: string]: unknown;
  content: Array<{ type: "text"; text: string }>;
  isError?: boolean;
}

export function toToolResponse(
  markdownSummary: string,
  data?: unknown,
  includeRaw = false,
): McpTextResult {
  const parts = [markdownSummary.trim()];
  if (includeRaw && data !== undefined) {
    parts.push("```json\n" + JSON.stringify(data, null, 2) + "\n```");
  }
  return {
    content: [{ type: "text", text: parts.join("\n\n") }],
  };
}

export function toToolError(error: unknown): McpTextResult {
  const message = error instanceof Error ? error.message : String(error);
  return {
    isError: true,
    content: [{ type: "text", text: `Error: ${message}` }],
  };
}
