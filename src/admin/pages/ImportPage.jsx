import { useRef, useState } from 'react'
import { runImport } from '../api/imports'
import { Button, ButtonLink, Checkbox, ErrorText, PageHeader, Select } from '../components/ui'
import Spinner from '../../components/layout/Spinner'
import { t } from '../../i18n'

const card = { backgroundColor: 'var(--c-card)', border: '1px solid var(--c-line)' }

// Порядок важен: услуги и мастера нужны раньше записей
const STEPS = [
  {
    kind: 'services',
    title: 'Услуги',
    text: 'Выгрузите из старой программы список услуг в Excel. Нужны название и цена; длительность и категория — если есть.',
    done: { to: '/admin-panel/services', label: 'Открыть услуги' },
  },
  {
    kind: 'clients',
    title: 'Клиенты',
    text: 'Выгрузите базу клиентов в Excel. Нужен столбец с телефоном; имя, email, день рождения, число визитов, сумма и комментарий перенесутся, если они есть.',
    done: { to: '/admin-panel/clients', label: 'Открыть клиентов' },
  },
  {
    kind: 'appointments',
    title: 'Будущие записи',
    text: 'Выгрузите записи с сегодняшнего дня и дальше (отчёт по записям в Excel). Сначала добавьте мастеров в «Мастера» с теми же именами, что в старой программе.',
    done: { to: '/admin-panel', label: 'Открыть журнал' },
  },
]

const COUNT_LABELS = [
  ['created', 'Будет добавлено', 'Добавлено', 'var(--c-ok)'],
  ['updated', 'Будет обновлено', 'Обновлено', 'var(--c-ok)'],
  ['exists', 'Уже есть — пропустим', 'Уже были — пропущены'],
  ['duplicates', 'Повторы в файле', 'Повторы в файле'],
  ['past', 'Прошедшие — не переносим', 'Прошедшие — не перенесены'],
  ['cancelled', 'Отменённые — не переносим', 'Отменённые — не перенесены'],
  ['errors', 'Строки с ошибками', 'Строки с ошибками', 'var(--c-danger)'],
]

const SAMPLE_COLUMNS = {
  clients: [['name', 'Имя'], ['phone', 'Телефон'], ['visits', 'Визиты'], ['spent', 'Сумма'], ['last_visit', 'Последний визит']],
  services: [['name', 'Название'], ['category', 'Категория'], ['duration', 'Минут'], ['price', 'Цена']],
  appointments: [['date', 'Дата'], ['time', 'Время'], ['master', 'Мастер'], ['service', 'Услуга'], ['client', 'Клиент']],
}

function Counts({ counts, committed }) {
  const items = COUNT_LABELS.filter(([key]) => counts[key])
  if (!items.length) return <p className="text-sm text-gray-400">{t('В файле не нашлось строк для переноса.')}</p>
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
      {items.map(([key, before, after, color]) => (
        <div key={key} className="rounded-xl px-3 py-2" style={{ backgroundColor: 'var(--c-raised)' }}>
          <div className="text-xl font-bold" style={{ color: color || 'var(--c-ink)' }}>{counts[key]}</div>
          <div className="text-xs text-gray-400">{t(committed ? after : before)}</div>
        </div>
      ))}
    </div>
  )
}

function Mapping({ preview, onChange, disabled }) {
  const headers = preview.headers
  return (
    <div className="grid sm:grid-cols-2 gap-x-4 gap-y-2">
      {preview.fields.map(field => {
        const value = preview.mapping[field.key]
        const missing = field.required && value == null
        return (
          <label key={field.key} className="block">
            <span className="block text-xs font-medium mb-1" style={{ color: missing ? 'var(--c-danger)' : 'var(--c-muted)' }}>
              {t(field.label)}{field.required ? ' *' : ''}
            </span>
            <Select
              value={value == null ? '' : String(value)}
              disabled={disabled}
              onChange={e => onChange(field.key, e.target.value === '' ? null : Number(e.target.value))}
              style={missing ? { borderColor: 'var(--c-danger)' } : undefined}
            >
              <option value="">{t('— не переносить —')}</option>
              {headers.map((header, index) => (
                <option key={index} value={index}>{header || t('Колонка {n}', { n: index + 1 })}</option>
              ))}
            </Select>
          </label>
        )
      })}
    </div>
  )
}

function Sample({ kind, rows }) {
  if (!rows.length) return null
  const columns = SAMPLE_COLUMNS[kind]
  return (
    <div className="overflow-x-auto -mx-4 px-4">
      <table className="w-full text-sm">
        <thead>
          <tr>
            {columns.map(([key, label]) => (
              <th key={key} className="text-left text-xs font-medium text-gray-400 pb-2 pr-3 whitespace-nowrap">{t(label)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={index} style={{ borderTop: '1px solid var(--c-line)' }}>
              {columns.map(([key]) => (
                <td key={key} className="py-2 pr-3 text-ink whitespace-nowrap">{row[key] || '—'}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Errors({ errors, total }) {
  const [open, setOpen] = useState(false)
  if (!errors.length) return null
  return (
    <div>
      <button type="button" className="text-sm underline" style={{ color: 'var(--c-danger)' }} onClick={() => setOpen(v => !v)}>
        {open ? t('Скрыть ошибки') : t('Показать ошибки ({total})', { total })}
      </button>
      {open && (
        <ul className="mt-2 space-y-1 text-xs text-gray-400">
          {errors.map((item, index) => (
            <li key={index}>{t('Строка {row}', { row: item.row })}: {item.message}</li>
          ))}
          {total > errors.length && <li>{t('…и ещё {n}', { n: total - errors.length })}</li>}
        </ul>
      )}
    </div>
  )
}

function ImportStep({ step }) {
  const input = useRef(null)
  const [file, setFile] = useState(null)
  const [preview, setPreview] = useState(null)
  const [mapping, setMapping] = useState(null)
  const [assignAll, setAssignAll] = useState(true)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState(null)
  const [error, setError] = useState(null)

  async function check(nextFile, nextMapping = null) {
    setBusy(true)
    setError(null)
    setResult(null)
    try {
      const data = await runImport({ file: nextFile, kind: step.kind, mapping: nextMapping, assignAll })
      setPreview(data)
      setMapping(data.mapping)
    } catch (err) {
      setPreview(null)
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  function choose(event) {
    const chosen = event.target.files?.[0]
    event.target.value = ''
    if (!chosen) return
    setFile(chosen)
    check(chosen)
  }

  function changeColumn(key, index) {
    const next = { ...mapping, [key]: index }
    setMapping(next)
    check(file, next)
  }

  async function commit() {
    setBusy(true)
    setError(null)
    try {
      setResult(await runImport({ file, kind: step.kind, mapping, commit: true, assignAll }))
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  function reset() {
    setFile(null)
    setPreview(null)
    setMapping(null)
    setResult(null)
    setError(null)
  }

  const counts = preview?.counts || {}
  const toWrite = (counts.created || 0) + (counts.updated || 0)

  if (result) {
    return (
      <div className="space-y-4">
        <p className="text-base font-semibold" style={{ color: 'var(--c-ok)' }}>{t('✓ Готово, данные перенесены')}</p>
        <Counts counts={result.counts} committed />
        <Errors errors={result.errors} total={result.counts.errors || 0} />
        <div className="flex flex-wrap gap-2">
          <ButtonLink to={step.done.to} variant="primary">{t(step.done.label)}</ButtonLink>
          <Button onClick={reset}>{t('Загрузить другой файл')}</Button>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-gray-400">{t(step.text)}</p>
      <input ref={input} type="file" accept=".xlsx,.csv" className="hidden" onChange={choose} />
      <button
        type="button"
        onClick={() => input.current?.click()}
        disabled={busy}
        className="w-full rounded-2xl px-4 py-6 text-center transition-all active:scale-[0.99]"
        style={{ border: '2px dashed var(--c-line-4, var(--c-line))', backgroundColor: 'var(--c-raised)' }}
      >
        <div className="text-ink text-sm font-semibold">{file ? file.name : t('Выбрать файл')}</div>
        <div className="text-xs text-gray-400 mt-1">
          {file ? t('Нажмите, чтобы выбрать другой') : t('Excel (.xlsx) или CSV. Старый формат .xls — пересохраните как .xlsx')}
        </div>
      </button>
      <ErrorText>{error}</ErrorText>
      {busy && <div className="flex justify-center py-2"><Spinner /></div>}

      {preview && (
        <>
          {preview.missing.length > 0 ? (
            <p className="text-sm" style={{ color: 'var(--c-danger)' }}>
              {t('Не нашли колонку: {fields}. Выберите её ниже.', { fields: preview.missing.map(label => t(label)).join(', ') })}
            </p>
          ) : (
            <>
              <section className="space-y-3">
                <h3 className="text-ink text-sm font-semibold">{t('Что будет перенесено')}</h3>
                <Counts counts={counts} />
                <Errors errors={preview.errors} total={counts.errors || 0} />
              </section>
              {preview.sample.length > 0 && (
                <section className="space-y-2">
                  <h3 className="text-ink text-sm font-semibold">{t('Первые строки')}</h3>
                  <Sample kind={step.kind} rows={preview.sample} />
                </section>
              )}
              {step.kind === 'services' && (
                <Checkbox checked={assignAll} onChange={setAssignAll} label={t('Новые услуги — всем мастерам (потом можно поменять)')} />
              )}
              {step.kind === 'appointments' && (
                <p className="text-xs text-gray-400">{t('Клиентам ничего не отправится: записи просто появятся в журнале.')}</p>
              )}
              <div className="flex flex-wrap gap-2">
                <Button variant="primary" onClick={commit} disabled={busy || toWrite === 0}>
                  {t('Перенести ({n})', { n: toWrite })}
                </Button>
                <Button onClick={reset} disabled={busy}>{t('Отмена')}</Button>
              </div>
              <p className="text-xs text-gray-500">{t('Можно загрузить тот же файл ещё раз — дублей не будет.')}</p>
            </>
          )}
          <details open={preview.missing.length > 0} className="rounded-xl px-3 py-2" style={{ backgroundColor: 'var(--c-raised)' }}>
            <summary className="cursor-pointer text-sm font-medium text-ink min-h-[36px] flex items-center">
              {t('Колонки файла')}
            </summary>
            <div className="space-y-3 pt-2 pb-1">
              <p className="text-xs text-gray-400">
                {t('Мы узнали колонки по названиям. Проверьте и поправьте, если что-то не так. Строк в файле: {rows}.', { rows: preview.rows })}
              </p>
              <Mapping preview={{ ...preview, mapping }} onChange={changeColumn} disabled={busy} />
            </div>
          </details>
        </>
      )}
    </div>
  )
}

// Перенос базы из другой программы (Altegio и др.) или своей таблицы Excel
export default function ImportPage() {
  const [active, setActive] = useState(STEPS[0].kind)
  const step = STEPS.find(item => item.kind === active)
  return (
    <div className="px-4 md:px-6 py-5 max-w-3xl">
      <PageHeader title={t('Перенос базы')} subtitle={t('Клиенты, услуги и будущие записи из Altegio, другой программы или своей таблицы Excel')} />
      <ol className="grid grid-cols-3 gap-2 mb-4" role="tablist" aria-label={t('Перенос базы')}>
        {STEPS.map((item, index) => {
          const selected = item.kind === active
          return (
            <li key={item.kind}>
              <button
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setActive(item.kind)}
                className="w-full min-h-[44px] rounded-xl px-2 py-2 text-sm font-medium text-center"
                style={{ backgroundColor: selected ? 'var(--accent)' : 'var(--c-raised)', color: selected ? '#ffffff' : 'var(--c-muted)' }}
              >
                <span className="block text-[11px] opacity-80">{t('Шаг {n}', { n: index + 1 })}</span>
                {t(item.title)}
              </button>
            </li>
          )
        })}
      </ol>
      <section className="rounded-2xl p-4" style={card}>
        <ImportStep key={step.kind} step={step} />
      </section>
      <p className="text-xs text-gray-500 mt-4">
        {t('Прошлые визиты переносятся статистикой из файла клиентов: число визитов, сумма и дата последнего визита видны в карточке клиента.')}
      </p>
    </div>
  )
}
