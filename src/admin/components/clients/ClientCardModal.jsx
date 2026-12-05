import { useCallback, useEffect, useState } from 'react'
import { fetchClientCard, forgetClient, saveClientNote } from '../../api/clients'
import { cancelPenaltyPayment, forgivePenalty, payPenalty } from '../../api/penalties'
import { useStaffAuth } from '../../context/StaffAuthContext'
import { PENALTY_KIND, PENALTY_STATUS } from '../../utils/blacklist'
import { METHODS, formatMoney } from '../../utils/money'
import { clientDate } from '../../utils/time'
import ChoiceDialog from '../ChoiceDialog'
import Modal from '../Modal'
import StatusBadge from '../StatusBadge'
import { Button, ErrorText, Select, TextArea } from '../ui'
import Spinner from '../../../components/layout/Spinner'
import { t } from '../../../i18n'

function Stat({ label, value, color }) {
  return (
    <div className="rounded-xl px-3 py-2" style={{ backgroundColor: 'var(--c-raised)' }}>
      <div className="text-gray-500 text-[11px]">{label}</div>
      <div className="text-sm font-semibold break-words" style={{ color: color || 'var(--c-ink)' }}>{value}</div>
    </div>
  )
}

function NoteEditor({ phone, initial, onSaved }) {
  const [text, setText] = useState(initial)
  const [saved, setSaved] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const dirty = text.trim() !== saved

  async function handleSave() {
    setBusy(true)
    setError(null)
    try {
      const data = await saveClientNote(phone, text)
      setSaved(data.note)
      setText(data.note)
      onSaved?.(data)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <div className="text-gray-400 text-xs font-medium mb-1.5">{t('Заметка (видит только персонал)')}</div>
      <TextArea rows={3} value={text} maxLength={2000} onChange={e => setText(e.target.value)}
        placeholder={t('Аллергии, предпочтения, любимый дизайн...')} />
      <ErrorText className="mt-1">{error}</ErrorText>
      {dirty && (
        <div className="flex justify-end mt-2">
          <Button variant="primary" disabled={busy} onClick={handleSave}>{busy ? t('Сохраняем...') : t('Сохранить заметку')}</Button>
        </div>
      )}
    </div>
  )
}

// Чёрный список: штрафы клиента и действия с ними (оплачен на месте / простить / отменить оплату)
function BlacklistSection({ card, onChanged }) {
  const { me, isManager } = useStaffAuth()
  const [method, setMethod] = useState('cash')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  if (!card.penalties?.length) return null
  const debt = Number(card.blacklist?.debt) || 0

  async function run(action) {
    setBusy(true)
    setError(null)
    try {
      await action()
      onChanged()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  function forgive(p) {
    const note = window.prompt(t('Простить штраф? Причина (необязательно):'), '')
    if (note === null) return
    run(() => forgivePenalty(p.id, note))
  }

  return (
    <div className="rounded-2xl p-3 space-y-2" style={{ backgroundColor: 'rgba(248, 113, 113, 0.08)', border: '1px solid var(--c-danger)' }}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold text-sm" style={{ color: 'var(--c-danger)' }}>
          {card.blacklist ? t('⛔ Чёрный список') : t('Штрафы (все прощены)')}
        </span>
        {debt > 0 && <span className="text-sm" style={{ color: 'var(--c-danger-2)' }}>{t('Долг')}{' '}{formatMoney(debt)}</span>}
      </div>
      {debt > 0 && (
        <p className="text-xs text-gray-400">
          {t('Оплачивается в салоне при следующем визите — в окне «Оплата» визита штраф добавится к счёту. Если клиент заплатил отдельно, отметьте ниже.')}
        </p>
      )}
      {card.penalties.map(p => (
        <div key={p.id} className="rounded-xl px-3 py-2 text-sm" style={{ backgroundColor: 'var(--c-card)' }}>
          <div className="flex flex-wrap justify-between gap-2">
            <span className="text-ink">{clientDate(p.date)}, {p.time} · {PENALTY_KIND[p.kind]}</span>
            <span style={{ color: PENALTY_STATUS[p.status]?.color }}>{formatMoney(p.amount)} · {PENALTY_STATUS[p.status]?.label}</span>
          </div>
          {(p.service || p.note) && (
            <div className="text-xs text-gray-500 mt-0.5">{[p.service, p.note].filter(Boolean).join(' · ')}</div>
          )}
          {p.status === 'unpaid' && isManager && (
            <div className="flex flex-wrap items-center gap-2 mt-2">
              <Select value={method} onChange={e => setMethod(e.target.value)} aria-label={t('Способ оплаты штрафа')} className="max-w-[140px]">
                {METHODS.map(m => <option key={m.key} value={m.key}>{m.label}</option>)}
              </Select>
              <Button variant="primary" disabled={busy} onClick={() => run(() => payPenalty(p.id, method))}>{t('Оплачен')}</Button>
              <Button disabled={busy} onClick={() => forgive(p)}>{t('Простить')}</Button>
            </div>
          )}
          {p.status === 'paid' && me?.role === 'owner' && (
            <Button className="mt-2" disabled={busy}
              onClick={() => window.confirm(t('Отменить оплату штрафа? Приход уйдёт из кассы.')) && run(() => cancelPenaltyPayment(p.id))}>
              {t('Отменить оплату')}
            </Button>
          )}
        </div>
      ))}
      <ErrorText>{error}</ErrorText>
    </div>
  )
}

// Карточка клиента: статистика, заметка, история визитов в этом салоне
// Удаление данных по просьбе клиента (закон о персональных данных) — с подтверждением
function ForgetSection({ phone, onForgotten }) {
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  async function choose(value) {
    setAsking(false)
    if (value !== 'forget') return
    setBusy(true)
    setError(null)
    try {
      await forgetClient(phone)
      onForgotten()
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return (
    <div className="pt-4" style={{ borderTop: '1px solid var(--c-line)' }}>
      <Button variant="danger" onClick={() => setAsking(true)} disabled={busy}>
        {busy ? t('Удаляем...') : t('Удалить данные клиента')}
      </Button>
      <p className="text-gray-500 text-xs mt-2">{t('Только если клиент сам попросил удалить его данные.')}</p>
      <ErrorText>{error}</ErrorText>
      {asking && (
        <ChoiceDialog
          title={t('Удалить данные клиента?')}
          choices={[{ value: 'forget', label: t('Удалить навсегда'), variant: 'danger' }]}
          onChoose={choose}
        >
          <p>{t('Имя, телефон, email и комментарии исчезнут из всех записей этого клиента; заметка, штрафы и Telegram удаляются.')}</p>
          <p>{t('Записи и оплаты останутся в журнале и отчётах как «Клиент (данные удалены)».')}</p>
          <p className="font-semibold text-ink">{t('Отменить это нельзя.')}</p>
        </ChoiceDialog>
      )}
    </div>
  )
}

export default function ClientCardModal({ phone, onClose, onRebook, onForgotten, backLabel }) {
  const { isManager } = useStaffAuth()
  const [card, setCard] = useState(null)
  const [error, setError] = useState(null)

  const load = useCallback(() => {
    let alive = true
    fetchClientCard(phone)
      .then(data => { if (alive) setCard(data) })
      .catch(err => { if (alive) setError(err.message) })
    return () => { alive = false }
  }, [phone])

  useEffect(() => load(), [load])

  return (
    <Modal title={card?.name || t('Клиент')} onClose={onClose} maxWidth="sm:max-w-2xl" backLabel={backLabel}>
      <ErrorText>{error}</ErrorText>
      {!card && !error && <Spinner />}
      {card && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <a href={`tel:${card.phone}`} className="text-sm font-medium" style={{ color: 'var(--accent-ink)' }}>{card.phone}</a>
            <Button variant="primary" onClick={() => onRebook(card)}>{t('Записать снова')}</Button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            <Stat label={t('Визитов')} value={card.visits} />
            <Stat label={t('Не пришёл')} value={card.no_shows} color={card.no_shows ? 'var(--c-danger)' : undefined} />
            <Stat label={t('Отменено')} value={card.cancelled} />
            <Stat label={t('Оплачено')} value={formatMoney(card.paid)} />
            <Stat label={t('Средний чек')} value={card.average_check ? formatMoney(card.average_check) : '—'} />
            <Stat label={t('Следующая запись')} value={card.next_visit ? clientDate(card.next_visit) : '—'} color={card.next_visit ? 'var(--c-ok)' : undefined} />
            <Stat label={t('Последний визит')} value={card.last_visit ? clientDate(card.last_visit) : '—'} />
            <Stat label={t('Любимый мастер')} value={card.top_master || '—'} />
            <Stat label={t('Чаще всего')} value={card.top_service || '—'} />
          </div>

          {card.imported && (
            <p className="text-xs rounded-xl px-3 py-2" style={{ backgroundColor: 'var(--c-raised)', color: 'var(--c-muted)' }}>
              {t('Из прошлой программы: {visits} визитов, {spent}', { visits: card.imported.visits, spent: formatMoney(card.imported.spent) })}
              {card.imported.last_visit && <>{', '}{t('последний визит {date}', { date: clientDate(card.imported.last_visit) })}</>}
              {card.imported.birthday && <>{' · '}{t('день рождения {date}', { date: clientDate(card.imported.birthday) })}</>}
              {card.imported.email && <>{' · '}{card.imported.email}</>}
            </p>
          )}

          <BlacklistSection card={card} onChanged={load} />

          <NoteEditor phone={card.phone} initial={card.note} />

          <div>
            <div className="text-gray-400 text-xs font-medium mb-2">{t('История ({total})', { total: card.total })}</div>
            <div className="space-y-2">
              {card.appointments.map(a => (
                <div key={a.id} className="rounded-xl px-3 py-2" style={{ backgroundColor: 'var(--c-raised)' }}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-ink text-sm font-medium">{clientDate(a.date)}, {a.start_time}</span>
                    <StatusBadge status={a.status} />
                  </div>
                  <div className="text-gray-400 text-xs mt-1 break-words">
                    {a.service || t('Услуга не указана')}{a.master ? ` · ${a.master}` : ''}
                    {a.paid ? <span style={{ color: 'var(--c-ok)' }}>{' '}{t('· оплачено')}{' '}{formatMoney(a.paid)}</span> : ''}
                  </div>
                  {a.notes && <div className="text-gray-500 text-xs mt-1 whitespace-pre-line break-words">{a.notes}</div>}
                </div>
              ))}
            </div>
            {card.total > card.appointments.length && (
              <p className="text-gray-500 text-xs mt-2">{t('Показаны последние {length} записей', { length: card.appointments.length })}</p>
            )}
          </div>

          {isManager && <ForgetSection phone={card.phone} onForgotten={() => (onForgotten || onClose)()} />}
        </div>
      )}
    </Modal>
  )
}
