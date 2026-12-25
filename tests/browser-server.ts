import { database, migrate } from '../server/db.js'
import { importDataset, readDataset } from '../server/dataset.js'
import { makeApp } from '../server/app.js'
import { randomBytes } from 'node:crypto'

const db = await database()
await migrate(db)
await importDataset(db, await readDataset(process.env.DATASET_DIR || 'data/twiggy_genie_v1'))
const started = Date.now()
const port = Number(process.env.TWIGGY_TEST_PORT ?? 4183)
const origin = `http://127.0.0.1:${port}`
const app = makeApp(db, {
  origin, mcpUrl: `${origin}/mcp`, secret: randomBytes(32),
  model: process.env.GENIE_MODEL, googleKey: process.env.GOOGLE_GENERATIVE_AI_API_KEY,
  simulationSpeed: Number(process.env.TWIGGY_TEST_SIMULATION_SPEED ?? 60),
  now: () => new Date(Date.parse('2026-12-23T07:00:00Z') + Date.now() - started),
})
app.listen(port, '127.0.0.1')
