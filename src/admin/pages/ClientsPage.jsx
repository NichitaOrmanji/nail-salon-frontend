import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { fetchClients } from '../api/clients'
import { formatMoney } from '../utils/money'
import { clientDate } from '../utils/time'
import { REBOOK_KEY } from '../utils/rebook'
import { useStaffAuth } from '../context/StaffAuthContext'
import ClientCardModal from '../components/clients/ClientCardModal'
import { Button, ButtonLink, ErrorText, PageHeader, Select, TextInput } from '../components/ui'
import DebtorsView from '../components/clients/DebtorsView'
import { t, tr } from '../../i18n'
import Spinner from '../../components/layout/Spinner'

const SORTS = tr([
  { key: 'last', label: 'Недавние' },
  { key: 'visits', label: 'Больше визитов' },
  { key: 'paid', label: 'Больше оплатили' },
  { key: 'name', label: 'По имени' },
])

function ClientRow({ client: c, onOpen }) {
  return (
    <button
      type="button"
      onClick={() => onOpen(c.phone)}
      className="w-full text-left rounded-2xl px-4 py-3 transition-all active:scale-[0.99]"
      style={{ backgroundColor: 'var(--c-raised)', border: c.blacklist ? '1px solid var(--c-danger)' : '1px solid transparent' }}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <span className="text-ink text-sm font-semibold break-words">{c.name || t('Без имени')}</span>
        <span className="text-gray-400 text-xs">{c.phone}</span>
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs mt-1">
        <span className="text-gray-400">{t('Визитов: {visits}', { visits: c.visits })}</span>
        {c.paid !== '0.00' && <span className="text-gray-400">{t('Оплачено:')}{' '}{formatMoney(c.paid)}</span>}
        {c.last_visit && <span className="text-gray-500">{t('Был(а):')}{' '}{clientDate(c.last_visit)}</span>}
        {c.next_visit && <span style={{ color: 'var(--c-ok)' }}>{t('Запись:')}{' '}{clientDate(c.next_visit)}</span>}
        {c.no_shows > 0 && <span style={{ color: 'var(--c-danger)' }}>{t('Не пришёл: {no_shows}', { no_shows: c.no_shows })}</span>}
        {c.blacklist && (
          <span className="font-semibold" style={{ color: 'var(--c-danger)' }}>
            {t('⛔ Чёрный список')}{Number(c.blacklist.debt) > 0 ? t(' · долг {value}', { value: formatMoney(c.blacklist.debt) }) : ''}
          </span>
        )}
      </div>
    </button>
  )
}

function ClientsList() {
  const navigate = useNavigate()
  const location = useLocation()
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState('') // отправленный запрос (с задержкой после ввода)
  const [sort, setSort] = useState('last')
  const [onlyBlacklist, setOnlyBlacklist] = useState(false)
  const [data, setData] = useState(null) // { count, results, page }
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState(null)
  // Карточку можно открыть из журнала: navigate('/admin-panel/clients', { state: { phone } })
  const [openPhone, setOpenPhone] = useState(() => location.state?.phone || null)
  // Открыт из карточки записи — «Назад» вернёт в неё (адрес журнала с ?open=)
  const back = typeof location.state?.back === 'string' && location.state.back.startsWith('/admin-panel') ? location.state.back : null
  const requestRef = useRef(0)

  useEffect(() => {
    const timer = setTimeout(() => setSearch(query.trim()), 300)
    return () => clearTimeout(timer)
  }, [query])

  useEffect(() => {
    const id = ++requestRef.current
    fetchClients({ q: search, sort, page: 1, blacklist: onlyBlacklist })
      .then(result => {
        if (id !== requestRef.current) return
        setData({ ...result, page: 1 })
        setError(null)
      })
      .catch(err => { if (id === requestRef.current) setError(err.message) })
  }, [search, sort, onlyBlacklist])

  async function loadMore() {
    const id = requestRef.current
    setLoadingMore(true)
    try {
      const result = await fetchClients({ q: search, sort, page: data.page + 1, blacklist: onlyBlacklist })
      if (id !== requestRef.current) return
      setData(prev => ({ ...result, results: [...prev.results, ...result.results], page: prev.page + 1 }))
    } catch (err) {
      setError(err.message)
    } finally {
      setLoadingMore(false)
    }
  }

  function closeCard() {
    if (back) {
      navigate(back)
      return
    }
    setOpenPhone(null)
    // Карточка, открытая из журнала, не должна открыться снова при обновлении страницы
    if (location.state?.phone) navigate(location.pathname, { replace: true, state: null })
  }

  // Данные клиента удалены — убираем его из списка
  function forgotten() {
    const phone = openPhone
    closeCard()
    setData(prev => prev && ({ ...prev, results: prev.results.filter(c => c.phone !== phone), count: Math.max(0, (prev.count || 1) - 1) }))
  }

  function rebook(card) {
    try {
      sessionStorage.setItem(REBOOK_KEY, JSON.stringify({ phone: card.phone, name: card.name }))
    } catch { /* без хранилища откроется пустая форма */ }
    navigate('/admin-panel')
  }

  return (
    <div>
      <p className="text-gray-500 text-sm mb-4">{data ? t('Всего: {count}', { count: data.count }) : t('Все, кто записывался в салон')}</p>
      <div className="flex flex-col sm:flex-row gap-2 mb-4">
        <TextInput
          type="search"
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder={t('Имя или телефон')}
          aria-label={t('Поиск клиента')}
        />
        <Button
          aria-pressed={onlyBlacklist}
          onClick={() => setOnlyBlacklist(v => !v)}
          style={onlyBlacklist ? { backgroundColor: 'var(--c-danger)', color: '#fff' } : { color: 'var(--c-danger)' }}
        >
          {t('⛔ Чёрный список')}
        </Button>
        <Select value={sort} onChange={e => setSort(e.target.value)} aria-label={t('Сортировка')} className="sm:max-w-[200px]">
          {SORTS.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}
        </Select>
      </div>

      <ErrorText className="mb-3">{error}</ErrorText>
      {!data && !error && <Spinner />}
      {data && data.results.length === 0 && (
        <p className="text-gray-500 text-sm">{search || onlyBlacklist ? t('Никого не нашли') : t('Клиенты появятся после первых записей')}</p>
      )}
      {data && (
        <div className="space-y-2">
          {data.results.map(c => <ClientRow key={c.phone} client={c} onOpen={setOpenPhone} />)}
        </div>
      )}
      {data && data.results.length < data.count && (
        <div className="flex justify-center mt-4">
          <Button disabled={loadingMore} onClick={loadMore}>{loadingMore ? t('Загружаем...') : t('Показать ещё')}</Button>
        </div>
      )}

      {openPhone && <ClientCardModal phone={openPhone} onClose={closeCard} onRebook={rebook} onForgotten={forgotten}
        backLabel={back ? t('Назад к записи') : undefined} />}
    </div>
  )
}

const TABS = tr([['all', 'Все клиенты'], ['debtors', 'Должники']])

// Клиенты: вся база и должники (неоплаченные штрафы) — вкладками; ?tab=debtors
export default function ClientsPage() {
  const [params, setParams] = useSearchParams()
  const { isManager } = useStaffAuth()
  // Мастер, который работает сам, видит только своих клиентов, без должников салона
  const tab = isManager && params.get('tab') === 'debtors' ? 'debtors' : 'all'
  if (!isManager) {
    return (
      <div className="px-4 md:px-6 py-5 max-w-3xl">
        <PageHeader title={t('Мои клиенты')} subtitle={t('Клиенты, которые были у вас или записаны к вам')} />
        <ClientsList />
      </div>
    )
  }
  return (
    <div className="px-4 md:px-6 py-5 max-w-3xl">
      <PageHeader title={t('Клиенты')}>
        <ButtonLink to="/admin-panel/import">{t('Перенести базу')}</ButtonLink>
      </PageHeader>
      <div role="tablist" aria-label={t('Клиенты')} className="inline-flex rounded-xl overflow-hidden mb-4" style={{ border: '1px solid var(--c-line)' }}>
        {TABS.map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => setParams(key === 'all' ? {} : { tab: key }, { replace: true })}
            className="min-h-[44px] px-4 text-sm font-medium"
            style={{ backgroundColor: tab === key ? 'var(--accent)' : 'var(--c-raised)', color: tab === key ? '#ffffff' : 'var(--c-muted)' }}
          >
            {t(label)}
          </button>
        ))}
      </div>
      {tab === 'debtors' ? <DebtorsView /> : <ClientsList />}
    </div>
  )
}
