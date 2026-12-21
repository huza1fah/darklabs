import { createHash } from "node:crypto"
import { withAdmin, withUser } from "../db"
import { availability } from "../lib/availability"
import { assistant } from "./assistant"
import { dateKey, shiftDate } from "./period"

// The report covers the entire client. Defer it if even one store is disconnected.
const eligible = `
  from clients c join agencies a on a.id=c.agency_id
  join memberships m on m.agency_id=a.id and m.role='admin'
  where a.branding->'weeklyDrafts' = 'true'::jsonb
    and a.branding->'assistant' is distinct from 'false'::jsonb
    and (select bool_and(s.status='connected') from stores s
         where s.client_id=c.id and s.agency_id=a.id)`

const authorized = `${eligible}
    and a.id=$1 and c.id=$2 and m.user_id=current_setting('darklabs.user_id')
    and not exists (select 1 from reports r where r.agency_id=a.id and r.client_id=c.id
                    and r.period_start=$3::date and r.period_end=$4::date)`

/** Previous completed Monday–Sunday UTC. A retry can safely pick up failed clients. */
export async function generateWeeklyDrafts(now = new Date()) {
  if (availability().portalOnly) return { created: 0, skipped: 0, failed: 0 }
  const start = shiftDate(dateKey(now), -7 - ((now.getUTCDay() + 6) % 7))
  const end = shiftDate(start, 6)
  const { rows } = await withAdmin((tx) =>
    tx.query<{
      agency_id: string
      client_id: string
      user_id: string
    }>(`select a.id agency_id,c.id client_id,min(m.user_id) user_id
      ${eligible} group by a.id,c.id order by a.id,c.id`),
  )
  const result = { created: 0, skipped: 0, failed: 0 }
  for (const { agency_id: agencyId, client_id: clientId, user_id: userId } of rows) {
    try {
      const inserted = await withUser(userId, async (tx) => {
        const args = [agencyId, clientId, start, end]
        if (!(await tx.query(`select 1 ${authorized}`, args)).rowCount) return false
        const body = await assistant(tx, { agencyId, clientId, start, end }, "draft")
        // The primary key also guards overlapping worker runs and edited drafts.
        const id = "weekly-" + createHash("sha256").update(JSON.stringify(args)).digest("hex")
        const saved = await tx.query(
          `insert into reports (id,agency_id,client_id,title,period_start,period_end,body,published)
           select $5,a.id,c.id,'Weekly performance review',$3::date,$4::date,
                  concat_ws(chr(10)||chr(10),nullif(a.branding->>'reportTemplate',''),$6::text),false
           ${authorized}
           on conflict (id) do nothing`,
          [...args, id, body],
        )
        return saved.rowCount === 1
      })
      if (inserted) result.created++
      else result.skipped++
    } catch (error) {
      result.failed++
      console.error("Weekly draft failed", agencyId, clientId, error instanceof Error ? error.name : "Error")
    }
  }
  return result
}
