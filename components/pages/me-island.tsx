import {
  DashboardShell,
  type DashboardShellProps,
} from "@/components/dashboard/dashboard-shell"
import { UsersPage } from "./users"
import type { WrappedSeason } from "@/lib/stats/types"
import { WrappedInvite } from "@/components/dashboard/wrapped"

export default function PageIsland({
  season,
  archivedOwner,
  ...props
}: Omit<DashboardShellProps, "children"> & {
  season: WrappedSeason | null
  archivedOwner: string | null
}) {
  return (
    <DashboardShell {...props}>
      <UsersPage own>
        <WrappedInvite season={season} archivedOwner={archivedOwner} />
      </UsersPage>
    </DashboardShell>
  )
}
