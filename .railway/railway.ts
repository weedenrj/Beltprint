import { defineRailway, github, project, service, volume } from 'railway/iac'

export default defineRailway(() => {
  // As Railway created it. Changing either one can touch the stored designs.
  const data = volume('data', { region: 'us-east4-eqdc4a', sizeMB: 5000 })
  const beltprint = service('beltprint', {
    // Pushes to main deploy once the check job passes.
    source: github('weedenrj/Beltprint', { branch: 'main', checkSuites: true }),
    build: 'bun run build',
    // Started directly, so the server hears the stop signal and closes the database.
    start: 'bun server/index.ts',
    healthcheck: '/healthz',
    healthcheckTimeout: 60,
    volumeMounts: { '/data': { ...data, backupSchedules: ['DAILY'] } },
  })
  return project('Beltprint', { resources: [data, beltprint] })
})
