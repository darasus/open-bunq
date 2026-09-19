import { generateObject } from 'ai'
import { desc, eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import { CATEGORIES, CATEGORY_IDS, type CategoryId } from '../shared/categories'
import { getDb } from './db'
import { categoryRule, counterparty } from './db/schema'
import { matchesCategoryRule } from './category-rules'
import { modelConfig, selectedModel, getProviderKey } from './ai/models'
import { getSetting } from './settings'

/**
 * Categorisation happens in three layers, cheapest first:
 *   1. keyword rules (instant, offline, Dutch-market aware)
 *   2. the model, in batches of counterparty *names only*, for whatever the rules missed
 *   3. the user, whose choice always wins and is never overwritten
 */

const RULES: [CategoryId, string[]][] = [
  [
    'groceries',
    [
      'albert heijn',
      'ah to go',
      'ah ',
      'jumbo',
      'lidl',
      'aldi',
      'dirk',
      'vomar',
      'spar ',
      'ekoplaza',
      'marqt',
      'picnic',
      'crisp',
      'flink',
      'gorillas',
      'getir',
      'plus ',
      'coop',
      'deen ',
      'hoogvliet',
      'bakkerij',
      'slager'
    ]
  ],
  [
    'dining',
    [
      'thuisbezorgd',
      'uber eats',
      'ubereats',
      'deliveroo',
      'mcdonald',
      'kfc',
      'burger king',
      'cafe',
      'café',
      'koffie',
      'coffee',
      'restaurant',
      'bar ',
      'sushi',
      'pizza',
      'starbucks',
      'bistro',
      'brasserie',
      'eetcafe',
      'lunchroom',
      'bagel',
      'ramen',
      'dominos',
      'new york pizza',
      'bakery',
      'bierbrouwerij',
      'brouwerij'
    ]
  ],
  [
    'transport',
    [
      'ns ',
      ' ns-',
      'nsreizigers',
      'gvb',
      'ret ',
      'htm',
      'ov-chipkaart',
      'ovpay',
      'uber',
      'bolt',
      'shell',
      'bp ',
      'esso',
      'tango',
      'tinq',
      'texaco',
      'total energies',
      'totalenergies',
      'fastned',
      'parkeren',
      'parkmobile',
      'q-park',
      'easypark',
      'anwb',
      'swapfiets',
      'felyx',
      'check ',
      'greenwheels',
      'sixt',
      'hertz',
      'europcar',
      'tankstation',
      'tesla',
      'carwash',
      'wasstraat'
    ]
  ],
  [
    'travel',
    [
      'klm',
      'transavia',
      'ryanair',
      'easyjet',
      'booking.com',
      'airbnb',
      'hotel',
      'schiphol',
      'eurostar',
      'flixbus',
      'expedia',
      'trip.com',
      'lufthansa',
      'vueling',
      'wizz',
      'hostel',
      'resort'
    ]
  ],
  [
    'subscriptions',
    [
      'netflix',
      'spotify',
      'apple.com',
      'apple services',
      'google',
      'youtube',
      'disney',
      'hbo',
      'prime video',
      'videoland',
      'icloud',
      'openai',
      'anthropic',
      'github',
      'adobe',
      'microsoft',
      'dropbox',
      'notion',
      'figma',
      'vercel',
      'patreon',
      'substack',
      'nytimes',
      'strava',
      'headspace',
      'duolingo',
      'setapp',
      '1password',
      'jetbrains',
      'cursor'
    ]
  ],
  [
    'taxes',
    [
      'belastingdienst',
      'gemeente',
      'cjib',
      'duo ',
      'rdw',
      'waterschap',
      'hoogheemraadschap',
      'svb',
      'uwv',
      'kvk',
      'kamer van koophandel'
    ]
  ],
  [
    'insurance',
    [
      'zilveren kruis',
      'cz ',
      'vgz',
      'menzis',
      'achmea',
      'allianz',
      'nationale nederlanden',
      'nationale-nederlanden',
      'a.s.r',
      'asr ',
      'interpolis',
      'centraal beheer',
      'univé',
      'unive ',
      'fbto',
      'ohra',
      'ditzo',
      'inshared',
      'lemonade',
      'verzekering',
      'aegon'
    ]
  ],
  [
    'health',
    [
      'apotheek',
      'huisarts',
      'tandarts',
      'ziekenhuis',
      'drogist',
      'etos',
      'kruidvat',
      'fysio',
      'orthodont',
      'medisch',
      'kliniek',
      'opticien',
      'specsavers',
      'pearle',
      'hans anders'
    ]
  ],
  [
    'shopping',
    [
      'bol.com',
      'bol ',
      'amazon',
      'zalando',
      'coolblue',
      'mediamarkt',
      'ikea',
      'hema',
      'action',
      'h&m',
      'zara',
      'primark',
      'decathlon',
      'wehkamp',
      'bijenkorf',
      'gamma',
      'praxis',
      'karwei',
      'hornbach',
      'intratuin',
      'blokker',
      'xenos',
      'rituals',
      'douglas',
      'nike',
      'adidas',
      'uniqlo',
      'aliexpress',
      'temu',
      'etsy',
      'apple store',
      'klarna'
    ]
  ],
  [
    'utilities',
    [
      'eneco',
      'vattenfall',
      'essent',
      'greenchoice',
      'budget energie',
      'energiedirect',
      'ziggo',
      'kpn',
      'odido',
      't-mobile',
      'vodafone',
      'waternet',
      'vitens',
      'pwn',
      'evides',
      'dunea',
      'oxxio',
      'frank energie',
      'tibber',
      'simyo',
      'lebara',
      'youfone'
    ]
  ],
  [
    'housing',
    [
      'hypotheek',
      'huur',
      'vve ',
      'v.v.e',
      'obvion',
      'woningbouw',
      'woonstichting',
      'vesteda',
      'pararius',
      'makelaar'
    ]
  ],
  ['fees', ['bunq', 'kosten', 'fee', 'rente', 'interest']],
  ['income', ['salaris', 'salary', 'loon', 'payroll', 'uitbetaling', 'vakantiegeld']],
  [
    'investments',
    [
      'degiro',
      'meesman',
      'brand new day',
      'binck',
      'etoro',
      'coinbase',
      'bitvavo',
      'bux',
      'peaks',
      'trade republic',
      'interactive brokers',
      'saxo',
      'robeco',
      'pensioen'
    ]
  ],
  ['cash', ['geldmaat', 'atm', 'cash', 'geldautomaat', 'opname']],
  [
    'entertainment',
    [
      'pathé',
      'pathe',
      'kinepolis',
      'vue ',
      'bioscoop',
      'concert',
      'ticketmaster',
      'eventbrite',
      'paradiso',
      'ziggo dome',
      'afas live',
      'museum',
      'theater',
      'steam',
      'playstation',
      'nintendo',
      'xbox',
      'gym',
      'sportschool',
      'basic-fit',
      'basic fit',
      'onefit',
      'classpass'
    ]
  ],
  [
    'education',
    [
      'universiteit',
      'hogeschool',
      'school',
      'cursus',
      'udemy',
      'coursera',
      'boeken',
      'bookshop',
      'athenaeum',
      'american book'
    ]
  ],
  [
    'family',
    [
      'kinderopvang',
      'bso',
      'peuterspeelzaal',
      'speelgoed',
      'intertoys',
      'prénatal',
      'prenatal',
      'babypark'
    ]
  ]
]

/**
 * Keywords match anywhere in the name, so Dutch compounds like "Rijksmuseum" still hit
 * "museum". A keyword written with a trailing space ("ns ", "ah ") is short enough to be
 * ambiguous and is matched as a whole word instead, so "Hans" is not a train ticket.
 */
export function categoryByRule(name: string): CategoryId {
  const haystack = ` ${name.toLowerCase().replace(/\s+/g, ' ')} `
  for (const [category, keywords] of RULES) {
    if (keywords.some((k) => haystack.includes(k.endsWith(' ') ? ` ${k}` : k))) return category
  }
  return 'other'
}

/** Inserts a counterparty row (rule-categorised) for every name seen in transactions but not yet known. */
export function ensureCounterparties(): number {
  const db = getDb()
  const missing = db.all<{ name: string }>(sql`
    SELECT DISTINCT t.counterparty_name AS name FROM "transaction" t
    LEFT JOIN counterparty c ON c.name = t.counterparty_name
    WHERE c.name IS NULL AND t.counterparty_name <> ''
  `)
  if (missing.length === 0) return 0
  const now = Date.now()
  const rules = db.select().from(categoryRule).orderBy(desc(categoryRule.id)).all()
  db.transaction((tx) => {
    for (const { name } of missing) {
      const rule = rules.find((r) => matchesCategoryRule(name, r))
      tx.insert(counterparty)
        .values({
          name,
          category: rule?.category ?? categoryByRule(name),
          source: rule ? 'custom_rule' : 'rule',
          ruleId: rule?.id ?? null,
          updatedAt: now
        })
        .onConflictDoNothing()
        .run()
    }
  })
  return missing.length
}

export function setCounterpartyCategory(name: string, category: CategoryId): void {
  getDb()
    .insert(counterparty)
    .values({ name, category, source: 'user', updatedAt: Date.now() })
    .onConflictDoUpdate({
      target: counterparty.name,
      set: { category, source: 'user', ruleId: null, updatedAt: Date.now() }
    })
    .run()
}

export function categorizationStatus(): { total: number; uncategorized: number } {
  const db = getDb()
  const total =
    db
      .select({ n: sql<number>`count(*)` })
      .from(counterparty)
      .get()?.n ?? 0
  const uncategorized =
    db
      .select({ n: sql<number>`count(*)` })
      .from(counterparty)
      .where(sql`${counterparty.category} = 'other' AND ${counterparty.source} = 'rule'`)
      .get()?.n ?? 0
  return { total, uncategorized }
}

const BATCH = 80
let running = false

/**
 * Sends counterparty names (nothing else: no amounts, no IBANs, no dates) to the model
 * in batches and stores the answers. Skips names the user has set. Runs at most once at a time.
 */
export async function aiCategorize(
  limit = 2000
): Promise<{ categorized: number; skipped: string | null }> {
  if (running) return { categorized: 0, skipped: 'already running' }
  if (getSetting('ai.localOnly') === 'true') return { categorized: 0, skipped: 'local-only mode' }
  if (!getProviderKey(selectedModel('categorization').provider))
    return { categorized: 0, skipped: 'no API key' }

  running = true
  try {
    const db = getDb()
    const pending = db
      .select({ name: counterparty.name })
      .from(counterparty)
      .where(sql`${counterparty.category} = 'other' AND ${counterparty.source} = 'rule'`)
      .orderBy(
        sql`(SELECT COUNT(*) FROM "transaction" t WHERE t.counterparty_name = ${counterparty.name}) DESC`
      )
      .limit(limit)
      .all()
      .map((r) => r.name)
    if (pending.length === 0) return { categorized: 0, skipped: null }

    const schema = z.object({
      assignments: z.array(z.object({ name: z.string(), category: z.enum(CATEGORY_IDS) }))
    })
    const taxonomy = CATEGORIES.map((c) => `${c.id}: ${c.label}`).join('\n')
    let categorized = 0

    for (let i = 0; i < pending.length; i += BATCH) {
      const names = pending.slice(i, i + BATCH)
      const { object } = await generateObject({
        ...modelConfig('categorization'),
        schema,
        system: `You classify bank counterparty names from a Dutch bank account into spending categories. Use exactly one category id per name from this list:\n${taxonomy}\nPersonal names of people are usually "other" unless clearly a landlord (housing) or employer (income). Return every input name exactly as given.`,
        prompt: `Classify these counterparty names:\n${names.map((n) => `- ${n}`).join('\n')}`
      })
      const now = Date.now()
      db.transaction((tx) => {
        for (const a of object.assignments) {
          if (!names.includes(a.name)) continue
          const result = tx
            .update(counterparty)
            .set({ category: a.category, source: 'ai', updatedAt: now })
            .where(
              sql`${counterparty.name} = ${a.name} AND ${counterparty.source} = 'rule' AND ${counterparty.category} = 'other'`
            )
            .run()
          categorized += result.changes
        }
      })
    }
    return { categorized, skipped: null }
  } finally {
    running = false
  }
}

export function isCategorizing(): boolean {
  return running
}

export function counterpartyCategory(name: string): CategoryId {
  const row = getDb()
    .select({ c: counterparty.category })
    .from(counterparty)
    .where(eq(counterparty.name, name))
    .get()
  return (row?.c as CategoryId | undefined) ?? 'other'
}
