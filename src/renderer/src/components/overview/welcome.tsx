import { Link } from '@tanstack/react-router'
import { ArrowRight, KeyRound, Landmark, ShieldCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'

export function Welcome(): React.JSX.Element {
  return (
    <div className="grid flex-1 place-items-center overflow-y-auto p-8">
      <section className="w-full max-w-md animate-fade-up">
        <Landmark className="mb-5 size-8 text-blue" strokeWidth={1.5} />
        <h2 className="display text-3xl font-semibold">Connect your bunq account</h2>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
          See your balances, track monthly spending and find upcoming bills in one place.
        </p>
        <div className="my-7 space-y-5 border-y py-6">
          <div className="flex gap-4">
            <KeyRound className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            <div>
              <h3 className="font-medium">Create an API key in bunq</h3>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                Profile → Security &amp; Preferences → Developers → API keys
              </p>
            </div>
          </div>
          <div className="flex gap-4">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-positive" />
            <div>
              <h3 className="font-medium">Connect in Settings</h3>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                Your key is protected by your operating system. Transactions are stored locally. You
                can also try Sandbox with test money.
              </p>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <Button asChild>
            <Link to="/settings" search={{ tab: 'connection' }}>
              Connect bunq <ArrowRight />
            </Link>
          </Button>
          <Button asChild variant="ghost" className="text-muted-foreground">
            <Link to="/privacy">How privacy works</Link>
          </Button>
        </div>
      </section>
    </div>
  )
}
