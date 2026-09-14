import { useQuery } from '@tanstack/react-query'
import { AiSettingsCard } from '@/components/ai-settings-card'
import { ConnectBunqCard } from '@/components/connect-bunq-card'
import { WipeEverythingButton } from '@/components/danger-zone'
import { UpdatesSection } from '@/components/updates-card'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'

export function SettingsPage(): React.JSX.Element {
  const info = useQuery({ queryKey: ['app-info'], queryFn: () => window.openbunq.app.getInfo() })

  return (
    <Tabs defaultValue="connection" className="max-w-2xl">
      <TabsList>
        <TabsTrigger value="connection">Connection</TabsTrigger>
        <TabsTrigger value="ai">AI</TabsTrigger>
        <TabsTrigger value="app">App</TabsTrigger>
      </TabsList>
      <TabsContent value="connection" className="mt-5">
        <ConnectBunqCard />
      </TabsContent>
      <TabsContent value="ai" className="mt-5">
        <AiSettingsCard />
      </TabsContent>
      <TabsContent value="app" className="mt-5 space-y-4">
        <Card>
          <CardHeader>
            <CardTitle>Storage</CardTitle>
            <CardDescription>
              All data is stored in a single SQLite file on this computer. Delete the file to remove
              everything.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <code className="block select-text rounded-lg border border-border/60 bg-muted/40 px-3 py-2 font-mono text-[11px] text-muted-foreground">
              {info.data?.dbPath ?? '…'}
            </code>
            <Button variant="outline" size="sm" onClick={() => window.openbunq.app.openDataDir()}>
              Reveal data folder
            </Button>
          </CardContent>
        </Card>
        <UpdatesSection version={info.data?.version ?? ''} />
        <Card className="border-destructive/30">
          <CardHeader>
            <CardTitle className="text-destructive">Danger zone</CardTitle>
            <CardDescription>This cannot be undone from inside the app.</CardDescription>
          </CardHeader>
          <CardContent>
            <WipeEverythingButton />
          </CardContent>
        </Card>
      </TabsContent>
    </Tabs>
  )
}
