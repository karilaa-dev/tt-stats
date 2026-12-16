import { useState } from "react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import {
  SessionProvider,
  useSession,
} from "@/components/dashboard/session-access"
import { WrappedDialog } from "@/components/dashboard/wrapped"
import type { Principal } from "@/lib/auth/types"
import { LocaleProvider } from "@/lib/i18n/provider"
import type { Locale } from "@/lib/i18n/locale"
import { queryKeys } from "@/lib/stats/query-keys"
import type { WrappedSeason } from "@/lib/stats/types"

interface Props {
  principal: Principal
  locale: Locale
  season: WrappedSeason | null
  login: string | null
}

export default function WrappedIsland({
  principal,
  locale,
  season,
  login,
}: Props) {
  const [client] = useState(() => {
    const client = new QueryClient({
      defaultOptions: {
        queries: { retry: false, refetchOnWindowFocus: false },
      },
    })
    client.setQueryData(queryKeys.session(), principal)
    return client
  })
  return (
    <LocaleProvider initialLocale={locale}>
      <QueryClientProvider client={client}>
        <SessionProvider>
          <SharedWrapped season={season} login={login} />
        </SessionProvider>
      </QueryClientProvider>
    </LocaleProvider>
  )
}

function SharedWrapped({ season, login }: Pick<Props, "season" | "login">) {
  const { user } = useSession()
  return (
    <WrappedDialog
      season={season}
      user={user}
      login={login}
      onClose={() => window.location.replace("/dashboard/me")}
    />
  )
}
