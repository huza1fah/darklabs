import { percentageChange } from "./period"
import type { Dashboard, Totals } from "./types"

type Input = {
  agency: string
  colour: string
  client: string
  start: string
  end: string
  previousStart: string
  previousEnd: string
  current: Dashboard
  previous: Totals
  completed: number
  open: number
  ready: boolean
}

const money = (n: number | null) =>
  n === null ? "Incomplete" : (n / 100).toLocaleString("en-GB", { style: "currency", currency: "GBP" })

// All PDF operators are fixed. Variable text is encoded as a WinAnsi hex
// string, so parentheses, backslashes and line breaks cannot inject operators.
function hex(value: string) {
  const windows = "€?‚ƒ„…†‡ˆ‰Š‹Œ?Ž??‘’“”•–—˜™š›œ?žŸ"
  const encoded = value.normalize("NFC").replace(/[^ -~\u00a0-\u00ff]/gu, (char) => {
    const index = windows.indexOf(char)
    return index < 0 ? "?" : String.fromCharCode(128 + index)
  })
  return Buffer.from(encoded, "latin1").toString("hex")
}

function documentBuffer(stream: string) {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /R 4 0 R /B 5 0 R >> >> /Contents 6 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
  ]
  let pdf = "%PDF-1.4\n"
  const offsets = ["0000000000 65535 f "]
  objects.forEach((obj, i) => {
    offsets.push(String(pdf.length).padStart(10, "0") + " 00000 n ")
    pdf += `${i + 1} 0 obj\n${obj}\nendobj\n`
  })
  const start = pdf.length
  pdf += `xref\n0 7\n${offsets.join("\n")}\ntrailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`
  return Buffer.from(pdf, "ascii")
}

export function performanceReport(input: Input) {
  const {
    agency,
    colour,
    client,
    start,
    end,
    previousStart,
    previousEnd,
    current,
    previous,
    completed,
    open,
  } = input
  const { totals: t, daily } = current
  const change = percentageChange(t.sales, previous.sales)
  const sales =
    change === null
      ? "No previous sales were recorded, so percentage growth is unavailable."
      : change === 0
        ? "Gross sales held steady against the previous period."
        : `Gross sales ${change > 0 ? "rose" : "fell"} ${Math.abs(change)}% against the previous period.`
  const orders = t.orders === 1 ? "order" : "orders"
  const summary = `${sales} ${t.orders.toLocaleString("en-GB")} ${orders} generated ${money(t.sales)} before refunds.`
  const work = `${completed} client-visible ${completed === 1 ? "task" : "tasks"} completed during the period. ${open} currently open.`
  const objective = [
    t.attention
      ? `Review the ${t.attention} ${t.attention === 1 ? "order" : "orders"} flagged for attention.`
      : "",
    t.profit === null ? "Resolve missing fees or costs before evaluating profit." : "",
    t.refunds > previous.refunds ? "Review the increase in refunds." : "",
    open ? "Prioritise the remaining client tasks." : "",
    "Check stock on best sellers and review listings with slower sales.",
  ]
    .filter(Boolean)
    .slice(0, 2)
    .join(" ")
  const period = `${start} to ${end} UTC`
  const comparison = `${previousStart} to ${previousEnd} UTC`
  const metrics = [
    ["Gross sales", money(t.sales), money(previous.sales)],
    ["Orders", t.orders.toLocaleString("en-GB"), previous.orders.toLocaleString("en-GB")],
    ["Average order", t.aov === null ? "-" : money(t.aov), previous.aov === null ? "-" : money(previous.aov)],
    ["Refunds", money(t.refunds), money(previous.refunds)],
    ["Fees", money(t.fees), money(previous.fees)],
    ["Reconciled profit", money(t.profit), money(previous.profit)],
  ]
  const note = `Profit uses recorded costs and fees. Expenses recorded on ${t.expensesRecorded.toLocaleString("en-GB")} of ${t.orders.toLocaleString("en-GB")} ${orders}.`
  const text = [
    agency,
    client,
    period,
    summary,
    `Compared with ${comparison}`,
    ...metrics.map(([label, current, prior]) => `${label}   ${current} (previously ${prior})`),
    note,
    "Work completed",
    work,
    "Next objectives",
    objective,
  ].join("\n")

  const accent = /^#[\da-f]{6}$/i.test(colour)
    ? [1, 3, 5].map((i) => (parseInt(colour.slice(i, i + 2), 16) / 255).toFixed(3)).join(" ")
    : "0.39 0.33 0.91"
  const ink = "0.09 0.12 0.21",
    muted = "0.31 0.36 0.45",
    faint = "0.95 0.96 0.98"
  const ops: string[] = []
  const rect = (x: number, y: number, w: number, h: number, c: string) =>
    ops.push(`${c} rg ${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`)
  const line = (x: number, y: number, value: string, size = 11, bold = false, c = ink) =>
    ops.push(`BT ${c} rg /${bold ? "B" : "R"} ${size} Tf ${x} ${y} Td <${hex(value)}> Tj ET`)
  const fit = (value: string, n: number) => (value.length > n ? value.slice(0, n - 3) + "..." : value)
  function paragraph(y: number, value: string) {
    let row = ""
    for (const word of value.split(" ")) {
      if (row.length + word.length > 84) {
        line(42, y, row, 11, false, muted)
        row = ""
        y -= 16
      }
      row += (row ? " " : "") + word
    }
    line(42, y, row, 11, false, muted)
  }
  rect(0, 834, 595, 8, accent)
  rect(42, 782, 8, 16, accent)
  line(60, 785, fit(agency, 33), 12, true)
  line(399, 785, "PERFORMANCE REVIEW", 10, true, muted)
  line(42, 744, fit(client, 26), 20, true)
  line(42, 718, period, 12, true)
  if (!input.ready) line(275, 718, "Partial data available. Check store sync.", 11, true, "0.62 0.29 0.05")
  paragraph(689, summary)
  line(42, 623, "Daily gross sales", 13, true)
  line(353, 623, `Peak day   ${money(Math.max(...daily.map((d) => d.sales)))}`, 10, false, muted)
  const max = Math.max(1, ...daily.map((d) => d.sales))
  daily.forEach((d, i) => {
    const width = 510 / daily.length
    rect(42 + i * width, 520, width - 3, Math.max(0, (78 * d.sales) / max), accent)
  })
  rect(42, 518, 510, 1, muted)
  line(42, 501, start, 9, false, muted)
  line(503, 501, end, 9, false, muted)
  line(42, 463, "Metric", 11, true)
  line(202, 463, "This period", 11, true)
  line(202, 447, period, 9, false, muted)
  line(369, 463, "Previous period", 11, true)
  line(369, 447, comparison, 9, false, muted)
  metrics.forEach(([label, a, b], i) => {
    const y = 416 - i * 27
    if (i % 2 === 0) rect(36, y - 8, 524, 26, faint)
    line(42, y, label)
    line(202, y, a, 11, true)
    line(369, y, b, 11, false, muted)
  })
  line(42, 249, note, 10, false, muted)
  line(42, 209, "Work completed", 13, true)
  paragraph(187, work)
  line(42, 144, "Next objectives", 13, true)
  paragraph(121, objective)
  rect(42, 62, 511, 1, accent)
  line(42, 41, "Client confidential", 9, true, muted)
  line(369, 41, "GBP    /    UTC                                   1 of 1", 9, false, muted)
  return { text, pdf: documentBuffer(ops.join("\n")) }
}
