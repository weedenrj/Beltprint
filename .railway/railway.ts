import { defineRailway, github, project, service, volume } from 'railway/iac'

export default defineRailway(() => {
  const data = volume('data')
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
