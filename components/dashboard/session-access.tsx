import { T } from "@/lib/i18n/provider"
import { clearBrowserTasks } from "@/lib/tasks/client"
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type MouseEvent,
} from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import {
  autoLoginWithTelegram,
  loginInTelegram,
  suppressTelegramLogin,
} from "@/lib/auth/telegram-browser"
import type { BrowserSession } from "@/lib/auth/types"
import { sessionRequest, clearCooldowns } from "@/lib/http-client"
import { buttonVariants } from "@/components/controls"
import { cn } from "@/lib/utils"
import { toast } from "@/components/controls/toast"
import { UserIcon } from "@phosphor-icons/react"
import { queryKeys } from "@/lib/stats/query-keys"

const SessionContext = createContext<
  BrowserSession & {
    ready: boolean
    logout: () => Promise<void>
  }
>({
  user: null,
  admin: false,
  loginAvailable: false,
  ready: false,
  logout: async () => {},
})
export const useSession = () => useContext(SessionContext)
export function SessionProvider({ children }: { children: ReactNode }) {
  const client = useQueryClient()
  const session = useQuery<BrowserSession>({
    queryKey: queryKeys.session(),
    queryFn: sessionRequest,
    retry: false,
    // Pages render with the session the server verified. One check after
    // hydration catches a login or logout that happened in the meantime.
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  })
  const data = session.isError ? undefined : session.data
  const checkedLaunch = useRef(false)
  useEffect(() => {
    if (checkedLaunch.current || !session.isFetchedAfterMount || !data) return
    checkedLaunch.current = true
    void autoLoginWithTelegram(data)
  }, [data, session.isFetchedAfterMount])
  const identity = `${data?.user?.id ?? ""}:${data?.admin ?? false}`
  const [cacheIdentity, setCacheIdentity] = useState<string | null>(null)
  useEffect(() => {
    // The first session check establishes ownership of the initial cache.
    // Requests already sent with this browser's cookies need no restart.
    if (cacheIdentity === null) {
      if (!session.isPending) setCacheIdentity(identity)
      return
    }
    if (cacheIdentity !== identity) {
      clearBrowserTasks()
      clearCooldowns()
      // Removal cancels in-flight queries too. Keep the workspace unmounted
      // until the old cache is gone so new requests cannot be removed with it.
      client.removeQueries({
        predicate: (query) => query.queryKey[0] !== "session",
      })
      setCacheIdentity(identity)
    }
  }, [identity, cacheIdentity, client, session.isPending])
  useEffect(() => {
    const refresh = () => {
      void client.invalidateQueries({ queryKey: queryKeys.session() })
    }
    // Pages restored from the back/forward cache may predate a login change.
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) refresh()
    }
    const channel =
      typeof BroadcastChannel !== "undefined"
        ? new BroadcastChannel("tt-stats-session")
        : null
    if (channel) channel.onmessage = refresh
    window.addEventListener("pageshow", restored)
    return () => {
      channel?.close()
      window.removeEventListener("pageshow", restored)
    }
  }, [client])
  async function logout() {
    try {
      await clearBrowserTasks()
      const response = await fetch("/api/session", { method: "DELETE" })
      if (!response.ok) throw new Error()
      suppressTelegramLogin()
      await client.cancelQueries()
      client.clear()
      clearBrowserTasks()
      clearCooldowns()
      const channel =
        typeof BroadcastChannel !== "undefined"
          ? new BroadcastChannel("tt-stats-session")
          : null
      channel?.postMessage("changed")
      channel?.close()
      window.location.assign("/dashboard/me")
    } catch {
      toast.error("Could not log out. Try again.")
    }
  }
  return (
    <SessionContext.Provider
      value={{
        user: data?.user ?? null,
        admin: data?.admin ?? false,
        loginAvailable: data?.loginAvailable ?? false,
        ready: !session.isPending,
        logout,
      }}
    >
      <T>
        {cacheIdentity === null || cacheIdentity === identity ? (
          children
        ) : (
          <p role="status">
            <T>{"Updating your session…"}</T>
          </p>
        )}
      </T>
    </SessionContext.Provider>
  )
}
export function onTelegramLogin(event: MouseEvent<HTMLAnchorElement>) {
  if (
    event.button ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  )
    return
  const login = loginInTelegram()
  if (!login) return
  event.preventDefault()
  const href = event.currentTarget.href
  void login
    .then((result) => {
      if (result === "unsupported") window.location.assign(href)
    })
    .catch(() => {
      toast.error(
        "Telegram login is temporarily unavailable. Please try again later."
      )
    })
}
export function TelegramLoginButton({
  compact = false,
}: {
  compact?: boolean
}) {
  const { user } = useSession()
  return (
    <a
      onClick={user ? undefined : onTelegramLogin}
      href={user ? "/dashboard/me" : "/api/auth/telegram/start"}
      className={cn(
        buttonVariants(),
        "telegram-login",
        compact && "telegram-login-compact"
      )}
    >
      <UserIcon aria-hidden="true" data-icon="inline-start" />
      <T>{user ? "My profile" : "Log in with Telegram"}</T>
    </a>
  )
}
