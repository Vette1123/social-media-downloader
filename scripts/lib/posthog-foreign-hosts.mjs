/**
 * An ingestion transformation that drops every event a deployment other than
 * ours sends into this project.
 *
 * The project token is public (it ships in the browser bundle), and until
 * 16 Dec it was also committed, so a fork deploying this repo posted here: on
 * 15 Dec a fork at social-media-downloader.tiktokinsta.workers.dev opened 7
 * error issues for routes we do not have (/api/admin, /api/keys). Taking the
 * token out of the repo stops new forks; this stops the ones that have it.
 *
 * Browser events carry $host. Worker events carry it since the same date
 * (src/lib/serverAnalytics.ts), so a Worker event WITHOUT one is a build older
 * than that, which after our own deploy can only be a fork's.
 */
import { phApi, phList } from './posthog.mjs'

export const NAME = 'Drop foreign deployments'

/** Every host our own code runs on. localhost is dev and the local probes. */
export const OWN_HOSTS = [
  'www.socialdownloader.space',
  'socialdownloader.space',
  'social-media-downloader.mamamaya1337.workers.dev',
]

export const HOG = `let host := event.properties['$host']
if (empty(host)) {
  if (event.distinct_id == 'worker') {
    return null
  }
  return event
}
if (has(${JSON.stringify(OWN_HOSTS).replaceAll('"', "'")}, host) or host like '%localhost%') {
  return event
}
return null`

/** [label, event, should it be kept]: run through PostHog's own Hog runtime. */
const CASES = [
  ['our browser', { distinct_id: 'u1', properties: { $host: 'www.socialdownloader.space' } }, true],
  ['our Worker', { distinct_id: 'worker', properties: { $host: 'www.socialdownloader.space' } }, true],
  ['local dev', { distinct_id: 'u1', properties: { $host: 'ph3.localhost:8798' } }, true],
  ['a fork browser', { distinct_id: 'u2', properties: { $host: 'social-media-downloader.tiktokinsta.workers.dev' } }, false],
  ['a fork Worker, old build', { distinct_id: 'worker', properties: {} }, false],
  ['a hostless non-Worker event', { distinct_id: 'u3', properties: {} }, true],
]

async function invoke(cfg, id, event) {
  const globals = {
    event: {
      uuid: 'test',
      event: '$pageview',
      distinct_id: event.distinct_id,
      properties: event.properties,
      timestamp: new Date().toISOString(),
      elements_chain: '',
      url: '',
    },
    person: null,
    groups: {},
    project: { id: cfg.project, name: '', url: '' },
    source: { name: NAME, url: '' },
  }
  const res = await phApi(cfg, `/hog_functions/${id}/invocations/`, {
    method: 'POST',
    body: { configuration: { hog: HOG, type: 'transformation' }, globals, mock_async_functions: true },
  })
  if (res.status === 'error') throw new Error(`hog error: ${JSON.stringify(res.errors ?? res.logs)}`)
  return res.result
}

/** Creates or updates the transformation, proves it on CASES, then enables it. */
export async function upsertForeignHostFilter(cfg, { enable }) {
  const all = await phList(cfg, '/hog_functions/?type=transformation')
  let fn = all.find((f) => f.name === NAME && !f.deleted)
  const body = {
    type: 'transformation',
    name: NAME,
    description: `Keeps only ${OWN_HOSTS.join(', ')} and localhost. Source: scripts/lib/posthog-foreign-hosts.mjs`,
    hog: HOG,
    inputs_schema: [],
    inputs: {},
    filters: {},
  }
  fn = fn
    ? await phApi(cfg, `/hog_functions/${fn.id}/`, { method: 'PATCH', body })
    : await phApi(cfg, '/hog_functions/', { method: 'POST', body: { ...body, enabled: false } })

  const failures = []
  for (const [label, event, keep] of CASES) {
    const kept = Boolean(await invoke(cfg, fn.id, event))
    console.log(`  ${kept === keep ? 'ok  ' : 'FAIL'} ${label}: ${kept ? 'kept' : 'dropped'}`)
    if (kept !== keep) failures.push(label)
  }
  if (failures.length) {
    throw new Error(`${failures.length}/${CASES.length} foreign-host cases wrong: ${failures.join(', ')}; left as it was`)
  }
  if (enable && !fn.enabled) await phApi(cfg, `/hog_functions/${fn.id}/`, { method: 'PATCH', body: { enabled: true } })
  return { id: fn.id, enabled: enable || fn.enabled }
}
