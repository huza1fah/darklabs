import { Fragment, type ReactNode } from "react"
import { date, spokenDates } from "@/lib/format"
import { cn } from "@/lib/utils"

const amounts = /([+−-]?£[\d,]+(?:\.\d+)?[km]?|\d+(?:\.\d+)?%)/g

/** Amounts carry the meaning in these texts, so they are the only words set heavier. */
function inline(text: string): ReactNode {
  return spokenDates(text)
    .split(amounts)
    .map((part, i) =>
      i % 2 ? (
        <b key={i} className="font-semibold">
          {part}
        </b>
      ) : (
        <Fragment key={i}>{part}</Fragment>
      ),
    )
}

const heading = /^(.+) · (\d{4}-\d{2}-\d{2} to \d{4}-\d{2}-\d{2}) UTC$/
const synced = /^(.+) · (\d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC)$/

function Line({ text }: { text: string }) {
  const title = heading.exec(text)
  if (title)
    return (
      <>
        {title[1]}, {spokenDates(title[2])}
      </>
    )
  const sync = synced.exec(text)
  if (sync)
    return (
      <>
        {sync[1]} synced {spokenDates(sync[2])}
      </>
    )
  return inline(text)
}

/**
 * Sets a report or an answer. Reports are stored as plain text and shown word for word. Only the dates are
 * put into a readable form, and the downloaded file keeps them as written.
 */
export function Prose({ text, className }: { text: string; className?: string }) {
  const blocks = text.trim().split(/\n{2,}/)
  return (
    <div className={cn("prose", className)}>
      {blocks.map((block, i) => {
        const lines = block.split("\n").filter((l) => l.trim())
        if (lines.length > 1 && lines.every((l) => /^[-•] /.test(l)))
          return (
            <ul key={i}>
              {lines.map((l, j) => (
                <li key={j}>{inline(l.slice(2))}</li>
              ))}
            </ul>
          )
        // A task list from the assistant: "Client · Task · Person · Due 2026-01-01".
        if (lines.length > 1 && lines.slice(1).every((l) => / · (Due \d{4}|No due date)/.test(l)))
          return (
            <Fragment key={i}>
              <p>{lines[0]}</p>
              <ul className="prose-rows">
                {lines.slice(1).map((l, j) => {
                  const parts = l.split(" · ")
                  const when = parts.at(-1)!.replace(/\d{4}-\d{2}-\d{2}/, (d) => date(d))
                  return (
                    <li key={j}>
                      <span>
                        <b>{parts[1]}</b>
                        <small>
                          {[parts[0], parts.length > 3 ? parts[2] : ""].filter(Boolean).join(", ")}
                        </small>
                      </span>
                      <small>{when}</small>
                    </li>
                  )
                })}
              </ul>
            </Fragment>
          )
        const quiet = lines.some((l) => synced.test(l)) || heading.test(lines[0])
        return (
          <p key={i} className={quiet ? "prose-quiet" : undefined}>
            {lines.map((l, j) => (
              <Fragment key={j}>
                {j > 0 && <br />}
                <Line text={l} />
              </Fragment>
            ))}
          </p>
        )
      })}
    </div>
  )
}
