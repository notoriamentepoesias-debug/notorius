// Smoke test do app real: 2 execuções do Electron na mesma pasta temporária (grava → reinicia → verifica).
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import electron from 'electron'

const dir = mkdtempSync(path.join(tmpdir(), 'ds-smoke-'))
let failed = false
for (const mode of ['write', 'verify']) {
  const out = path.join(dir, `smoke-${mode}.json`)
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; delete env.ELECTRON_RENDERER_URL
  const r = spawnSync(electron, ['.', `--smoke=${mode}`, `--data-dir=${path.join(dir, 'data')}`, `--smoke-out=${out}`], { env, timeout: 90000, encoding: 'utf8' })
  let res
  try { res = JSON.parse(readFileSync(out, 'utf8')) } catch { res = { ok: false, error: `sem resultado (exit ${r.status}) ${r.stderr?.slice(-800)}` } }
  console.log(`[${mode}]`, JSON.stringify(res, null, 1))
  if (!res.ok) failed = true
}
rmSync(dir, { recursive: true, force: true })
console.log(failed ? 'SMOKE FALHOU' : 'SMOKE OK')
process.exit(failed ? 1 : 0)
