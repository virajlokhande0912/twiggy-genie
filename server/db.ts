import { PGlite } from '@electric-sql/pglite'
import pg from 'pg'
import { readFile, readdir } from 'node:fs/promises'

export interface Sql {
  query<T>(statement: string, params?: unknown[]): Promise<T[]>
}
export interface Database extends Sql {
  transaction<T>(work: (sql: Sql) => Promise<T>): Promise<T>
  close(): Promise<void>
}
export async function database(url?: string, localDir?: string, privateSchema = false): Promise<Database> {
  if (url) {
    const connection = new URL(url)
    const ca = process.env.DATABASE_CA
    if (ca) connection.searchParams.delete('sslmode')
    const pool = new pg.Pool({
      connectionString: connection.toString(), ssl: ca ? { ca, rejectUnauthorized: true } : undefined,
      max: process.env.VERCEL ? 3 : 10, connectionTimeoutMillis: 5000,
    })
    const bind = (client: pg.Pool | pg.PoolClient): Sql => ({
      async query<T>(statement: string, params?: unknown[]) {
        return (await client.query(statement, params)).rows as T[]
      },
    })
    const transaction: Database['transaction'] = async work => {
      const client = await pool.connect()
      try {
        await client.query('BEGIN')
        if (privateSchema) await client.query('SET LOCAL search_path TO twiggy, pg_catalog')
        const value = await work(bind(client))
        await client.query('COMMIT')
        return value
      } catch (error) {
        await client.query('ROLLBACK')
        throw error
      } finally {
        client.release()
      }
    }
    return {
      query: privateSchema ? (statement, params) => transaction(sql => sql.query(statement, params)) : bind(pool).query,
      transaction,
      close: () => pool.end(),
    }
  }
  const local = new PGlite(localDir)
  await local.waitReady
  const bind = (client: Pick<PGlite, 'query' | 'exec'>): Sql => ({
    async query<T>(statement: string, params?: unknown[]) {
      if (!params && statement.includes(';')) {
        await client.exec(statement)
        return []
      }
      return (await client.query<T>(statement, params)).rows
    },
  })
  return {
    ...bind(local),
    transaction: work => local.transaction(transaction => work(bind(transaction))),
    close: () => local.close(),
  }
}

export async function migrate(db: Database, privateSchema = false) {
  const migrations = (await readdir('migrations')).filter(path => path.endsWith('.sql')).sort()
  await db.transaction(async sql => {
    await sql.query('SELECT pg_advisory_xact_lock(18605151)')
    if (privateSchema) await sql.query('CREATE SCHEMA IF NOT EXISTS twiggy')
    await sql.query('CREATE TABLE IF NOT EXISTS migrations (name text PRIMARY KEY)')
    const applied = new Set((await sql.query<{ name: string }>('SELECT name FROM migrations')).map(row => row.name))
    for (const name of migrations) {
      if (applied.has(name)) continue
      await sql.query(await readFile(`migrations/${name}`, 'utf8'))
      await sql.query('INSERT INTO migrations VALUES ($1)', [name])
    }
  })
}
