/**
 * Counts database round trips in a test the way they add up in production.
 *
 * Each mocked query answers after the round trips it would take: one for its
 * own rows, plus one for every relation it reads, because Prisma 5 without the
 * relationJoins preview loads each relation with its own query, after the
 * parent's. Queries started together overlap; a query that waits for another's
 * answer starts after it. `elapsed()` is then the length of the slowest chain:
 * how many round trips the request waited for, one after another.
 *
 *   const db = roundTrips()
 *   prisma.user.findUnique.mockImplementation(db.answers('user.findUnique', row))
 *   await handler()
 *   expect(db.elapsed()).toBe(2)
 *
 * Use real timers: the clock moves on setTimeout(0).
 */

import { Prisma } from '@prisma/client'

type Fields = Record<string, unknown>
export type QueryArgs = { select?: Fields; include?: Fields } | undefined

const models = Prisma.dmmf.datamodel.models

/** Relation fields of each model: name -> related model. */
const relationsOf = new Map(
  models.map((model) => [
    model.name,
    new Map(model.fields.filter((f) => f.kind === 'object').map((f) => [f.name, f.type])),
  ])
)

/** 'companyMember' (the client property) -> 'CompanyMember' (the model). */
function modelFor(delegate: string): string | undefined {
  return models.find((m) => m.name.charAt(0).toLowerCase() + m.name.slice(1) === delegate)?.name
}

const rowsOf = (result: unknown): Fields[] =>
  (Array.isArray(result) ? result : [result]).filter(
    (row): row is Fields => typeof row === 'object' && row !== null
  )

/**
 * Round trips one query takes, given what it returned: one, plus one for each
 * relation it reads (and theirs, in turn). Prisma skips a relation's query
 * when the rows above it came back empty, and so does this.
 */
export function tripsFor(model: string | undefined, args: QueryArgs, result: unknown): number {
  const rows = rowsOf(result)
  let trips = 1
  if (!model || rows.length === 0) return trips
  const relations = relationsOf.get(model)
  for (const fields of [args?.select, args?.include]) {
    for (const [field, value] of Object.entries(fields ?? {})) {
      const related = relations?.get(field)
      if (!related || !value) continue // a column, a _count, or not asked for
      const nested = rows.flatMap((row) => rowsOf(row[field]))
      trips += tripsFor(related, value === true ? undefined : (value as QueryArgs), nested)
    }
  }
  return trips
}

export type LoggedQuery = { query: string; start: number; end: number }

export function roundTrips() {
  let now = 0
  let ticking = false
  const pending: Array<{ at: number; settle: () => void }> = []
  const log: LoggedQuery[] = []

  function advance() {
    ticking = false
    if (pending.length === 0) return
    now = Math.min(...pending.map((p) => p.at))
    const ready = pending.filter((p) => p.at === now)
    for (const p of ready) pending.splice(pending.indexOf(p), 1)
    for (const p of ready) p.settle()
    wake()
  }

  function wake() {
    if (ticking || pending.length === 0) return
    ticking = true
    setTimeout(advance, 0)
  }

  function schedule<T>(
    query: string,
    trips: number,
    settle: (done: (v: T) => void, fail: (e: unknown) => void) => void
  ) {
    const start = now
    log.push({ query, start, end: start + trips })
    return new Promise<T>((resolve, reject) => {
      pending.push({ at: start + trips, settle: () => settle(resolve, reject) })
      wake()
    })
  }

  return {
    /**
     * A mock implementation for one query ('model.method', or any label for a
     * call that isn't the database, which counts as one trip) that answers
     * `result`, or what `result(args)` returns, after its round trips.
     */
    answers<T>(query: string, result: T | ((args: QueryArgs) => T)) {
      const model = modelFor(query.split('.')[0])
      return (args?: QueryArgs): Promise<T> => {
        const value = typeof result === 'function' ? (result as (a: QueryArgs) => T)(args) : result
        return schedule<T>(query, tripsFor(model, args, value), (done) => done(value))
      }
    },

    /** A mock implementation for one query that fails after one round trip. */
    fails(query: string, error: unknown) {
      return (): Promise<never> => schedule<never>(query, 1, (_done, fail) => fail(error))
    },

    /** Round trips waited for, one after another, so far. */
    elapsed: () => now,

    /** Every query, with the trip it started on and the trip it answered on. */
    log,

    /** How many times a query ran. */
    count: (query: string) => log.filter((q) => q.query === query).length,
  }
}
