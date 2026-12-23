import { database, migrate } from '../server/db.js'
import { importDataset, readDataset } from '../server/dataset.js'
import { mkdir } from 'node:fs/promises'
import { dirname } from 'node:path'

const folder = process.env.LOCAL_DATABASE_DIR || '.local/postgres'
const dataset = await readDataset(process.env.DATASET_DIR || 'data/twiggy_genie_v1')
const privateSchema = Boolean(process.env.DATABASE_URL && process.env.DATABASE_SCHEMA === 'twiggy')
await mkdir(dirname(folder), { recursive: true })
const db = await database(process.env.DATABASE_URL, folder, privateSchema)
try {
  await migrate(db, privateSchema)
  const counts = await importDataset(db, dataset)
  console.log(JSON.stringify(counts))
} finally {
  await db.close()
}
