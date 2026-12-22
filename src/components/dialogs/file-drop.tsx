"use client"
import { useState } from "react"
import { FileSpreadsheet } from "lucide-react"
import { cn } from "@/lib/utils"

const most = 30_000

/** Reads a chosen CSV as text. A file in another encoding would garble names, so it is refused instead. */
export async function readCsv(file: File) {
  if (file.size > most) throw new Error("That file is over 30 KB. Split it and import each part.")
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer())
  } catch {
    throw new Error("That file couldn’t be read. Save it as a CSV in UTF-8 and choose it again.")
  }
}

export function FileDrop({
  file,
  onFile,
  disabled = false,
  hint,
}: {
  file: File | null
  onFile: (file: File) => void
  disabled?: boolean
  hint: string
}) {
  const [over, setOver] = useState(false)
  return (
    <label
      className={cn(
        "flex cursor-pointer items-center gap-3.5 rounded-[18px] border-[1.5px] border-dashed border-line-2 p-4 transition-colors hover:bg-well has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-(--brand-text)",
        over && "border-(--brand-text) bg-brand-soft",
        disabled && "pointer-events-none",
      )}
      onDragOver={(e) => {
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault()
        setOver(false)
        if (!disabled && e.dataTransfer.files[0]) onFile(e.dataTransfer.files[0])
      }}
    >
      <input
        type="file"
        accept=".csv,text/csv"
        className="sr-only"
        disabled={disabled}
        onChange={(e) => {
          if (e.target.files?.[0]) onFile(e.target.files[0])
          // The same file can be chosen again once it has been corrected.
          e.target.value = ""
        }}
      />
      <span
        className={cn(
          "grid size-10 shrink-0 place-items-center rounded-[12px]",
          file ? "bg-brand-soft text-brand-deep" : "bg-well-2 text-ink-2",
          disabled && "opacity-50",
        )}
      >
        <FileSpreadsheet size={19} strokeWidth={1.8} />
      </span>
      <span className="min-w-0 flex-1">
        <span className={cn("block truncate text-sm font-medium", disabled && "text-ink-3")}>
          {file ? file.name : "Choose a CSV file, or drop it here"}
        </span>
        <span className="block text-xs text-ink-2">{file ? "Choose another file to replace it" : hint}</span>
      </span>
    </label>
  )
}
