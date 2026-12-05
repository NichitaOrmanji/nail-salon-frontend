import staffApi from './staffClient'

// Перенос базы: без commit — просмотр { headers, mapping, fields, rows, missing, counts, errors, sample };
// с commit — перенос. kind: clients | services | appointments
export async function runImport({ file, kind, mapping = null, commit = false, assignAll = true }) {
  const body = new FormData()
  body.append('file', file, file.name)
  body.append('kind', kind)
  if (mapping) body.append('mapping', JSON.stringify(mapping))
  if (commit) body.append('commit', '1')
  if (kind === 'services') body.append('assign_all', assignAll ? '1' : '0')
  const response = await staffApi.post('/import/', body, { timeout: 120000 })
  return response.data
}
