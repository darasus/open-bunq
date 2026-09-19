import { BudgetsPage } from './routes/budgets'
import { ForecastPage } from './routes/forecast'
import { BriefsPage } from './routes/briefs'
import {
  createHashHistory,
  createRootRoute,
  createRoute,
  createRouter,
  redirect
} from '@tanstack/react-router'
import { AppShell } from './components/app-shell'
import { OverviewPage } from './routes/overview'
import { ChatPage } from './routes/chat'
import { PrivacyPage } from './routes/privacy'
import { SettingsPage } from './routes/settings'
import { CategoriesPage } from './routes/categories'

const rootRoute = createRootRoute({ component: AppShell })

/** Account scope lives in the URL so the sidebar and the overview agree on it. */
export type OverviewSearch = { account?: number; scope?: 'personal' | 'business' }

const overviewRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  validateSearch: (search: Record<string, unknown>): OverviewSearch => ({
    account: typeof search.account === 'number' ? search.account : undefined,
    scope: search.scope === 'personal' || search.scope === 'business' ? search.scope : undefined
  }),
  component: OverviewPage
})
const chatRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/chat',
  validateSearch: (search: Record<string, unknown>): { id?: string } => ({
    id: typeof search.id === 'string' ? search.id : undefined
  }),
  // Every thread is addressed by id, so the sidebar can highlight the open one.
  // Landing on /chat without one starts a fresh thread.
  beforeLoad: ({ search }) => {
    if (!search.id) {
      throw redirect({ to: '/chat', search: { id: crypto.randomUUID() }, replace: true })
    }
  },
  component: ChatPage
})
const privacyRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/privacy',
  component: PrivacyPage
})
const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/settings',
  component: SettingsPage
})

const categoriesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/categories',
  component: CategoriesPage
})
const briefsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/briefs',
  validateSearch: (search: Record<string, unknown>): OverviewSearch & { id?: number } => ({
    id:
      typeof search.id === 'number' && Number.isInteger(search.id) && search.id > 0
        ? search.id
        : undefined,
    account: typeof search.account === 'number' ? search.account : undefined,
    scope: search.scope === 'personal' || search.scope === 'business' ? search.scope : undefined
  }),
  component: BriefsPage
})
const forecastRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/forecast',
  validateSearch: (search: Record<string, unknown>): OverviewSearch => ({
    account: typeof search.account === 'number' ? search.account : undefined,
    scope: search.scope === 'personal' || search.scope === 'business' ? search.scope : undefined
  }),
  component: ForecastPage
})
const budgetsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/budgets',
  validateSearch: (search: Record<string, unknown>): OverviewSearch => ({
    account: typeof search.account === 'number' ? search.account : undefined,
    scope: search.scope === 'personal' || search.scope === 'business' ? search.scope : undefined
  }),
  component: BudgetsPage
})
const routeTree = rootRoute.addChildren([
  budgetsRoute,
  forecastRoute,
  briefsRoute,
  overviewRoute,
  chatRoute,
  privacyRoute,
  settingsRoute,
  categoriesRoute
])

// Hash history: the packaged app is served from file://, so path-based routing has nothing to resolve.
export const router = createRouter({ routeTree, history: createHashHistory() })

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}
